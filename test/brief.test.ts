import assert from "node:assert/strict";
import { test } from "node:test";
import { briefSchema, type Brief, type Need } from "../src/contract.ts";
import {
  answered,
  assessNeeds,
  conflictQuestion,
  priorChoices,
  checkNeeds,
  question,
  type Conversation,
} from "../src/decisions.ts";

const trip: Conversation = {
  today: "2027-01-01",
  prompt: "步行最多30分钟。偏爱湖景。保留茶馆。午饭你来选。想拍照和看演出。",
  notes: [],
  requests: [
    { id: "photo", quote: "拍照", open: true },
    { id: "show", quote: "看演出", open: true },
  ],
};

function need(id: string, quote: string, decision: Need["decision"], task: Need["task"]): Need {
  return { id, quote, decision, task, actor: "本人", origin: "prompt", expectation: quote };
}

const walk = need("walk", "步行最多30分钟", "constraint", "constraint");
const lake = need("lake", "偏爱湖景", "preference", "experience");
const tea = { ...need("tea", "保留茶馆", "confirmed", "fixed"), fixedId: "tea-room" };
const lunch = need("lunch", "午饭你来选", "delegated", "support");
const photo = {
  ...need("photo", "拍照", "unresolved", "experience"),
  choice: { question: "想拍什么？", options: ["倒影", "街头"] },
};
const show = {
  ...need("show", "看演出", "unresolved", "experience"),
  choice: { question: "听什么？", options: ["民歌", "器乐"] },
};
const pending = {
  needs: [walk, lake, tea, lunch, photo, show],
  mode: "area",
  request: "guide",
  dates: [],
  limits: [{ maxWalkingMinutes: 30 }],
  purpose: "半日散步",
  flexible: "午饭代选",
  fixed: [{ id: "tea-room", name: "茶馆", evidence: "保留茶馆", reserved: false }],
  overview: "杭州",
  focus: ["西湖", "运河"],
} satisfies Brief;

test("the same brief distinguishes preferences, open decisions, delegation, fixed plans and constraints", () => {
  assert.deepEqual(checkNeeds(briefSchema.parse(pending), trip), []);
  assert.equal(
    briefSchema.safeParse({ ...pending, needs: [{ ...walk, decision: undefined }] }).success,
    false,
  );
  const proposal = {
    primary: "湖边",
    comparisons: [],
    choices: [
      { need: lunch.id, question: "想吃什么？", options: ["面", "饭"] },
      { need: tea.id, question: "去哪？", options: ["公园", "书店"] },
      { need: photo.id, question: "想拍什么？", options: ["水面", "小巷"] },
    ],
  };
  const view = question(proposal, pending.needs)!;
  assert.doesNotMatch(view.context, /想吃什么|去哪/);
  assert.match(view.context, /1A · 水面[\s\S]*2B · 器乐/);
  const invalid: Brief = {
    ...pending,
    needs: [
      { ...walk, decision: "preference" },
      { ...photo, decision: "delegated" },
      { ...show, choice: undefined },
    ],
  };
  const issues = checkNeeds(invalid, trip).join(" ");
  assert.match(issues, /walk.*决策/);
  assert.match(issues, /photo.*选项/);
  assert.match(issues, /show.*选项/);
});

const selected: Need = {
  ...need("photo", "1A", "confirmed", "experience"),
  origin: "turn-1",
  expectation: "拍倒影",
};
const decide = answered(undefined, pending.needs, "1A，演出都不要，换一批");
const partial = {
  ...pending,
  rejected: "演出都不要，换一批",
  needs: [
    walk,
    lake,
    tea,
    lunch,
    selected,
    { ...show, choice: { question: "换成哪种？", options: ["话剧", "木偶戏"] } },
  ],
};

test("a reply must use its own displayed group and the user's words, not a proposal or another reply", () => {
  const replied = { ...trip, turns: [decide] };
  assert.deepEqual(checkNeeds(partial, replied, pending), []);
  for (const quote of ["1A", "A", "器乐"]) {
    const other: Need = { ...selected, id: "show", quote };
    const invalid = { ...partial, needs: [...partial.needs.slice(0, -1), other] };
    assert.match(checkNeeds(invalid, replied, pending).join(), /show.*分组|show.*依据/);
  }
  assert.match(
    checkNeeds(
      { ...partial, needs: [...partial.needs, { ...lunch, id: "new", quote: "倒影" }] },
      replied,
      pending,
    ).join(),
    /new.*依据/,
  );
});

