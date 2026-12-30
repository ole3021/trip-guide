import assert from "node:assert/strict";
import { discovery } from "./discovery.mjs";
import { onlineCheck } from "./online.mjs";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const build = resolve(process.argv[2] ?? "dist");
const { guideSchema } = await import(pathToFileURL(join(build, "src/contract.js")));
const { renderGuide } = await import(pathToFileURL(join(build, "src/deliver.js")));
const root = await mkdtemp(join(tmpdir(), "trip-guide-"));
const work = join(root, "work");
const file = join(root, "notes.md");
await mkdir(work);
await writeFile(
  file,
  "想在杭州拍一段水边的倒影，不设日期。\n订单号 PRIVATE-123\nBooking reference is PRIVATE-456\nPassport No. PRIVATE-789",
);
const catalog = join(root, "LOCAL-ONLY.places.json");
await writeFile(
  catalog,
  JSON.stringify({
    city: "杭州",
    region: "mainland",
    points: [
      {
        name: "测试拍照点",
        kind: "landmark",
        WGS84: {
          lat: 30,
          lon: 120,
          attribution: "LOCAL-ONLY",
          license: "test",
          url: "https://example.org/test",
        },
      },
    ],
  }),
);
const replies = [];
const requests = [];
const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  if (req.url === "/api/trips") {
    res.writeHead(503, { "Retry-After": "60" });
    return res.end();
  }
  requests.push(body);
  const reply = replies.shift();
  res.writeHead(reply ? 200 : 400, { "content-type": "application/json" });
  res.end(
    JSON.stringify({
      model: "offline",
      status: "completed",
      output: [
        { type: "message", content: [{ type: "output_text", text: JSON.stringify(reply) }] },
      ],
    }),
  );
});
server.listen(0, "127.0.0.1");
await once(server, "listening");

async function cli(...args) {
  const result = await promisify(execFile)(
    "intloom",
    [...args, "--json", "--data-dir", join(root, "data")],
    {
      env: { PATH: process.env.PATH, HOME: root, TMPDIR: root },
      timeout: 45000,
    },
  ).catch((err) => {
    if (err.code !== 3) throw new Error(err.stdout ?? err.message, { cause: err });
    return err;
  });
  const value = JSON.parse(result.stdout);
  const output = value.result?.outcome;
  const data = output?.files?.find((file) => file.path.endsWith("/guide.json"));
  if (data) {
    // Exercise only the two files available to the reader, including after a resumed Run.
    const guide = guideSchema.parse(JSON.parse(await readFile(data.path, "utf8")));
    assert.equal(guide.version, output.value.data.version);
    const text = output.files.find((file) => file.path.endsWith("/guide.md"));
    assert.equal(renderGuide(guide), await readFile(text.path, "utf8"));
  }
  return value;
}

