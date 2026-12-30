import assert from "node:assert/strict";
import test from "node:test";
import type { Timing } from "../src/contract.ts";
import { supportedGate } from "../src/decision-timing.ts";

type Step = Timing["steps"][number];
function leg(min: number, max: number | null = min, category?: Step["category"]): Step {
  return {
    label: "路段",
    basis: max === null ? "unknown" : "estimate",
    minMinutes: min,
    maxMinutes: max,
    category,
  };
}
function gate(steps: Step[], check: string, fallback = "改期") {
  return supportedGate({ day: 1, from: "原点", to: "终点", steps, gate: { check, fallback } });
}

test("compound gates verify the duration as a whole, in both check and fallback", () => {
  const steps = [leg(90)];
  assert.ok(gate(steps, "核实能否预留1小时30分钟", "不足 1 hour and 30 minutes 则改期"));
  assert.ok(gate(steps, "预留1.5小时"));
  assert.ok(gate(steps, "预留１小时３０分"));
  assert.equal(gate([leg(60), leg(10), leg(30)], "预留1小时30分钟"), false);
  for (const invalid of [
    "1小时60分钟",
    "1.5小时0分钟",
    "1小时30.5分钟",
    "-90分钟",
    "09:30",
    "9点30分",
    "9 am",
  ]) {
    assert.equal(gate(steps, "先确认", invalid), false, invalid);
  }
});

test("both ends of a range need support from the same budget", () => {
  const steps = [leg(30, 40), leg(30, 40)];
  assert.ok(gate(steps, "路上预留30至40分钟，合计1小时至1小时20分钟"));
  assert.ok(gate(steps, "allow 60–80 minutes"));
  for (const invalid of ["29–40分钟", "40–30分钟", "30至80分钟", "1小时20分钟至1小时"]) {
    assert.equal(gate(steps, invalid), false, invalid);
  }
  assert.ok(gate([leg(10), leg(30)], "日落后10至40分钟拍摄"));
  assert.equal(gate([leg(10), leg(30)], "日落后9至40分钟拍摄"), false);
});

test("unverified waits have no upper bound, even if a known leg shares the same number", () => {
  const steps = [leg(600), leg(0, null), leg(55, 115)];
  assert.ok(gate(steps, "全天基础预算为10小时55分钟至11小时55分钟，额外候乘另计。"));
  assert.ok(gate(steps, "倒推11小时55分钟确定最晚起步。再扣除额外候乘时间。"));
  assert.ok(gate(steps, "全程至少10小时55分钟"));
  assert.equal(gate(steps, "全程10小时55分钟至11小时55分钟"), false);
  assert.equal(gate(steps, "全程最多11小时55分钟，额外等待另计"), false);
  assert.equal(gate(steps, "全程上限10小时"), false);
  assert.equal(gate(steps, "计划等待27分钟，额外候乘另计"), false);
});

test("category totals permit nonconsecutive legs but never round an open leg down", () => {
  const steps = [leg(60, 60, "driving"), leg(15, 15, "rest"), leg(30, 30, "driving")];
  assert.ok(gate(steps, "纯驾驶合计1小时30分钟"));
  assert.equal(gate(steps, "纯驾驶合计1小时35分钟"), false);
  steps.push(leg(10, null, "driving"));
  assert.ok(gate(steps, "纯驾驶至少100分钟"));
  assert.equal(gate(steps, "纯驾驶最多100分钟"), false);
});
