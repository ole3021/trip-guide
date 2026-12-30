import { isDeepStrictEqual } from "node:util";
import type { WorkflowView } from "@intloom/loom-sdk";
import { checkCalendar } from "./calendar.ts";
import type { Brief, Need } from "./contract.ts";

const selectable = ["experience", "alternative", "support"];

type Choice = NonNullable<Need["choice"]>;
export type Proposal = {
  assumptions?: string[] | undefined;
  primary: string;
  comparisons: string[];
  choices?: (Choice & { need?: string })[] | undefined;
  question?: string | undefined;
  offeredDays?: number;
};

type View = WorkflowView<Proposal, {}>["input"] | undefined;
type Needs = WorkflowView<Need[], {}>["input"];

export type Turn = {
  turnId: string;
  offeredDays?: number;
  candidates: readonly string[];
  assumptions?: readonly string[];
  rejected?: string;
  context: string;
  question: string;
  answer: string;
  optionGroups?: readonly { id: string; codes: readonly string[] }[];
};
export type Conversation = {
  prompt: string;
  notes: readonly string[];
  today: string;
  requests?: readonly { id: string; quote: string; open: boolean }[];
  turns?: readonly Turn[];
  changes?: readonly Change[];
  assumptions?: readonly string[];
};

export type Change = {
  field: string;
  before: string | null;
  after: string | null;
  turnId: string;
  quote: string;
};

// Count actual offers by stable decision, even when the questions were reworded.
// This is a prompt for reassessment, never evidence of permission.
export function priorChoices(trip: Conversation) {
  const offers = new Map<string, string[]>();
  for (const turn of trip.turns ?? [])
    for (const group of turn.optionGroups ?? []) {
      const seen = offers.get(group.id) ?? [];
      seen.push(turn.turnId);
      offers.set(group.id, seen);
    }
  return Array.from(offers, ([need, turns]) => ({ need, turns }));
}

// Distinguish an authorized duration from a refusal to discuss alternatives.
// Offer the smallest change once, only for a time tradeoff identified by the
// planner. The itinerary still has its original length until a new answer.
export function conflictQuestion(
  conflict: { kind: "time" | "fixed" | "other"; question: string },
  followUp: string | undefined,
  brief: Brief,
  trip: Conversation,
) {
  const canAsk =
    conflict.kind === "time" &&
    brief.mode === "day" &&
    !!brief.dayCount &&
    brief.dayCount > 1 &&
    brief.request !== "question" &&
    !brief.stop &&
    !brief.dates.length &&
    !brief.fixed.length &&
    !brief.limits.some((l) => l.day === brief.dayCount && l.scope !== "onsite" && l.available) &&
    !trip.turns?.some((turn) => turn.offeredDays !== undefined) &&
    !trip.changes?.some((change) => change.field === "dayCount");
  const days = canAsk ? brief.dayCount! + 1 : undefined;
  const alternative = days
    ? "若天数能调整，可以改为" +
      days +
      "天、多住一晚，重新核算能否兼顾体验和休息。愿意的话请说明可用天数，否则仍按原时长。"
    : undefined;
  return {
    question: [...new Set([conflict.question, alternative, followUp].filter(Boolean))].join("\n"),
    ...(days ? { offeredDays: days } : {}),
  };
}

