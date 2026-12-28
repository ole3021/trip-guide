import { ask, code, loomInputSchema, workflow } from "@intloom/loom-sdk";
import type { Brief, EditorialReview, Research } from "./src/contract.ts";
import { deliver, needsRevision, resultSchema } from "./src/deliver.ts";
import { assess, compose, orient, propose, scope } from "./src/planning.ts";
import { wikidataPoints } from "./src/wikidata.ts";
import { matchCity, readGazetteer, type Point } from "./src/gazetteer.ts";
import { clean, isGazetteer, readRequest, researchTrip } from "./src/research.ts";
import { learn, planPreferences, targetQueries, type Plan } from "./src/preferences.ts";
import { audit, auditInput, auditIssues } from "./src/audit.ts";
import { checkNeeds, priorities, question, type Conversation } from "./src/decisions.ts";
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
  fn({ brief, trip, previous }: { brief: Brief; trip: Conversation; previous?: Brief }) {
    return [
      ...checkNeeds(brief, trip, previous),
      ...checkCommitments(brief, [...trip.notes, ...words(trip)]),
    ];
  },
});

function words(trip: Conversation) {
  return [trip.prompt, trip.clarify?.answer, trip.decide?.answer, trip.refine?.answer].filter(
    (s): s is string => !!s,
  );
}

const discover = code({
  fn(brief: Brief, context) {
    return researchTrip(
      {
        overview: brief.overview,
        focus: [],
        ...(brief.request !== "question" && brief.experience?.length
          ? { experience: brief.experience.slice(0, 1) }
          : {}),
      },
      context,
    );
  },
});
const research = code({
  fn(input: { brief: Brief; initial: Research; topics: string[]; restart: boolean }, context) {
    const priority = priorities(input.brief);
    const focus = [...new Set([...priority, ...input.brief.focus])];
    const experience = input.brief.experience?.length
      ? input.brief.experience
      : input.brief.request === "question"
        ? []
        : [focus[0]!.slice(0, 140) + " 亲历 游记 现场体验"];
    const targeted = targetQueries(focus, input.topics).filter((q, i) => q !== focus[i]);
    const extra = [
      ...targeted,
      ...targetQueries(experience, input.topics).filter((q, i) => q !== experience[i]),
    ];
    const remaining = Math.max(0, 7 - focus.length - experience.length - Number(input.restart));
    return researchTrip(
      { ...input.brief, priority, focus: [...focus, ...extra.slice(0, remaining)], experience },
      context,
      input.initial,
      input.restart,
      3,
    );
  },
});
const followUp = code({
  fn(input: { query: string | null; previous: Research }, context) {
    if (!input.query) return input.previous;
    return researchTrip({ overview: "", focus: [input.query] }, context, input.previous);
  },
});
const review = code({
  fn({ trip, candidate }: { trip: Conversation; candidate: EditorialReview }) {
    const issues = checkDocument(candidate);
    return { issues, packet: issues.length ? "" : auditInput(trip, candidate) };
  },
});
type Delivery = EditorialReview & { words: string[]; plan: Plan };
const locate = code({
  async fn(input: Delivery & { maps: string[] }, context) {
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
  },
});

