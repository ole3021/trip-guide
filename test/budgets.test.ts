import assert from "node:assert/strict";
import test from "node:test";
import { evaluateTiming } from "../src/decision-timing.ts";
import type { Brief, Route, Timing } from "../src/contract.ts";
import { modeLimitFindings } from "../src/budgets.ts";

test("transport caps apply across areas but restart each day and include the return", () => {
  const groups = [{ id: "one" }, { id: "two" }];
  const routes: Route[] = groups.map(({ id }) => ({
    groupId: id,
    start: "山脚",
    end: "河边",
    legs: [
      {
        kind: "travel",
        label: "驾车",
        minMinutes: 60,
        maxMinutes: 90,
        basis: "estimate",
        condition: "按平峰预留",
        category: "driving",
      },
    ],
  }));
  const limits = [{ maxDrivingMinutes: 100 }];
  assert.deepEqual(modeLimitFindings({ mode: "day", limits }, groups, routes), []);
  const over = modeLimitFindings({ mode: "area", limits }, groups, routes);
  assert.deepEqual(over[0]?.facts, { mode: "driving", planned: 180, max: 100 });
  assert.equal(
    modeLimitFindings(
      { mode: "day", limits: [{ day: 2, maxDrivingMinutes: 75 }] },
      groups,
      routes,
    )[0]?.objects[0],
    "two",
  );
  for (const r of routes) delete r.legs[0]!.category;
  assert.equal(
    modeLimitFindings({ mode: "area", limits }, groups, routes)[0]?.rule,
    "route_category",
  );
});

function capped() {
  const brief: Brief = {
    purpose: "核算通勤",
    flexible: "无",
    request: "question",
    mode: "day",
    dayCount: 1,
    dates: [],
    fixed: [],
    limits: [{ maxDrivingMinutes: 60 }],
    overview: "往返",
    focus: ["车辆", "道路"],
  };
  const timing: Timing = {
    day: 1,
    from: "起点",
    to: "终点",
    steps: [
      { label: "驾车", category: "driving", minMinutes: 80, maxMinutes: 80, basis: "given" },
      { label: "午餐", category: "rest", minMinutes: 20, maxMinutes: 30, basis: "estimate" },
    ],
  };
  return { brief, timing };
}
test("an unrelated estimate cannot undo a proven mode overrun or inflate its proven size", () => {
  const { brief, timing } = capped();
  const check = () => evaluateTiming(brief, timing);
  assert.equal(check().proof, true);
  assert.equal(check().metrics.shortfall, 20);
  timing.steps.unshift({
    label: "短驳",
    category: "driving",
    minMinutes: 10,
    maxMinutes: 15,
    basis: "estimate",
  });
  assert.equal(check().proof, true);
  assert.equal(check().metrics.shortfall, 20);
  timing.steps[1]!.basis = "estimate";
  assert.equal(check().proof, false);
  assert.equal(check().metrics.shortfall, 30);
});

test("a proven mode overrun takes precedence over an estimated full-day conflict", () => {
  const { brief, timing } = capped();
  brief.limits[0]!.maxMinutes = 90;
  const result = evaluateTiming(brief, timing);
  assert.equal(result.proof, true);
  assert.equal(result.metrics.shortfall, 20);
  assert.match(result.lines.join(""), /纯驾驶累计至少超出 20 分钟/);

  // If neither conflict is proven, keep the original timeline finding.
  timing.steps[0]!.basis = "estimate";
  const estimated = evaluateTiming(brief, timing);
  assert.equal(estimated.proof, false);
  assert.equal(estimated.metrics.shortfall, 10);
  assert.match(estimated.lines.join(""), /午餐至少超出 10 分钟/);
});

test("the first proven conflict survives competing estimates and later mode caps", () => {
  const { brief, timing } = capped();
  brief.limits[0]!.maxTransitMinutes = 30;
  timing.steps[0]!.basis = "estimate";
  timing.steps.push({
    label: "乘船",
    category: "transit",
    minMinutes: 45,
    maxMinutes: 45,
    basis: "source",
  });
  const transit = evaluateTiming(brief, timing);
  assert.equal(transit.proof, true);
  assert.equal(transit.metrics.shortfall, 15);
  assert.match(transit.lines.join(""), /乘车船等交通累计至少超出 15 分钟/);

  timing.start = "08:00";
  timing.steps[0]!.basis = "given";
  timing.steps[0]!.finishBy = "09:10";
  const earlier = evaluateTiming(brief, timing);
  assert.equal(earlier.proof, true);
  assert.equal(earlier.metrics.shortfall, 10);
  assert.match(earlier.lines.join(""), /驾车至少超出 10 分钟/);
});

test("conditional advice rejects unsupported transport scopes just like a routed guide", () => {
  const { brief, timing } = capped();
  timing.steps[0]!.onsite = true;
  brief.limits[0]!.scope = "onsite";
  assert.match(evaluateTiming(brief, timing).issues.join(""), /累计交通上限/);
  brief.limits[0]!.scope = "full";
  brief.mode = "free";
  assert.match(evaluateTiming(brief, timing).issues.join(""), /累计交通上限/);
});
