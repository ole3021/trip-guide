import { code } from "@intloom/loom-sdk";
import { auditInput, auditIssues, type Audit } from "./audit.ts";
import type { Brief, Draft, EditorialReview } from "./contract.ts";
import type { Conversation } from "./decisions.ts";
import { clockText, pricesMatch, reservationRule } from "./evidence.ts";
import { publicTextIssues } from "./public.ts";
import { approvedCopy } from "./edition.ts";
import { indexResearch, loadResearch, readIds } from "./research-tools.ts";
import { canReview, prepareValidation } from "./validation.ts";

type Proposal = {
  brief: Brief;
  trip: Conversation;
  topics: string[];
  draft: EditorialReview["draft"];
};

export function words(trip: Conversation) {
  return [trip.prompt, trip.clarify?.answer, trip.decide?.answer, trip.refine?.answer].filter(
    (s): s is string => !!s,
  );
}

export function unreadSources(draft: EditorialReview["draft"], read: string[]) {
  const refs =
    "decision" in draft
      ? draft.options.flatMap((o) => o.facts.map((f) => f.sourceId))
      : [
          ...draft.activities.flatMap((a) => a.facts.map((f) => f.sourceId)),
          ...draft.arrangements.flatMap((a) => (a.announcement ? [a.announcement.sourceId] : [])),
        ];
  return [...new Set(refs)].filter((id) => !read.includes(id));
}

// A displayed choice can change the trip before a plan exists. Exact public conditions
// need an original already read by the proposing Agent. Retain traveler-supplied limits.
export const checkOffer = code({
  async fn(
    { offer, trip }: { offer: { context: string; question: string }; trip: Conversation },
    context,
  ) {
    const issues = publicTextIssues(offer);
    const ids = await readIds(context, "propose");
    const pages = ids.length ? (await loadResearch(context)).pages : [];
    const sources = pages.filter((p) => ids.includes(p.id) && p.lookup !== "experience");
    const original = [...words(trip), ...trip.notes].join("。");
    for (const line of (offer.context + "\n" + offer.question).split(/[。；，,;\n]/u)) {
      const rule = reservationRule(line);
      const times = clockText(line).match(/\d\d:\d\d|\d{4}-\d{2}-\d{2}|\d{1,2}月\d{1,2}日/gu) ?? [];
      if (!rule && !times.length && pricesMatch(line, "")) continue;
      if (
        !rule &&
        times.every((t) => clockText(original).includes(t)) &&
        pricesMatch(line, original)
      )
        continue;
      if (
        !sources.some(
          ({ text }) =>
            times.every((t) => clockText(text).includes(t)) &&
            pricesMatch(line, text) &&
            (!rule || text.split(/[。；\n]/u).some((s) => reservationRule(s) === rule)),
        )
      ) {
        issues.push("选择涉及尚未核实的日期、时刻、费用或预约条件，请先核实或只比较体验方向。");
        break;
      }
    }
    return issues;
  },
});

// Only Code hydrates all originals. Planning and review have separate, per-step read receipts.
export const review = code({
  async fn(input: Proposal & { author: string; approved?: Draft }, context) {
    const { trip, brief, topics, draft, author, approved } = input;
    const research = await loadResearch(context);
    const candidate = {
      brief,
      topics,
      draft,
      research,
      notes: [...trip.notes],
      words: words(trip),
    };
    const report = await prepareValidation(candidate, context);
    const unread = unreadSources(draft, await readIds(context, author));
    const issues = [
      ...report.issues.map((issue) => issue.reason),
      ...unread.map((id) => id + " 引用前须在本轮用 readEvidence 核实原文"),
    ];
    return {
      draft,
      issues,
      findings: report.issues,
      research: indexResearch(research),
      packet:
        !unread.length && canReview(report)
          ? auditInput(trip, candidate, approved && approvedCopy(approved))
          : "",
    };
  },
});

export const verdict = code({
  async fn(
    input: {
      reviewer: string;
      result: Audit;
      brief: Brief;
      reviewed: { draft: EditorialReview["draft"]; issues: string[]; research: { gaps: string[] } };
    },
    context,
  ) {
    const {
      reviewer,
      result,
      brief,
      reviewed: { draft, issues, research },
    } = input;
    const unread = unreadSources(draft, await readIds(context, reviewer));
    // auditIssues inspects visible text and gaps only. No model can waive a Code failure.
    return [
      ...new Set([
        ...issues,
        ...unread.map((id) => id + " 独立审核未读取所引原文，须重新核对"),
        ...auditIssues({ brief, draft, research: { pages: [], gaps: research.gaps } }, result),
      ]),
    ];
  },
});
