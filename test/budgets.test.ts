import assert from "node:assert/strict";
import test from "node:test";
import { auditInput } from "../src/audit.ts";
import { evaluateTiming, tripMovement } from "../src/decision-timing.ts";
import type { Brief, Decision, Route, Timing } from "../src/contract.ts";
import { modeLimitFindings } from "../src/budgets.ts";
import { deliver } from "../src/deliver.ts";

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

test("walk caps distinguish the site from the round trip and retain uncertainty", () => {
  const { brief, timing } = capped();
  brief.limits = [{ maxWalkingMinutes: 90 }, { scope: "onsite", maxWalkingMinutes: 25 }];
  timing.steps = [
    { label: "去程步行", category: "walking", minMinutes: 60, maxMinutes: 60, basis: "given" },
    {
      label: "园内步行",
      category: "walking",
      minMinutes: 20,
      maxMinutes: 25,
      basis: "estimate",
      onsite: true,
    },
    { label: "返程步行", category: "walking", minMinutes: 5, maxMinutes: 5, basis: "given" },
  ];
  const check = () => evaluateTiming(brief, timing);
  assert.equal(check().metrics.status, "estimated");
  timing.steps[1]!.maxMinutes = 30;
  assert.equal(check().metrics.status, "conditional");
  timing.steps[1]!.minMinutes = 30;
  brief.limits[0]!.maxWalkingMinutes = 120;
  assert.equal(check().metrics.status, "impossible");
  assert.match(check().lines.join(""), /现场步行累计至少超出 5 分钟/);
  assert.equal(check().proof, false);
  timing.steps[1]!.basis = "given";
  assert.equal(check().proof, true);
  brief.limits = [{ maxWalkingMinutes: 30 }];
  timing.trialStart = "05:30";
  assert.equal(check().metrics.shortfall, 65);
  assert.equal(check().proof, false);
  delete timing.steps[1]!.category;
  assert.match(check().issues.join(""), /每个区段都须分类/);
});

test("a wait has both a local allowance and a downstream stop time", () => {
  const { brief, timing } = capped();
  brief.limits = [{ available: { start: "09:00", end: "12:00" } }];
  timing.trialStart = "09:00";
  timing.steps = [
    { label: "步行到码头", category: "walking", minMinutes: 30, maxMinutes: 40, basis: "estimate" },
    { label: "等船", category: "waiting", minMinutes: 0, maxMinutes: 30, basis: "estimate" },
    { label: "乘船", category: "transit", minMinutes: 60, maxMinutes: 70, basis: "estimate" },
  ];
  const lines = evaluateTiming(brief, timing).lines.join(" ");
  assert.match(lines, /最晚起步早 40 分钟/);
  assert.match(lines, /实际开始等待起算 30 分钟与后程要求的 10:50 取较早者/);
  timing.steps[1]!.maxMinutes = null;
  timing.steps[1]!.basis = "unknown";
  assert.doesNotMatch(evaluateTiming(brief, timing).lines.join(" "), /最晚起步早|实际开始等待起算/);
});

test("the tightest transfer reflects a forced wait and the entire tail, without adding margins", () => {
  const { brief, timing } = capped();
  brief.limits = [];
  timing.trialStart = "08:00";
  timing.steps = [
    { label: "去程公路", category: "driving", minMinutes: 40, maxMinutes: 60, basis: "estimate" },
    {
      label: "开门",
      category: "waiting",
      minMinutes: 0,
      maxMinutes: 0,
      basis: "source",
      notBefore: "10:00",
    },
    { label: "过河", category: "transit", minMinutes: 15, maxMinutes: 25, basis: "estimate" },
    { label: "安检", category: "buffer", minMinutes: 5, maxMinutes: 10, basis: "estimate" },
    {
      label: "集合",
      category: "activity",
      minMinutes: 30,
      maxMinutes: 30,
      basis: "given",
      startBy: "10:40",
    },
  ];
  const report = () => evaluateTiming(brief, timing);
  const line = () => report().lines.find((s) => s.startsWith("优先核对"));
  assert.match(line()!, /过河.*10:00 动身.*预留 25 分钟.*10:05 动身，相差 5 分钟/);
  timing.steps[4]!.startBy = "10:35";
  assert.match(line()!, /相差 0 分钟/);
  timing.steps[4]!.startBy = "10:15";
  assert.equal(line(), undefined);
  delete timing.steps[4]!.startBy;
  assert.equal(line(), undefined);
  brief.limits = [{ maxMinutes: 190 }];
  assert.match(line()!, /10:05 动身/);
  timing.steps[2]!.basis = "unknown";
  timing.steps[2]!.maxMinutes = null;
  assert.equal(line(), undefined);
});

