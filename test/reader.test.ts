import assert from "node:assert/strict";
import test from "node:test";
import { briefSchema, guideSchema, type Guide, type Review } from "../src/contract.ts";
import { assemble, deliver, renderGuide } from "../src/deliver.ts";
import { historicalGuide, suzhou } from "./fixtures/suzhou.ts";
import { checkGuide } from "../src/validate.ts";

test("the exported rule includes the same inferred admission bounds as the scheduler", () => {
  const review = structuredClone(suzhou);
  const fact = review.draft.activities.find((a) => a.id === "display")!.facts[0]!;
  delete fact.hours;
  delete fact.lastAdmission;
  assert.deepEqual(checkGuide(review), []);
  const data = guideSchema.parse(JSON.parse(JSON.stringify(assemble(review))));
  const rule = data.activities.find((a) => a.id === "display")!.facts[0]!;
  assert.equal(rule.lastAdmission, "16:30");
  assert.deepEqual(rule.hours, { start: "09:00", end: "17:00" });
  assert.match(renderGuide(data), /16:30 停止入馆/);
  assert.doesNotMatch(JSON.stringify(data), /"quote"|"evidence"|"fixedId"|"reference"/);
});

test("a standalone reader rejects invalid relationships using only public fields", () => {
  const sample = JSON.stringify(historicalGuide(suzhou));
  const changes: Record<string, (g: Guide) => void> = {
    "obsolete schema": (g) => Object.assign(g, { schemaVersion: 2 }),
    "private credentials": (g) => (g.intro = "订单号 PRIVATE-123"),
    "unsupported booking": (g) => (g.groups[0]!.advice = "已经预约"),
    "unsupported availability": (g) => (g.activities[0]!.how = "保证有票"),
    "unknown pool member": (g) => g.groups[0]!.pool.push("missing"),
    "unknown recommendation": (g) => (g.groups[0]!.selected = ["missing"]),
    "missing place": (g) => g.places.pop(),
    "orphan place": (g) => g.places.push({ ...g.places[0]!, id: "unused" }),
    "unknown activity": (g) => (g.arrangements[0]!.activityId = "missing"),
    "unknown source": (g) => (g.activities[4]!.facts[0]!.sourceId = "missing"),
    "unknown notice": (g) => (g.arrangements[3]!.announcement!.sourceId = "missing"),
    "private URL": (g) => (g.sources[0]!.url = "https://example.org/?token=x"),
    "unowned visit": (g) => g.groups[0]!.pool.pop(),
    "repeated assignment": (g) => g.groups[0]!.pool.push("visit"),
    "duplicate selection": (g) => g.groups[0]!.selected.push("dusk"),
    "wrong pool": (g) => g.groups[0]!.selected.push("tea"),
    "pending default": (g) => (g.arrangements[0]!.pending = "待核实"),
    "pending substitute": (g) => (g.arrangements[4]!.pending = "待核实"),
    "linked default": (g) => (g.arrangements[3]!.alternatives = ["visit"]),
    "linked different pool": (g) => (g.arrangements[3]!.alternatives = ["night"]),
    "chained links": (g) => (g.arrangements[4]!.alternatives = ["tea"]),
    "mixed calendar": (g) => delete g.groups[1]!.date,
    "calendar order": (g) => (g.groups[2]!.date = g.groups[0]!.date),
    "missing notice": (g) => delete g.arrangements[3]!.announcement,
    "outside event": (g) => (g.arrangements[3]!.announcement!.first = "2026-06-07"),
    "session coverage": (g) => (g.arrangements[3]!.session!.end = "15:45"),
    "late arrival": (g) => (g.arrangements[2]!.suggested!.start = "10:01"),
    "entry plus window": (g) => (g.arrangements[2]!.entryTime = "09:15"),
    "wrong basis": (g) => (g.arrangements[2]!.booking!.basis = "user"),
    "early cutoff": (g) => (g.activities[4]!.facts[0]!.lastAdmission = "08:30"),
    "inconsistent cutoff": (g) => (g.activities[4]!.facts[0]!.lastAdmission = "16:00"),
    "dropped cutoff": (g) => delete g.activities[4]!.facts[0]!.lastAdmission,
    "impossible transfer": (g) => (g.arrangements[6]!.transferMinutes = 55),
    "impossible replacement": (g) => (g.arrangements[4]!.durationMinutes = 240),
  };
  for (const key of ["places", "activities", "arrangements", "groups", "sources"] as const)
    changes["duplicate " + key] = (g) => (g[key][1]!.id = g[key][0]!.id);
  for (const [label, edit] of Object.entries(changes)) {
    const guide: Guide = JSON.parse(sample);
    edit(guide);
    assert.equal(guideSchema.safeParse(guide).success, false, label);
  }
});

test("projection failures stop delivery before opening either file", async () => {
  const review = structuredClone(suzhou);
  const coordinates = review.points![review.draft.places[1]!.id]!.coordinates;
  assert.ok("WGS84" in coordinates);
  coordinates.WGS84.lat = 98;
  const fail = async () => assert.fail("unexpected filesystem access");
  const result = await deliver(review, {
    runId: "invalid-point",
    signal: new AbortController().signal,
    fs: { stat: fail, read: fail, write: fail },
  });
  assert.equal(result.data.status, "needs_revision");
});

