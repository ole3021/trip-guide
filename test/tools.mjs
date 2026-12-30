// Exercise actual tool rounds in the installed Kernel, without live model or web credentials.
// The optional --baseline path replays the same request and source corpus against main at 340b65e.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "@intloom/kernel/diagnostics";

const baseline = process.argv.includes("--baseline");
const build = resolve(process.argv[2] ?? "dist");
const root = await mkdtemp(join(tmpdir(), "trip-tools-"));
const prompt = "青湾拍水面倒影，沿岸散步，给自由清单。";
const need = { id: "lake", quote: "青湾拍水面倒影" };
const queries = [
  "青湾时令",
  "青湾游记",
  "青湾湖岸通行",
  "青湾栈桥开放",
  "青湾湿地交通",
  "青湾步道入口",
  "青湾倒影实拍",
  "青湾东岸步道公告",
];
const orient = {
  requests: [{ ...need, open: false }],
  ...(baseline && {
    summary: "水边拍照",
    scenes: [],
    firstChoice: "沿岸步行",
    tradeoff: "避开风浪",
  }),
};
const brief = {
  ...(!baseline && { region: "青湾", anchors: { destination: "lake", transport: null } }),
  needs: [
    {
      ...need,
      task: "experience",
      actor: "本人",
      origin: "prompt",
      expectation: "沿岸拍倒影",
      ...(!baseline && { decision: "confirmed" }),
    },
  ],
  request: "guide",
  purpose: "水边摄影",
  flexible: "地点可选",
  mode: "free",
  dates: [],
  fixed: [],
  limits: [],
  overview: queries[0],
  experience: [queries[1]],
  focus: queries.slice(2, 6),
};
const proposal = {
  ...(!baseline && { conflict: null }),
  primary: "沿岸拍水纹",
  comparisons: [],
  experience: [queries[6]],
};
const quote = "青湾东岸步道仅供步行通行";
const draft = {
  title: "青湾倒影",
  intro: "沿岸等风停",
  places: [],
  preparation: [],
  activities: [
    {
      id: "photo",
      name: "水边拍倒影",
      why: "水纹改变画面",
      how: "走到水边，等风停再拍",
      summary: "在步道上看水纹映出树影。",
      features: ["photography"],
      notes: [{ label: "怎么取景", body: "先找树影，再等一阵微风" }],
      facts: [{ kind: "standing", claim: quote, quote, sourceId: "s8" }],
      risks: [],
      check: "大风时改拍岸边",
    },
  ],
  arrangements: [
    {
      id: "walk",
      activityId: "photo",
      idea: "先看水面",
      durationMinutes: 20,
      walkingMinutes: 10,
      transferMinutes: 0,
    },
  ],
  groups: [{ id: "shore", title: "湖岸", advice: "稍作停留", pool: ["walk"], selected: ["walk"] }],
};
const approved = {
  checks: [
    {
      id: need.id,
      outcome: "fulfilled",
      evidence: [{ target: "arrangement-walk", quote: "等风停再拍" }],
    },
  ],
  issues: [],
};
const keep = { activities: [], groups: [] };
const search = (...ids) => ({
  name: "researchTrip",
  args: {
    queries: ids.map((i) => ({
      query: queries[i],
      lookup: !i ? "overview" : [1, 6].includes(i) ? "experience" : "reference",
    })),
  },
});
const read = { name: "readEvidence", args: { ids: ["s8"] } };
const firstPage = { name: "readEvidence", args: { ids: ["s1"] } };
const validate = { name: "validateTrip", args: {} };
const shuttle = "夜间接驳末班车20:30";
const openShuttle = "夜间接驳末班未知，须查交通公告";
const start = [orient, brief, search(0, 1), proposal, search(2, 3, 4, 5, 6), search(7)];
const success = baseline
  ? [orient, brief, proposal, { query: queries[7] }, draft, approved]
  : [...start, read, draft, validate, read, approved, keep];

