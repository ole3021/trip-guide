import { ask, code, loomInputSchema, workflow } from "@intloom/loom-sdk";
import type { Brief, EditorialReview, Research } from "./src/contract.ts";
import { deliver, needsRevision, resultSchema } from "./src/deliver.ts";
import { assess, compose, orient, propose, scope } from "./src/planning.ts";
import { wikidataPoints } from "./src/wikidata.ts";
import { matchCity, readGazetteer, type Point } from "./src/gazetteer.ts";
import { clean, isGazetteer, readRequest, researchTrip } from "./src/research.ts";
import { learn, planPreferences, targetQueries, type Plan } from "./src/preferences.ts";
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
  fn(input: { brief: Brief; statements: string[] }) {
    return checkCommitments(input.brief, input.statements);
  },
});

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
    const { focus } = input.brief;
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
      { ...input.brief, focus: [...focus, ...extra.slice(0, remaining)], experience },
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
const review = code({ fn: (input: EditorialReview) => checkDocument(input) });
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
      select: (v) => (v.question ? "ask" : "ready"),
      cases: { ask: "clarify", ready: "consider" },
    },
  })
  .step(
    "clarify",
    ask((step) => {
      const v = step.steps.orient!;
      return {
        mode: "text",
        context: [v.summary, ...v.scenes, v.firstChoice, v.tradeoff, v.sixthTradeoff]
          .filter(Boolean)
          .join("\n"),
        question: v.question! + " 可以组合、全部否决或直接说明要改哪里。",
      };
    }),
    { output: (answer) => clean(answer.value) },
  )
  .step("consider", consider, {
    input: (_, { steps }) => ({ words: [steps.load!.prompt, steps.clarify ?? ""] }),
  })
  .step("interpret", scope, {
    input: (_, { steps }) =>
      JSON.stringify({ ...steps.load, orientation: steps.orient, answer: steps.clarify }),
  })
  .step("checkIntent", confirm, {
    input: (brief, { steps }) => ({
      brief,
      statements: [...steps.load!.notes, steps.load!.prompt, steps.clarify ?? ""],
    }),
    route: {
      select: (issues) => (issues.length ? "fix" : "ok"),
      cases: { fix: "correctIntent", ok: "scope" },
    },
  })
  .step("correctIntent", scope, {
    input: (issues, { steps }) =>
      JSON.stringify({ ...steps.load, answer: steps.clarify, previous: steps.interpret, issues }),
  })
  .step("checkCorrection", confirm, {
    input: (brief, { steps }) => ({
      brief,
      statements: [...steps.load!.notes, steps.load!.prompt, steps.clarify ?? ""],
    }),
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
        brief: steps.scope,
        research,
        topics: steps.consider!.topics,
        tips: steps.consider!.tips,
      }),
    route: {
      select: (v) => (v.question ? "ask" : "ready"),
      cases: { ask: "decide", ready: "research" },
    },
  })
  .step(
    "decide",
    ask((step) => ({
      mode: "text",
      context: [step.steps.propose!.primary, ...step.steps.propose!.comparisons].join("\n\n"),
      question: step.steps.propose!.question!,
    })),
    { output: (answer) => clean(answer.value) },
  )
  .step("reconsider", consider, {
    input: (decision, { steps }) => ({
      words: [steps.load!.prompt, steps.clarify ?? "", decision],
      original: steps.consider!,
    }),
  })
  .step("revise", scope, {
    input: (_, { steps }) =>
      JSON.stringify({
        ...steps.load,
        answer: steps.clarify,
        previous: steps.scope,
        proposal: steps.propose,
        decision: steps.decide,
      }),
  })
  .step("checkRevision", confirm, {
    input: (brief, { steps }) => ({
      brief,
      statements: [...steps.load!.notes, steps.load!.prompt, steps.clarify ?? "", steps.decide!],
    }),
    route: {
      select: (issues) => (issues.length ? "stop" : "ok"),
      cases: { stop: "unconfirmed", ok: "research" },
    },
  })
  .step("research", research, {
    input: (_, { steps }) => ({
      brief: steps.revise ?? {
        ...steps.scope!,
        focus: steps.propose!.focus ?? steps.scope!.focus,
        ...(steps.propose!.experience ? { experience: steps.propose!.experience } : {}),
      },
      topics: (steps.reconsider ?? steps.consider!).topics,
      initial: steps.discover!,
      restart: !!steps.revise && steps.revise.overview !== steps.scope!.overview,
    }),
    route: {
      select: (r) => (!r.unavailable && r.pages.length ? "assess" : "ready"),
      cases: { assess: "assess", ready: "compose" },
    },
  })
  .step("assess", assess, {
    input: (research, { steps }) =>
      JSON.stringify({
        brief: steps.revise ?? steps.scope,
        proposal: steps.revise ? undefined : steps.propose,
        research,
      }),
  })
  .step("followUp", followUp, {
    input: (request, { steps }) => ({ query: request.query ?? null, previous: steps.research! }),
  })
  .step("compose", compose, {
    input: (_, { steps }) =>
      JSON.stringify({
        brief: steps.revise ?? steps.scope,
        research: steps.followUp ?? steps.research,
        followUp: steps.assess?.query,
        proposal: steps.revise ? undefined : steps.propose,
        notes: steps.load!.notes,
        words: [steps.load!.prompt, steps.clarify ?? "", steps.decide ?? ""],
        topics: (steps.reconsider ?? steps.consider!).topics,
        tips: (steps.reconsider ?? steps.consider!).tips,
      }),
  })
  .step("review", review, {
    input: ({ draft }, { steps }) => ({
      brief: steps.revise ?? steps.scope!,
      research: steps.followUp ?? steps.research!,
      draft,
      notes: [...steps.load!.notes],
      words: [steps.load!.prompt, steps.clarify ?? "", steps.decide ?? ""],
      topics: (steps.reconsider ?? steps.consider!).topics,
    }),
    route: {
      select: (issues) => (issues.length ? "fix" : "ok"),
      cases: { fix: "repair", ok: "locate" },
    },
  })
  .step("repair", compose, {
    input: (issues, { steps }) =>
      JSON.stringify({
        brief: steps.revise ?? steps.scope,
        research: steps.followUp ?? steps.research,
        followUp: steps.assess?.query,
        draft: steps.compose!.draft,
        notes: steps.load!.notes,
        words: [steps.load!.prompt, steps.clarify ?? "", steps.decide ?? ""],
        topics: (steps.reconsider ?? steps.consider!).topics,
        tips: (steps.reconsider ?? steps.consider!).tips,
        issues,
      }),
  })
  .step("locate", locate, {
    input: (_, { steps, input }) => ({
      maps: input.files?.filter(isGazetteer) ?? [],
      brief: steps.revise ?? steps.scope!,
      research: steps.followUp ?? steps.research!,
      draft: (steps.repair ?? steps.compose!).draft,
      notes: [...steps.load!.notes],
      words: [steps.load!.prompt, steps.clarify ?? "", steps.decide ?? ""],
      plan: steps.reconsider ?? steps.consider!,
      topics: (steps.reconsider ?? steps.consider!).topics,
    }),
  })
  .step("save", save, {
    route: "[END_WORKFLOW]",
  })
  .map("unconfirmed", (issues) => needsRevision([...issues]))
  .build();
