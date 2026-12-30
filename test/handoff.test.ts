import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assemble, renderGuide } from "../src/deliver.ts";
import { guideSchema } from "../src/contract.ts";
import { historicalGuide, suzhou } from "./fixtures/suzhou.ts";
import { checkGuide } from "../src/validate.ts";

test("a reader accepts the exported contract, not unpublished evidence or incidental fields", () => {
  const guide = historicalGuide(suzhou);
  assert.deepEqual(guideSchema.parse(guide), guide);
  assert.equal(guideSchema.safeParse({ ...guide, progress: [] }).success, false);
  assert.equal(guideSchema.safeParse({ ...guide, sources: suzhou.research.pages }).success, false);
  assert.equal(
    guideSchema.safeParse({ ...guide, activities: suzhou.draft.activities }).success,
    false,
  );
  assert.deepEqual(
    guide.groups.map((g) => g.pool.length),
    [2, 5, 2],
  );
  assert.deepEqual(
    guide.places.map((p) => p.point?.precision),
    [undefined, "area", "area", "area", "area"],
  );
  assert.equal(guide.places[2]!.point!.preferredSystem, "GCJ02");
  assert.equal(
    renderGuide(guide),
    readFileSync(new URL("./fixtures/suzhou.md", import.meta.url), "utf8"),
  );
});

test("the Suzhou cards and explanatory questions come straight from the delivered guide", () => {
  const guide = guideSchema.parse(historicalGuide(suzhou));
  assert.equal(guide.title, "苏州三日");
  assert.deepEqual(
    guide.groups.map((g) => g.title),
    ["七里山塘", "东北街与平江路", "古城清晨"],
  );
  assert.equal(new Set(guide.activities.map((a) => a.name)).size, 9);
  for (const item of guide.activities) {
    assert.match(item.name, /^.+ · .+$/u);
    assert.ok(item.summary.length <= 32 && item.check.length <= 32);
    assert.ok(item.notes.length >= 2);
    assert.notEqual(item.notes[0]!.label, item.notes[1]!.label);
    assert.doesNotMatch(JSON.stringify(item.notes), /\d{2}:\d{2}|黄金印|购票方式|刚才|上一站/);
  }
  const story = guide.activities.find((a) => a.id === "story")!;
  assert.match(story.notes[0]!.label, /听不懂苏州话/);
  assert.match(story.notes[1]!.body, /认准一个角色/);
  assert.doesNotMatch(JSON.stringify(guide.preparation), /书场|展厅|游船|入场/);
});

