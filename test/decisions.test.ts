import { test } from "node:test";
import assert from "node:assert/strict";
import { auditInput, auditIssues, auditSchema } from "../src/audit.ts";
import { choiceSchema, type EditorialReview, type Need } from "../src/contract.ts";
import { checkNeeds, priorities, question } from "../src/decisions.ts";
import { checkCommitments, checkDocument, checkGuide } from "../src/validate.ts";
import { assemble } from "../src/deliver.ts";
import { suzhou } from "./fixtures/suzhou.ts";

function need(id: string, quote: string, task: Need["task"] = "experience"): Need {
  const decision =
    task === "constraint" || task === "excluded" || task === "background" ? task : "confirmed";
  return {
    id,
    actor: "同行两人",
    origin: "prompt",
    task,
    decision,
    quote,
    expectation: "内部的验收目标",
  };
}
const trip = {
  prompt: "想拍照，也想认真选晚餐。酒店已订。",
  notes: ["原有安排不动"],
  today: "2027-01-01",
};
const photo = need("photo", "拍照");
const dinner = need("dinner", "认真选晚餐");

test("a single question presents independently selectable experiences without a free-form question", () => {
  const options = [
    { question: "更爱哪类画面？", options: ["金色天际线", "市井街巷"] },
    { question: "晚餐想怎么吃？", options: ["热闹排档", "安静小馆"] },
  ];
  assert.equal(choiceSchema.safeParse({ ...options[0], options: ["一种", "一种"] }).success, false);
  const selected = question({ primary: "甲", comparisons: ["乙"], choices: [options[0]!] }, [
    { ...dinner, decision: "unresolved", choice: options[1]! },
  ])!;
  assert.match(selected.context, /热闹排档[\s\S]*安静小馆/);
  assert.doesNotMatch(selected.question, /可以组合/);
  assert.match(selected.context, /金色天际线[\s\S]*市井街巷/);
  assert.equal(question({ primary: "给出比较", comparisons: ["另一项"] }), undefined);
  const decision = {
    ...trip,
    turns: [
      { turnId: "turn-1", candidates: ["甲", "乙"], ...selected, answer: "第二套，但晚餐用第一套" },
    ],
  };
  const brief = { ...suzhou.brief, request: "guide" as const, fixed: [], needs: [photo, dinner] };
  assert.deepEqual(checkNeeds(brief, decision), []);
  const revised = {
    ...brief,
    needs: [{ ...dinner, origin: "turn-1" as const, quote: "晚餐用第一套" }],
  };
  assert.match(checkNeeds(revised, decision, brief).join(), /photo/);
  assert.match(checkNeeds(revised, trip).join(), /依据/);
  const input = JSON.parse(auditInput(decision, { ...suzhou, brief }));
  assert.deepEqual(input.trip.turns, decision.turns);
  assert.deepEqual(input.brief.needs, brief.needs);
  assert.equal(input.trip.requests, undefined);
  assert.ok(input.sources.every((p: { summary: string }) => p.summary && !("text" in p)));
  assert.equal(JSON.stringify(input).includes(suzhou.research.pages[0]!.text), false);
  assert.equal(input.reader.schemaVersion, 3);
});

test("an unrelated booking stays private, while a second explicitly booked visit must be retained", () => {
  const brief = {
    ...suzhou.brief,
    fixed: [],
    needs: [photo, dinner, need("stay", "酒店已订", "background")],
  };
  assert.deepEqual(checkCommitments(brief, [trip.prompt]), []);
  assert.deepEqual(
    checkCommitments({ ...brief, request: "comparison", needs: [] }, [trip.prompt]),
    [],
  );
  assert.ok(checkCommitments({ ...brief, needs: [photo, dinner] }, [trip.prompt]).length);
  const evidence = "已约甲馆、乙馆";
  const fixed = ["甲馆", "乙馆"].map((name, i) => ({
    name,
    evidence,
    id: "visit-" + i,
    reserved: true,
  }));
  assert.ok(checkCommitments({ ...brief, fixed: fixed.slice(0, 1) }, [evidence]).length);
  const together = "已约甲馆和乙馆";
  assert.match(
    checkCommitments({ ...brief, fixed: [{ ...fixed[0]!, evidence: together }] }, [
      together,
    ]).join(),
    /并列/,
  );
  assert.deepEqual(checkCommitments({ ...brief, fixed }, [evidence]), []);
  assert.match(checkNeeds({ ...brief, fixed }, trip).join(), /独立/);
  assert.doesNotMatch(JSON.stringify(assemble({ ...suzhou, brief })), /酒店已订|内部的验收目标/);
});

