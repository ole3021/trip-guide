// Offline diagnostics for completed pairs.mjs consultations. One JSON row per
// argument in input order. Never print paths, run IDs, step payloads or errors.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const scheduleSteps = ["chooseSchedule", "scheduleDays", "projectDays", "joinSchedule"];
const names = [
  "intent",
  "routeStudy",
  ...scheduleSteps,
  "initialValidation",
  "revision",
  "independentReview",
  "editing",
  "delivery",
];
const allowed = (value, options) => (options.includes(value) ? value : "unknown");
const read = (path) => readFileSync(path, "utf8");
const digest = (text) => createHash("sha256").update(text).digest("hex");

function trace(dir, { runId, status, data }) {
  if (typeof runId !== "string" || !/^[a-zA-Z0-9_-]+$/.test(runId)) return {};
  const file = join(dir, "data", "system.sqlite");
  // immutable avoids creating even SQLite's -shm file. Refuse uncheckpointed runs.
  if (!existsSync(file) || ["-wal", "-journal"].some((suffix) => existsSync(file + suffix)))
    return {};
  const db = new DatabaseSync(pathToFileURL(file).href + "?immutable=1", { readOnly: true });
  try {
    const events = db
      .prepare(
        `SELECT
      json_extract(record,'$.stepPath[#-1].name') AS step,
      json_extract(record,'$.completion.result.status') AS status,
      record -> '$.completion.value' AS data
      FROM executions WHERE run_id = ? ORDER BY position`,
      )
      .all(runId)
      .map(({ step, status, data }) => ({
        step,
        status,
        value: data === null ? null : JSON.parse(data),
      }));
    // Only a matching final receipt and a complete execution log can prove
    // other stages were skipped. A truncated export leaves those stages unknown.
    const receipt = db
      .prepare(
        `SELECT
      COUNT(*) FILTER (WHERE json_extract(record,'$.type')='execution' AND json_extract(record,'$.data.action')='created') AS expected,
      COUNT(*) FILTER (WHERE json_extract(record,'$.type')='finished' AND
        json_extract(record,'$.data.execution.status')=? AND json_extract(record,'$.data.value.data.status')=?) AS matched
      FROM run_events WHERE run_id=?`,
      )
      .get(status ?? null, data?.status ?? null, runId);
    return {
      events,
      complete:
        receipt.matched === 1 && receipt.expected === events.length && status === "succeeded",
    };
  } finally {
    db.close();
  }
}

// A saved decision has Markdown only. An itinerary also has a versioned JSON
// file. Check the actual workspace, not the evaluator's top-level JSON copy.
function verifyFiles(dir, result, save) {
  if (save?.data?.status === "needs_revision") return "none";
  if (
    result.status !== "succeeded" ||
    result.data?.status !== "saved" ||
    save?.data?.status !== "saved" ||
    !Array.isArray(save.items) ||
    !save.data.version ||
    result.data.version !== save.data.version
  )
    return "unknown";
  const folder = "trip-guide-" + result.runId;
  const root = join(dir, "work", folder);
  const has = (name) => save.items.some((item) => item.path === folder + "/" + name);
  try {
    if (
      !lstatSync(root).isDirectory() ||
      !has("guide.md") ||
      !lstatSync(join(root, "guide.md")).isFile()
    )
      return "missing_or_changed";
    const markdown = read(join(root, "guide.md"));
    if (!markdown.trim() || markdown !== result.text) return "missing_or_changed";
    if (save.items.length === 1 && digest(markdown) === save.data.version) return "advice";
    const json = join(root, "guide.json");
    if (save.items.length === 2 && has("guide.json") && lstatSync(json).isFile()) {
      const { version, ...guide } = JSON.parse(read(json));
      if (version === save.data.version && digest(JSON.stringify(guide)) === version)
        return "guide";
    }
  } catch {
    /* Missing, unreadable, or invalid files cannot establish delivery. */
  }
  return "missing_or_changed";
}

