import assert from "node:assert/strict";
import test from "node:test";
import { auditInput, auditIssues } from "../src/audit.ts";
import { draftSchema, guideSchema, type Review, type Route } from "../src/contract.ts";
import { assemble, renderGuide } from "../src/deliver.ts";
import { routeCheck } from "../src/route.ts";
import { validationReport } from "../src/validation.ts";
import { checkGuide } from "../src/validate.ts";

function travel(label: string, minMinutes: number, maxMinutes = minMinutes): Route["legs"][number] {
  return {
    kind: "travel",
    label,
    minMinutes,
    maxMinutes,
    basis: "estimate",
    condition: "按平峰预留",
  };
}

function trip(): Review {
  return {
    brief: {
      request: "guide",
      mode: "day",
      dates: [],
      dayCount: 1,
      fixed: [],
      purpose: "逛古村后坐火车回家",
      flexible: "午后可删去散步",
      overview: "河畔",
      focus: ["河畔步道", "车站接驳"],
      limits: [{ maxMinutes: 300 }],
    },
    research: { pages: [], gaps: [] },
    draft: {
      title: "河畔半日",
      intro: "午前逛完",
      preparation: [],
      places: [],
      groups: [
        {
          id: "visit",
          title: "岸边",
          pool: ["a", "b", "c"],
          selected: ["a", "b"],
          advice: "保留回站时间",
        },
      ],
      activities: ["a", "b", "c"].map((id, i) => ({
        id,
        name: ["街市", "沿岸散步", "慢游"][i]!,
        summary: "慢慢看",
        features: ["stroll"],
        why: "看看老街",
        how: "顺河走",
        notes: [{ label: "休息", body: "长椅" }],
        facts: [],
        risks: [],
        check: "天气恶劣则返站",
      })),
      arrangements: [
        {
          id: "a",
          activityId: "a",
          idea: "先去",
          durationMinutes: 100,
          transferMinutes: 0,
          walkingMinutes: 20,
        },
        {
          id: "b",
          activityId: "b",
          idea: "再走走",
          durationMinutes: 120,
          transferMinutes: 30,
          walkingMinutes: 20,
        },
        {
          id: "c",
          activityId: "c",
          idea: "有余量时才去",
          durationMinutes: 150,
          transferMinutes: 30,
          walkingMinutes: 20,
          optional: true,
        },
      ],
      routes: [
        {
          groupId: "visit",
          start: "入口",
          end: "市区",
          core: ["a"],
          legs: [
            { ...travel("换乘", 30), before: "b" },
            { ...travel("返回车站", 60), walkingMinutes: 8 },
            travel("火车返程", 180, 240),
          ],
          reduced: { omit: ["b"], condition: "晚到时从街市直接乘车，回站预留不变" },
        },
      ],
    },
  };
}

test("the reviewer and both readers see the selected stops in travel order and the exit reserve once", () => {
  const review = trip();
  review.brief.limits = [];
  const route = review.draft.routes![0]!;
  route.legs.unshift(
    { ...travel("徒步进村", 10, 15), walkingMinutes: 15, before: "a" },
    { ...travel("午饭", 20, 30), kind: "meal", before: "b" },
  );
  review.draft.arrangements[0]!.transferMinutes = 15;
  review.draft.arrangements[1]!.transferMinutes = 60;
  assert.deepEqual(checkGuide(review), []);
  const guide = guideSchema.parse(assemble(review));
  const advice = guide.groups[0]!.advice;
  assert.match(advice, /分段预算合计 520–595 分钟/);
  assert.equal(validationReport(review).totals[0]!.durationMinutes, 595);
  assert.match(
    advice,
    /徒步进村.*第 1 站 · 街市（核心），预留 100 分钟。活动结束至市区还需预留 480 分钟。.*午饭.*换乘.*第 2 站 · 沿岸散步，预留 120 分钟。活动结束至市区还需预留 300 分钟。.*返回车站.*火车返程/s,
  );
  assert.doesNotMatch(advice, /慢游|第 3 站|\d\d:\d\d/);
  const audit = JSON.parse(
    auditInput({ prompt: "去河畔走走", notes: [], today: "2027-01-01" }, review),
  );
  assert.equal(audit.reader.groups[0].advice, advice);
  assert.ok(renderGuide(guide).includes(advice));
});

test("a visit at the destination uses its whole suggested block and invents no journey home", () => {
  const review = trip();
  review.brief.limits = [];
  review.brief.dates = ["2027-05-08"];
  delete review.brief.dayCount;
  review.draft.groups[0]!.date = "2027-05-08";
  review.draft.arrangements[0]!.suggested = { start: "09:00", end: "11:00" };
  const route = review.draft.routes![0]!;
  route.legs.splice(1);
  route.endAtLastStop = true;
  route.end = "沿岸步道";
  assert.deepEqual(checkGuide(review), []);
  const advice = assemble(review).groups[0]!.advice;
  assert.match(advice, /分段预算合计 270 分钟/);
  assert.match(advice, /建议 09:00–11:00，预留 120 分钟。活动结束至沿岸步道还需预留 150 分钟/);
  assert.match(advice, /沿岸散步，预留 120 分钟。本段到此结束/);
  assert.doesNotMatch(advice, /沿岸散步，预留 120 分钟。.*还需预留/);

  review.draft.arrangements[1]!.suggested = { start: "15:00", end: "17:00" };
  const report = validationReport(review);
  assert.deepEqual(report.issues, []);
  assert.equal(report.totals[0]!.minDurationMinutes, 480);
  assert.equal(report.totals[0]!.durationMinutes, 480);
  const guide = guideSchema.parse(assemble(review));
  const timed = guide.groups[0]!.advice;
  assert.match(timed, /分段预算合计 480 分钟.*必要等候 210 分钟/);
  assert.match(timed, /活动结束至沿岸步道还需预留 360 分钟/);
  assert.doesNotMatch(timed, /270 分钟|150 分钟/);
  assert.ok(renderGuide(guide).includes(timed));
  const audit = JSON.parse(
    auditInput({ prompt: "沿岸要走多久", notes: [], today: "2027-01-01" }, review),
  );
  assert.equal(audit.reader.groups[0].advice, timed);
  review.brief.needs = [
    {
      id: "time",
      task: "support",
      decision: "confirmed",
      actor: "旅客",
      origin: "prompt",
      quote: "沿岸要走多久",
      expectation: "说明用时",
    },
  ];
  const verify = (quote: string) =>
    auditIssues(review, {
      issues: [],
      checks: [
        {
          id: "time",
          outcome: "fulfilled",
          evidence: [
            { target: "guide", quote },
            { target: "arrangement-a", quote: "街市" },
            { target: "arrangement-b", quote: "沿岸散步" },
            { target: "arrangement-c", quote: "慢游" },
          ],
        },
      ],
      stress: { earlyReturn: "删减", transportChange: "核对", removeOptions: "不变" },
    });
  assert.deepEqual(verify("活动结束至沿岸步道还需预留 360 分钟"), []);
  assert.match(verify("活动结束至沿岸步道还需预留 150 分钟").join(), /缺少可定位/);
});

