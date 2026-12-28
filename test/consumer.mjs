import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Resolve the browser bundle outside the project's dependency tree.
const dir = await mkdtemp(join(tmpdir(), "trip-reader-"));
const reader = join(dir, "reader.mjs");
let api;
try {
  await copyFile(new URL("../.local/handoff/reader.mjs", import.meta.url), reader);
  api = await import(pathToFileURL(reader));
} finally {
  await rm(dir, { recursive: true, force: true });
}
const { choicesFor, guideSchema } = api;
const raw = JSON.parse(await readFile(new URL("../.local/handoff/guide.json", import.meta.url)));
const guide = guideSchema.parse(raw);
assert.deepEqual(guide, raw);
const group = guide.groups[1];
const edited = ["tea", "exhibit", "visit"];
for (const forId of ["listen", "afternoon"]) {
  assert.deepEqual(choicesFor(guide, group, { forId, feature: "tea", selected: [] }), [
    { id: "tea", selected: false },
  ]);
  assert.deepEqual(choicesFor(guide, group, { forId, feature: "tea", selected: edited }), [
    { id: "tea", selected: true },
  ]);
}
assert.deepEqual(choicesFor(guide, group, { feature: "exhibition", selected: edited }), [
  { id: "visit", selected: true },
  { id: "exhibit", selected: true },
]);
assert.deepEqual(edited, ["tea", "exhibit", "visit"]);
assert.deepEqual(guide, raw);
const pending = structuredClone(raw);
pending.arrangements.find((row) => row.id === "exhibit").pending = "确认展厅开放后再考虑";
assert.equal(guideSchema.safeParse(pending).success, false);
pending.arrangements.find((row) => row.id === "listen").alternatives = ["tea"];
assert.equal(guideSchema.safeParse(pending).success, true);
raw.groups[1].pool.push("missing");
assert.equal(guideSchema.safeParse(raw).success, false);
console.log("Isolated browser bundle verified shared choices, pending items and invalid links.");
