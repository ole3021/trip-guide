import assert from "node:assert/strict";
import test from "node:test";
import { briefSchema, draftSchema, type Review } from "../src/contract.ts";
import { assemble, deliver, renderGuide } from "../src/deliver.ts";
import { historicalGuide, suzhou } from "./fixtures/suzhou.ts";
import { checkCommitments, checkGuide } from "../src/validate.ts";

test("historical guide separates sessions, suggestions, reservations and repeat visits", () => {
  const { draft, brief } = suzhou;
  draftSchema.parse(draft);
  briefSchema.parse(brief);
  assert.deepEqual(checkGuide(suzhou), []);
  const guide = historicalGuide(suzhou);
  const prose = renderGuide(guide);
  assert.match(prose, /历史模拟/);
  assert.match(prose, /模拟预约 09:00–10:00/);
  assert.match(prose, /建议 13:00–15:30.*公告场次 13:30–15:30/);
  assert.match(prose, /现场购票不保证有座/);
  assert.match(prose, /演出时间及购票规则不适用于展览/);
  assert.equal(guide.arrangements.find((a) => a.id === "exhibit")?.session, undefined);
  const walks = guide.arrangements
    .filter((a) => a.id === "afternoon" || a.id === "dawn")
    .map((row) => guide.activities.find((activity) => activity.id === row.activityId)!);
  assert.deepEqual(walks.map((a) => a.placeId), ["pingjiang", "pingjiang"]);
  assert.deepEqual(walks.map((a) => a.name), ["平江路 · 在巷口拍倒影", "平江路 · 清晨拍水巷空镜"]);
  assert.deepEqual(
    guide.groups.map((g) => g.pool.length),
    [2, 5, 2],
  );
  assert.deepEqual(guide.groups[1]?.selected, ["visit", "listen", "afternoon"]);
  assert.equal(guide.availability, "unknown");
  assert.doesNotMatch(JSON.stringify(guide), /"quote"|"evidence"|"text"|"focus"|"progress"/);
  assert.ok(
    guide.sources.every((s) => s.retrievedAt.endsWith("Z") && s.url.startsWith("https://")),
  );
  assert.notEqual(assemble(suzhou).version, guide.version);
  const copy = structuredClone(guide);
  copy.activities[0]!.risks = ["雨后路滑。", "人多时难以停留。"];
  assert.match(renderGuide(copy), /雨后路滑。人多时难以停留。/);
});

test("8,150 possible ordered subsets include explicit empty choices without changing the original", () => {
  function subsets(ids: string[]): string[][] {
    return [
      [],
      ...ids.flatMap((id) =>
        subsets(ids.filter((other) => other !== id)).map((rest) => [id, ...rest]),
      ),
    ];
  }
  const guide = historicalGuide(suzhou);
  const [fri, sat, sun] = guide.groups.map((g) => subsets(g.pool));
  const plans = new Set<string>();
  for (const a of fri!)
    for (const b of sat!) for (const c of sun!) plans.add(JSON.stringify([a, b, c]));
  assert.equal(plans.size, 8150);
  assert.ok(plans.has(JSON.stringify([["dusk"], ["visit", "exhibit", "tea", "afternoon"], []])));
  assert.ok(plans.has("[[],[],[]]"));
  assert.deepEqual(guide.groups[2]!.selected, ["farewell"]);
});

function altered(change: (r: Review) => void) {
  const copy = structuredClone(suzhou);
  change(copy);
  return copy;
}

for (const [name, edit, pattern] of [
  ["duplicate group membership", (r) => r.draft.groups[0]!.pool.push("listen"), /重复分组/],
  ["cross-group selection", (r) => r.draft.groups[0]!.selected.push("visit"), /跨组/],
  ["late arrival", (r) => (r.draft.arrangements[2]!.suggested!.start = "10:20"), /入场/],
  ["missing booking", (r) => delete r.draft.arrangements[2]!.fixedId, /遗漏/],
  ["changed performance", (r) => (r.draft.arrangements[3]!.session!.end = "16:00"), /场次/],
  [
    "copying same-site session",
    (r) => (r.draft.arrangements[4]!.session = r.draft.arrangements[3]!.session),
    /场次/,
  ],
  ["past notice", (r) => (r.draft.arrangements[3]!.announcement!.last = "2025-06-15"), /公告/],
  ["fabricated source", (r) => (r.draft.activities[3]!.facts[0]!.sourceId = "ghost"), /依据缺失/],
  [
    "invented price",
    (r) => (r.draft.arrangements[3]!.announcement!.details[1]!.claim = "票价 899"),
    /数字/,
  ],
  ["unverified admission", (r) => (r.draft.intro = "保证有座"), /余票/],
  ["unverified booking", (r) => (r.draft.intro = "已预约茶馆"), /预约状态/],
  ["conflict", (r) => (r.draft.arrangements[6]!.suggested!.start = "15:15"), /时间冲突/],
  ["not enough transfer time", (r) => (r.draft.arrangements[6]!.transferMinutes = 45), /交通余量/],
  ["walking limit", (r) => (r.brief.limits[0]!.maxWalkingMinutes = 20), /步行/],
  ["cross-group alternative", (r) => r.draft.arrangements[3]!.alternatives!.push("night"), /备选/],
  ["self alternative", (r) => r.draft.arrangements[3]!.alternatives!.push("listen"), /备选/],
  ["selected alternative", (r) => r.draft.arrangements[3]!.alternatives!.push("visit"), /备选/],
  ["alternative chain", (r) => (r.draft.arrangements[4]!.alternatives = ["tea"]), /备选/],
  ["unknown alternative", (r) => r.draft.arrangements[3]!.alternatives!.push("unknown"), /备选/],
  ["unexplained detour", (r) => (r.draft.places[4]!.area = "山塘"), /折返/],
  ["private address", (r) => (r.draft.title = "我家在杭州某路7号"), /私人信息/],
  ["order number", (r) => (r.draft.activities[0]!.check = "订单号 1234567"), /私人信息/],
  [
    "secret reference",
    (r) => (r.research.pages[0]!.url = "https://example.org/?token=secret"),
    /网址/,
  ],
] satisfies [string, (r: Review) => void, RegExp][]) {
  test("reject " + name, () => assert.match(checkGuide(altered(edit)).join("\n"), pattern));
}