test("the unverified boat stays in the pool while the exhibition has its own entry rule", () => {
  const guide = guideSchema.parse(historicalGuide(suzhou));
  const boat = guide.arrangements.find((a) => a.id === "night")!;
  assert.match(boat.pending!, /当晚是否开航/);
  assert.ok(!boat.suggested && !boat.session && !boat.announcement);
  const friday = guide.groups[0]!;
  assert.ok(friday.pool.includes(boat.id) && !friday.selected.includes(boat.id));
  assert.ok(!guide.arrangements.some((a) => a.alternatives?.includes(boat.id)));
  assert.match(renderGuide(guide), /### 待核实 · 山塘河 · 乘船看夜景/);
  const exhibit = guide.arrangements.find((a) => a.id === "exhibit")!;
  const activity = guide.activities.find((a) => a.id === exhibit.activityId)!;
  assert.equal(exhibit.pending, undefined);
  assert.ok(guide.arrangements.find((a) => a.id === "listen")!.alternatives?.includes(exhibit.id));
  assert.equal(activity.facts.find((f) => f.kind === "standing")!.lastAdmission, "16:30");
  assert.match(activity.check, /单独确认展厅当天/);
});

test("a retained activity without an entry time is visible without implying a reservation", () => {
  const copy = structuredClone(suzhou);
  const fixed = copy.brief.fixed[0]!;
  delete fixed.window;
  fixed.reserved = false;
  fixed.evidence = "周六务必保留苏博本馆";
  assert.deepEqual(checkGuide(copy), []);
  const guide = guideSchema.parse(assemble(copy));
  const visit = guide.arrangements.find((a) => a.id === "visit")!;
  assert.equal(visit.retained, true);
  assert.equal(visit.booking, undefined);
  assert.match(renderGuide(guide), /建议 09:15–11:15.*原定保留/);
  assert.doesNotMatch(renderGuide(guide), /模拟预约|自行确认的预约/);
});

test("an unordered day can keep a booking without inventing a schedule", () => {
  const copy = structuredClone(suzhou);
  const sat = copy.draft.groups[1]!;
  sat.unordered = true;
  for (const row of copy.draft.arrangements) if (sat.pool.includes(row.id)) delete row.suggested;
  assert.deepEqual(checkGuide(copy), []);
  const text = renderGuide(historicalGuide(copy))
    .split("## 2026-06-06")[1]!
    .split("## 2026-06-07")[0]!;
  assert.match(text, /自由挑选/);
  assert.doesNotMatch(text, / → |建议 \d\d:/);
  assert.match(text, /模拟预约 09:00–10:00/);
  assert.match(text, /公告场次 13:30–15:30/);
});

test("the initial recommendation cannot be empty or schedule less than the visit needs", () => {
  const copy = structuredClone(suzhou);
  const fixed = copy.draft.arrangements[2]!;
  fixed.durationMinutes = 155;
  assert.match(checkGuide(copy).join(" "), /时长/);
  fixed.durationMinutes = 95;
  copy.brief.fixed = [];
  delete fixed.fixedId;
  for (const item of copy.draft.arrangements) delete item.alternatives;
  for (const group of copy.draft.groups) group.selected = [];
  assert.match(checkGuide(copy).join(" "), /首选/);
});

test("a same-year announcement for another month or with different dates cannot support this visit", () => {
  const copy = structuredClone(suzhou);
  const source = copy.research.pages.find((p) => p.id === "show")!;
  const fact = copy.draft.arrangements.find((a) => a.id === "listen")!.announcement!;
  source.text = source.text.replaceAll("6月", "7月");
  fact.quote = fact.quote.replaceAll("6月", "7月");
  assert.match(checkGuide(copy).join(" "), /场次/);
});

test("on a timed day, a stop without a start time must still fit before a fixed session", () => {
  const copy = structuredClone(suzhou);
  const museum = copy.draft.arrangements[2]!;
  delete museum.suggested;
  assert.deepEqual(checkGuide(copy), []);
  museum.durationMinutes = 220;
  assert.match(checkGuide(copy).join(" "), /时间冲突/);
});

test("a second excerpt of the same dated announcement can carry the price", () => {
  const copy = structuredClone(suzhou);
  const show = copy.draft.arrangements.find((a) => a.id === "listen")!.announcement!;
  show.details.push({
    claim: "普通票 10 元",
    quote: "普通票10，状元桌20",
  });
  assert.deepEqual(checkGuide(copy), []);
  show.sourceId = "museum";
  assert.match(checkGuide(copy).join(" "), /依据缺失/);
});

test("public web sources with internationalized domains work in a standalone reader", () => {
  const guide = historicalGuide(suzhou);
  for (const host of ["博物馆.中国", "xn--fiqs8s.example.xn--fiqs8s"]) {
    guide.sources[0]!.url = "https://" + host + "/visit";
    assert.deepEqual(guideSchema.parse(guide), guide);
  }
  for (const host of ["localhost", "127.0.0.1", "private.lan", "private.home.arpa", "user@博物馆.中国"]) {
    guide.sources[0]!.url = "https://" + host + "/visit";
    assert.equal(guideSchema.safeParse(guide).success, false);
  }
});

test("an entirely unverified pool asks for missing conditions without forcing a selection", () => {
  const guide = historicalGuide(suzhou);
  for (const group of guide.groups) group.selected = [];
  for (const item of guide.arrangements) {
    item.pending = "能否满足步行限制尚未核实";
    item.retained = false;
    delete item.alternatives;
    delete item.booking;
  }
  const result = guideSchema.safeParse(guide);
  assert.equal(result.success, false);
  assert.match(result.error.message, /所有候选.*待核实.*比较/);
});
