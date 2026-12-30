import assert from "node:assert/strict";
import test from "node:test";
import type { CodeContext, JsonValue, StorageApi, WebApi } from "@intloom/loom-sdk";
import { checkOffer, review, words } from "../src/review.ts";
import { clean } from "../src/research.ts";
import { suzhou } from "./fixtures/suzhou.ts";
import {
  evidenceIndex,
  indexResearch,
  loadResearch,
  readEvidence,
  readIds,
  researchTripTool,
  surveyTopics,
  openCandidates,
} from "../src/research-tools.ts";

const received = "2026-12-28T03:02:00Z";
const text = "城市公共空间。桥边看倒影要留意水位。".repeat(100) + "原文末尾仅供核对";
const query = (query: string, lookup: "reference" | "experience" | "overview" = "reference") => ({
  query,
  lookup,
});

function fixture() {
  const data = new Map<string, JsonValue>();
  const fetched: string[] = [];
  const calls: string[] = [];
  const storage: Pick<StorageApi, "get" | "set"> = {
    async get(key, opts) {
      assert.notEqual(opts?.scope, "loom");
      fetched.push(key);
      return structuredClone(data.get(key));
    },
    async set(key, value, opts) {
      assert.notEqual(opts?.scope, "loom");
      data.set(key, structuredClone(value));
    },
  };
  const web: WebApi = {
    async search({ query }) {
      calls.push(query);
      return {
        status: "ok",
        retrievedAt: received,
        results: [1, 2].map((n) => ({
          title: query,
          url: "https://example.org/" + encodeURIComponent(query) + "-" + n,
          snippet: "不能用作依据的摘要",
        })),
      };
    },
    async read({ url }) {
      calls.push(url);
      return { status: "ok", url, text, retrievedAt: received, truncated: true };
    },
  };
  const ctx = (stepName: string, index?: number, executionId = stepName) => {
    const stepPath: CodeContext["stepPath"] = [
      ...(index === undefined ? [] : [{ kind: "loop" as const, name: "explore", index }]),
      { kind: "step", name: stepName },
    ];
    return {
      storage,
      web,
      signal: new AbortController().signal,
      stepName,
      executionId,
      stepPath,
    } as CodeContext;
  };
  const search = (step: string, ...queries: ReturnType<typeof query>[]) =>
    researchTripTool.fn(researchTripTool.inputSchema.parse({ queries }), ctx(step));
  const read = (step: string, ...ids: string[]) =>
    readEvidence.fn(readEvidence.inputSchema.parse({ ids }), ctx(step));
  return { storage, web, calls, data, fetched, search, read, ctx };
}

test("each offer needs a receipt in its own repeat iteration and execution", async () => {
  const f = fixture();
  const offer = { context: "夜间接驳末班 20:30", question: "更喜欢哪边？" };
  const answers = ["想拍照", "自驾", "住一晚", clean("20:30 前回去，旅客姓名：测试甲")];
  assert.match(answers[3]!, /20:30 前回去/);
  assert.doesNotMatch(answers[3]!, /测试甲/);
  assert.match(clean("旅客姓名：测试甲 /stop"), /\/stop/);
  assert.doesNotMatch(clean("https://example.org/stop"), /\/stop/);
  const trip = {
    prompt: "比较两地",
    notes: [],
    today: received,
    turns: answers.map((answer, i) => ({
      ...offer,
      candidates: ["夜景"],
      turnId: "turn-" + (i + 1),
      answer,
    })),
  };
  assert.deepEqual(words(trip), [trip.prompt, ...answers]);
  f.web.read = async ({ url }) => ({
    status: "ok",
    url,
    text: url.endsWith("-1") ? offer.context : "晚餐20:30。末班车21:30。",
    retrievedAt: received,
    truncated: false,
  });
  const check = (index: number) => checkOffer.fn({ offer, trip }, f.ctx("checkOffer", index));
  await evidenceIndex(f, "古镇");
  await researchTripTool.fn({ queries: [query("古镇 夜间接驳")] }, f.ctx("propose", 0));
  assert.match((await check(0)).join(), /尚未核实/);
  await readEvidence.fn({ ids: ["s2"] }, f.ctx("propose", 0));
  assert.match((await check(0)).join(), /尚未核实/);
  await readEvidence.fn({ ids: ["s1"] }, f.ctx("propose", 0));
  assert.deepEqual(await check(0), []);
  assert.match((await check(1)).join(), /尚未核实/);
  await readEvidence.fn({ ids: ["s1"] }, f.ctx("propose", 1));
  assert.deepEqual(await check(1), []);
  await readEvidence.fn({ ids: ["s9"] }, f.ctx("propose", 1, "retry"));
  assert.match((await check(1)).join(), /尚未核实/);
  assert.deepEqual(await check(0), []);
  assert.deepEqual(await checkOffer.fn({ offer: null, trip }, f.ctx("checkOffer", 2)), []);
  const unsafe = { context: "旅客姓名：测试甲", question: "接着比较吗？" };
  const issues = await checkOffer.fn({ offer: unsafe, trip }, f.ctx("checkOffer", 2));
  assert.match(issues.join(), /个人资料/);
  assert.doesNotMatch(issues.join(), /测试甲/);
});

