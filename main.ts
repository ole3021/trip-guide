import { ask, code, loomInputSchema, workflow } from "@intloom/loom-sdk";
import type { Brief, Review, Research } from "./src/contract.ts";
import { deliver, needsRevision, resultSchema } from "./src/deliver.ts";
import { compose, orient, propose, scope } from "./src/planning.ts";
import { clean, readRequest, researchTrip } from "./src/research.ts";
import { learn, planPreferences, targetQueries, type Plan } from "./src/preferences.ts";
import { checkCommitments, checkGuide } from "./src/validate.ts";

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
    return researchTrip({ overview: brief.overview, focus: [] }, context);
  },
});
const research = code({
  fn(input: { brief: Brief; initial: Research; topics: string[] }, context) {
    const focus = targetQueries(input.brief.focus, input.topics);
    return researchTrip({ ...input.brief, focus }, context, input.initial);
  },
});
const review = code({ fn: (input: Review) => checkGuide(input) });
const save = code({
  async fn(input: Review & { words: string[]; plan: Plan }, context) {
    const result = await deliver(input, context);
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
        focus: steps.consider!.topics.length
          ? steps.scope!.focus
          : (steps.propose!.focus ?? steps.scope!.focus),
      },
      topics: (steps.reconsider ?? steps.consider!).topics,
      initial: steps.discover!,
    }),
  })
  .step("compose", compose, {
    input: (_, { steps }) =>
      JSON.stringify({
        brief: steps.revise ?? steps.scope,
        research: steps.research,
        proposal: steps.revise ? undefined : steps.propose,
        words: [steps.load!.prompt, steps.clarify ?? "", steps.decide ?? ""],
        topics: (steps.reconsider ?? steps.consider!).topics,
        tips: (steps.reconsider ?? steps.consider!).tips,
      }),
  })
  .step("review", review, {
    input: (draft, { steps }) => ({
      brief: steps.revise ?? steps.scope!,
      research: steps.research!,
      draft,
      notes: [...steps.load!.notes],
      words: [steps.load!.prompt, steps.clarify ?? "", steps.decide ?? ""],
      topics: (steps.reconsider ?? steps.consider!).topics,
    }),
    route: {
      select: (issues) => (issues.length ? "fix" : "ok"),
      cases: { fix: "repair", ok: "save" },
    },
  })
  .step("repair", compose, {
    input: (issues, { steps }) =>
      JSON.stringify({
        brief: steps.revise ?? steps.scope,
        research: steps.research,
        draft: steps.compose,
        words: [steps.load!.prompt, steps.clarify ?? "", steps.decide ?? ""],
        topics: (steps.reconsider ?? steps.consider!).topics,
        tips: (steps.reconsider ?? steps.consider!).tips,
        issues,
      }),
  })
  .step("save", save, {
    input: (_, { steps }) => ({
      brief: steps.revise ?? steps.scope!,
      research: steps.research!,
      draft: steps.repair ?? steps.compose!,
      notes: [...steps.load!.notes],
      words: [steps.load!.prompt, steps.clarify ?? "", steps.decide ?? ""],
      plan: steps.reconsider ?? steps.consider!,
      topics: (steps.reconsider ?? steps.consider!).topics,
    }),
    route: "[END_WORKFLOW]",
  })
  .map("unconfirmed", (issues) => needsRevision([...issues]))
  .build();
