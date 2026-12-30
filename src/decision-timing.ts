import { modeLimits, categories, categoryDurations, categorySummary, duration } from "./budgets.ts";
import type { WorkflowView } from "@intloom/loom-sdk";
import type { Brief, Decision, EditorialReview, Timing } from "./contract.ts";
import { applies, clockText } from "./evidence.ts";
import { reporter, type Finding } from "./findings.ts";
import { minutes } from "./schedule.ts";
import {
  flexibleStart,
  elapsedBounds,
  timeline,
  type TimelineRow,
  type TimelineSegment,
} from "./timeline.ts";

type Input<T> = WorkflowView<T, {}>["input"];
type Step = Input<Timing>["steps"][number];
const basis = { given: "题设", estimate: "估算", unknown: "待核", source: "据资料" };
const clock = (t?: string) => (t === undefined ? undefined : minutes(t));
const cap = (a?: number, b?: number) =>
  a === undefined ? b : b === undefined ? a : Math.min(a, b);

export function gateLines(timing?: Input<Timing>) {
  const gate = timing?.gate;
  return gate ? ["采用前核对 · " + gate.check, "条件不符 · " + gate.fallback] : [];
}

function openingWait({ earliestWaitMinutes, waitMinutes }: TimelineRow) {
  if (!earliestWaitMinutes && !waitMinutes) return "";
  const minimum = waitMinutes === null ? 0 : Math.min(earliestWaitMinutes, waitMinutes);
  return "另等 " + duration(minimum, earliestWaitMinutes);
}

// For a windowed connection, elapsed time and waiting are correlated.
// Use the same solver as onsite limits, with zero-duration endpoints at
// the preceding activity's finish and the following event's opening.
function elapsedToEvent(
  rows: readonly TimelineRow[],
  chain: readonly TimelineSegment[],
  first: number,
  last: number,
  from: "departure" | "start" | "finish",
) {
  const points = rows.slice(first, last + 2);
  const segments = chain.slice(first, last + 2);
  const entry = points[0]!;
  if (from === "finish") {
    points[0] = {
      ...entry,
      earliestStart: entry.earliestFinish,
      conservativeStart: entry.conservativeFinish,
    };
    segments[0] = { id: entry.id, minMinutes: 0, maxMinutes: 0 };
  } else if (from === "departure") {
    const origin = entry.earliestStart - entry.earliestWaitMinutes;
    points[0] = { ...entry, earliestStart: origin, conservativeStart: origin };
  }
  const next = chain[last + 1];
  if (next) segments[segments.length - 1] = { ...next, minMinutes: 0, maxMinutes: 0 };
  const { lower, upper } = elapsedBounds(points, segments, 0, segments.length - 1);
  return duration(lower, upper) + "（含另等）";
}

