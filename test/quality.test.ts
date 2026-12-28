import assert from "node:assert/strict";
import test from "node:test";
import { assemble, deliver } from "../src/deliver.ts";
import { guideSchema, decisionSchema } from "../src/contract.ts";
import { safeText, clean, researchTrip } from "../src/research.ts";
import { checkGuide, checkCommitments, checkDocument } from "../src/validate.ts";
import { suzhou } from "../src/suzhou.ts";

function fixture() {
  const r = structuredClone(suzhou);
  const a = (id: string) => r.draft.arrangements.find((a) => a.id === id)!;
  return {
    r,
    a,
    f: r.brief.fixed[0]!,
    group: r.draft.groups[1]!,
    venue: r.research.pages.find((p) => p.id === "venue")!,
    rule: r.draft.activities.find((a) => a.id === "display")!.facts[0]!,
  };
}

test("a linked substitute must fit between both neighbors even without suggestions", () => {
  const { r, a, venue, rule } = fixture();
  delete a("afternoon").suggested;
  a("afternoon").alternatives = ["exhibit"];
  a("listen").alternatives = ["tea"];
  rule.claim = "上午开放";
  venue.text = rule.quote = "9:00-11:00";
  rule.hours = { start: "09:00", end: "11:00" };
  assert.match(checkGuide(r).join(" "), /afternoon 与备选 exhibit/);
  delete a("afternoon").alternatives;
  assert.deepEqual(checkGuide(r), []);
  delete a("listen").suggested;
  delete a("listen").session;
  a("tea").durationMinutes = 251;
  a("afternoon").suggested = { start: "16:00", end: "17:30" };
  assert.match(checkGuide(r).join(" "), /listen 与备选 tea.*交通/);
});

test("shared alternative may fit only one walking budget", () => {
  const { r, a } = fixture();
  a("tea").walkingMinutes = 40;
  const failures = checkGuide(r);
  assert.equal(failures.length, 1);
  assert.match(failures[0]!, /listen 与备选 tea.*步行/);
  a("listen").alternatives = ["exhibit"];
  assert.deepEqual(checkGuide(r), []);
});

test("entry cutoff constrains first arrival while the visit can last until close", () => {
  const { r, a, group, rule } = fixture();
  const e = a("exhibit");
  e.durationMinutes = 20;
  e.transferMinutes = 10;
  group.selected = ["visit", "listen", "exhibit"];
  a("listen").alternatives = ["tea"];
  delete a("afternoon").alternatives;
  e.suggested = { start: "16:40", end: "17:00" };
  assert.match(checkGuide(r).join(" "), /停止入场/);
  e.suggested.start = "16:29";
  rule.lastAdmission = "16:30";
  assert.deepEqual(checkGuide(r), []);
  assert.doesNotMatch(JSON.stringify(guideSchema.parse(assemble(r))), /lastAdmission/);
  delete rule.lastAdmission;
  rule.quote = "9:00-17:00";
  rule.claim = "日常开放";
  assert.match(checkGuide(r).join(" "), /紧邻/);
});

test("single entry, dates, omissions, proxy statements and unrelated cancellation", () => {
  const { r, f } = fixture();
  const evidence = "已约苏博本馆 2026-06-06 09:00–10:00";
  f.evidence = evidence;
  assert.deepEqual(checkCommitments(r.brief, [evidence, "取消游船，苏博本馆照旧"]), []);
  f.evidence = "已约苏博本馆";
  assert.match(checkCommitments(r.brief, [evidence.replace("06-06", "06-07")]).join(" "), /日期/);
  for (const prefix of ["朋友", "并没有", "例如"])
    assert.ok(checkCommitments(r.brief, [prefix + evidence]).length);
  assert.ok(checkCommitments({ ...r.brief, fixed: [] }, [evidence]).length);
  assert.deepEqual(checkCommitments({ ...r.brief, fixed: [] }, [evidence, "取消苏博本馆"]), []);
  delete f.window;
  assert.ok(checkCommitments(r.brief, [evidence]).length);
  f.evidence = "已约苏博本馆 2026年6月6日 09:15 入场";
  f.entryTime = "09:15";
  assert.deepEqual(checkCommitments(r.brief, [f.evidence]), []);
  assert.deepEqual(checkGuide(r), []);
  const arrangement = assemble(r).arrangements.find((a) => a.id === "visit")!;
  assert.match(arrangement.idea, /09:15/);
  assert.equal(arrangement.booking?.window, undefined);
  f.entryTime = "09:30";
  assert.ok(checkGuide(r).length);
  assert.ok(checkCommitments(r.brief, [f.evidence]).length);
});