test("a fixed admission absorbs a variable approach into the wait, not the trip minimum", () => {
  const review = trip();
  review.brief.limits = [];
  review.brief.fixed = [
    {
      id: "market",
      name: "街市",
      entryTime: "08:15",
      reserved: false,
      evidence: "街市 08:15 入场",
    },
    {
      id: "walk",
      name: "沿岸散步",
      window: { start: "11:00", end: "11:30" },
      reserved: true,
      evidence: "已预约沿岸散步 11:00–11:30 入场",
    },
  ];
  const [a, b] = review.draft.arrangements;
  a!.fixedId = "market";
  b!.fixedId = "walk";
  const route = review.draft.routes![0]!;
  delete route.reduced;
  route.legs[0]!.minMinutes = 10;
  const report = validationReport(review);
  assert.deepEqual(report.issues, []);
  // 08:15–11:00, then two hours on site and 240–300 minutes home.
  assert.equal(report.totals[0]!.minDurationMinutes, 525);
  assert.equal(report.totals[0]!.durationMinutes, 585);
  const advice = guideSchema.parse(assemble(review)).groups[0]!.advice;
  assert.match(advice, /分段预算合计 525–585 分钟.*必要等候 35 分钟/);
  assert.match(advice, /活动结束至市区还需预留 485 分钟/);
  assert.match(advice, /活动结束至市区还需预留 300 分钟/);

  firstService(review, route.legs[2]!, "14:45");
  const later = validationReport(review);
  assert.deepEqual(later.issues, []);
  assert.equal(later.totals[0]!.durationMinutes, 630);
  const waiting = guideSchema.parse(assemble(review)).groups[0]!.advice;
  assert.match(waiting, /分段预算合计 570–630 分钟.*必要等候 80 分钟/);
  assert.match(waiting, /活动结束至市区还需预留 530 分钟/);
  assert.match(waiting, /活动结束至市区还需预留 345 分钟/);
});

test("preflight compares full-day and on-site constraints, rejects incomplete or uncertain outlines without inventing infeasibility", () => {
  const { brief } = trip();
  const example = {
    start: "入口",
    end: "市区",
    coreMinutes: 250,
    travelMinutes: 240,
    reserveMinutes: 20,
    condition: "午餐留时间",
  };
  assert.match(routeCheck(brief, undefined).join(), /预估/);
  assert.match(routeCheck(brief, [example]).join(), /510 分钟.*300/);
  assert.match(routeCheck(brief, [{ ...example, criticalUnknown: "返程接驳" }]).join(), /待核实/);
  assert.deepEqual(routeCheck({ ...brief, mode: "free" }), []);
  assert.deepEqual(routeCheck({ ...brief, request: "comparison" }), []);
  brief.limits[0]!.scope = "onsite";
  assert.deepEqual(routeCheck(brief, [example]), []);
  brief.limits.push({ day: 1, available: { start: "08:00", end: "16:00" } });
  assert.match(routeCheck(brief, [example]).join(), /510 分钟.*480/);
});

test("250 minutes plus a 60-minute station transfer and 180–240 minutes by rail cannot fit a 300-minute trip", () => {
  const review = trip();
  draftSchema.parse(review.draft);
  const report = validationReport(review);
  assert.deepEqual(report.totals, [
    {
      groupId: "visit",
      minDurationMinutes: 490,
      durationMinutes: 550,
      walkingMinutes: 48,
      transferMinutes: 330,
      onsiteMinutes: 250,
      reducedMinutes: 430,
    },
  ]);
  assert.equal(report.ok, false);
  assert.equal(
    report.issues.find((i) => i.rule === "schedule_duration")?.facts.durationMinutes,
    550,
  );
  review.brief.limits[0]!.scope = "onsite";
  assert.deepEqual(checkGuide(review), []);
  review.brief.limits.push({ maxMinutes: 550, maxWalkingMinutes: 48 });
  assert.deepEqual(checkGuide(review), []);
  review.brief.limits[1]!.maxWalkingMinutes = 47;
  assert.match(checkGuide(review).join(), /步行负担超限/);
});

test("an approach and tail constrain arrival and departure but stay outside an on-site-only time window", () => {
  const review = trip();
  review.draft.arrangements[0]!.transferMinutes = 90;
  review.draft.routes![0]!.legs.unshift({ ...travel("抵达", 70, 90), before: "a" });
  review.brief.limits = [{ scope: "onsite", available: { start: "10:00", end: "14:10" } }];
  assert.deepEqual(checkGuide(review), []);
  review.brief.limits.push({ available: { start: "08:30", end: "19:09" } });
  assert.equal(
    validationReport(review).issues.find((i) => i.rule === "schedule_return_window")?.facts.finish,
    1150,
  );
  review.brief.limits[1]!.available!.end = "19:10";
  const report = validationReport(review);
  assert.deepEqual(report.issues, []);
  assert.equal(report.totals[0]!.durationMinutes, 640);
  assert.equal(report.totals[0]!.minDurationMinutes, 560);
  assert.equal(report.totals[0]!.onsiteMinutes, 250);
});