function present(view: View, needs: Needs) {
  const candidates = view ? [view.primary, ...view.comparisons] : [];
  const context = candidates.map((s, i) => "方案" + (i + 1) + " · " + s);
  // A missing proposed replacement never drops an unresolved preference.
  const choices = new Map<string, WorkflowView<Choice, {}>["input"]>();
  for (const need of needs) if (need.choice) choices.set(need.id, need.choice);
  for (const item of view?.choices ?? []) {
    const id = "need" in item && typeof item.need === "string" ? item.need : undefined;
    const known = needs.find((n) => n.id === id);
    // A new decision (e.g. travel mode) can be discovered during exploration.
    if (
      known &&
      !(
        selectable.includes(known.task) &&
        (known.decision === "unresolved" ||
          (known.decision === "preference" &&
            (known.origin === "prompt" || known.origin === "notes")))
      )
    )
      continue;
    choices.set(id ?? item.question, item);
  }
  if (!choices.size && !view?.question) return;
  // Bind each code to the exact need shown in this round. A follow-up
  // can contain fewer groups, so "A" may refer to a different need.
  const optionGroups = [...choices].map(([id, item], i) => ({
    id,
    codes: item.options.map(
      (_, j) => (choices.size > 1 ? String(i + 1) : "") + String.fromCharCode(65 + j),
    ),
  }));
  const groups = [...choices.values()].map(
    (item, i) =>
      item.question +
      "\n" +
      item.options
        .map(
          (option, j) =>
            optionGroups[i]!.codes[j] +
            " · " +
            option.replace(/^(?:\d+)?[A-D][.、．:：)）·]\s*/iu, ""),
        )
        .join("\n"),
  );
  return {
    candidates,
    optionGroups,
    ask: {
      mode: "text" as const,
      context: [...context, ...groups].join("\n\n") || "再选一个方向",
      question: [
        ...(groups.length ? ["请按喜欢的方向选择。"] : []),
        view?.question,
        "可以直接回答、说明不合适的原因或授权代选。输入 /stop 只看有条件的建议。",
      ]
        .filter(Boolean)
        .join("\n"),
    },
  };
}

export function question(view: View, needs: Needs = []) {
  return present(view, needs)?.ask;
}

export function answered(view: View, needs: Needs, answer: string, index = 0): Turn {
  const { ask, candidates, optionGroups } = present(view, needs)!;
  return {
    ...ask,
    ...(view?.offeredDays ? { offeredDays: view.offeredDays } : {}),
    turnId: "turn-" + (index + 1),
    candidates,
    answer,
    optionGroups,
    ...(view?.assumptions ? { assumptions: view.assumptions } : {}),
  };
}

const decisions: Record<Need["task"], readonly Need["decision"][]> = {
  experience: ["preference", "confirmed", "delegated", "unresolved"],
  alternative: ["preference", "confirmed", "delegated", "unresolved"],
  support: ["preference", "confirmed", "delegated", "unresolved"],
  fixed: ["confirmed"],
  answer: ["confirmed"],
  constraint: ["constraint"],
  excluded: ["excluded"],
  background: ["background"],
};

// Literal option codes must match their own group. Review interprets free text.
function matchesChoice(need: Need, turn: Turn) {
  const quote = need.quote.normalize("NFKC").toUpperCase();
  if (!/^\d*[A-D](?:[\s、,/和与及+&]+\d*[A-D])*$/u.test(quote)) return true;
  const selected = quote.match(/\d*[A-D]/gu)!;
  const given: readonly string[] =
    turn.answer
      .normalize("NFKC")
      .toUpperCase()
      .match(/\d*[A-D]/gu) ?? [];
  const group = turn.optionGroups?.find((item) => item.id === need.id);
  return !!group && selected.every((code) => group.codes.includes(code) && given.includes(code));
}

function commitment(need: Need, brief: Brief) {
  const { query, choice, ...decision } = need;
  return { ...decision, fixed: brief.fixed.find((f) => f.id === need.fixedId) };
}

const protectedFields = ["mode", "dates", "dayCount", "limits", "budget", "request"] as const;
type Protected = (typeof protectedFields)[number];