// Even without clocks, consecutive events give a measurable feasibility test.
// A bounded subtotal is never presented as a bound on an unverified wait.
function eventBudgets(
  { steps, from, to }: Input<Timing>,
  restStart: number,
  rows: readonly TimelineRow[],
  chain: readonly TimelineSegment[],
) {
  if (!steps.some((s) => s.anchor)) return [];
  // An overnight stay can dwarf the journey back. Split at the first
  // trailing rest without guessing an arrival time or changing any step.
  const boundary = (index: number) =>
    steps[index]?.anchor ?? (index === restStart ? "末段餐休开始" : undefined);
  const end = restStart < steps.length ? to + "（餐休结束）" : to;
  const lines: string[] = [];
  let previous = steps[0]?.anchor ?? from;
  const initialWait = openingWait(rows[0]!);
  if (steps[0]!.anchor && initialWait) lines.push(from + " → " + previous + " · " + initialWait);
  let start = 0;
  for (let i = 0; i < steps.length; i++) {
    const next = i === steps.length - 1 ? end : boundary(i + 1);
    if (!next) continue;

    // Anchors mark starts. Any wait for the next start belongs to the
    // approach, not to the activity that follows it. Show it separately
    // because a later arrival can absorb some or all of that wait.
    const order: string[] = [];
    const departure = start === 0 && !steps[0]!.anchor;
    if (departure && initialWait) order.push(initialWait);
    for (let j = start; j <= i; j++) {
      const step = steps[j]!;
      order.push(step.label + (step.maxMinutes === null ? "（核实实际用时）" : ""));
      const wait = rows[j + 1] && openingWait(rows[j + 1]!);
      if (wait) order.push(steps[j + 1]!.label + "前" + wait);
    }

    // Each activity must leave enough time for every
    // remaining step, including the return after the final named event.
    const tails: string[] = [];
    let low = 0,
      high = 0,
      open = false,
      waiting = false;
    for (let j = i; j >= start; j--) {
      const step = steps[j]!;
      waiting ||= !!rows[j + 1]?.earliestWaitMinutes;
      if (step.category === "activity" && (j < i || waiting)) {
        const remaining = waiting
          ? elapsedToEvent(rows, chain, j, i, "finish")
          : duration(low, open ? null : high);
        tails.push(step.label + "结束 → " + next + " · 后续全部环节 " + remaining);
      }
      low += step.minMinutes;
      high += step.maxMinutes ?? step.minMinutes;
      open ||= step.maxMinutes === null;
    }
    const budget =
      waiting || (departure && initialWait)
        ? elapsedToEvent(rows, chain, start, i, departure ? "departure" : "start")
        : duration(low, high) + (open ? "，另加待核段超出下限的用时，上限待核" : "");
    lines.push(
      previous + " → " + next + " · 分段预算 " + budget + " · 依次 " + order.join(" → "),
      ...tails.reverse(),
    );
    start = i + 1;
    previous = next;
  }
  return [
    "核对相邻节点的实际间隔。分段预算已含活动结束后的步骤和列出的等待，不要重复相加。另留延误余量，不足时按后文调整。",
    ...lines,
  ];
}