test("each hard constraint and experience gets priority over secondary searches", () => {
  assert.deepEqual(
    priorities({
      ...suzhou.brief,
      needs: [
        { ...photo, query: "first" },
        { ...dinner, query: "second" },
        { ...need("limit", "两小时", "constraint"), query: "hard" },
        { ...need("excluded", "自理", "excluded"), query: "private" },
      ],
    }),
    ["hard", "first", "second"],
  );
});

test("the reviewer has to account for every assignment and every visible option", () => {
  const review: EditorialReview = {
    brief: {
      ...suzhou.brief,
      request: "comparison",
      fixed: [],
      needs: [need("timing", "哪条走法", "answer")],
    },
    research: { pages: [], gaps: [] },
    draft: {
      decision: "comparison",
      title: "午间",
      conclusion: "选老街",
      next: "留出余量",
      options: [
        { name: "老街", tradeoff: "可休息八十分钟", condition: "往返四十分钟", facts: [] },
        { name: "海边", tradeoff: "只能休息三十分钟", condition: "往返九十分钟", facts: [] },
      ],
    },
  };
  const report = auditSchema.parse({
    checks: [
      {
        id: "timing",
        outcome: "fulfilled",
        evidence: [
          { target: "option-1", quote: "可休息八十分钟" },
          { target: "option-2", quote: "只能休息三十分钟" },
        ],
      },
    ],
    issues: [],
  });
  assert.deepEqual(checkDocument(review), []);
  assert.deepEqual(auditIssues(review, report), []);
  report.checks[0]!.evidence.pop();
  assert.match(auditIssues(review, report).join(), /option-2/);
  report.checks[0]!.evidence[0]!.quote = "只能休息三十分钟";
  assert.match(auditIssues(review, report).join(), /成稿依据/);
  report.checks.length = 0;
  assert.match(auditIssues(review, report).join(), /timing/);
  assert.ok("decision" in review.draft);
  review.draft.options[1]!.name = "老街";
  assert.match(checkDocument(review).join(), /名称/);
});

test("every selected and alternative arrangement must trace to a request, not to background", () => {
  const review = structuredClone(suzhou);
  review.brief.needs = [photo, dinner];
  const all = review.draft.arrangements.map((row) => ({
    target: "arrangement-" + row.id,
    quote: row.idea,
  }));
  const report = auditSchema.parse({
    checks: [
      { id: "photo", outcome: "fulfilled", evidence: all },
      { id: "dinner", outcome: "fulfilled", evidence: [] },
    ],
    issues: [],
  });
  assert.match(auditIssues(review, report).join(), /dinner/);
  review.brief.needs[1] = need("dinner", "自理", "excluded");
  report.checks[1]!.outcome = "respected";
  assert.deepEqual(auditIssues(review, report), []);
  report.checks[1]!.evidence.push(report.checks[0]!.evidence.pop()!);
  assert.match(auditIssues(review, report).join(), /有效需求/);
  const place = { ...review.draft.places[0]!, id: "orphan" };
  review.draft.places.push(place);
  assert.match(checkGuide(review).join(), /地点未使用/);
});

