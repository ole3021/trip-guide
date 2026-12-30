import assert from "node:assert/strict";
import test from "node:test";
import {
  clean,
  publicSource,
  readRequest,
  relevance,
  researchTrip,
  safeText,
} from "../src/research.ts";
import { suzhou } from "./fixtures/suzhou.ts";

test("counted lodging options remain public while home disclosures stay private", () => {
  assert.equal(safeText("比较两家住宿的停车和行李方案。"), true);
  for (const text of [
    "家住宿迁",
    "我家住附近",
    "张三家住宿迁",
    "这家住址",
    "两家住宿的订单号 ABC123",
  ]) {
    assert.equal(safeText(text), false, text);
  }
});

test("notes alone, combined request and privacy filtering", async () => {
  const fs = {
    async read() {
      return "保留苏博，订单号 ABC123。\n看看平江路";
    },
  };
  const notes = await readRequest({ files: ["/notes.md"] }, fs);
  assert.match(notes.notes[0]!, /保留苏博/);
  assert.doesNotMatch(JSON.stringify(notes), /ABC123/);
  assert.deepEqual(
    (await readRequest({ prompt: "想慢一点", files: ["/a.txt"] }, fs)).notes,
    notes.notes,
  );
  await assert.rejects(readRequest({}, fs), /描述/);
  await assert.rejects(readRequest({ files: ["/b.pdf"] }, fs), /支持/);
});

test("booking notes keep the visit but withhold labeled identifiers from prompts and guides", async () => {
  for (const label of [
    "Booking reference is AA-789",
    "Booking ref. AA-789",
    "预约号码：AA-789",
    "Reservation number is: AA-789",
    "Confirmation code: #AA-789",
    "Ticket no. AA-789",
    "Order ID is AA-789",
    "Record locator is AA-789",
    "Booking reference number: AA-789",
    "PNR: AA-789",
    "Passport number: AA-789",
    "Passport No. AA-789",
    "护照号码为 AA-789",
    "订单 AA-789",
    "订单 ID：AA-789",
    "订单号码：AA-789",
    "预约编号是：AA-789",
  ]) {
    const line = "Museum 2027-05-12 14:30 " + label;
    const result = await readRequest(
      { prompt: line, files: ["/notes.md"] },
      {
        async read() {
          return label + ", Museum 2027-05-12 14:30";
        },
      },
    );
    for (const text of [result.prompt, ...result.notes]) {
      assert.doesNotMatch(text, /AA-789/, label);
      assert.match(text, /Museum 2027-05-12 14:30/, label);
    }
    assert.equal(safeText(line), false, label);
  }
  assert.equal(publicSource("https://example.org/passport-number/AA-789"), false);
});

test("spaced credential numbers are removed without swallowing the next clock or date", () => {
  for (const text of ["Passport no. AB 123456", "Booking ID: 123 456 789", "订单 ID：AB12345"]) {
    const result = clean(text + " 2027-05-12 14:30");
    assert.doesNotMatch(result, /AB|123|456|789/);
    assert.match(result, /2027-05-12 14:30/);
    assert.match(clean(text + " 09:30"), /09:30/);
  }
});

test("ordinary timing and ticket questions survive privacy filtering", () => {
  for (const line of [
    "同一订单中部分观众可办理退票。",
    "行程有变化，能不能取消订单？",
    "Can I get a ticket now?",
    "Can I change my booking now?",
    "Check the ticket notice before entry",
    "Arrive early in order not to queue",
    "Do I need a passport to enter?",
  ]) {
    assert.equal(clean(line), line);
    assert.equal(safeText(line), true);
  }
});

test("public links exclude credentials, private addresses and tokens", () => {
  for (const url of [
    "http://localhost/a",
    "http://127.0.0.1",
    "file:///etc",
    "https://me@example.com/test",
    "https://example.com/?token=secret",
  ]) {
    assert.equal(publicSource(url), false);
  }
  assert.ok(publicSource(suzhou.research.pages[0]!.url));
});

