import test from "node:test";
import assert from "node:assert/strict";
import { editGuide, editionSchema } from "../src/edition.ts";
import { auditInput, auditIssues } from "../src/audit.ts";
import { unreadSources } from "../src/review.ts";
import { suzhou } from "./fixtures/suzhou.ts";
import { validationReport } from "../src/validation.ts";
import type { EditorialReview } from "../src/contract.ts";

const { draft } = suzhou;
const keep = { activities: [], groups: [] };
test("Guide can edit wording by ID but cannot replace a route, reference or commitment", () => {
  const { id, facts } = draft.activities[0]!;
  const edited = editGuide(draft, {
    activities: [{ id, summary: "沿水走，到桥边再看倒影。" }],
    groups: [{ id: draft.groups[0]!.id, title: "沿河散步" }],
  })!;
  assert.equal(edited.activities[0]!.summary, "沿水走，到桥边再看倒影。");
  assert.equal(edited.activities[0]!.facts, facts);
  assert.deepEqual(edited.groups[0]!.selected, draft.groups[0]!.selected);
  assert.deepEqual(edited.arrangements, draft.arrangements);
  assert.deepEqual(edited.places, draft.places);
  for (const patch of [
    { arrangements: [] },
    { groups: [{ id: "first", selected: [] }] },
    { activities: [{ id, facts: [] }] },
    { activities: [{ id, placeId: "another" }] },
  ])
    assert.equal(editionSchema.safeParse({ ...keep, ...patch }).success, false);
  assert.equal(editGuide(draft, { ...keep, activities: [{ id }, { id }] }), undefined);
  assert.equal(editGuide(draft, { ...keep, groups: [{ id: "unknown" }] }), undefined);
  for (const summary of [
    "全年每天 08:00 开门，19:00 闭馆。",
    "免费免预约",
    "只需提前预约",
    "每人30元",
  ]) {
    assert.equal(editGuide(draft, { ...keep, activities: [{ id, summary }] }), undefined);
  }
});

test("Review reads every used ID, including a separate announcement, and checks the projected booking scope", () => {
  const review = structuredClone(suzhou);
  const fixed = review.brief.fixed[0]!;
  fixed.evidence = "只有我已约苏博本馆 09:00–10:00";
  review.brief.needs = [
    {
      id: "museum",
      task: "fixed",
      fixedId: fixed.id,
      actor: "本人",
      origin: "prompt",
      quote: fixed.evidence,
      expectation: "保留预约",
      decision: "confirmed",
    },
  ];
  const { reader } = JSON.parse(
    auditInput({ prompt: fixed.evidence, notes: [], today: "2026-01-01" }, review),
  );
  const evidence = review.draft.arrangements.map((row) => ({
    target: "arrangement-" + row.id,
    quote: row.fixedId ? "预约范围为仅限本人" : row.idea,
  }));
  assert.deepEqual(
    auditIssues(review, { checks: [{ id: "museum", outcome: "fulfilled", evidence }], issues: [] }),
    [],
  );
  assert.deepEqual(
    unreadSources(draft, []).sort(),
    reader.sources.map((p: { id: string }) => p.id).sort(),
  );
  const announcement = draft.arrangements.find((a) => a.announcement)!.announcement!;
  assert.deepEqual(
    unreadSources(
      draft,
      unreadSources(draft, []).filter((id) => id !== announcement.sourceId),
    ),
    [announcement.sourceId],
  );
});

test("a direct answer cannot turn a failed search into a confirmed reservation rule", () => {
  const review: EditorialReview = {
    brief: { ...suzhou.brief, request: "question", fixed: [] },
    research: { pages: [], gaps: ["未配置网页检索"] },
    draft: {
      decision: "question",
      title: "预约",
      conclusion: "无需预约",
      next: "到场确认",
      options: [{ name: "茶馆", tradeoff: "排队", condition: "提前出发", facts: [] }],
    },
  };
  const packet = JSON.parse(
    auditInput({ prompt: "要预约吗？", notes: [], today: "2026-01-01" }, review),
  );
  assert.deepEqual(packet.reader.gaps, review.research.gaps);
  assert.equal(validationReport(review).issues[0]!.rule, "reservation_statement");
  if ("decision" in review.draft) review.draft.conclusion = "是否需要预约仍待核实";
  assert.equal(validationReport(review).ok, true);
});
