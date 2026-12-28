import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { choicesFor, guideSchema } from "../.local/handoff/reader.mjs";

const raw = JSON.parse(await readFile(new URL("../.local/handoff/guide.json", import.meta.url)));
const guide = guideSchema.parse(raw);
assert.deepEqual(guide, raw);
const group = guide.groups[1];
for (const forId of ["listen", "afternoon"]) {
  assert.deepEqual(choicesFor(guide, group, { forId, feature: "tea", selected: [] }), [
    { id: "tea", selected: false },
  ]);
}
assert.deepEqual(guide, raw);
raw.groups[1].pool.push("missing");
assert.equal(guideSchema.safeParse(raw).success, false);
console.log("Browser-target reader accepted the file and rejected a broken reference.");