test("a stable region reuses the cache without restoring retired receipts or web budget", async () => {
  const f = fixture();
  await evidenceIndex(f, "West Lake");
  const a = await f.search("propose", query("湖边"));
  await f.read("propose", "s1");
  assert.deepEqual(await evidenceIndex(f, "  ＷＥＳＴ   lake "), a);
  assert.deepEqual(await readIds(f, "propose"), ["s1"]);
  await evidenceIndex(f, "苏州");
  const b = await researchTripTool.fn({ queries: [query("运河")] }, f.ctx("propose", 3));
  assert.deepEqual(b.pages, []);
  assert.equal(b.checks[0]!.status, "deferred");
  assert.equal(f.calls.length, 3);
  assert.deepEqual(
    (await f.search("plan", query("运河"))).pages.map((p) => p.id),
    ["s3", "s4"],
  );
  const again = await evidenceIndex(f, "west lake");
  assert.deepEqual(again.pages, a.pages);
  assert.equal(again.requests, 6);
  assert.equal(again.sourceCount, 4);
  assert.deepEqual(await readIds(f, "propose"), []);
  assert.deepEqual((await f.read("plan", "s1", "s3")).missing, ["s3"]);
  assert.deepEqual(await f.search("plan", query("湖边")), again);
  assert.equal(f.calls.length, 6);
});

test("interrupted tool dispatch cannot refund requests or reuse a saved page ID", async () => {
  const f = fixture();
  const read = f.web.read;
  f.web.read = (input) => {
    if (input.url.endsWith("-2")) throw new Error("interrupted provider");
    return read(input);
  };
  await assert.rejects(f.search("propose", query("桥")), /interrupted provider/);
  assert.equal((await evidenceIndex(f)).requests, 3);
  assert.equal((await f.search("propose", query("湖"))).remaining, 17);
  assert.ok(f.data.has("source-s1"));
  f.web.read = read;
  const after = await f.search("plan", query("湖"));
  assert.equal(after.pages[0]!.id, "s2");
  assert.equal(after.requests, 6);
});

test("conditional advice can verify cached originals but never start detailed research", async () => {
  const f = fixture();
  await evidenceIndex(f, "青湾");
  const first = await f.search("propose", query("青湾 湖岸"));
  await evidenceIndex(f, undefined, { conditional: true });
  for (const author of ["plan", "correctDraft", "correctChanges", "repair"]) {
    const result = await f.search(author, query("青湾 饭店"));
    assert.equal(result.requests, first.requests);
    assert.match(result.diagnostics.join(" "), /不再检索/);
    assert.equal((await f.read(author, "s1")).pages[0]?.text, text);
  }
  assert.equal(f.calls.length, first.requests);
});

