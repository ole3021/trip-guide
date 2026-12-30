import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const secret = "private-test-text";
const version = createHash("sha256").update(secret).digest("hex");
type Schedule = "skip" | "copy" | "fallback" | "mismatch";
function fixture(dir: string, saved: boolean, schedule?: Schedule) {
  const data = { status: saved ? "saved" : "needs_revision", version };
  mkdirSync(join(dir, "data"), { recursive: true });
  writeFileSync(
    join(dir, "result.json"),
    JSON.stringify({ runId: secret, status: "succeeded", data, text: secret }),
  );
  const db = new DatabaseSync(join(dir, "data", "system.sqlite"));
  try {
    db.exec(
      "CREATE TABLE executions(position INTEGER PRIMARY KEY,run_id TEXT,record TEXT); CREATE TABLE run_events(run_id TEXT,record TEXT)",
    );
    const event = (type: string, data: unknown) =>
      db.prepare("INSERT INTO run_events VALUES(?,?)").run(secret, JSON.stringify({ type, data }));
    function step(name: string, value: unknown) {
      const record = {
        stepPath: [{ name }],
        input: secret,
        completion: { result: { status: "succeeded" }, value },
      };
      db.prepare("INSERT INTO executions(run_id,record) VALUES(?,?)").run(
        secret,
        JSON.stringify(record),
      );
      event("execution", { action: "created" });
    }
    step("load", {});
    step("interpret", {});
    step("checkIntent", { issues: [] });
    if (schedule) {
      step("chooseSchedule", schedule !== "skip");
      if (schedule !== "skip") {
        step("scheduleDays", { days: [{}] });
        step("projectDays", { issues: schedule === "fallback" ? [secret] : [] });
      }
      step("plan", {
        written: schedule === "copy" || schedule === "mismatch" ? { copy: {} } : { draft: {} },
      });
      step("joinSchedule", { issues: schedule === "mismatch" ? [secret] : [] });
      if (schedule === "mismatch") {
        event("finished", { execution: { status: "succeeded" }, value: { data } });
        return;
      }
    } else step("plan", { draft: {} });
    step("review", { packet: "", issues: [secret, secret] });
    step("correctDraft", {});
    step("reviewCorrection", { packet: secret });
    step("examine", {});
    step("assessment", saved ? [] : [secret]);
    if (saved) {
      const root = "trip-guide-" + secret;
      mkdirSync(join(dir, "work", root), { recursive: true });
      writeFileSync(join(dir, "work", root, "guide.md"), secret);
      step("save", { data, items: [{ path: root + "/guide.md" }] });
    }
    event("finished", { execution: { status: "succeeded" }, value: { data } });
  } finally {
    db.close();
  }
}
function run(...dirs: string[]) {
  const out = execFileSync(process.execPath, ["evaluation/stages.mjs", ...dirs], {
    encoding: "utf8",
  });
  assert.ok(!out.includes(secret));
  return out
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
test("offline stage report distinguishes rejected drafts, retries, reviews and actual files", (t) => {
  mkdirSync(".local", { recursive: true });
  const root = mkdtempSync(".local/stages-");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const saved = join(root, "saved"),
    stopped = join(root, "stopped");
  fixture(saved, true);
  fixture(stopped, false);
  const db = join(stopped, "data", "system.sqlite");
  const before = readFileSync(db);
  const [a, b, missing] = run(saved, stopped, join(root, secret));
  assert.equal(a.files, "advice");
  assert.equal(a.stages.chooseSchedule.status, "not_applicable");
  assert.equal(a.firstRejected.stage, "initialValidation");
  assert.equal(a.stages.initialValidation.rejected, 1);
  assert.equal(a.stages.revision.status, "passed");
  assert.equal(a.finalBlock, null);
  assert.equal(b.workflow, "succeeded");
  assert.equal(b.files, "none");
  assert.equal(b.finalBlock.stage, "independentReview");
  assert.equal(b.stages.delivery.status, "not_entered");
  assert.equal(missing.stages.delivery.status, "unknown");
  assert.deepEqual(readFileSync(db), before);
  assert.deepEqual(readdirSync(join(stopped, "data")), ["system.sqlite"]);
  writeFileSync(join(saved, "work", "trip-guide-" + secret, "guide.md"), "changed");
  const [changed] = run(saved);
  assert.equal(changed.files, "missing_or_changed");
  assert.equal(changed.finalBlock.stage, "delivery");
  const truncated = new DatabaseSync(db);
  truncated.exec("DELETE FROM executions WHERE position=4");
  truncated.close();
  assert.equal(run(stopped)[0].stages.initialValidation.status, "unknown");
});

test("schedule projection, opt-out, fallback and failed join are distinct", (t) => {
  mkdirSync(".local", { recursive: true });
  const root = mkdtempSync(".local/stages-");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dirs = (["skip", "copy", "fallback", "mismatch"] as const).map((schedule) => {
    const dir = join(root, schedule);
    fixture(dir, schedule !== "mismatch", schedule);
    return dir;
  });
  const [skip, copy, fallback, mismatch] = run(...dirs);
  assert.equal(skip.stages.chooseSchedule.needed, false);
  assert.equal(skip.stages.scheduleDays.status, "not_entered");
  assert.equal(skip.stages.joinSchedule.used, false);
  assert.equal(copy.stages.chooseSchedule.needed, true);
  assert.equal(copy.stages.projectDays.status, "passed");
  assert.equal(copy.stages.joinSchedule.used, true);
  assert.equal(fallback.firstRejected.stage, "projectDays");
  assert.equal(fallback.stages.joinSchedule.used, false);
  assert.equal(fallback.finalBlock, null);
  assert.equal(mismatch.finalBlock.stage, "joinSchedule");
  assert.equal(mismatch.stages.initialValidation.status, "not_entered");
});
