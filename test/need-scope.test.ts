import assert from "node:assert/strict";
import test from "node:test";
import type { Brief, Need } from "../src/contract.ts";
import {
  answered,
  assessNeeds,
  checkNeeds,
  clarifyGuideAnchors,
  expandNeeds,
  question,
} from "../src/decisions.ts";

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

test("a request for a guide reopens only the unresolved scope of a prior preference", () => {
  const destination: Need = {
    ...origin,
    id: "destination",
    task: "support",
    decision: "preference",
    origin: "turn-1",
    quote: "想看海",
    expectation: "去沿海地区，未选具体海湾",
  };
  const travel: Need = { ...origin, id: "travel", quote: "骑行", expectation: "自己骑行" };
  const prior: Brief = {
    ...brief,
    request: "comparison",
    needs: [days, destination, travel],
    anchors: { destination: destination.id, transport: travel.id },
  };
  const direction = answered(
    { primary: "沿岸", comparisons: [], question: "想看什么？" },
    [],
    "想看海",
  );
  const detail = answered(
    { primary: "沿岸", comparisons: [], question: "做指南还是比较？" },
    [],
    "做份指南",
    1,
  );
  const conversation = { ...trip, turns: [direction, detail] };
  const request: Need = {
    ...origin,
    id: "request",
    fields: ["request"],
    origin: detail.turnId,
    quote: detail.answer,
    expectation: "做完整指南",
  };
  const scope = clarifyGuideAnchors({
    ...prior,
    request: "guide",
    needs: [...prior.needs!, request],
  });
  assert.equal(clarifyGuideAnchors(prior), prior);
  const check = assessNeeds(scope, conversation, prior);
  assert.deepEqual(check.issues, []);
  assert.deepEqual(
    check.changes.map((c) => c.field),
    ["needs.request", "request"],
  );
  const pending = scope.needs![1]!;
  const { choice, decision, ...kept } = pending;
  assert.equal(decision, "unresolved");
  assert.ok(choice);
  assert.deepEqual({ ...kept, decision: "preference" }, destination);
  assert.equal(scope.needs![2], travel);
  const offer = { primary: "沿岸", comparisons: [] };
  assert.match(question(offer, scope.needs)!.context, /具体地方/);
  const answer = answered(offer, scope.needs!, "B", 2);
  assert.deepEqual(answer.optionGroups, [{ id: "destination", codes: ["A", "B"] }]);
  const selected: Need = {
    ...destination,
    decision: "delegated",
    origin: answer.turnId,
    quote: "B",
    expectation: "按偏好代选海湾",
  };
  const chosen = { ...scope, needs: [days, selected, travel, request] };
  assert.deepEqual(
    checkNeeds(chosen, { ...conversation, turns: [direction, detail, answer] }, scope),
    [],
  );
  assert.equal(question(offer, chosen.needs), undefined);
  for (const change of [
    { expectation: "改去内陆" },
    { decision: "confirmed" as const, choice: undefined },
  ]) {
    const edited = { ...scope, needs: [days, { ...pending, ...change }, travel, request] };
    assert.match(checkNeeds(edited, conversation, prior).join(), /改动须关联/);
  }
});

test("a free list can leave travel flexible while a routed guide needs the travel choice", () => {
  const travel: Need = {
    ...origin,
    id: "travel",
    task: "support",
    decision: "preference",
    quote: "骑行",
    expectation: "倾向骑行",
  };
  const b: Brief = {
    ...brief,
    request: "guide",
    anchors: { destination: origin.id, transport: travel.id },
    needs: [origin, travel],
  };
  assert.equal(clarifyGuideAnchors({ ...b, mode: "free" }).needs![1], travel);
  const scope = clarifyGuideAnchors(b);
  assert.equal(scope.needs![0], origin);
  assert.match(scope.needs![1]!.choice!.question, /转场/);
  const c = scope.needs![1]!;
  assert.match(
    checkNeeds({ ...scope, needs: [origin, { ...c, id: "new" }, travel] }, trip, {
      ...b,
      needs: [origin, { ...travel, id: "new" }, travel],
    }).join(),
    /needs.new.decision/,
  );
});