test("an extra choice discovered during research cannot settle another request", () => {
  const proposal = {
    primary: "走湖边",
    comparisons: [],
    choices: [{ need: lake.id, question: "偏好哪段？", options: ["山边", "市区"] }],
  };
  const answer = answered(proposal, pending.needs, "1A 和 3B");
  assert.deepEqual(answer.optionGroups, [
    { id: photo.id, codes: ["1A", "1B"] },
    { id: show.id, codes: ["2A", "2B"] },
    { id: lake.id, codes: ["3A", "3B"] },
  ]);
  const chosen: Need = {
    ...lake,
    decision: "confirmed",
    origin: "turn-1",
    quote: "3B",
    expectation: "市区湖边",
  };
  const needs = [walk, chosen, tea, lunch, selected, show];
  assert.deepEqual(checkNeeds({ ...pending, needs }, { ...trip, turns: [answer] }, pending), []);
  const invalid = { ...pending, needs: [...needs.slice(0, -1), { ...chosen, id: show.id }] };
  assert.match(checkNeeds(invalid, { ...trip, turns: [answer] }, pending).join(), /show.*分组/);
  const typo = answered(proposal, pending.needs, "11A 和 3B");
  assert.match(
    checkNeeds({ ...pending, needs }, { ...trip, turns: [typo] }, pending).join(),
    /photo.*分组/,
  );
});

test("refine can delegate, reject or change plans while preserving the unrelated first answer", () => {
  const refine = answered(undefined, partial.needs, "演出你定，午饭自理，步行最多20分钟", 1);
  const revised: Brief = {
    ...partial,
    rejected: undefined,
    limits: [{ maxWalkingMinutes: 20 }],
    needs: [
      {
        ...walk,
        fields: ["limits"],
        origin: "turn-2",
        quote: "步行最多20分钟",
        expectation: "最多走20分钟",
      },
      { ...lake, query: "西湖景色" },
      tea,
      { ...need("lunch", "午饭自理", "excluded", "excluded"), origin: "turn-2" },
      selected,
      { ...need("show", "演出你定", "delegated", "experience"), origin: "turn-2" },
    ],
  };
  const current = { ...trip, turns: [decide, refine] };
  assert.deepEqual(checkNeeds(revised, current, partial), []);
  for (const edit of [
    { ...selected, actor: "同行者" },
    { ...selected, expectation: "改拍街头" },
    { ...selected, decision: "delegated" as const },
    photo,
  ]) {
    const needs = revised.needs!.map((n) => (n.id === "photo" ? edit : n));
    assert.match(checkNeeds({ ...revised, needs }, current, partial).join(), /photo.*保留/);
  }
});

test("an unauthorized intermediate edit cannot become the baseline after a second question", () => {
  const refine = answered(undefined, partial.needs, "B", 1);
  const current = { ...trip, turns: [decide, refine] };
  const resolved: Need = {
    ...need("show", "B", "confirmed", "experience"),
    origin: "turn-2",
    expectation: "木偶戏",
  };
  const replaced: Need = { ...lake, decision: "confirmed", expectation: "一定要去西湖" };
  const altered = {
    ...partial,
    limits: [{ maxWalkingMinutes: 120 }],
    needs: partial.needs.map((n) => (n.id === lake.id ? replaced : n)),
  };
  // Each intermediate brief is checked before any new offer. A failed
  // correction must still be measured against the last accepted brief.
  const issues = checkNeeds(altered, { ...trip, turns: [decide] }, pending).join();
  assert.match(issues, /lake.*保留/);
  assert.match(issues, /步行上限/);
  const restored = { ...pending, needs: [walk, lake, tea, lunch, selected, resolved] };
  assert.deepEqual(checkNeeds(restored, current, partial), []);
  assert.match(checkNeeds({ ...restored, mode: "free" }, current, partial).join(), /适用范围/);
  const swapped = { ...restored, fixed: [{ ...pending.fixed[0]!, reserved: true }] };
  assert.match(checkNeeds(swapped, current, partial).join(), /tea.*保留/);
});

