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
  summary: "水边拍照",
  scenes: [],
  firstChoice: "沿岸步行",
  tradeoff: "避开风浪",
};
const brief = {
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
const proposal = { primary: "沿岸拍水纹", comparisons: [], experience: [queries[6]] };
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
      evidence: [{ target: "arrangement-walk", quote: "拍倒影" }],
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
const validate = { name: "validateTrip", args: {} };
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
    return { status: "ok", results: [{ url, title: query, snippet: "NOT_AN_ORIGINAL" }] };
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
        "湖岸步道随水面弯曲，树影映在水上，清晨可以看见水纹。".repeat(205).slice(0, run.length) +
        "。BODY_" +
        key +
        "。" +
        (key === 7 ? quote : ""),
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
  async function replay(scenario, script, length, expected = "saved", request = prompt) {
    run = { scenario, script, length, queries: [], reads: 0, rounds: [] };
    const began = performance.now();
    const { runId } = await kernel.startRun({
      loom,
      entryId: "main",
      workDir: root,
      input: { prompt: request },
    });
    const result = await kernel.waitRun(runId);
    const ms = Math.round(performance.now() - began);
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result.execution));
    const { outcome } = await kernel.getRunOutcome(runId);
    assert.equal(outcome.value.data.status, expected, JSON.stringify(outcome.value.data));
    assert.equal(run.rounds.length, script.length);
    const model = run.rounds.map(({ body }) => JSON.stringify(body));
    assert.doesNotMatch(model.join(""), /NOT_AN_ORIGINAL/);
    if (!baseline) {
      assert.doesNotMatch(model.join(""), /BODY_[0-6]/);
      assert.match(model[2], /overview 用来了解区域/);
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
    if (expected !== "saved") {
      assert.deepEqual(result.files, []);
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
    if (scenario === "schedule repair") {
      assert.match(model[5], /schedule_visit_walking/);
      assert.match(model[6], /maxWalkingMinutes/);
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
    if (scenario === "edited") {
      assert.equal(guide.title, "青湾水岸摄影");
      assert.match(model[12], /approvedCopy/);
    }
    if (scenario === "matched") metrics.push({ ...counts, rounds: run.rounds });
  }
  for (const length of [120, 4800]) await replay("matched", success, length);
  if (!baseline && !process.env.TRIP_CAPTURE) {
    await replay("skipped body", [...start, draft, draft], 120, "needs_revision");
    await replay(
      "skipped review read",
      [...start, read, draft, approved, read, draft, approved],
      120,
      "needs_revision",
    );
    const uncited = structuredClone(draft);
    uncited.activities[0].facts = [];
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
    const over = structuredClone(uncited);
    over.arrangements[0].walkingMinutes = 20;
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
