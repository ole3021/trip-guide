import { lightLines, lightNames, solar } from "./windows.ts";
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
// Only this event's own completion rule belongs in its independent window.
type TimingSegment = TimelineSegment & { eventFinish?: number | undefined };
const basis = { given: "题设", estimate: "估算", unknown: "待核", source: "据资料" };
const clock = (t?: string) => (t === undefined ? undefined : minutes(t));
const cap = (a?: number, b?: number) =>
  a === undefined ? b : b === undefined ? a : Math.min(a, b);

export function gateLines(timing?: Input<Timing>) {
  const gate = timing?.gate;
  return gate ? ["采用前核对 · " + gate.check, "条件不符 · " + gate.fallback] : [];
}

function openingWait({ minWaitMinutes, maxWaitMinutes }: TimelineRow) {
  return maxWaitMinutes ? "另等 " + duration(minWaitMinutes, maxWaitMinutes) : "";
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
    // The departure is before any initial wait. elapsedBounds excludes
    // the opening wait of its first segment, so give departure its own row.
    const origin = entry.earliestStart - entry.earliestWaitMinutes;
    points.unshift({ ...entry, id: "origin", earliestStart: origin, conservativeStart: origin });
    segments.unshift({ id: "origin", minMinutes: 0, maxMinutes: 0 });
  }
  const next = chain[last + 1];
  if (next) segments[segments.length - 1] = { ...next, minMinutes: 0, maxMinutes: 0 };
  const { lower, upper } = elapsedBounds(points, segments, 0, segments.length - 1);
  return duration(lower, upper) + "（含另等）";
}

// A wait before a known opening can erase the upper bound of the entire day.
// Re-solve only the interval between events, conditional on reaching its start.
// The endpoint is the next event's start unless its own finish is constrained.
function eventWindow(
  steps: readonly Step[],
  chain: readonly TimingSegment[],
  rows: readonly TimelineRow[],
  first: number,
  last: number,
  at: (m: number) => string,
) {
  const from = steps[first]!;
  const to = steps[last];
  if (!from.anchor || !to?.anchor) return;
  const origin = chain[first]!;
  const endpoint = chain[last]!;
  const floor = from.notBefore || origin.earliestStart ? origin.earliestStart : undefined;
  const finish = endpoint.eventFinish;
  const deadline = endpoint.latestStart !== undefined || finish !== undefined;
  if (floor === undefined && !deadline) return;

  // Do not convert the day cap or a proposed return into a deadline for this event.
  const local = chain.slice(first, last);
  local.push({
    ...endpoint,
    latestFinish: finish,
    minMinutes: finish !== undefined ? endpoint.minMinutes : 0,
    maxMinutes: finish !== undefined ? endpoint.maxMinutes : 0,
  });
  const result = timeline(floor ?? 0, local);
  const parts = [
    "单独核算 " +
      from.anchor +
      " → " +
      to.anchor +
      (finish !== undefined ? "（至完成）" : "（至开始）"),
  ];
  if (floor !== undefined) {
    const approach = rows[first]!;
    const arrival = result.rows.at(-2)!;
    parts.push("若能在 " + at(floor) + " 开始，最早 " + at(result.earliestFinish));
    if (result.conservativeFinish !== null && result.conservativeFinish > result.earliestFinish)
      parts.push(
        (origin.lateOpening ? "计入较晚时机，按本段上限 " : "按本段上限 ") +
          at(result.conservativeFinish),
      );
    if (result.rows.at(-1)!.earliestWaitMinutes)
      parts.push("最早可在 " + at(arrival.earliestFinish) + " 到位等候");
    if (approach.earliestStart > floor)
      parts.push("本次全程试算最早 " + at(approach.earliestStart) + " 才能开始本段");
    else if (approach.conservativeStart === null) parts.push("前段用时未定，须先核实能否按时抵达");
  }
  if (result.conservativeFinish === null) parts.push("本段用时上限待核");
  if (result.status === "impossible") {
    parts.push("即使按下限也至少晚 " + result.firstIssue!.shortfallMinutes + " 分钟");
  } else if (deadline) {
    // A local deadline can be too late for the remaining journey. A row
    // after an unknown wait still has a computable, independent suffix.
    const localLimit = result.rows[0]!;
    const onward = rows[first]!;
    const intersect = (a: number | null, b: number | null) =>
      a === null || b === null ? null : Math.min(a, b);
    const latest = intersect(localLimit.latestStart, onward.latestStart);
    const optimistic = intersect(localLimit.optimisticLatestStart, onward.optimisticLatestStart);
    if (latest !== null && latest >= (origin.lateOpening ?? floor ?? 0)) {
      const scope = latest === localLimit.latestStart ? "按本段上限" : "含后续安排，按全程上限";
      parts.push(scope + "倒推，" + from.anchor + " 最晚 " + at(latest) + " 开始");
      if (onward.earliestStart > latest) parts.push("按本次试算已错过保留全部余量的起点");
    } else if (optimistic !== null && optimistic >= (floor ?? 0)) {
      parts.push(
        "即使按下限，" + from.anchor + " 最晚也要 " + at(optimistic) + " 开始，额外用时须另扣",
      );
    } else {
      parts.push("后续有冲突，无法给出可衔接的起点");
    }
  }
  return parts.join(" · ");
}

