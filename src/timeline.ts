import { advanceSegment } from "./schedule.ts";

// All clocks use one monotonically increasing minute axis, including across midnight.
// Equal bounds represent a fixed duration. A null maximum is an unknown upper bound.
export type TimelineSegment = {
  id: string;
  minMinutes: number;
  maxMinutes: number | null;
  earliestStart?: number | undefined;
  // Upper estimate for the opening floor. A deadline stays a separate constraint.
  lateOpening?: number | undefined;
  latestStart?: number | undefined;
  latestFinish?: number | undefined;
};

export type TimelineRow = {
  id: string;
  earliestStart: number;
  earliestFinish: number;
  earliestWaitMinutes: number;
  // The longest wait pairs early arrival with late opening, and vice versa.
  minWaitMinutes: number;
  maxWaitMinutes: number;
  conservativeStart: number | null;
  conservativeFinish: number | null;
  waitMinutes: number | null;
  // Backward cutoffs use maximum durations, except for the explicitly optimistic one.
  // Null means no finite cutoff can be given. Negative slack is a shortfall.
  latestStart: number | null;
  optimisticLatestStart: number | null;
  slackMinutes: number | null;
};

export type TimelineIssue = {
  id: string;
  reason: "latest_start" | "latest_finish" | "unknown_duration";
  shortfallMinutes: number | null;
};

export type TimelineResult = {
  status: "impossible" | "conditional" | "estimated";
  firstIssue: TimelineIssue | null;
  earliestFinish: number;
  conservativeFinish: number | null;
  rows: TimelineRow[];
};

function minute(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError("时间和时长须为非负安全整数分钟，跨日继续累计。");
  return value;
}

// Translate each constraint to the start of the current segment before comparing.
// A missed opening floor cannot be repaired by starting a preceding segment sooner.
function cutoffs(segments: readonly TimelineSegment[], optimistic: boolean) {
  const result = Array<number | null>(segments.length).fill(null);
  let next = Infinity;
  for (let i = segments.length - 1; i >= 0; --i) {
    const step = segments[i]!;
    const duration = optimistic ? step.minMinutes : step.maxMinutes;
    const finishBy = Math.min(next, step.latestFinish ?? Infinity);
    if (duration === null && Number.isFinite(finishBy)) break;
    next = Math.min(step.latestStart ?? Infinity, finishBy - (duration ?? 0));
    if (!Number.isFinite(next)) continue;
    result[i] = next;
    const opening = optimistic ? step.earliestStart : (step.lateOpening ?? step.earliestStart);
    if (opening !== undefined && next < opening) break;
  }
  return result;
}

/**
 * Simulate one ordered chain with inclusive deadlines. The lower path is only a
 * bound after an unknown duration. The upper path stays unknown thereafter.
 * Reject malformed inputs. A valid but contradictory time window is a conflict.
 */
export function timeline(start: number, segments: readonly TimelineSegment[]): TimelineResult {
  minute(start);
  if (!segments.length) throw new RangeError("时间线至少需要一个区段。");
  const ids = new Set<string>();
  for (const step of segments) {
    if (!step.id.trim() || ids.has(step.id)) throw new RangeError("区段标识须非空且唯一。");
    ids.add(step.id);
    minute(step.minMinutes);
    if (step.maxMinutes !== null && minute(step.maxMinutes) < step.minMinutes)
      throw new RangeError("区段时长上限不能小于下限。");
    for (const bound of [step.earliestStart, step.latestStart, step.latestFinish])
      if (bound !== undefined) minute(bound);
    if (step.lateOpening !== undefined && minute(step.lateOpening) < (step.earliestStart ?? 0))
      throw new RangeError("预计开放上限不能早于下限。");
  }

  const latest = cutoffs(segments, false);
  const optimistic = cutoffs(segments, true);
  let early = start;
  let conservative: number | null = start;
  let conflict: TimelineIssue | null = null;
  let risk: TimelineIssue | null = null;
  const rows: TimelineRow[] = [];
  for (const [i, step] of segments.entries()) {
    const floor = step.earliestStart ?? 0;
    const lateOpening = step.lateOpening ?? floor;
    const low = advanceSegment(early, step.minMinutes, floor);
    const earliestStart = low.start;
    const earliestFinish = minute(low.finish);
    const high: ReturnType<typeof advanceSegment> | null =
      conservative === null
        ? null
        : advanceSegment(conservative, step.maxMinutes ?? 0, lateOpening);
    const conservativeStart: number | null = high?.start ?? null;
    const conservativeFinish: number | null =
      high === null || step.maxMinutes === null ? null : minute(high.finish);

    // Only a violation on the lower path proves impossibility, even when an
    // earlier gap prevented a conservative calculation of the same deadline.
    function deadline(
      reason: "latest_start" | "latest_finish",
      limit: number | undefined,
      low: number,
      high: number | null,
    ) {
      if (limit === undefined) return;
      if (low > limit) conflict ??= { id: step.id, reason, shortfallMinutes: low - limit };
      else if (high !== null && high > limit)
        risk ??= { id: step.id, reason, shortfallMinutes: high - limit };
    }
    deadline("latest_start", step.latestStart, earliestStart, conservativeStart);
    if (step.maxMinutes === null)
      risk ??= { id: step.id, reason: "unknown_duration", shortfallMinutes: null };
    deadline("latest_finish", step.latestFinish, earliestFinish, conservativeFinish);

    const latestStart = latest[i] ?? null;
    rows.push({
      id: step.id,
      earliestStart,
      earliestFinish,
      earliestWaitMinutes: low.waitMinutes,
      minWaitMinutes: conservative === null ? 0 : Math.max(0, floor - conservative),
      maxWaitMinutes: Math.max(0, lateOpening - early),
      conservativeStart,
      conservativeFinish,
      waitMinutes: high?.waitMinutes ?? null,
      latestStart,
      optimisticLatestStart: optimistic[i] ?? null,
      slackMinutes:
        latestStart === null || conservativeStart === null ? null : latestStart - conservativeStart,
    });
    early = earliestFinish;
    conservative = conservativeFinish;
  }
  return {
    status: conflict ? "impossible" : risk ? "conditional" : "estimated",
    firstIssue: conflict ?? risk,
    earliestFinish: early,
    conservativeFinish: conservative,
    rows,
  };
}

