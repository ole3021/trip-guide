import { ask, code, loomInputSchema, workflow, type CodeContext } from "@intloom/loom-sdk";
import type { Brief, Draft, EditorialReview, Need } from "./src/contract.ts";
import { deliver, needsRevision, resultSchema } from "./src/deliver.ts";
import {
  plan,
  orient,
  propose,
  scope,
  estimateRoute,
  studyRoute,
  type proposalSchema,
} from "./src/planning.ts";
import { wikidataPoints } from "./src/wikidata.ts";
import { matchCity, readGazetteer, type Point } from "./src/gazetteer.ts";
import { clean, isGazetteer, readRequest } from "./src/research.ts";
import { checkOffer, review, verdict, words } from "./src/review.ts";
import { guide, editGuide, type Edition } from "./src/edition.ts";
import { evidenceIndex, loadResearch } from "./src/research-tools.ts";
import { audit } from "./src/audit.ts";
import {
  answered,
  assessNeeds,
  clarifyGuideAnchors,
  conflictQuestion,
  expandNeeds,
  priorChoices,
  priorities,
  question,
  type Conversation,
} from "./src/decisions.ts";
import type { z } from "zod";
import { routeCheck } from "./src/route.ts";
import { checkCommitments, checkDocument } from "./src/validate.ts";

const load = code({
  async fn(input, context) {
    return { today: context.startedAt, ...(await readRequest(input, context.fs)) };
  },
});

type Proposal = z.infer<typeof proposalSchema>;
type Discovery = {
  trip: Conversation;
  brief?: Brief;
  proposal?: Proposal;
  issues: string[];
  done: boolean;
};

// The final pass consumes the last answer. It can finish a resolved trip,
// but cannot open another question.
const maxAnswers = 6;

type Interpretation = Omit<Brief, "needs"> & { needs: (Need | string)[] };
const confirm = code({
  async fn({ brief: proposed, state }: { brief: Interpretation; state: Discovery }, context) {
    const { trip, brief: previous } = state;
    const { needs, issues: unresolved } = expandNeeds(proposed.needs, previous);
    const brief = clarifyGuideAnchors({ ...proposed, needs });
    const { issues: intent, changes } = assessNeeds(brief, trip, previous);
    const issues = [
      ...unresolved,
      ...intent,
      ...checkCommitments(brief, [...trip.notes, ...words(trip)]),
    ];
    const updated: Conversation = {
      ...trip,
      turns: (trip.turns ?? []).map((t, i, turns) =>
        brief.rejected && i === turns.length - 1 ? { ...t, rejected: brief.rejected } : t,
      ),
      changes: [...(trip.changes ?? []), ...changes],
    };
    return {
      brief,
      trip: updated,
      issues,
      research: issues.length ? null : await evidenceIndex(context, brief.region),
    };
  },
});

const preflight = code({
  fn({ proposal, brief, trip }: { proposal: Proposal; brief: Brief; trip: Conversation }) {
    const last = trip.turns?.at(-1);
    const stopped = brief.stop || /\/stop\b/iu.test(last?.answer ?? trip.prompt);
    const proposed = proposal.conflict
      ? {
          ...proposal,
          ...conflictQuestion(proposal.conflict, proposal.question, brief, trip),
        }
      : proposal;
    const open = question(proposed, brief.needs);
    // An unanswered preference needs consent. A missing public fact needs research.
    // Keep budget conflicts visible even when a different part of the plan is unknown.
    const outline = proposal.outline;
    const openChecks =
      outline?.flatMap(({ criticalUnknown }, i) =>
        criticalUnknown ? [{ day: i + 1, condition: criticalUnknown }] : [],
      ) ?? [];
    const issues = open
      ? []
      : routeCheck(
          brief,
          outline?.map(({ criticalUnknown, ...part }) => part),
        );
    const incomplete =
      issues.length > 0 &&
      outline?.length !== (brief.mode === "area" ? 1 : (brief.dayCount ?? brief.dates.length));
    const ask =
      !open && issues.length && !incomplete
        ? { ...proposal, question: issues.join(" ") + " 哪项可以调整，或先保留哪些体验？" }
        : proposed;
    const offer = question(ask, brief.needs);
    if (stopped || incomplete || (offer && (trip.turns?.length ?? 0) >= maxAnswers)) {
      const conditional = [
        ...issues,
        ...(offer ? [offer.question] : []),
        ...openChecks.map((c) => c.condition),
      ];
      if (!conditional.length) conditional.push("已停止追问，说明适用条件及下一步。");
      return { offer: null, proposal, brief: { ...brief, conditional } };
    }
    return {
      offer: offer ?? null,
      proposal: ask,
      brief:
        !offer && brief.request === "guide" && brief.mode !== "free" && openChecks.length
          ? { ...brief, openChecks }
          : brief,
    };
  },
});