test("undated route budgets include transfers and multiple areas, independent checklists stay optional", () => {
  const review = structuredClone(suzhou);
  review.brief.mode = "area";
  review.brief.dates = [];
  review.brief.fixed = [];
  review.brief.purpose = "河岸";
  review.brief.limits = [{ maxMinutes: 120, maxWalkingMinutes: 40 }];
  const rows = review.draft.arrangements.slice(0, 2);
  review.draft.arrangements = rows.map((a) => ({
    id: a.id,
    activityId: a.activityId,
    idea: a.idea,
    durationMinutes: 55,
    walkingMinutes: 22,
    transferMinutes: 10,
  }));
  review.draft.activities = review.draft.activities.filter((a) =>
    rows.some((r) => r.activityId === a.id),
  );
  review.draft.places = review.draft.places.filter((p) =>
    review.draft.activities.some((a) => a.placeId === p.id),
  );
  review.draft.groups = rows.map((r) => ({
    id: r.id,
    title: r.id,
    advice: "任选",
    selected: [r.id],
    pool: [r.id],
  }));
  const issues = checkGuide(review).join();
  assert.match(issues, /整段路线与转场/);
  assert.match(issues, /步行负担/);
  review.brief.mode = "free";
  assert.deepEqual(checkGuide(review), []);
});

test("one clarification does not silently settle the other choices or allow a later omission", () => {
  const requests = [photo, dinner].map(({ id, quote }) => ({ id, quote, open: true }));
  const current = {
    ...trip,
    requests,
    turns: [
      { turnId: "turn-1", candidates: [], context: "区域", question: "从哪里出发", answer: "南京" },
    ],
  };
  const brief = { ...suzhou.brief, fixed: [], request: "guide" as const, needs: [photo, dinner] };
  const issues = checkNeeds(brief, current);
  assert.equal(issues.filter((i) => i.includes("重要方向")).length, 2);
  const a = { question: "偏爱哪种画面？", options: ["山水", "街景"] };
  const b = { question: "想怎样吃？", options: ["慢慢吃", "快餐"] };
  const pending = {
    ...brief,
    needs: [
      { ...photo, decision: "unresolved" as const, choice: a },
      { ...dinner, decision: "unresolved" as const, choice: b },
    ],
  };
  assert.deepEqual(checkNeeds(pending, current), []);
  const view = question(
    {
      primary: "散步",
      comparisons: ["游船"],
      question: "接受第二套的船费吗？",
      choices: [{ need: "photo", question: "偏爱哪种取景？", options: ["湖边", "桥面"] }],
    },
    pending.needs,
  )!;
  assert.match(view.context, /方案2.*游船/);
  assert.match(view.context, /1A · 湖边/);
  assert.match(view.context, /2B · 快餐/);
  assert.doesNotMatch(view.context, /山水/);
  const reply = {
    ...current,
    turns: [
      ...current.turns,
      { turnId: "turn-2", candidates: ["散步", "游船"], ...view, answer: "拍湖边，晚餐自理" },
    ],
  };
  const revised = {
    ...brief,
    needs: [
      { ...photo, origin: "turn-2" as const, quote: "拍湖边" },
      { ...need("dinner", "晚餐自理", "excluded"), origin: "turn-2" as const },
    ],
  };
  assert.deepEqual(checkNeeds(revised, reply, pending), []);
  assert.ok(
    checkNeeds(
      { ...revised, needs: [revised.needs[0]!, { ...dinner, task: "excluded" }] },
      reply,
      pending,
    ).length,
  );
  assert.ok(checkNeeds({ ...revised, needs: [revised.needs[0]!] }, reply, pending).length);
});

test("a booking cannot spread to a nearby idea, or lose an explicit restriction on its holder", () => {
  const evidence = "已约甲馆还想参观乙馆";
  const fixed = ["甲馆", "乙馆"].map((name, i) => ({
    id: "v" + i,
    name,
    evidence,
    reserved: true,
  }));
  const check = (text: string, rows = fixed) =>
    checkCommitments({ ...suzhou.brief, fixed: rows }, [text]);
  assert.ok(check(evidence).length);
  assert.deepEqual(check("已约甲馆和朋友会合", [{ ...fixed[0]!, evidence: "已约甲馆" }]), []);
  assert.ok(check("只有我已约甲馆", [{ ...fixed[0]!, evidence: "已约甲馆" }]).length);
  assert.deepEqual(check("只有我已约甲馆", [{ ...fixed[0]!, evidence: "只有我已约甲馆" }]), []);
  const brief = { ...suzhou.brief, fixed: [], needs: [need("stay", "酒店已订", "background")] };
  assert.deepEqual(checkCommitments(brief, ["其实我的酒店已订，住宿自理"]), []);
});

