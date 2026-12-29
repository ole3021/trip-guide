import { ask, code, loomInputSchema, workflow, type CodeContext } from "@intloom/loom-sdk";
import type { Brief, Draft, EditorialReview } from "./src/contract.ts";
import { deliver, needsRevision, resultSchema } from "./src/deliver.ts";
import { plan, orient, propose, scope } from "./src/planning.ts";
import { wikidataPoints } from "./src/wikidata.ts";
import { matchCity, readGazetteer, type Point } from "./src/gazetteer.ts";
import { clean, isGazetteer, readRequest } from "./src/research.ts";
import { learn, planPreferences, targetQueries, type Plan } from "./src/preferences.ts";
import { checkOffer, review, verdict, words } from "./src/review.ts";
import { guide, editGuide, type Edition } from "./src/edition.ts";
import { evidenceIndex, loadResearch } from "./src/research-tools.ts";
import { audit } from "./src/audit.ts";
import { answered, checkNeeds, priorities, question, type Conversation } from "./src/decisions.ts";
import { checkCommitments, checkDocument } from "./src/validate.ts";

const load = code({
  async fn(input, context) {
    return { today: context.startedAt, ...(await readRequest(input, context.fs)) };
  },
});

const consider = code({
  fn(input: { words: string[]; original?: Plan }, context) {
    return planPreferences(input.words, context, input.original);
  },
});

const confirm = code({
  async fn(
    {
      brief,
      trip,
      previous,
      original,
    }: {
      brief: Brief;
      trip: Conversation;
      previous?: Brief;
      original?: Brief;
    },
    context,
  ) {
    const issues = [
      ...checkNeeds(brief, trip, previous, original),
      ...checkCommitments(brief, [...trip.notes, ...words(trip)]),
    ];
    if (previous && brief.needs?.some((n) => n.choice))
      issues.push("还有影响推荐的重要选择需要确定，请指明倾向或授权代选。");
    if (!issues.length) await evidenceIndex(context, brief.overview);
    return issues;
  },
});

// Query hints preserve business priorities. A planning Agent chooses which to send.
const planningInput = code({
  async fn({ brief, topics }: { brief: Brief; topics: string[] }, context) {
    const priority = priorities(brief);
    const queries = [...brief.focus, ...(brief.experience ?? [])];
    const targeted = targetQueries(queries, topics).filter((q, i) => q !== queries[i]);
    return { priority, targeted, research: await evidenceIndex(context) };
  },
});

const edit = code({
  fn({ draft, edits }: { draft: Draft; edits: Edition }) {
    const edited = editGuide(draft, edits);
    return {
      draft: edited ?? draft,
      changed: !!edited && JSON.stringify(edited) !== JSON.stringify(draft),
      issues: edited ? [] : ["整理稿更改了已审事实或使用了无效的活动、分组标识。"],
    };
  },
});

type Delivery = EditorialReview & { words: string[]; plan: Plan };
async function locate(input: Delivery & { maps: string[] }, context: CodeContext) {
  const { maps, ...review } = input;
  const { draft, brief, research } = review;
  if ("decision" in draft || !draft.places.length || checkDocument(review).length)
    return { ...review, invalidCatalog: false };
  if (!maps.length) {
    const points = await wikidataPoints(draft.places, research, context.signal);
    return { ...review, points, invalidCatalog: false };
  }
  const points: Record<string, Point> = {};
  let invalidCatalog = false;
  const seen = new Set<string>();
  for (const path of maps) {
    let catalog;
    try {
      catalog = readGazetteer(await context.fs.read({ path }));
    } catch {
      context.signal.throwIfAborted();
    }
    if (!catalog?.points.length) {
      invalidCatalog = true;
      continue;
    }
    for (const [id, point] of Object.entries(
      matchCity(draft.places, maps.length === 1 ? brief.overview : "", catalog),
    )) {
      if (seen.has(id)) {
        delete points[id];
        invalidCatalog = true;
      } else points[id] = point;
      seen.add(id);
    }
  }
  return { ...review, points, invalidCatalog };
}