// Codes authorize only the option actually displayed. A plain agreement needs
// an explicit question about that field. Meaning and negation are audited separately.
function supports(field: Protected, need: Need, turn: Turn, brief: Brief) {
  if (!need.fields?.includes(field)) return false;
  const agreement = /^(?:好[的啊]?|行|同意|可以|没问题|是的?|yes|ok|\d*[A-D])(?:[。！.!])?$/iu.test(
    need.quote.trim(),
  );
  const group = turn.optionGroups?.find((g) => g.id === need.id);
  const option = group?.codes.includes(need.quote.toUpperCase())
    ? turn.context.split("\n").find((line) => line.startsWith(need.quote.toUpperCase() + " · "))
    : undefined;
  // A bare yes in a multi-part tradeoff could mean either alternative.
  // The added question must never authorize changes to dates or limits either.
  if (turn.offeredDays && agreement && !option) return false;
  const source = agreement ? (option ?? turn.question) : need.quote;
  if (field === "dayCount" && brief.mode === "day") {
    const n = brief.dayCount ?? brief.dates.length;
    const names = ["", "一", "[二两]", "三", "四", "五", "六", "七", "八", "九", "十"];
    return new RegExp(
      "(?:^|[^0-9])(?:" + n + (names[n] ? "|" + names[n] : "") + ")\\s*(?:天|日游|days?)",
      "iu",
    ).test(source.normalize("NFKC"));
  }
  const markers = {
    dates: /日期|[年月日号周天]|date|day|\d[-/]/iu,
    dayCount: /天|日|日期|day|date/iu,
    mode: /按天|分区|清单|天|日程|行程|day|area|list/iu,
    limits: /时间|时|分|点|步行|走|早|晚|全程|景区|[0-9]:|hour|min|walk|time/iu,
    budget: /预算|元|块|钱|费用|[¥￥$]|budget|cost/iu,
    request: /指南|攻略|行程|建议|比较|对比|方案|只问|guide|plan|compare/iu,
  };
  return markers[field].test(source);
}

// Supplying dates for the same numbered days changes their representation.
// Compare day-scoped commitments and limits by position before asking for a
// second authorization to change their content.
function numbered<T extends { day?: number | undefined; date?: string | undefined }>(
  value: T,
  dates: string[],
) {
  const { date, day, ...rest } = value;
  return { ...rest, day: date ? dates.indexOf(date) + 1 : day };
}

function numberedLimits({ limits, dates, dayCount }: Brief) {
  // Called only for a same-length transition where one side has dates.
  // Merge a common limit and any stricter day-specific constraint.
  const rows = limits.map((limit) => numbered(limit, dates));
  return Array.from({ length: dayCount ?? dates.length }, (_, i) =>
    ["full", "onsite"].map((scope) => {
      const active = rows.filter(
        (l) => (l.scope ?? "full") === scope && (!l.day || l.day === i + 1),
      );
      return {
        maxMinutes: Math.min(...active.map((l) => l.maxMinutes ?? Infinity)),
        maxWalkingMinutes: Math.min(...active.map((l) => l.maxWalkingMinutes ?? Infinity)),
        maxDrivingMinutes: Math.min(...active.map((l) => l.maxDrivingMinutes ?? Infinity)),
        maxCyclingMinutes: Math.min(...active.map((l) => l.maxCyclingMinutes ?? Infinity)),
        maxTransitMinutes: Math.min(...active.map((l) => l.maxTransitMinutes ?? Infinity)),
        start:
          active
            .map((l) => l.available?.start ?? "")
            .sort()
            .at(-1) ?? "",
        end: active.map((l) => l.available?.end ?? "24:00").sort()[0] ?? "24:00",
      };
    }),
  );
}

// An unchanged need is a reference to one confirmed snapshot. Only the
// interpreter can propose changes, and the normal turn and quote checks
// still apply after expansion. Never search past a rejected revision.
export function expandNeeds(updates: readonly (Need | string)[], previous?: Brief) {
  const prior = new Map(previous?.needs?.map((n) => [n.id, n]));
  const needs: Need[] = [];
  const issues: string[] = [];
  for (const item of updates) {
    const need = typeof item === "string" ? prior.get(item) : item;
    if (need) needs.push(need);
    else issues.push("只能用上一轮已经核对过的需求编号。新需求和变更须写完整内容。");
  }
  return { needs, issues };
}

function guideAnchor(brief: Brief, id: string) {
  if (brief.request !== "guide" || !brief.anchors) return;
  if (brief.anchors.destination === id) return "destination";
  if (brief.mode !== "free" && brief.anchors.transport === id) return "transport";
}

