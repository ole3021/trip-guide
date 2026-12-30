import assert from "node:assert/strict";
import test from "node:test";
import { auditInput, auditIssues, type Audit } from "../src/audit.ts";
import { decisionSchema, type EditorialReview, type Decision } from "../src/contract.ts";
import { evaluateTiming, optionTiming } from "../src/decision-timing.ts";
import { deliver } from "../src/deliver.ts";
import { validationReport } from "../src/validation.ts";
import { documentFindings } from "../src/validate.ts";
import { suzhou } from "./fixtures/suzhou.ts";

type Review = EditorialReview & { draft: Decision };
function fixture(): Review {
  return {
    words: [
      "码头可用时间08:10至10:00。08:30首班船，乘船35分钟。制作课09:00准时开始，用时30分钟，原路回码头也要35分钟。",
    ],
    research: { pages: [], gaps: [] },
    brief: {
      request: "question",
      purpose: "核算课程",
      flexible: "无",
      mode: "day",
      dayCount: 1,
      dates: [],
      fixed: [],
      limits: [{ available: { start: "08:10", end: "10:00" } }],
      overview: "船班",
      focus: ["课程", "交通"],
    },
    draft: decisionSchema.parse({
      decision: "infeasible",
      title: "当天上不了课",
      conclusion: "首班也赶不上。",
      options: [
        {
          name: "制作课",
          condition: "课堂不能迟到",
          tradeoff: "即使延后开课，回程也会超时。",
          facts: [],
          timing: {
            day: 1,
            from: "西码头",
            to: "西码头",
            steps: [
              {
                label: "首班渡船",
                basis: "given",
                notBefore: "08:30",
                minMinutes: 35,
                maxMinutes: 35,
              },
              {
                label: "手工课",
                basis: "given",
                notBefore: "09:00",
                startBy: "09:00",
                minMinutes: 30,
                maxMinutes: 30,
              },
              { label: "乘船回程", basis: "given", minMinutes: 35, maxMinutes: 35 },
            ],
          },
        },
      ],
      next: "重新选择出行日。",
    }),
  };
}
const time = (r: Review) => r.draft.options[0]!.timing!;
const rules = (r: Review) => documentFindings(r).map((f) => f.rule);
function conditional(): Review {
  const r = fixture();
  r.brief.request = "guide";
  r.brief.openChecks = [{ day: 1, condition: "候船时间" }];
  r.draft.decision = "conditional";
  time(r).gate = {
    check: "向渡运方查实际开航和停航条件",
    fallback: "错过集合则改期，放弃当天制作课",
  };
  return r;
}

test("the reader and reviewer see the same missed connection and counterfactual return", () => {
  const r = fixture();
  const result = evaluateTiming(r.brief, time(r));
  assert.deepEqual(validationReport(r), {
    ok: true,
    issues: [],
    totals: [],
    timelines: [{ option: 1, day: 1, lower: 120, upper: 120, status: "impossible", shortfall: 5 }],
  });
  const { reader } = JSON.parse(
    auditInput({ prompt: r.words![0]!, notes: [], today: "2027-02-01" }, r),
  );
  assert.deepEqual(reader.options[0].calculation, result.lines);
  assert.equal(reader.options[0].timing, undefined);
  const rendered = result.lines.join("\n");
  for (const part of [
    "另等 20 分钟",
    "09:05",
    "手工课至少超出 5 分钟",
    "不能照此执行",
    "10:10",
    "10:00",
  ])
    assert.ok(rendered.includes(part), part);
  assert.doesNotMatch(rendered, /倒推最晚起步/);
});

test("estimates, unknown bounds, invented clocks and empty proofs cannot establish impossibility", () => {
  for (const basis of ["unknown", "estimate"] as const) {
    const r = fixture();
    const last = time(r).steps.at(-1)!;
    last.basis = basis;
    if (basis === "unknown") last.maxMinutes = null;
    // A duration beyond the decisive conflict cannot change the missed class.
    const first = time(r).steps[0]!;
    first.basis = basis;
    delete first.notBefore;
    if (basis === "unknown") first.maxMinutes = null;
    assert.ok(rules(r).includes("timing_proof"));
  }
  const r = fixture();
  const t = time(r);
  t.start = "07:45";
  t.steps[0]!.notBefore = "08:50";
  t.steps[1]!.maxMinutes = 29;
  t.steps[2]!.maxMinutes = 98;
  assert.equal(new Set(rules(r)).has("decision_timing"), true);
  assert.equal(validationReport(r).ok, false);
  delete r.draft.options[0]!.timing;
  assert.ok(rules(r).includes("timing_proof"));
});

