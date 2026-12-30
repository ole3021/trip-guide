import assert from "node:assert/strict";
import test from "node:test";
import { briefSchema, type Decision } from "../src/contract.ts";
import { applies } from "../src/evidence.ts";
import { suzhou } from "./fixtures/suzhou.ts";
import { checkDocument, checkGuide } from "../src/validate.ts";

test("facts from one option cannot substantiate another option's conditions or named conclusions", () => {
  const pages = ["甲馆每天15:30停止入场，票价20元", "乙馆每天17:00停止入场，票价30元"].map(
    (text, i) => ({
      id: "p" + i,
      truncated: false,
      url: "https://museum.example.org/" + i,
      text,
      retrievedAt: "2026-06-01T00:00:00.000Z",
    }),
  );
  const draft: Decision = {
    decision: "comparison",
    title: "两馆可用时间",
    conclusion: "甲馆15:30停止入场，乙馆17:00停止入场。",
    options: pages.map((p) => ({
      name: p.text.slice(0, 2),
      tradeoff: "可用时间不同",
      condition: "正常开放",
      facts: [{ sourceId: p.id, quote: p.text, claim: p.text }],
    })),
    next: "按到达时间决定",
  };
  const check = () =>
    checkDocument({
      brief: { ...suzhou.brief, request: "comparison", fixed: [] },
      research: { pages, gaps: [] },
      draft,
    });
  assert.deepEqual(check(), []);
  draft.conclusion = "甲馆17:00停止入场，乙馆15:30停止入场。";
  assert.match(check().join(), /停止入场/);
  draft.conclusion = "早到可选甲馆。";
  draft.options[0]!.condition = "门票30元";
  assert.match(check().join(), /费用/);
  draft.options[0]!.condition = "门票20元";
  assert.deepEqual(check(), []);
  draft.options[0]!.name = draft.options[1]!.name;
  assert.match(check().join(), /区分/);
});
test("a rule must preserve polarity and the correct activity even when used outside facts", () => {
  const r = structuredClone(suzhou);
  assert.deepEqual(checkGuide(r), []);
  const museum = r.draft.activities.find((a) => a.id === "garden")!;
  museum.facts[0]!.claim = "无需预约。";
  assert.match(checkGuide(r).join(), /预约要求与引文/);
  museum.how = "本馆16:30停止入场。";
  assert.match(checkGuide(r).join(), /本活动/);
  assert.equal(applies("2026年6月6日临时停演", "2026-06-06"), false);
  assert.equal(applies("2026年6月6日恢复开放", "2026-06-06"), true);
  assert.equal(applies("2026年6月6日临时停演", "2026-06-07"), true);
});
test("a traveler's own spending limit can appear as a budget, never as an attributed price", () => {
  const r = structuredClone(suzhou);
  r.words = ["游玩预算200元以内。"];
  const previous = r.draft.intro;
  r.draft.intro += "预算上限200元。";
  assert.deepEqual(checkGuide(r), []);
  for (const phrase of ["预算上限300元。", "收费200元。", "票价200元，未超预算。"]) {
    r.draft.intro = previous + phrase;
    assert.match(checkGuide(r).join(), /价格/);
  }
});
test("an undated outing can have a time budget without imposing the whole list on the reader", () => {
  const r = structuredClone(suzhou);
  const g = r.draft.groups[0]!;
  const ids = new Set(g.pool);
  r.draft.groups = [g];
  delete g.date;
  r.draft.arrangements = r.draft.arrangements.filter((a) => ids.has(a.id));
  g.selected = [...g.pool];
  for (const a of r.draft.arrangements) {
    delete a.suggested;
    delete a.alternatives;
    delete a.pending;
  }
  r.draft.activities = r.draft.activities.filter((a) =>
    r.draft.arrangements.some((row) => row.activityId === a.id),
  );
  r.draft.places = r.draft.places.filter((p) => r.draft.activities.some((a) => a.placeId === p.id));
  r.brief = briefSchema.parse({
    ...r.brief,
    mode: "area",
    purpose: "拍河街，坐船。",
    flexible: "时间未定。",
    dates: [],
    fixed: [],
    limits: [{ maxMinutes: 120 }],
  });
  const [first, second] = g.selected.map((id) => r.draft.arrangements.find((a) => a.id === id)!);
  first!.durationMinutes = 60;
  first!.transferMinutes = 0;
  second!.durationMinutes = 50;
  second!.transferMinutes = 10;
  assert.deepEqual(checkGuide(r), []);
  second!.transferMinutes = 11;
  assert.match(checkGuide(r).join(), /总时长/);
  g.unordered = true;
  assert.deepEqual(checkGuide(r), []);
  first!.durationMinutes = 121;
  assert.match(checkGuide(r).join(), /单项超过/);
});

test("the same venue does not make a second activity part of a ticketed session", () => {
  const r = structuredClone(suzhou);
  const show = r.draft.arrangements.find((a) => a.id === "listen")!;
  const visit = r.draft.arrangements.find((a) => a.id === "exhibit")!;
  visit.session = show.session;
  visit.announcement = structuredClone(show.announcement)!;
  assert.match(checkGuide(r).join(), /场次的全部依据/);
});

test("withholding a rejected file never echoes private option names in the diagnostics", async () => {
  const { needsRevision } = await import("../src/deliver.ts");
  const result = needsRevision(["订单号 DEMO123 对应的引文不符", "核实取舍"]);
  assert.doesNotMatch(JSON.stringify(result), /DEMO123/);
  assert.match(JSON.stringify(result), /核实取舍/);
});
