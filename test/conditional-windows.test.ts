import assert from "node:assert/strict";
import test from "node:test";
import { auditInput } from "../src/audit.ts";
import { decisionSchema, type Decision, type EditorialReview } from "../src/contract.ts";
import { evaluateTiming, optionTiming } from "../src/decision-timing.ts";
import { documentFindings } from "../src/validate.ts";

type Review = EditorialReview & { draft: Decision };
function workshop(): Review {
  const quote = "材料站 10:00 开放，领料后须在 11:00 前到教室。";
  return {
    words: ["参加制作课，回到车站。"],
    brief: {
      request: "guide",
      purpose: "制作课",
      flexible: "出发时刻",
      mode: "day",
      dayCount: 1,
      dates: [],
      fixed: [],
      limits: [],
      overview: "领料与到课",
      focus: ["制作课"],
    },
    research: {
      pages: [
        {
          id: "school",
          url: "https://example.org/workshop",
          retrievedAt: "2027-01-01T00:00:00Z",
          truncated: false,
          text: quote,
        },
      ],
      gaps: [],
    },
    draft: decisionSchema.parse({
      decision: "conditional",
      title: "制作课当日往返",
      conclusion: "视接驳情况选择。",
      options: [
        {
          name: "制作课",
          tradeoff: "先领材料再去上课",
          condition: "能赶上报到",
          facts: [{ sourceId: "school", claim: quote, quote }],
          timing: {
            day: 1,
            from: "车站",
            to: "车站",
            trialStart: "09:00",
            steps: [
              { label: "候车", basis: "unknown", minMinutes: 0, maxMinutes: null },
              { label: "乘车", basis: "estimate", minMinutes: 15, maxMinutes: 30 },
              {
                label: "材料站开放",
                anchor: "领料",
                basis: "source",
                notBefore: "10:00",
                minMinutes: 0,
                maxMinutes: 0,
              },
              { label: "取材料", basis: "estimate", minMinutes: 5, maxMinutes: 15 },
              { label: "步行", basis: "estimate", minMinutes: 15, maxMinutes: 25 },
              {
                label: "到教室",
                anchor: "报到",
                basis: "source",
                startBy: "11:00",
                minMinutes: 0,
                maxMinutes: 0,
              },
              { label: "上课和返程", basis: "estimate", minMinutes: 90, maxMinutes: 120 },
            ],
            gate: {
              check: "向车站确认候车和抵达材料站的时间",
              fallback: "若赶不上报到则放弃上课并改期",
            },
          },
        },
      ],
      next: "先联系车站。",
    }),
  };
}
const timing = (r: Review) => r.draft.options[0]!.timing!;
const rules = (r: Review) => documentFindings(r).map((f) => f.rule);

test("a bounded middle interval survives an open approach without bounding the day", () => {
  const r = workshop();
  assert.deepEqual(documentFindings(r), []);
  const { lines, metrics } = evaluateTiming(r.brief, timing(r));
  assert.equal(metrics.upper, null);
  assert.equal(metrics.status, "conditional");
  const window = lines.find((s) => s.startsWith("单独核算"))!;
  assert.match(
    window,
    /领料 → 报到（至开始）.*10:00 开始，最早 10:20.*上限 10:40.*前段用时未定.*最晚 10:20 开始/,
  );
  assert.match(lines.join(""), /建议从 09:00 出发试算.*仅为预算/);
  const { reader } = JSON.parse(
    auditInput({ prompt: r.words![0]!, notes: [], today: "2027-01-01" }, r),
  );
  assert.deepEqual(reader.options[0].calculation, lines);
});