// The writer, the independent reviewer and the reader get the same arithmetic.
// An elapsed chain without a clock anchor must never imply a midnight departure.
export function evaluateTiming(brief: Input<Brief>, timing: Input<Timing>, nextStart?: string) {
  const { day, steps } = timing;
  const date = brief.dates[day - 1];
  const limits = brief.limits.filter(
    (l) => (!l.day || l.day === day) && (!l.date || l.date === date),
  );
  const full = limits.filter((l) => l.scope !== "onsite");
  const onsite = limits.filter((l) => l.scope === "onsite");
  const anchors = full.flatMap((l) => (l.available ? [minutes(l.available.start)] : []));
  const start = clock(timing.start) ?? (anchors.length ? Math.max(...anchors) : undefined);
  const max = Math.min(...full.map((l) => l.maxMinutes ?? Infinity));
  const issues: string[] = [];
  let restStart = steps.length;
  while (restStart > 0 && steps[restStart - 1]!.category === "rest") restStart--;
  // Midnight bounds the journey. A trailing block of rest may span two travel
  // days. Keep all actual windows and caps, including explicit rest deadlines.
  const overnight =
    brief.mode === "day" &&
    day < (brief.dayCount ?? brief.dates.length) &&
    restStart > 0 &&
    restStart < steps.length;
  const nextDate = brief.dates[day];
  const consecutive = !date || (nextDate && Date.parse(nextDate) - Date.parse(date) === 86400000);
  const following = overnight && consecutive && nextStart ? 1440 + minutes(nextStart) : undefined;
  const first = steps.findIndex((s) => s.onsite);
  const last = steps.map((s) => !!s.onsite).lastIndexOf(true);
  if (onsite.length && (first < 0 || steps.slice(first, last + 1).some((s) => !s.onsite)))
    issues.push("用 onsite 标出连续的现场范围，抵离另算");
  if (start !== undefined && anchors.some((n) => n > start))
    issues.push("不能早于给定的全程可用时段出发");
  const ids = new Set<string>();
  const chain: TimelineSegment[] = steps.map((s, i) => {
    const fixed = s.fixedId ? brief.fixed.find((f) => f.id === s.fixedId) : undefined;
    if (s.fixedId) {
      if (
        !fixed ||
        ids.has(s.fixedId) ||
        !s.label.includes(fixed.name) ||
        (fixed.day && fixed.day !== day) ||
        (fixed.date && fixed.date !== date)
      )
        issues.push("已定事项须按原名、日期绑定一次");
      ids.add(s.fixedId);
    }
    // Validate before solving. A malformed candidate must be correctable, never throw.

    if (s.maxMinutes !== null && s.minMinutes > s.maxMinutes) issues.push("用时下限不能大于上限");
    if ((s.maxMinutes === null) !== (s.basis === "unknown"))
      issues.push("无可靠上限的段用 unknown，maxMinutes 填 null");
    const row: TimelineSegment = {
      id: String(i + 1),
      minMinutes: s.minMinutes,
      maxMinutes: s.maxMinutes === null ? null : Math.max(s.minMinutes, s.maxMinutes),
      earliestStart: Math.max(
        clock(s.notBefore) ?? 0,
        clock(fixed?.entryTime ?? fixed?.window?.start) ?? 0,
      ),
      latestStart: cap(
        clock(s.startBy),
        fixed?.window ? Math.max(0, minutes(fixed.window.end) - 1) : clock(fixed?.entryTime),
      ),
      latestFinish: clock(s.finishBy),
    };
    if (i === first)
      for (const l of onsite)
        row.earliestStart = Math.max(row.earliestStart!, clock(l.available?.start) ?? 0);
    if (i === last)
      for (const l of onsite) row.latestFinish = cap(row.latestFinish, clock(l.available?.end));
    if (
      start === undefined &&
      (row.earliestStart ||
        row.latestStart !== undefined ||
        row.latestFinish !== undefined ||
        s.notBefore)
    )
      issues.push("使用钟点前需有题设或引文中的起算时刻，未知时用相对用时并在 gate 列出待核条件");
    if (overnight && i === restStart - 1) row.latestFinish = cap(row.latestFinish, 1440);
    if (i === steps.length - 1) {
      for (const l of full) {
        row.latestFinish = cap(row.latestFinish, clock(l.available?.end));
      }
      row.latestFinish = cap(row.latestFinish, overnight ? (following ?? 2880) : 1440);
    }
    return row;
  });
  const origin =
    !timing.start && start !== undefined && Number.isFinite(max)
      ? flexibleStart(start, chain, max)
      : (start ?? 0);
  const tail = chain.at(-1)!;
  const absoluteFinish = tail.latestFinish!;
  tail.latestFinish = Math.min(absoluteFinish, origin + max);
  const result = timeline(origin, chain);
  const departure = result.rows[0]!.latestStart;
  const requiredDeparture =
    start !== undefined &&
    departure !== null &&
    departure >= 0 &&
    departure < 1440 &&
    tail.latestFinish === absoluteFinish &&
    chain.some((x) => x.latestStart !== undefined || (x.latestFinish ?? 1440) < 1440)
      ? departure
      : undefined;
  const lower = result.earliestFinish - origin;
  const upper = result.conservativeFinish === null ? null : result.conservativeFinish - origin;
  const lines: string[] = [];
  const at = (m: number) =>
    start === undefined
      ? "起算后 " + m + " 分钟"
      : (m >= 2880 ? "第 " + (day + Math.floor(m / 1440)) + " 天 " : m >= 1440 ? "次日 " : "") +
        String(Math.floor(m / 60) % 24).padStart(2, "0") +
        ":" +
        String(m % 60).padStart(2, "0");
  let { status, firstIssue } = result;
  if (
    overnight &&
    following === undefined &&
    (result.conservativeFinish === null || result.conservativeFinish > 1440)
  ) {
    if (status === "estimated") status = "conditional";
    lines.push("末段餐休可能跨日，次日出发时间待核。请先核对休息结束与下一段出发能否衔接。");
  }
  // The onsite clock begins at actual entry. Waiting outside the site is excluded.
  if (first >= 0 && onsite.length) {
    const span = elapsedBounds(result.rows, chain, first, last);
    const limit = Math.min(...onsite.map((l) => l.maxMinutes ?? Infinity));
    if (
      status !== "impossible" &&
      (span.lower > limit || (status === "estimated" && (span.upper ?? 0) > limit))
    ) {
      const impossible = span.lower > limit;
      status = impossible ? "impossible" : "conditional";
      firstIssue = {
        id: String(last + 1),
        reason: "latest_finish",
        shortfallMinutes: (impossible ? span.lower : span.upper!) - limit,
      };
    }
    lines.push("现场用时 " + duration(span.lower, span.upper));
  }
  let cause: string | undefined;
  const active = modeLimits(full);
  if (modeLimits(onsite).length || (brief.mode === "free" && active.length))
    issues.push("累计交通上限只适用于含返程的有序路线");
  // Keep the first proven conflict. An estimated conflict can still give
  // way to independent evidence that a particular mode exceeds its cap.
  let proof =
    status === "impossible" &&
    steps
      .slice(0, Number(firstIssue!.id))
      .every((s) => s.basis === "given" || s.basis === "source");
  if (active.length && steps.some((s) => !s.category))
    issues.push("有累计交通上限时，试算中每个区段都须分类");
  const totals = categoryDurations(steps);
  for (const { mode, max } of active) {
    const total = totals.get(mode);
    if (!total) continue;
    lines.push(categories[mode] + "累计上限 " + max + " 分钟");
    const exceeded = total.min > max;
    if (
      proof ||
      (!exceeded && (status !== "estimated" || (total.max !== null && total.max <= max)))
    )
      continue;
    // A cap applies only to its mode. Unrelated estimates cannot disprove a
    // known overrun. Nor can extra estimated legs enlarge the proven deficit.
    const established = steps.reduce(
      (sum, s) =>
        sum +
        (s.category === mode && (s.basis === "given" || s.basis === "source") ? s.minMinutes : 0),
      0,
    );
    if (status === "impossible" && established <= max) continue;
    proof = established > max;
    const value = proof ? established : exceeded ? total.min : total.max;
    cause = categories[mode] + "累计";
    status = exceeded ? "impossible" : "conditional";
    firstIssue = {
      id: String(steps.length),
      reason: "latest_finish",
      shortfallMinutes: value === null ? null : value - max,
    };
  }
  const conflict = status === "impossible";
  const title = proof
    ? "按给定条件冲突"
    : conflict
      ? "按估算已冲突"
      : status === "conditional"
        ? "衔接有风险"
        : "按输入试算";
  const prefix = brief.mode === "day" ? "第 " + day + " 天 · " : "";
  lines.unshift(
    prefix +
      timing.from +
      " → " +
      timing.to +
      " · " +
      title +
      (restStart < steps.length ? " · 全程用时（含末段餐休） " : " · 全程用时 ") +
      duration(lower, upper),
  );
  const subtotals = categorySummary(timing.steps);
  if (subtotals) lines.push("分项试算（已计入全程） · " + subtotals);
  if (start !== undefined) lines.push("从 " + at(origin) + " 起算");
  if (firstIssue) {
    const s = steps[Number(firstIssue.id) - 1]!;
    lines.push(
      (cause ?? s.label) +
        (firstIssue.shortfallMinutes === null
          ? "用时未定，后续仅列下限"
          : (conflict ? "至少超出 " : "可能超出 ") + firstIssue.shortfallMinutes + " 分钟") +
        (conflict ? "。冲突后的推算仅供比较，不能照此执行" : ""),
    );
  }
  for (const [i, s] of steps.entries()) {
    const r = result.rows[i]!,
      seg = chain[i]!;
    const value = (lo: number, hi: number | null) =>
      at(lo) + (hi === null ? "起" : hi === lo ? "" : " 至 " + at(hi));
    const parts = [s.label, basis[s.basis] + " " + duration(s.minMinutes, s.maxMinutes)];
    if (s.category) parts.push(categories[s.category]);
    if (seg.earliestStart) parts.push("不早于 " + at(seg.earliestStart));
    if (seg.latestStart !== undefined) parts.push("最晚开始 " + at(seg.latestStart));
    const wait = openingWait(r);
    if (wait) parts.push(wait);
    if (start !== undefined) parts.push("到 " + value(r.earliestFinish, r.conservativeFinish));
    if (
      seg.latestFinish !== undefined &&
      (seg.latestFinish < 1440 || seg.latestFinish === following)
    )
      parts.push("须在 " + at(seg.latestFinish) + " 内完成");
    if (i === 0 && requiredDeparture !== undefined)
      parts.push(
        (requiredDeparture < (seg.earliestStart ?? 0)
          ? "按上限倒推须在最早可用时刻之前起步，所需界线 "
          : "按上限倒推最晚起步 ") + at(requiredDeparture),
      );
    lines.push("- " + parts.join(" · "));
  }
  lines.push(...eventBudgets(timing, restStart, result.rows, chain), ...gateLines(timing));
  return {
    lines,
    issues,
    proof,
    requiredDeparture,
    metrics: { day, status, lower, upper, shortfall: firstIssue?.shortfallMinutes ?? null },
  };
}

