import assert from "node:assert/strict";
import test from "node:test";
import type { z } from "zod";
import { draftSchema, planningDraftSchema, type Draft, type Route } from "../src/contract.ts";
import { validationReport } from "../src/validation.ts";

function leg(label: string, maxMinutes: number, before?: string): Route["legs"][number] {
  return {
    label,
    kind: "travel",
    before,
    minMinutes: 5,
    maxMinutes,
    basis: "estimate",
    condition: "平峰",
  };
}

function plan(): z.input<typeof planningDraftSchema> {
  return {
    title: "沿海散步",
    intro: "沿堤慢走",
    preparation: [],
    places: [],
    activities: ["pier", "beach"].map((id) => ({
      id,
      name: id,
      summary: "看海",
      features: ["stroll"],
      why: "开阔",
      how: "沿步道走",
      notes: [{ label: "歇脚", body: "路口可坐" }],
      facts: [],
      risks: [],
      check: "遇大风折返",
    })),
    arrangements: ["pier", "beach"].map((activityId) => ({
      id: "visit-" + activityId,
      activityId,
      idea: "沿海走",
      durationMinutes: 25,
      walkingMinutes: 20,
      transferMinutes: "derive",
    })),
    groups: [
      {
        id: "shore",
        title: "海岸",
        advice: "预留回程时间",
        pool: ["visit-pier", "visit-beach"],
        selected: ["visit-pier", "visit-beach"],
      },
    ],
    routes: [
      {
        groupId: "shore",
        start: "车站",
        end: "车站",
        legs: [
          leg("进港", 15, "visit-pier"),
          { ...leg("休息", 10, "visit-beach"), kind: "rest" },
          leg("接驳", 20, "visit-beach"),
          leg("返程", 40),
        ],
      },
    ],
  };
}

test("only planner input accepts derive, scoped to inbound maxima for each selected visit", () => {
  const input = plan();
  assert.equal(draftSchema.safeParse(input).success, false);
  const draft: Draft = planningDraftSchema.parse(input);
  assert.deepEqual(draft.arrangements.map((a) => a.transferMinutes), [15, 30]);
  assert.deepEqual(input.arrangements.map((a) => a.transferMinutes), ["derive", "derive"]);
  assert.deepEqual(draftSchema.parse(draft), draft);
  assert.deepEqual(planningDraftSchema.parse(draft), draft);
});

test("an explicit numeric estimate survives planning and still has to match its legs", () => {
  const input = plan();
  input.arrangements[0]!.transferMinutes = 0;
  const draft = planningDraftSchema.parse(input);
  assert.deepEqual(draft.arrangements.map((a) => a.transferMinutes), [0, 30]);
  const report = validationReport({
    draft,
    brief: {
      mode: "day",
      request: "guide",
      dates: [],
      dayCount: 1,
      fixed: [],
      limits: [],
      purpose: "看海",
      overview: "海岸",
      focus: ["海岸"],
      flexible: "可删减",
    },
    research: { pages: [], gaps: [] },
  });
  assert.deepEqual(report.issues.map((i) => i.rule), ["route_transfer"]);
});

test("the minute boundary is inclusive and numeric options do not require inbound legs", () => {
  const input = plan();
  input.groups[0]!.selected.pop();
  input.arrangements[1]!.transferMinutes = 35;
  input.routes![0]!.legs = [
    leg("首段", 740, "visit-pier"),
    leg("次段", 700, "visit-pier"),
    leg("返程", 40),
  ];
  const draft = planningDraftSchema.parse(input);
  assert.deepEqual(draft.arrangements.map((a) => a.transferMinutes), [1440, 35]);
  for (const value of [-1, 0.5, 1441, "35", "auto", undefined]) {
    const candidate = { ...input.arrangements[1], transferMinutes: value };
    assert.equal(planningDraftSchema.safeParse({ ...input, arrangements: [candidate] }).success, false);
  }
});

test("invalid derivations fail at the requested field instead of guessing a transfer", () => {
  const changes: Record<string, (p: ReturnType<typeof plan>) => void> = {
    "pool only": (p) => p.groups[0]!.selected.shift(),
    unordered: (p) => (p.groups[0]!.unordered = true),
    "duplicate selection": (p) => p.groups[0]!.selected.push("visit-pier"),
    "ambiguous visit": (p) => p.arrangements.push(p.arrangements[0]!),
    "ambiguous group": (p) => p.groups.push({ ...p.groups[0]!, selected: [] }),
    "two owners": (p) => p.groups.push({ ...p.groups[0]!, id: "other" }),
    "no route": (p) => delete p.routes,
    "foreign route": (p) => (p.routes![0]!.groupId = "other"),
    "multiple routes": (p) => p.routes!.push(p.routes![0]!),
    "no inbound": (p) => p.routes![0]!.legs.shift(),
    "bound to activity": (p) => (p.routes![0]!.legs[0]!.before = "pier"),
    overflow: (p) => p.routes![0]!.legs.unshift(leg("长途车", 1440, "visit-pier")),
  };
  for (const [name, change] of Object.entries(changes)) {
    const input = plan();
    change(input);
    const result = planningDraftSchema.safeParse(input);
    assert.ok(!result.success, name);
    assert.deepEqual(result.error.issues[0]!.path, ["arrangements", 0, "transferMinutes"], name);
  }
});