function assess(dir) {
  const stages = Object.fromEntries(
    names.map((name) => [name, { entered: null, rejected: null, status: "unknown" }]),
  );
  const row = {
    arm: "unknown",
    index: null,
    workflow: "unknown",
    application: "unknown",
    files: "unknown",
    firstRejected: "unknown",
    finalBlock: "unknown",
    stages,
  };
  let result, events, complete;
  try {
    result = JSON.parse(read(join(dir, "result.json")));
    row.arm = allowed(result.arm, ["candidate", "previous", "agent"]);
    if (/^[0-9]{1,4}$/.test(String(result.index))) row.index = Number(result.index);
    row.workflow = allowed(result.status, ["succeeded", "failed", "cancelled", "error"]);
    row.application = allowed(result.data?.status, ["saved", "needs_revision"]);
    ({ events, complete } = trace(dir, result));
  } catch {
    return row;
  }
  if (!events?.length || !complete) return row;

  // Count actual attempts, not the number of issues or successive copies of
  // the same rejection in advance/hints. Only known gates can establish a pass.
  for (const stage of Object.values(stages))
    Object.assign(stage, { entered: 0, rejected: 0, status: "not_entered" });
  row.firstRejected = null;
  if (events.some((e) => e.step === "consider")) stages.routeStudy.status = "not_applicable";
  // The previous workflow and earlier candidate plans returned draft directly.
  // If a newer run stops before the choice we cannot infer its workflow version.
  const plan = events.find((e) => e.step === "plan")?.value;
  if (
    !events.some((e) => scheduleSteps.includes(e.step)) &&
    (plan?.draft || stages.routeStudy.status === "not_applicable")
  ) {
    for (const name of scheduleSteps) stages[name].status = "not_applicable";
  }
  let last;
  function start(name) {
    const stage = stages[name];
    stage.entered = (stage.entered ?? 0) + 1;
    stage.rejected ??= 0;
    stage.status = "unknown";
    last = name;
  }
  function gate(name, pass, step) {
    const stage = stages[name];
    if (!stage.entered) {
      stage.entered = null;
      pass = undefined;
    }
    stage.status = pass === undefined ? "unknown" : pass ? "passed" : "rejected";
    last = name;
    if (pass === false) {
      stage.rejected = (stage.rejected ?? 0) + 1;
      row.firstRejected ??= { stage: name, step };
    }
  }
  let conflict = false;
  for (const { step, status, value } of events) {
    const v = status === "succeeded" ? value : null;
    const issues = Array.isArray(v) ? v : v?.issues;
    const clean = Array.isArray(issues) ? issues.length === 0 : undefined;
    const packet = typeof v?.packet === "string" ? Boolean(v.packet) : undefined;
    switch (step) {
      case "interpret":
      case "correctIntent":
      case "revise":
      case "correctRevision":
        start("intent");
        break;
      case "checkIntent":
      case "checkCorrection":
      case "checkOffer":
      case "checkRevision":
      case "checkRevisedIntent":
        gate("intent", clean, step);
        break;
      case "studyRoute":
        start("routeStudy");
        if (Array.isArray(v?.unresolved)) stages.routeStudy.unresolved = v.unresolved.length;
        break;
      case "refreshResearch":
        // Passing here means the study and evidence refresh completed. There
        // is no route feasibility verdict, even when unresolved is zero.
        gate(
          "routeStudy",
          stages.routeStudy.unresolved !== undefined && Array.isArray(v?.pages) ? true : undefined,
          step,
        );
        break;
      case "chooseSchedule":
        start(step);
        stages[step].needed = typeof v === "boolean" ? v : null;
        gate(step, typeof v === "boolean" ? true : undefined, step);
        break;
      case "scheduleDays":
        start(step);
        gate(step, Array.isArray(v?.days) && v.days.length ? true : undefined, step);
        break;
      case "projectDays":
        // A failed trial allows the writer to supply a new, complete draft.
        start(step);
        gate(step, clean, step);
        break;
      case "joinSchedule":
        start(step);
        gate(step, clean, step);
        // A successful join of a whole draft need not use the projected days.
        stages[step].used =
          plan?.written?.draft || clean === false
            ? false
            : plan?.written?.copy && clean && stages.projectDays.status === "passed"
              ? true
              : null;
        break;
      case "review":
        start("initialValidation");
        gate("initialValidation", packet, step);
        break;
      case "correctDraft":
      case "correctChanges":
      case "repair":
      case "correctRepair":
      case "reconcile":
      case "rewriteWording":
        start("revision");
        break;
      case "checkDraft":
      case "reviewCorrection":
      case "reviewRepair":
      case "checkRepair":
      case "admitRepair":
      case "checkedConnections":
      case "verifyWording":
        gate("revision", packet, step);
        break;
      case "examine":
      case "examineRepair":
      case "examineConnections":
      case "examineEdition":
        start("independentReview");
        conflict = v?.briefConflict === true;
        break;
      case "assessment":
      case "reassessment":
      case "closeReview":
      case "finalAcceptance":
        gate("independentReview", conflict ? false : clean, step);
        break;
      case "guide":
      case "correctEdition":
        start("editing");
        break;
      case "edit":
      case "retryEdit":
        gate("editing", clean, step);
        break;
      case "checkEdition":
        gate("editing", packet, step);
        break;
      case "save":
        start("delivery");
        row.files = verifyFiles(dir, result, v);
        gate(
          "delivery",
          row.files === "unknown" ? undefined : ["guide", "advice"].includes(row.files),
          step,
        );
        break;
      default:
        continue;
    }
    // Only expose names matched by the switch; never copy arbitrary DB strings.
    if (last) stages[last].lastStep = step;
  }
  if (row.application === "needs_revision" && stages.delivery.status === "not_entered")
    row.files = "none";
  if (stages.delivery.status === "passed") row.finalBlock = null;
  else if (last && stages[last].status === "rejected")
    row.finalBlock = { stage: last, step: stages[last].lastStep };
  if (row.application === "saved" && !stages.delivery.entered)
    Object.assign(stages.delivery, { status: "unknown", entered: null, rejected: null });
  return row;
}

if (!process.argv[2]) {
  console.error("Usage: node evaluation/stages.mjs CONSULTATION_DIR [...]");
  process.exitCode = 2;
}
for (const [index, dir] of process.argv.slice(2).entries())
  console.log(JSON.stringify({ argument: index + 1, ...assess(dir) }));
