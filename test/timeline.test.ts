import assert from "node:assert/strict";
import test from "node:test";
import { elapsedBounds, flexibleStart, timeline, type TimelineSegment } from "../src/timeline.ts";

function segment(
  id: string,
  minMinutes: number,
  maxMinutes: number | null = minMinutes,
): TimelineSegment {
  return { id, minMinutes, maxMinutes };
}

test("elapsed bounds combine opposite entry and visit extremes, excluding waits before entry", () => {
  for (const approach of [100, null]) {
    const steps = [
      segment("approach", 0, approach),
      { ...segment("walk", 10, 50), earliestStart: 5 },
      { ...segment("tour", 10, 30), earliestStart: 60 },
      segment("leave", 5, null),
    ];
    const { rows } = timeline(0, steps);
    assert.deepEqual(elapsedBounds(rows, steps, 1, 2), { lower: 20, upper: 85 });
    assert.deepEqual(elapsedBounds(rows, steps, 1, 1), { lower: 10, upper: 50 });
    assert.deepEqual(elapsedBounds(rows, steps, 1, 3), { lower: 25, upper: null });
    assert.throws(() => elapsedBounds(rows, steps, 2, 1), RangeError);
    assert.throws(() => elapsedBounds(rows, steps, 0, steps.length), RangeError);
    assert.throws(() => elapsedBounds(rows, steps, 0.5, 2), RangeError);
    assert.throws(() => elapsedBounds(rows, steps.slice().reverse(), 1, 2), RangeError);
  }
});

test("delaying a flexible start absorbs wait within both the duration cap and absolute deadlines", () => {
  const ride = { ...segment("ride", 20, 30), earliestStart: 100 };
  const walk = segment("walk", 10, 20);
  const steps = [walk, ride];
  assert.equal(flexibleStart(10, steps, 200), 10);
  assert.equal(flexibleStart(10, steps, 60), 70);
  assert.equal(flexibleStart(10, steps, 40), 80);
  assert.equal(flexibleStart(10, steps, 29), 10);
  assert.equal(flexibleStart(10, [{ ...walk, latestStart: 65 }, ride], 60), 60);
  assert.equal(flexibleStart(10, [{ ...walk, latestStart: 55 }, ride], 60), 10);
  assert.equal(flexibleStart(10, [walk, { ...ride, latestFinish: 125 }], 60), 60);
  assert.equal(flexibleStart(10, [walk, { ...ride, latestFinish: 115 }], 60), 10);
  assert.equal(flexibleStart(10, [walk, { ...ride, maxMinutes: null }], 60), 60);
  for (const cap of [-1, 1.5, Infinity, NaN])
    assert.throws(() => flexibleStart(10, steps, cap), RangeError);
});

test("enumerated entries and departures agree with elapsed and flexible start bounds", () => {
  for (const opens of [1, 7, 10]) {
    for (const departs of [5, 9, 15]) {
      const steps = [
        segment("approach", 1, 4),
        { ...segment("visit", 1, 3), earliestStart: 3, latestStart: departs },
        { ...segment("shuttle", 2, 4), earliestStart: opens, latestFinish: 13 },
      ];
      // Enumerate all durations independently. A deadline miss affects feasibility
      // but does not shorten the time spent waiting, walking or riding.
      const trials: {
        start: number;
        paths: { elapsed: number; total: number; ok: boolean }[];
      }[] = [];
      for (let start = 1; start <= 13; ++start) {
        const paths = [];
        for (let a = 1; a <= 4; ++a)
          for (let b = 1; b <= 3; ++b)
            for (let c = 2; c <= 4; ++c) {
              const entry = Math.max(start + a, 3);
              const finish = Math.max(entry + b, opens) + c;
              paths.push({
                elapsed: finish - entry,
                total: finish - start,
                ok: entry <= departs && finish <= 13,
              });
            }
        const elapsed = paths.map((p) => p.elapsed);
        assert.deepEqual(elapsedBounds(timeline(start, steps).rows, steps, 1, 2), {
          lower: Math.min(...elapsed),
          upper: Math.max(...elapsed),
        });
        trials.push({ start, paths });
      }
      for (let cap = 0; cap <= 15; ++cap) {
        const safe = trials.find((t) => t.paths.every((p) => p.ok && p.total <= cap));
        const possible = trials.find((t) => t.paths.some((p) => p.ok && p.total <= cap));
        assert.equal(flexibleStart(1, steps, cap), safe?.start ?? possible?.start ?? 1);
      }
    }
  }
});