const save = code({
  async fn(input: Delivery & { invalidCatalog: boolean }, context) {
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
  .step("discover", discover)
  .step("propose", propose, {
    input: (research, { steps }) =>
      JSON.stringify({
        trip: steps.trip,
        brief: steps.scope,
        research,
        topics: steps.consider!.topics,
        tips: steps.consider!.tips,
      }),
    route: {
      select: (v, { steps }) => (question(v, steps.scope!.needs) ? "ask" : "ready"),
      cases: { ask: "decide", ready: "current" },
    },
  })
  .step(
    "decide",
    ask(({ steps }) => question(steps.propose!, steps.scope!.needs)!),
    {
      output: (answer, { steps }) => ({
        ...question(steps.propose!, steps.scope!.needs)!,
        answer: clean(answer.value),
      }),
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
      output: (answer, { steps }) => ({
        ...question(undefined, steps.revise!.needs)!,
        answer: clean(answer.value),
      }),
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
    }),
    output: (issues, { steps }) =>
      steps.resolve?.needs.some((n) => n.choice)
        ? [...issues, "还有影响推荐的重要选择需要确定。"]
        : issues,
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
    }),
    output: (issues, { steps }) =>
      steps.correctRevision!.needs.some((n) => n.choice)
        ? [...issues, "仍有未决选择，请先指明倾向或授权代选。"]
        : issues,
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
  .step("research", research, {
    input: ({ brief }, { steps }) => ({
      brief,
      topics: (steps.reconsider ?? steps.consider!).topics,
      initial: steps.discover!,
      restart: brief.overview !== steps.scope!.overview,
    }),
    route: {
      select: (r) => (!r.unavailable && r.pages.length ? "assess" : "ready"),
      cases: { assess: "assess", ready: "writing" },
    },
  })
  .step("assess", assess, {
    input: (research, { steps }) => JSON.stringify({ ...steps.current, research }),
  })
  .step("followUp", followUp, {
    input: (request, { steps }) => ({ query: request.query ?? null, previous: steps.research! }),
  })
  .map("writing", (research, { steps }) => ({
    ...steps.current!,
    research,
    ...(steps.assess?.query ? { followUp: steps.assess.query } : {}),
    topics: (steps.reconsider ?? steps.consider!).topics,
    tips: (steps.reconsider ?? steps.consider!).tips,
  }))
  .step("compose", compose, { input: (input) => JSON.stringify(input) })
  .map("candidate", ({ draft }, { steps }) => ({
    brief: steps.current!.brief,
    research: steps.writing!.research,
    draft,
    notes: steps.current!.trip.notes,
    words: words(steps.current!.trip),
    topics: steps.writing!.topics,
  }))
  .step("review", review, {
    input: (candidate, { steps }) => ({ trip: steps.current!.trip, candidate }),
    output: ({ issues, packet }) => (issues.length ? issues : packet),
    route: {
      select: (result) => (Array.isArray(result) ? "fix" : "ok"),
      cases: { fix: "correctDraft", ok: "examine" },
    },
  })
  .step("correctDraft", compose, {
    input: (issues, { steps }) =>
      JSON.stringify({ ...steps.writing!, draft: steps.compose!.draft, issues }),
  })
  .map("corrected", ({ draft }, { steps }) => ({ ...steps.candidate!, draft }))
  .step("checkDraft", review, {
    input: (candidate, { steps }) => ({ trip: steps.current!.trip, candidate }),
    output: ({ issues, packet }) => (issues.length ? issues : packet),
    route: {
      select: (result) => (Array.isArray(result) ? "stop" : "ok"),
      cases: { stop: "unconfirmed", ok: "examine" },
    },
  })
  .step("examine", audit, {
    input: (packet) => String(packet),
    output: (result, { steps }) => auditIssues(steps.corrected ?? steps.candidate!, result),
    route: {
      select: (issues) => (issues.length ? "fix" : "ok"),
      cases: { fix: "repair", ok: "locate" },
    },
  })
  .step("repair", compose, {
    input: (issues, { steps }) =>
      JSON.stringify({
        ...steps.writing!,
        draft: (steps.corrected ?? steps.candidate!).draft,
        issues,
      }),
  })
  .map("replacement", ({ draft }, { steps }) => ({ ...steps.candidate!, draft }))
  .step("reviewRepair", review, {
    input: (candidate, { steps }) => ({ trip: steps.current!.trip, candidate }),
    output: ({ issues, packet }) => (issues.length ? issues : packet),
    route: {
      select: (result) => (Array.isArray(result) ? "stop" : "ok"),
      cases: { stop: "unconfirmed", ok: "examineRepair" },
    },
  })
  .step("examineRepair", audit, {
    input: (packet) => String(packet),
    output: (result, { steps }) =>
      auditIssues(steps.replacement!, result).length
        ? ["部分旅行要求或依据仍无法核实，请检查所选体验与限制。"]
        : [],
    route: {
      select: (issues) => (issues.length ? "stop" : "ok"),
      cases: { stop: "unconfirmed", ok: "locate" },
    },
  })
  .step("locate", locate, {
    input: (_, { steps, input }) => ({
      ...(steps.replacement ?? steps.corrected ?? steps.candidate!),
      maps: input.files?.filter(isGazetteer) ?? [],
      plan: steps.reconsider ?? steps.consider!,
    }),
  })
  .step("save", save, { route: "[END_WORKFLOW]" })
  .map("unconfirmed", (issues) => needsRevision([...issues]))
  .build();
