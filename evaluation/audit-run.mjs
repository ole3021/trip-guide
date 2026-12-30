import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const root = dirname(fileURLToPath(import.meta.url));
const readText = (name) => readFileSync(join(root, name), "utf8");
const read = (name) => JSON.parse(readText(name));
const cases = read("cases.json");
const orders = read("orders.json");
const rubric = read("rubric.json");
const threads = new Set();
const calls = { model: 0, user: 0, judge: 0 };
const live = process.argv.includes("--live");
const queueFlag = process.argv.indexOf("--queue");
const queue = queueFlag < 0 ? undefined : process.argv[queueFlag + 1];
if (queueFlag >= 0 && (!live || !queue || queue.startsWith("--")))
  throw Error("Use --live --queue DIR to cross-check original requests and replies");
const requests = new Set();
const runs = new Set();
const network = [];

// Compare actual model inputs with this run's prompts and original page bodies.
// Receiving a successful read at the provider does not mean a model saw it.
function checkLive(name, index, result, prompts) {
  const { start, end, arm } = result;
  const from = Date.parse(start),
    to = Date.parse(end);
  assert.ok(
    from <= to && prompts.length && prompts.length <= 48 && result.history.length <= 6,
    name,
  );
  assert.equal(name, arm + "-" + result.index);
  const received = [];
  if (arm === "agent") {
    const initial =
      "原始输入" +
      cases[index].prompt +
      "。今天" +
      start.slice(0, 10) +
      "。过往问答[]。本次咨询检索记录";
    assert.ok(
      prompts[0].endsWith(initial + JSON.stringify({ remaining: 20, research: [], pages: [] })),
      name + " expected the original prompt, empty history and an unused web budget",
    );
    for (const text of prompts) {
      const log = JSON.parse(text.split("。本次咨询检索记录").at(-1));
      received.push(...log.pages.filter((p) => p.status === "ok"));
    }
  } else {
    assert.ok(result.runId && !runs.has(result.runId), name);
    runs.add(result.runId);
    for (const [i, text] of prompts.entries()) {
      const { input } = JSON.parse(text.split("\n").at(-1));
      if (!i) {
        assert.deepEqual(
          input.map((row) => row.role),
          ["system", "user"],
          name,
        );
        const [{ text: raw }] = input[1].content;
        const { today } = JSON.parse(raw);
        assert.ok(from <= Date.parse(today) && Date.parse(today) <= to, name);
        assert.deepEqual(input[1].content, [{ type: "input_text", text: raw }], name);
        assert.deepEqual(JSON.parse(raw), { today, prompt: cases[index].prompt, notes: [] }, name);
      }
      for (const entry of input) {
        if (entry.type !== "function_call_output" || !entry.output.startsWith("{")) continue;
        const { pages = [] } = JSON.parse(entry.output);
        received.push(...pages.filter((p) => p.text));
      }
    }
  }

  const events = existsSync(join(root, name, "web.json")) ? read(name + "/web.json") : [];
  assert.equal(result.webRequests, events.length, name);
  assert.ok(events.length <= 20, name + " exceeded the web budget");
  const hits = new Set();
  const originals = [];
  let last = from,
    searches = 0,
    timeouts = 0;
  for (const { id, type, started, elapsed, input, result: reply } of events) {
    assert.match(id, /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu, name);
    assert.ok(!requests.has(id), name + " reused request " + id);
    requests.add(id);
    assert.ok(Number.isSafeInteger(started) && started >= last, id);
    assert.ok(Number.isSafeInteger(elapsed) && elapsed >= 0, id);
    last = started + elapsed;
    assert.ok(last <= to, id);
    const timeout = reply.status === "timed_out";
    if (timeout) timeouts++;
    if (queue) {
      const base = join(queue, id);
      const request = JSON.parse(readFileSync(base + ".done", "utf8"));
      assert.deepEqual(request, { id, type, started, input }, id);
      // A late answer in the queue was unavailable to the running advisor.
      if (!timeout)
        assert.ok(
          isDeepStrictEqual(JSON.parse(readFileSync(base + ".reply", "utf8")), reply),
          id + " queue reply mismatch",
        );
    }
    if (type === "search") {
      searches++;
      assert.ok(input.query.trim() && input.query.length <= 160, id);
      assert.ok(Number.isInteger(input.limit) && input.limit > 0 && input.limit <= 5, id);
      if (reply.status !== "ok") continue;
      assert.ok(Array.isArray(reply.results) && reply.results.length <= input.limit, id);
      for (const item of reply.results) hits.add(item.url);
    } else {
      assert.equal(type, "read", id);
      assert.ok(
        input.url && hits.has(input.url),
        id + " URL not in this advisor's earlier searches",
      );
      assert.ok(
        Number.isInteger(input.maxChars) && input.maxChars > 0 && input.maxChars <= 5500,
        id,
      );
      if (reply.status !== "ok") continue;
      assert.ok(reply.url && reply.text.trim() && reply.text.length <= input.maxChars, id);
      originals.push(reply);
    }
  }
  const seen = new Set();
  for (const { text, url } of received) {
    const page = originals.find((p) => p.url === url && p.text === text);
    assert.ok(page, name + " received a page outside its own reads");
    seen.add(page);
  }
  // The photography scenario is the only one requiring external sources.
  if (index === 0)
    assert.ok(
      searches && hits.size && originals.length && seen.size,
      name + " lacks a search, read or delivery of page text to the advisor",
    );
  else assert.equal(events.length, 0, name);
  network.push({
    name,
    searches,
    reads: events.length - searches,
    originals: originals.length,
    seen: seen.size,
    timeouts,
  });
}