test("compare deadlines at one origin by deducting all intervening legs and stops", () => {
  const steps = [
    segment("drive", 95, 115),
    segment("rest", 15),
    { ...segment("park", 10, 20), latestFinish: 710 },
    { ...segment("transfer", 25), latestStart: 730 },
    { ...segment("experience", 35), latestFinish: 760 },
  ];
  const result = timeline(555, steps);
  assert.equal(result.status, "conditional");
  assert.deepEqual(result.firstIssue, {
    id: "experience",
    reason: "latest_finish",
    shortfallMinutes: 5,
  });
  assert.equal(result.earliestFinish, 735);
  assert.equal(result.conservativeFinish, 765);
  assert.deepEqual(
    result.rows.map((r) => r.latestStart),
    [550, 665, 680, 700, 725],
  );
  assert.deepEqual(
    result.rows.map((r) => r.optimisticLatestStart),
    [580, 675, 690, 700, 725],
  );
  assert.deepEqual(
    result.rows.map((r) => r.slackMinutes),
    [-5, -5, -5, -5, -5],
  );
  assert.equal(timeline(550, steps).status, "estimated");
  assert.equal(timeline(580, steps).status, "conditional");
  assert.equal(timeline(581, steps).status, "impossible");
});

test("a fixed first service forces waiting that cannot be recovered by finishing earlier", () => {
  const connection = [
    { ...segment("shuttle", 20), earliestStart: 540 },
    { ...segment("road", 40), latestFinish: 590 },
  ];
  for (const lead of [segment("walk", 60, 90), segment("walk", 1)]) {
    const result = timeline(400, [lead, ...connection]);
    assert.equal(result.status, "impossible");
    assert.deepEqual(result.firstIssue, {
      id: "road",
      reason: "latest_finish",
      shortfallMinutes: 10,
    });
    assert.equal(result.earliestFinish, 600);
    assert.equal(result.conservativeFinish, 600);
    const [walk, shuttle] = result.rows;
    assert.equal(shuttle!.earliestWaitMinutes, 140 - lead.minMinutes);
    assert.equal(shuttle!.waitMinutes, 140 - lead.maxMinutes!);
    assert.equal(shuttle!.latestStart, 530);
    assert.equal(shuttle!.slackMinutes, -10);
    assert.equal(walk!.latestStart, null);
    assert.equal(walk!.optimisticLatestStart, null);
    assert.equal(walk!.slackMinutes, null);
  }
});

test("opening estimates use opposite arrivals for wait bounds and separate cutoffs", () => {
  const steps = [
    segment("approach", 20, 30),
    { ...segment("photo", 10), earliestStart: 140, lateOpening: 180, latestFinish: 175 },
  ];
  const result = timeline(100, steps);
  const [lead, photo] = result.rows;
  assert.equal(result.status, "conditional");
  assert.equal(result.earliestFinish, 150);
  assert.equal(result.conservativeFinish, 190);
  assert.equal(photo!.minWaitMinutes, 10);
  assert.equal(photo!.maxWaitMinutes, 60);
  assert.equal(lead!.latestStart, null);
  assert.equal(lead!.optimisticLatestStart, 145);
  assert.deepEqual(elapsedBounds(result.rows, steps, 1, 1), { lower: 10, upper: 10 });
  assert.deepEqual(elapsedBounds(result.rows, steps, 0, 1), { lower: 50, upper: 90 });
  assert.throws(() => timeline(0, [{ ...steps[1]!, lateOpening: 139 }]), RangeError);
});