test("ordered conditional advice cannot bypass arithmetic via a new option, missing gate or a conflicting narrative", () => {
  const r = conditional();
  assert.deepEqual(rules(r), []);
  const o = r.draft.options[0]!;
  r.brief.dayCount = 2;
  assert.deepEqual(rules(r), ["timing_days"]);
  r.draft.options.push({ ...structuredClone(o), name: "次日" });
  assert.ok(rules(r).includes("decision_timing"));
  r.draft.options.pop();
  r.brief.dayCount = 1;
  o.tradeoff = "全程只要35分钟。";
  assert.ok(rules(r).includes("timing_prose"));
  o.tradeoff = "用 1/60 秒试拍，观察画面边缘。";
  assert.deepEqual(rules(r), []);
  delete time(r).gate;
  assert.ok(rules(r).includes("decision_timing"));
  delete o.timing;
  assert.ok(rules(r).includes("decision_timing"));
  r.brief.conditional = ["选择未定"];
  assert.deepEqual(rules(r), []);
});

test("relative trials propagate an unknown upper bound and preserve the user's total cap", () => {
  const r = conditional();
  r.brief.limits = [{ maxMinutes: 80 }];
  const t = time(r);
  t.steps = [
    { label: "出发", basis: "estimate", minMinutes: 10, maxMinutes: 15 },
    { label: "候车", basis: "unknown", minMinutes: 0, maxMinutes: null },
    { label: "转车", basis: "estimate", minMinutes: 50, maxMinutes: 60 },
  ];
  assert.deepEqual(rules(r), []);
  const result = evaluateTiming(r.brief, t);
  assert.deepEqual(result.metrics, {
    day: 1,
    lower: 60,
    upper: null,
    status: "conditional",
    shortfall: null,
  });
  assert.doesNotMatch(result.lines.join(""), /00:00/);
  assert.match(result.lines.join(""), /上限待核/);
  t.steps[2]!.minMinutes = 71;
  t.steps[2]!.maxMinutes = 90;
  const failed = evaluateTiming(r.brief, t);
  assert.equal(failed.metrics.shortfall, 1);
  assert.equal(failed.proof, false);
});

test("fixed entry, travel time and onsite time retain distinct scopes", () => {
  const r = conditional();
  const t = time(r);
  r.brief.fixed = [
    {
      id: "workshop",
      name: "制作课",
      evidence: "制作课09:00准时开始",
      day: 1,
      entryTime: "09:00",
      reserved: false,
    },
  ];
  r.brief.limits.push({ scope: "onsite", maxMinutes: 30 });
  t.steps[0]!.notBefore = "08:10";
  t.steps[1] = {
    label: "制作课",
    fixedId: "workshop",
    onsite: true,
    basis: "given",
    minMinutes: 30,
    maxMinutes: 30,
  };
  assert.deepEqual(rules(r), []);
  const result = evaluateTiming(r.brief, t);
  assert.match(result.lines.join(""), /现场用时 30 分钟/);
  assert.match(result.lines.join(""), /另等 15 分钟/);
  assert.equal(result.metrics.shortfall, 5);
  delete t.steps[1]!.onsite;
  assert.ok(rules(r).includes("decision_timing"));
  t.steps[0]!.onsite = t.steps[2]!.onsite = true;
  assert.ok(rules(r).includes("decision_timing"));
  delete t.steps[1]!.fixedId;
  assert.ok(rules(r).includes("timing_fixed"));
});

test("timing fields cannot launder unofficial schedules, prices, private details or stale service information", () => {
  const r = conditional();
  const t = time(r);
  t.steps[0]!.basis = "source";
  assert.ok(rules(r).includes("decision_timing"));
  const text = "08:30首班船，乘船35分钟。";
  r.draft.options[0]!.facts = [{ claim: text, quote: text, sourceId: "port" }];
  r.research.pages.push({
    id: "port",
    text,
    truncated: false,
    url: "https://example.org/boat",
    retrievedAt: "2027-01-01T00:00:00Z",
    lookup: "experience",
  });
  assert.ok(rules(r).includes("decision_timing"));
  delete r.research.pages[0]!.lookup;
  assert.deepEqual(rules(r), []);
  t.gate!.fallback = "联系人姓名见纸条";
  t.to = "每人40元";
  assert.ok(rules(r).includes("public_text"));
  assert.ok(rules(r).includes("price_statement"));
});