test("redaction removes a credential without losing its schedule", () => {
  for (const credential of ["订单号ABC", "酒店确认号 DEMOQX", "PNR DEMOZX"]) {
    assert.equal(safeText(credential), false);
    const value = clean("已预约参观 2027-07-06 12:35（" + credential + "）");
    assert.match(value, /已预约参观 2027-07-06 12:35/);
    assert.doesNotMatch(value, /DEMO|ABC/);
  }
});

test("a quotation needs the same quantity, date block and unit", () => {
  const { r, a } = fixture();
  const page = r.research.pages.find((p) => p.id === "show")!;
  const d = a("listen").announcement!.details[1]!;
  page.text += "\n限额80人，免费\n2027年6月8日 票价80元每人";
  d.claim = "普通票80元";
  d.quote = "限额80人，免费";
  assert.match(checkGuide(r).join(" "), /数字/);
  d.quote = "票价80元每人";
  assert.match(checkGuide(r).join(" "), /同页/);
  page.text = page.text.replace("2027年6月8日 ", "");
  assert.deepEqual(checkGuide(r), []);
  d.claim = "普通票80美元";
  assert.match(checkGuide(r).join(" "), /数字/);
});

test("a conditional option stays discoverable without being a direct substitute", () => {
  const { r, a } = fixture();
  a("exhibit").pending = "核实入场资格后再考虑";
  assert.match(checkGuide(r).join(" "), /备选/);
  a("listen").alternatives = ["tea"];
  assert.deepEqual(checkGuide(r), []);
  const guide = guideSchema.parse(assemble(r));
  assert.ok(guide.groups[1]!.pool.includes("exhibit"));
  assert.match(guide.arrangements.find((a) => a.id === "exhibit")!.idea, /核实入场资格/);
});

test("visitor research has separate provenance, with no authority for an admission rule", async () => {
  const { r, rule } = fixture();
  const queries: string[] = [];
  const retrievedAt = "2026-03-01T01:00:00Z";
  const result = await researchTrip(
    { overview: "海湾", focus: ["活动规则"], experience: ["海湾 现场观感"] },
    {
      signal: AbortSignal.timeout(5000),
      storage: { async set() {} },
      web: {
        async search({ query }) {
          queries.push(query);
          return {
            status: "ok",
            retrievedAt,
            results: [
              { url: "https://example.org/" + queries.length, title: "test", snippet: "skip" },
            ],
          };
        },
        async read({ url }) {
          return { status: "ok", retrievedAt, url, text: rule.quote, truncated: false };
        },
      },
    },
  );
  assert.deepEqual(queries, ["海湾", "活动规则", "海湾 现场观感"]);
  const source = result.pages.find((p) => p.lookup === "experience")!;
  r.research.pages.push(source);
  rule.sourceId = source.id;
  assert.match(checkGuide(r).join(" "), /到访体验/);
});

