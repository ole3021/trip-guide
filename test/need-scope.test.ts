import assert from "node:assert/strict";
import test from "node:test";
import type { Brief, Need } from "../src/contract.ts";
import { checkNeeds, expandNeeds } from "../src/decisions.ts";

const trip = { today: "2027-04-01", prompt: "北站集合，骑行四天，第二天内完成报名。", notes: [] };
const origin: Need = {
  id: "origin",
  task: "constraint",
  decision: "constraint",
  actor: "全体",
  origin: "prompt",
  quote: "北站集合",
  expectation: "以北站为起点",
};
const days: Need = {
  ...origin,
  id: "days",
  quote: "骑行四天",
  fields: ["dayCount"],
  expectation: "四天内完成往返",
};
const brief: Brief = {
  purpose: "骑游",
  flexible: "途经地点可调整",
  mode: "day",
  dayCount: 4,
  dates: [],
  fixed: [],
  limits: [],
  overview: "河道",
  focus: ["骑行", "集合"],
};
const check = (expectation: string) =>
  checkNeeds({ ...brief, needs: [days, { ...origin, expectation }] }, trip);

test("the trip horizon cannot become an independent promise on an unrelated need", () => {
  assert.match(check("以北站为起点，比较四天内可骑行的距离").join(""), /origin.*总天数/);
  assert.match(
    check("Use the station as the origin for the 4-day trip").join(""),
    /origin.*总天数/,
  );
  assert.match(check("从北站出发，比较四天骑行往返的区域").join(""), /origin.*总天数/);
  assert.deepEqual(check("以北站为起点，比较全程可骑行的距离"), []);
  assert.deepEqual(check("第四天内回北站，出行前四天内办理手续"), []);
  assert.deepEqual(check("在14天内安排一次集合"), []);
  assert.deepEqual(checkNeeds({ ...brief, needs: [{ ...days, fields: undefined }] }, trip), []);
});

test("unchanged references only resolve against the last accepted brief", () => {
  const previous = { ...brief, needs: [origin, days] };
  assert.equal(expandNeeds(["origin"]).issues.length, 1);
  assert.equal(expandNeeds(["new"], previous).issues.length, 1);
  const current = expandNeeds(["days", "origin"], previous);
  assert.deepEqual(current, { needs: [days, origin], issues: [] });
  const expand = (updates: (Need | string)[]) => ({ ...brief, ...expandNeeds(updates, previous) });
  assert.match(checkNeeds(expand(["origin"]), trip, previous).join(), /days.*仍需保留/);
  assert.match(checkNeeds(expand(["days", "origin", "origin"]), trip, previous).join(), /唯一标识/);
  assert.match(
    checkNeeds(expand(["days", { ...origin, expectation: "改去西站" }]), trip, previous).join(),
    /改动须关联/,
  );
});