test("answers using only supplied inputs do not acquire a generic missing-web warning", async () => {
  const f = fixture();
  const option = { name: "路线甲", tradeoff: "预留20分钟", condition: "按题设", facts: [] };
  const answer = {
    decision: "question" as const,
    title: "时间换算",
    conclusion: "可游览40分钟",
    next: "按时离场",
    options: [option],
  };
  for (const decision of ["question", "comparison"] as const)
    assert.deepEqual((await loadResearch(f, { ...answer, decision })).gaps, []);
  const fact = { sourceId: "s1", claim: "门票", quote: "未读取原文" };
  for (const draft of [
    suzhou.draft,
    { ...answer, options: [{ ...option, facts: [fact] }] },
    { ...answer, decision: "conditional" as const },
    { ...answer, decision: "infeasible" as const },
  ])
    assert.match((await loadResearch(f, draft)).gaps.join(" "), /未进行网页检索/);
  assert.doesNotMatch((await loadResearch(f, suzhou.draft)).gaps.join(" "), /公开规则和条件待核实/);
  await f.search("propose", query("我的地址"));
  assert.match((await loadResearch(f, answer)).gaps.join(" "), /未进行网页检索/);
  f.web.search = async () => ({ status: "not_configured" });
  await f.search("plan", query("湖岸"));
  assert.match((await loadResearch(f, answer)).gaps.join(" "), /未配置网页检索/);
});

test("ordered research returns only the index; reads are per stage and never charge web requests", async () => {
  const f = fixture();
  await evidenceIndex(f, "苏州");
  const first = await f.search("propose", query("城市", "overview"), query("桥边", "experience"));
  assert.equal(first.requests, 4);
  assert.equal(first.remaining, 16);
  assert.deepEqual(
    first.pages.map((p) => [p.id, p.topic, p.lookup]),
    [
      ["s1", "城市", "overview"],
      ["s2", "桥边", "experience"],
    ],
  );
  assert.match(first.pages[1]!.summary, /桥边看倒影/);
  assert.doesNotMatch(JSON.stringify(first), /原文末尾|不能用作依据|"text"/);
  await f.search("propose", query("补查"));
  assert.equal(f.calls.length, 4);
  const next = await f.search("plan", query("补查"), query("城市", "overview"));
  assert.equal(next.requests, 7);
  assert.deepEqual(
    next.pages.map((p) => p.id),
    ["s1", "s2", "s3", "s4"],
  );
  assert.equal(next.checks.find((c) => c.query === "补查")?.status, "read");
  assert.ok(!f.fetched.some((k) => k.startsWith("source-")));
  const selected = await f.read("plan", "s3", "s3", "s9");
  assert.deepEqual(selected.missing, ["s9"]);
  assert.equal(selected.pages[0]?.text, text);
  assert.deepEqual(
    f.fetched.filter((k) => k.startsWith("source-")),
    ["source-s3"],
  );
  await f.read("plan", "s1");
  const full = await loadResearch(f);
  assert.deepEqual(indexResearch(full), next);
  assert.deepEqual(await readIds(f, "plan"), ["s3", "s1"]);
  assert.deepEqual(await readIds(f, "review"), []);
  await f.read("review", "s1");
  assert.deepEqual(await readIds(f, "review"), ["s1"]);
  assert.equal(f.calls.length, 7);
});

test("a separate rule lookup can reuse a topic without promoting an experience to a rule", async () => {
  const f = fixture();
  f.web.search = async () => ({
    status: "ok",
    retrievedAt: received,
    results: ["游记", "亲历", "官方"].map((title, i) => ({
      title,
      url: "https://example.org/page" + i,
      snippet: "",
    })),
  });
  await f.search("propose", query("古桥", "experience"));
  const rules = await f.search("plan", query("古桥", "reference"));
  assert.deepEqual(
    rules.pages.map((p) => p.lookup),
    ["experience", "experience", "reference"],
  );
  assert.deepEqual(rules.checks[0]?.sourceIds, ["s1", "s2"]);
  assert.equal(rules.pages.at(-1)?.url, "https://example.org/page2");
  assert.deepEqual(await f.search("plan", query("古桥", "reference")), rules);
});

