import assert from "node:assert/strict";
import test from "node:test";
import type { CodeContext, JsonValue, StorageApi } from "@intloom/loom-sdk";
import { suzhou } from "./fixtures/suzhou.ts";
import { checkDocument } from "../src/validate.ts";
import { canReview, prepareValidation, validateTrip, validationReport } from "../src/validation.ts";

function context() {
  const records = new Map<string, JsonValue>();
  const storage: Pick<StorageApi, "get" | "set"> = {
    async get(key, options) {
      assert.equal(options?.scope, "run");
      return records.get(key);
    },
    async set(key, value, options) {
      assert.equal(options?.scope, "run");
      records.set(key, structuredClone(value));
    },
  };
  return { storage } as CodeContext;
}

test("validateTrip reads only the current Run's checked candidate, replacing a failed report after repair", async () => {
  const ctx = context();
  const copy = structuredClone(suzhou);
  copy.draft.arrangements.find((a) => a.id === "afternoon")!.transferMinutes = 45;
  const failed = await prepareValidation(copy, ctx);
  assert.equal(failed.ok, false);
  assert.equal(canReview(failed), true);
  assert.deepEqual(
    failed.issues.map((i) => i.reason),
    checkDocument(copy),
  );
  assert.deepEqual(failed.issues[0], {
    rule: "schedule_conflict",
    objects: ["saturday", "listen", "afternoon"],
    reason: "afternoon 时间冲突或交通余量不足",
    facts: {
      start: 960,
      earliestStart: 975,
      arrival: 975,
      transferMinutes: 45,
      shortfallMinutes: 15,
    },
  });

  assert.equal(validateTrip.inputSchema.safeParse({ draft: suzhou.draft }).success, false);
  assert.deepEqual(await validateTrip.fn({}, ctx), failed);
  await assert.rejects(validateTrip.fn({}, context()));
  const passed = await prepareValidation(suzhou, ctx);
  assert.equal(canReview(passed), true);
  assert.equal(passed.ok, true);
  assert.deepEqual(passed.issues, []);
  assert.deepEqual(passed.totals[1], {
    groupId: "saturday",
    durationMinutes: 495,
    walkingMinutes: 90,
    transferMinutes: 60,
  });
  assert.deepEqual(await validateTrip.fn({}, ctx), passed);
});

test("minutes include transfers and idle gaps, with separate facts for each linked substitution", () => {
  const copy = structuredClone(suzhou);
  copy.brief.limits[0]!.maxMinutes = 490;
  copy.brief.limits[0]!.maxWalkingMinutes = 80;
  const { issues } = validationReport(copy);
  const primary = issues.filter((issue) => !issue.facts.replace);
  assert.deepEqual(primary.find((i) => i.rule === "schedule_duration")?.facts, {
    durationMinutes: 495,
    transferMinutes: 60,
    maxMinutes: 490,
  });
  assert.deepEqual(primary.find((i) => i.rule === "schedule_walking")?.facts, {
    walkingMinutes: 90,
    maxWalkingMinutes: 80,
  });
  assert.deepEqual(
    issues.filter((i) => i.rule === "schedule_walking" && i.facts.replace).map((i) => i.objects),
    [["saturday", "listen", "exhibit"]],
  );
  assert.deepEqual([...new Set(issues.map((i) => i.reason))], checkDocument(copy));
});

test("bad references return object and evidence IDs without carrying excerpts, private text or URLs", async () => {
  const copy = structuredClone(suzhou);
  const story = copy.draft.activities.find((a) => a.id === "story")!;
  story.facts[0]!.sourceId = "ghost";
  copy.draft.arrangements[0]!.activityId = "broken";
  copy.draft.places.push(copy.draft.places[0]!);
  copy.draft.title = "订单号 SECRET";
  copy.research.pages[0]!.url = "https://example.org/?token=SECRET";
  copy.research.pages[0]!.text = "PRIVATE BODY";
  const ctx = context();
  const report = await prepareValidation(copy, ctx);
  assert.equal(canReview(report), false);
  assert.equal(report.ok, false);
  const find = (rule: string) => report.issues.find((i) => i.rule === rule)!;
  assert.deepEqual(find("missing_source").objects, ["story", "ghost"]);
  assert.equal(find("missing_source").facts.sourceFound, false);
  assert.deepEqual(find("missing_activity").objects, ["dusk", "broken"]);
  assert.deepEqual(find("duplicate_id").objects, [copy.draft.places[0]!.id]);
  assert.equal(find("quote_mismatch").facts.sourceFound, true);
  assert.doesNotMatch(
    JSON.stringify(await validateTrip.fn({}, ctx)),
    /https?:|SECRET|PRIVATE BODY|黄金印/,
  );
});

test("even well-shaped object IDs cannot smuggle credentials into reports", () => {
  const copy = structuredClone(suzhou);
  copy.draft.groups[0]!.id = "sk-aaaaaaaaaa";
  const report = validationReport(copy);
  assert.equal(report.ok, false);
  assert.doesNotMatch(JSON.stringify(report), /sk-/);
});

test("a direct answer uses the same evidence checker and has no itinerary totals", () => {
  const report = validationReport({
    brief: { ...suzhou.brief, fixed: [], request: "question" },
    research: suzhou.research,
    draft: {
      decision: "question",
      title: "收费情况",
      conclusion: "仍需核实",
      options: [
        {
          name: "展厅",
          condition: "待确认",
          tradeoff: "可稍后再定",
          facts: [{ sourceId: "venue", quote: "展厅全天开放", claim: "展厅全天开放" }],
        },
      ],
      next: "核对官方说明",
    },
  });
  assert.deepEqual(report.totals, []);
  assert.equal(report.issues[0]!.rule, "quote_mismatch");
  assert.deepEqual(report.issues[0]!.objects, ["option-1", "venue"]);
  assert.equal(canReview(report), false);
});

test("a substitution in the first area must also leave time and walking budget for later areas", () => {
  const copy = structuredClone(suzhou);
  const [first, other, last] = copy.draft.arrangements;
  copy.brief = {
    ...copy.brief,
    mode: "area",
    dates: [],
    fixed: [],
    purpose: "两段散步",
    limits: [{ maxMinutes: 100, maxWalkingMinutes: 30 }],
  };
  copy.draft.arrangements = [first!, other!, last!].map(({ id, activityId, idea }, i) => ({
    id,
    activityId,
    idea,
    durationMinutes: i === 1 ? 70 : 40,
    walkingMinutes: i === 1 ? 30 : 10,
    transferMinutes: 0,
    ...(i === 0 ? { alternatives: [other!.id] } : {}),
  }));
  copy.draft.activities = copy.draft.activities.slice(0, 3);
  copy.draft.places = copy.draft.places.slice(0, 2);
  copy.draft.groups = [
    {
      id: "first",
      title: "第一段",
      advice: "先走",
      pool: [first!.id, other!.id],
      selected: [first!.id],
    },
    { id: "last", title: "第二段", advice: "再走", pool: [last!.id], selected: [last!.id] },
  ];
  const report = validationReport(copy);
  assert.deepEqual(
    report.issues.map((i) => i.rule),
    ["schedule_route_duration", "schedule_route_walking"],
  );
  assert.deepEqual(report.issues[0]!.objects, ["first", first!.id, other!.id]);
  assert.equal(report.issues[0]!.facts.durationMinutes, 110);
  assert.equal(report.issues[1]!.facts.walkingMinutes, 40);
  copy.brief.limits = [{ maxMinutes: 110, maxWalkingMinutes: 40 }];
  assert.equal(validationReport(copy).ok, true);
});