test("unknown approach keeps a local wait bounded without guaranteeing arrival", () => {
  const steps = [
    segment("approach", 20, null),
    segment("walk", 10),
    { ...segment("photo", 10), earliestStart: 140, lateOpening: 180 },
  ];
  const result = timeline(100, steps);
  assert.equal(result.conservativeFinish, null);
  assert.equal(result.rows[2]!.minWaitMinutes, 0);
  assert.equal(result.rows[2]!.maxWaitMinutes, 50);
  assert.deepEqual(elapsedBounds(result.rows, steps, 1, 2), { lower: 20, upper: 70 });
  assert.deepEqual(elapsedBounds(result.rows, steps, 0, 2), { lower: 50, upper: null });
});

test("waiting at an opening absorbs uncertainty, but only within the opening margin", () => {
  const steps = [
    segment("arrival", 20, 80),
    { ...segment("boarding", 0), earliestStart: 150, latestStart: 150 },
    segment("sailing", 30),
  ];
  const exact = timeline(70, steps);
  assert.equal(exact.status, "estimated");
  assert.equal(exact.earliestFinish, 180);
  assert.equal(exact.conservativeFinish, 180);
  assert.equal(exact.rows[0]!.slackMinutes, 0);
  assert.equal(exact.rows[1]!.earliestWaitMinutes, 60);
  assert.equal(exact.rows[1]!.waitMinutes, 0);
  assert.equal(exact.firstIssue, null);
  const late = timeline(71, steps);
  assert.equal(late.status, "conditional");
  assert.deepEqual(late.firstIssue, {
    id: "boarding",
    reason: "latest_start",
    shortfallMinutes: 1,
  });
  assert.equal(timeline(131, steps).status, "impossible");
});

test("overnight arrivals, rest, check-in and a next-day opening use continuous minutes", () => {
  const steps = [
    segment("return", 60),
    { ...segment("check-in", 15), latestStart: 1455 },
    segment("rest", 420),
    { ...segment("breakfast", 20), earliestStart: 1900 },
    { ...segment("walk", 30), latestFinish: 1950 },
  ];
  const result = timeline(1385, steps);
  assert.equal(result.status, "estimated");
  assert.equal(result.rows[1]!.earliestStart, 1445);
  assert.equal(result.rows[3]!.waitMinutes, 20);
  assert.equal(result.rows[0]!.latestStart, 1395);
  assert.equal(result.rows[0]!.slackMinutes, 10);
  assert.equal(result.conservativeFinish, 1950);
  assert.equal(timeline(1396, steps).firstIssue?.id, "check-in");
});

test("unknown travel does not become instantaneous or disappear behind an opening time", () => {
  const result = timeline(100, [
    segment("transfer", 5, null),
    { ...segment("boarding", 30), earliestStart: 180, latestFinish: 210 },
  ]);
  assert.equal(result.status, "conditional");
  assert.deepEqual(result.firstIssue, {
    id: "transfer",
    reason: "unknown_duration",
    shortfallMinutes: null,
  });
  assert.equal(result.earliestFinish, 210);
  assert.equal(result.conservativeFinish, null);
  assert.equal(result.rows[0]!.latestStart, null);
  assert.equal(result.rows[0]!.optimisticLatestStart, 175);
  assert.equal(result.rows[1]!.latestStart, 180);
  assert.equal(result.rows[1]!.conservativeStart, null);
  assert.equal(result.rows[1]!.waitMinutes, null);
  assert.equal(result.rows[1]!.slackMinutes, null);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
});