test("arrival sensitivity holds only unbounded waits at their floors and retains real gates", () => {
  const { brief, timing } = capped();
  brief.dayCount = 2;
  brief.limits = [];
  timing.day = 2;
  timing.trialStart = "08:00";
  timing.steps = [
    { label: "候车", category: "waiting", basis: "unknown", minMinutes: 10, maxMinutes: null },
    { label: "乘车", category: "transit", basis: "estimate", minMinutes: 10, maxMinutes: 20 },
    {
      label: "发船",
      category: "waiting",
      basis: "source",
      notBefore: "09:00",
      minMinutes: 0,
      maxMinutes: 0,
    },
    {
      label: "取车",
      category: "activity",
      basis: "estimate",
      minMinutes: 10,
      maxMinutes: 15,
      anchor: "出港",
    },
    { label: "驾车", category: "driving", basis: "estimate", minMinutes: 35, maxMinutes: 60 },
  ];
  const report = () => evaluateTiming(brief, timing);
  const result = report();
  assert.equal(result.metrics.upper, null);
  assert.equal(result.metrics.status, "conditional");
  assert.equal(result.proof, false);
  assert.equal(result.requiredDeparture, undefined);
  const early = result.lines.slice(0, result.overviewEnd).join("\n");
  assert.match(early, /驾车起步 09:10 起，上限待核.*纯驾驶 35–60.*09:45 起，上限待核/);
  assert.match(early, /合计 10 分钟.*09:45–10:15。实际抵达上限仍未知/);
  assert.ok(early.includes("出港") || early.includes("取车"));
  assert.doesNotMatch(early, /分项试算|优先核对/);
  timing.steps[0]!.category = "transit";
  assert.doesNotMatch(report().lines.join(""), /仅作对照/);
  timing.steps[0]!.category = "waiting";
  timing.steps[4]!.finishBy = "10:00";
  assert.doesNotMatch(report().lines.join(""), /仅作对照/);
});

test("a final meal does not move arrival and incidental waits stay visible alongside explicit waits", () => {
  const { brief, timing } = capped();
  brief.dayCount = 2;
  brief.limits = [];
  timing.day = 2;
  timing.trialStart = "10:00";
  timing.steps = [
    { label: "行至车站", category: "walking", basis: "estimate", minMinutes: 10, maxMinutes: 20 },
    { label: "排队", category: "waiting", basis: "estimate", minMinutes: 5, maxMinutes: 10 },
    {
      label: "乘车回城",
      category: "transit",
      basis: "estimate",
      minMinutes: 35,
      maxMinutes: 45,
      notBefore: "11:00",
    },
    { label: "午餐", category: "rest", basis: "estimate", minMinutes: 30, maxMinutes: 60 },
  ];
  const { lines, overviewEnd, metrics } = evaluateTiming(brief, timing);
  const quick = lines.slice(0, overviewEnd).join("\n");
  assert.match(quick, /11:35–11:45 转入末段餐休/);
  assert.match(quick, /乘车回城」前另等 30–45 分钟/);
  assert.match(lines.join(""), /单列等候 5–10 分钟/);
  assert.deepEqual([metrics.lower, metrics.upper], [125, 165]);
  timing.steps = timing.steps.slice(-1);
  assert.doesNotThrow(() => evaluateTiming(brief, timing));
});

