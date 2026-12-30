import assert from "node:assert/strict";
import test from "node:test";
import type { Brief, Timing } from "../src/contract.ts";
import { joinDays, projectDays } from "../src/schedule-stage.ts";

const brief: Brief = {
  purpose: "湖边散步",
  flexible: "可调整返程",
  request: "guide",
  mode: "day",
  dayCount: 2,
  dates: [],
  fixed: [],
  limits: [],
  overview: "步行往返",
  focus: ["步道", "休息"],
};

function step(
  label: string,
  category: "walking" | "rest",
  minutes: number,
): Timing["steps"][number] {
  return { label, category, basis: "estimate", minMinutes: minutes, maxMinutes: minutes };
}

function trip(): [Timing, Timing] {
  const gate = {
    check: "出发前向旅店核对步道是否开放",
    fallback: "如关闭则取消散步，留在旅店休息。",
  };
  return [
    {
      day: 1,
      from: "湖边",
      to: "旅店",
      trialStart: "21:30",
      steps: [step("步行回旅店", "walking", 30), step("夜间休息", "rest", 480)],
      gate,
    },
    {
      day: 2,
      from: "旅店",
      to: "码头",
      trialStart: "06:00",
      steps: [step("步行到码头", "walking", 15)],
      gate,
    },
  ];
}

test("the overnight rest fits exactly, but starting a minute earlier breaks the connection", () => {
  const days = trip();
  const result = projectDays(brief, days);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.days, days);
  assert.equal(result.lines.length, 2);
  assert.match(result.lines[0]!.join("\n"), /夜间休息.*次日 06:00/);
  assert.match(result.lines[1]!.join("\n"), /步行到码头.*06:15/);
  assert.match(result.movement.join("\n"), /步行 45 分钟/);

  days[1].trialStart = "05:59";
  assert.ok(projectDays(brief, days).issues.length);
});

test("projection requires every authorized day exactly once in order", () => {
  const [first, second] = trip();
  assert.ok(projectDays({ ...brief, dayCount: 3 }, [first, second]).issues.length);
  for (const days of [[first], [second, first], [first, first]]) {
    assert.ok(projectDays(brief, days).issues.length);
  }
});

function copy(...order: number[]): Parameters<typeof joinDays>[0] {
  return {
    decision: "conditional",
    title: "湖边散步",
    conclusion: "视步道开放情况再出发。",
    next: "先向旅店核实。",
    options: order.map((useDay) => ({
      useDay,
      name: useDay === 1 ? "回旅店" : "去码头",
      tradeoff: "保留休息，少走路。",
      condition: "步道开放",
      facts: [],
    })),
  };
}

test("copy takes the complete matching schedule and drops its day references", () => {
  const days = trip();
  const draft = copy(1, 2);
  const expected = {
    ...draft,
    options: draft.options.map(({ useDay, ...option }) => ({
      ...option,
      timing: days[useDay - 1],
    })),
  };
  assert.deepEqual(joinDays(draft, days), expected);
});

test("missing, repeated or out-of-order days leave every option without timing", () => {
  const [first, second] = trip();
  for (const [draft, days] of [
    [copy(1), [first, second]],
    [copy(1, 2), [first]],
    [copy(1, 1), [first, second]],
    [copy(2, 1), [first, second]],
    [copy(1, 2), [second, first]],
    [copy(2, 1), [second, first]],
    [copy(1, 3), [first, { ...second, day: 3 }]],
  ] as const) {
    const expected = draft.options.map(({ useDay, ...option }) => option);
    assert.deepEqual(joinDays(draft, [...days]).options, expected);
  }
});
