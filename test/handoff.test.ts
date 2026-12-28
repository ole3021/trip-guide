import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assemble, renderGuide } from "../src/deliver.ts";
import { guideSchema } from "../src/contract.ts";
import { suzhou } from "../src/suzhou.ts";
import { checkGuide } from "../src/validate.ts";

test("a reader accepts the exported contract, not unpublished evidence or incidental fields", () => {
  const guide = assemble(suzhou, true);
  assert.deepEqual(guideSchema.parse(guide), guide);
  assert.equal(guideSchema.safeParse({ ...guide, progress: [] }).success, false);
  assert.equal(guideSchema.safeParse({ ...guide, sources: suzhou.research.pages }).success, false);
  assert.equal(guideSchema.safeParse({ ...guide, activities: suzhou.draft.activities }).success, false);
  assert.deepEqual(
    guide.groups.map((g) => g.pool.length),
    [2, 5, 2],
  );
  assert.deepEqual(
    guide.places.map((p) => p.point?.precision),
    [undefined, "area", "area", "area", "area"],
  );
  assert.equal(guide.places[2]!.point!.system, "WGS84");
  assert.equal(
    renderGuide(guide),
    readFileSync(new URL("../examples/suzhou.md", import.meta.url), "utf8"),
  );
});

test("an unordered day can keep a booking without inventing a schedule", () => {
  const copy = structuredClone(suzhou);
  const sat = copy.draft.groups[1]!;
  sat.unordered = true;
  for (const row of copy.draft.arrangements) if (sat.pool.includes(row.id)) delete row.suggested;
  assert.deepEqual(checkGuide(copy), []);
  const text = renderGuide(assemble(copy, true)).split("## 2026-06-06")[1]!.split("## 2026-06-07")[0]!;
  assert.match(text, /自由挑选/);
  assert.doesNotMatch(text, / → |建议 \d\d:/);
  assert.match(text, /模拟预约 09:00–10:00/);
  assert.match(text, /公告场次 13:30–15:30/);
});

test("the initial recommendation cannot be empty or schedule less than the visit needs", () => {
  const copy = structuredClone(suzhou);
  const fixed = copy.draft.arrangements[2]!;
  fixed.durationMinutes = 155;
  assert.match(checkGuide(copy).join(" "), /时长/);
  fixed.durationMinutes = 95;
  copy.brief.fixed = [];
  delete fixed.fixedId;
  for (const item of copy.draft.arrangements) delete item.alternative;
  for (const group of copy.draft.groups) group.selected = [];
  assert.match(checkGuide(copy).join(" "), /首选/);
});

test("a same-year announcement for another month or with different dates cannot support this visit", () => {
  const copy = structuredClone(suzhou);
  const source = copy.research.pages.find((p) => p.id === "show")!;
  const fact = copy.draft.activities.find((a) => a.id === "story")!.facts[0]!;
  source.text = source.text.replaceAll("6月", "7月");
  fact.quote = fact.quote.replaceAll("6月", "7月");
  assert.match(checkGuide(copy).join(" "), /场次/);
});

test("on a timed day, a stop without a start time must still fit before a fixed session", () => {
  const copy = structuredClone(suzhou);
  const museum = copy.draft.arrangements[2]!;
  delete museum.suggested;
  assert.deepEqual(checkGuide(copy), []);
  museum.durationMinutes = 220;
  assert.match(checkGuide(copy).join(" "), /时间冲突/);
});

test("a second excerpt of the same dated announcement can carry the price", () => {
  const copy = structuredClone(suzhou);
  const show = copy.draft.activities.find((a) => a.id === "story")!;
  show.facts.push({
    sourceId: "show",
    kind: "announced",
    claim: "普通票 10 元",
    quote: "普通票10，状元桌20",
  });
  assert.deepEqual(checkGuide(copy), []);
  show.facts.at(-1)!.sourceId = "museum";
  assert.match(checkGuide(copy).join(" "), /依据缺失/);
});