// Even without clocks, consecutive events give a measurable feasibility test.
// A bounded subtotal is never presented as a bound on an unverified wait.
function eventBudgets(
  { steps, from, to }: Input<Timing>,
  restStart: number,
  rows: readonly TimelineRow[],
  chain: readonly TimingSegment[],
  at: (m: number) => string,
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
      waiting ||= !!rows[j + 1]?.maxWaitMinutes;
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
    const window = eventWindow(steps, chain, rows, start, i + 1, at);
    if (window) lines.push(window);
    start = i + 1;
    previous = next;
  }
  return [
    "核对相邻节点的实际间隔。分段预算已含活动结束后的步骤和列出的等待，不要重复相加。另留延误余量，不足时按后文调整。",
    ...lines,
  ];
}

// Compare the slow approach to the latest start that preserves all
// remaining upper budgets. Highlight one transfer, not a sum of slack:
// a late departure here can consume the same minutes as the next one.
function tightTransfer(
  steps: readonly Step[],
  chain: readonly TimelineSegment[],
  rows: readonly TimelineRow[],
  at: (value: number) => string,
  overnightDeadline: boolean,
) {
  let constrained = overnightDeadline;
  let tight:
    | { label: string; budget: number; start: number; latest: number; margin: number }
    | undefined;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i]!;
    const segment = chain[i]!;
    // The implicit midnight boundary is not a real service or a useful cutoff.
    constrained ||= segment.latestStart !== undefined || (segment.latestFinish ?? 1440) < 1440;
    if (
      !constrained ||
      !step.maxMinutes ||
      !step.category ||
      !["walking", "cycling", "transit", "driving"].includes(step.category)
    )
      continue;
    const { conservativeStart: start, latestStart: latest } = rows[i]!;
    if (start === null || latest === null || latest < start || latest >= 1440) continue;
    const margin = latest - start;
    if (
      !tight ||
      tight.margin > margin ||
      (tight.margin === margin && tight.budget <= step.maxMinutes)
    )
      tight = { label: step.label, budget: step.maxMinutes, start, latest, margin };
  }
  if (!tight) return;
  return (
    "优先核对「" +
    tight.label +
    "」。按各段上限，" +
    at(tight.start) +
    " 动身，预留 " +
    tight.budget +
    " 分钟。要保留后程预算，最晚 " +
    at(tight.latest) +
    " 动身，相差 " +
    tight.margin +
    " 分钟。若实际用时超过预留或已晚于这条线，先重新核算再走。各段余量不相加。"
  );
}