const save = code({
  async fn(data: Omit<Delivery, "research"> & { maps: string[] }, context) {
    const input = await locate({ ...data, research: await loadResearch(context) }, context);
    let result = await deliver(input, context);
    if (result.data.status === "saved" && input.invalidCatalog) {
      result = {
        ...result,
        summary: result.summary + " 部分地名表内容不可用，请检查文件或重复地点。",
      };
    }
    if (result.data.status === "saved") {
      try {
        await learn(input.words, input.plan, context);
      } catch {
        return { ...result, summary: result.summary + " 本次未能更新本地偏好。" };
      }
    }
    return result;
  },
});

export default workflow({ inputSchema: loomInputSchema, outputSchema: resultSchema })
  .step("load", load)
  .step("orient", orient, {
    input: (data) => JSON.stringify(data),
    route: {
      select: (v) => (question(v) ? "ask" : "ready"),
      cases: { ask: "clarify", ready: "trip" },
    },
  })
  .step(
    "clarify",
    ask(({ steps }) => question(steps.orient!)!),
    {
      output: (answer, { steps }) => ({
        ...question(steps.orient!)!,
        answer: clean(answer.value),
      }),
    },
  )
  .map("trip", (_, { steps }) => ({
    ...steps.load!,
    requests: steps.orient!.requests,
    ...(steps.clarify ? { clarify: steps.clarify } : {}),
  }))
  .step("consider", consider, { input: (trip) => ({ words: words(trip) }) })
  .step("interpret", scope, {
    input: (_, { steps }) => JSON.stringify({ trip: steps.trip }),
  })
  .step("checkIntent", confirm, {
    input: (brief, { steps }) => ({ brief, trip: steps.trip! }),
    route: {
      select: (issues) => (issues.length ? "fix" : "ok"),
      cases: { fix: "correctIntent", ok: "scope" },
    },
  })
  .step("correctIntent", scope, {
    input: (issues, { steps }) =>
      JSON.stringify({ trip: steps.trip, previous: steps.interpret, issues }),
  })
  .step("checkCorrection", confirm, {
    input: (brief, { steps }) => ({ brief, trip: steps.trip! }),
    route: {
      select: (issues) => (issues.length ? "stop" : "ok"),
      cases: { stop: "unconfirmed", ok: "scope" },
    },
  })
  .map("scope", (_, { steps }) => steps.correctIntent ?? steps.interpret!)
  .step("propose", propose, {
    input: (brief, { steps }) =>
      JSON.stringify({
        trip: steps.trip,
        brief,
        topics: steps.consider!.topics,
        tips: steps.consider!.tips,
      }),
    route: {
      select: (v, { steps }) => (question(v, steps.scope!.needs) ? "ask" : "ready"),
      cases: { ask: "checkOffer", ready: "current" },
    },
  })
  .step("checkOffer", checkOffer, {
    input: (v, { steps }) => ({ offer: question(v, steps.scope!.needs)!, trip: steps.trip! }),
    route: {
      select: (issues) => (issues.length ? "stop" : "ask"),
      cases: { stop: "unconfirmed", ask: "decide" },
    },
  })
  .step(
    "decide",
    ask(({ steps }) => question(steps.propose!, steps.scope!.needs)!),
    {
      output: (answer, { steps }) =>
        answered(steps.propose!, steps.scope!.needs, clean(answer.value)),
    },
  )
  .map("choice", (decide, { steps }) => ({ ...steps.trip!, decide }))
  .step("revise", scope, {
    input: (trip, { steps }) => JSON.stringify({ trip, previous: steps.scope }),
    route: {
      select: (brief) => (brief.needs.some((n) => n.choice) ? "ask" : "ready"),
      cases: { ask: "refine", ready: "checkRevision" },
    },
  })
  .step(
    "refine",
    ask(({ steps }) => question(undefined, steps.revise!.needs)!),
    {
      output: (answer, { steps }) => answered(undefined, steps.revise!.needs, clean(answer.value)),
    },
  )
  .step("resolve", scope, {
    input: (refine, { steps }) =>
      JSON.stringify({
        trip: { ...steps.choice!, refine },
        previous: steps.revise,
      }),
  })
  .step("checkRevision", confirm, {
    input: (brief, { steps }) => ({
      brief,
      trip: { ...steps.choice!, ...(steps.refine ? { refine: steps.refine } : {}) },
      previous: steps.resolve ? steps.revise! : steps.scope!,
      ...(steps.resolve ? { original: steps.scope! } : {}),
    }),
    route: {
      select: (issues) => (issues.length ? "stop" : "ok"),
      cases: { stop: "correctRevision", ok: "reconsider" },
    },
  })
  .step("correctRevision", scope, {
    input: (issues, { steps }) =>
      JSON.stringify({
        trip: { ...steps.choice!, ...(steps.refine ? { refine: steps.refine } : {}) },
        previous: steps.resolve ?? steps.revise,
        issues,
        original: steps.scope,
      }),
  })
  .step("checkRevisedIntent", confirm, {
    input: (brief, { steps }) => ({
      brief,
      trip: { ...steps.choice!, ...(steps.refine ? { refine: steps.refine } : {}) },
      previous: steps.resolve ? steps.revise! : steps.scope!,
      ...(steps.resolve ? { original: steps.scope! } : {}),
    }),
    route: {
      select: (issues) => (issues.length ? "stop" : "ok"),
      cases: { stop: "unconfirmed", ok: "reconsider" },
    },
  })
  .step("reconsider", consider, {
    input: (_, { steps }) => ({
      words: words({ ...steps.choice!, refine: steps.refine }),
      original: steps.consider!,
    }),
  })
  .map("current", (_, { steps }) => ({
    trip: { ...(steps.choice ?? steps.trip!), ...(steps.refine ? { refine: steps.refine } : {}) },
    brief: steps.correctRevision ??
      steps.resolve ??
      steps.revise ?? {
        ...steps.scope!,
        focus: steps.propose!.focus ?? steps.scope!.focus,
        ...(steps.propose!.experience ? { experience: steps.propose!.experience } : {}),
      },
    ...(steps.decide ? {} : { proposal: steps.propose! }),
  }))
  .step("hints", planningInput, {
    input: ({ brief }, { steps }) => ({
      brief,
      topics: (steps.reconsider ?? steps.consider!).topics,
    }),
  })
  .map("planning", (hints, { steps }) => ({
    ...steps.current!,
    ...hints,
    topics: (steps.reconsider ?? steps.consider!).topics,
    tips: (steps.reconsider ?? steps.consider!).tips,
  }))
  .step("plan", plan, { input: (input) => JSON.stringify(input) })
  .step("review", review, {
    input: ({ draft }, { steps }) => ({
      ...steps.current!,
      topics: steps.planning!.topics,
      draft,
      author: "plan",
    }),
    route: {
      select: (v) => (v.packet ? "ready" : "fix"),
      cases: { ready: "examine", fix: "correctDraft" },
    },
  })
  .step("correctDraft", plan, {
    input: ({ packet, ...feedback }, { steps }) =>
      JSON.stringify({ ...steps.planning!, ...feedback }),
  })
  .step("checkDraft", review, {
    input: ({ draft }, { steps }) => ({
      ...steps.current!,
      topics: steps.planning!.topics,
      draft,
      author: "correctDraft",
    }),
    route: {
      select: (v) => (v.packet ? "ready" : "stop"),
      cases: { ready: "examine", stop: "unconfirmed" },
    },
  })
  .step("examine", audit, { input: (v) => v.packet })
  .step("assessment", verdict, {
    input: (result, { steps }) => ({
      reviewer: "examine",
      result,
      brief: steps.current!.brief,
      reviewed: steps.checkDraft ?? steps.review!,
    }),
    output: (issues, { steps }) =>
      steps.examine!.briefConflict ? ["旅行需求与实际答复不一致，请核对后重新规划。"] : issues,
    route: {
      select: (issues, { steps }) =>
        steps.examine!.briefConflict
          ? "stop"
          : issues.length
            ? "fix"
            : "decision" in (steps.checkDraft ?? steps.review!).draft
              ? "answer"
              : "guide",
      cases: { stop: "unconfirmed", fix: "repair", answer: "save", guide: "approved" },
    },
  })
  .step("repair", plan, {
    input: (issues, { steps }) => {
      const { draft, research, findings } = steps.checkDraft ?? steps.review!;
      return JSON.stringify({ ...steps.planning!, draft, research, findings, issues });
    },
  })
  .step("reviewRepair", review, {
    input: ({ draft }, { steps }) => ({
      ...steps.current!,
      topics: steps.planning!.topics,
      draft,
      author: "repair",
    }),
    route: {
      select: (v) => (v.packet ? "ready" : "stop"),
      cases: { ready: "examineRepair", stop: "unconfirmed" },
    },
  })
  .step("examineRepair", audit, { input: (v) => v.packet })
  .step("reassessment", verdict, {
    output: (issues) =>
      issues.length ? ["部分旅行要求或依据仍无法核实，请检查所选体验与限制。"] : [],
    input: (result, { steps }) => ({
      reviewer: "examineRepair",
      result,
      brief: steps.current!.brief,
      reviewed: steps.reviewRepair!,
    }),
    route: {
      select: (issues, { steps }) =>
        issues.length ? "stop" : "decision" in steps.reviewRepair!.draft ? "answer" : "guide",
      cases: { stop: "unconfirmed", answer: "save", guide: "approved" },
    },
  })
  .map("approved", (_, { steps }) => {
    const { draft } = steps.reviewRepair ?? steps.checkDraft ?? steps.review!;
    if ("decision" in draft) throw new Error("仅行程需要整理为指南");
    return draft;
  })
  .step("guide", guide, {
    input: (draft, { steps }) => JSON.stringify({ brief: steps.current!.brief, draft }),
  })
  .step("edit", edit, {
    input: (edits, { steps }) => ({ edits, draft: steps.approved! }),
    route: {
      select: (v) => (v.issues.length ? "stop" : v.changed ? "check" : "ok"),
      cases: { stop: "unconfirmed", check: "checkEdition", ok: "save" },
    },
  })
  .step("checkEdition", review, {
    input: ({ draft }, { steps }) => ({
      ...steps.current!,
      topics: steps.planning!.topics,
      draft,
      approved: steps.approved!,
      author: steps.reviewRepair ? "repair" : steps.checkDraft ? "correctDraft" : "plan",
    }),
    route: {
      select: (v) => (v.packet ? "ready" : "stop"),
      cases: { ready: "examineEdition", stop: "unconfirmed" },
    },
  })
  .step("examineEdition", audit, { input: (v) => v.packet })
  .step("finalAcceptance", verdict, {
    output: (issues) =>
      issues.length ? ["部分旅行要求或依据仍无法核实，请检查所选体验与限制。"] : [],
    input: (result, { steps }) => ({
      reviewer: "examineEdition",
      result,
      brief: steps.current!.brief,
      reviewed: steps.checkEdition!,
    }),
    route: {
      select: (issues) => (issues.length ? "stop" : "ok"),
      cases: { stop: "unconfirmed", ok: "save" },
    },
  })
  .step("save", save, {
    input: (_, { steps, input }) => ({
      brief: steps.current!.brief,
      draft: steps.edit?.draft ?? (steps.reviewRepair ?? steps.checkDraft ?? steps.review!).draft,
      notes: steps.current!.trip.notes,
      words: words(steps.current!.trip),
      topics: steps.planning!.topics,
      maps: input.files?.filter(isGazetteer) ?? [],
      plan: steps.reconsider ?? steps.consider!,
    }),
    route: "[END_WORKFLOW]",
  })
  .map("unconfirmed", (failure) =>
    needsRevision("issues" in failure ? [...failure.issues] : [...failure]),
  )
  .build();