// A preference is enough to compare directions. A guide needs a specific
// decision or delegation. Keep the original statement intact and add a
// pending question. The proposal can offer more concrete choices.
export function clarifyGuideAnchors(brief: Brief): Brief {
  if (!brief.needs || brief.request !== "guide") return brief;
  const needs = brief.needs.map((need): Need => {
    const key = guideAnchor(brief, need.id);
    if (!key || need.decision !== "preference" || !selectable.includes(need.task)) return need;
    const choice =
      key === "destination"
        ? {
            question: "有想去或不想去的具体地方、一定要体验的内容吗？",
            options: ["我来说明具体去处、想做的事或排除项", "请按已有偏好代选目的地，说明取舍"],
          }
        : {
            question: "往返和当地转场希望怎么走？",
            options: ["我来说明交通方式和限制", "请按已有偏好代选交通，说明取舍"],
          };
    return { ...need, decision: "unresolved", choice: need.choice ?? choice };
  });
  return { ...brief, needs };
}

export function changesSince(brief: Brief, trip: Conversation, previous: Brief) {
  const issues: string[] = [];
  const changes: Change[] = [];
  const turn = trip.turns?.at(-1);
  const current = brief.needs ?? [];
  const prior = previous.needs ?? [];
  const dateOwner =
    turn && !isDeepStrictEqual(previous.dates, brief.dates)
      ? current.find((n) => n.origin === turn.turnId && supports("dates", n, turn, brief))
      : undefined;
  const calendarChange =
    dateOwner &&
    brief.mode === "day" &&
    previous.mode === "day" &&
    (brief.dayCount ?? brief.dates.length) === (previous.dayCount ?? previous.dates.length);
  function record(field: string, before: unknown, after: unknown, owner?: Need) {
    if (isDeepStrictEqual(before, after)) return;
    if (
      !turn ||
      !owner ||
      owner.origin !== turn.turnId ||
      !turn.answer.includes(owner.quote) ||
      !matchesChoice(owner, turn)
    ) {
      issues.push(field + " 改动须关联本轮对应原话，其他决定原样保留。");
      return;
    }
    changes.push({
      field,
      before: JSON.stringify(before) ?? null,
      after: JSON.stringify(after) ?? null,
      turnId: turn.turnId,
      quote: owner.quote,
    });
  }
  for (const old of prior) {
    const next = current.find((n) => n.id === old.id);
    if (!next) {
      issues.push(old.id + " 仍需保留，已放弃的请明确标记。");
      continue;
    }
    if (
      old.fixedId &&
      next.task !== "fixed" &&
      !/(?:取消|撤|放弃|退[款票订]|改期|不[去留要]|自理|不用保留|cancel|drop|skip)/iu.test(
        next.quote,
      )
    )
      issues.push(old.id + " 须确认撤销或调整已定事项，不能由其他回答推断。");
    if (old.fixedId && next.task === "fixed" && old.fixedId !== next.fixedId)
      issues.push(old.id + " 不得改写已定事项的归属");
    const before = commitment(old, previous);
    const after = commitment(next, brief);
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const k = key as keyof typeof before;
      // Requiring a decision grants no authority. Only the state may reopen.
      // All other changed fields, including the expectation, still need proof.
      if (
        k === "decision" &&
        old.decision === "preference" &&
        next.decision === "unresolved" &&
        next.choice &&
        guideAnchor(brief, old.id)
      )
        continue;
      const sameVisit =
        calendarChange &&
        key === "fixed" &&
        before.fixed &&
        after.fixed &&
        isDeepStrictEqual(
          numbered(before.fixed, previous.dates),
          numbered(after.fixed, brief.dates),
        );
      record("needs." + old.id + "." + key, before[k], after[k], sameVisit ? dateOwner : next);
    }
  }
  for (const need of current)
    if (!prior.some((n) => n.id === need.id) && need.origin === turn?.turnId)
      record("needs." + need.id, undefined, commitment(need, brief), need);
  for (const field of protectedFields) {
    if (isDeepStrictEqual(brief[field], previous[field])) continue;
    const equivalent =
      calendarChange &&
      (field === "dayCount" ||
        (field === "limits" && isDeepStrictEqual(numberedLimits(previous), numberedLimits(brief))));
    const owner = equivalent
      ? dateOwner
      : current.find((n) => turn && n.origin === turn.turnId && supports(field, n, turn, brief));
    if (!owner)
      issues.push(
        field + " 请逐项给出日期、天数、预算、时间、步行上限或适用范围变更的本轮原话依据。",
      );
    else record(field, previous[field], brief[field], owner);
  }
  // Two dated itineraries both omit dayCount. Their length still needs
  // separate approval when adding or dropping days.
  if (previous.dates.length && brief.dates.length && previous.dates.length !== brief.dates.length) {
    const owner = current.find(
      (n) => turn && n.origin === turn.turnId && supports("dayCount", n, turn, brief),
    );
    record("dayCount", previous.dates.length, brief.dates.length, owner);
  }
  for (const key of ["destination", "transport"] as const) {
    const before = previous.anchors?.[key],
      after = brief.anchors?.[key];
    record(
      "anchors." + key,
      before,
      after,
      current.find((n) => n.id === (after ?? before)),
    );
  }
  return { issues, changes };
}