try {
  const run = (...args) => cli("run", build, "--work-dir", work, "--entry", ...args);
  const sample = (await run("sample")).result.outcome;
  assert.equal(sample.status.reason, "completed");
  assert.equal(sample.files.length, 2);
  assert.equal(requests.length, 0);
  const json = await readFile(sample.files.find((f) => f.path.endsWith(".json")).path, "utf8");
  assert.deepEqual(
    JSON.parse(json).groups.map((group) => group.pool.length),
    [2, 5, 2],
  );
  const historical = JSON.parse(json);
  assert.match(historical.arrangements.find((a) => a.id === "night").pending, /是否开航/);
  assert.deepEqual(historical.arrangements.find((a) => a.id === "listen").alternatives, [
    "exhibit",
    "tea",
  ]);
  assert.deepEqual(historical.arrangements.find((a) => a.id === "afternoon").alternatives, ["tea"]);
  assert.doesNotMatch(JSON.stringify(historical.activities), /黄金印/);
  assert.doesNotMatch(json, /"quote"|"trigger"|"when"/);
  const next = (await run("sample")).result.outcome;
  assert.notEqual(next.runId, sample.runId);
  assert.equal(await readFile(next.files.find((f) => f.path.endsWith(".json")).path, "utf8"), json);

  const manage = async (prompt) => {
    const { outcome } = (await run("preferences", "--prompt", prompt)).result;
    assert.equal(outcome.status.reason, "completed");
    assert.deepEqual(outcome.files, []);
    return outcome.value.data;
  };
  assert.deepEqual(await manage("show"), { enabled: false, preferences: [] });
  assert.equal((await manage("enable")).enabled, true);
  assert.equal(requests.length, 0);
  const provider = "openai_compatible";
  await cli(
    "provider",
    "add",
    provider,
    "--id",
    "local",
    "--protocol",
    "responses",
    "--auth-method",
    "none",
    "--base-url",
    "http://127.0.0.1:" + server.address().port + "/v1",
    "--model",
    "offline",
  );
  await cli("config", "model", "default", provider, "local", "offline");

  const draft = {
    title: "桥下的倒影",
    intro: "沿岸找光",
    preparation: [],
    places: [
      {
        id: "lake",
        name: "测试拍照点",
        area: "湖边",
        location: "看岸边标志",
        point: { lat: 0, lon: 0 },
      },
    ],
    activities: [
      {
        id: "photo",
        placeId: "lake",
        name: "拍倒影",
        summary: "在水边等船掠过一段倒影。",
        features: ["photography", "scenery"],
        why: "雨后看水纹",
        how: "在岸边公共空间等船过",
        notes: [{ label: "取景", body: "只拍水面" }],
        facts: [],
        risks: [],
        check: "下雨就跳过",
      },
    ],
    arrangements: [
      {
        id: "walk",
        activityId: "photo",
        idea: "拍一张空镜",
        durationMinutes: 30,
        walkingMinutes: 5,
        transferMinutes: 0,
      },
    ],
    groups: [{ id: "west", title: "湖岸", advice: "任选", pool: ["walk"], selected: ["walk"] }],
  };
  const intent = (quote, origin = "prompt") => [
    {
      id: "photo",
      actor: "本人",
      task: "experience",
      decision: "confirmed",
      origin,
      quote,
      expectation: "拍摄湖面倒影",
    },
  ];
  const indexed = (quote, id = "photo") => [{ id, quote, open: false }];
  const location = { region: "杭州", anchors: { destination: "photo", transport: null } };
  const unchanged = { activities: [], groups: [] };
  const approved = {
    checks: [
      {
        id: "photo",
        outcome: "fulfilled",
        evidence: [{ target: "arrangement-walk", quote: "在岸边公共空间等船过" }],
      },
    ],
    issues: [],
  };
  for (const scenario of ["file", "prompt", "rejected", "booking"]) {
    const interactive = scenario === "file";
    const orient = {
      requests: indexed(interactive ? "杭州拍一段水边的倒影" : "杭州水边"),
    };
    const brief = {
      purpose: "拍水面",
      ...location,
      request: "guide",
      needs: interactive ? intent("杭州拍一段水边的倒影", "notes") : intent("杭州水边"),
      flexible: "独自散步",
      mode: "free",
      dates: [],
      fixed: [],
      limits: [],
      overview: "杭州展览",
      focus: ["杭州西湖开放", "杭州运河公园开放"],
    };
    const invented = {
      ...brief,
      fixed: [{ id: "tickets", name: "游船", reserved: true, evidence: "游船已订" }],
    };
    if (scenario === "booking") {
      replies.push(orient, invented, invented);
      const rejected = await run("main", "--prompt", "想去杭州水边走走，考虑游船");
      assert.equal(rejected.result.outcome.value.data.status, "needs_revision");
      assert.match(rejected.result.outcome.value.data.issues.join(" "), /原输入/);
      assert.deepEqual(rejected.result.outcome.files, []);
      continue;
    }
    replies.push(orient);
    if (scenario === "prompt") replies.push(invented);
    if (interactive)
      replies.push(brief, {
        conflict: null,
        primary: "倒影为主",
        comparisons: ["沿岸街景"],
        question: "保留水边摄影吗？",
      });
    replies.push(brief, {
      conflict: null,
      primary: "在公开步道看倒影",
      comparisons: [],
      ...(interactive ? { question: "需要另付费坐船吗？" } : {}),
    });
    if (interactive)
      replies.push(
        { ...brief, flexible: "只走路，不乘船" },
        { conflict: null, primary: "沿岸步行", comparisons: [] },
      );
    if (interactive)
      replies.push({ ...draft, groups: [{ ...draft.groups[0], selected: ["broken"] }] });
    if (scenario === "rejected") {
      const invalid = { ...draft, title: "保证有票" };
      replies.push(invalid, invalid);
    } else replies.push(draft, approved, unchanged);

    const start = await run(
      "main",
      ...(interactive ? ["--file", file, "--file", catalog] : ["--prompt", "杭州水边随拍"]),
    );
    let result = start.result;
    if (interactive) {
      const { questions } = (await cli("state", start.runId, "--questions")).result.snapshot.state;
      assert.equal(questions.length, 1);
      await cli("kernel", "stop");
      await cli("answer", questions[0].questionId, "--text", "保留拍摄，不安排时间");
      await cli("wait", start.runId);
      const pending = (await cli("state", start.runId)).result.snapshot.state.questions;
      assert.equal(pending.length, 1);
      await cli("answer", pending[0].questionId, "--text", "只走路，不乘船");
      result = (await cli("wait", start.runId)).result;
    }
    assert.equal(result.reason, "completed", JSON.stringify(result));
    if (scenario === "rejected") {
      assert.equal(result.outcome.value.data.status, "needs_revision");
      assert.deepEqual(result.outcome.files, []);
      assert.match(result.outcome.value.data.issues.join(" "), /余票/);
      assert.equal(replies.length, 0);
      continue;
    }
    assert.equal(result.outcome.value.data.status, "saved");
    assert.equal(result.outcome.files.length, 2);
    const guide = JSON.parse(
      await readFile(result.outcome.files.find((f) => f.path.endsWith(".json")).path, "utf8"),
    );
    assert.equal(guide.example, false);
    assert.equal(guide.schemaVersion, 3);
    assert.equal(guide.places[0].point?.coordinates.WGS84.lat, interactive ? 30 : undefined);
    if (interactive) {
      const point = guide.places[0].point;
      assert.equal(point.preferredSystem, "GCJ02");
      assert.equal(point.coordinates.GCJ02.derived.from, "WGS84");
      assert.equal(point.coordinates.GCJ02.lon, 120.0046604);
      assert.equal(point.coordinates.GCJ02.attribution, "LOCAL-ONLY");
    }
    assert.ok(!requests.some((body) => body.includes("LOCAL-ONLY")));
    assert.equal(guide.mode, "free");
    assert.equal(guide.activities[0].summary, draft.activities[0].summary);
    assert.deepEqual(guide.activities[0].features, ["photography", "scenery"]);
    assert.equal(guide.sources.length, 0);
    assert.match(guide.gaps.join(" "), /未进行网页检索/);
    assert.equal(replies.length, 0);
    console.log("Completed", start.runId, interactive ? "file, question and repair" : "prompt");
  }
  assert.equal(requests.length, 26);
  assert.ok(requests[0].includes("想在杭州拍一段"));
  assert.ok(requests[3].includes("保留拍摄"));
  assert.ok(requests[7].includes("只走路，不乘船"));
  assert.ok(requests[8].includes("首选重复或跨组"));
  for (const i of [7, 8, 9]) {
    assert.match(requests[i], /倒影为主/);
    assert.match(requests[i], /沿岸街景/);
    assert.match(requests[i], /需要另付费坐船吗/);
    assert.match(requests[i], /只走路，不乘船/);
  }
  assert.doesNotMatch(requests[9], /首选重复或跨组/);
  assert.match(requests[9], /拍摄湖面倒影/);
  assert.match(requests[10], /旅行指南编辑/);
  assert.ok(requests.every((body) => !/PRIVATE-(?:123|456|789)/.test(body)));
  assert.deepEqual((await manage("show")).preferences, []);
  const photoRun = async (prompt) => {
    const start = requests.length;
    replies.push(
      {
        requests: indexed("摄影"),
      },
      {
        purpose: "水边摄影",
        ...location,
        request: "guide",
        needs: intent("摄影"),
        flexible: "湖边散步",
        mode: "free",
        dates: [],
        fixed: [],
        limits: [],
        overview: "杭州时令",
        focus: ["西湖摄影", "杭州运河开放"],
      },
      { conflict: null, primary: "沿湖走", comparisons: [] },
      draft,
      approved,
      unchanged,
    );
    const { outcome } = (await run("main", "--prompt", prompt)).result;
    assert.equal(outcome.value.data.status, "saved");
    for (const { path } of outcome.files)
      assert.doesNotMatch(
        await readFile(path, "utf8"),
        /个人偏好|摄影机位 取景限制|explicit|marker|PRIVATE/,
      );
    assert.equal(replies.length, 0);
    assert.equal(requests.length - start, 6);
    return requests.slice(start);
  };
  await photoRun("以后摄影都优先讲机位。去杭州。订单号 PRIVATE");
  const learned = (await manage("show")).preferences;
  assert.deepEqual(
    learned.map(({ key, basis }) => [key, basis]),
    [["framing", "explicit"]],
  );
  assert.equal((await run("sample")).result.outcome.files.length, 2);
  assert.deepEqual((await manage("show")).preferences, learned);
  const used = await photoRun("杭州湖边摄影");
  assert.deepEqual(
    used.map((s) => s.includes("摄影机位 取景限制")),
    [false, false, true, true, false, false],
  );
  assert.ok(used.every((s) => !/explicit|用户画像|marker|PRIVATE/.test(s)));
  const skipped = await photoRun("/private 杭州湖边摄影。以后喝茶优先安静。");
  assert.ok(skipped.every((s) => !s.includes("摄影机位 取景限制")));
  assert.deepEqual((await manage("show")).preferences, learned);
  assert.equal((await manage("replace framing quiet")).preferences[0].key, "quiet");
  assert.deepEqual((await manage("forget quiet")).preferences, []);
  assert.equal((await manage("disable")).enabled, false);
  assert.deepEqual(await manage("clear"), { enabled: false, preferences: [] });
  assert.equal(requests.length, 44);
  replies.push(
    {
      requests: indexed("青湾步道和老街只做比较", "compare"),
    },
    {
      purpose: "只要比较",
      needs: [
        {
          id: "compare",
          actor: "本人",
          task: "answer",
          decision: "confirmed",
          origin: "prompt",
          quote: "青湾步道和老街只做比较",
          expectation: "比较步道与老街",
        },
        {
          id: "stay",
          actor: "本人",
          task: "background",
          decision: "background",
          origin: "prompt",
          quote: "酒店已经订好了",
          expectation: "不用推荐",
        },
      ],
      flexible: "走法",
      region: "青湾",
      anchors: { destination: null, transport: null },
      request: "comparison",
      mode: "area",
      dates: [],
      fixed: [],
      limits: [],
      overview: "青湾",
      focus: ["青湾步道", "青湾老街"],
    },
    { conflict: null, primary: "步道适合散步", comparisons: ["老街可沿途休息"] },
    {
      decision: "comparison",
      title: "两种走法",
      conclusion: "先看想走多久",
      options: [
        { name: "老街", tradeoff: "容易停留", condition: "不赶时间", facts: [] },
        { name: "步道", tradeoff: "走得更远", condition: "体力充足", facts: [] },
      ],
      next: "行前确认通行情况",
    },
  );
  replies.push({
    checks: [
      {
        id: "compare",
        outcome: "fulfilled",
        evidence: [
          { target: "option-1", quote: "容易停留" },
          { target: "option-2", quote: "走得更远" },
        ],
      },
      { id: "stay", outcome: "respected", evidence: [] },
    ],
    issues: [],
  });
  const compared = (await run("main", "--prompt", "酒店已经订好了。青湾步道和老街只做比较")).result
    .outcome;
  assert.equal(compared.value.data.status, "saved");
  assert.equal(compared.files.length, 1);
  assert.match(await readFile(compared.files[0].path, "utf8"), /老街.*步道/s);
  assert.doesNotMatch(await readFile(compared.files[0].path, "utf8"), /酒店|needs|evidence/);
  assert.equal(requests.length, 49);
  for (const pass of [true, false]) {
    const start = requests.length;
    const reject = { checks: [], issues: ["缺少明确的倒影体验，内部检查"] };
    replies.push(
      {
        requests: indexed("拍倒影"),
      },
      {
        purpose: "拍倒影",
        flexible: "无",
        ...location,
        request: "guide",
        mode: "free",
        dates: [],
        fixed: [],
        limits: [],
        needs: intent("拍倒影"),
        overview: "杭州时令",
        focus: ["杭州水面", "湖岸开放"],
      },
      { conflict: null, primary: "在岸边看倒影", comparisons: [] },
      { ...draft, activities: [{ ...draft.activities[0], how: "随便走走" }] },
      reject,
      draft,
      pass ? approved : reject,
      ...(pass ? [unchanged] : []),
    );
    const { outcome } = (await run("main", "--prompt", "杭州水边拍倒影，不用再问")).result;
    assert.equal(outcome.value.data.status, pass ? "saved" : "needs_revision");
    assert.equal(outcome.files.length, pass ? 2 : 0);
    assert.equal(requests.length - start, pass ? 8 : 7);
    assert.match(requests[start + 5], /缺少明确的倒影体验/);
    assert.doesNotMatch(requests[start + 6], /缺少明确的倒影体验|随便走走/);
    assert.doesNotMatch(JSON.stringify(outcome.value), /内部检查/);
    for (const file of outcome.files)
      assert.doesNotMatch(
        await readFile(file.path, "utf8"),
        /内部检查|不用再问|evidence|expectation/,
      );
  }
  assert.equal(requests.length, 64);
  // The planner can refine one choice without replacing the other. A reviewer
  // cannot accept the old draft by omitting the second assignment from its report.
  const open = [
    {
      ...intent("水边摄影")[0],
      decision: "unresolved",
      choice: { question: "想拍什么？", options: ["倒影", "行人"] },
    },
    {
      ...intent("晚餐")[0],
      id: "meal",
      expectation: "选用餐方式",
      decision: "unresolved",
      choice: { question: "偏向哪类晚餐？", options: ["小吃", "家常菜"] },
    },
  ];
  const both = {
    needs: open,
    ...location,
    purpose: "湖边摄影和晚餐",
    request: "guide",
    flexible: "不排时间",
    mode: "free",
    dates: [],
    fixed: [],
    limits: [],
    overview: "湖边",
    focus: ["湖岸风光", "晚餐选择"],
  };
  const selected = [
    ...intent("1A", "turn-1"),
    { ...intent("2B", "turn-1")[0], id: "meal", expectation: "家常菜晚餐" },
  ];
  const full = structuredClone(draft);
  full.activities.push({
    ...draft.activities[0],
    id: "food",
    name: "家常菜晚餐",
    summary: "晚饭坐下来慢慢吃。",
    why: "收镜后歇脚",
    how: "选一道时蔬配清蒸鱼",
    features: ["food"],
    notes: [{ label: "口味", body: "酱汁另放" }],
  });
  full.arrangements.push({
    ...draft.arrangements[0],
    id: "eat",
    activityId: "food",
    idea: "在湖边吃家常菜",
  });
  full.groups[0].pool.push("eat");
  full.groups[0].selected.push("eat");
  replies.push(
    {
      requests: open.map(({ id, quote }) => ({ id, quote, open: true })),
    },
    both,
    {
      conflict: null,
      primary: "湖边散步",
      comparisons: [],
      choices: [{ need: "photo", question: "选什么画面？", options: ["A. 拍倒影", "B. 拍行人"] }],
    },
    { ...both, needs: selected.slice(0, 1) },
    { ...both, needs: selected },
    { conflict: null, primary: "水边倒影和家常菜", comparisons: [] },
    { ...draft, groups: [{ ...draft.groups[0], selected: ["broken"] }] },
    draft,
    approved,
    full,
    {
      checks: [
        ...approved.checks,
        {
          id: "meal",
          outcome: "fulfilled",
          evidence: [{ target: "arrangement-eat", quote: "选一道时蔬配清蒸鱼" }],
        },
      ],
      issues: [],
    },
    unchanged,
  );
  const multiple = await run("main", "--prompt", "杭州水边摄影和晚餐");
  const pending = (await cli("state", multiple.runId)).result.snapshot.state.questions;
  assert.equal(pending.length, 1);
  assert.match(pending[0].question.context, /1A · 拍倒影/);
  assert.match(pending[0].question.context, /2B · 家常菜/);
  await cli("answer", pending[0].questionId, "--text", "1A 和 2B");
  const result = (await cli("wait", multiple.runId)).result.outcome;
  assert.equal(result.value.data.status, "saved", JSON.stringify(result.value));
  const guide = JSON.parse(
    await readFile(result.files.find((f) => f.path.endsWith(".json")).path, "utf8"),
  );
  assert.deepEqual(guide.groups[0].selected, ["walk", "eat"]);
  assert.match(requests[68], /meal.*仍需保留/);
  assert.match(requests[71], /首选重复或跨组/);
  assert.doesNotMatch(requests[72], /broken/);
  assert.doesNotMatch(requests[73], /broken/);
  assert.match(requests[73], /meal.*需要逐项复核|需求与复核条目数量不符/);
  assert.doesNotMatch(JSON.stringify(guide), /1A 和 2B|expectation|requests|reviewer|origin/);
  assert.equal(replies.length, 0);
  assert.equal(requests.length, 76);

  // Only the outstanding choice is asked again. Withdrawing it leaves the other one intact.
  replies.push(
    {
      requests: open.map(({ id, quote }) => ({ id, quote, open: true })),
    },
    both,
    { conflict: null, primary: "走到湖边", comparisons: [] },
    { ...both, needs: [selected[0], open[1]] },
    { conflict: null, primary: "湖边用餐", comparisons: [] },
    {
      ...both,
      purpose: "水边拍倒影",
      focus: ["湖面倒影", "湖岸开放"],
      needs: [
        selected[0],
        {
          ...selected[1],
          task: "excluded",
          decision: "excluded",
          origin: "turn-2",
          quote: "晚餐我自理",
          expectation: "不安排用餐",
        },
      ],
    },
    { conflict: null, primary: "水边拍倒影", comparisons: [] },
    draft,
    {
      checks: [...approved.checks, { id: "meal", outcome: "respected", evidence: [] }],
      issues: [],
    },
    unchanged,
  );
  const partial = await run("main", "--prompt", "杭州水边摄影和晚餐");
  const questions = async () => (await cli("state", partial.runId)).result.snapshot.state.questions;
  await cli("answer", (await questions())[0].questionId, "--text", "先选1A");
  await cli("wait", partial.runId);
  const more = await questions();
  assert.equal(more.length, 1);
  assert.match(more[0].question.context, /家常菜/);
  assert.doesNotMatch(more[0].question.context, /拍什么|倒影/);
  await cli("answer", more[0].questionId, "--text", "晚餐我自理");
  const limited = (await cli("wait", partial.runId)).result.outcome;
  assert.equal(limited.value.data.status, "saved", JSON.stringify(limited.value));
  assert.match(requests.at(-2), /晚餐我自理/);
  assert.match(requests.at(-2), /先选1A/);
  for (const { path } of limited.files)
    assert.doesNotMatch(await readFile(path, "utf8"), /家常菜|晚餐我自理/);
  assert.equal(replies.length, 0);
  assert.equal(requests.length, 86);
  // Two visits can share an activity without sharing a date or a time slot.
  const weekend = structuredClone(draft);
  const condition = "开放范围确认后再去栈桥";
  weekend.arrangements.push(
    { ...draft.arrangements[0], id: "again", idea: "在另一段岸边找不同角度" },
    { ...draft.arrangements[0], id: "pier", idea: "沿栈桥拍水纹", pending: condition },
  );
  weekend.groups.push({
    id: "east",
    title: "东岸",
    advice: "可以自由挑选",
    pool: ["again", "pier"],
    selected: ["again"],
    unordered: false,
  });
  const walk = {
    ...intent("步行")[0],
    id: "travel",
    task: "constraint",
    decision: "constraint",
    expectation: "仅步行",
  };
  const dayLocation = { region: "杭州", anchors: { destination: "photo", transport: "travel" } };
  const outline = ["西岸", "东岸"].map((start) => ({
    start,
    end: "出口",
    coreMinutes: 30,
    travelMinutes: 10,
    reserveMinutes: 0,
    condition: "预留步行离场",
  }));
  weekend.routes = weekend.groups.map(({ id }, i) => ({
    groupId: id,
    start: outline[i].start,
    end: "出口",
    legs: [
      {
        kind: "travel",
        label: "步行至出口",
        basis: "estimate",
        minMinutes: 5,
        maxMinutes: 10,
        walkingMinutes: 10,
        condition: "沿岸离场",
      },
    ],
  }));
  const stress = {
    earlyReturn: "缩短拍摄",
    transportChange: "只在岸边步行",
    removeOptions: "不影响拍摄",
  };
  const travel = { id: "travel", outcome: "respected", evidence: [] };
  replies.push(
    {
      requests: indexed("两天水边摄影"),
    },
    {
      ...both,
      ...dayLocation,
      needs: [...intent("两天水边摄影"), walk],
      purpose: "连续两天在湖边拍水面倒影",
      mode: "day",
      dayCount: 2,
      limits: [{ maxMinutes: 45 }],
    },
    { conflict: null, primary: "两天分别拍不同的岸线", comparisons: [], outline },
    draft,
    weekend,
    {
      stress,
      checks: [
        travel,
        {
          id: "photo",
          outcome: "fulfilled",
          evidence: weekend.arrangements.map(({ id }) => ({
            target: "arrangement-" + id,
            quote: "在岸边公共空间等船过",
          })),
        },
      ],
      issues: [],
    },
    unchanged,
  );
  const verifyPublication = await onlineCheck(run, cli, server.address().port);
  const undated = (
    await run(
      "main",
      "--prompt",
      "两天水边摄影，仅步行，日期未定，每天最多45分钟，按天列出，不用再问。",
    )
  ).result.outcome;
  assert.equal(undated.value.data.status, "saved", JSON.stringify(undated.value));
  const days = JSON.parse(
    await readFile(undated.files.find((file) => file.path.endsWith(".json")).path, "utf8"),
  );
  await verifyPublication(undated, limited);
  assert.equal(days.mode, "day");
  assert.equal(days.groups.length, 2);
  assert.ok(days.groups.every((g) => !g.date));
  assert.equal(days.arrangements.find((a) => a.id === "pier").pending, condition);
  assert.deepEqual(
    days.arrangements.map((a) => a.activityId),
    ["photo", "photo", "photo"],
  );
  assert.equal(days.activities.length, 1);
  assert.equal(replies.length, 0);
  assert.equal(requests.length, 93);
  // The same place on two days does not make a reservation transferable.
  const evidence = "第二天已约湖边摄影课，上午9点入场";
  const requestsForTrip = [...indexed("两天水边摄影"), ...indexed(evidence, "class")];
  const booked = {
    ...both,
    ...dayLocation,
    mode: "day",
    dayCount: 2,
    purpose: "第一天自行拍摄，第二天保留摄影课",
    needs: [
      ...intent("两天水边摄影"),
      walk,
      { ...intent(evidence)[0], id: "class", task: "fixed", fixedId: "ticket" },
    ],
    fixed: [
      { id: "ticket", name: "湖边摄影课", evidence, day: 2, reserved: true, entryTime: "09:00" },
    ],
  };
  const lesson = structuredClone(weekend);
  lesson.activities.push({
    ...draft.activities[0],
    id: "lesson",
    name: "湖边摄影课",
    summary: "在指导下练习拍水纹",
    how: "提前与老师确认集合位置",
  });
  Object.assign(lesson.arrangements[1], {
    activityId: "lesson",
    fixedId: "ticket",
    idea: "练习水纹构图",
  });
  replies.push(
    {
      requests: requestsForTrip,
    },
    { ...booked, fixed: [{ ...booked.fixed[0], day: 1 }] },
    booked,
    { conflict: null, primary: "第一天自由拍摄，第二天跟老师练习", comparisons: [], outline },
    lesson,
    {
      stress,
      checks: [
        travel,
        {
          ...approved.checks[0],
          evidence: [
            ...approved.checks[0].evidence,
            { target: "arrangement-pier", quote: "在岸边公共空间等船过" },
          ],
        },
        {
          id: "class",
          outcome: "fulfilled",
          evidence: [{ target: "arrangement-again", quote: "湖边摄影课" }],
        },
      ],
      issues: [],
    },
    unchanged,
  );
  const corrected = (await run("main", "--prompt", "两天水边摄影，仅步行，" + evidence)).result
    .outcome;
  assert.equal(corrected.value.data.status, "saved", JSON.stringify(corrected.value));
  assert.match(requests[95], /第几天/);
  const retained = JSON.parse(
    await readFile(corrected.files.find((f) => f.path.endsWith(".json")).path, "utf8"),
  );
  assert.deepEqual(retained.groups[1].selected, ["again"]);
  assert.equal(retained.groups[1].date, undefined);
  assert.equal(retained.arrangements[0].booking, undefined);
  assert.equal(retained.arrangements[1].entryTime, "09:00");
  assert.equal(retained.arrangements[1].booking.basis, "user");
  assert.equal(replies.length, 0);
  assert.equal(requests.length, 100);
  await discovery({
    run,
    cli,
    replies,
    requests,
    draft,
    approved,
    unchanged,
    manage,
    port: server.address().port,
  });
  console.log(
    "Verified three sample Runs, nineteen main Runs, preference controls and " +
      requests.length +
      " scripted replies.",
  );
} finally {
  server.close();
  await cli("kernel", "stop");
  await rm(root, { recursive: true, force: true });
}