test("an open wait inside the interval leaves only an optimistic latest start", () => {
  const r = workshop();
  const t = timing(r);
  t.steps.splice(3, 0, { label: "排队", basis: "unknown", minMinutes: 5, maxMinutes: null });
  const window = () => evaluateTiming(r.brief, t).lines.find((s) => s.startsWith("单独核算"))!;
  assert.match(window(), /最早 10:25.*上限待核.*按下限.*10:35.*另扣/);
  assert.doesNotMatch(window(), /按本段上限/);
  t.trialStart = "10:30";
  assert.match(window(), /全程试算最早 10:45 才能开始本段/);
  const conflict = evaluateTiming(r.brief, t);
  assert.equal(conflict.metrics.shortfall, 10);
  assert.equal(conflict.proof, false);
});

test("waiting for the next opening does not obscure readiness or invent a deadline", () => {
  const r = workshop();
  const t = timing(r);
  const target = t.steps[5]!;
  target.notBefore = target.startBy;
  delete target.startBy;
  const window = () => evaluateTiming(r.brief, t).lines.find((s) => s.startsWith("单独核算"))!;
  assert.match(window(), /最早 11:00.*10:20 到位等候/);
  assert.doesNotMatch(window(), /倒推|最晚/);
  target.startBy = target.notBefore;
  assert.match(window(), /10:20 到位等候.*倒推.*最晚 10:20 开始/);
});

test("a finish deadline includes the event itself and intermediate opening waits", () => {
  const r = workshop();
  const t = timing(r);
  t.steps[5] = {
    label: "办理报到",
    anchor: "报到",
    basis: "given",
    minMinutes: 10,
    maxMinutes: 10,
    finishBy: "11:00",
  };
  t.steps.splice(4, 0, {
    label: "便道开通",
    basis: "given",
    minMinutes: 0,
    maxMinutes: 0,
    notBefore: "10:20",
  });
  r.words!.push("便道10:20开通，报到需10分钟，11:00前完成。");
  assert.deepEqual(documentFindings(r), []);
  const window = () => evaluateTiming(r.brief, t).lines.find((s) => s.startsWith("单独核算"))!;
  assert.match(window(), /报到（至完成）.*最早 10:45.*上限 10:55.*最晚 10:10 开始/);
  t.steps[4]!.notBefore = "10:40";
  assert.match(window(), /即使按下限也至少晚 5 分钟/);
});

test("a proposed departure cannot replace evidence, the gate, numeric checks or user limits", () => {
  const r = workshop();
  const t = timing(r);
  t.start = "09:00";
  assert.ok(evaluateTiming(r.brief, t).issues.some((s) => s.includes("只能选一个")));
  delete t.trialStart;
  assert.ok(rules(r).includes("decision_timing"));
  delete t.start;
  t.trialStart = "09:00";
  r.brief.limits = [{ available: { start: "09:30", end: "15:00" } }];
  assert.ok(rules(r).includes("decision_timing"));
  t.trialStart = "15:30";
  assert.ok(rules(r).includes("decision_timing"));
  t.trialStart = "09:00";
  r.brief.limits = [{ maxMinutes: 110 }];
  assert.equal(evaluateTiming(r.brief, t).metrics.shortfall, 60);
  t.steps[2]!.notBefore = "09:00";
  assert.ok(rules(r).includes("decision_timing"));
  t.steps[2]!.notBefore = "10:00";
  r.research.pages[0]!.lookup = "experience";
  assert.ok(rules(r).includes("decision_timing"));
  delete r.research.pages[0]!.lookup;
  t.gate!.check = "请核实09:00开车";
  assert.ok(rules(r).includes("timing_prose"));
  r.brief.request = "question";
  t.steps.shift();
  delete t.gate;
  assert.ok(rules(r).includes("decision_timing"));
});

test("a failed trial remains a conflict but cannot prove that travel is impossible", () => {
  const r = workshop();
  const t = timing(r);
  t.steps = [{ label: "行车", basis: "given", minMinutes: 35, maxMinutes: 35 }];
  r.words!.push("行车35分钟。");
  r.brief.limits = [{ available: { start: "08:00", end: "09:30" } }];
  const result = evaluateTiming(r.brief, t);
  assert.equal(result.metrics.shortfall, 5);
  assert.equal(result.proof, false);
  assert.doesNotMatch(result.lines.join(""), /按给定条件冲突/);
  r.draft.decision = "infeasible";
  assert.ok(rules(r).includes("decision_timing"));
  assert.ok(rules(r).includes("timing_proof"));
});

