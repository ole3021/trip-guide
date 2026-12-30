import { code } from "@intloom/loom-sdk";
import { auditInput, auditIssues, type Audit } from "./audit.ts";
import type { Brief, Draft, EditorialReview } from "./contract.ts";
import type { Conversation } from "./decisions.ts";
import { clockText, pricesMatch, reservationRule, transportSchedule } from "./evidence.ts";
import { privateLabel, publicTextIssues } from "./public.ts";
import { approvedCopy } from "./edition.ts";
import { evidenceIndex, indexResearch, loadResearch, readIds } from "./research-tools.ts";
import { corroborates, routeSourceIds, timetable } from "./route.ts";
import { resolveSpans } from "./source-spans.ts";
import { canReview, prepareValidation } from "./validation.ts";

type Proposal = {
  brief: Brief;
  trip: Conversation;
  draft: EditorialReview["draft"];
};

export function words(trip: Conversation) {
  return [trip.prompt, ...(trip.turns ?? []).map((t) => t.answer)].filter(Boolean);
}

export function unreadSources(draft: EditorialReview["draft"], read: string[]) {
  const refs =
    "decision" in draft
      ? draft.options.flatMap((o) => o.facts.map((f) => f.sourceId))
      : [
          ...draft.activities.flatMap((a) => a.facts.map((f) => f.sourceId)),
          ...draft.arrangements.flatMap((a) => (a.announcement ? [a.announcement.sourceId] : [])),
          ...routeSourceIds(draft),
        ];
  return [...new Set(refs)].filter((id) => !read.includes(id));
}

const timeOrDate = /\d\d:\d\d|\d{4}-\d{2}-\d{2}|\d{1,2}月\d{1,2}[日号]/gu;
const publicCondition =
  /开放|营业|开馆|闭馆|开园|闭园|入园|入场|停运|售票|检票|场次|演出|预约|班次|日出|日落|开门|关门|opens?|closes?|admission/iu;
const hypothetical = /^(?:如果|假如|假设|若|一旦|if\b)/iu;

// Ask whether the traveler can move a personal boundary. Match the entire
// question so a willingness marker cannot waive a factual claim in its tail.
function personalTimeQuestion(line: string, option = false) {
  const clause = clockText(line).trim().replace(timeOrDate, "@");
  if (
    /^(?:can|could|would) you (?:be (?:willing|able) to |prefer to )?(?:leave|depart|return|start) (?:at|by|before|after|on) @\??$/iu.test(
      clause,
    )
  )
    return true;
  const compact = clause
    .replace(/\s+/gu, "")
    .replace(hypothetical, "")
    .replace(/^(?:请问)?(?:你们?|您)?(?:更)?/u, "");
  if (!option && !/^(?:是否|能否|能不能|可否|可不可以|愿意|能接受)|(?:吗|么|[？?])$/u.test(compact))
    return false;
  const actions = compact
    .replace(/^(?:是否|能否|能不能|可否|可不可以)/u, "")
    .replace(/^(?:愿意|可以|方便|能接受|接受|能|想|希望|偏好|倾向)/u, "")
    .replace(/@(?:还是|或|至|到|[-–—])@/u, "@")
    .replace(
      /[，,]?(?:你们?|您)?(?:能否接受|能接受|可以接受|愿意|可以|方便|更?合适|行)?(?:吗|么)?[？?]?$/u,
      "",
    )
    .split(/[，,、]/u);
  return actions.every((action) => {
    const move = action.replace(
      /^(?:第[一二三四五六七八九十\d]+天)?(?:在|于|最早|最晚|不晚于)?(?:早上|清晨|凌晨|上午|下午|傍晚|晚上)?@(?:左右|之前|之后|前|后)?/u,
      "",
    );
    if (move === action) return false;
    return (
      (!move && option) ||
      /^(?:从(?:酒店|住处|家里?|住宿点))?(?:自驾|开车|驾车)?(?:出发|启程|动身|出行|返程|回程|返回|回来|回去|出门|起床|回家|回酒店)$/u.test(
        move,
      )
    );
  });
}

// Lettered answers inherit only an explicit personal time question. A public
// timetable or a new condition in an option must still be checked verbatim.
function offerSentences(displayed: string) {
  let heading = "";
  return displayed.split("\n").flatMap((row) => {
    const option = /^\d*[A-D] · (.+)$/u.exec(row);
    if (!option) heading = row;
    else if (
      personalTimeQuestion(heading.replace(/几点|何时|哪天|什么时间|哪个时段/u, "@")) &&
      personalTimeQuestion(option[1]!.replace(/。$/u, ""), true)
    )
      return [];
    const prefix =
      option && (publicCondition.test(heading) || transportSchedule.test(heading))
        ? heading + "，"
        : "";
    return row.split(/[。；;]|(?<=[？?])/u).map((s) => prefix + s);
  });
}