test("no finite duration cap differs from no deadline; the start cutoff can still be known", () => {
  const free = timeline(25, [segment("wander", 2)]);
  assert.equal(free.status, "estimated");
  assert.equal(free.rows[0]!.latestStart, null);
  assert.equal(free.rows[0]!.slackMinutes, null);
  const open = timeline(25, [
    segment("walk", 10),
    { ...segment("stay", 0, null), latestStart: 50 },
  ]);
  assert.equal(open.status, "conditional");
  assert.equal(open.conservativeFinish, null);
  assert.equal(open.rows[0]!.latestStart, 40);
  assert.equal(open.rows[0]!.slackMinutes, 15);
  assert.equal(open.rows[1]!.latestStart, 50);
});

test("a proven lower-bound miss takes precedence over earlier risks, never over an earlier proven miss", () => {
  const result = timeline(100, [
    { ...segment("possible", 10, 30), latestFinish: 120 },
    segment("unknown", 25, null),
    { ...segment("miss", 15), latestStart: 130, latestFinish: 140 },
    { ...segment("later", 40), latestFinish: 150 },
  ]);
  assert.equal(result.status, "impossible");
  assert.deepEqual(result.firstIssue, { id: "miss", reason: "latest_start", shortfallMinutes: 5 });
  const badWindow = timeline(0, [{ ...segment("closed", 1), earliestStart: 80, latestStart: 60 }]);
  assert.equal(badWindow.status, "impossible");
  assert.equal(badWindow.firstIssue?.shortfallMinutes, 20);
});

test("reject malformed durations, invalid minute axes, empty timelines, ambiguous IDs and unsafe sums", () => {
  const good = segment("leg", 1, 2);
  assert.throws(() => timeline(0, []), RangeError);
  assert.throws(() => timeline(0, [good, good]), RangeError);
  assert.throws(() => timeline(0, [segment(" ", 1)]), RangeError);
  assert.throws(() => timeline(0, [segment("reverse", 2, 1)]), RangeError);
  assert.throws(() => timeline(Number.MAX_SAFE_INTEGER - 1, [good]), RangeError);
  for (const value of [-1, 0.5, Infinity, NaN]) {
    assert.throws(() => timeline(value, [good]), RangeError);
    for (const key of ["minMinutes", "maxMinutes", "earliestStart", "latestStart", "latestFinish"])
      assert.throws(() => timeline(0, [{ ...good, [key]: value }]), RangeError);
  }
});

test("independent integer enumeration agrees with both forward feasibility and backward cutoffs", () => {
  // Exhaust every duration in small ranges, then search every possible start
  // minute independently instead of deriving a boundary from the previous one.
  for (const opens of [1, 5, 9, 15]) {
    for (const departs of [5, 10, 15]) {
      for (const ends of [7, 10, 15, 20]) {
        const steps = [
          segment("a", 1, 3),
          { ...segment("b", 2, 4), earliestStart: opens, latestStart: departs },
          { ...segment("c", 1, 2), latestFinish: ends },
        ];
        function fits(start: number, durations: number[], from = 0) {
          const b = from === 0 ? Math.max(start + durations[0]!, opens) : start;
          if (from < 2 && (b < opens || b > departs)) return false;
          const c = from === 2 ? start : b + durations[1]!;
          return c + durations[2]! <= ends;
        }
        for (let start = 0; start <= 10; ++start) {
          const all: boolean[] = [];
          for (let a = 1; a <= 3; ++a)
            for (let b = 2; b <= 4; ++b)
              for (let c = 1; c <= 2; ++c) all.push(fits(start, [a, b, c]));
          const result = timeline(start, steps);
          assert.equal(
            result.status,
            all.every(Boolean) ? "estimated" : all.some(Boolean) ? "conditional" : "impossible",
          );
          for (const [i, row] of result.rows.entries()) {
            for (const [bound, durations] of [
              [row.latestStart, [3, 4, 2]],
              [row.optimisticLatestStart, [1, 2, 1]],
            ] as const) {
              let best: number | null = null;
              for (let s = 0; s <= ends; ++s) if (fits(s, [...durations], i)) best = s;
              if (best === null)
                assert.ok(bound === null || bound < (steps[i]!.earliestStart ?? 0));
              else assert.equal(bound, best);
            }
          }
        }
      }
    }
  }
});