// A need is frozen after confirmation. Copying the current trip horizon into
// an unrelated expectation would make it a second, unauthorized calendar.
// Ask for a scope-neutral restatement before freezing it. Never rewrite a quote.
function copiedHorizon(need: Need, brief: Brief) {
  if (
    brief.mode !== "day" ||
    need.fields?.includes("dayCount") ||
    need.fields?.includes("dates") ||
    need.task === "fixed" ||
    need.task === "excluded"
  )
    return false;
  const count = brief.dayCount ?? brief.dates.length;
  if (count < 2) return false;
  const wording = need.expectation.normalize("NFKC");
  const quote = need.quote.normalize("NFKC");
  const numeral = ["", "", "[二两]", "三", "四", "五", "六", "七", "八", "九", "十"][count];
  const n =
    "(?<![第前后每一二两三四五六七八九十百0-9])(?:" + count + (numeral ? "|" + numeral : "") + ")";
  const length = new RegExp(n + String.raw`\s*(?:天|日游|[- ]?days?\b)`, "iu");
  if (length.test(quote)) return false;
  const tripLength = new RegExp(
    n +
      String.raw`\s*(?:天(?:内|[\p{Script=Han}]{0,6}(?:往返|行程|旅行|全程|自驾游|旅程|出行|假期))|日游|[- ]days?\s+(?:trip|journey|itinerary)\b)`,
    "iu",
  );
  return tripLength.test(wording);
}