function ferryTrip() {
  const brief: Brief = { ...capped().brief, request: "guide", dayCount: 2, limits: [] };
  const days: Timing["steps"][] = [
    [
      { label: "开车到港", category: "driving", basis: "estimate", minMinutes: 50, maxMinutes: 80 },
      { label: "步行进站", category: "walking", basis: "estimate", minMinutes: 5, maxMinutes: 10 },
      { label: "候船", category: "waiting", basis: "unknown", minMinutes: 5, maxMinutes: null },
      { label: "上岛", category: "transit", basis: "estimate", minMinutes: 20, maxMinutes: 25 },
      { label: "骑到客栈", category: "cycling", basis: "estimate", minMinutes: 15, maxMinutes: 15 },
      { label: "午餐", category: "rest", basis: "estimate", minMinutes: 30, maxMinutes: 45 },
    ],
    [
      { label: "看海", category: "activity", basis: "estimate", minMinutes: 40, maxMinutes: 60 },
      { label: "骑回码头", category: "cycling", basis: "estimate", minMinutes: 10, maxMinutes: 10 },
      { label: "预留", category: "buffer", basis: "estimate", minMinutes: 10, maxMinutes: 15 },
      { label: "离岛", category: "transit", basis: "estimate", minMinutes: 25, maxMinutes: 30 },
      { label: "步行取车", category: "walking", basis: "estimate", minMinutes: 10, maxMinutes: 12 },
      { label: "驾车回家", category: "driving", basis: "estimate", minMinutes: 60, maxMinutes: 90 },
    ],
  ];
  const draft: Decision = {
    decision: "conditional",
    title: "渡轮往返",
    conclusion: "视通航情况安排。",
    next: "先向船公司核实班次。",
    options: days.map((steps, i) => ({
      name: i ? "返程" : "去程",
      tradeoff: "保留骑行，少走路。",
      condition: "渡船通航",
      facts: [],
      timing: {
        day: i + 1,
        from: i ? "客栈" : "家",
        to: i ? "家" : "客栈",
        steps,
        gate: { check: "向船公司查开航情况", fallback: "如停航则改期，放弃当天行程。" },
      },
    })),
  };
  return { brief, draft, research: { pages: [], gaps: [] } };
}

test("the reviewer and the guide show the same movement totals before the daily breakdown", async () => {
  const review = ferryTrip();
  const { brief, draft } = review;
  const movement = tripMovement(brief, draft);
  assert.deepEqual(movement[0]?.split(" · ").slice(1), [
    "纯驾驶 110–170 分钟",
    "步行 15–22 分钟",
    "乘车船等交通 45–55 分钟",
    "骑行 25 分钟",
  ]);
  const { reader } = JSON.parse(
    auditInput({ prompt: "上岛过夜", notes: [], today: "2027-01-01" }, review),
  );
  assert.deepEqual(reader.movement, movement);

  let text = "";
  const result = await deliver(review, {
    runId: "ferry",
    signal: new AbortController().signal,
    fs: {
      stat: async () => null,
      read: async () => assert.fail("unexpected read"),
      async write({ content }) {
        text = content;
      },
    },
  });
  assert.equal(result.data.status, "saved", result.data.issues.join("\n"));
  const firstDay = text.indexOf("## 去程");
  assert.ok(firstDay > 0);
  for (const line of movement) assert.ok(text.slice(0, firstDay).includes(line), line);
});

test("an unknown first crossing leaves only the transit ceiling open after the return", () => {
  const { brief, draft } = ferryTrip();
  delete brief.dayCount;
  brief.dates = ["2027-06-05", "2027-06-06"];
  const crossing = draft.options[0]!.timing!.steps.find((s) => s.category === "transit")!;
  crossing.basis = "unknown";
  crossing.maxMinutes = null;
  const summary = tripMovement(brief, draft).join("\n");
  assert.match(summary, /乘车船等交通 下限 45 分钟，上限待核/);
  assert.match(summary, /纯驾驶 110–170 分钟/);
});

test("only complete, ordered and classified days of one itinerary can be added", () => {
  const { brief, draft } = ferryTrip();
  for (const change of [
    { request: "comparison" },
    { mode: "area" },
    { mode: "free" },
    { conditional: ["是否上岛待定"] },
    { dayCount: 3 },
  ] satisfies Partial<Brief>[]) {
    assert.deepEqual(tripMovement({ ...brief, ...change }, draft), [], JSON.stringify(change));
  }
  assert.deepEqual(tripMovement(brief, { ...draft, decision: "comparison" }), []);
  const [first, second] = draft.options;
  assert.deepEqual(tripMovement({ ...brief, dayCount: 1 }, { ...draft, options: [first!] }), []);
  assert.deepEqual(tripMovement(brief, { ...draft, options: [second!, first!] }), []);
  assert.deepEqual(tripMovement(brief, { ...draft, options: [first!, first!] }), []);
  second!.timing!.steps = [];
  assert.deepEqual(tripMovement(brief, draft), []);
  delete second!.timing;
  assert.deepEqual(tripMovement(brief, draft), []);
});

test("no partial movement subtotal is shown for an unclassified step or a trip without movement", () => {
  const { brief, draft } = ferryTrip();
  delete draft.options[1]!.timing!.steps[0]!.category;
  assert.deepEqual(tripMovement(brief, draft), []);
  for (const option of draft.options)
    option.timing!.steps = [
      { label: "赏景", category: "activity", basis: "estimate", minMinutes: 60, maxMinutes: 80 },
    ];
  assert.deepEqual(tripMovement(brief, draft), []);
});