test("unregistered transport is displayed and cannot grant time, spending or booking changes", () => {
  const prior: Brief = { ...pending, mode: "day", dayCount: 2, budget: "1000元以内" };
  const proposal = {
    primary: "古村慢游",
    comparisons: ["海边日落"],
    choices: [{ need: "transport", question: "怎样去？", options: ["自己开车", "坐高铁"] }],
  };
  const first = answered(proposal, prior.needs!, "只自驾，不坐高铁");
  assert.match(first.context, /方案2.*海边日落[\s\S]*3A · 自己开车/);
  const transport = {
    ...need("transport", "只自驾，不坐高铁", "constraint", "constraint"),
    origin: first.turnId,
  };
  const changed: Brief = { ...prior, needs: [...prior.needs!, transport] };
  const current = { ...trip, turns: [first] };
  assert.deepEqual(checkNeeds(changed, current, prior), []);
  for (const row of [
    transport,
    { ...transport, fields: ["dayCount", "budget", "limits"] as const },
  ]) {
    const forged: Brief = {
      ...changed,
      limits: [],
      dayCount: 3,
      budget: "2000元",
      needs: [...prior.needs!, { ...row, fields: row.fields ? [...row.fields] : undefined }],
    };
    const errors = checkNeeds(forged, current, prior).join();
    for (const field of ["dayCount", "budget", "limits"]) assert.match(errors, new RegExp(field));
  }
  const abandoned = {
    ...tea,
    fixedId: undefined,
    decision: "excluded" as const,
    task: "excluded" as const,
    origin: first.turnId,
    quote: transport.quote,
  };
  assert.match(
    checkNeeds(
      { ...changed, fixed: [], needs: changed.needs!.map((n) => (n.id === "tea" ? abandoned : n)) },
      current,
      prior,
    ).join(),
    /撤销/,
  );
});

test("a new duration binds to the exact approval turn and a different group's codes cannot authorize it", () => {
  const prior: Brief = { ...pending, mode: "day", dayCount: 2 };
  const offer = {
    primary: "两天只去一处",
    comparisons: ["增加一天保留两处"],
    question: "可以延长到三天吗？",
  };
  const first = answered(offer, prior.needs!, "同意");
  const current = { ...trip, turns: [first] };
  const consent: Need = {
    ...need("duration", "同意", "constraint", "constraint"),
    origin: first.turnId,
    fields: ["dayCount"],
  };
  const revised = { ...prior, dayCount: 3, needs: [...prior.needs!, consent] };
  const result = assessNeeds(revised, current, prior);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(
    result.changes.find((c) => c.field === "dayCount"),
    {
      field: "dayCount",
      turnId: "turn-1",
      before: "2",
      after: "3",
      quote: "同意",
    },
  );
  assert.match(checkNeeds({ ...revised, dayCount: 4 }, current, prior).join(), /dayCount/);
  const crossed = answered(undefined, pending.needs, "1A 和 2B");
  const wrong = {
    ...partial,
    rejected: undefined,
    needs: partial.needs.map((n) =>
      n.id === "photo" ? { ...selected, quote: crossed.answer } : n,
    ),
  };
  assert.match(checkNeeds(wrong, { ...trip, turns: [crossed] }, pending).join(), /photo.*分组/);
});

test("an open assignment cannot be silently confirmed by switching the output to comparison", () => {
  const falseConfirmation: Brief = {
    ...pending,
    request: "comparison",
    needs: [
      walk,
      lake,
      tea,
      lunch,
      { ...photo, decision: "confirmed", choice: undefined },
      { ...show, decision: "confirmed", choice: undefined },
    ],
  };
  assert.equal(checkNeeds(falseConfirmation, trip).filter((x) => x.includes("重要方向")).length, 2);
});