test("a revised brief retires IDs and receipts without refunding requests or reusing old keys", async () => {
  const f = fixture();
  await evidenceIndex(f, "杭州");
  await f.search("propose", query("杭州", "overview"));
  await f.read("propose", "s1");
  assert.equal((await evidenceIndex(f, "杭州")).pages.length, 2);
  const rotated = await evidenceIndex(f, "苏州");
  assert.deepEqual(rotated.pages, []);
  assert.equal(rotated.requests, 3);
  assert.deepEqual(await readIds(f, "propose"), []);
  assert.deepEqual(await f.read("plan", "s1"), { pages: [], missing: ["s1"] });
  const latest = await f.search("plan", query("苏州"));
  assert.equal(latest.pages[0]?.id, "s3");
  assert.equal(latest.requests, 6);
  assert.deepEqual(await evidenceIndex(f, "苏州"), latest);
  assert.doesNotMatch(JSON.stringify(latest), /杭州|s1/);
  assert.ok(f.data.has("source-s1"));
});

test("proposal, bulk queries and a targeted follow-up share one budget including failed reads", async () => {
  const f = fixture();
  await f.search("propose", query("A"), query("B"));
  const bulk = await f.search("plan", ...Array.from({ length: 8 }, (_, i) => query("topic" + i)));
  assert.equal(bulk.remaining, 3);
  assert.equal(bulk.checks.filter((c) => c.status === "deferred").length, 2);
  const original = f.web.read;
  f.web.read = async (input) => {
    if (input.url.endsWith("-1")) {
      f.calls.push(input.url);
      return { status: "timed_out" };
    }
    return original(input);
  };
  const follow = await f.search("plan", query("critical"));
  assert.equal(follow.requests, 20);
  assert.equal(follow.pages.at(-1)?.topic, "critical");
  assert.match(follow.diagnostics.join(" "), /timed_out/);
  await evidenceIndex(f, "杭州");
  await evidenceIndex(f, "成都");
  const ignored = await f.search("repair", query("another"));
  assert.equal(ignored.remaining, 0);
  assert.equal(ignored.checks[0]!.status, "deferred");
  assert.equal(f.calls.length, 20);
});

test("query privacy and strict schemas prevent leaking user data or passing fabricated research", async () => {
  const f = fixture();
  const result = await f.search(
    "plan",
    query("我家在海边"),
    query("PNR SECRET"),
    query("ＰＮＲ SECRET"),
    query("P\u200bNR SECRET"),
    query("test＠example.org"),
    query("https://example.org/"),
  );
  assert.equal(result.requests, 0);
  assert.deepEqual(f.calls, []);
  assert.match(result.diagnostics.join(" "), /已跳过/);
  assert.doesNotMatch(JSON.stringify(result), /SECRET|海边|https/);
  for (const extra of [{ restart: true }, { requests: 0 }, { pages: [] }]) {
    assert.equal(
      researchTripTool.inputSchema.safeParse({ queries: [query("A")], ...extra }).success,
      false,
    );
  }
  assert.equal(readEvidence.inputSchema.safeParse({ ids: ["../other-run"] }).success, false);
  assert.equal(
    readEvidence.inputSchema.safeParse({ ids: ["s1"], stepName: "review" }).success,
    false,
  );
});

test("a skipped lookup, unavailable provider and temporary lookup failure have distinct outcomes", async () => {
  const f = fixture();
  assert.match((await loadResearch(f)).gaps.join(" "), /未进行网页检索/);
  await evidenceIndex(f, "杭州");
  f.web.search = async ({ query }) => {
    f.calls.push(query);
    return { status: "not_configured" };
  };
  const unavailable = await f.search("propose", query("杭州"));
  assert.equal(unavailable.unavailable, true);
  assert.match(unavailable.gaps.join(" "), /未配置网页检索/);
  await evidenceIndex(f, "苏州");
  const second = await f.search("plan", query("苏州"));
  assert.deepEqual(f.calls, ["杭州"]);
  assert.equal(second.checks[0]?.status, "unavailable");
  assert.match(second.gaps.join(" "), /检索不可用/);

  const retry = fixture();
  const search = retry.web.search;
  retry.web.search = async () => ({ status: "timed_out" });
  const failed = await retry.search("plan", query("A"));
  assert.match(failed.gaps.join(" "), /没有可核对的原文/);
  retry.web.search = search;
  assert.deepEqual((await retry.search("plan", query("A"))).gaps, []);
  retry.web.read = async () => ({ status: "quota_exceeded" });
  const exhausted = await retry.search("plan", query("B"));
  assert.equal(exhausted.requests, 6);
  assert.equal(exhausted.unavailable, true);
  assert.equal((await retry.search("repair", query("C"))).requests, 6);
});

