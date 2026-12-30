import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const readText = (name) => readFileSync(join(root, name), "utf8");
const read = (name) => JSON.parse(readText(name));
const cases = read("cases.json");
const orders = read("orders.json");
const rubric = read("rubric.json");
const threads = new Set();
const calls = { model: 0, user: 0, judge: 0 };
const check = (name, index, scenario) => {
  const history = [];
  const seen = read(name + "/calls.json");
  for (const [i, call] of seen.entries()) {
    const file = name + "/" + String(i + 1).padStart(2, "0") + "-" + call.role;
    assert.ok(call.ok, file);
    assert.deepEqual(call.external, [], file);
    const events = readText(file + ".jsonl")
      .trim()
      .split("\n")
      .map(JSON.parse);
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
console.log({ completed, uniqueThreads: threads.size, calls });
if (completed !== cases.length * 4 && !process.argv.includes("--partial"))
  throw Error("incomplete runs");