test("confirming dates migrates equivalent limits and fixed visits without relaxing them", () => {
  const before: Brief = {
    ...pending,
    mode: "day",
    dayCount: 2,
    fixed: [{ ...pending.fixed[0]!, day: 2 }],
    limits: [{ day: 2, maxWalkingMinutes: 30 }, { maxMinutes: 300 }],
  };
  const dates = ["2027-01-01", "2027-01-02"];
  const answer = dates.join(" 到 ");
  const turn = answered({ primary: "两天", comparisons: [], question: "哪两天？" }, [], answer);
  const current = { ...trip, turns: [turn] };
  const after: Brief = {
    ...before,
    dayCount: undefined,
    dates,
    needs: [
      ...before.needs!,
      {
        ...need("when", answer, "constraint", "constraint"),
        fields: ["dates"],
        origin: turn.turnId,
      },
    ],
    fixed: [{ ...pending.fixed[0]!, date: dates[1] }],
    limits: [
      { date: dates[1], maxWalkingMinutes: 30, maxMinutes: 300 },
      { date: dates[0], maxMinutes: 300 },
    ],
  };
  const { issues, changes } = assessNeeds(after, current, before);
  assert.deepEqual(issues, []);
  assert.ok(changes.some((c) => c.field === "needs.tea.fixed" && c.quote === answer));
  assert.match(
    checkNeeds({ ...after, limits: after.limits.slice(1) }, current, before).join(),
    /limits/,
  );
  assert.match(
    checkNeeds({ ...after, dates: [...dates, "2027-01-03"] }, current, before).join(),
    /dayCount/,
  );
  const shift = answered(
    { primary: "调整日期", comparisons: [], question: "哪天出发？" },
    [],
    "改到1月2号",
    1,
  );
  const switched = {
    ...after,
    dates: [...dates, "2027-01-03"],
    needs: after.needs!.map((n) =>
      n.id === "when" ? { ...n, origin: shift.turnId, quote: shift.answer } : n,
    ),
  };
  assert.match(checkNeeds(switched, { ...trip, turns: [turn, shift] }, after).join(), /dayCount/);
  assert.match(
    checkNeeds(
      { ...after, fixed: [{ ...pending.fixed[0]!, date: dates[0] }] },
      current,
      before,
    ).join(),
    /tea.fixed/,
  );
});

test("protected participant roles do not duplicate the changing itinerary horizon", () => {
  const brief = structuredClone(pending);
  for (const actor of [
    "同行者四天内的用餐",
    "2027年6月的游客",
    "08:30集合的同行人",
    "6-day sightseeing party",
  ]) {
    brief.needs[0]!.actor = actor;
    assert.match(checkNeeds(brief, trip).join(""), /actor/);
  }
  for (const actor of ["两位同行者", "全体驾驶人", "同行人中的三位成人"]) {
    brief.needs[0]!.actor = actor;
    assert.deepEqual(checkNeeds(brief, trip), []);
  }
});

test("choice history counts visible groups and keeps a deferred preference distinct from consent", () => {
  const proposal = {
    primary: "湖边",
    comparisons: [],
    choices: [{ ...photo.choice, need: "photo" }],
  };
  const first = answered(proposal, [photo, show], "摄影方式还没想好，想听民歌");
  const next = answered(
    { ...proposal, choices: [{ need: "photo", question: "题材？", options: ["水", "街"] }] },
    [photo],
    "现场看情况",
    1,
  );
  assert.deepEqual(priorChoices({ ...trip, turns: [first, next] }), [
    { need: "photo", turns: ["turn-1", "turn-2"] },
    { need: "show", turns: ["turn-1"] },
  ]);
  const deferred: Need = {
    ...need("photo", next.answer, "preference", "experience"),
    origin: next.turnId,
  };
  assert.equal(question(proposal, [deferred]), undefined);
  assert.ok(question(proposal, [photo]));
  assert.ok(question({ ...proposal, question: "要增加一天吗？" }, [deferred]));
  assert.ok(question(proposal, [{ ...deferred, origin: "prompt" }]));
});