test("waiting fits inside a gap once and changing a linked visit still reserves the return", () => {
  const review = trip();
  const [a, b] = review.draft.arrangements;
  review.brief.dates = ["2027-01-01"];
  delete review.brief.dayCount;
  review.draft.groups[0]!.date = "2027-01-01";
  review.brief.limits = [{ date: "2027-01-01", maxMinutes: 580 }];
  a!.suggested = { start: "09:00", end: "10:40" };
  b!.suggested = { start: "11:40", end: "13:40" };
  review.draft.routes![0]!.legs.unshift({ ...travel("午饭", 15, 30), kind: "meal", before: "b" });
  b!.transferMinutes += 30;
  assert.deepEqual(checkGuide(review), []);
  assert.equal(validationReport(review).totals[0]!.minDurationMinutes, 520);
  delete b!.suggested;
  b!.alternatives = ["c"];
  review.draft.arrangements[2]!.transferMinutes = 60;
  const clash = validationReport(review).issues.find((i) => i.rule === "schedule_duration");
  assert.deepEqual(clash?.objects, ["visit", "b", "c"]);
  assert.equal(clash?.facts.durationMinutes, 610);
});

test("route omissions, transfer mismatches, optional defaults and dropping a core visit cannot pass", () => {
  const review = trip();
  review.brief.limits = [];
  const route = review.draft.routes![0]!;
  const group = review.draft.groups[0]!;
  const bad = () => validationReport(review).issues.map((i) => i.rule);
  review.draft.routes = [];
  assert.deepEqual(bad(), ["route_missing"]);
  review.draft.routes = [route];
  route.legs.splice(1);
  assert.ok(bad().includes("route_end"));
  route.endAtLastStop = true;
  assert.deepEqual(bad(), []);
  route.legs[0]!.maxMinutes = 20;
  assert.ok(bad().includes("route_range"));
  assert.ok(bad().includes("route_transfer"));
  route.legs[0]!.before = "c";
  assert.ok(bad().includes("route_order"));
  route.reduced!.omit = ["a"];
  assert.ok(bad().includes("route_reduction"));
  group.selected.push("c");
  assert.ok(bad().includes("optional_selection"));
  delete review.draft.arrangements[2]!.optional;
  assert.ok(bad().includes("optional_selection"));
});

test("transfer evidence is date-checked, linked in unchanged reader v3 and stripped of private excerpts", () => {
  const review = trip();
  review.brief.limits = [];
  const leg = review.draft.routes![0]!.legs[1]!;
  const quote = "返站接驳途经南门，末班 17:00 发车";
  leg.kind = "shuttle";
  leg.departBy = "17:00";
  leg.basis = "source";
  leg.fact = { sourceId: "bus", quote, claim: "返站接驳末班 17:00 发车" };
  review.research.pages.push({
    id: "bus",
    text: quote,
    url: "https://example.org/bus",
    lookup: "reference",
    retrievedAt: "2026-12-30T12:00:00Z",
    truncated: false,
  });
  assert.deepEqual(checkGuide(review), []);
  const guide = assemble(review);
  guideSchema.parse(guide);
  assert.doesNotMatch(JSON.stringify(guide), /"routes"|"optional"|"quote"|途经南门/);
  assert.equal(guide.activities[1]!.facts[0]!.kind, "background");
  assert.equal(guide.activities[1]!.facts[0]!.sourceId, "bus");
  assert.match(guide.groups[0]!.advice, /火车返程.*180–240 分钟/);
  assert.match(renderGuide(guide), /末班 17:00 发车 \[\^bus\]/);
  assert.deepEqual(guide.groups[0]!.selected, ["a", "b"]);
  const page = review.research.pages[0]!;
  page.lookup = "experience";
  assert.match(checkGuide(review).join(), /发布方/);
  page.lookup = "reference";
  page.text = "仅限 2026-01-01，" + quote;
  assert.match(checkGuide(review).join(), /日期/);
  page.text = quote;
  leg.fact.claim = "末班 18:00 发车";
  assert.match(checkGuide(review).join(), /数字/);
  leg.fact.quote = "末班 18:00 发车";
  assert.match(checkGuide(review).join(), /原文不符/);
  delete leg.fact;
  delete leg.departBy;
  leg.basis = "unknown";
  assert.match(checkGuide(review).join(), /核查办法/);
  leg.condition = "末班 18:00 发车";
  assert.match(checkGuide(review).join(), /正式交通时刻/);
  leg.condition = "若停开改用预留车辆";
  leg.check = "查看当天公告";
  assert.match(checkGuide(review).join(), /独立替代/);
  leg.fallback = { action: "乘预留车辆", maxMinutes: 61 };
  assert.match(checkGuide(review).join(), /独立替代/);
  leg.fallback.maxMinutes = 60;
  assert.deepEqual(checkGuide(review), []);
  leg.check = "订单号 TRAVEL-123";
  assert.match(checkGuide(review).join(), /私人/);
});

test("generated day guides cannot use unordered to bypass route checks, legacy examples remain readable", () => {
  const review = trip();
  review.brief.limits = [];
  delete review.draft.routes;
  review.draft.groups[0]!.unordered = true;
  assert.match(checkGuide(review).join(), /有序路线/);
  delete review.brief.request;
  assert.deepEqual(checkGuide(review), []);
});

test("travel-only day keeps its transfer, optional stop and source without adding a default activity", () => {
  const review = trip();
  review.brief.dayCount = 2;
  review.brief.limits = [{ day: 2, maxMinutes: 359 }];
  review.draft.groups[0]!.pool.pop();
  review.draft.groups.push({
    id: "return",
    title: "返程",
    advice: "先到站",
    selected: [],
    pool: ["c"],
  });
  const quote = "返程接驳需在站前广场乘车";
  review.draft.routes!.push({
    groupId: "return",
    start: "市区",
    end: "出发地",
    legs: [
      {
        ...travel("乘车去机场", 45, 60),
        basis: "source",
        fact: { sourceId: "bus", quote, claim: "站前广场乘车" },
      },
      travel("乘机返程含值机缓冲", 240, 300),
    ],
  });
  review.research.pages.push({
    id: "bus",
    text: quote,
    url: "https://example.org/bus",
    lookup: "reference",
    retrievedAt: "2026-12-30T12:00:00Z",
    truncated: false,
  });
  const report = validationReport(review);
  assert.deepEqual(
    report.issues.map((i) => i.rule),
    ["schedule_duration"],
  );
  assert.equal(report.totals[1]!.durationMinutes, 360);
  assert.equal(report.totals[1]!.minDurationMinutes, 285);
  assert.equal(report.totals[1]!.onsiteMinutes, 0);
  review.brief.limits[0]!.maxMinutes = 360;
  assert.deepEqual(checkGuide(review), []);
  const guide = guideSchema.parse(assemble(review));
  assert.deepEqual(guide.groups[1]!.selected, []);
  assert.match(guide.groups[1]!.advice, /乘车去机场/);
  assert.match(guide.groups[1]!.advice, /分段预算合计 285–360 分钟/);
  assert.doesNotMatch(guide.groups[1]!.advice, /慢游|第 1 站|活动结束至/);
  assert.match(guide.activities[1]!.facts[0]!.claim, /返程.*站前广场乘车/);
});

