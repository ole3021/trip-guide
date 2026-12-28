import { ask, code, loomInputSchema, workflow } from "@intloom/loom-sdk";
import type { Brief, Review } from "./src/contract.ts";
import { deliver, resultSchema } from "./src/deliver.ts";
import { compose, orient, propose, scope } from "./src/planning.ts";
import { clean, readRequest, researchTrip } from "./src/research.ts";
import { checkCommitments, checkGuide } from "./src/validate.ts";

const load = code({
  async fn(input, context) {
    return { today: context.startedAt, ...(await readRequest(input, context.fs)) };
  },
});

const confirm = code({
  fn(input: { brief: Brief; statements: string[] }) {
    const issues = checkCommitments(input.brief, input.statements);
    if (issues.length) throw new Error(issues.join("；"));
    return input.brief;
  },
});

const review = code({ fn: (input: Review) => checkGuide(input) });
const save = code({ fn: (input: Review, context) => deliver(input, context) });

export default workflow({ inputSchema: loomInputSchema, outputSchema: resultSchema })
  .step("load", load)
  .step("orient", orient, {
    input: (data) => JSON.stringify(data),
    route: { select: (v) => (v.question ? "ask" : "ready"), cases: { ask: "clarify", ready: "scope" } },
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
  .step("scope", scope, {
    input: (_, { steps }) =>
      JSON.stringify({ ...steps.load, orientation: steps.orient, answer: steps.clarify }),
  })
  .step("checkScope", confirm, {
    input: (brief, { steps }) => ({
      brief,
      statements: [steps.load!.prompt, ...steps.load!.notes, steps.clarify ?? ""],
    }),
  })
  .step("research", code({ fn: researchTrip }))
  .step("propose", propose, {
    input: (research, { steps }) => JSON.stringify({ brief: steps.scope, research }),
    route: { select: (v) => (v.question ? "ask" : "ready"), cases: { ask: "decide", ready: "compose" } },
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
  .step("revise", scope, {
    input: (decision, { steps }) =>
      JSON.stringify({
        ...steps.load,
        answer: steps.clarify,
        previous: steps.scope,
        proposal: steps.propose,
        decision,
      }),
  })
  .step("checkRevision", confirm, {
    input: (brief, { steps }) => ({
      brief,
      statements: [steps.load!.prompt, ...steps.load!.notes, steps.clarify ?? "", steps.decide!],
    }),
  })
  .step("compose", compose, {
    input: (_, { steps }) =>
      JSON.stringify({
        brief: steps.revise ?? steps.scope,
        research: steps.research,
        proposal: steps.propose,
        feedback: steps.decide,
      }),
  })
  .step("review", review, {
    input: (draft, { steps }) => ({
      brief: steps.revise ?? steps.scope!,
      research: steps.research!,
      draft,
    }),
    route: { select: (issues) => (issues.length ? "fix" : "ok"), cases: { fix: "repair", ok: "save" } },
  })
  .step("repair", compose, {
    input: (issues, { steps }) =>
      JSON.stringify({
        brief: steps.revise ?? steps.scope,
        research: steps.research,
        draft: steps.compose,
        feedback: steps.decide,
        issues,
      }),
  })
  .step("save", save, {
    input: (_, { steps }) => ({
      brief: steps.revise ?? steps.scope!,
      research: steps.research!,
      draft: steps.repair ?? steps.compose!,
    }),
  })
  .build();