function orderedDays(brief: Input<Brief>, draft: Input<Decision>) {
  return (
    draft.decision === "conditional" &&
    brief.request === "guide" &&
    brief.mode !== "free" &&
    !brief.conditional?.length &&
    !brief.needs?.some((n) => n.decision === "unresolved")
  );
}

// Comparison options are independent. Only an ordered itinerary can use the
// following option's actual starting clock as the end of an overnight rest.
export function optionTiming(brief: Input<Brief>, draft: Input<Decision>, index: number) {
  const timing = draft.options[index]?.timing;
  if (!timing) return;
  const next = draft.options[index + 1]?.timing;
  const start = orderedDays(brief, draft) && next?.day === timing.day + 1 ? next.start : undefined;
  return evaluateTiming(brief, timing, start);
}

export type DecisionMetrics = ReturnType<typeof evaluateTiming>["metrics"] & { option: number };

function supports(text: string, step: Step) {
  const normalized = clockText(text.normalize("NFKC"));
  // Finishing a fixed-duration appointment at its derived end is arithmetic,
  // not a second, separately published closing time.
  const derivedEnd =
    step.startBy &&
    step.startBy === step.notBefore &&
    step.minMinutes === step.maxMinutes &&
    step.finishBy &&
    minutes(step.startBy) + step.minMinutes === minutes(step.finishBy);
  const clocks = [step.notBefore, step.startBy, derivedEnd ? undefined : step.finishBy];
  if (clocks.some((t) => t && !normalized.includes(t))) return false;
  const values = new Set<number>();
  const durations = normalized.replace(/\d{1,2}:\d{2}分?/gu, " ");
  for (const match of durations.matchAll(gateAmounts)) {
    const [, start, end] = match;
    if (/[-−]\s*$/u.test(durations.slice(0, match.index))) continue;
    const hi = gateMinutes(end!);
    const lo = start ? gateMinutes(start, /^\d+(?:\.\d+)?$/u.test(start) ? end : start) : hi;
    if (lo <= hi) {
      values.add(lo);
      values.add(hi);
    }
  }
  return [step.minMinutes, step.maxMinutes].every((n) => !n || values.has(n));
}