function undated(): Review {
  const review = structuredClone(suzhou);
  review.brief = briefSchema.parse({
    ...review.brief,
    purpose: "水边漫步",
    dates: [],
    dayCount: 2,
    fixed: [],
    limits: [
      { maxMinutes: 65, maxWalkingMinutes: 35 },
      { day: 1, available: { start: "16:00", end: "17:00" } },
      { day: 2, maxMinutes: 55, maxWalkingMinutes: 10 },
    ],
  });
  const draft = review.draft;
  draft.title = "山塘两天";
  draft.intro = "分两天走走与乘船";
  draft.preparation = [];
  draft.activities = draft.activities.slice(0, 2);
  draft.places = draft.places.filter((p) => draft.activities.some((a) => a.placeId === p.id));
  draft.arrangements = draft.arrangements.slice(0, 2);
  draft.groups = draft.arrangements.map((a) => {
    delete a.suggested;
    delete a.pending;
    return { id: a.id, title: a.id, advice: "留意水位", pool: [a.id], selected: [a.id] };
  });
  return review;
}

test("numbered days retain daily arrival, walking and transfer budgets without a calendar", () => {
  const review = undated();
  assert.deepEqual(checkGuide(review), []);
  const guide = guideSchema.parse(assemble(review));
  assert.equal(guide.dayCount, 2);
  assert.match(renderGuide(guide), /## 第 1 天[\s\S]+## 第 2 天/);
  assert.doesNotMatch(
    JSON.stringify(guide),
    /"date"|"suggested"|"session"|"announcement"|"limits"/,
  );
  assert.equal(guideSchema.safeParse({ ...guide, dayCount: 3 }).success, false);
  review.brief.limits[0]!.maxWalkingMinutes = 34;
  assert.match(checkGuide(review).join(), /步行/);
  review.brief.limits[0]!.maxWalkingMinutes = 35;
  review.draft.arrangements[1]!.transferMinutes++;
  assert.match(checkGuide(review).join(), /转场/);
  review.draft.arrangements[1]!.transferMinutes--;
  review.brief.limits[1]!.available!.start = "16:01";
  assert.match(checkGuide(review).join(), /可用时间/);
});

test("numbered days cannot drift, mix calendars or carry dated programs", () => {
  for (const change of [
    (r: Review) => delete r.brief.dayCount,
    (r: Review) => (r.brief.dayCount = 3),
    (r: Review) => (r.brief.limits[2]!.day = 3),
    (r: Review) => (r.brief.limits[2]!.day = 1),
    (r: Review) => (r.draft.groups[0]!.date = "2027-01-01"),
    (r: Review) => (r.draft.arrangements[0]!.suggested = { start: "16:00", end: "17:00" }),
    (r: Review) =>
      (r.draft.arrangements[0]!.announcement = suzhou.draft.arrangements[3]!.announcement),
  ]) {
    const review = undated();
    change(review);
    assert.ok(checkGuide(review).length);
  }
});

test("a retained entry on a numbered day survives without a fabricated date or end time", () => {
  const review = undated();
  const name = review.draft.activities[0]!.name;
  review.brief.fixed = [
    {
      id: "entry",
      name,
      evidence: "第一天16:00去" + name,
      reserved: false,
      day: 1,
      entryTime: "16:00",
    },
  ];
  review.draft.arrangements[0]!.fixedId = "entry";
  assert.deepEqual(checkGuide(review), []);
  const guide = guideSchema.parse(assemble(review));
  const first = guide.arrangements[0]!;
  assert.equal(first.entryTime, "16:00");
  assert.ok(!first.booking && !first.fixedWindow && !first.suggested && !guide.groups[0]!.date);
  assert.equal(renderGuide(guide).match(/保留入场时刻 16:00/g)?.length, 1);
  review.brief.fixed[0]!.day = 2;
  assert.match(checkGuide(review).join(), /已定事项/);
});

test("a flexible start absorbs waiting before a fixed visit, but two fixed visits cannot move", () => {
  const review = undated();
  const { draft, brief } = review;
  brief.dayCount = 1;
  brief.limits = [{ maxMinutes: 115 }];
  draft.groups.splice(1);
  const group = draft.groups[0]!;
  group.pool.push("night");
  group.selected.push("night");
  const lock = (index: number, entryTime: string) => {
    const visit = draft.arrangements[index]!;
    const name = draft.activities[index]!.name;
    visit.fixedId = visit.id;
    brief.fixed.push({
      id: visit.id,
      name,
      evidence: name + entryTime,
      entryTime,
      reserved: false,
      day: 1,
    });
  };
  lock(1, "15:00");
  assert.deepEqual(checkGuide(review), []);
  brief.limits[0]!.maxMinutes = 114;
  assert.match(checkGuide(review).join(), /总时长/);
  lock(0, "11:00");
  brief.limits[0]!.maxMinutes = 279;
  assert.match(checkGuide(review).join(), /总时长/);
  brief.limits[0]!.maxMinutes = 280;
  assert.deepEqual(checkGuide(review), []);
});