test("an unresolved constraint must point to an actual condition, never a private exclusion or an unsupported success", () => {
  const r = conditional();
  const need = {
    id: "service",
    task: "constraint" as const,
    decision: "constraint" as const,
    expectation: "准时上课",
    actor: "本人",
    origin: "prompt",
    quote: "制作课",
  };
  r.brief.needs = [need];
  const result: Audit = {
    issues: [],
    checks: [
      {
        id: "service",
        outcome: "gap",
        evidence: [{ target: "option-1", quote: "向渡运方查实际开航" }],
      },
    ],
  };
  assert.deepEqual(auditIssues(r, result), []);
  result.checks[0]!.evidence[0]!.quote = "首班渡船";
  assert.match(auditIssues(r, result).join(""), /待核/);
  result.checks[0]!.evidence[0]!.quote = "实际开航";
  r.brief.needs[0]!.task = "excluded";
  assert.match(auditIssues(r, result).join(""), /尚未/);
  r.brief.needs[0]!.task = "constraint";
  r.draft.decision = "question";
  assert.match(auditIssues(r, result).join(""), /尚未/);
});

test("only an applicable source used in the selected group can discharge an open public check", () => {
  const r = structuredClone(suzhou);
  r.brief.openChecks = [{ day: 2, condition: "能否参观" }];
  const open = () => documentFindings(r).some((f) => f.rule === "open_check");
  assert.equal(open(), true);
  r.draft.routes = [{ groupId: "saturday", start: "站", end: "站", legs: [], resolves: ["tower"] }];
  assert.equal(open(), true);
  r.draft.routes[0]!.resolves = ["museum"];
  assert.equal(open(), false);
  r.brief.openChecks[0]!.day = 1;
  assert.equal(open(), true);
  r.brief.openChecks[0]!.day = 2;
  r.research.pages.find((p) => p.id === "museum")!.lookup = "experience";
  assert.equal(open(), true);
});

test("a slow option cannot prove all alternatives impossible", () => {
  const r = fixture();
  r.words = ["可用90分钟。北线往返40分钟，南线往返70分钟。两条路线都停留35分钟。"];
  r.brief.limits = [{ maxMinutes: 90 }];
  r.draft.options = [40, 70].map((n) => ({
    name: n === 40 ? "北线" : "南线",
    tradeoff: "沿河散步",
    condition: "按照题设",
    facts: [],
    timing: {
      day: 1,
      from: "客栈",
      to: "客栈",
      steps: [
        { label: "往返", basis: "given", minMinutes: n, maxMinutes: n },
        { label: "停留", basis: "given", minMinutes: 35, maxMinutes: 35 },
      ],
    },
  }));
  assert.deepEqual(rules(r), ["timing_proof"]);
  assert.deepEqual(
    validationReport(r).timelines!.map((t) => t.status),
    ["estimated", "impossible"],
  );
  r.draft.decision = "comparison";
  r.brief.request = "comparison";
  assert.deepEqual(rules(r), []);
});

test("a stated time of day cannot supply a duration but a shared range unit covers both ends", () => {
  const r = fixture();
  r.draft.decision = "question";
  r.brief.limits = [];
  r.words = ["9点30分集合，往返20–40分钟。"];
  time(r).steps = [{ label: "往返", basis: "given", minMinutes: 20, maxMinutes: 40 }];
  assert.deepEqual(rules(r), []);
  time(r).steps.push({ label: "散步", basis: "given", minMinutes: 30, maxMinutes: 30 });
  assert.ok(rules(r).includes("decision_timing"));
});

test("a deadline can be derived, but an actual first service, last service or another deadline cannot be invented", () => {
  const r = fixture();
  r.brief.limits[0]!.available!.end = "11:00";
  const o = r.draft.options[0]!;
  o.tradeoff = "08:30首班船。倒推最晚须在08:25发车。";
  assert.deepEqual(rules(r), []);
  assert.match(evaluateTiming(r.brief, time(r)).lines.join(""), /最早可用时刻之前起步.*08:25/);
  for (const text of ["08:25首班船", "倒推须在08:26发车", "08:30末班船", "08:25发车"]) {
    o.tradeoff = text;
    assert.ok(rules(r).includes("time_statement"), text);
  }
  o.tradeoff = "首班也来不及";
  time(r).steps[1]!.finishBy = "09:30";
  assert.deepEqual(rules(r), []);
  time(r).steps[1]!.finishBy = "09:31";
  assert.ok(rules(r).includes("decision_timing"));
});

