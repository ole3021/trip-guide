import { globSync } from "node:fs";
import { join } from "node:path";
import { run } from "node:test";
import { dot } from "node:test/reporters";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));

const stages = {
  brief: ["brief", "commitments", "decisions", "need-scope"],
  research: ["attribution", "gazetteer", "research", "research-tools", "source-spans", "wikidata"],
  route: [
    "budgets",
    "conditional-windows",
    "daylight",
    "decision-timing",
    "driving",
    "gate",
    "route",
    "schedule-stage",
    "timeline",
    "times",
    "windows",
  ],
  writing: [
    "advice-language",
    "edition",
    "editorial",
    "planning-route",
    "planning-steps",
    "revision",
    "time-language",
  ],
  review: ["experience", "quality", "stages", "validation"],
  delivery: ["choices", "guide", "handoff", "reader", "release"],
};

const names = Object.keys(stages);
const files = (stage) => stages[stage].map((name) => join("test", `${name}.test.ts`));

// Match the default test command even when rerunning just one stage.
function checkCoverage() {
  const remaining = new Set(globSync("test/*.test.ts"));
  const owners = new Map();
  for (const stage of names) {
    for (const file of files(stage)) {
      if (owners.has(file))
        throw new Error(`${file} assigned twice: ${owners.get(file)}, ${stage}`);
      if (!remaining.delete(file)) throw new Error(`Missing test in ${stage}: ${file}`);
      owners.set(file, stage);
    }
  }
  if (remaining.size) throw new Error(`Unassigned tests: ${[...remaining].join(", ")}`);
}

async function runStage(stage) {
  const selected = files(stage);
  console.log(`\n${stage} (${selected.length} files)`);
  const stream = run({ files: selected });
  let summary;
  stream.on("test:summary", (result) => {
    if (!result.file) summary = result;
  });
  stream.on("test:stderr", ({ message }) => process.stderr.write(message));
  for await (const chunk of stream.compose(dot)) process.stdout.write(chunk);
  if (!summary) throw new Error(`No test summary for ${stage}`);
  const { passed, failed, cancelled, skipped, todo } = summary.counts;
  if (!summary.success) process.exitCode = 1;
  return `${summary.success ? "PASS" : "FAIL"} ${stage}: ${passed} passed, ${failed} failed, ${cancelled} cancelled, ${skipped} skipped, ${todo} todo`;
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--help") {
  console.log("Usage: node scripts/test-stages.mjs [--list | stage ...]");
  console.log(`Default: run all stages (${names.join(", ")}).`);
} else {
  checkCoverage();
  if (args.length === 1 && args[0] === "--list") {
    for (const stage of names) console.log(`${stage}: ${files(stage).join(" ")}`);
  } else {
    for (const stage of args) {
      if (!names.includes(stage))
        throw new Error(`Unknown stage "${stage}". Choose: ${names.join(", ")}`);
    }
    const results = [];
    for (const stage of names) {
      if (!args.length || args.includes(stage)) results.push(await runStage(stage));
    }
    console.log("\nStage summary");
    console.log(results.join("\n"));
  }
}