test("a following trial constrains overnight rest only across consecutive travel days", () => {
  const r = workshop();
  r.brief.dayCount = 2;
  const t = timing(r);
  const next = structuredClone(r.draft.options[0]!);
  next.name = "返程";
  next.timing!.day = 2;
  next.timing!.trialStart = "05:30";
  r.draft.options.push(next);
  delete t.trialStart;
  t.start = "20:00";
  t.steps = [
    { label: "回旅店", basis: "given", minMinutes: 120, maxMinutes: 120 },
    { label: "睡眠", category: "rest", basis: "given", minMinutes: 480, maxMinutes: 480 },
  ];
  const result = optionTiming(r.brief, r.draft, 0)!;
  assert.equal(result.metrics.shortfall, 30);
  assert.equal(result.proof, false);
  assert.match(result.lines.join(""), /次日建议的出发时刻 05:30 试算/);
  r.brief.dates = ["2027-02-10", "2027-02-12"];
  assert.equal(optionTiming(r.brief, r.draft, 0)!.metrics.shortfall, null);
});

test("a next-day clock gives a cutoff, not a midnight start for a relative first day", () => {
  const r = workshop();
  r.brief.dayCount = 2;
  const next = structuredClone(r.draft.options[0]!);
  next.name = "返程";
  next.timing!.day = 2;
  next.timing!.trialStart = "05:30";
  r.draft.options.push(next);
  const t = timing(r);
  delete t.trialStart;
  t.steps = [
    { label: "回旅店", basis: "estimate", minMinutes: 90, maxMinutes: 120 },
    { label: "睡眠", category: "rest", basis: "estimate", minMinutes: 480, maxMinutes: 480 },
  ];
  const result = () => optionTiming(r.brief, r.draft, 0)!;
  assert.equal(result().metrics.status, "conditional");
  assert.equal(result().metrics.upper, 600);
  assert.match(result().lines.join(""), /出发时刻待核.*次日 05:30.*最晚 19:30 出发/);
  assert.doesNotMatch(result().lines.join(""), /起算后 1770|00:00/);
  // A relative duration cap is not a wall clock either.
  r.brief.limits = [{ day: 1, maxMinutes: 560 }];
  assert.equal(result().metrics.status, "impossible");
  assert.doesNotMatch(result().lines.join(""), /本日最晚/);
  r.brief.limits = [{ day: 1, maxMinutes: 610 }];
  assert.match(result().lines.join(""), /最晚 19:30 出发/);
  t.trialStart = "19:30";
  assert.equal(result().metrics.status, "estimated");
  t.trialStart = "20:00";
  assert.equal(result().metrics.shortfall, 30);
  delete t.trialStart;
  next.timing!.trialStart = "10:00";
  assert.match(result().lines.join(""), /最晚 22:00 出发/);
  t.steps[0]!.basis = "unknown";
  t.steps[0]!.maxMinutes = null;
  assert.equal(result().metrics.status, "conditional");
  assert.doesNotMatch(result().lines.join(""), /本日最晚/);
});

test("the last light event keeps its own cutoff when the day budget is tighter", () => {
  const r = workshop();
  const t = timing(r);
  t.light = { latitude: 0, longitude: 0, start: "2027-03-20", utcOffsetMinutes: 0 };
  t.trialStart = "16:00";
  r.words!.push("16:00 才能出发，步行40分钟。");
  t.steps = [
    {
      label: "步行",
      anchor: "动身",
      basis: "given",
      notBefore: "16:00",
      minMinutes: 40,
      maxMinutes: 40,
    },
    {
      label: "布置器材",
      anchor: "就位",
      basis: "estimate",
      reachBy: "sunset",
      minMinutes: 20,
      maxMinutes: 20,
    },
  ];
  const result = () => evaluateTiming(r.brief, t);
  const line = () => result().lines.find((s) => s.startsWith("单独核算"))!;
  assert.match(line(), /最早 17:00.*按本段上限倒推.*17:10/);
  r.brief.limits = [{ maxMinutes: 90 }];
  assert.match(line(), /含后续安排.*最晚 16:30 开始/);
  r.brief.limits = [{ maxMinutes: 30 }];
  assert.equal(result().metrics.shortfall, 30);
  assert.match(line(), /最早 17:00.*后续有冲突/);
  assert.doesNotMatch(line(), /至少晚 30 分钟/);
});