// This sensitivity calculation changes only unbounded waits. Rerun the
// clock so earlier arrivals at a fixed service still wait for its opening.
// It never changes the actual upper bound, deadlines, status or proof.
function waitScenario(
  origin: number,
  steps: readonly Step[],
  chain: readonly TimelineSegment[],
  end: number,
  at: (value: number) => string,
) {
  const open = steps.slice(0, end).filter((s) => s.maxMinutes === null);
  if (!open.length || open.some((s) => s.category !== "waiting" || s.basis !== "unknown")) return;
  const scenario = timeline(
    origin,
    chain
      .slice(0, end)
      .map((s) => (s.maxMinutes === null ? { ...s, maxMinutes: s.minMinutes } : s)),
  );
  if (scenario.status !== "estimated" || scenario.conservativeFinish === null) return;
  return (
    "仅作对照，待核等待按各自下限计算（合计 " +
    open.reduce((total, s) => total + s.minMinutes, 0) +
    " 分钟），其余环节按快慢两种情况试算，抵达 " +
    at(scenario.earliestFinish) +
    "–" +
    at(scenario.conservativeFinish) +
    "。实际抵达上限仍未知，查到等待时间后须重算。"
  );
}

// The writer, the independent reviewer and the reader get the same arithmetic.
// An elapsed chain without a clock anchor must never imply a midnight departure.
export function evaluateTiming(
  brief: Input<Brief>,
  timing: Input<Timing>,
  nextStart?: string,
  nextIsTrial = false,
) {
  const { day, steps } = timing;
  const date = brief.dates[day - 1];
  const limits = brief.limits.filter(
    (l) => (!l.day || l.day === day) && (!l.date || l.date === date),
  );
  const full = limits.filter((l) => l.scope !== "onsite");
  const onsite = limits.filter((l) => l.scope === "onsite");
  const anchors = full.flatMap((l) => (l.available ? [minutes(l.available.start)] : []));
  const departureClock = timing.start ?? timing.trialStart;
  const start = clock(departureClock) ?? (anchors.length ? Math.max(...anchors) : undefined);
  const max = Math.min(...full.map((l) => l.maxMinutes ?? Infinity));
  const issues: string[] = [];
  if (timing.start && timing.trialStart)
    issues.push("有依据的 start 和建议的 trialStart 只能选一个");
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
  if (
    timing.trialStart &&
    full.some((l) => l.available && minutes(timing.trialStart!) > minutes(l.available.end))
  )
    issues.push("建议出发时刻不能晚于给定全程可用时段");
  const ids = new Set<string>();
  const sunlight = timing.light && solar(timing.light);
  const chain: TimingSegment[] = steps.map((s, i) => {
    if (s.reachBy || s.waitUntil) {
      if (
        !timing.trialStart ||
        (s.reachBy && !sunlight?.[s.reachBy]) ||
        (s.waitUntil && !sunlight?.[s.waitUntil])
      )
        issues.push("日照目标需要有效区域样本和建议动身时刻，不能推断准入或服务时间");
    }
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
    const eventFinish = cap(
      clock(s.finishBy),
      s.reachBy ? sunlight?.[s.reachBy]?.earliest : undefined,
    );
    const row: TimingSegment = {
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
      eventFinish,
      latestFinish: eventFinish,
    };
    if (i === first)
      for (const l of onsite)
        row.earliestStart = Math.max(row.earliestStart!, clock(l.available?.start) ?? 0);
    const wait = s.waitUntil && sunlight?.[s.waitUntil];
    if (wait) {
      row.earliestStart = Math.max(row.earliestStart!, wait.earliest);
      row.lateOpening = Math.max(row.earliestStart, wait.latest);
    }
    if (i === last)
      for (const l of onsite) row.latestFinish = cap(row.latestFinish, clock(l.available?.end));
    if (
      start === undefined &&
      (row.earliestStart ||
        row.latestStart !== undefined ||
        row.latestFinish !== undefined ||
        s.notBefore)
    )
      issues.push(
        "使用钟点前需有题设或引文中的起算时刻。条件化建议可用 trialStart 试算，否则用相对用时并在 gate 列出待核条件",
      );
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
    !departureClock && start !== undefined && Number.isFinite(max)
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
  const wallClock = (m: number) =>
    (m >= 2880 ? "第 " + (day + Math.floor(m / 1440)) + " 天 " : m >= 1440 ? "次日 " : "") +
    String(Math.floor(m / 60) % 24).padStart(2, "0") +
    ":" +
    String(m % 60).padStart(2, "0");
  const at = (m: number) => (start === undefined ? "起算后 " + m + " 分钟" : wallClock(m));
  let { status, firstIssue } = result;
  // The onsite clock begins at actual entry. Waiting outside the site is excluded.
  let stopRows = result.rows;
  let leaveBy: number | undefined;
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
    if (start !== undefined && Number.isFinite(limit)) {
      // Once inside, the exit must also fit the remaining onsite allowance.
      // A later entry moves this bound, so keep it out of the approach and
      // the full-chain feasibility test. Quote a conservative reference entry.
      const entry = result.rows[first]!.earliestStart;
      const exit = chain[last]!;
      leaveBy = Math.min(entry + limit, exit.latestFinish ?? Infinity);
      const scoped = chain.slice();
      scoped[last] = { ...exit, latestFinish: leaveBy };
      const local = timeline(origin, scoped);
      stopRows = result.rows.map((row, i) => (i >= first && i <= last ? local.rows[i]! : row));
      lines.push(
        "现场上限 " +
          limit +
          " 分钟。按最早 " +
          at(entry) +
          " 入场倒推，现场时限至 " +
          at(leaveBy) +
          "，入场时刻变化须重新核算。",
      );
    }
  }
  let cause: string | undefined;
  // Walking can have a separate onsite allowance. The full-day limit
  // includes both approaches and the return, even when onsite is narrower.
  const walking = (bounds: typeof full, local: boolean) => {
    const max = Math.min(...bounds.map((l) => l.maxWalkingMinutes ?? Infinity));
    return Number.isFinite(max) ? [{ mode: "walking" as const, max, local }] : [];
  };
  const active = [
    ...modeLimits(full).map((limit) => ({ ...limit, local: false })),
    ...walking(full, false),
    ...walking(onsite, true),
  ];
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
  for (const { mode, max, local } of active) {
    const included = local ? steps.filter((s) => s.onsite) : steps;
    const total = (local ? categoryDurations(included) : totals).get(mode);
    if (!total) continue;
    const limitName = (local ? "现场" : "") + categories[mode] + "累计";
    lines.push(limitName + "上限 " + max + " 分钟");
    const exceeded = total.min > max;
    if (
      proof ||
      (!exceeded && (status !== "estimated" || (total.max !== null && total.max <= max)))
    )
      continue;
    // A cap applies only to its mode. Unrelated estimates cannot disprove a
    // known overrun. Nor can extra estimated legs enlarge the proven deficit.
    const established = included.reduce(
      (sum, s) =>
        sum +
        (s.category === mode && (s.basis === "given" || s.basis === "source") ? s.minMinutes : 0),
      0,
    );
    if (status === "impossible" && established <= max) continue;
    proof = established > max;
    const value = proof ? established : exceeded ? total.min : total.max;
    cause = limitName;
    status = exceeded ? "impossible" : "conditional";
    firstIssue = {
      id: String(steps.length),
      reason: "latest_finish",
      shortfallMinutes: value === null ? null : value - max,
    };
  }
  if (start === undefined && following !== undefined) {
    // The next morning fixes an absolute deadline, never a duration from
    // an assumed midnight departure. The journey itself must end by midnight.
    const arrival = result.rows[restStart - 1]!.conservativeFinish;
    const by =
      status !== "estimated" || upper === null || arrival === null
        ? null
        : Math.min(following - upper, 1440 - arrival, 1439);
    if (status === "estimated") status = "conditional";
    lines.push(
      "本日出发时刻待核，末段餐休须在" +
        wallClock(following) +
        " 前结束。" +
        (by !== null && by >= 0 ? "按上限倒推，本日最晚 " + wallClock(by) + " 出发。" : ""),
    );
  } else if (
    overnight &&
    following === undefined &&
    (start === undefined || result.conservativeFinish === null || result.conservativeFinish > 1440)
  ) {
    if (status === "estimated") status = "conditional";
    lines.push("末段餐休可能跨日，次日出发时间待核。请先核对休息结束与下一段出发能否衔接。");
  }
  // A failed trial rules out this proposed schedule, not the whole trip.
  const trialReturn = following !== undefined && nextIsTrial;
  if (timing.trialStart || trialReturn) proof = false;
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
  // An overnight block is vital to the handoff, but hides how long the
  // actual outing takes. Keep that elapsed interval separate from mode totals.
  const headerCount = lines.length;
  const quick: string[] = [];
  const compact =
    timing.trialStart &&
    !conflict &&
    brief.mode === "day" &&
    (brief.dayCount ?? brief.dates.length) > 1;
  const range = (lo: number, hi: number | null) =>
    at(lo) + (hi === null ? " 起，上限待核" : hi === lo ? "" : "–" + at(hi));
  if (timing.trialStart && !conflict) {
    // A last-day meal is still part of the day. It must not delay the
    // reported arrival, even when there is no next day to constrain it.
    const end = restStart || steps.length;
    const trailingRest = end < steps.length;
    const arrival = result.rows[end - 1]!;
    const { earliestFinish, conservativeFinish } = arrival;
    if (compact) {
      const drive = totals.get("driving");
      const firstDrive = result.rows[steps.findIndex((s) => s.category === "driving")];
      quick.push(
        prefix +
          title +
          " · " +
          at(origin) +
          " 开始" +
          (drive && firstDrive
            ? " · " +
              "驾车起步 " +
              range(firstDrive.earliestStart, firstDrive.conservativeStart) +
              " · 纯驾驶 " +
              duration(drive.min, drive.max)
            : "") +
          " · " +
          range(earliestFinish, conservativeFinish) +
          (trailingRest ? " 转入末段餐休" : " 抵达终点"),
      );
    }
    if (conservativeFinish === null) {
      const scenario = waitScenario(origin, steps, chain, end, at);
      if (scenario) (compact ? quick : lines).push(scenario);
    }
    lines.push(
      (trailingRest ? "末段餐休前" : "全程") +
        "从 " +
        at(origin) +
        " 到 " +
        at(earliestFinish) +
        (conservativeFinish === null
          ? " 起，最晚抵达待核"
          : conservativeFinish === earliestFinish
            ? ""
            : "–" + at(conservativeFinish)) +
        "，含转场和沿途停留 " +
        duration(
          earliestFinish - origin,
          conservativeFinish === null ? null : conservativeFinish - origin,
        ),
    );
  }
  const subtotals = categorySummary(timing.steps);
  if (subtotals) lines.push("分项试算（已计入全程） · " + subtotals);
  // Fixed starts and changing event windows can absorb earlier delays.
  // Show the individual waits. Summing their maxima can overstate the day.
  const gaps = result.rows.flatMap((row, i) => {
    const wait = openingWait(row);
    return wait ? ["「" + steps[i]!.label + "」前" + wait] : [];
  });
  if (gaps.length) {
    (compact ? quick : lines).push(
      "随到达时刻变化的空档（已计入时间线，和单列等候分开） · " +
        gaps.join(" · ") +
        "。到得晚，空档会缩短，不能把各项上限相加。",
    );
  }
  if (timing.trialStart)
    lines.push("建议从 " + at(origin) + " 出发试算。此时刻仅为预算，实际出发条件待核。");
  else if (start !== undefined) lines.push("从 " + at(origin) + " 起算");
  if (trialReturn)
    lines.push("末段餐休按次日建议的出发时刻 " + nextStart + " 试算，调整出发时须重新核对。");
  // Keep all qualifications with a compact day. The complete arithmetic
  // follows in a separate section using the very same rows.
  const details = compact ? lines.splice(headerCount) : [];
  if (compact) {
    details.unshift(lines.shift()!);
    lines.unshift(...quick);
  }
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
  // Show the adoption conditions and real tolerance before the ledger.
  // The clock bounds below already include each explicit reserve.
  if (
    timing.trialStart &&
    requiredDeparture !== undefined &&
    !conflict &&
    requiredDeparture >= origin &&
    result.status === "estimated"
  ) {
    lines.push(
      "按各段上限试算，出发比最晚起步早 " +
        (requiredDeparture - origin) +
        " 分钟。这里只计算出发余量，不能重复用于后面的等待。",
    );
  }
  // An onsite cap moves with actual entry. Do not promote the projected
  // entry of one scenario to an absolute deadline for its approach.
  if (timing.trialStart && status === "estimated" && leaveBy === undefined) {
    const transfer = tightTransfer(steps, chain, result.rows, at, following !== undefined);
    if (transfer) lines.push(transfer);
  }
  lines.push(...gateLines(timing));
  // Keep the long ledger intact. The multi-day reader may lift only these
  // same reviewed lines above it, including any missed handoff or shortfall.
  let overviewEnd = lines.length;
  lines.push(...details);
  const highlights: string[] = [];
  for (const [i, s] of steps.entries()) {
    const r = stopRows[i]!,
      seg = chain[i]!;
    const value = (lo: number, hi: number | null) =>
      at(lo) + (hi === null ? "起" : hi === lo ? "" : " 至 " + at(hi));
    const parts = [s.label, basis[s.basis] + " " + duration(s.minMinutes, s.maxMinutes)];
    if (s.category) parts.push(categories[s.category]);
    if (s.reachBy) parts.push("目标在样本最早" + lightNames[s.reachBy] + "前完成");
    if (s.waitUntil && seg.lateOpening !== undefined) {
      parts.push(
        "随样本" +
          lightNames[s.waitUntil] +
          "试算开始下限 " +
          value(seg.earliestStart!, seg.lateOpening) +
          "，保守预留至样本最晚" +
          lightNames[s.waitUntil] +
          "，不代表开放或班次",
      );
    } else if (seg.earliestStart) parts.push("不早于 " + at(seg.earliestStart));
    if (seg.latestStart !== undefined) parts.push("最晚开始 " + at(seg.latestStart));
    const wait = openingWait(r);
    if (wait) {
      parts.push(wait);
      if (s.waitUntil && r.maxWaitMinutes && r.maxWaitMinutes >= 60)
        parts.push(
          "等候可能达到一小时或更久。出发前确认能就近休息并按时回到原位，往返和准备计入这段时间，不假定可再次入场",
        );
    }
    if (start !== undefined) parts.push("到 " + value(r.earliestFinish, r.conservativeFinish));
    if (
      seg.latestFinish !== undefined &&
      (seg.latestFinish < 1440 || (start !== undefined && seg.latestFinish === following))
    )
      parts.push("须在 " + at(seg.latestFinish) + " 内完成");
    // Report a stop line only when a subsequent constraint justifies it.
    // A late approach may leave too little room. Never turn that into a
    // promise of entry, and never collapse an unknown downstream duration.
    if (
      timing.trialStart &&
      (s.category === "activity" || (s.category === "waiting" && !!s.maxMinutes)) &&
      !conflict &&
      ((s.onsite && leaveBy !== undefined) ||
        trialReturn ||
        chain
          .slice(i + 1)
          .some((next) => next.latestStart !== undefined || (next.latestFinish ?? 1440) < 1440))
    ) {
      const next = s.onsite ? stopRows[i + 1] : result.rows[i + 1];
      const cutoff = cap(
        i === last ? (leaveBy ?? seg.latestFinish) : seg.latestFinish,
        next?.latestStart ?? undefined,
      );
      if (
        r.latestStart !== null &&
        r.latestStart >= (seg.lateOpening ?? seg.earliestStart ?? 0) &&
        cutoff !== undefined &&
        cutoff >= r.latestStart &&
        cutoff < 1440
      ) {
        if (s.category === "waiting")
          parts.push(
            "从实际开始等待起算 " +
              s.maxMinutes +
              " 分钟与后程要求的 " +
              at(cutoff) +
              " 取较早者。届时条件未满足就按备选处理",
          );
        else
          parts.push(
            "按后程上限倒推最迟 " + at(r.latestStart) + " 开始，" + at(cutoff) + " 前结束",
          );
        if (r.conservativeStart === null || r.conservativeStart > r.latestStart)
          parts.push("到位时间有风险，先核对再决定是否进行");
      }
    }
    if (i === 0 && requiredDeparture !== undefined)
      parts.push(
        (requiredDeparture < (seg.lateOpening ?? seg.earliestStart ?? 0)
          ? "按上限倒推须在最早可用时刻之前起步，所需界线 "
          : "按上限倒推最晚起步 ") + at(requiredDeparture),
      );
    const line = "- " + parts.join(" · ");
    if (!conflict && (s.waitUntil || s.reachBy || (s.category === "activity" && s.anchor))) {
      if (compact) {
        const stamp = s.reachBy
          ? range(r.earliestFinish, r.conservativeFinish) + " 完成"
          : range(r.earliestStart, r.conservativeStart) + " 开始";
        const note =
          s.reachBy && seg.eventFinish !== undefined ? "，目标不晚于 " + at(seg.eventFinish) : "";
        highlights.push("- " + stamp + " · " + s.label + note);
      } else highlights.push(line);
    }
    lines.push(line);
  }
  if (compact && highlights.length) {
    lines.splice(overviewEnd, 0, ...highlights);
    overviewEnd += highlights.length;
  }
  lines.push(...lightLines(timing.light));
  lines.push(...eventBudgets(timing, restStart, stopRows, chain, at));
  return {
    lines,
    overviewEnd,
    highlights,
    compact: !!compact,
    issues,
    proof,
    requiredDeparture,
    metrics: { day, status, lower, upper, shortfall: firstIssue?.shortfallMinutes ?? null },
  };
}

export function orderedDays(brief: Input<Brief>, draft: Input<Decision>) {
  return (
    draft.decision === "conditional" &&
    brief.request === "guide" &&
    brief.mode !== "free" &&
    !brief.conditional?.length &&
    !brief.needs?.some((n) => n.decision === "unresolved")
  );
}

// Comparison options are independent. Only an ordered itinerary can use the
// following option's starting clock as the end of an overnight rest.
export function optionTiming(brief: Input<Brief>, draft: Input<Decision>, index: number) {
  const timing = draft.options[index]?.timing;
  if (!timing) return;
  const next = draft.options[index + 1]?.timing;
  if (!orderedDays(brief, draft) || next?.day !== timing.day + 1)
    return evaluateTiming(brief, timing);
  return evaluateTiming(brief, timing, next.start ?? next.trialStart, !!next.trialStart);
}

// Totals across alternative options are meaningless. Require one fully
// classified day per position before aggregating an ordered trip. Keep
// overnight rest and clock-dependent waits out of transport subtotals.
export function tripMovement(brief: Input<Brief>, draft: Input<Decision>): string[] {
  const count = brief.dayCount ?? brief.dates.length;
  if (
    brief.mode !== "day" ||
    count < 2 ||
    draft.options.length !== count ||
    !orderedDays(brief, draft)
  )
    return [];
  const travel: Step[] = [];
  for (const [i, option] of draft.options.entries()) {
    const t = option.timing;
    if (!t || t.day !== i + 1 || !t.steps.length) return [];
    for (const s of t.steps) {
      if (!s.category) return [];
      if (["driving", "walking", "cycling", "transit"].includes(s.category)) travel.push(s);
    }
  }
  if (!travel.length) return [];
  return [
    "全程移动试算 · " + categorySummary(travel),
    "这是各天移动段的合计，不含等候、活动和餐休。还要逐日看负担，按实际起讫点核对单程，不能用平均数判断能否接受。",
  ];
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
    if (t.trialStart && draft.decision !== "conditional")
      fail("建议起算时刻 trialStart 只适用于 conditional 试算");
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
    for (const [index, s] of t.steps.entries()) {
      const field = "timing.steps[" + index + "] ";
      if (s.basis === "given" && !supports(given, s))
        fail(field + "题设段的分钟数与时刻须来自用户，建议预留用 estimate");
      if (s.basis === "source" && !cited.some((f) => supports(f.quote, s) && supports(f.claim, s)))
        fail(
          field +
            "来源段须有本项可用的对应事实与原文。核对同一条的分钟数和钟点、检索用途与适用日期。常规与特定日期的原文分开引用。若只有时刻有依据，门槛单列为零分钟，另列实际用时的预算或未知段",
        );
      if (
        (s.basis === "unknown" || s.basis === "estimate") &&
        (s.notBefore || s.startBy || s.finishBy)
      )
        fail(field + "正式时刻须由 given 或 source 支持，可单列零时长的门槛");
    }
    if ((ordered || t.trialStart || t.steps.some((s) => s.basis === "unknown")) && !t.gate)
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