test("last shuttle departs before the transfer completes, including when a linked substitute consumes the buffer", () => {
  const review = trip();
  review.brief.limits = [{ available: { start: "08:00", end: "23:00" } }];
  const route = review.draft.routes![0]!;
  const rail = route.legs[2]!;
  const quote = "车站末班车 13:10 发车";
  rail.basis = "source";
  rail.fact = { sourceId: "rail", quote, claim: quote };
  review.research.pages.push({
    id: "rail",
    text: quote,
    url: "https://example.org/rail",
    lookup: "reference",
    retrievedAt: "2026-12-30T12:00:00Z",
    truncated: false,
  });
  assert.match(checkGuide(review).join(), /departBy/);
  rail.departBy = "13:10";
  assert.deepEqual(checkGuide(review), []);
  review.draft.arrangements[1]!.alternatives = ["c"];
  const miss = () => validationReport(review).issues.find((i) => i.rule === "schedule_departure")!;
  assert.equal(miss().facts.candidate, "c");
  assert.equal(miss().facts.earliestDeparture, 820);
  review.brief.limits[0]!.available!.start = "08:01";
  assert.equal(miss().facts.earliestDeparture, 791);
  assert.equal(miss().facts.deadline, 790);
});

test("onsite walking excludes only the approach and exit, and transfer walking is counted once", () => {
  const review = trip();
  review.brief.limits = [
    { scope: "onsite", maxWalkingMinutes: 30 },
    { scope: "full", maxWalkingMinutes: 48 },
  ];
  const approach = { ...travel("步行进村", 10), walkingMinutes: 10, before: "a" };
  review.draft.routes![0]!.legs.unshift(approach);
  review.draft.arrangements[0]!.transferMinutes = 10;
  assert.deepEqual(checkGuide(review), []);
  assert.equal(validationReport(review).totals[0]!.walkingMinutes, 48);
  review.brief.limits[0]!.maxWalkingMinutes = 29;
  assert.match(checkGuide(review).join(), /步行负担超限/);
  review.draft.arrangements[0]!.walkingMinutes = 9;
  assert.match(checkGuide(review).join(), /入段步行/);
});

test("a scoped area route still counts transfers between groups", () => {
  const review = trip();
  review.brief.mode = "area";
  delete review.brief.dayCount;
  review.brief.limits = [{ scope: "onsite", maxMinutes: 249 }];
  const [first] = review.draft.groups;
  first!.selected = ["a"];
  first!.pool = ["a"];
  review.draft.groups.push({ ...first!, id: "next", pool: ["b", "c"], selected: ["b"] });
  review.draft.routes![0]!.groupId = "next";
  delete review.draft.routes![0]!.reduced;
  delete review.draft.routes![0]!.core;
  review.draft.routes!.unshift({
    groupId: "visit",
    start: "入口",
    end: "街市",
    endAtLastStop: true,
    legs: [],
  });
  const issues = validationReport(review).issues;
  assert.equal(issues[0]!.rule, "schedule_route_duration");
  assert.equal(issues[0]!.facts.durationMinutes, 250);
  review.brief.limits[0]!.maxMinutes = 250;
  assert.deepEqual(checkGuide(review), []);
});

test("an official last departure in a direct answer requires a transport source", () => {
  const review = trip();
  const quote = "车站末班车 17:30 发车";
  const fact = { claim: quote, quote, sourceId: "rail" };
  const option = { name: "车站", tradeoff: "换乘", condition: "留缓冲", facts: [fact] };
  const draft = {
    decision: "question" as const,
    title: "末班",
    conclusion: quote,
    next: "留意临时调整",
    options: [option],
  };
  const brief = { ...review.brief, request: "question" as const };
  const page = {
    id: "rail",
    text: quote,
    url: "https://example.org/rail",
    lookup: "reference" as const,
    retrievedAt: "2026-12-30T12:00:00Z",
    truncated: false,
  };
  review.research.pages.push(page);
  const check = () => validationReport({ brief, research: review.research, draft }).issues;
  assert.deepEqual(check(), []);
  review.research.pages[0]!.lookup = "experience";
  assert.ok(check().some((i) => i.rule === "experience_rule"));
  option.facts = [];
  assert.equal(check()[0]!.rule, "time_statement");
});

test("cutting the first activity keeps the journey to the destination, and free text cannot invent timetable facts", () => {
  const review = trip();
  review.brief.limits = [];
  const route = review.draft.routes![0]!;
  route.core = ["b"];
  route.reduced!.omit = ["a"];
  route.legs.unshift({ ...travel("进村", 90), before: "a" });
  review.draft.arrangements[0]!.transferMinutes = 90;
  const report = validationReport(review);
  assert.deepEqual(report.issues, []);
  assert.equal(report.totals[0]!.durationMinutes, 640);
  assert.equal(report.totals[0]!.reducedMinutes, 540);
  review.draft.preparation.push({ label: "交通", body: "末班车 17:15 发车" });
  assert.equal(validationReport(review).issues[0]!.rule, "route_timetable");
});

function lastBus(review: Review, leg: Route["legs"][number], time: string) {
  const quote = "车站末班车 " + time + " 发车";
  leg.basis = "source";
  leg.departBy = time;
  leg.fact = { sourceId: "bus", quote, claim: quote };
  review.research.pages = [
    {
      id: "bus",
      text: quote,
      url: "https://example.org/bus",
      lookup: "reference",
      retrievedAt: "2026-12-30T12:00:00Z",
      truncated: false,
    },
  ];
}

