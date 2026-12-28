import assert from "node:assert/strict";
import test from "node:test";
import { z } from "@intloom/loom-sdk/zod";
import { draftSchema, guideSchema, featureLabels, type Review } from "../src/contract.ts";
import { assemble, choicesFor, renderGuide } from "../src/deliver.ts";
import { suzhou } from "../src/suzhou.ts";
import { checkGuide } from "../src/validate.ts";

test("feature keys are ordered, short, unique and independent of presentation", () => {
  assert.deepEqual(Object.keys(featureLabels), [
    "relax",
    "food",
    "tea",
    "coffee",
    "photography",
    "scenery",
    "stroll",
    "hiking",
    "exhibition",
    "performance",
    "heritage",
    "festival",
    "boat",
    "market",
    "craft",
    "interactive",
  ]);
  assert.equal(
    Object.values(featureLabels).join(""),
    "休憩美食品茶咖啡摄影赏景漫步徒步看展演出访古节庆游船市集手作互动",
  );
  const guide = assemble(suzhou, true);
  const first = guide.activities[0]!;
  for (const bad of [
    { features: [] },
    { features: ["tea", "tea"] },
    { features: ["unknown"] },
    { features: ["tea", "relax", "coffee", "food"] },
    { summary: " " },
    { summary: "a".repeat(161) },
    { color: "red" },
    { icon: "cup" },
  ]) {
    const activities = [{ ...first, ...bad }, ...guide.activities.slice(1)];
    assert.equal(guideSchema.safeParse({ ...guide, activities }).success, false);
  }
  const draft = structuredClone(suzhou.draft);
  draft.arrangements[3]!.alternatives = ["tea", "tea"];
  assert.equal(draftSchema.safeParse(draft).success, false);
  const schema = JSON.stringify(z.toJSONSchema(guideSchema));
  assert.match(schema, /"uniqueItems":true/);
  assert.doesNotMatch(schema, /"trigger"|"when"|"quote"|"fixedId"|"icon"|"color"/);
});

test("both filters keep shared tea visible, preserve edits and leave unrelated extras in the pool", () => {
  const guide = assemble(suzhou, true);
  const original = structuredClone(guide);
  const saturday = guide.groups[1]!;
  const edit = ["tea", "exhibit", "visit"];
  for (const forId of ["listen", "afternoon"]) {
    assert.deepEqual(choicesFor(guide, saturday, { forId, feature: "tea", selected: edit }), [
      { id: "tea", selected: true },
    ]);
  }
  assert.deepEqual(choicesFor(guide, saturday, { forId: "listen", feature: "exhibition" }), [
    { id: "exhibit", selected: false },
  ]);
  assert.deepEqual(choicesFor(guide, saturday, { feature: "exhibition" }), [
    { id: "visit", selected: true },
    { id: "exhibit", selected: false },
  ]);
  assert.deepEqual(choicesFor(guide, saturday, { forId: "afternoon", feature: "exhibition" }), []);
  assert.deepEqual(choicesFor(guide, saturday, { feature: "coffee" }), []);
  assert.deepEqual(choicesFor(guide, saturday, { forId: "dusk" }), []);
  assert.deepEqual(
    choicesFor(guide, saturday).map((c) => c.id),
    saturday.pool,
  );
  assert.deepEqual(choicesFor(guide, guide.groups[0]!, { feature: "boat" }), [
    { id: "night", selected: false },
  ]);
  assert.ok(choicesFor(guide, saturday, { selected: [] }).every((c) => !c.selected));
  assert.deepEqual(edit, ["tea", "exhibit", "visit"]);
  assert.deepEqual(guide, original);
});

test("one museum can fit two picks, including one sharing a restriction, without a fallback rule", () => {
  const copy = structuredClone(suzhou);
  copy.draft.arrangements[6]!.alternatives!.push("exhibit");
  const display = copy.draft.activities[4]!;
  display.risks.push(...copy.draft.activities[3]!.risks);
  assert.deepEqual(checkGuide(copy), []);
  const guide = assemble(copy, true);
  for (const forId of ["listen", "afternoon"]) {
    assert.deepEqual(choicesFor(guide, guide.groups[1]!, { forId, feature: "exhibition" }), [
      { id: "exhibit", selected: false },
    ]);
  }
  assert.equal(guide.arrangements.filter((a) => a.id === "exhibit").length, 1);
  copy.draft.arrangements[4]!.durationMinutes = 65;
  assert.match(checkGuide(copy).join(" "), /afternoon 与备选 exhibit 时段不兼容/);
});