test("onsite stop times allow for the entire exit, without shifting the entry deadline", () => {
  const r = workshop();
  const t = timing(r);
  t.trialStart = "09:00";
  r.brief.limits = [{ scope: "onsite", maxMinutes: 45 }];
  r.words!.push("10:00 准时入场，12:00 前离场，现场不能超过45分钟。");
  t.steps = [
    { label: "前往场馆", basis: "estimate", minMinutes: 30, maxMinutes: 60 },
    {
      label: "入场",
      basis: "given",
      onsite: true,
      minMinutes: 0,
      maxMinutes: 0,
      notBefore: "10:00",
      startBy: "10:00",
    },
    {
      label: "参观",
      anchor: "参观",
      category: "activity",
      onsite: true,
      basis: "estimate",
      minMinutes: 20,
      maxMinutes: 20,
    },
    { label: "走到出口", basis: "estimate", onsite: true, minMinutes: 5, maxMinutes: 5 },
    {
      label: "退场",
      anchor: "离开",
      onsite: true,
      basis: "given",
      minMinutes: 0,
      maxMinutes: 0,
      finishBy: "12:00",
    },
  ];
  assert.deepEqual(documentFindings(r), []);
  const result = () => evaluateTiming(r.brief, t);
  const lines = () => result().lines.join("\n");
  assert.equal(result().metrics.status, "estimated");
  assert.equal(result().requiredDeparture, 540);
  assert.match(lines(), /按最早 10:00 入场倒推，现场时限至 10:45/);
  assert.match(lines(), /最迟 10:20 开始，10:40 前结束/);
  assert.match(lines(), /单独核算 参观.*最晚 10:20 开始/);
  // A variable arrival moves the onsite clock, without changing the visit length.
  delete t.steps[1]!.startBy;
  t.steps[0]!.maxMinutes = 100;
  assert.equal(result().metrics.status, "estimated");
  assert.match(lines(), /现场用时 25 分钟/);
  assert.match(lines(), /按最早 10:00 入场倒推/);
  assert.match(lines(), /最迟 10:20 开始，10:40 前结束.*到位时间有风险/);
  t.steps[3]!.maxMinutes = null;
  t.steps[3]!.basis = "unknown";
  assert.doesNotMatch(lines(), /按后程上限倒推最迟/);
});

test("a light target counts waiting through the late edge and misses at the early edge", () => {
  const r = workshop();
  const t = timing(r);
  t.light = {
    latitude: 0,
    longitude: 0,
    start: "2027-03-20",
    end: "2027-03-30",
    utcOffsetMinutes: 0,
  };
  t.steps = [
    { label: "抵达", minMinutes: 15, maxMinutes: 45, basis: "estimate", reachBy: "sunset" },
    { label: "返回", minMinutes: 30, maxMinutes: 30, basis: "estimate", waitUntil: "dusk" },
  ];
  const result = () => optionTiming(r.brief, r.draft, 0)!;
  const line = result().lines.find((s) => s.includes("预留至样本最晚"));
  assert.match(line!, /另等 523–557 分钟/);
  assert.match(line!, /到 18:58 至 19:02/);
  assert.match(line!, /不代表开放或班次/);
  assert.equal(result().metrics.lower, 598);
  assert.equal(result().metrics.upper, 602);
  assert.equal(result().issues.length, 0);
  t.trialStart = "18:30";
  assert.equal(result().metrics.status, "impossible");
  assert.equal(result().proof, false);
  delete t.light;
  assert.ok(rules(r).length);
  t.light = { latitude: 90, longitude: 0, start: "2027-06-21", utcOffsetMinutes: 0 };
  assert.ok(result().issues.length);
  delete t.trialStart;
  assert.ok(result().issues.length);
});