test("variable events retain a subtotal between consecutive starts without inventing a clock or bounding a wait", () => {
  const r = conditional();
  r.brief.limits = [];
  const t = time(r);
  t.steps = [
    { label: "从住处步行", basis: "estimate", minMinutes: 15, maxMinutes: 25 },
    { label: "取材料", anchor: "领取开始", basis: "estimate", minMinutes: 10, maxMinutes: 10 },
    { label: "等待交接", basis: "unknown", minMinutes: 0, maxMinutes: null },
    { label: "搬运", basis: "estimate", minMinutes: 20, maxMinutes: 30 },
    { label: "制作", anchor: "开课", basis: "estimate", minMinutes: 40, maxMinutes: 40 },
    { label: "回住处", basis: "estimate", minMinutes: 15, maxMinutes: 20 },
  ];
  t.gate!.check = "向主办方确认领取和开课间隔，核实能否在40分钟预算之外容纳交接等待";
  assert.deepEqual(rules(r), []);
  const { lines, metrics } = evaluateTiming(r.brief, t);
  assert.equal(metrics.upper, null);
  assert.match(lines.join("\n"), /领取开始 → 开课 · 分段预算 30–40 分钟，另加待核/);
  assert.match(lines.join("\n"), /开课 → 西码头 · 分段预算 55–60 分钟/);
  assert.deepEqual(
    lines.filter((line) => line.includes(" · 依次 ")).map((line) => line.split(" · 依次 ")[1]),
    ["从住处步行", "取材料 → 等待交接（核实实际用时） → 搬运", "制作 → 回住处"],
  );
  assert.doesNotMatch(lines.join("\n"), /\d\d:\d\d/);
  t.gate!.check = "搬运与领料只需27分钟";
  const problem = documentFindings(r).find((f) => f.rule === "timing_prose");
  assert.equal(problem?.facts.field, "gate");
  assert.match(problem!.reason, /option-1.*gate/);
  t.steps[2]!.anchor = "订单编号 1234";
  assert.ok(rules(r).includes("public_text"));
});

test("the review and delivered answer retain every step after the last event, including open waits", async () => {
  const r = conditional();
  r.brief.limits = [];
  const t = time(r);
  t.steps = [
    {
      label: "参观",
      anchor: "入场",
      category: "activity",
      basis: "estimate",
      minMinutes: 30,
      maxMinutes: 45,
    },
    { label: "领取寄存物", basis: "unknown", minMinutes: 5, maxMinutes: null },
    { label: "步行到渡口", basis: "estimate", minMinutes: 6, maxMinutes: 12 },
    { label: "候船", basis: "unknown", minMinutes: 0, maxMinutes: null },
    { label: "乘船", basis: "estimate", minMinutes: 20, maxMinutes: 25 },
  ];
  const { lines, metrics } = optionTiming(r.brief, r.draft, 0)!;
  assert.equal(metrics.upper, null);
  assert.match(lines.join("\n"), /入场 → 西码头 · 分段预算 61–87 分钟，另加待核/);
  assert.match(
    lines.join("\n"),
    /依次 参观 → 领取寄存物（核实实际用时） → 步行到渡口 → 候船（核实实际用时） → 乘船/,
  );
  assert.ok(lines.includes("参观结束 → 西码头 · 后续全部环节 下限 31 分钟，上限待核"));
  const { reader } = JSON.parse(
    auditInput({ prompt: r.words![0]!, notes: [], today: "2027-02-01" }, r),
  );
  assert.deepEqual(reader.options[0].calculation, lines);
  let markdown = "";
  const result = await deliver(r, {
    runId: "decision",
    signal: new AbortController().signal,
    fs: {
      stat: async () => null,
      read: async () => assert.fail("unexpected read"),
      async write({ content }) {
        markdown = content;
      },
    },
  });
  assert.equal(result.data.status, "saved");
  assert.ok(markdown.includes(lines.join("\n\n")));
});

function waitForReturn() {
  const r = conditional();
  r.brief.limits = [];
  r.words = ["08:00 到，手工课用时30分钟，回程渡船10:00开始运营，乘船35分钟。"];
  const t = time(r);
  t.start = "08:00";
  t.steps = [
    {
      label: "手工课",
      anchor: "开课",
      category: "activity",
      basis: "given",
      minMinutes: 30,
      maxMinutes: 30,
    },
    { label: "乘船回程", basis: "given", notBefore: "10:00", minMinutes: 35, maxMinutes: 35 },
  ];
  return r;
}