test("missing bodies cannot support a citation or block a new lookup of the same topic", async () => {
  const f = fixture();
  await f.search("plan", query("A"));
  await f.read("plan", "s1", "s2");
  f.data.set("source-s1", {
    ...(f.data.get("source-s1") as object),
    url: "https://example.org/unrelated",
  });
  f.data.delete("source-s2");
  assert.deepEqual((await f.read("review", "s1", "s2")).missing, ["s1", "s2"]);
  assert.deepEqual(await readIds(f, "plan"), []);
  assert.deepEqual((await loadResearch(f)).pages, []);
  const retry = await f.search("repair", query("A"));
  assert.deepEqual(
    retry.pages.map((p) => p.id),
    ["s3", "s4"],
  );
  assert.equal(retry.requests, 6);
  f.data.set("research-index", { requests: 0 });
  await assert.rejects(f.search("repair", query("B")));
  assert.equal(f.calls.length, 6);
});

test("agent research never sends or indexes labeled traveler and messaging details", async () => {
  const f = fixture();
  const result = await f.search(
    "plan",
    query("杭州旅客姓名：测试甲 的计划"),
    query("杭州 微信号：example_visitor"),
    query("Suzhou Guest Name: Alex Example"),
    query("ＷｅＣｈａｔ ＩＤ：example_visitor"),
    query("护照：Ｅ１２３４５６７８"),
  );
  assert.deepEqual(f.calls, []);
  assert.equal(result.requests, 0);
  assert.deepEqual(result.checks, []);
  assert.match(result.diagnostics.join(" "), /已跳过/);
  assert.doesNotMatch(JSON.stringify([...f.data.values()]), /测试甲|visitor|Alex|１２３４５/);
  await f.search("plan", query("杭州湖边摄影"));
  assert.equal(f.calls[0], "杭州湖边摄影");
});

test("a failed first read gets the remaining request before a covered topic gets two", async () => {
  const f = fixture();
  await f.search("plan", query("first"), query("second"), query("third"), query("fourth"));
  assert.equal(f.calls.length, 12);
  const original = f.web.read;
  f.web.read = async (input) => {
    if (input.url.endsWith("/late-1")) {
      f.calls.push(input.url);
      return { status: "timed_out" };
    }
    return original(input);
  };
  const r = await f.search("plan", query("early"), query("late"));
  assert.deepEqual(f.calls.slice(12), [
    "early",
    "late",
    "https://example.org/early-1",
    "https://example.org/late-1",
    "https://example.org/late-2",
  ]);
  assert.deepEqual(
    r.checks.slice(-2).map((c) => c.sourceIds),
    [["s9"], ["s10"]],
  );
  assert.equal(r.remaining, 3);
});