test("a late light sample can add waiting even after the early estimate has passed", () => {
  const r = workshop();
  const t = timing(r);
  t.light = {
    latitude: 0,
    longitude: 0,
    start: "2027-03-20",
    end: "2027-03-30",
    utcOffsetMinutes: 0,
  };
  t.trialStart = "18:00";
  t.steps = [
    { label: "准备", minMinutes: 30, maxMinutes: 30, basis: "estimate", category: "activity" },
    {
      label: "返程",
      anchor: "离开",
      basis: "estimate",
      minMinutes: 10,
      maxMinutes: 10,
      waitUntil: "dusk",
      onsite: true,
    },
  ];
  r.brief.limits = [
    { scope: "onsite", maxMinutes: 10 },
    { available: { start: "18:00", end: "18:41" } },
  ];
  const result = () => evaluateTiming(r.brief, t);
  assert.match(result().lines.join(""), /准备结束 → 离开 · 后续全部环节 0–2 分钟（含另等）/);
  assert.ok(result().lines.includes("现场用时 10 分钟"));
  assert.equal(result().metrics.status, "conditional");
  assert.equal(result().metrics.shortfall, 1);
  assert.equal(result().proof, false);
  assert.equal(result().requiredDeparture, undefined);
  t.steps[1]!.notBefore = "18:31";
  assert.match(result().lines.join(""), /另等 1–2 分钟/);
  t.steps[1]!.notBefore = "18:35";
  assert.match(result().lines.join(""), /另等 5 分钟/);
  assert.equal(result().metrics.status, "impossible");
  assert.equal(result().proof, false);
});

test("a later commitment can force an earlier cutoff even after an unknown queue", () => {
  const r = workshop();
  const t = timing(r);
  t.steps.at(-1)!.finishBy = "12:50";
  const interval = () => evaluateTiming(r.brief, t).lines.find((s) => s.startsWith("单独核算"))!;
  // 12:50 - 120 minutes after check-in - 40 minutes of approach.
  assert.match(interval(), /含后续安排.*最晚 10:10 开始/);
  assert.doesNotMatch(interval(), /最晚 10:20/);
  t.steps.at(-1)!.maxMinutes = null;
  t.steps.at(-1)!.basis = "unknown";
  assert.match(interval(), /即使按下限.*额外用时须另扣/);
  assert.doesNotMatch(interval(), /上限倒推/);
});

test("visible outing and stop times include the full exit before the next departure", () => {
  const r = workshop();
  r.brief.dayCount = 2;
  const t = timing(r);
  t.trialStart = "17:00";
  t.steps = [
    { label: "步行至场地", category: "walking", minMinutes: 15, maxMinutes: 30, basis: "estimate" },
    { label: "演出", category: "activity", minMinutes: 60, maxMinutes: 90, basis: "estimate" },
    { label: "乘车返回", category: "transit", minMinutes: 30, maxMinutes: 60, basis: "estimate" },
    { label: "晚餐和睡眠", category: "rest", minMinutes: 540, maxMinutes: 540, basis: "estimate" },
  ];
  const text = () => evaluateTiming(r.brief, t, "06:00", true).lines.join("\n");
  assert.match(text(), /末段餐休前从 17:00 到 18:45–20:00，含转场和沿途停留 105–180 分钟/);
  assert.match(text(), /演出.*按后程上限倒推最迟 18:30 开始，20:00 前结束/);
  t.steps[2]!.basis = "unknown";
  t.steps[2]!.maxMinutes = null;
  assert.match(text(), /最晚抵达待核/);
  assert.doesNotMatch(text(), /按后程上限倒推最迟/);
});