test("search first, read once per URL, store original pages locally and never trust snippets", async () => {
  const calls: string[] = [];
  const original: unknown[] = [];
  const received = "2026-12-28T03:02:00Z";
  const research = await researchTrip(suzhou.brief, {
    signal: new AbortController().signal,
    storage: {
      async set(_, value) {
        original.push(value);
      },
    },
    web: {
      async search({ query }) {
        calls.push(query);
        return {
          status: "ok",
          retrievedAt: received,
          results: [
            { url: "https://example.org/a", snippet: "保证有票", title: "A" },
            { url: "https://example.org/b", snippet: "保证有票", title: "B" },
          ],
        };
      },
      async read({ url }) {
        calls.push(url);
        if (url.endsWith("/b")) return { status: "timed_out" };
        return { status: "ok", url, text: "只在现场购票", retrievedAt: received, truncated: true };
      },
    },
  });
  assert.deepEqual(calls, [
    suzhou.brief.overview,
    ...suzhou.brief.focus,
    "https://example.org/a",
    "https://example.org/b",
  ]);
  assert.equal(research.pages.length, 1);
  assert.equal(research.pages[0]!.text, "只在现场购票");
  assert.equal(original.length, 1);
  assert.doesNotMatch(JSON.stringify(research), /保证有票/);
  assert.match(research.diagnostics![0]!, /timed_out/);
  assert.deepEqual(research.gaps, []);
});

test("unconfigured web and unsafe queries explicitly degrade, cancellation propagates", async () => {
  const controller = new AbortController();
  const brief = { ...suzhou.brief, overview: "我家在私人地址" };
  const context = {
    signal: controller.signal,
    storage: {
      async set() {
        assert.fail();
      },
    },
    web: {
      async search({ query }: { query: string }) {
        assert.equal(query, brief.focus[0]);
        return { status: "not_configured" as const };
      },
      async read() {
        return assert.fail();
      },
    },
  };
  const result = await researchTrip(brief, context);
  assert.deepEqual(result.pages, []);
  assert.match(result.diagnostics![0]!, /已跳过/);
  assert.match(result.gaps.join("\n"), /未配置网页检索/);
  controller.abort();
  await assert.rejects(researchTrip(brief, context), /abort/i);
});

test("the second pass follows the chosen alternative, keeps source IDs and skips repeated pages", async () => {
  const calls: string[] = [];
  const saved: string[] = [];
  const retrievedAt = "2026-12-28T03:10:00Z";
  const input = { overview: "苏州当季", focus: ["雨天看展", "独立茶馆"] };
  const host = {
    signal: new AbortController().signal,
    storage: {
      async set(key: string) {
        saved.push(key);
      },
    },
    web: {
      async search({ query }: { query: string }) {
        calls.push(query);
        const paths = query === input.overview ? ["a"] : query === "雨天看展" ? ["a", "b"] : ["c"];
        return {
          status: "ok" as const,
          retrievedAt,
          results: paths.map((path) => ({
            url: "https://example.org/" + path,
            title: path,
            snippet: "不使用的摘要",
          })),
        };
      },
      async read({ url }: { url: string }) {
        calls.push(url.split("/").pop()!);
        return {
          status: "ok" as const,
          url,
          retrievedAt,
          text: "仅以场馆公告为准",
          truncated: false,
        };
      },
    },
  };
  const initial = await researchTrip({ ...input, focus: [] }, host);
  const deep = await researchTrip(input, host, initial);
  assert.deepEqual(calls, ["苏州当季", "a", "雨天看展", "独立茶馆", "b", "c"]);
  assert.deepEqual(saved, ["source-s1", "source-s2", "source-s3"]);
  assert.equal(initial.pages.length, 1);
  assert.equal(deep.pages.length, 3);
  assert.equal(deep.pages[0]?.url, initial.pages[0]?.url);
});

test("the stop request survives redaction in the same clause", async () => {
  const request = await readRequest(
    { prompt: "/stop 订单号 SECRET。想安静喝茶。" },
    {
      async read() {
        throw Error("unexpected read");
      },
    },
  );
  assert.match(request.prompt, /^\/stop /);
  assert.doesNotMatch(request.prompt, /SECRET/);
});