test("challenge and navigation pages cost requests but no page slots or source IDs", async () => {
  const f = fixture();
  const urls = ["challenge", "menu", "article"].map((p) => "https://example.org/" + p);
  f.web.search = async ({ query }) => {
    f.calls.push(query);
    return {
      status: "ok",
      retrievedAt: received,
      results: urls.map((url) => ({ url, title: query, snippet: "" })),
    };
  };
  f.web.read = async ({ url }) => {
    f.calls.push(url);
    return {
      status: "ok",
      url,
      text: [
        "Enable JavaScript and cookies to continue.",
        "首页 | 搜索 | 网站地图\n登录",
        "仅现场购票",
      ][urls.indexOf(url)]!,
      retrievedAt: received,
      truncated: false,
    };
  };
  const r = await f.search("propose", query("tickets"));
  assert.deepEqual(f.calls, ["tickets", ...urls]);
  assert.equal(r.requests, 4);
  assert.deepEqual(r.checks, [{ query: "tickets", sourceIds: ["s1"], status: "read" }]);
  assert.equal((await f.read("propose", "s1")).pages[0]!.text, "仅现场购票");
  assert.match(r.diagnostics.join(), /缺少可引用/);
  assert.equal(f.data.has("source-s2"), false);
});

test("redirects share one original, without turning an experience into a reference", async () => {
  const f = fixture();
  const target = "https://example.org/field";
  const direct = "https://example.org/rule";
  f.web.search = async ({ query }) => {
    f.calls.push(query);
    const urls = query === "report" ? [target] : ["https://example.org/alias", target];
    if (query === "another") urls.push(direct);
    return {
      status: "ok",
      retrievedAt: received,
      results: urls.map((url) => ({ url, title: query, snippet: "" })),
    };
  };
  f.web.read = async ({ url }) => {
    f.calls.push(url);
    return {
      status: "ok",
      url: url === direct ? direct : target,
      text: "馆内常设展",
      retrievedAt: received,
      truncated: false,
    };
  };
  const report = await f.search("propose", query("report", "experience"));
  assert.equal(report.pages[0]?.lookup, "experience");
  const empty = await f.search("plan", query("tickets"));
  assert.deepEqual(empty.checks.at(-1), { query: "tickets", status: "no_page", sourceIds: [] });
  const r = await f.search("repair", query("another"));
  assert.deepEqual(r.checks.at(-1)?.sourceIds, ["s2"]);
  assert.deepEqual(
    r.pages.map((p) => [p.url, p.lookup]),
    [
      [target, "experience"],
      [direct, "reference"],
    ],
  );
  assert.equal(f.calls.filter((s) => s === target).length, 1);
  assert.deepEqual(await readIds(f, "repair"), []);
});

test("a redirected URL counts for its topic and its destination is never fetched twice", async () => {
  const f = fixture();
  const target = "https://example.org/canonical";
  f.web.search = async ({ query }) => ({
    status: "ok",
    retrievedAt: received,
    results: [
      { title: query, snippet: "", url: query === "first" ? "https://example.org/first" : target },
    ],
  });
  f.web.read = async ({ url }) => {
    f.calls.push(url);
    return { status: "ok", url: target, text, retrievedAt: received, truncated: false };
  };
  const r = await f.search("plan", query("first"), query("second"));
  assert.deepEqual(f.calls, ["https://example.org/first"]);
  assert.equal(r.requests, 3);
  assert.deepEqual(
    r.checks.map((c) => c.sourceIds),
    [["s1"], ["s1"]],
  );
  assert.equal(r.pages[0]?.url, target);
});

test("an unsegmented query surfaces a useful original line and keeps the body unchanged", async () => {
  const f = fixture();
  const body = [
    "首页 导航 资讯 网站地图",
    "古桥交通接驳末班 联系人：测试甲",
    "游客服务中心的大厅内布置了关于古桥历史的展览。",
    "末班接驳从古桥返回的发车时间为17:30。",
  ].join("\n");
  f.web.read = async ({ url }) => ({
    status: "ok",
    url,
    text: body,
    retrievedAt: received,
    truncated: false,
  });
  const r = await f.search("plan", query("古桥交通接驳末班"));
  assert.match(r.pages[0]!.summary, /17:30/);
  assert.doesNotMatch(JSON.stringify(r), /测试甲|网站地图/);
  assert.equal((await f.read("plan", "s1")).pages[0]!.text, body);
});