const workshop: Brief = {
  ...pending,
  mode: "day",
  dayCount: 4,
  fixed: [],
  needs: [],
  limits: [],
  request: "comparison",
};
const timeConflict = {
  kind: "time",
  question: "两场工坊之间没有休息时间，能减少一场吗？",
} as const;
test("a multi-day tradeoff offers one optional extra night and records exactly what was shown", () => {
  const followUp = "解决后要继续做指南吗？";
  const proposal = {
    primary: "先学编织",
    comparisons: ["只学制陶"],
    ...conflictQuestion(timeConflict, followUp, workshop, trip),
  };
  const visible = question(proposal)!;
  assert.match(visible.question, /减少一场/);
  assert.match(visible.question, /改为5天/);
  assert.match(visible.question, /做指南/);
  const turn = answered(proposal, [], "不延长，只学制陶");
  assert.equal(turn.question, visible.question);
  assert.equal(turn.offeredDays, 5);
  assert.equal(workshop.dayCount, 4);
  const next = conflictQuestion(timeConflict, undefined, workshop, { ...trip, turns: [turn] });
  assert.equal(next.question, timeConflict.question);
  assert.equal(next.offeredDays, undefined);
});

test("closed dates, earlier changes and unrelated tradeoffs do not add days to the question", () => {
  for (const brief of [
    { ...workshop, dates: ["2027-03-01", "2027-03-02"] },
    { ...workshop, fixed: pending.fixed },
    { ...workshop, stop: "不再问" },
    { ...workshop, limits: [{ day: 4, available: { start: "09:00", end: "16:00" } }] },
    { ...workshop, dayCount: 1 },
    { ...workshop, request: "question" as const },
    pending,
  ]) {
    assert.equal(conflictQuestion(timeConflict, undefined, brief, trip).offeredDays, undefined);
  }
  for (const kind of ["fixed", "other"] as const) {
    const conflict = { ...timeConflict, kind };
    assert.deepEqual(conflictQuestion(conflict, conflict.question, workshop, trip), {
      question: conflict.question,
    });
  }
  const changes = [{ field: "dayCount", before: "3", after: "4", turnId: "turn-1", quote: "四天" }];
  assert.equal(
    conflictQuestion(timeConflict, undefined, workshop, { ...trip, changes }).offeredDays,
    undefined,
  );
});

test("an ambiguous yes to keeping or extending the trip cannot authorize extra days", () => {
  const proposal = {
    primary: "手工体验",
    comparisons: [],
    ...conflictQuestion(timeConflict, undefined, workshop, trip),
  };
  for (const quote of ["可以", "五天"]) {
    const turn = answered(proposal, [], quote);
    const consent: Need = {
      ...need("duration", quote, "constraint", "constraint"),
      origin: turn.turnId,
      fields: ["dayCount"],
    };
    const revised = { ...workshop, dayCount: 5, needs: [consent] };
    const result = assessNeeds(revised, { ...trip, requests: [], turns: [turn] }, workshop);
    if (quote === "五天") assert.deepEqual(result.issues, []);
    else assert.ok(result.issues.some((s) => s.includes("dayCount")));
  }
});

test("the words added by a duration offer cannot authorize new dates or remove a time limit", () => {
  const prior: Brief = {
    ...workshop,
    limits: [{ available: { start: "09:00", end: "16:00" } }],
  };
  const proposal = {
    primary: "手工体验",
    comparisons: [],
    ...conflictQuestion(
      { kind: "time", question: "看完主展就赶不上观鸟，是否放弃看鸟？" },
      undefined,
      prior,
      trip,
    ),
  };
  const turn = answered(proposal, [], "可以");
  assert.equal(turn.offeredDays, 5);
  const consent: Need = {
    ...need("duration", "可以", "constraint", "constraint"),
    origin: turn.turnId,
    fields: ["dates", "limits"],
  };
  for (const patch of [
    { dates: ["2027-06-01", "2027-06-02", "2027-06-03", "2027-06-04"], dayCount: undefined },
    { limits: [] },
  ]) {
    const revised = { ...prior, ...patch, needs: [consent] };
    const result = assessNeeds(revised, { ...trip, requests: [], turns: [turn] }, prior);
    assert.ok(result.issues.some((s) => s.includes("dates" in patch ? "dates" : "limits")));
  }
});