function offeredReservation(line: string, sentence: string) {
  // "If a reservation is required, would you go?" is a preference. In
  // "Reservations are required. Is that OK?" the premise still needs proof.
  const consent =
    /(?:是否|能否|可否|能|可以)?(?:愿意|接受|同意|介意)|(?:可以|方便|行)吗|would you|is that ok/iu;
  if (hypothetical.test(line.trim()) && consent.test(sentence)) return;
  return reservationRule(line) ?? reservationRule(line.split(consent)[0]!);
}

// A displayed choice can change the trip before a plan exists. Exact public conditions
// need an original already read by the proposing Agent. Retain traveler-supplied limits.
export const checkOffer = code({
  async fn(
    { offer, trip }: { offer: { context: string; question: string } | null; trip: Conversation },
    context,
  ) {
    if (!offer) return [];
    const issues = publicTextIssues(offer);
    const displayed = offer.context + "\n" + offer.question;
    if (privateLabel.test(displayed.normalize("NFKC")))
      issues.push("请从选项与问题中移除个人资料。");
    const ids = await readIds(context, "propose");
    const pages = ids.length ? (await loadResearch(context)).pages : [];
    const sources = pages.filter((p) => ids.includes(p.id) && p.lookup !== "experience");
    const original = [...words(trip), ...trip.notes].join("。");
    for (const sentence of offerSentences(displayed)) {
      if (personalTimeQuestion(sentence)) continue;
      const departures = timetable(sentence);
      const official = publicCondition.test(sentence);
      for (const line of sentence.split(/[，,]/u)) {
        const rule = offeredReservation(line, sentence);
        const times: string[] = clockText(line).match(timeOrDate) ?? [];
        if (!rule && !times.length && pricesMatch(line, "")) continue;
        // A requested return deadline is not evidence for a published departure.
        const scheduled = departures.filter(({ time }) => times.includes(time));
        if (
          !rule &&
          !scheduled.length &&
          (!official || hypothetical.test(sentence.trim())) &&
          pricesMatch(line, "") &&
          personalTimeQuestion(line)
        )
          continue;
        if (
          !rule &&
          !scheduled.length &&
          !official &&
          times.every((t) => clockText(original).includes(t)) &&
          pricesMatch(line, original)
        )
          continue;
        if (
          !sources.some(
            ({ text }) =>
              times.every((t) => clockText(text).includes(t)) &&
              pricesMatch(line, text) &&
              scheduled.every((claim) => corroborates(text, claim)) &&
              (!rule || text.split(/[。；\n]/u).some((s) => reservationRule(s) === rule)),
          )
        ) {
          issues.push("选择涉及尚未核实的日期、时刻、费用或预约条件，请先核实或只比较体验方向。");
          return issues;
        }
      }
    }
    return issues;
  },
});

// Only Code hydrates all originals. Planning and review have separate, per-step read receipts.
export const review = code({
  async fn(input: Proposal & { author: string; approved?: Draft }, context) {
    const { trip, brief, author, approved } = input;
    const research = await loadResearch(context, input.draft);
    const read = await readIds(context, author);
    const { draft, invalid } = resolveSpans(input.draft, research.pages, read);
    const candidate = {
      brief,
      draft,
      research,
      notes: [...trip.notes],
      words: words(trip),
    };
    const report = await prepareValidation(candidate, context);
    const unread = unreadSources(draft, read);
    const issues = [
      ...invalid.map(
        (id) => id + " 原文定位失败。请复读原文，选唯一的起止短语，或直接摘取有完整含义的短句。",
      ),
      ...report.issues.map((issue) => issue.reason),
      ...unread.map((id) => id + " 引用前须在本轮用 readEvidence 核实原文"),
    ];
    // The revising author may still have a final read left. Preserve only
    // current, unspent leads here, outside the independent audit packet.
    const { hits } = await evidenceIndex(context);
    return {
      draft,
      issues,
      findings: report.issues,
      calculation: report.timelines ?? report.totals,
      research: { ...indexResearch(research), ...(hits && { hits }) },
      packet:
        !unread.length && !invalid.length && canReview(report)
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