test("one body per topic leaves leads selectable without another search or a read receipt", async () => {
  const f = fixture();
  await evidenceIndex(f, "城南");
  const at = f.ctx("studyRoute");
  const first = await surveyTopics.fn(
    { queries: [query("进场"), query("接驳"), query("看台", "experience")] },
    at,
  );
  assert.equal(first.requests, 6);
  assert.equal(first.pages.length, 3);
  assert.equal(first.hits?.length, 3);
  assert.doesNotMatch(JSON.stringify(first.hits), /https|不能用作依据|原文末尾/);
  assert.equal(first.hits![1]!.host, "example.org");
  const pick = first.hits![2]!.id;
  assert.deepEqual(await evidenceIndex(f, "城南"), first);
  assert.doesNotMatch(JSON.stringify(await loadResearch(f)), /"hits"|"leads"/);
  assert.equal(readEvidence.inputSchema.safeParse({ ids: [pick] }).success, false);
  const picked = await openCandidates.fn({ picks: [pick, pick] }, f.ctx("correctRepair"));
  assert.equal(picked.requests, 7);
  assert.equal(f.calls[6], "https://example.org/" + encodeURIComponent("看台") + "-2");
  assert.equal(picked.pages.at(-1)?.lookup, "experience");
  assert.deepEqual(picked.checks[2]?.sourceIds, ["s3", "s4"]);
  assert.equal(picked.hits?.length, 2);
  assert.deepEqual(await readIds(f, "correctRepair"), []);
  assert.equal((await f.read("correctRepair", "s4")).pages[0]?.text, text);
  assert.deepEqual(await readIds(f, "correctRepair"), ["s4"]);
  assert.deepEqual(await readIds(f, "examine"), []);
});

test("lead selection cannot cross regions, invent URLs, expose private titles or bypass limits", async () => {
  const f = fixture();
  const at = f.ctx("plan");
  await evidenceIndex(f, "first");
  f.web.search = async ({ query }) => {
    f.calls.push(query);
    return {
      status: "ok",
      retrievedAt: received,
      results: ["索引", "站点", "订单号 SECRET", "旅客姓名：测试乙", "链接"].map((title, i) => ({
        title,
        url: i === 4 ? "https://example.org/a?token=PRIVATE" : "https://example.org/" + query + i,
        snippet: "PRIVATE",
      })),
    };
  };
  const first = await surveyTopics.fn({ queries: [query("bus")] }, at);
  assert.equal(first.hits?.length, 1);
  assert.doesNotMatch(JSON.stringify(first), /SECRET|测试乙|PRIVATE/);
  const stale = first.hits![0]!.id;
  for (const invalid of [
    {},
    { picks: [] },
    { picks: ["s1"] },
    { picks: ["https://example.org/"] },
    { picks: [stale], queries: [query("more")] },
    { picks: [stale], url: "https://example.org/" },
  ])
    assert.equal(openCandidates.inputSchema.safeParse(invalid).success, false);
  await evidenceIndex(f, "next");
  const next = await surveyTopics.fn({ queries: [query("boat")] }, at);
  assert.notEqual(next.hits![0]!.id, stale);
  const ignored = await openCandidates.fn({ picks: [stale, "h999"] }, at);
  assert.equal(ignored.requests, 4);
  assert.match(ignored.diagnostics.join(), /编号/);
  assert.doesNotMatch(JSON.stringify(ignored), /bus/);
  await evidenceIndex(f, undefined, { conditional: true });
  const gated = await openCandidates.fn({ picks: [next.hits![0]!.id] }, at);
  assert.equal(gated.hits, undefined);
  assert.equal(f.calls.length, 4);
});