test("an infeasible decision can explain constraints without serializing an itinerary", async () => {
  const { r } = fixture();
  const draft = decisionSchema.parse({
    decision: "infeasible",
    title: "先保留预约",
    conclusion: "目前可用时间不足。",
    options: [{ name: "苏博本馆", tradeoff: "需要压缩停留", condition: "另一天再考虑", facts: [] }],
    next: "核对是否可以改期",
  });
  const paths: string[] = [];
  const context = {
    runId: "test",
    signal: AbortSignal.timeout(5000),
    fs: {
      async stat() {
        return null;
      },
      async read() {
        throw Error("unexpected");
      },
      async write({ path }: { path: string }) {
        paths.push(path);
      },
    },
  };
  const result = await deliver({ ...r, draft }, context);
  assert.equal(result.data.status, "saved");
  assert.deepEqual(paths, ["trip-guide-test/guide.md"]);
  for (const conclusion of ["现有余票120张", "PNR ABC123", "保证有座"]) {
    draft.conclusion = conclusion;
    assert.equal((await deliver({ ...r, draft }, context)).data.status, "needs_revision");
  }
  assert.equal(paths.length, 1);
});

test("an omitted hard request is detected without promoting an ordinary wish", () => {
  const { r } = fixture();
  r.brief.fixed = [];
  assert.match(checkCommitments(r.brief, ["一定要参加海边晨跑"]).join(" "), /必选/);
  assert.deepEqual(checkCommitments(r.brief, ["想参加海边晨跑"]), []);
  assert.deepEqual(checkCommitments(r.brief, ["不一定要参加海边晨跑"]), []);
});
test("later changes replace just the stated date or time of that booking", () => {
  const b = structuredClone(suzhou.brief);
  const f = b.fixed[0]!;
  f.evidence = "已约苏博本馆2026年6月6日 09:00–10:00";
  for (const reply of [
    "取消游船，苏博本馆照旧",
    "苏博本馆照旧，取消游船",
    "如果取消苏博本馆怎么办？",
  ])
    assert.deepEqual(checkCommitments(b, [f.evidence, reply]), []);
  const date = "苏博本馆改到6月7日";
  const time = "苏博本馆改为13:20入馆";
  assert.match(checkCommitments(b, [f.evidence, date]).join(" "), /日期/);
  f.date = "2026-06-07";
  assert.deepEqual(checkCommitments(b, [f.evidence, date]), []);
  assert.match(checkCommitments(b, [f.evidence, date, time]).join(" "), /时段/);
  delete f.window;
  f.entryTime = "13:20";
  assert.deepEqual(checkCommitments(b, [f.evidence, date, time]), []);
  delete f.date;
  assert.match(checkCommitments(b, [f.evidence, date, time]).join(" "), /日期/);
});
test("source discovery distinguishes references and observations, then scopes a changed destination", async () => {
  const retrievedAt = "2027-01-01T00:00:00Z";
  const reads: string[] = [];
  const saved: string[] = [];
  const ctx = {
    signal: AbortSignal.timeout(3000),
    storage: {
      async set(key: string) {
        saved.push(key);
      },
    },
    web: {
      async search({ query }: { query: string }) {
        return {
          status: "ok" as const,
          retrievedAt,
          results: [
            { title: "官方", url: "https://public.example.org/" + query, snippet: "保证有票" },
            { title: "游记", url: "https://trip.example.org/" + query, snippet: "保证有座" },
          ],
        };
      },
      async read({ url }: { url: string }) {
        reads.push(url);
        return { status: "ok" as const, url, text: "地方记录", retrievedAt, truncated: false };
      },
    },
  };
  const initial = await researchTrip({ overview: "here", focus: [] }, ctx);
  const result = await researchTrip(
    { overview: "there", focus: ["rules"], experience: ["visits"] },
    ctx,
    initial,
    true,
  );
  assert.equal(reads[2], "https://public.example.org/there");
  assert.equal(reads[3], "https://public.example.org/rules");
  assert.equal(reads[4], "https://trip.example.org/visits");
  assert.equal(result.pages[2]!.lookup, "experience");
  assert.doesNotMatch(JSON.stringify(result), /保证|\/here/);
  assert.equal(new Set(saved).size, saved.length);
});
test("a dated standing rule cannot silently outlive its applicable interval", () => {
  const r = structuredClone(suzhou);
  const page = r.research.pages.find((p) => p.id === "venue")!;
  page.text = "2025年3月1日-2025年9月30日 " + page.text;
  assert.match(checkGuide(r).join(" "), /有效期/);
  page.text = page.text.replaceAll("2025", "2026");
  assert.deepEqual(checkGuide(r), []);
});