export function assessNeeds(brief: Brief, trip: Conversation, previous?: Brief) {
  const issues = checkCalendar(brief);
  const needs = brief.needs ?? [];
  const ids = new Set(needs.map((n) => n.id));
  if (ids.size !== needs.length || !ids.size) issues.push("每项需求须有唯一标识。");
  for (const request of trip.requests ?? []) {
    const need = needs.find((n) => n.id === request.id);
    if (![trip.prompt, ...trip.notes].some((input) => input.includes(request.quote)))
      issues.push(request.id + " 初始摘录与用户材料不符");
    if (!need) issues.push(request.id + " 初始委托遗漏，已撤回也须标明");
    else if (request.open && !need.choice && (need.origin === "prompt" || need.origin === "notes"))
      issues.push(request.id + " 重要方向未定，须提供选项");
  }
  const revision = previous ? changesSince(brief, trip, previous) : { issues: [], changes: [] };
  issues.push(...revision.issues);
  const latest = trip.turns?.at(-1);
  if (brief.stop && !(latest?.answer ?? trip.prompt).includes(brief.stop))
    issues.push("停止追问需要本轮原话依据。");
  if (brief.rejected && !latest?.answer.includes(brief.rejected))
    issues.push("请保留本轮否决的实际原话。");
  if (
    latest &&
    /全否|都不(?:去|想|要|喜欢)|换一批|全部否决|none of these/iu.test(latest.answer) &&
    !brief.rejected
  )
    issues.push("请记录本轮否决和原因，提出不同方向。");
  if (brief.anchors) {
    for (const [key, id] of Object.entries(brief.anchors)) {
      const anchor = needs.find((n) => n.id === id);
      if (!id && (brief.request !== "guide" || (key === "transport" && brief.mode === "free")))
        continue;
      if (
        !anchor ||
        (brief.request === "guide" &&
          !["confirmed", "delegated", "constraint", "unresolved"].includes(anchor.decision))
      )
        issues.push(key + " 须指向具体决定、硬约束、明确代选或待决问题，不能依据推测定案。");
    }
    if (brief.anchors.destination && brief.anchors.destination === brief.anchors.transport)
      issues.push("目的地和交通须分别记录原话与授权。");
  }
  for (const need of needs) {
    const { origin, quote, fixedId, task } = need;
    // Participants survive a rescope. Copying the trip horizon into this
    // protected field would either freeze an obsolete duration or force
    // an unauthorized change of participant when the horizon changes.
    if (
      /(?:[零一二两三四五六七八九十百\d]+\s*(?:天|日游|晚|小时|分钟)|\d{1,2}:\d{2}|\d{4}[-年/]\d{1,2}|\b(?:\d+|one|two|three|four|five|six|seven)[ -]+(?:days?|nights?|hours?)\b)/iu.test(
        need.actor.normalize("NFKC"),
      )
    )
      issues.push(
        need.id +
          " 的 actor 只写适用人群。全程天数和日期沿用行程字段，个别时段限制请在需求说明或 limits 中保留。",
      );
    const turn = trip.turns?.find((t) => t.turnId === origin);
    const sources =
      origin === "notes" ? trip.notes : [origin === "prompt" ? trip.prompt : turn?.answer];
    if (!sources.some((source) => source?.includes(quote)))
      issues.push(need.id + " 的依据必须来自对应原话或实际回答。");
    else if (turn && !matchesChoice(need, turn)) issues.push(need.id + " 选项须对应本项实际分组");
    if (
      task === "fixed"
        ? !brief.fixed.some((f) => f.id === fixedId && quote.includes(f.name))
        : !!fixedId
    )
      issues.push(need.id + " 仅明确要保留的本人活动可关联已定事项。");
    if (copiedHorizon(need, brief))
      issues.push(
        need.id +
          " 的 expectation 重复了不属于本条原话的行程总天数。只写本项要求，通用范围改用全程。天数只在日历与实际授权该时长的需求保留。",
      );
    if (!decisions[task].includes(need.decision)) issues.push(need.id + " 决策状态与实际委托不符");
    if (
      (need.decision === "unresolved") !== !!need.choice ||
      (need.choice && brief.request === "question")
    )
      issues.push(need.id + " 只为未决重要体验提供选项，已有决定或单纯比较无需确认。");
  }
  for (const fixed of brief.fixed) {
    if (needs.filter((n) => n.fixedId === fixed.id).length !== 1)
      issues.push(fixed.id + " 已定事项须有一项独立的保留要求。");
  }
  return { issues: [...new Set(issues)], changes: revision.changes };
}

export function checkNeeds(brief: Brief, trip: Conversation, previous?: Brief) {
  return assessNeeds(brief, trip, previous).issues;
}

// Give independent requests their first source before secondary detail consumes the budget.
export function priorities(brief: Brief) {
  const needs = brief.needs ?? [];
  const queries = (tasks: Need["task"][]) =>
    needs.flatMap((n) => (tasks.includes(n.task) && n.query ? [n.query] : []));
  return [
    ...new Set([
      ...queries(["constraint", "fixed"]),
      ...queries(["experience", "answer", "support", "alternative"]),
    ]),
  ];
}