test("failed and duplicate picks cost at most one read and the final request is usable", async () => {
  const f = fixture();
  const lookup = (topic: string) => surveyTopics.fn({ queries: [query(topic)] }, f.ctx("plan"));
  const first = await lookup("one");
  const id = first.hits![0]!.id;
  const actual = f.web.read;
  f.web.read = async ({ url }) => {
    f.calls.push(url);
    return { status: "timed_out" };
  };
  const failed = await openCandidates.fn({ picks: [id] }, f.ctx("plan"));
  assert.deepEqual(failed.checks[0]?.sourceIds, ["s1"]);
  assert.equal(failed.hits, undefined);
  assert.equal(failed.requests, 3);
  assert.equal((await openCandidates.fn({ picks: [id] }, f.ctx("plan"))).requests, 3);
  f.web.read = actual;
  for (let i = 2; i < 9; i++) await lookup("topic" + i);
  const last = await lookup("last");
  assert.equal(last.remaining, 1);
  const feedback = await review.fn(
    {
      author: "plan",
      brief: { ...suzhou.brief, request: "question", fixed: [] },
      trip: { prompt: "比较选择", notes: [], today: received },
      draft: {
        decision: "question",
        title: "出行",
        conclusion: "先核实交通",
        options: [{ name: "步行", tradeoff: "稍远", condition: "晴天", facts: [] }],
        next: "检查天气",
      },
    },
    f.ctx("review"),
  );
  assert.deepEqual(feedback.research.hits, last.hits);
  assert.ok(feedback.packet, JSON.stringify(feedback.issues));
  assert.doesNotMatch(feedback.packet, /"hits"|原文末尾/);
  const final = await openCandidates.fn(
    { picks: [feedback.research.hits!.at(-1)!.id, last.hits![0]!.id] },
    f.ctx("repair"),
  );
  assert.equal(final.remaining, 0);
  assert.equal(final.hits, undefined);
  assert.equal(final.pages.at(-1)?.topic, "last");
  assert.equal(f.calls.length, 20);
  assert.equal(f.calls.at(-1), "https://example.org/last-2");
});

function manyResults() {
  const f = fixture();
  f.web.search = async ({ query }) => {
    f.calls.push(query);
    return {
      status: "ok",
      retrievedAt: received,
      results: Array.from({ length: 5 }, (_, i) => ({
        title: query,
        url: "https://example.org/" + query + i,
        snippet: "仅供发现",
      })),
    };
  };
  return f;
}

test("a full batch keeps supplementary sources for every query", async () => {
  const f = manyResults();
  const questions = Array.from({ length: 8 }, (_, i) => query("topic-" + i));
  const list = await surveyTopics.fn({ queries: questions }, f.ctx("studyRoute"));
  assert.equal(list.requests, 16);
  assert.equal(list.hits?.length, 20);
  assert.deepEqual(
    list.hits!.slice(0, 8).map((h) => h.topic),
    questions.map((q) => q.query),
  );
  const last = await openCandidates.fn({ picks: [list.hits![7]!.id] }, f.ctx("plan"));
  assert.equal(last.requests, 17);
  assert.equal(last.pages.at(-1)!.topic, "topic-7");
});

test("the current region cannot spend requests on more leads after its page limit", async () => {
  const f = manyResults();
  await evidenceIndex(f, "first");
  const at = f.ctx("studyRoute");
  let list = await surveyTopics.fn(
    {
      queries: [query("start"), query("mid"), query("end")],
    },
    at,
  );
  const stale = list.hits!.at(-1)!.id;
  for (let i = 0; i < 3; i++)
    list = await openCandidates.fn({ picks: list.hits!.slice(0, 3).map((h) => h.id) }, at);
  assert.equal(list.pages.length, 12);
  assert.equal(list.remaining, 5);
  assert.equal(list.hits, undefined);
  assert.match(list.diagnostics.join(), /上限/);
  assert.deepEqual(await openCandidates.fn({ picks: [stale] }, at), list);
  assert.deepEqual(await f.search("plan", query("unused")), list);
  assert.equal(f.calls.length, 15);
  await evidenceIndex(f, "second");
  assert.equal((await f.search("plan", query("new"))).pages.length, 2);
});

test("model-facing web tools have no absent or nullable parameters", () => {
  for (const tool of [surveyTopics, researchTripTool, openCandidates]) {
    assert.equal(tool.inputSchema.safeParse({}).success, false);
    assert.equal(
      tool.inputSchema.safeParse({ queries: [query("渡船")], picks: null }).success,
      false,
    );
    assert.equal(tool.inputSchema.safeParse({ queries: null, picks: ["h12"] }).success, false);
  }
});