/**
 * Elapsed time from the actual start of first through the finish of last.
 * Later entry can only reduce waiting. Pair the latest entry with the fastest
 * local path, and the earliest entry with the slowest. Deadlines are checked
 * separately by timeline(), so a missed deadline never truncates a duration.
 */
export function elapsedBounds(
  rows: readonly TimelineRow[],
  segments: readonly TimelineSegment[],
  first: number,
  last: number,
): { lower: number; upper: number | null } {
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 0 ||
    last < first ||
    last >= segments.length ||
    rows.length !== segments.length
  )
    throw new RangeError("耗时范围须对应同一条时间线上的连续区段。");
  const entry = rows[first]!;
  let lower = 0;
  let upper: number | null = 0;
  for (let i = first; i <= last; ++i) {
    const step = segments[i]!;
    if (rows[i]!.id !== step.id) throw new RangeError("时间线与区段顺序不一致。");
    // Work in minutes since entry. An unbounded approach can absorb every
    // finite opening wait, without making a bounded visit itself unbounded.
    // Counting starts at actual entry. An uncertain opening at the entry itself
    // cannot add a second wait to the time spent inside.
    const floor = i === first ? 0 : (step.earliestStart ?? 0);
    const lateOpening = i === first ? 0 : (step.lateOpening ?? floor);
    const lateFloor = entry.conservativeStart === null ? 0 : floor - entry.conservativeStart;
    lower = minute(advanceSegment(lower, step.minMinutes, lateFloor).finish);
    upper =
      upper === null || step.maxMinutes === null
        ? null
        : minute(advanceSegment(upper, step.maxMinutes, lateOpening - entry.earliestStart).finish);
  }
  return { lower, upper };
}

/** Find the earliest departure that meets a relative cap and all absolute limits. */
export function flexibleStart(
  earliest: number,
  segments: readonly TimelineSegment[],
  maxMinutes: number,
): number {
  minute(maxMinutes);
  const baseline = timeline(earliest, segments);
  // Delaying departure can absorb waiting, but can never repair a missed deadline.
  if (baseline.status === "impossible") return earliest;
  const first = baseline.rows[0]!;
  function candidate(conservative: boolean): number | null {
    const finish = conservative ? baseline.conservativeFinish : baseline.earliestFinish;
    const cutoff = conservative ? first.latestStart : first.optimisticLatestStart;
    if (finish === null) return null;
    let active = 0;
    for (const step of segments) {
      const duration = conservative ? step.maxMinutes : step.minMinutes;
      if (duration === null) return null;
      active += duration;
    }
    // At any later start s, finish(s) = max(s + active, finish(earliest)).
    // The absolute cutoffs already account for every intervening duration.
    const start = Math.max(earliest, finish - maxMinutes);
    if (active > maxMinutes || (cutoff !== null && start > cutoff)) return null;
    return start;
  }
  return (baseline.status === "estimated" ? candidate(true) : null) ?? candidate(false) ?? earliest;
}