test("a dated program never leaks to the same activity on another date or the shared venue", () => {
  const copy = structuredClone(suzhou);
  copy.draft.groups[2]!.pool.push("extra");
  copy.draft.arrangements.push({
    id: "extra",
    activityId: "story",
    idea: "单独核对演出。",
    durationMinutes: 120,
    walkingMinutes: 10,
    transferMinutes: 0,
  });
  assert.deepEqual(checkGuide(copy), []);
  const guide = assemble(copy, true);
  const show = guide.arrangements.find((a) => a.id === "listen")!;
  assert.match(JSON.stringify(show.announcement), /黄金印/);
  assert.doesNotMatch(
    JSON.stringify({ ...guide, arrangements: guide.arrangements.filter((a) => a !== show) }),
    /黄金印|状元桌/,
  );
  assert.ok(guide.sources.some((s) => s.id === show.announcement!.sourceId));
  const prose = renderGuide(guide);
  assert.match(prose, /2026-06-01 至 2026-06-15.*黄金印.*\[\^show\].*水牌/);
  assert.match(prose, /听不懂苏州话怎么办/);
  assert.match(prose, /明末清初.*方言.*评话.*弹词/s);
  assert.match(prose, /休憩 · 品茶/);
  assert.doesNotMatch(
    JSON.stringify(guide.activities.find((a) => a.id === "break")),
    /摄影|照片|刚才|拍照/,
  );
  assert.equal(
    guideSchema.safeParse({
      ...guide,
      arrangements: [{ ...show, announcement: copy.draft.arrangements[3]!.announcement }],
    }).success,
    false,
  );
  copy.draft.activities[4]!.name = "看《书场旧影》主题展";
  assert.deepEqual(checkGuide(copy), []);
});

for (const [name, edit, pattern] of [
  [
    "a morning entry linked to night hours",
    (r) => {
      r.draft.arrangements[2]!.alternatives = ["tea"];
      r.draft.arrangements[5]!.suggested = { start: "19:00", end: "20:00" };
      r.brief.limits = [];
    },
    /visit 与备选 tea 时段不兼容/,
  ],
  [
    "night opening hours without a suggested visit",
    (r) => {
      r.brief.limits = [];
      r.research.pages.find((p) => p.id === "venue")!.text = "仅夜间 19:00-21:00 开放";
      r.draft.activities[4]!.facts[0] = {
        sourceId: "venue",
        kind: "standing",
        claim: "仅夜间开放",
        quote: "仅夜间 19:00-21:00 开放",
        hours: { start: "19:00", end: "21:00" },
      };
    },
    /listen 与备选 exhibit 时段不兼容/,
  ],
  [
    "unsupported opening time",
    (r) => (r.draft.activities[4]!.facts[0]!.hours!.start = "10:00"),
    /开放时段/,
  ],
  ["a program in a reusable title", (r) => (r.draft.activities[3]!.name = "听《黄金印》"), /篇目/],
  [
    "a title invented from the right page",
    (r) => (r.draft.arrangements[3]!.announcement!.details[0]!.claim = "《另一本书》"),
    /篇目/,
  ],
  [
    "a price from the date instead of the price excerpt",
    (r) => (r.draft.arrangements[3]!.announcement!.details[1]!.claim = "票价 15 元"),
    /数字/,
  ],
  [
    "a stale date even without session times",
    (r) => {
      const show = r.draft.arrangements[3]!;
      delete show.session;
      show.announcement!.first = "2026-06-07";
    },
    /公告日期/,
  ],
  [
    "June 1 as a prefix of June 15",
    (r) => (r.draft.arrangements[3]!.announcement!.last = "2026-06-01"),
    /公告日期/,
  ],
  [
    "unrelated clock values from two intervals",
    (r) => {
      const notice = r.draft.arrangements[3]!.announcement!;
      notice.quote = notice.quote.replace("13:30-15:30", "13:30-14:00、15:00-15:30");
      r.research.pages[0]!.text = notice.quote;
    },
    /场次/,
  ],
  [
    "private announcement",
    (r) => (r.draft.arrangements[3]!.announcement!.caveat = "订单号 SECRET"),
    /私人信息/,
  ],
  ["private summary", (r) => (r.draft.activities[0]!.summary = "家庭住址"), /私人信息/],
  ["private source gap", (r) => r.research.gaps.push("预约码 SECRET"), /私人信息/],
  [
    "false booking in a dated fact",
    (r) => (r.draft.arrangements[3]!.announcement!.details[1]!.claim = "已成功购票"),
    /预约状态/,
  ],
] satisfies [string, (review: Review) => void, RegExp][]) {
  test("reject " + name, () => {
    const r = structuredClone(suzhou);
    edit(r);
    assert.match(checkGuide(r).join(" "), pattern);
  });
}