test("the return after the last activity includes waiting for the first service", () => {
  const r = waitForReturn();
  assert.equal(validationReport(r).ok, true);
  const { lines, metrics } = optionTiming(r.brief, r.draft, 0)!;
  assert.equal(metrics.lower, 155);
  assert.equal(metrics.upper, 155);
  assert.match(lines.join("\n"), /开课 → 西码头 · 分段预算 155 分钟（含另等）/);
  assert.match(lines.join("\n"), /乘船回程前另等 90 分钟/);
  assert.ok(lines.includes("手工课结束 → 西码头 · 后续全部环节 125 分钟（含另等）"));

  // An anchor is the start of the next step. Only the wait belongs to this interval.
  time(r).steps[1]!.anchor = "登船";
  const anchored = optionTiming(r.brief, r.draft, 0)!;
  assert.match(anchored.lines.join("\n"), /开课 → 登船 · 分段预算 120 分钟（含另等）/);
  assert.ok(anchored.lines.includes("手工课结束 → 登船 · 后续全部环节 90 分钟（含另等）"));
  assert.ok(anchored.lines.includes("登船 → 西码头 · 分段预算 35 分钟 · 依次 乘船回程"));
});

test("later arrivals absorb the wait instead of adding its maximum to the slowest return", () => {
  const r = waitForReturn();
  const t = time(r);
  const activity = t.steps[0]!;
  activity.basis = "estimate";
  activity.maxMinutes = 60;
  const approach = { label: "到渡口", basis: "estimate" as const, minMinutes: 10, maxMinutes: 45 };
  t.steps.splice(1, 0, approach);
  const trial = () => evaluateTiming(r.brief, t).lines.join("\n");
  assert.match(trial(), /手工课结束 → 西码头 · 后续全部环节 95–125 分钟（含另等）/);
  assert.match(trial(), /开课 → 西码头 · 分段预算 155 分钟（含另等）/);
  activity.basis = "unknown";
  activity.maxMinutes = null;
  assert.match(trial(), /手工课结束 → 西码头 · 后续全部环节 45–125 分钟（含另等）/);
  activity.basis = "estimate";
  activity.maxMinutes = 60;
  t.steps[1] = { ...approach, basis: "unknown", maxMinutes: null };
  assert.match(trial(), /手工课结束 → 西码头 · 后续全部环节 下限 95 分钟，上限待核/);
  assert.match(trial(), /开课 → 西码头 · 分段预算 下限 155 分钟，上限待核/);
});

test("each opening wait belongs to the approach, even when several windows interact", () => {
  const r = waitForReturn();
  const t = time(r);
  t.steps[0]!.notBefore = "08:30";
  t.steps[1]!.anchor = "登船";
  t.steps.unshift({
    label: "乘车",
    basis: "given",
    notBefore: "08:05",
    minMinutes: 10,
    maxMinutes: 50,
  });
  r.words!.push("08:05 起可乘车，用时10至50分钟。手工课最早08:30开始。");
  assert.equal(validationReport(r).ok, true);
  const { lines, metrics } = evaluateTiming(r.brief, t);
  assert.equal(metrics.lower, 155);
  assert.equal(metrics.upper, 155);
  const text = lines.join("\n");
  assert.match(text, /西码头 → 开课 · 分段预算 30–55 分钟（含另等）/);
  assert.match(text, /开课 → 登船 · 分段预算 65–90 分钟（含另等）/);
  assert.match(text, /手工课结束 → 登船 · 后续全部环节 35–60 分钟（含另等）/);
});

test("an opening wait is shown before the event without padding the next activity or return", () => {
  const r = conditional();
  const t = time(r);
  t.steps[0]!.notBefore = "08:10";
  t.steps[1]!.anchor = "开课";
  t.steps[1]!.category = "activity";
  const { lines, metrics } = evaluateTiming(r.brief, t);
  assert.equal(metrics.lower, 115);
  assert.ok(
    lines.includes(
      "西码头 → 开课 · 分段预算 50 分钟（含另等） · 依次 首班渡船 → 手工课前另等 15 分钟",
    ),
  );
  assert.ok(lines.includes("开课 → 西码头 · 分段预算 65 分钟 · 依次 手工课 → 乘船回程"));
  assert.ok(lines.includes("手工课结束 → 西码头 · 后续全部环节 35 分钟"));
  t.steps[0]!.notBefore = "08:30";
  t.steps[0]!.anchor = "首航";
  const anchored = evaluateTiming(r.brief, t);
  assert.ok(anchored.lines.includes("西码头 → 首航 · 另等 20 分钟"));
  assert.ok(anchored.lines.includes("首航 → 开课 · 分段预算 35 分钟 · 依次 首班渡船"));
});