let run;
const web = {
  name: "fixture",
  async search({ query }) {
    run.queries.push(query);
    if (run.scenario.startsWith("unavailable")) return { status: "not_configured" };
    const url = "https://example.org/info/" + queries.indexOf(query);
    const results = [{ url, title: query, snippet: "NOT_AN_ORIGINAL" }];
    if (run.scenario.startsWith("traffic study"))
      results.push({
        url: url.replace("/info/", "/local/"),
        title: "备查公告",
        snippet: "NOT_AN_ORIGINAL",
      });
    return { status: "ok", results };
  },
  async read({ url }) {
    run.reads++;
    const key = Number(url.split("/").at(-1));
    const prefix = queries[key] + "。以下为独立的测试页面。";
    return {
      status: "ok",
      url,
      text:
        prefix +
        (key === 0 && run.scenario === "loop receipts" ? shuttle + "。" : "") +
        "湖岸步道随水面弯曲，树影映在水上，清晨可以看见水纹。".repeat(205).slice(0, run.length) +
        "。BODY_" +
        key +
        "。" +
        (key === 7 ? (run.scenario.startsWith("traffic") ? shuttle : quote) : ""),
    };
  },
};

// Match Intloom's npm acceptance harness. Every model request is intercepted in-process.
process.env.OPENAI_API_KEY = "offline-tools";
const kernel = await startServer({
  dataDir: join(root, "data"),
  modelOverrides: { default: { id: "openai/gpt-4o" } },
  web: { provider: web },
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  const body = await request.json();
  const response = run.script[run.rounds.length];
  const id = run.rounds.length + 1;
  assert.ok(response, "unexpected model round " + id);
  if (response.name)
    assert.ok(
      body.tools?.some((t) => t.name === response.name),
      response.name,
    );
  const item = response.name
    ? {
        type: "function_call",
        id: "fc_" + id,
        call_id: "call_" + id,
        name: response.name,
        arguments: JSON.stringify(response.args),
        status: "completed",
      }
    : {
        type: "message",
        role: "assistant",
        id: "msg_" + id,
        content: [{ type: "output_text", text: JSON.stringify(response), annotations: [] }],
      };
  run.rounds.push({ body, item });
  return Response.json({
    id: "resp_" + id,
    model: body.model,
    status: "completed",
    output: [item],
  });
};

const metrics = [];
try {
  const { loom } = await kernel.resolveLoom({ directory: build });
  async function replay(
    scenario,
    script,
    length,
    expected = "saved",
    request = prompt,
    answers = [],
  ) {
    run = { scenario, script, length, queries: [], reads: 0, rounds: [] };
    const began = performance.now();
    const { runId } = await kernel.startRun({
      loom,
      entryId: "main",
      workDir: root,
      input: { prompt: request },
    });
    for (const value of answers) {
      await assert.rejects(kernel.waitRun(runId), /Workflow is suspended/);
      const { workflow } = await kernel.getRun(runId);
      const answer = await kernel.submitAnswer(workflow.waitingFor, { status: "answered", value });
      assert.equal(answer.status, "accepted");
    }
    const result = await kernel.waitRun(runId);
    const ms = Math.round(performance.now() - began);
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result.execution));
    const { outcome } = await kernel.getRunOutcome(runId);
    assert.equal(outcome.value.data.status, expected, JSON.stringify(outcome.value.data));
    assert.equal(run.rounds.length, script.length);
    const model = run.rounds.map(({ body }) => JSON.stringify(body));
    assert.doesNotMatch(model.join(""), /NOT_AN_ORIGINAL/);
    if (!baseline) {
      assert.doesNotMatch(
        model.join(""),
        scenario === "loop receipts" ? /BODY_[1-6]/ : /BODY_[0-6]/,
      );
      assert.match(model[2], /overview 用来了解区域/);
      const tools = run.rounds[2].body.tools;
      for (const name of ["surveyTopics", "researchTrip", "openCandidates", "readEvidence"]) {
        const { parameters } = tools.find((t) => t.name === name);
        assert.deepEqual(parameters.required, Object.keys(parameters.properties));
        assert.doesNotMatch(JSON.stringify(parameters), /"type":"null"/);
      }
      for (const { body } of run.rounds) {
        for (const part of body.input) {
          if (part.type !== "function_call_output")
            assert.doesNotMatch(JSON.stringify(part), /BODY_/);
        }
      }
    }
    const calls = run.rounds.filter(({ item }) => item.type === "function_call");
    const counts = {
      scenario,
      length,
      ms,
      modelRequests: model.length,
      tools: calls.length,
      web: run.reads + run.queries.length,
    };
    console.log(JSON.stringify(counts));
    if (scenario === "loop receipts") {
      assert.equal(counts.web, 4);
      assert.match(model[4], /BODY_0/);
      assert.match(model[7], /deferred/);
      assert.match(model[7], /\bs1\b/);
      assert.match(outcome.value.data.issues.join(" "), /尚未核实/);
    }
    if (expected !== "saved") {
      assert.deepEqual(result.files, []);
      return;
    }
    if (scenario === "arithmetic question") {
      assert.equal(counts.web, 0);
      assert.equal(result.files.length, 1);
      const text = await readFile(result.files[0].path, "utf8");
      assert.match(text, /拍摄40分钟/);
      assert.doesNotMatch(
        text + outcome.value.summary + model.at(-1),
        /未进行网页检索|部分资料待确认/,
      );
      return;
    }
    if (scenario === "admission advice") {
      assert.equal(result.files.length, 1);
      const text = await readFile(result.files[0].path, "utf8");
      for (const copy of [model.at(-1), text]) {
        assert.match(copy, /核实凭证能否重复使用/);
        assert.doesNotMatch(copy, /确认凭证/);
      }
      return;
    }
    if (scenario === "unavailable question") {
      assert.equal(result.files.length, 1);
      assert.match(await readFile(result.files[0].path, "utf8"), /待核对.*未配置网页检索/);
      assert.match(outcome.value.summary, /部分资料待确认/);
      assert.match(model.at(-1), /未配置网页检索/);
      return;
    }
    assert.equal(result.files.length, 2);
    const guide = JSON.parse(
      await readFile(result.files.find((f) => f.path.endsWith("guide.json")).path, "utf8"),
    );
    assert.equal(guide.schemaVersion, 3);
    assert.deepEqual(guide.groups[0].selected, ["walk"]);
    assert.doesNotMatch(JSON.stringify(guide), /BODY_|"quote"|NOT_AN_ORIGINAL|expectation/);
    if (scenario === "traffic study") {
      assert.equal(counts.web, 3);
      assert.equal(guide.groups.length, 2);
      assert.match(guide.groups[0].advice, /离场至客栈还需预留 15 分钟/);
      assert.match(guide.groups[1].advice, /离场至车站还需预留 30 分钟/);
      assert.deepEqual(
        guide.sources.map((s) => s.id),
        ["s2"],
      );
      const { content } = run.rounds[7].body.input.find((part) => part.role === "user");
      const plan = JSON.parse(typeof content === "string" ? content : content[0].text);
      assert.deepEqual(
        plan.research.pages.map((p) => p.id),
        ["s1", "s2"],
      );
      assert.equal(plan.study.days[1].support[0].sourceId, "s2");
      assert.doesNotMatch(JSON.stringify(guide), /备查公告|内部调查|openChecks|resolves/);
      return;
    }
    if (scenario === "traffic restored reference") {
      assert.equal(counts.web, 2);
      assert.match(model[9], /引用前须在本轮/);
      assert.match(model[9], /说明返程/);
      assert.equal(guide.title, "青湾步道和返程");
      assert.deepEqual(
        guide.sources.map(({ id }) => id),
        ["s1"],
      );
      return;
    }
    if (scenario === "traffic" || scenario === "traffic deep check") {
      const deeper = scenario === "traffic deep check";
      const source = deeper ? "s3" : "s1";
      if (deeper) {
        const { content } = run.rounds[4].body.input.find((part) => part.role === "user");
        const plan = JSON.parse(typeof content === "string" ? content : content[0].text);
        assert.deepEqual(plan.brief.openChecks, [{ day: 1, condition: openShuttle }]);
        assert.equal(plan.brief.conditional, undefined);
        assert.equal(plan.research.requests, 4);
        assert.equal(guide.arrangements[0].transferMinutes, 10);
        assert.deepEqual(run.queries, [queries[0], queries[1], queries[7]]);
        assert.equal(run.reads, 3);
        assert.match(model[6], /BODY_7/);
        assert.match(model[8], /BODY_7/);
        assert.doesNotMatch(JSON.stringify(guide), /openChecks|resolves|末班未知/);
      }
      assert.equal(counts.web, deeper ? 6 : 2);
      assert.equal(guide.title, deeper ? draft.title : "青湾夜归");
      assert.ok(!("routes" in guide));
      assert.match(guide.groups[0].advice, /接驳回站/);
      assert.ok(guide.activities[0].facts[0].claim.includes(shuttle));
      assert.equal(guide.activities[0].facts[0].sourceId, source);
      assert.deepEqual(
        guide.sources.map((s) => s.id),
        [source],
      );
      const markdown = await readFile(
        result.files.find((f) => f.path.endsWith(".md")).path,
        "utf8",
      );
      assert.ok(markdown.includes(shuttle));
      assert.match(markdown, /https:\/\/example.org\/info\/7/);
      return;
    }
    if (scenario === "schedule repair") {
      assert.match(model[5], /schedule_visit_walking/);
      assert.match(model[6], /maxWalkingMinutes/);
      assert.match(model[6], /calculation/);
      assert.match(model[7], /单项步行负担超限/);
      assert.match(model[7], /移除|私人|隐私|凭证/);
      assert.match(model[8], /独立审稿人/);
      assert.equal(guide.arrangements[0].walkingMinutes, 10);
      return;
    }
    if (scenario === "unavailable") {
      assert.match(guide.gaps.join(" "), /未配置网页检索/);
      assert.deepEqual(guide.sources, []);
      assert.equal(counts.web, 1);
      return;
    }
    assert.deepEqual(run.queries, queries);
    assert.equal(run.reads, 8);
    assert.equal(guide.activities[0].facts[0].claim, quote);
    assert.deepEqual(
      guide.sources.map(({ id, url }) => [id, url]),
      [["s8", "https://example.org/info/7"]],
    );
    if (!baseline) {
      assert.match(model[6], /remaining.{1,4}4\b/);
      assert.match(model[7], /BODY_7/);
      assert.match(model[9], /totals/);
      assert.match(model[10], /BODY_7/);
      assert.match(model[11], /旅行指南编辑/);
    }
    if (scenario === "discarded edit") {
      assert.equal(guide.title, draft.title);
      assert.match(outcome.value.summary, /独立审核通过的原稿/);
      for (const file of result.files)
        assert.doesNotMatch(await readFile(file.path, "utf8"), /23:00|新增末班车/);
    }
    if (scenario === "retried edit") {
      assert.equal(guide.title, "青湾水岸摄影");
      assert.match(model[12], /整理稿更改了已审事实/);
      assert.doesNotMatch(model[12], /新增末班车/);
      assert.match(model[13], /approvedCopy/);
    }
    if (scenario === "edited") {
      assert.equal(guide.title, "青湾水岸摄影");
      assert.match(model[12], /approvedCopy/);
    }
    if (scenario === "matched") metrics.push({ ...counts, rounds: run.rounds });
  }
  for (const length of [120, 4800]) await replay("matched", success, length);
  if (!baseline && !process.env.TRIP_CAPTURE) {
    // The first offer was verified. A later iteration can reuse its page, but must
    // read it again. Rewording the overview neither drops the page nor refunds requests.
    const offer = { ...proposal, primary: shuttle, question: "想试试夜景吗？" };
    await replay(
      "loop receipts",
      [
        orient,
        brief,
        search(0, 1),
        firstPage,
        offer,
        { ...brief, overview: "青湾冬季" },
        search(2),
        offer,
      ],
      120,
      "needs_revision",
      prompt,
      ["还有别的玩法吗？"],
    );
    const span = structuredClone(draft);
    span.activities[0].facts[0].quote = "@span(。青湾东岸步道|||仅供步行通行)";
    await replay("source span", [...start, read, span, validate, read, approved, keep], 120);
    const missing = structuredClone(span);
    missing.activities[0].facts[0].quote = "@span(缺失起始位置|||仅供步行通行)";
    await replay("unread span", [...start, read, missing, span], 120, "needs_revision");
    await replay("skipped body", [...start, draft, draft], 120, "needs_revision");
    await replay(
      "skipped review read",
      [...start, read, draft, approved, read, draft, approved],
      120,
      "needs_revision",
    );
    const uncited = structuredClone(draft);
    uncited.activities[0].facts = [];
    // The only citation belongs to the return leg. Neither the author nor the
    // reviewer of an edited guide can rely on another draft's receipt.
    const startPoint = { start: "湖岸", end: "车站" };
    const transfer = {
      ...brief.needs[0],
      id: "return",
      task: "support",
      quote: "接驳回站",
      expectation: "接驳回站",
    };
    const byBus = {
      ...brief,
      mode: "area",
      anchors: { destination: "lake", transport: "return" },
      needs: [...brief.needs, transfer],
    };
    const leg = {
      kind: "shuttle",
      label: "接驳回站",
      departBy: "20:30",
      basis: "source",
      minMinutes: 15,
      maxMinutes: 30,
      condition: "提前到站，排队过长改打车",
      fact: { sourceId: "s1", claim: shuttle, quote: shuttle },
    };
    const byBusDraft = {
      ...uncited,
      routes: [{ ...startPoint, groupId: "shore", core: ["walk"], legs: [leg] }],
    };
    const transportReview = {
      ...approved,
      stress: {
        earlyReturn: "缩短拍摄",
        transportChange: "改打车并复查车程",
        removeOptions: "仍可拍摄",
      },
      checks: [
        ...approved.checks,
        { id: "return", outcome: "fulfilled", evidence: [{ target: "guide", quote: "接驳回站" }] },
      ],
    };
    const outline = [
      {
        ...startPoint,
        coreMinutes: 20,
        travelMinutes: 30,
        reserveMinutes: 0,
        condition: leg.condition,
      },
    ];
    const routePrompt = "青湾拍水面倒影，接驳回站，按区域安排。";
    const strictSearch = { name: "surveyTopics", args: search(7).args };
    const initial = [orient, byBus, { ...proposal, outline }, strictSearch];
    const editedRoute = [
      ...initial,
      firstPage,
      byBusDraft,
      firstPage,
      transportReview,
      { ...keep, title: "青湾夜归" },
    ];
    await replay(
      "traffic unread author",
      [...initial, byBusDraft, byBusDraft],
      120,
      "needs_revision",
      routePrompt,
    );
    await replay(
      "traffic unread edit",
      [...editedRoute, transportReview],
      120,
      "needs_revision",
      routePrompt,
    );
    await replay(
      "traffic",
      [...editedRoute, firstPage, transportReview],
      120,
      "saved",
      routePrompt,
    );
    // Repairs must read their own sources. Neither the original author nor
    // the first reviewer can grant a receipt to the technical correction.
    const missingReference = [
      ...initial,
      firstPage,
      byBusDraft,
      firstPage,
      { ...transportReview, issues: ["请说明返程"] },
      byBusDraft,
    ];
    const corrected = { ...byBusDraft, title: "青湾步道和返程" };
    await replay(
      "traffic repeat missing reference",
      [...missingReference, corrected],
      120,
      "needs_revision",
      routePrompt,
    );
    await replay(
      "traffic restored reference",
      [...missingReference, firstPage, corrected, firstPage, transportReview, keep],
      120,
      "saved",
      routePrompt,
    );
    // Follow an unread lead after discovery. A successful study must
    // refresh the index without lending its receipt to the author.
    const overnight = structuredClone(byBusDraft);
    overnight.arrangements.push({
      ...draft.arrangements[0],
      id: "morning",
      idea: "晨光下再试倒影",
    });
    overnight.groups.push({
      id: "home",
      title: "湖畔晨光",
      advice: "回站前拍水面",
      pool: ["morning"],
      selected: ["morning"],
    });
    overnight.routes = [
      {
        groupId: "shore",
        start: "湖岸",
        end: "客栈",
        legs: [
          {
            kind: "travel",
            label: "步行回客栈",
            minMinutes: 10,
            maxMinutes: 15,
            condition: "天黑前回房",
            basis: "estimate",
          },
        ],
      },
      {
        groupId: "home",
        start: "客栈",
        end: "车站",
        core: ["morning"],
        resolves: ["s2"],
        legs: [{ ...leg, fact: { ...leg.fact, sourceId: "s2" } }],
      },
    ];
    const readSecond = { name: "readEvidence", args: { ids: ["s2"] } };
    const approach = [
      orient,
      { ...byBus, mode: "day", dayCount: 2 },
      {
        ...proposal,
        outline: [
          { ...outline[0], end: "客栈" },
          { ...outline[0], start: "客栈", criticalUnknown: openShuttle },
        ],
      },
      strictSearch,
      { name: "openCandidates", args: { picks: ["h11"] } },
      readSecond,
      {
        days: [
          { day: 1, path: "湖岸至客栈", fallback: "天黑前离开", support: [] },
          {
            day: 2,
            path: "内部调查",
            fallback: "提前离开",
            support: [{ sourceId: "s2", scope: "末班公告" }],
          },
        ],
        unresolved: [],
      },
    ];
    const reviewBoth = structuredClone(transportReview);
    reviewBoth.checks[0].evidence.push({ target: "arrangement-morning", quote: "晨光下再试倒影" });
    const weekendPrompt = "青湾拍水面倒影，晚间步行回客栈，次日接驳回站，按两天安排。";
    await replay(
      "traffic study unread",
      [...approach, overnight, overnight],
      120,
      "needs_revision",
      weekendPrompt,
    );
    await replay(
      "traffic study",
      [...approach, readSecond, overnight, readSecond, reviewBoth, keep],
      120,
      "saved",
      weekendPrompt,
    );
    // Spend all four exploration requests before the proposal. Only a new
    // reference fetched during planning can resolve this group's last shuttle.
    const thirdPage = { name: "readEvidence", args: { ids: ["s3"] } };
    const resolved = structuredClone(byBusDraft);
    resolved.routes[0].legs[0].fact.sourceId = "s3";
    resolved.routes[0].resolves = ["s3"];
    resolved.arrangements[0].transferMinutes = "derive";
    resolved.routes[0].legs.unshift({
      kind: "buffer",
      label: "抵达缓冲",
      basis: "estimate",
      before: "walk",
      minMinutes: 5,
      maxMinutes: 10,
      condition: "迟到时缩短停留",
    });
    await replay(
      "traffic deep check",
      [
        orient,
        byBus,
        search(0, 1),
        { ...proposal, outline: [{ ...outline[0], criticalUnknown: openShuttle }] },
        search(7),
        thirdPage,
        resolved,
        thirdPage,
        transportReview,
        keep,
      ],
      120,
      "saved",
      routePrompt,
    );
    await replay("unavailable", [orient, brief, search(0), proposal, uncited, approved, keep], 120);
    await replay(
      "unverified offer",
      [
        orient,
        brief,
        search(0),
        { ...proposal, primary: "无需预约，票价30元", question: "接受吗？" },
      ],
      120,
      "needs_revision",
    );
    await replay(
      "brief conflict",
      [orient, brief, search(0), proposal, uncited, { ...approved, briefConflict: true }],
      120,
      "needs_revision",
    );
    const ask = { ...brief, request: "question", needs: [{ ...brief.needs[0], task: "answer" }] };
    const total = "可拍摄40分钟";
    await replay(
      "arithmetic question",
      [
        orient,
        ask,
        proposal,
        {
          decision: "question",
          title: "拍摄时长",
          conclusion: total,
          next: "按时收拾设备",
          options: [
            { name: "拍摄", tradeoff: total, condition: "总计60分钟减去准备20分钟", facts: [] },
          ],
        },
        {
          checks: [
            { id: need.id, outcome: "fulfilled", evidence: [{ target: "option-1", quote: total }] },
          ],
          issues: [],
        },
      ],
      120,
      "saved",
      "青湾拍水面倒影，有60分钟，去掉准备20分钟，还能拍多久？",
    );
    const answer = {
      decision: "question",
      title: "湖岸摄影",
      conclusion: "开放情况待核实",
      next: "出发前核对管理方公告",
      options: [{ name: "步道", tradeoff: "沿岸拍照", condition: "开放后再去", facts: [] }],
    };
    const checked = {
      checks: [
        { id: need.id, outcome: "gap", evidence: [{ target: "option-1", quote: "开放后再去" }] },
      ],
      issues: [],
    };
    await replay(
      "unavailable question",
      [orient, ask, proposal, search(2), answer, checked],
      120,
      "saved",
      "青湾拍水面倒影，湖岸步道开放吗？",
    );
    const admission = (condition) => ({
      ...answer,
      options: [{ ...answer.options[0], condition }],
    });
    const instruction = admission("请向主办方确认凭证能否重复使用。开放后再去。");
    await replay(
      "admission advice",
      [orient, ask, proposal, instruction, checked],
      120,
      "saved",
      "青湾拍水面倒影，湖岸步道再次入场前要核对什么？",
    );
    const privateAnswer = admission("确认凭证：DEMO1234。开放后再去。");
    await replay(
      "private confirmation",
      [orient, ask, proposal, privateAnswer, privateAnswer],
      120,
      "needs_revision",
      "青湾拍水面倒影，湖岸步道再次入场前要核对什么？",
    );
    const over = structuredClone(uncited);
    over.arrangements[0].walkingMinutes = 20;
    const invalidRepair = { ...uncited, title: "确认凭证：DEMO1234" };
    await replay(
      "repeated invalid repair",
      [
        orient,
        brief,
        proposal,
        uncited,
        { ...approved, issues: ["请补充走法"] },
        invalidRepair,
        invalidRepair,
      ],
      120,
      "needs_revision",
    );
    // Even a positive review cannot waive a hard limit. The corrected version is checked again.
    await replay(
      "schedule repair",
      [
        orient,
        { ...brief, limits: [{ maxWalkingMinutes: 15 }] },
        proposal,
        over,
        validate,
        approved,
        invalidRepair,
        uncited,
        approved,
        keep,
      ],
      120,
      "saved",
      prompt + "步行最多15分钟。",
    );
    const edited = [...success.slice(0, -1), { ...keep, title: "青湾水岸摄影" }];
    await replay("edited", [...edited, read, approved], 120);
    const invalid = { ...keep, title: "新增末班车 23:00" };
    const retry = [...success.slice(0, -1), invalid];
    await replay("retried edit", [...retry, edited.at(-1), read, approved], 120);
    await replay("discarded edit", [...retry, invalid], 120);
    await replay(
      "editor changed meaning",
      [...edited, read, { ...approved, issues: ["标题改变了地点"] }],
      120,
      "needs_revision",
    );
  }
  if (process.env.TRIP_CAPTURE) await writeFile(process.env.TRIP_CAPTURE, JSON.stringify(metrics));
} finally {
  globalThis.fetch = realFetch;
  await kernel.stop();
  await rm(root, { recursive: true, force: true });
}