test("changing destination and following up keeps retired source IDs reserved", async () => {
  const keys = new Set<string>();
  const ctx = {
    signal: new AbortController().signal,
    storage: {
      async set(key: string) {
        assert.ok(!keys.has(key), key);
        keys.add(key);
      },
    },
    web: {
      async search({ query }: { query: string }) {
        return {
          status: "ok" as const,
          retrievedAt: "2027-01-01T00:00:00Z",
          results: [1, 2].map((n) => ({
            title: query,
            url: "https://example.org/" + query + n,
            snippet: "",
          })),
        };
      },
      async read({ url }: { url: string }) {
        return {
          url,
          status: "ok" as const,
          retrievedAt: "2027-01-01T00:00:00Z",
          truncated: false,
          text: "公开资料",
        };
      },
    },
  };
  const initial = await researchTrip({ overview: "one", focus: [], experience: ["old"] }, ctx);
  const changed = await researchTrip(
    { overview: "two", focus: ["a", "b", "c", "d", "e", "f"], experience: ["field", "local"] },
    ctx,
    initial,
    true,
    3,
  );
  const result = await researchTrip({ overview: "", focus: ["more"] }, ctx, changed);
  assert.equal(result.requests, 20);
  assert.deepEqual(
    result.pages.map((p) => p.id),
    Array.from({ length: 9 }, (_, i) => "s" + (i + 3)),
  );
  assert.ok(result.checks?.some((c) => c.status === "deferred"));
  assert.ok(result.checks?.every((c) => !["one", "old"].includes(c.query)));
  assert.ok(result.checks?.filter((c) => c.status === "read").every((c) => c.sourceIds.length > 0));
});

test("reserve first checks for each delegated decision and account for overflow", async () => {
  const priority = Array.from({ length: 7 }, (_, i) => "venue " + i);
  const calls: string[] = [];
  const outcome = await researchTrip(
    {
      overview: "region",
      priority,
      focus: [...priority, "extra"],
      experience: ["field", "visitor"],
    },
    {
      web: {
        async search({ query }) {
          calls.push(query);
          return { status: "ok", retrievedAt: "2026-06-01T00:00:00Z", results: [] };
        },
        async read() {
          assert.fail("no results");
        },
      },
      signal: new AbortController().signal,
      storage: {
        async set() {
          assert.fail("no pages");
        },
      },
    },
    { pages: [], requests: 4, gaps: [] },
    false,
    3,
  );
  assert.deepEqual(calls, priority.slice(0, 6));
  assert.deepEqual(
    outcome.checks?.filter((c) => c.status === "deferred").map((c) => c.query),
    ["venue 6", "field", "visitor", "extra"],
  );
});

test("remove traveler and messaging labels before planning and preserve the destination", async () => {
  const { prompt, notes } = await readRequest(
    { prompt: "旅客姓名：测试甲。杭州散步", files: ["/notes.md"] },
    {
      async read() {
        return "拍照（微信号：example_visitor），Guest Name: Alex Example，护照：Ｅ１２３４５６７８。";
      },
    },
  );
  assert.match(prompt, /杭州散步/);
  assert.match(notes[0]!, /拍照/);
  assert.doesNotMatch(JSON.stringify({ prompt, notes }), /测试甲|visitor|Alex|１２３４５/);
});

test("multi-part queries rank both ends above a nearby place, even without word breaks", () => {
  const score = relevance("青岚港到白沙岛 轮渡");
  const partial = { title: "青岚港轮渡", snippet: "青岚港至北岸时刻" };
  const both = { title: "白沙岛轮渡", snippet: "从青岚港出发" };
  assert.ok(score(both) > score(partial));
  assert.ok(score({ title: "白沙岛轮渡往返青岚港" }) > score(both));
  assert.equal(
    score({ title: "广告", snippet: "青岚港".repeat(50) }),
    score({ title: "广告", snippet: "青岚港" }),
  );
  const en = relevance("Oslo Bergen Train");
  assert.ok(en({ title: "Train Times", snippet: "Oslo – Bergen" }) > en({ title: "Train Times" }));
});