test("a wait between activities affects only the cutoffs that still include it", () => {
  const r = conditional();
  r.brief.limits = [];
  const t = time(r);
  const activity = {
    category: "activity",
    basis: "estimate",
    minMinutes: 8,
    maxMinutes: 12,
  } as const;
  t.steps = [
    { ...activity, label: "选材", anchor: "领料" },
    { label: "等候工具", basis: "unknown", minMinutes: 2, maxMinutes: null },
    { ...activity, label: "组装" },
    { label: "回程", basis: "estimate", minMinutes: 15, maxMinutes: 20 },
  ];
  const { lines } = evaluateTiming(r.brief, t);
  assert.deepEqual(
    lines.filter((line) => line.includes("后续全部环节")),
    [
      "选材结束 → 西码头 · 后续全部环节 下限 25 分钟，上限待核",
      "组装结束 → 西码头 · 后续全部环节 15–20 分钟",
    ],
  );
});

test("a genuine wait is absorbed by a flexible departure, never a fixed one", () => {
  const r = conditional();
  r.brief.limits = [{ available: { start: "07:00", end: "11:00" }, maxMinutes: 50 }];
  const t = time(r);
  t.steps = [
    {
      label: "艺术课",
      notBefore: "09:00",
      startBy: "09:00",
      basis: "given",
      minMinutes: 30,
      maxMinutes: 30,
    },
  ];
  const flexible = evaluateTiming(r.brief, t);
  assert.equal(flexible.metrics.upper, 50);
  assert.equal(flexible.metrics.status, "estimated");
  assert.match(flexible.lines.join(""), /08:40 起算/);
  t.start = "07:00";
  assert.equal(evaluateTiming(r.brief, t).metrics.shortfall, 100);
});

test("a full rendered gate excerpt counts, and private labels stay out of every public answer field", () => {
  const r = conditional();
  r.brief.needs = [
    {
      id: "time",
      origin: "prompt",
      task: "constraint",
      decision: "constraint",
      quote: "制作课",
      actor: "本人",
      expectation: "准点开课",
    },
  ];
  assert.deepEqual(
    auditIssues(r, {
      issues: [],
      checks: [
        {
          id: "time",
          outcome: "gap",
          evidence: [{ target: "option-1", quote: "采用前核对 · 向渡运方查实际开航" }],
        },
      ],
    }),
    [],
  );
  for (const field of ["title", "conclusion", "next"] as const) {
    const test = structuredClone(r);
    test.draft[field] = "旅客姓名：测试甲";
    assert.ok(rules(test).includes("public_text"));
  }
});

test("totals for one mode span breaks and exclude forced waits and unrelated activities", () => {
  const r = fixture();
  const t = time(r);
  t.steps[0]!.category = "transit";
  t.steps[2]!.category = "transit";
  t.steps[1]!.category = "activity";
  const { lines, metrics } = evaluateTiming(r.brief, t);
  assert.equal(metrics.lower, 120);
  const sums = "分项试算（已计入全程） · 乘车船等交通 70 分钟 · 活动 30 分钟";
  assert.ok(lines.includes(sums));
  assert.ok(auditInput({ prompt: r.words![0]!, notes: [], today: "2027-02-01" }, r).includes(sums));
  assert.equal(lines.filter((l) => l.startsWith("- ") && l.includes(" · 乘车船等交通")).length, 2);
});

test("one open duration does not turn another category into an unbounded estimate", () => {
  const r = conditional();
  r.brief.limits = [];
  const t = time(r);
  t.steps = [
    { label: "骑往渡口", category: "cycling", basis: "estimate", minMinutes: 15, maxMinutes: 25 },
    { label: "等船", category: "waiting", basis: "unknown", minMinutes: 5, maxMinutes: null },
    { label: "乘船", basis: "given", minMinutes: 35, maxMinutes: 35 },
    { label: "等候取车", category: "waiting", basis: "estimate", minMinutes: 10, maxMinutes: 20 },
    { label: "骑到集合点", category: "cycling", basis: "estimate", minMinutes: 20, maxMinutes: 25 },
  ];
  const { lines, metrics } = evaluateTiming(r.brief, t);
  assert.equal(metrics.lower, 85);
  assert.equal(metrics.upper, null);
  assert.match(lines.join("\n"), /骑行 35–50 分钟 · 单列等候 下限 15 分钟，上限待核/);
  assert.deepEqual(rules(r), []);
  assert.equal(
    decisionSchema.safeParse({
      ...r.draft,
      options: [
        { ...r.draft.options[0], timing: { ...t, steps: [{ ...t.steps[0], category: "custom" }] } },
      ],
    }).success,
    false,
  );
});