// Read a compound duration as one value. For "25–40 minutes" the first
// quantity inherits the unit, not the numeric value, of the second.
const quantity = String.raw`\d+(?:\.\d+)?`;
const minuteUnit = String.raw`(?:分钟|分(?!钟)|minutes?\b|mins?\b)`;
const gateDuration = String.raw`${quantity}\s*(?:(?:小时|hours?\b)(?:\s*(?:and\s+)?${quantity}\s*${minuteUnit})?|${minuteUnit})`;
const gateAmounts = new RegExp(
  String.raw`(?:(${gateDuration}|${quantity})\s*(?:[-–—~至到]|\bto\b)\s*)?(${gateDuration})`,
  "giu",
);

function gateMinutes(part: string, unit = part) {
  const [n, m] = part.match(/\d+(?:\.\d+)?/gu)!.map(Number);
  if (m !== undefined && (!Number.isInteger(n) || !Number.isInteger(m) || m >= 60)) return NaN;
  return n! * (/小时|hour/iu.test(unit) ? 60 : 1) + (m ?? 0);
}

// Support a segment, a contiguous budget or a category subtotal. The reviewer
// still checks the named endpoints. An open wait can contribute its minimum
// to a lower bound or a subtotal that explicitly leaves extra waiting out.
export function supportedGate(t: Input<Timing>) {
  if (!t.gate) return true;
  const text = (t.gate.check + "。" + t.gate.fallback).normalize("NFKC");
  if (/\d{1,2}:\d{2}/u.test(clockText(text))) return false;
  const amounts = new Set<number>();
  const ranges = new Set<string>();
  const lower = new Set<number>();
  const base = new Set<number>();
  const baseRanges = new Set<string>();
  function record(lo: number, hi: number, open: boolean) {
    if (open) {
      lower.add(lo);
      base.add(hi);
      baseRanges.add(lo + ":" + hi);
    } else {
      amounts.add(lo);
      amounts.add(hi);
      ranges.add(lo + ":" + hi);
    }
  }
  for (let i = 0; i < t.steps.length; i++) {
    let lo = 0,
      hi = 0,
      open = false;
    for (const s of t.steps.slice(i)) {
      lo += s.minMinutes;
      hi += s.maxMinutes ?? s.minMinutes;
      open ||= s.maxMinutes === null;
      record(lo, hi, open);
    }
  }
  const unbounded = ["全程", "全天", "总耗时", "in total"];
  const openChain = t.steps.some((s) => s.maxMinutes === null);
  for (const [category, { min, max }] of categoryDurations(t.steps)) {
    if (max === null) {
      lower.add(min);
      unbounded.push(categories[category]);
    } else record(min, max, false);
  }
  const sentences = text.split(/[。！!?？\n]/u);
  for (const [i, sentence] of sentences.entries()) {
    const separate =
      /另计|另加|另扣|另留|不含|之外|无额外等待|excluding|in addition to/iu.test(sentence) ||
      (/倒推|倒扣/u.test(sentence) &&
        /扣除[^。]{0,20}额外(?:等待|候乘|排队)/u.test(sentence + "。" + (sentences[i + 1] ?? "")));
    for (const match of sentence.matchAll(gateAmounts)) {
      const [, start, end] = match;
      const before = sentence
        .slice(0, match.index)
        .split(/[，,；;]/u)
        .at(-1)!;
      const minimum = /下限|至少|不少于|不低于|minimum|at least/iu.test(before);
      const upper = /最多|上限|至多|不超过|maximum|at most/iu.test(before);
      if (/[-−]\s*$/u.test(before)) return false;
      if (
        openChain &&
        (upper || (!minimum && !separate)) &&
        unbounded.some((name) => before.includes(name))
      )
        return false;
      const supported = (n: number) =>
        amounts.has(n) ||
        (!upper && ((minimum && lower.has(n)) || (separate && (lower.has(n) || base.has(n)))));
      const hi = gateMinutes(end!);
      if (!supported(hi)) return false;
      if (!start) continue;
      const lo = gateMinutes(start, /^\d+(?:\.\d+)?$/u.test(start) ? end : start);
      if (lo > hi || !supported(lo)) return false;
      // "10–40 minutes after sunset" describes two offsets, not the
      // lower and upper duration of a single activity.
      if (/(?:前|后|before|after)\s*$/iu.test(before)) continue;
      const key = lo + ":" + hi;
      if (!ranges.has(key) && !(separate && !upper && baseRanges.has(key))) return false;
    }
  }
  return true;
}