test("a date placed either side of a commitment still controls the booking", () => {
  const { r, f } = fixture();
  delete f.window;
  f.evidence = "苏博本馆我订好了";
  for (const text of ["2026年6月7日，" + f.evidence, f.evidence + "，2026年6月7日"]) {
    assert.match(checkCommitments(r.brief, [text]).join(" "), /日期/);
    assert.deepEqual(checkCommitments(r.brief, [text.replace("7日", "6日")]), []);
  }
});

test("one budget covers discovery, all critical conditions and both field reports", async () => {
  const calls: string[] = [];
  const ctx = {
    signal: AbortSignal.timeout(3000),
    storage: { async set() {} },
    web: {
      async search({ query }: { query: string }) {
        calls.push(query);
        return {
          status: "ok" as const,
          retrievedAt: "2027-01-01T00:00:00Z",
          results: [1, 2, 3].map((i) => ({
            title: query,
            url: "https://public.example.org/" + query + i,
            snippet: "",
          })),
        };
      },
      async read({ url }: { url: string }) {
        calls.push(url);
        return {
          status: "ok" as const,
          retrievedAt: "2027-01-01T00:00:00Z",
          url,
          text: "一手现场记录",
          truncated: false,
        };
      },
    },
  };
  const initial = await researchTrip(
    { overview: "overview", focus: [], experience: ["preview"] },
    ctx,
  );
  const result = await researchTrip(
    { overview: "overview", focus: ["a", "b", "c", "d", "e", "f"], experience: ["guide", "local"] },
    ctx,
    initial,
  );
  assert.equal(calls.length, 20);
  assert.equal(result.requests, calls.length);
  for (const name of ["a", "b", "c", "d", "e", "f", "guide", "local"])
    assert.ok(result.pages.some((p) => p.url.endsWith("/" + name + "1")));
});

test("place coordinates must be a supported pair with the right precision and datum", () => {
  const { r } = fixture();
  const point = r.draft.places.find((p) => p.point)!.point!;
  const page = r.research.pages.find((p) => p.id === point.sourceId)!;
  for (const text of [
    "WGS-84 " + point.lat + "0; " + point.lon,
    "GCJ02 " + point.lat + ", " + point.lon,
    "WGS84 " + point.lat + "1, " + point.lon,
    "WGS84 " + point.lat + ", " + point.lon + "（精度已脱敏）",
  ]) {
    page.text = text;
    assert.match(checkGuide(r).join(" "), /位置未核实/);
  }
  page.text = "WGS-84 " + point.lat + ", " + point.lon;
  assert.deepEqual(checkGuide(r), []);
  point.precision = "entrance";
  assert.match(checkGuide(r).join(" "), /位置未核实/);
  page.text = "主入口 " + page.text;
  assert.deepEqual(checkGuide(r), []);
});

test("an answer distinguishes arrival, dated exceptions, entry deadlines and closing time", () => {
  const { r, venue } = fixture();
  r.brief.request = "question";
  r.brief.fixed = [];
  const exception = "2025年5月1日-2025年5月5日 19:00停止入馆";
  const rule = venue.text;
  venue.text += "\n" + exception;
  const draft = decisionSchema.parse({
    decision: "question",
    title: "可行性",
    conclusion: "16:30停止入馆，16:40抵达将来不及。",
    options: [
      {
        name: "按计划到达",
        tradeoff: "入场截止早于闭馆",
        condition: "建议16:15前到门口",
        facts: [
          { claim: "16:30停止入馆", quote: rule, sourceId: venue.id },
          { claim: "往年曾19:00停止入馆", quote: exception, sourceId: venue.id },
        ],
      },
    ],
    next: "提前到场并预留入场时间。",
  });
  assert.deepEqual(checkDocument({ ...r, draft }), []);
  for (const time of ["17:00", "19:00"]) {
    draft.conclusion = time + "停止入馆";
    assert.match(checkDocument({ ...r, draft }).join(" "), /停止入场时刻/);
  }
  assert.match(checkGuide(r).join(" "), /答疑/);
});