test("an area route carries the clock across groups and replays the next departure after an earlier swap", () => {
  const review = trip();
  review.brief.mode = "area";
  delete review.brief.dayCount;
  review.brief.limits = [{ available: { start: "08:00", end: "23:00" } }];
  const first = review.draft.groups[0]!;
  first.selected = ["a"];
  first.pool = ["a", "c"];
  review.draft.groups.push({ ...first, id: "next", pool: ["b"], selected: ["b"] });
  const second = review.draft.routes![0]!;
  second.groupId = "next";
  delete second.reduced;
  delete second.core;
  review.draft.routes!.unshift({
    groupId: "visit",
    start: "入口",
    end: "街市",
    endAtLastStop: true,
    legs: [],
  });
  const bus = second.legs[0]!;
  lastBus(review, bus, "09:00");
  const missed = () =>
    validationReport(review).issues.filter((i) => i.rule === "schedule_departure");
  assert.equal(missed()[0]!.facts.earliestDeparture, 580);
  assert.deepEqual(missed()[0]!.objects, ["next", "b"]);
  lastBus(review, bus, "09:40");
  assert.deepEqual(checkGuide(review), []);
  review.draft.arrangements[0]!.alternatives = ["c"];
  assert.equal(missed().length, 1);
  assert.equal(missed()[0]!.facts.candidate, "c");
  assert.equal(missed()[0]!.facts.earliestDeparture, 660);
  lastBus(review, bus, "11:00");
  assert.deepEqual(checkGuide(review), []);
  assert.deepEqual(
    validationReport(review).totals.map((v) => v.durationMinutes),
    [100, 450],
  );
});

test("visible check, fallback and reduced-route text cannot bypass the source or operational departure deadline", () => {
  for (const field of ["check", "fallback", "reduced"]) {
    const review = trip();
    review.brief.limits = [{ available: { start: "08:00", end: "23:00" } }];
    const route = review.draft.routes![0]!;
    const leg = route.legs[2]!;
    const statement = "末班车 12:00 发车";
    if (field === "check") leg.check = statement;
    if (field === "fallback") leg.fallback = { action: statement, maxMinutes: 120 };
    if (field === "reduced") route.reduced!.condition = statement;
    assert.match(checkGuide(review).join(), /正式交通时刻/);
    lastBus(review, leg, "16:00");
    assert.match(checkGuide(review).join(), /正式交通时刻/);
    lastBus(review, leg, "12:00");
    const miss = validationReport(review).issues.find((i) => i.rule === "schedule_departure")!;
    assert.equal(miss.facts.earliestDeparture, 790);
    assert.equal(miss.facts.deadline, 720);
    review.brief.limits[0]!.available!.start = "06:50";
    assert.deepEqual(checkGuide(review), []);
  }
});

function firstService(review: Review, leg: Route["legs"][number], time: string) {
  const quote = "接驳首班车 " + time + " 发车";
  leg.basis = "source";
  leg.notBefore = time;
  leg.fact = { sourceId: "first-service", quote, claim: quote };
  review.research.pages.push({
    id: "first-service",
    text: quote,
    url: "https://example.org/first",
    lookup: "reference",
    retrievedAt: "2026-12-30T12:00:00Z",
    truncated: false,
  });
}

test("a first-service claim needs both a checked time and matching gate, hidden from reader v3", () => {
  const review = trip();
  review.brief.limits = [];
  const leg = review.draft.routes![0]!.legs[0]!;
  leg.check = "首班车 10:30 发车";
  assert.match(checkGuide(review).join(), /正式交通时刻/);
  firstService(review, leg, "10:30");
  delete leg.notBefore;
  assert.match(checkGuide(review).join(), /notBefore/);
  leg.notBefore = "10:15";
  assert.match(checkGuide(review).join(), /最早出发时刻/);
  leg.notBefore = "10:30";
  leg.departBy = "10:15";
  assert.match(checkGuide(review).join(), /最早出发不能晚于/);
  leg.departBy = "10:30";
  assert.deepEqual(checkGuide(review), []);
  const guide = guideSchema.parse(assemble(review));
  assert.match(guide.groups[0]!.advice, /最早 10:30 出发/);
  assert.doesNotMatch(JSON.stringify(guide), /"notBefore"|"departBy"|"routes"/);
});

test("ending the first visit earlier cannot release time before the first shuttle, including a cut or swap", () => {
  const review = trip();
  review.brief.limits = [{ available: { start: "08:00", end: "23:00" } }];
  const route = review.draft.routes![0]!;
  route.core = ["b"];
  route.reduced!.omit = ["a"];
  firstService(review, route.legs[0]!, "11:15");
  const a = review.draft.arrangements[0]!;
  a.alternatives = ["c"];
  for (a.durationMinutes of [100, 30]) {
    const report = validationReport(review);
    assert.deepEqual(report.issues, []);
    const advice = assemble(review).groups[0]!.advice;
    assert.match(advice, /未列出的等候另计/);
    assert.match(advice, /首班前到达须等候/);
    assert.match(advice, /活动结束至市区还需预留 450 分钟/);
    assert.deepEqual(report.totals[0], {
      groupId: "visit",
      durationMinutes: 450 + a.durationMinutes,
      minDurationMinutes: 390 + a.durationMinutes,
      walkingMinutes: 48,
      transferMinutes: 330,
      onsiteMinutes: 150 + a.durationMinutes,
      reducedMinutes: 450,
    });
  }
  review.brief.limits[0]!.available!.end = "18:44";
  const misses = validationReport(review).issues.filter((i) => i.rule === "schedule_return_window");
  assert.deepEqual(
    misses.map((m) => m.facts.finish),
    [1125, 1125, 1125],
  );
  assert.equal(misses[1]!.facts.reduced, true);
  assert.equal(misses[2]!.facts.candidate, "c");
});

