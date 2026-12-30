import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

function modelInput(request) {
  const { content } = JSON.parse(request).input.find((part) => part.role === "user");
  return JSON.parse(typeof content === "string" ? content : content[0].text);
}

// Reuse the CLI harness and check the actual questions, not just model prompts.
export async function discovery({ run, cli, replies, requests, draft, approved, unchanged }) {
  const start = requests.length;
  const prompt = "上海出发两天，想放松，主要拍照，给我建议";
  const initial = { requests: [{ id: "photo", quote: "拍照", open: true }] };
  const photo = {
    id: "photo",
    actor: "本人",
    task: "experience",
    decision: "unresolved",
    origin: "prompt",
    quote: "拍照",
    expectation: "决定拍摄地点",
    choice: { question: "想拍哪里？", options: ["近郊古镇", "滨海沙滩"] },
  };
  const brief = {
    purpose: "水边放松",
    request: "guide",
    needs: [photo],
    flexible: "不排具体时段",
    region: "上海",
    anchors: { destination: "photo", transport: null },
    mode: "free",
    dates: [],
    fixed: [],
    limits: [],
    overview: "上海周边",
    focus: ["古镇通行", "海滩开放"],
  };
  const first = {
    conflict: null,
    primary: "近郊古镇省车程",
    comparisons: ["海边拍日落，受风影响"],
    choices: [{ need: "travel", question: "接受哪种交通？", options: ["只自驾", "只坐火车"] }],
  };
  const drive = {
    id: "travel",
    actor: "本人",
    task: "constraint",
    decision: "constraint",
    origin: "turn-1",
    quote: "2A",
    expectation: "只自驾",
  };
  const next = {
    ...brief,
    region: "南方",
    anchors: { ...brief.anchors, transport: "travel" },
    rejected: "都不去，去过了",
    needs: [
      { ...photo, choice: { question: "往南看哪类风景？", options: ["湖面倒影", "溪边山林"] } },
      drive,
    ],
  };
  const again = { conflict: null, primary: "湖边步道慢走", comparisons: ["溪边多走一段山路"] };
  const settled = {
    ...next,
    region: "杭州",
    overview: "杭州",
    needs: [
      {
        id: "photo",
        actor: "本人",
        task: "experience",
        decision: "confirmed",
        origin: "turn-2",
        quote: "A",
        expectation: "湖面倒影",
      },
      drive,
    ],
  };
  delete settled.rejected;
  const only = { conflict: null, primary: "湖边拍水面倒影", comparisons: [] };
  const late = {
    ...settled,
    needs: [
      settled.needs[0],
      { ...drive, origin: "turn-3", quote: "改坐火车", expectation: "坐火车" },
    ],
  };
  const checked = {
    checks: [...approved.checks, { id: "travel", outcome: "respected", evidence: [] }],
    issues: [],
  };
  replies.push(
    initial,
    brief,
    first,
    { ...next, rejected: "not in the reply" },
    next,
    again,
    { ...settled, needs: [settled.needs[0], "travel"] },
    { ...only, conflict: { kind: "other", question: "停车会挤占时间，是否改交通？" } },
    late,
    { ...only, question: "更想保留哪些拍摄细节？" },
    { ...late, needs: ["photo", "travel"] },
    only,
    draft,
    checked,
    unchanged,
  );
  async function respond(id, answer, pattern, restart = false) {
    const questions = (await cli("state", id, "--questions")).result.snapshot.state.questions;
    assert.equal(questions.length, 1);
    const { questionId, question } = questions[0];
    assert.match(question.context + "\n" + question.question, pattern);
    if (restart) await cli("kernel", "stop");
    await cli("answer", questionId, "--text", answer);
    return (await cli("wait", id)).result;
  }
  const { runId } = await run("--prompt", prompt);
  await respond(runId, "都不去，去过了，往南，2A", /2A · 只自驾/);
  await respond(runId, "A", /A · 湖面倒影/);
  await respond(runId, "改坐火车", /停车会挤占时间/);
  const result = await respond(
    runId,
    "想拍湖面倒影，订单号 PRIVATE-FOUR",
    /保留哪些拍摄细节/,
    true,
  );
  assert.equal(result.outcome.value.data.status, "saved", JSON.stringify(result.outcome.value));
  const model = requests.slice(start);
  assert.equal(model.length, 15);
  assert.doesNotMatch(model.join(""), /PRIVATE-FOUR/);
  // A correction must see exactly the same offered choices as the first interpretation.
  const choices = [
    { need: "photo", turns: ["turn-1"] },
    { need: "travel", turns: ["turn-1"] },
  ];
  assert.deepEqual(modelInput(model[1]).priorChoices, []);
  assert.deepEqual(modelInput(model[3]).priorChoices, choices);
  assert.deepEqual(modelInput(model[4]).priorChoices, choices);
  assert.equal(modelInput(model[4]).invalid.rejected, "not in the reply");
  assert.deepEqual(modelInput(model[6]).priorChoices, [
    { need: "photo", turns: ["turn-1", "turn-2"] },
    choices[1],
  ]);
  assert.deepEqual(modelInput(model[7]).brief.needs, settled.needs);
  assert.deepEqual(modelInput(model[11]).brief.needs, late.needs);
  const audit = model.at(-2);
  assert.match(audit, /想拍湖面倒影/);
  assert.match(audit, /turn-4/);
  assert.match(audit, /都不去，去过了/);
  assert.match(audit, /needs.travel.expectation/);
  assert.match(audit, /改坐火车/);
  for (const file of result.outcome.files)
    assert.doesNotMatch(
      await readFile(file.path, "utf8"),
      /turn-4|PRIVATE|private|改坐火车|2A|都不去|needs.travel/,
    );
  assert.equal(replies.length, 0);

  const conditional = {
    decision: "conditional",
    title: "候选方向",
    conclusion: "出行条件待确认。",
    options: [
      { name: "湖岸", tradeoff: "可沿岸拍摄", condition: "先核对通行范围，关闭则改期", facts: [] },
    ],
    next: "确定交通与目的地后可以继续做指南。",
  };
  const gap = {
    checks: [
      { id: "photo", outcome: "gap", evidence: [{ target: "option-1", quote: "先核对通行范围" }] },
    ],
    issues: [],
  };
  // An unanswered choice at exhaustion cannot become a verified guide. Consume answer six.
  for (const limit of [1, 6]) {
    replies.push(initial, brief, again);
    for (let i = 0; i < limit; i++) replies.push(brief, again);
    replies.push(draft, conditional, gap);
    const { runId } = await run("--prompt", prompt);
    let end;
    for (let i = 0; i < limit; i++)
      end = await respond(runId, limit === 1 ? "/stop" : "第" + (i + 1) + "次还没想好", /想拍哪里/);
    assert.equal(end.outcome.value.data.status, "saved", JSON.stringify(end.outcome.value));
    assert.equal(end.outcome.files.length, 1);
    assert.match(end.outcome.files[0].path, /guide\.md$/);
    assert.match(await readFile(end.outcome.files[0].path, "utf8"), /条件化建议.*关键前提/);
    assert.match(requests.at(-1), limit === 1 ? /\/stop/ : /第6次还没想好/);
    assert.match(requests.at(-2), /conditional_only/);
    assert.equal(replies.length, 0);
  }
  // Preflight reserves the last leg before a detailed draft can be started.
  const route = {
    ...brief,
    mode: "day",
    dayCount: 2,
    limits: [{ day: 2, maxMinutes: 300 }],
    anchors: { destination: "photo", transport: "travel" },
    needs: [
      { ...settled.needs[0], origin: "prompt", quote: "拍照" },
      { ...drive, quote: "坐火车", origin: "prompt", expectation: "铁路往返" },
    ],
  };
  const plan = {
    start: "车站",
    end: "市区",
    coreMinutes: 250,
    travelMinutes: 240,
    reserveMinutes: 0,
    condition: "含末段返程",
  };
  const outline = [{ ...plan, coreMinutes: 60 }, plan];
  const advice = { ...only, outline };
  const unknown = {
    ...advice,
    outline: [
      outline[0],
      { ...plan, coreMinutes: 40, criticalUnknown: "回程班次未知，须确认末班再出发" },
    ],
  };
  // The traveler has settled the direction. The unverified return service
  // belongs to day two only, and the planner can still investigate it.
  const estimate = (label, minMinutes, maxMinutes) => ({
    label,
    basis: "estimate",
    minMinutes,
    maxMinutes,
  });
  const study = {
    days: unknown.outline.map((part, i) => ({
      day: i + 1,
      path: part.start + "至" + part.end,
      support: [],
      fallback: part.condition,
    })),
    unresolved: [unknown.outline[1].criticalUnknown],
  };
  const timed = {
    ...conditional,
    conclusion: "保留湖岸摄影，核实往返和末班后再定行程。",
    options: [
      {
        name: "湖边取景",
        tradeoff: "住在湖边，少换机位，留出等风停的时间。",
        condition: "先确认步道通行范围，关闭则改期。",
        facts: [],
        timing: {
          day: 1,
          from: "上海站",
          to: "湖边住处",
          steps: [
            estimate("乘车到站并步行至湖边", 180, 240),
            estimate("沿岸拍倒影并步行回住处", 45, 60),
          ],
          gate: {
            check: "查看步道公告和住宿方给出的步行路线。",
            fallback: "步道关闭就改期，放弃当天的倒影拍摄。",
          },
        },
      },
      {
        name: "晨拍返沪",
        tradeoff: "沿岸补拍，拍完直接进站，不再增加景点。",
        condition: "末班未核实，不能保证补拍后仍可返沪。",
        facts: [],
        timing: {
          day: 2,
          from: "湖边住处",
          to: "上海站",
          steps: [
            estimate("湖边补拍", 30, 40),
            estimate("步行到站并候车", 20, 30),
            estimate("乘火车返沪", 180, 210),
          ],
          gate: {
            check: "向铁路运营方核对回程末班及进站要求。",
            fallback: "衔接紧张就放弃补拍，提前进站。无法返沪则改期。",
          },
        },
      },
    ],
    next: "先查返程班次，再判断能否保留晨拍。",
  };
  const ok = {
    checks: [
      {
        id: "photo",
        outcome: "gap",
        evidence: [
          { target: "option-1", quote: "先确认步道通行范围" },
          { target: "option-2", quote: "末班未核实" },
        ],
      },
      checked.checks[1],
    ],
    issues: [],
  };
  replies.push(
    { requests: initial.requests.map((n) => ({ ...n, open: false })) },
    route,
    only,
    { outline },
    route,
    unknown,
    study,
    { days: timed.options.map(({ timing }) => timing) },
    timed,
    ok,
  );
  const runRoute = await run("--prompt", prompt + "，坐火车，第二天全程不超过300分钟");
  const unresolved = await respond(runRoute.runId, "删掉次要项目", /490.*300/);
  assert.ok(requests.some((request) => request.includes("只补 outline")));
  assert.equal(unresolved.outcome.value.data.status, "saved");
  assert.equal(unresolved.outcome.files.length, 1);
  assert.deepEqual(modelInput(requests.at(-2)).study, study);
  // An incomplete clock preview cannot fill missing legs in the draft.
  // A separately written, complete plan is still reviewed from scratch.
  const preview = modelInput(requests.at(-2)).schedule;
  assert.equal(preview.days.length, 2);
  assert.ok(preview.issues.length > 0);
  const planned = modelInput(requests.at(-2)).brief;
  assert.deepEqual(planned.openChecks, [{ day: 2, condition: unknown.outline[1].criticalUnknown }]);
  assert.equal(planned.conditional, undefined);
  assert.match(requests.at(-1), /回程班次未知/);
  assert.match(unresolved.outcome.files[0].path, /guide\.md$/);
  const saved = await readFile(unresolved.outcome.files[0].path, "utf8");
  assert.match(saved, /条件化建议/);
  assert.match(saved, /用时/);
  assert.match(saved, /待核/);
  for (const { timing } of timed.options) {
    assert.ok(saved.includes(timing.gate.check));
    assert.ok(saved.includes(timing.gate.fallback));
  }
  assert.equal(replies.length, 0);
  const reject = { ...ok, issues: ["内部审核意见，不得显示"] };
  replies.push(
    { requests: initial.requests.map((n) => ({ ...n, open: false })) },
    route,
    unknown,
    study,
    { days: timed.options.map(({ timing }) => timing) },
    timed,
    reject,
    timed, // Identical to the rejected draft. No second audit is allowed.
  );
  const withheld = (await run("--prompt", prompt + "，坐火车，第二天全程不超过300分钟")).result
    .outcome;
  assert.equal(withheld.value.data.status, "needs_revision");
  assert.deepEqual(withheld.files, []);
  assert.match(withheld.value.data.issues.join(), /首末班.*夜间返房.*只比较方向/);
  assert.doesNotMatch(JSON.stringify(withheld.value), /内部审核意见/);
  assert.equal(replies.length, 0);
  console.log(
    "Verified four-turn changes, redaction after restart, refusal, final answer, return conflict and conditional advice.",
  );
}