test("a targeted follow-up fits the remaining budget even if a discovery page was unreadable", async () => {
  let calls = 0;
  const ctx = {
    signal: AbortSignal.timeout(3000),
    storage: { async set() {} },
    web: {
      async search({ query }: { query: string }) {
        calls++;
        return {
          status: "ok" as const,
          retrievedAt: "2027-01-01T00:00:00Z",
          results: [1, 2].map((i) => ({
            title: query,
            url: "https://public.example.org/" + query + i,
            snippet: "",
          })),
        };
      },
      async read({ url }: { url: string }) {
        calls++;
        if (url.endsWith("preview1")) return { status: "timed_out" as const };
        return {
          status: "ok" as const,
          retrievedAt: "2027-01-01T00:00:00Z",
          url,
          text: "地点现场记录",
          truncated: false,
        };
      },
    },
  };
  const initial = await researchTrip(
    { overview: "start", focus: [], experience: ["preview"] },
    ctx,
  );
  const deep = await researchTrip(
    {
      overview: "start",
      focus: ["a", "b", "c", "d", "e", "f"],
      experience: ["practice", "report"],
    },
    ctx,
    initial,
    false,
    3,
  );
  assert.equal(calls, 17);
  assert.equal(deep.pages.filter((p) => p.lookup === "experience").length, 2);
  const complete = await researchTrip({ overview: "", focus: ["condition"] }, ctx, deep);
  assert.equal(calls, 20);
  assert.match(complete.pages.at(-2)!.url, /condition1/);
  assert.match(complete.pages.at(-1)!.url, /condition2/);
  const ignored = await researchTrip({ overview: "", focus: ["another"] }, ctx, complete);
  assert.equal(calls, 20);
  assert.equal(ignored.pages.length, complete.pages.length);
});

test("calendar translations never authorize another month, time or amount", () => {
  const { r, venue, rule } = fixture();
  const quote = "November 21 | 16:35 · 十二月 | 16:28";
  venue.text = quote;
  delete rule.hours;
  rule.kind = "background";
  rule.quote = quote;
  rule.claim = "11月21日为16:35，12月为16:28";
  assert.deepEqual(checkGuide(r), []);
  for (const claim of ["10月21日为16:35", "11月21日为16:21", "价格为12元"]) {
    rule.claim = claim;
    assert.match(checkGuide(r).join(" "), /数字/);
  }
});

test("transient provider failures stay internal while trip-specific gaps remain visible", () => {
  const { r } = fixture();
  r.research.diagnostics = ["页面未能读取 · timed_out"];
  const guide = assemble(r);
  assert.deepEqual(guide.gaps, r.research.gaps);
  assert.doesNotMatch(JSON.stringify(guide), /timed_out|diagnostics/);
});

test("an exact table row can sit between numbers without joining or truncating them", () => {
  const { r, venue } = fixture();
  const quote = "02-07 | 08:15 | 57\n02-08 | 08:30 | 61";
  venue.text += "\n02-06 | 08:10 | 53\n" + quote + "\n02-09 | 09:00 | 62";
  const fact = {
    kind: "historical" as const,
    sourceId: venue.id,
    claim: "表格中有两天的历史记录",
    quote,
  };
  r.draft.activities[0]!.facts.push(fact);
  assert.deepEqual(checkGuide(r), []);
  for (const wrong of [
    quote.slice(1),
    quote.slice(0, -1),
    quote.replace("57", "59"),
    quote.replace("\n", ""),
  ]) {
    fact.quote = wrong;
    assert.match(checkGuide(r).join(" "), /引文与原文不符/);
  }
});