test("planning advice needs reader evidence without manufacturing an appointment", () => {
  const review = structuredClone(suzhou);
  review.brief.needs = [photo, need("stay", "帮选住宿片区", "support")];
  review.draft.preparation.push({ label: "住哪里", body: "住老城内巷，避开沿街车流。" });
  const report = auditSchema.parse({
    checks: [
      {
        id: photo.id,
        outcome: "fulfilled",
        evidence: review.draft.arrangements.map((row) => ({
          target: "arrangement-" + row.id,
          quote: row.idea,
        })),
      },
      { id: "stay", outcome: "fulfilled", evidence: [{ target: "guide", quote: "住老城内巷" }] },
    ],
    issues: [],
  });
  assert.deepEqual(auditIssues(review, report), []);
  review.draft.preparation.pop();
  assert.match(auditIssues(review, report).join(), /stay.*成稿依据/);
  review.brief.needs[1] = dinner;
  report.checks[1]!.id = dinner.id;
  report.checks[1]!.evidence = [{ target: "guide", quote: review.draft.title }];
  assert.match(auditIssues(review, report).join(), /dinner.*首选/);
});

test("a feasible part can survive an explicit gap, with a verifiable caveat", () => {
  const review = structuredClone(suzhou);
  review.brief.needs = [photo];
  const report = auditSchema.parse({
    checks: [
      {
        id: photo.id,
        outcome: "gap",
        evidence: review.draft.arrangements.map((row) => ({
          target: "arrangement-" + row.id,
          quote: row.idea,
        })),
      },
    ],
    issues: [],
  });
  assert.match(auditIssues(review, report).join(), /待核事项/);
  review.draft.preparation.push({ label: "取景", body: "步道可拍，登塔仍需查当日开门公告。" });
  report.checks[0]!.evidence.push({ target: "guide", quote: "登塔仍需查当日开门公告" });
  assert.deepEqual(auditIssues(review, report), []);
  report.checks[0]!.outcome = "failed";
  assert.match(auditIssues(review, report).join(), /尚未按要求处理/);
});

test("a requested fallback needs a distinct usable choice, not a second mandatory stop", () => {
  const review = structuredClone(suzhou);
  const fallback = { ...need("backup", "另给一个备选", "alternative"), query: "查备选开放条件" };
  review.brief.needs = [photo, fallback];
  assert.deepEqual(
    checkNeeds({ ...review.brief, fixed: [] }, { ...trip, prompt: "想拍照，另给一个备选" }),
    [],
  );
  assert.deepEqual(priorities(review.brief), [fallback.query]);
  const evidence = review.draft.arrangements.map((item) => ({
    target: "arrangement-" + item.id,
    quote: item.idea,
  }));
  const report = auditSchema.parse({
    checks: [
      { id: photo.id, outcome: "fulfilled", evidence },
      { id: fallback.id, outcome: "fulfilled", evidence: [] },
    ],
    issues: [],
  });
  const row = report.checks[1]!;
  const cite = (id: string) => evidence.find((e) => e.target === "arrangement-" + id)!;
  for (const id of ["listen", "night"]) {
    row.evidence = [cite(id)];
    assert.match(auditIssues(review, report).join(), /backup.*备选/);
  }
  row.evidence = [cite("exhibit")];
  assert.deepEqual(auditIssues(review, report), []);
  row.evidence.push(cite("listen"));
  report.checks[0]!.evidence = evidence.filter((e) => e.target !== "arrangement-listen");
  assert.match(auditIssues(review, report).join(), /arrangement-listen.*有效需求/);
  report.checks[0]!.evidence = evidence;
  row.evidence = [cite("exhibit")];
  review.brief.needs[1]!.task = "experience";
  assert.match(auditIssues(review, report).join(), /backup.*首选/);
});