const check = (name, index, scenario) => {
  const history = [];
  const prompts = [];
  const seen = read(name + "/calls.json");
  if (live && name.startsWith("judge"))
    assert.deepEqual(
      seen.map((call) => call.role),
      ["judge"],
      name,
    );
  for (const [i, call] of seen.entries()) {
    const file = name + "/" + String(i + 1).padStart(2, "0") + "-" + call.role;
    assert.ok(call.ok, file);
    assert.deepEqual(call.external, [], file);
    const events = readText(file + ".jsonl")
      .trim()
      .split("\n")
      .map(JSON.parse);
    if (live) {
      assert.ok(!call.replayed, file);
      assert.ok(
        events.every(
          (e) => !e.item || ["agent_message", "reasoning", "plan"].includes(e.item.type),
        ),
        file,
      );
    }
    const sessions = events.filter((e) => e.type === "thread.started");
    assert.equal(sessions.length, 1, file);
    const id = sessions[0].thread_id;
    assert.ok(id && !threads.has(id), file);
    threads.add(id);
    const final = events.filter((e) => e.type === "turn.completed");
    assert.equal(final.length, 1, file);
    assert.deepEqual(call.usage, final[0].usage, file);
    const answer = readText(file + ".out").trim();
    assert.equal(
      answer,
      events.findLast((e) => e.item?.type === "agent_message").item.text.trim(),
      file,
    );
    const prompt = readText(file + ".txt");
    if (call.role === "model") {
      if (live) prompts.push(prompt);
      assert.ok(!prompt.includes(scenario.hidden) && !prompt.includes(scenario.criterion), file);
      assert.ok(!prompt.includes("隐藏规则："), file);
      if (index === 0 && i === 0) assert.ok(!/篁岭|江西|望仙谷|婺女洲|景德镇/u.test(prompt), file);
    } else if (call.role === "user") {
      assert.ok(prompt.includes(scenario.hidden) && !prompt.includes(scenario.criterion), file);
      assert.ok(prompt.includes("过往问答" + JSON.stringify(history) + "。本轮问题"), file);
      history.push({ q: prompt.split("。本轮问题").at(-1), answer });
    } else {
      assert.equal(call.role, "judge", file);
      const entries = orders[index].map((arm, i) => {
        const { history, text } = read(arm + "-" + index + "/result.json");
        return { id: String.fromCharCode(65 + i), dialogue: history, finalText: text || null };
      });
      assert.deepEqual(JSON.parse(prompt.split("\n").at(-1)), { rubric, scenario, entries }, file);
      assert.deepEqual(
        read(name + "/scores.json"),
        JSON.parse(answer.replace(/^```json\s*|\s*```$/gu, "")),
        file,
      );
    }
    calls[call.role]++;
  }
  if (!name.startsWith("judge")) {
    const result = read(name + "/result.json");
    if (live) {
      assert.equal(seen[0].role, "model", name);
      checkLive(name, index, result, prompts);
    }
    assert.equal(result.prompt, scenario.prompt, name);
    assert.deepEqual(result.history, history, name);
    assert.equal(result.model, seen.filter((c) => c.role === "model").length, name);
    if (name.startsWith("agent")) {
      assert.equal(
        result.text,
        readText(name + "/" + String(seen.length).padStart(2, "0") + "-model.out")
          .trim()
          .replace(/^```(?:markdown)?\s*|\s*```$/gu, ""),
        name,
      );
    } else if (result.data) {
      const run = read(name + "/run-" + history.length + ".json");
      const files = run.files ?? [];
      const md = files.find((f) => f.path.endsWith(".md"));
      assert.equal(result.text, md ? readFileSync(md.path, "utf8") : "", name);
      const guide = files.find((f) => f.path.endsWith("guide.json"));
      if (guide)
        assert.deepEqual(
          read(name + "/guide.json"),
          JSON.parse(readFileSync(guide.path, "utf8")),
          name,
        );
    }
  }
};
let completed = 0;
for (const [index, scenario] of cases.entries()) {
  for (const arm of ["agent", "previous", "candidate", "judge"]) {
    const name = arm + "-" + index;
    if (!existsSync(join(root, name, arm === "judge" ? "scores.json" : "result.json"))) continue;
    check(name, index, scenario);
    completed++;
  }
}
if (live) {
  console.table(network);
  console.log({ uniqueRuns: runs.size, uniqueRequests: requests.size, queueChecked: !!queue });
}
console.log({ completed, uniqueThreads: threads.size, calls });
if (completed !== cases.length * 4 && !process.argv.includes("--partial"))
  throw Error("incomplete runs");
