import { timeline, flexibleStart, elapsedBounds, type TimelineSegment } from "../src/timeline.ts";
let seed = 18673;
const rand = (bound: number) => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) % bound;
};
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const counts = {
  chains: 0,
  paths: 0,
  rows: 0,
  suffixBounds: 0,
  spans: 0,
  delayed: 0,
  flexible: 0,
  unknown: 0,
  fixed: 0,
  late: 0,
  startLimit: 0,
  endLimit: 0,
  earlyLateConflict: 0,
};
for (let t = 0; t < 10000; t++) {
  const start = rand(6);
  const steps: TimelineSegment[] = Array.from({ length: 1 + rand(5) }, (_, i) => {
    const minMinutes = rand(4),
      maxMinutes = rand(7) === 0 ? null : minMinutes + rand(3);
    const earliestStart = rand(4) === 1 ? undefined : rand(12);
    const lateOpening = rand(3) === 0 ? undefined : (earliestStart ?? 0) + rand(4);
    const latestStart = rand(4) === 1 ? rand(20) : undefined;
    const latestFinish = rand(3) === 1 ? rand(20) : undefined;
    if (latestStart !== undefined) counts.startLimit++;
    if (latestFinish !== undefined) counts.endLimit++;
    if (maxMinutes === null) counts.unknown++;
    if (maxMinutes === minMinutes) counts.fixed++;
    if (lateOpening !== undefined && lateOpening > (earliestStart ?? 0)) counts.late++;
    return {
      id: String(i),
      minMinutes,
      maxMinutes,
      earliestStart,
      lateOpening,
      latestStart,
      latestFinish,
    };
  });
  const result = timeline(start, steps);
  function check(label: string, i: number, actual: unknown, want: unknown) {
    if (actual !== want)
      throw Error(JSON.stringify({ label, i, actual, want, start, steps, result }, null, 2));
  }
  counts.chains++;
  // Durations and opening times vary independently. 40 exceeds every finite
  // clock, deadline and cap, so it witnesses all relevant unbounded cases.
  const cases = steps.map((s) => {
    const ds = s.maxMinutes === null ? [s.minMinutes, 40] : range(s.minMinutes, s.maxMinutes);
    const os = range(s.earliestStart ?? 0, s.lateOpening ?? s.earliestStart ?? 0);
    return os.flatMap((o) => ds.map((d) => ({ o, d })));
  });
  function* combinations(i: number): Generator<{ o: number; d: number }[]> {
    if (i === steps.length) {
      yield [];
      return;
    }
    for (const suffix of combinations(i + 1)) for (const c of cases[i]!) yield [c, ...suffix];
  }
  const paths = [...combinations(0)];
  counts.paths += paths.length;
  function trial(path: (typeof paths)[number], departure: number, i = 0) {
    const waits: number[] = [],
      begins: number[] = [],
      ends: number[] = [];
    let ok = true,
      at = departure;
    for (let j = i; j < steps.length; j++) {
      const s = steps[j]!,
        { o, d } = path[j]!;
      const wait = at < o ? o - at : 0;
      at += wait;
      waits.push(wait);
      begins.push(at);
      if (at > (s.latestStart ?? Infinity)) ok = false;
      at += d;
      ends.push(at);
      if (at > (s.latestFinish ?? Infinity)) ok = false;
    }
    return { waits, begins, ends, ok, total: at - departure };
  }
  const outcomes = paths.map((p) => trial(p, start));
  const unknown = steps.some((s) => s.maxMinutes === null);
  check(
    "status",
    0,
    result.status,
    outcomes.every((v) => v.ok) && !unknown
      ? "estimated"
      : outcomes.some((v) => v.ok)
        ? "conditional"
        : "impossible",
  );
  for (let i = 0; i < steps.length; i++) {
    const row = result.rows[i]!,
      s = steps[i]!;
    counts.rows++;
    const waits = outcomes.map((v) => v.waits[i]!);
    check("minWait", i, row.minWaitMinutes, Math.min(...waits));
    check("maxWait", i, row.maxWaitMinutes, Math.max(...waits));
    for (let j = i; j < steps.length; j++) {
      const span = elapsedBounds(result.rows, steps, i, j);
      const values = outcomes.map((v) => v.ends[j]! - v.begins[i]!);
      check("elapsed min", i, span.lower, Math.min(...values));
      check(
        "elapsed max",
        i,
        span.upper,
        steps.slice(i, j + 1).some((k) => k.maxMinutes === null) ? null : Math.max(...values),
      );
      counts.spans++;
    }
    // A bound before this row's own opening reports a shortfall. Its
    // actionable cutoff is null. Minute 20 implies no finite deadline.
    const suffix = [...combinations(i)].map((a) => [...paths[0]!.slice(0, i), ...a]);
    let safe: number | null = null,
      possible: number | null = null;
    for (let d = 0; d <= 20; d++) {
      const success = suffix.map((p) => p[i]!.o <= d && trial(p, d, i).ok);
      if (success.every(Boolean)) safe = d;
      if (success.some(Boolean)) possible = d;
    }
    const cutoff = (n: number | null, floor: number) => (n !== null && n >= floor ? n : null);
    if (row.latestStart !== null && row.latestStart < (s.lateOpening ?? s.earliestStart ?? 0))
      counts.earlyLateConflict++;
    check(
      "latest",
      i,
      cutoff(row.latestStart, s.lateOpening ?? s.earliestStart ?? 0),
      safe === 20 ? null : safe,
    );
    check(
      "optimistic",
      i,
      cutoff(row.optimisticLatestStart, s.earliestStart ?? 0),
      possible === 20 ? null : possible,
    );
    counts.suffixBounds += 2;
  }
  for (const cap of [rand(21), rand(21)]) {
    let safe: number | undefined, possible: number | undefined;
    for (let d = start; d <= 20; d++) {
      const fits = paths.map((p) => {
        const v = trial(p, d);
        return v.ok && v.total <= cap;
      });
      if (fits.some(Boolean)) possible ??= d;
      if (fits.every(Boolean)) {
        safe = d;
        break;
      }
    }
    const want = safe ?? possible ?? start;
    if (want > start) counts.delayed++;
    check("flexible " + cap, 0, flexibleStart(start, steps, cap), want);
    counts.flexible++;
  }
}
console.log(counts);
