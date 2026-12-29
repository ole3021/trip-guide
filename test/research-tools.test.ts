import assert from "node:assert/strict";
import test from "node:test";
import type { CodeContext, JsonValue, StorageApi, WebApi } from "@intloom/loom-sdk";
import {
  evidenceIndex,
  indexResearch,
  loadResearch,
  readEvidence,
  readIds,
  researchTripTool,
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
  const ctx = (stepName: string) =>
    ({ storage, web, signal: new AbortController().signal, stepName }) as CodeContext;
  const search = (step: string, ...queries: ReturnType<typeof query>[]) =>
    researchTripTool.fn(researchTripTool.inputSchema.parse({ queries }), ctx(step));
  const read = (step: string, ...ids: string[]) =>
    readEvidence.fn(readEvidence.inputSchema.parse({ ids }), ctx(step));
  return { storage, web, calls, data, fetched, search, read };
}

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
  assert.equal(readEvidence.inputSchema.safeParse({ ids: ["../preferences"] }).success, false);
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