test("one compound input does not establish two independent durations", () => {
  for (const phrase of ["1小时15分钟", "1 hour and 15 minutes", "１小时１５分"]) {
    const r = conditional();
    r.words = ["只能坐船，航行" + phrase];
    r.brief.limits = [];
    const leg = { label: "出海", basis: "given" as const, minMinutes: 75, maxMinutes: 75 };
    time(r).steps = [leg];
    assert.deepEqual(rules(r), []);
    for (const fragment of [15, 60]) {
      leg.minMinutes = leg.maxMinutes = fragment;
      assert.ok(rules(r).includes("decision_timing"));
    }
  }
});

test("a cumulative mode limit applies across breaks, without capping the whole day", () => {
  const r = conditional(),
    t = time(r);
  t.steps = [
    { label: "去程", category: "cycling", basis: "estimate", minMinutes: 20, maxMinutes: 30 },
    { label: "休息", category: "rest", basis: "estimate", minMinutes: 60, maxMinutes: 80 },
    { label: "返程", category: "cycling", basis: "estimate", minMinutes: 15, maxMinutes: 20 },
  ];
  const check = (maxCyclingMinutes: number) => {
    r.brief.limits = [{ maxCyclingMinutes }];
    return evaluateTiming(r.brief, t);
  };
  assert.equal(check(50).metrics.status, "estimated");
  assert.equal(check(45).metrics.status, "conditional");
  assert.equal(check(30).metrics.status, "impossible");
  assert.match(check(30).lines.join(""), /骑行累计至少超出 5 分钟/);
  delete t.steps[0]!.category;
  assert.match(check(30).issues.join(""), /分类/);
});

test("a cutoff after an activity includes meals and packing before the next event", () => {
  const r = conditional(),
    t = time(r);
  r.brief.limits = [];
  t.steps = [
    { label: "制作", category: "activity", basis: "estimate", minMinutes: 40, maxMinutes: 50 },
    { label: "用餐", category: "rest", basis: "estimate", minMinutes: 30, maxMinutes: 40 },
    { label: "整理材料", basis: "estimate", minMinutes: 10, maxMinutes: 15 },
    { label: "乘船", anchor: "开船", basis: "estimate", minMinutes: 30, maxMinutes: 30 },
  ];
  assert.match(
    evaluateTiming(r.brief, t).lines.join(""),
    /制作结束 → 开船 · 后续全部环节 40–55 分钟/,
  );
  t.steps[2]!.maxMinutes = null;
  assert.match(
    evaluateTiming(r.brief, t).lines.join(""),
    /制作结束 → 开船 · 后续全部环节 下限 40 分钟，上限待核/,
  );
});

test("a final rest is separate from returning, even with an open wait before it", () => {
  const r = conditional();
  r.brief.limits = [];
  const t = time(r);
  t.steps = [
    {
      label: "观演",
      anchor: "开场",
      category: "activity",
      basis: "estimate",
      minMinutes: 60,
      maxMinutes: 60,
    },
    { label: "等车", category: "waiting", basis: "unknown", minMinutes: 0, maxMinutes: null },
    { label: "返回", category: "transit", basis: "estimate", minMinutes: 20, maxMinutes: 30 },
    { label: "用餐", category: "rest", basis: "estimate", minMinutes: 30, maxMinutes: 40 },
    { label: "休息", category: "rest", basis: "estimate", minMinutes: 90, maxMinutes: 90 },
  ];
  const { lines, metrics } = evaluateTiming(r.brief, t);
  const text = lines.join("\n");
  assert.match(text, /开场 → 末段餐休开始 · 分段预算 80–90 分钟，另加待核/);
  assert.match(text, /末段餐休开始 → 西码头（餐休结束） · 分段预算 120–130 分钟/);
  assert.match(text, /全程用时（含末段餐休） 下限 200 分钟，上限待核/);
  assert.equal(metrics.upper, null);
  t.steps[3]!.anchor = "开饭";
  const anchored = evaluateTiming(r.brief, t).lines.join("\n");
  assert.match(anchored, /开场 → 开饭/);
  assert.doesNotMatch(anchored, /末段餐休开始/);
  t.steps.push({
    label: "离开",
    category: "walking",
    basis: "estimate",
    minMinutes: 5,
    maxMinutes: 5,
  });
  assert.doesNotMatch(evaluateTiming(r.brief, t).lines.join("\n"), /餐休结束|含末段餐休/);
});