const advance = code({
  fn({
    trip,
    brief,
    proposal,
    issues,
    answer,
  }: {
    trip: Conversation;
    brief: Brief;
    proposal?: Proposal;
    issues: string[];
    answer?: string;
  }): Discovery {
    if (answer !== undefined && proposal && !issues.length) {
      const turns = trip.turns ?? [];
      const turn = answered(proposal, brief.needs ?? [], clean(answer), turns.length);
      return { trip: { ...trip, turns: [...turns, turn] }, brief, issues, done: false };
    }
    return { trip, brief, ...(proposal ? { proposal } : {}), issues, done: true };
  },
});

// Query hints preserve business priorities. A planning Agent chooses which to send.
const planningInput = code({
  async fn({ brief, issues }: Discovery, context) {
    if (!brief || issues.length) return { issues };
    return {
      study:
        brief.request === "guide" &&
        brief.mode === "day" &&
        (brief.dayCount ?? brief.dates.length) > 1 &&
        !!brief.openChecks?.length &&
        !brief.conditional?.length,
      priority: priorities(brief),
      issues,
      research: await evidenceIndex(context, undefined, {
        conditional: !!brief.conditional?.length,
      }),
    };
  },
});

const refreshResearch = code({
  async fn(_, context) {
    return evidenceIndex(context);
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

async function locate(input: EditorialReview & { maps: string[] }, context: CodeContext) {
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
  async fn(
    data: Omit<EditorialReview, "research"> & { maps: string[]; original: boolean },
    context,
  ) {
    const input = await locate(
      { ...data, research: await loadResearch(context, data.draft) },
      context,
    );
    let result = await deliver(input, context);
    if (result.data.status === "saved" && data.original)
      result = { ...result, summary: result.summary + " 整理未通过，已保留独立审核通过的原稿。" };
    if (result.data.status === "saved" && input.invalidCatalog) {
      result = {
        ...result,
        summary: result.summary + " 部分地名表内容不可用，请检查文件或重复地点。",
      };
    }
    return result;
  },
});

export default workflow({ inputSchema: loomInputSchema, outputSchema: resultSchema })
  .step("load", load)
  .step("orient", orient, { input: (data) => JSON.stringify(data) })
  .map(
    "seed",
    ({ requests }, { steps }): Discovery => ({
      trip: { ...steps.load!, requests, turns: [], changes: [] },
      issues: [],
      done: false,
    }),
  )
  .repeat(
    "explore",
    (flow) =>
      flow
        .step("interpret", scope, {
          input: (input) =>
            JSON.stringify({
              trip: input.trip,
              previous: input.brief,
              priorChoices: priorChoices(input.trip),
            }),
        })
        .step("checkIntent", confirm, {
          input: (brief, { loop }) => ({ brief, state: loop.input }),
          route: {
            select: (v) => (v.issues.length ? "fix" : "ok"),
            cases: { fix: "correctIntent", ok: "propose" },
          },
        })
        .step("correctIntent", scope, {
          input: ({ brief, issues }, { loop: { input } }) =>
            JSON.stringify({
              trip: input.trip,
              previous: input.brief,
              priorChoices: priorChoices(input.trip),
              invalid: brief,
              issues,
            }),
        })
        .step("checkCorrection", confirm, {
          input: (brief, { loop }) => ({ brief, state: loop.input }),
          route: {
            select: (v) => (v.issues.length ? "stop" : "ok"),
            cases: { stop: "advance", ok: "propose" },
          },
        })
        .step("propose", propose, {
          input: ({ brief, trip, research }) => JSON.stringify({ brief, trip, research }),
          route: {
            select: (proposal, { steps }) => {
              const { brief, trip } = steps.checkCorrection ?? steps.checkIntent!;
              if (
                brief.request !== "guide" ||
                brief.mode === "free" ||
                brief.stop ||
                /\/stop\b/iu.test(trip.turns?.at(-1)?.answer ?? trip.prompt) ||
                proposal.conflict ||
                question(proposal, brief.needs)
              )
                return "ready";
              const count = brief.mode === "area" ? 1 : (brief.dayCount ?? brief.dates.length);
              return proposal.outline?.length === count ? "ready" : "missing";
            },
            cases: { ready: "preflight", missing: "estimateRoute" },
          },
        })
        // A missing estimate is the planner's omission. Repair it before deciding
        // whether there is a real tradeoff to take back to the traveler.
        .step("estimateRoute", estimateRoute, {
          input: (proposal, { steps }) => {
            const { brief, trip } = steps.checkCorrection ?? steps.checkIntent!;
            return JSON.stringify({ brief, trip, proposal });
          },
        })
        .step("preflight", preflight, {
          input: (_, { steps }) => {
            const { brief, trip } = steps.checkCorrection ?? steps.checkIntent!;
            const proposal = { ...steps.propose!, ...steps.estimateRoute };
            return { proposal, brief, trip };
          },
        })
        .step("checkOffer", checkOffer, {
          input: ({ offer }, { steps }) => ({
            offer,
            trip: (steps.checkCorrection ?? steps.checkIntent!).trip,
          }),
          route: {
            select: (issues, { steps }) =>
              issues.length || !steps.preflight!.offer ? "finish" : "ask",
            cases: { finish: "advance", ask: "decide" },
          },
        })
        .step(
          "decide",
          ask(({ steps }) => steps.preflight!.offer!),
        )
        .step("advance", advance, {
          input: (_, { steps }) => {
            const checked = steps.checkCorrection ?? steps.checkIntent!;
            return {
              trip: checked.trip,
              brief: steps.preflight?.brief ?? checked.brief,
              issues: steps.checkOffer ?? checked.issues,
              ...(steps.preflight ? { proposal: steps.preflight.proposal } : {}),
              ...(steps.decide ? { answer: steps.decide.value } : {}),
            };
          },
        }),
    { max: maxAnswers + 1, until: (state) => state.done, onLimit: "unconfirmed" },
  )
  .step("hints", planningInput, {
    route: {
      select: (v) => (v.issues.length ? "stop" : v.study ? "study" : "ok"),
      cases: { stop: "unconfirmed", study: "studyRoute", ok: "current" },
    },
  })
  .step("studyRoute", studyRoute, {
    input: ({ priority, research }, { steps }) =>
      JSON.stringify({ ...steps.explore!, priority, research }),
  })
  .step("refreshResearch", refreshResearch, { input: () => ({}) })
  .map("current", (_, { steps }) => {
    const { brief, trip, proposal } = steps.explore!;
    return {
      trip: { ...trip, assumptions: proposal?.assumptions ?? [] },
      brief: {
        ...brief!,
        focus: proposal?.focus ?? brief!.focus,
        ...(proposal?.experience ? { experience: proposal.experience } : {}),
      },
      proposal: proposal!,
    };
  })
  .map("planning", (current, { steps }) => ({
    ...current,
    priority: steps.hints!.priority!,
    research: steps.refreshResearch ?? steps.hints!.research!,
    ...(steps.studyRoute && { study: steps.studyRoute }),
  }))
  .step("plan", plan, { input: (input) => JSON.stringify(input) })
  .step("review", review, {
    input: ({ draft }, { steps }) => ({
      ...steps.current!,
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
      steps.examine!.briefConflict
        ? [
            "原话和方案有分歧，未交付。请在新请求中确认目的地、交通、可用时长和必须保留的安排，或仅要求比较。",
          ]
        : issues,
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
      const { packet, ...feedback } = steps.checkDraft ?? steps.review!;
      return JSON.stringify({ ...steps.planning!, ...feedback, issues });
    },
  })
  .step("reviewRepair", review, {
    input: ({ draft }, { steps }) => ({
      ...steps.current!,
      draft,
      author: "repair",
    }),
    route: {
      select: (v) => (v.packet ? "ready" : "fix"),
      cases: { ready: "examineRepair", fix: "correctRepair" },
    },
  })
  // A revised draft has the same structural and per-author source obligations
  // as the first draft. A technical correction still needs a new independent review.
  .step("correctRepair", plan, {
    input: ({ packet, ...feedback }, { steps }) =>
      JSON.stringify({
        ...steps.planning!,
        ...feedback,
        issues: [...steps.assessment!, ...feedback.issues],
      }),
  })
  .step("checkRepair", review, {
    input: ({ draft }, { steps }) => ({
      ...steps.current!,
      draft,
      author: "correctRepair",
    }),
    route: {
      select: (v) => (v.packet ? "ready" : "stop"),
      cases: { ready: "examineRepair", stop: "unconfirmed" },
    },
  })
  .step("examineRepair", audit, { input: (v) => v.packet })
  .step("reassessment", verdict, {
    output: (issues, { steps }) => {
      if (!issues.length) return [];
      // Keep private reviewer text local. Offer a concrete next step for
      // unresolved journey conditions without presenting a rejected route.
      const brief = steps.current!.brief;
      if ((brief.conditional?.length || brief.openChecks?.length) && brief.mode !== "free") {
        const overnight = (brief.dayCount ?? brief.dates.length) > 1;
        return [
          "仍无法确认全程衔接，未交付。请核对出行日期、抵离时限和首末班或通行窗口。" +
            (overnight ? "还需核对住宿点、夜间返房和次日出发条件。" : "") +
            "可带上已知条件重新规划，或先要求只比较方向和待核事项。",
        ];
      }
      return ["部分旅行要求或依据仍无法核实，请检查所选体验与限制。"];
    },
    input: (result, { steps }) => ({
      reviewer: "examineRepair",
      result,
      brief: steps.current!.brief,
      reviewed: steps.checkRepair ?? steps.reviewRepair!,
    }),
    route: {
      select: (issues, { steps }) =>
        issues.length
          ? "stop"
          : "decision" in (steps.checkRepair ?? steps.reviewRepair!).draft
            ? "answer"
            : "guide",
      cases: { stop: "unconfirmed", answer: "save", guide: "approved" },
    },
  })
  .map("approved", (_, { steps }) => {
    const { draft } = steps.checkRepair ?? steps.reviewRepair ?? steps.checkDraft ?? steps.review!;
    if ("decision" in draft) throw new Error("仅行程需要整理为指南");
    return draft;
  })
  .step("guide", guide, {
    input: (draft, { steps }) => JSON.stringify({ brief: steps.current!.brief, draft }),
  })
  .step("edit", edit, {
    input: (edits, { steps }) => ({ edits, draft: steps.approved! }),
    route: {
      select: (v) => (v.issues.length ? "retry" : v.changed ? "check" : "ok"),
      cases: { retry: "correctEdition", check: "checkEdition", ok: "save" },
    },
  })
  // Only retry rejected wording against the original approved copy. The
  // edited version must still pass both validation and independent review.
  .step("correctEdition", guide, {
    input: ({ issues }, { steps }) =>
      JSON.stringify({ brief: steps.current!.brief, draft: steps.approved!, issues }),
  })
  .step("retryEdit", edit, {
    input: (edits, { steps }) => ({ edits, draft: steps.approved! }),
    route: {
      // An inadmissible patch is discarded in full. Route the immutable,
      // already independently approved original through normal delivery checks.
      select: (v) => (v.changed ? "check" : "ok"),
      cases: { check: "checkEdition", ok: "save" },
    },
  })
  .step("checkEdition", review, {
    input: ({ draft }, { steps }) => ({
      ...steps.current!,
      draft,
      approved: steps.approved!,
      author: steps.checkRepair
        ? "correctRepair"
        : steps.reviewRepair
          ? "repair"
          : steps.checkDraft
            ? "correctDraft"
            : "plan",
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
      original: !!steps.retryEdit?.issues.length,
      draft: steps.retryEdit?.issues.length
        ? steps.approved!
        : (steps.retryEdit?.draft ??
          steps.edit?.draft ??
          (steps.checkRepair ?? steps.reviewRepair ?? steps.checkDraft ?? steps.review!).draft),
      notes: steps.current!.trip.notes,
      words: words(steps.current!.trip),
      maps: input.files?.filter(isGazetteer) ?? [],
    }),
    route: "[END_WORKFLOW]",
  })
  .map("unconfirmed", (failure) =>
    needsRevision("issues" in failure ? [...failure.issues] : [...failure]),
  )
  .build();