test("an opening gate before the first stop or after the last affects the full clock, not the onsite cap", () => {
  const review = trip();
  review.brief.limits = [
    { available: { start: "08:00", end: "23:00" }, maxMinutes: 640 },
    { scope: "onsite", maxMinutes: 250 },
  ];
  const route = review.draft.routes![0]!;
  const approach = { ...travel("进村", 30), before: "a" };
  route.legs.unshift(approach);
  review.draft.arrangements[0]!.transferMinutes = 30;
  firstService(review, approach, "09:00");
  const report = validationReport(review);
  assert.deepEqual(report.issues, []);
  assert.equal(report.totals[0]!.durationMinutes, 580);
  assert.equal(report.totals[0]!.onsiteMinutes, 250);
  review.brief.limits[0]!.maxMinutes = 580;
  assert.deepEqual(checkGuide(review), []);
  review.brief.limits[0]!.available!.end = "18:39";
  assert.match(checkGuide(review).join(), /返程超过/);
  review.brief.limits[0]!.available!.end = "23:00";
  route.legs.shift();
  review.draft.arrangements[0]!.transferMinutes = 0;
  review.research.pages = [];
  firstService(review, route.legs[2]!, "14:00");
  const back = validationReport(review);
  assert.deepEqual(back.issues, []);
  assert.equal(back.totals[0]!.durationMinutes, 550);
  assert.equal(back.totals[0]!.onsiteMinutes, 250);
  assert.equal(back.totals[0]!.reducedMinutes, 430);
  review.brief.limits[0]!.available!.end = "17:59";
  const misses = validationReport(review).issues.filter((i) => i.rule === "schedule_return_window");
  assert.deepEqual(
    misses.map((m) => m.facts.finish),
    [1080, 1080],
  );
});

test("a gated leg propagates waiting through the same connection to a last departure", () => {
  const review = trip();
  review.brief.limits = [{ available: { start: "08:00", end: "23:00" } }];
  const route = review.draft.routes![0]!;
  lastBus(review, route.legs[2]!, "14:00");
  firstService(review, route.legs[1]!, "13:10");
  const misses = validationReport(review).issues.filter((i) => i.rule === "schedule_departure");
  assert.equal(misses.length, 2);
  assert.equal(misses[0]!.facts.earliestDeparture, 850);
  assert.equal(misses[0]!.facts.deadline, 840);
  assert.equal(misses[1]!.facts.earliestDeparture, 850);
  assert.equal(misses[1]!.facts.reduced, true);
});

test("a fixed previous start makes the wait unavoidable in both full and reduced elapsed budgets", () => {
  const review = trip();
  const date = "2027-05-08";
  review.brief.dates = [date];
  delete review.brief.dayCount;
  review.draft.groups[0]!.date = date;
  review.brief.limits = [{ date, available: { start: "08:00", end: "23:00" }, maxMinutes: 645 }];
  const route = review.draft.routes![0]!;
  firstService(review, route.legs[0]!, "11:15");
  const a = review.draft.arrangements[0]!;
  for (const [minutes, end] of [
    [100, "09:40"],
    [30, "08:30"],
  ] as const) {
    a.durationMinutes = minutes;
    a.suggested = { start: "08:00", end };
    const report = validationReport(review);
    assert.deepEqual(report.issues, []);
    const advice = assemble(review).groups[0]!.advice;
    assert.match(advice, /分段预算合计 585–645 分钟/);
    assert.ok(advice.includes("必要等候 " + (195 - minutes) + " 分钟"));
    assert.ok(advice.includes("活动结束至市区还需预留 " + (645 - minutes) + " 分钟"));
    assert.deepEqual(report.totals[0], {
      groupId: "visit",
      durationMinutes: 645,
      minDurationMinutes: 585,
      walkingMinutes: 48,
      transferMinutes: 330,
      onsiteMinutes: 345,
      reducedMinutes: 525,
    });
  }
  review.brief.limits[0]!.maxMinutes = 644;
  assert.match(checkGuide(review).join(), /总时长超过/);
});

test("the same cited service can carry first and last departure boundaries in either order", () => {
  for (const text of ["首班车 09:00，末班车 11:30", "11:30 末班车，09:00 首班车"]) {
    const review = trip();
    review.brief.limits = [{ available: { start: "08:00", end: "23:00" } }];
    const leg = review.draft.routes![0]!.legs[0]!;
    firstService(review, leg, "09:00");
    leg.departBy = "11:30";
    leg.fact!.claim = leg.fact!.quote = review.research.pages[0]!.text = text;
    assert.deepEqual(checkGuide(review), []);
    delete leg.notBefore;
    assert.match(checkGuide(review).join(), /notBefore/);
    leg.notBefore = "09:00";
    delete leg.departBy;
    assert.match(checkGuide(review).join(), /departBy/);
  }
});

test("an area connection waits for the first departure and replays a later arrival after a swap", () => {
  const review = trip();
  review.brief.mode = "area";
  delete review.brief.dayCount;
  review.brief.limits = [{ available: { start: "08:00", end: "17:29" } }];
  const group = review.draft.groups[0]!;
  group.selected = ["a"];
  group.pool = ["a", "c"];
  review.draft.groups.push({ ...group, id: "next", pool: ["b"], selected: ["b"] });
  const route = review.draft.routes![0]!;
  route.groupId = "next";
  delete route.reduced;
  delete route.core;
  review.draft.routes!.unshift({
    groupId: "visit",
    start: "入口",
    end: "街市",
    endAtLastStop: true,
    legs: [],
  });
  firstService(review, route.legs[0]!, "10:00");
  const misses = () =>
    validationReport(review).issues.filter((i) => i.rule === "schedule_return_window");
  assert.equal(misses()[0]!.facts.finish, 1050);
  review.brief.limits[0]!.available!.end = "18:29";
  assert.deepEqual(checkGuide(review), []);
  review.draft.arrangements[0]!.alternatives = ["c"];
  assert.equal(misses().length, 1);
  assert.equal(misses()[0]!.facts.finish, 1110);
  assert.equal(misses()[0]!.facts.candidate, "c");
});