function overnightTrip() {
  const r = conditional();
  r.brief.dayCount = 2;
  r.brief.limits = [];
  r.words = ["20:00出发，观演90分钟，返回客栈30分钟，休息480分钟。第二天07:00出发，步行10分钟。"];
  const t = time(r);
  t.start = "20:00";
  t.steps = [
    { label: "观演", category: "activity", basis: "given", minMinutes: 90, maxMinutes: 90 },
    { label: "返回客栈", category: "walking", basis: "given", minMinutes: 30, maxMinutes: 30 },
    { label: "休息", category: "rest", basis: "given", minMinutes: 480, maxMinutes: 480 },
  ];
  const o = structuredClone(r.draft.options[0]!);
  o.name = "次晨";
  o.timing = {
    ...t,
    day: 2,
    start: "07:00",
    steps: [{ label: "步行", category: "walking", basis: "given", minMinutes: 10, maxMinutes: 10 }],
  };
  r.draft.options.push(o);
  return r;
}

test("overnight rest can cross midnight and must fit the next confirmed start", () => {
  const r = overnightTrip();
  assert.equal(validationReport(r).timelines![0]!.status, "estimated");
  const read = () =>
    JSON.parse(
      auditInput({ prompt: r.words![0]!, notes: [], today: "2027-02-01" }, r),
    ).reader.options[0].calculation.join("\n");
  assert.match(read(), /到 次日 06:00/);
  assert.doesNotMatch(read(), /超出/);
  const next = r.draft.options[1]!.timing!;
  next.start = "05:30";
  r.words!.push("次日改为05:30出发。");
  assert.equal(validationReport(r).timelines![0]!.shortfall, 30);
  assert.match(read(), /次日 05:30/);
  r.brief.dates = ["2027-06-05", "2027-06-07"];
  delete r.brief.dayCount;
  assert.equal(validationReport(r).timelines![0]!.status, "conditional");
  r.brief.dates[1] = "2027-06-06";
  assert.equal(validationReport(r).timelines![0]!.shortfall, 30);
  delete next.start;
  assert.equal(validationReport(r).timelines![0]!.status, "conditional");
  assert.match(read(), /次日.*待核/);
  r.draft.decision = "infeasible";
  r.draft.options.pop();
  assert.ok(rules(r).includes("timing_proof"));
});

test("a rest cannot hide a late journey, explicit limit, final day or independent choice", () => {
  const r = overnightTrip();
  const t = time(r);
  const trial = () => evaluateTiming(r.brief, t);
  assert.equal(trial().proof, false);
  r.brief.limits = [{ maxMinutes: 500 }];
  assert.equal(trial().metrics.shortfall, 100);
  r.brief.limits = [{ available: { start: "20:00", end: "23:00" } }];
  assert.equal(trial().metrics.shortfall, 420);
  r.brief.limits = [];
  r.brief.dayCount = 1;
  assert.equal(trial().metrics.shortfall, 360);
  r.brief.dayCount = 2;
  t.start = "23:00";
  assert.equal(trial().metrics.shortfall, 60);
  t.start = "20:00";
  r.draft.decision = "comparison";
  r.draft.options[1]!.timing!.start = "05:30";
  assert.equal(validationReport(r).timelines![0]!.status, "conditional");
});

test("a conditional draft points to the exact event fields that duplicate time arithmetic", () => {
  const r = conditional();
  const steps = time(r).steps;
  steps[0]!.anchor = "开课前45分钟";
  steps[1]!.label = "步行15分钟";
  const problem = documentFindings(r).find((f) => f.rule === "timing_prose");
  assert.equal(problem?.facts.fields, "timing.steps[0].anchor,timing.steps[1].label");
  assert.match(problem!.reason, /option-1.*steps\[0\]\.anchor/);
});

test("multi-day advice shows every decision before the ledger and preserves every audited line", async () => {
  const r = overnightTrip();
  time(r).steps[0]!.anchor = "开场";
  const { reader } = JSON.parse(
    auditInput({ prompt: r.words![0]!, notes: [], today: "2027-02-01" }, r),
  );
  let text = "";
  const result = await deliver(r, {
    runId: "two-days",
    signal: new AbortController().signal,
    fs: {
      stat: async () => null,
      read: async () => assert.fail("unexpected read"),
      async write({ content }) {
        text = content;
      },
    },
  });
  assert.equal(result.data.status, "saved");
  const [front, detail] = text.split("## 逐段时间与依据");
  assert.ok(front && detail);
  assert.ok(front.includes(r.draft.next));
  assert.match(front, /关键节点.*观演.*次晨.*条件不符/s);
  assert.doesNotMatch(front, /- 休息 ·/);
  assert.match(detail, /- 休息 · .*次日 06:00/);
  for (const option of reader.options)
    for (const line of option.calculation) assert.ok(text.includes(line), line);
});