export function decisionTimings(
  review: EditorialReview & { draft: Decision },
  issues: Finding[],
  metrics: DecisionMetrics[],
) {
  const { brief, draft } = review;
  const issue = reporter(issues);
  const ordered = orderedDays(brief, draft);
  const days = brief.mode === "day" ? (brief.dayCount ?? brief.dates.length) : 1;
  const given = [...(review.words ?? []), ...(review.notes ?? [])].join("。");
  let allBlocked = true;
  const covered = new Set<number>();
  for (const [i, o] of draft.options.entries()) {
    const t = o.timing;
    const label = "option-" + (i + 1);
    const fail = (reason: string) => issue("decision_timing", label + " " + reason, [label]);
    if (!t) {
      allBlocked &&= o.facts.some((f) =>
        review.research.pages.some((p) => p.id === f.sourceId && p.lookup !== "experience"),
      );
      if (ordered) fail("条件化路线需逐日提供 timing 时间链和 gate，写清从起点到住宿或返程的各段");
      continue;
    }
    if ((days && t.day > days) || (ordered && (t.day !== i + 1 || covered.has(t.day))))
      fail("须按授权天数顺序逐日核算");
    covered.add(t.day);
    const date = brief.dates[t.day - 1];
    const cited = o.facts.filter(
      (f) =>
        review.research.pages.some((p) => p.id === f.sourceId && p.lookup !== "experience") &&
        applies(f.quote, date),
    );
    if (
      t.start &&
      !clockText(given).includes(t.start) &&
      !cited.some((f) => clockText(f.quote).includes(t.start!))
    )
      fail("起算时刻须有题设或本项引文依据");
    for (const s of t.steps) {
      if (s.basis === "given" && !supports(given, s))
        fail("题设段的分钟数与时刻须来自用户，建议预留用 estimate");
      if (s.basis === "source" && !cited.some((f) => supports(f.quote, s) && supports(f.claim, s)))
        fail("来源段须有本项可用的对应事实与原文");
      if (
        (s.basis === "unknown" || s.basis === "estimate") &&
        (s.notBefore || s.startBy || s.finishBy)
      )
        fail("正式时刻须由 given 或 source 支持，可单列零时长的门槛");
    }
    if ((ordered || t.steps.some((s) => s.basis === "unknown")) && !t.gate)
      fail("请用 gate 写明先核实什么、条件不符的行动与代价");
    const result = optionTiming(brief, draft, i)!;
    for (const reason of result.issues) fail(reason);
    metrics.push({ option: i + 1, ...result.metrics });
    allBlocked &&= result.proof;
  }
  if (ordered && days !== covered.size)
    issue("timing_days", "按天逐项给出从出发到住宿或返程的时间链，区域路线合计一项", ["answer"], {
      days,
    });
  if (ordered) {
    for (const fixed of brief.fixed)
      if (
        draft.options.flatMap((o) => o.timing?.steps ?? []).filter((s) => s.fixedId === fixed.id)
          .length !== 1
      )
        issue("timing_fixed", "时间链须保留每项已定事项并关联 fixedId", [fixed.id]);
  }
  if (draft.decision === "infeasible" && brief.request && !allBlocked)
    issue(
      "timing_proof",
      "不可行判断需要有依据的硬冲突。时间冲突请用 timing 核算，未知或估算只支持条件化建议",
      ["answer"],
    );
}