test("itinerary mode budgets span rest breaks and stay separate from overall time and walking", () => {
  const r = trip();
  r.brief.limits = [{ maxMinutes: 600 }];
  const route = r.draft.routes![0]!;
  route.legs = [
    { ...travel("租车前往河岸", 20, 30), category: "driving", before: "b" },
    { ...travel("沿步道取车", 12), category: "walking", walkingMinutes: 12 },
    { ...travel("驾车去车站", 70, 90), category: "driving" },
    { ...travel("途中休息", 20), kind: "rest" },
    { ...travel("续程", 35, 60), category: "driving" },
    { ...travel("乘车返回", 25, 35), category: "transit" },
  ];
  assert.deepEqual(checkGuide(r), []);
  const doc = assemble(r);
  const advice = doc.groups[0]!.advice;
  assert.match(advice, /纯驾驶 125–180 分钟 · 步行 12 分钟 · 乘车船等交通 25–35 分钟/);
  assert.ok(renderGuide(doc).includes("纯驾驶 125–180 分钟"));
  assert.equal(validationReport(r).totals[0]?.durationMinutes, 467);
  route.legs[3]!.kind = "parking";
  route.legs[3]!.walkingMinutes = 20;
  assert.ok(validationReport(r).issues.some((i) => i.rule === "route_category"));
  route.legs[3]!.walkingMinutes = 0;
  assert.deepEqual(checkGuide(r), []);
  delete route.legs[4]!.category;
  assert.ok(validationReport(r).issues.some((i) => i.rule === "route_category"));
  route.legs[4]!.category = "driving";
  route.legs[3]!.category = "driving";
  assert.ok(validationReport(r).issues.some((i) => i.rule === "route_category"));
});

test("an ordered day trial fixes waits and projects the same stop and return clocks for reviewers and readers", () => {
  const review = trip();
  review.brief.limits = [{ available: { start: "06:12", end: "23:04" }, maxMinutes: 645 }];
  const route = review.draft.routes![0]!;
  route.trialStart = "08:00";
  firstService(review, route.legs[0]!, "11:15");
  review.draft = draftSchema.parse(review.draft);
  const report = validationReport(review);
  assert.deepEqual(report.issues, []);
  const total = report.totals[0]!;
  assert.equal(total.minDurationMinutes, 585);
  assert.equal(total.durationMinutes, 645);
  assert.equal(total.reducedMinutes, 525);
  const guide = guideSchema.parse(assemble(review));
  const advice = guide.groups[0]!.advice;
  assert.match(advice, /建议 08:00 动身.*按各段上限试算.*不代表实际班次或到达承诺/);
  assert.match(advice, /必要等候 95 分钟/);
  assert.match(advice, /街市.*09:40 活动结束。此后至市区还需预留 545 分钟/);
  assert.match(advice, /沿岸散步.*13:45 活动结束。此后至市区还需预留 300 分钟/);
  assert.doesNotMatch(advice, /09:40 离开|13:45 离开|离场至/);
  assert.match(advice, /预计 18:45 抵达市区/);
  assert.doesNotMatch(JSON.stringify(guide), /trialStart|trialEnd|06:12|23:04/);
  assert.ok(renderGuide(guide).includes(advice));
  const audit = JSON.parse(
    auditInput({ prompt: "去河畔走走", notes: [], today: "2027-01-01" }, review),
  );
  assert.equal(audit.reader.groups[0].advice, advice);
  review.brief.limits[0]!.maxMinutes = 644;
  assert.match(checkGuide(review).join(), /总时长超过/);
});

test("the trial includes waiting for the approach in full time but excludes it onsite", () => {
  const review = trip();
  review.brief.limits = [
    { available: { start: "08:00", end: "23:00" } },
    { scope: "onsite", maxMinutes: 250 },
  ];
  const route = review.draft.routes![0]!;
  route.trialStart = "08:30";
  const approach = { ...travel("进村", 30), before: "a" };
  route.legs.unshift(approach);
  review.draft.arrangements[0]!.transferMinutes = 30;
  firstService(review, approach, "09:00");
  const report = validationReport(review);
  assert.deepEqual(report.issues, []);
  assert.equal(report.totals[0]!.durationMinutes, 610);
  assert.equal(report.totals[0]!.onsiteMinutes, 250);
  route.trialStart = "07:59";
  assert.ok(validationReport(review).issues.some((i) => i.rule === "schedule_trial_window"));
  route.trialStart = "23:01";
  assert.ok(validationReport(review).issues.some((i) => i.rule === "schedule_trial_window"));
  route.trialStart = "09:01";
  review.brief.limits[0]!.available!.end = "18:40";
  assert.match(checkGuide(review).join(), /返程超过/);
});

test("a trial charges the wait outside the first admission only to the full journey", () => {
  const review = trip();
  const route = review.draft.routes![0]!;
  route.trialStart = "09:00";
  const approach = { ...travel("进村", 30), before: "a" };
  route.legs.unshift(approach);
  review.draft.arrangements[0]!.transferMinutes = 30;
  review.brief.limits = [
    { scope: "onsite", available: { start: "10:00", end: "14:10" }, maxMinutes: 250 },
  ];
  const report = validationReport(review);
  assert.deepEqual(report.issues, []);
  assert.equal(report.totals[0]!.onsiteMinutes, 250);
  assert.equal(report.totals[0]!.durationMinutes, 610);
  assert.match(assemble(review).groups[0]!.advice, /必要等候 30 分钟.*预计 19:10 抵达市区/s);
  // Split the same pre-entry wait across a service and a fixed admission.
  firstService(review, approach, "09:15");
  review.brief.fixed = [
    {
      id: "market",
      name: "街市",
      entryTime: "10:00",
      reserved: false,
      evidence: "街市 10:00 入场",
    },
  ];
  review.draft.arrangements[0]!.fixedId = "market";
  delete review.brief.limits[0]!.available;
  assert.deepEqual(checkGuide(review), []);
  assert.equal(validationReport(review).totals[0]!.onsiteMinutes, 250);
  review.brief.limits.push({ maxMinutes: 609 });
  assert.ok(validationReport(review).issues.some((i) => i.rule === "schedule_duration"));
  // A wait after the first visit still consumes the on-site budget.
  review.brief.limits.pop();
  review.brief.fixed.push({
    id: "walk",
    name: "沿岸散步",
    entryTime: "12:11",
    reserved: false,
    evidence: "沿岸散步 12:11 入场",
  });
  review.draft.arrangements[1]!.fixedId = "walk";
  delete route.reduced;
  const conflict = validationReport(review);
  assert.equal(conflict.totals[0]!.onsiteMinutes, 251);
  assert.ok(conflict.issues.some((i) => i.rule === "schedule_duration"));
});