test("return to a previously visited area requires a specific reason", () => {
  const r = altered((r) => {
    r.draft.places[4]!.area = "山塘";
    r.draft.arrangements[7]!.returnReason = "只有周日才可进入预约场地。";
  });
  assert.deepEqual(checkGuide(r), []);
});

test("a user booking needs a matching original statement and times", () => {
  const r = structuredClone(suzhou);
  const req = r.brief.fixed[0]!;
  assert.deepEqual(checkCommitments(r.brief, [req.evidence]), []);
  assert.match(checkCommitments(r.brief, ["想去苏博"]).join(" "), /原输入/);
  req.evidence = "还没有预约苏博本馆";
  assert.match(checkCommitments(r.brief, [req.evidence]).join(" "), /已预约.*预约时段/);
});

for (const mode of ["free", "area"] as const) {
  test(mode + " without coordinates, dates or artificial times", () => {
    const r = altered(({ brief, draft }) => {
      Object.assign(brief, { mode, dates: [], fixed: [], limits: [] });
      for (const g of draft.groups) delete g.date;
      for (const a of draft.arrangements) {
        delete a.suggested;
        delete a.session;
        delete a.announcement;
        delete a.fixedId;
      }
      for (const a of draft.activities) a.facts = [];
      delete draft.activities[0]!.placeId;
    });
    assert.deepEqual(checkGuide(r), []);
    delete r.points;
    const g = assemble(r);
    assert.ok(g.places.every((p) => !p.point));
    assert.doesNotMatch(JSON.stringify(g), /"date"|"suggested"|"session"|"booking"/);
    assert.ok(renderGuide(g).includes(g.activities[0]!.how));
    assert.match(
      renderGuide(g),
      /建议顺序.*\n\n1\. .*隔窗看庭院\n2\. .*听苏州评弹.*备选 .*看展.*茶\n3\. .*巷口拍倒影.*备选 .*茶/,
    );
    if (mode === "free") assert.doesNotMatch(renderGuide(g), / → /);
    r.draft.arrangements[0]!.suggested = { start: "12:00", end: "13:00" };
    assert.match(checkGuide(r).join(" "), /无日期/);
  });
}

test("interrupted delivery preserves local Markdown, resume completes JSON and never overwrites user edits", async () => {
  const files = new Map<string, string>();
  let fail = true;
  const ctx = {
    runId: "run-x",
    signal: new AbortController().signal,
    get storage(): never {
      throw new Error("Local delivery must not access the Loom Store");
    },
    fs: {
      async stat({ path }: { path: string }) {
        return files.has(path) ? { type: "file" as const, size: 1 } : null;
      },
      async read({ path }: { path: string }) {
        return files.get(path)!;
      },
      async write({
        path,
        content,
        deliver,
      }: {
        path: string;
        content: string;
        deliver?: boolean;
      }) {
        if (fail && path.endsWith(".json")) throw new Error("storage full");
        assert.equal(deliver, true);
        assert.equal(files.has(path), false);
        files.set(path, content);
      },
    },
  };
  const invalid = altered((r) => r.draft.groups[0]!.selected.push("unknown"));
  assert.equal((await deliver(invalid, ctx)).data.status, "needs_revision");
  assert.equal(files.size, 0);
  await assert.rejects(deliver(suzhou, ctx), /storage full/);
  assert.equal(files.size, 1);
  fail = false;
  const first = await deliver(suzhou, ctx);
  const guide = JSON.parse(files.get("trip-guide-run-x/guide.json")!);
  assert.equal(guide.example, false);
  assert.deepEqual(first.data, { status: "saved", version: guide.version, issues: [] });
  assert.equal(files.size, 2);
  assert.deepEqual(await deliver(suzhou, ctx), first);
  files.set("trip-guide-run-x/guide.md", "my edits");
  await assert.rejects(deliver(suzhou, ctx), /保留/);
  assert.equal(files.get("trip-guide-run-x/guide.md"), "my edits");
});

test("a booking at 19:00 cannot confirm morning entry at 09:00", () => {
  const copy = structuredClone(suzhou);
  const booked = copy.brief.fixed[0]!;
  booked.evidence = "已约苏博本馆 19:00–20:00";
  assert.match(checkCommitments(copy.brief, [booked.evidence]).join(" "), /预约时段/);
});

test("reader controls do not authorize skipping commitments or adding activities", () => {
  const guide = assemble(suzhou);
  const text = renderGuide(guide);
  assert.doesNotMatch(text, /可以换、加、跳过|把一天留空/);
  assert.match(text, /保留.*预约.*重新核对.*交通/);
  assert.match(text, /删去安排不会取消预约，时间不会自动顺延/);
});