test("a suggested origin never supplies service evidence or protects a swap from a missed connection", () => {
  const review = trip();
  review.brief.limits = [];
  const route = review.draft.routes![0]!;
  const rail = route.legs[2]!;
  route.trialStart = "08:00";
  rail.departBy = "08:00";
  assert.ok(validationReport(review).issues.some((i) => i.rule === "route_deadline"));
  lastBus(review, rail, "13:10");
  assert.deepEqual(checkGuide(review), []);
  review.draft.arrangements[1]!.alternatives = ["c"];
  const misses = () =>
    validationReport(review).issues.filter((i) => i.rule === "schedule_departure");
  assert.deepEqual(
    misses().map((i) => i.facts.candidate),
    ["c"],
  );
  route.trialStart = "08:01";
  assert.equal(misses()[0]!.facts.earliestDeparture, 791);
  route.trialStart = "10:01";
  assert.ok(misses().some((i) => i.facts.reduced));
});

test("a trial respects fixed entries, the final stop and the day-only scope", () => {
  const review = trip();
  review.brief.limits = [];
  const route = review.draft.routes![0]!;
  route.trialStart = "08:00";
  route.legs.splice(1);
  route.endAtLastStop = true;
  route.end = "沿岸步道";
  review.brief.fixed = [
    {
      id: "market",
      name: "街市",
      entryTime: "08:15",
      reserved: false,
      evidence: "街市 08:15 入场",
    },
  ];
  review.draft.arrangements[0]!.fixedId = "market";
  assert.deepEqual(checkGuide(review), []);
  const advice = guideSchema.parse(assemble(review)).groups[0]!.advice;
  assert.match(advice, /必要等候 15 分钟/);
  assert.match(advice, /预计 12:25 在沿岸步道结束/);
  assert.doesNotMatch(advice, /12:25 抵达|12:25 活动结束/);
  route.trialStart = "08:16";
  assert.ok(validationReport(review).issues.some((i) => i.rule === "schedule_entry_deadline"));
  review.brief.mode = "area";
  assert.ok(validationReport(review).issues.some((i) => i.rule === "schedule_trial_mode"));
  review.brief.mode = "day";
  review.draft.groups[0]!.unordered = true;
  assert.ok(validationReport(review).issues.some((i) => i.rule === "schedule_trial_mode"));
});

test("a day trial may end at midnight but cannot roll an overrun into the next day", () => {
  const review = trip();
  review.brief.limits = [];
  const route = review.draft.routes![0]!;
  route.trialStart = "14:50";
  assert.deepEqual(checkGuide(review), []);
  assert.match(guideSchema.parse(assemble(review)).groups[0]!.advice, /预计 次日 00:00 抵达市区/);
  route.trialStart = "14:51";
  assert.ok(validationReport(review).issues.some((i) => i.rule === "schedule_return_window"));
  route.trialStart = "24:00";
  assert.equal(draftSchema.safeParse(review.draft).success, false);
});

test("a transit leg can recommend when the traveler leaves their accommodation", () => {
  const review = trip();
  review.brief.limits = [];
  const leg = review.draft.routes![0]!.legs[0]!;
  const check = (label: string, condition: string) => {
    leg.label = label;
    leg.condition = condition;
    return validationReport(review).issues.map((i) => i.rule);
  };
  assert.deepEqual(check("乘地铁前往岸边", "建议07:30从酒店出发"), []);
  assert.deepEqual(check("搭公交去集合点", "建议您早上7点半从住处出发。"), []);
  for (const [label, condition] of [
    ["返程接驳车", "07:30"],
    ["末班地铁", "07:30"],
    ["乘首班地铁", "建议07:30从酒店出发"],
    ["乘地铁前往岸边", "建议07:30出发"],
    ["乘地铁前往岸边", "建议07:30从酒店乘车出发"],
    ["乘地铁前往岸边", "建议乘07:30发车的地铁"],
    ["乘地铁前往岸边", "建议07:30乘车"],
    ["乘地铁前往岸边", "建议07:30从酒店出发，末班车08:00"],
  ] as const)
    assert.ok(check(label, condition).includes("route_clock"), label + " " + condition);
  lastBus(review, leg, "07:30");
  assert.deepEqual(check("乘公交前往岸边", "建议07:30乘车"), []);
  assert.ok(check("乘公交前往岸边", "建议07:45乘车").includes("route_clock"));
  // A timetable cannot double as an admission rule at the same time.
  assert.ok(check("乘地铁，停止入场", "07:30").includes("cutoff_basis"));
  const quote = "停止入场时间为07:30";
  review.research.pages.push({
    ...review.research.pages[0]!,
    id: "entry",
    url: "https://example.org/entry",
    text: quote,
  });
  review.draft.activities[1]!.facts.push({
    kind: "standing",
    claim: quote,
    quote,
    sourceId: "entry",
  });
  assert.deepEqual(check("乘地铁，停止入场", "07:30"), []);
  assert.ok(check("乘地铁，停止入场", "07:45").includes("cutoff_basis"));
});

test("operational gates need an actual departure in both the claim and its source", () => {
  for (const field of ["notBefore", "departBy"] as const) {
    const review = trip();
    review.brief.limits = [];
    const leg = review.draft.routes![0]!.legs[1]!;
    leg.kind = "shuttle";
    lastBus(review, leg, "18:00");
    delete leg.departBy;
    leg[field] = "18:00";
    const rule = field === "notBefore" ? "route_first_service" : "route_deadline";
    const check = (quote: string, claim = quote) => {
      leg.fact!.quote = review.research.pages[0]!.text = quote;
      leg.fact!.claim = claim;
      return validationReport(review).issues.map((i) => i.rule);
    };
    for (const text of [
      "晚餐18:00",
      "18:00闭馆，班车19:00发车。",
      "Dinner at 6 pm. Shuttle departs at 7 pm.",
      "Department closes at 6 pm.",
      "返程班车18:00到达",
    ])
      assert.ok(check(text).includes(rule), text);
    assert.ok(check("晚餐18:00", "接驳车18:00发车").includes(rule));
    assert.ok(check("接驳车18:00发车", "晚餐18:00").includes(rule));
    for (const text of [
      "返程接驳车下午6点发车",
      "渡船时刻表：18:00",
      "返程班车18:00",
      "Shuttle at 6 pm.",
      "Return shuttle departs at 6 pm.",
      "The ferry leaves at 18:00.",
    ])
      assert.deepEqual(check(text), [], text);
  }
});
