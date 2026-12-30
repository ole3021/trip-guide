import { finding, type Facts, type Finding } from "./findings.ts";
import type { Brief, Guide, Route } from "./contract.ts";

type Arrangement = Guide["arrangements"][number];
type Window = NonNullable<Arrangement["session"]>;

export type Admission = { hours?: Window; last?: string };

// Internal projection only. Never expose the traveler's clock constraints
// or add checkpoints to the validation report or the reader schema.
export type RouteBudget = {
  min: number;
  max: number;
  waiting: number;
  remaining: Map<string, number>;
  trialEnd?: number;
};

export type RouteTotals = {
  groupId: string;
  durationMinutes: number;
  walkingMinutes: number;
  transferMinutes: number;
  minDurationMinutes?: number;
  onsiteMinutes?: number;
  reducedMinutes?: number;
};

export const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

// Shared with the private timeline calculation. Keep this primitive in the
// browser-safe reader's existing dependency graph.
export function advanceSegment(arrival: number, duration: number, earliestStart = 0) {
  const start = Math.max(arrival, earliestStart);
  return { start, finish: start + duration, waitMinutes: start - arrival };
}

export function itinerary(
  guide: Omit<Guide, "version">,
  constraints: Brief["limits"],
  admission: Map<string, Admission>,
  arrangements: Map<string, Arrangement>,
  totals?: RouteTotals[],
  routes?: Route[],
  budgets?: Map<string, RouteBudget>,
) {
  const areas = new Map(guide.places.map((place) => [place.id, place.area]));
  const areaFor = new Map(guide.activities.map((a) => [a.id, a.placeId && areas.get(a.placeId)]));
  let visited = new Set<string>();
  let lastArea = "";
  const common = constraints.filter((l) => !l.date && !l.day);
  const wholeRoute = guide.mode === "area" ? common : [];
  let elapsed = 0;
  let onsiteElapsed = 0;
  let totalWalking = 0;
  let onsiteWalking = 0;

  const issues: Finding[] = [];
  // Adjacent area groups are parts of one day. Carry both ends of the timing
  // calculation so fixed windows can force waiting across a group boundary.
  type Progress = {
    end: number;
    active: number;
    latestDeparture: number;
    elapsed: number;
    area: string;
    seen: Set<string>;
  };
  let progress: Progress | undefined;
  let minimum: Progress | undefined;
  type Substitution = {
    groupId: string;
    replace: string;
    candidate: string;
    durationDelta: number;
    onsiteDelta: number;
    walkingDelta: number;
    onsiteWalkingDelta: number;
    progress: Progress;
  };
  const substitutions: Substitution[] = [];

  for (const [i, group] of guide.groups.entries()) {
    const day = i + 1;
    function reject(rule: string, reason: string, objects: string[], facts: Facts = {}) {
      issues.push(finding("schedule_" + rule, reason, [group.id, ...objects], facts));
    }
    const free = group.unordered;
    const route = routes?.find((r) => r.groupId === group.id);
    const legs = route?.legs ?? [];
    const segments = new Map<string | undefined, Route["legs"]>();
    for (const leg of legs) {
      const list = segments.get(leg.before) ?? [];
      list.push(leg);
      segments.set(leg.before, list);
    }
    const tail = segments.get(undefined) ?? [];
    // In area mode only the outer edges of the entire route are off site.
    const first = guide.mode !== "area" || i === 0;
    const last = guide.mode !== "area" || i === guide.groups.length - 1;
    const approachWalk = (id: string) =>
      first ? (segments.get(id) ?? []).reduce((sum, l) => sum + (l.walkingMinutes ?? 0), 0) : 0;
    const exitWalking = tail.reduce((sum, l) => sum + (l.walkingMinutes ?? 0), 0);
    const specific = constraints.filter((l) =>
      group.date ? l.date === group.date : l.day === day,
    );
    const limits = [...common, ...specific];
    const full = limits.filter((l) => l.scope !== "onsite");
    const fullStart = Math.max(0, ...full.map((l) => minutes(l.available?.start ?? "00:00")));
    const fullEnd = Math.min(
      1440,
      ...full.map((l) => (l.available ? minutes(l.available.end) : 1440)),
    );
    // A proposed departure fixes the simulation origin, never the traveler's
    // availability or the entry window. Every variant must use the same clock.
    let trialStart: number | undefined;
    if (route?.trialStart) {
      if (guide.mode !== "day" || free)
        reject("trial_mode", "建议动身时刻只适用于按天的有序路线", []);
      else {
        trialStart = minutes(route.trialStart);
        if (trialStart < fullStart || trialStart > fullEnd)
          reject("trial_window", "建议动身时刻须在全程可用时段内", []);
      }
    }
    const origin = trialStart ?? fullStart;
    const from = Math.max(0, ...limits.map((l) => minutes(l.available?.start ?? "00:00")));
    const until = Math.min(
      1440,
      ...limits.map((l) => (l.available ? minutes(l.available.end) : 1440)),
    );
    const maxMinutes = Math.min(...limits.map((l) => l.maxMinutes ?? Infinity));
    if (from >= until)
      reject("empty_window", group.id + " 每日可用时段没有交集", [], { from, until });

    // An entry deadline constrains arrival. It does not shorten a visit already under way.
    function bounds(a: Arrangement) {
      const rule = admission.get(a.activityId);
      const slot = a.suggested ?? a.session;
      const window = a.fixedWindow ?? a.booking?.window;
      const earliest = Math.max(
        from,
        minutes(rule?.hours?.start ?? "00:00"),
        minutes(window?.start ?? a.entryTime ?? "00:00"),
      );
      const deadline = Math.min(
        window ? minutes(window.end) - 1 : 1440,
        a.entryTime ? minutes(a.entryTime) : 1440,
        rule?.last ? minutes(rule.last) - 1 : 1440,
      );
      const close = Math.min(until, rule?.hours ? minutes(rule.hours.end) : 1440);
      return { slot, earliest, deadline, close };
    }

    for (const id of group.pool) {
      const a = arrangements.get(id);
      if (!a) continue;
      const { slot, earliest, deadline, close } = bounds(a);
      const start = slot ? minutes(slot.start) : earliest;
      const end = slot ? minutes(slot.end) : start + a.durationMinutes;
      if (start < earliest || start > deadline)
        reject("entry_window", id + " 入场时间不符合预约、开放或停止入场限制", [id], {
          start,
          earliest,
          deadline,
        });
      if (a.durationMinutes > maxMinutes)
        reject("visit_duration", id + " 单项超过可用总时长", [id], {
          durationMinutes: a.durationMinutes,
          maxMinutes,
        });
      if (start < earliest || end > close || end - start < a.durationMinutes)
        reject("visit_window", id + " 与开放时段或可用时间不符", [id], {
          start,
          end,
          earliest,
          close,
          durationMinutes: a.durationMinutes,
        });
      for (const limit of limits) {
        if (limit.maxWalkingMinutes === undefined) continue;
        const walkingMinutes =
          a.walkingMinutes -
          (limit.scope === "onsite" && group.selected[0] === id ? approachWalk(id) : 0);
        if (walkingMinutes > limit.maxWalkingMinutes)
          reject("visit_walking", id + " 单项步行负担超限", [id], {
            walkingMinutes,
            maxWalkingMinutes: limit.maxWalkingMinutes,
          });
      }
    }

    // Try one actual substitution at a time. Keep later suggestions fixed and schedule
    // flexible visits as early as possible. Only the original route affects later days.
    function simulate(
      replace?: string,
      candidate?: Arrangement,
      variant?: "minimum" | "reduced",
      prior = progress,
    ) {
      function conflict(rule: string, reason: string, objects: string[], facts: Facts = {}) {
        if (variant === "minimum") return; // Only the conservative timeline determines acceptance.
        if (variant === "reduced")
          return reject(rule, "精简路线：" + reason, objects, { ...facts, reduced: true });
        if (replace && candidate) {
          reject(
            rule,
            replace +
              " 与备选 " +
              candidate.id +
              " 时段不兼容或路线不可行。" +
              reason +
              "。可改为仅在本组列出。",
            [...new Set([replace, candidate.id, ...objects])],
            { ...facts, replace, candidate: candidate.id },
          );
        } else reject(rule, reason, objects, facts);
      }
      const seen = new Set(prior?.seen ?? visited);
      let area = prior?.area ?? lastArea;
      let walking = 0;
      let end = prior?.end ?? origin;
      let active = prior?.active ?? 0;
      let latestDeparture = prior?.latestDeparture ?? until;
      let previous = "";
      let transfers = 0;
      let approach = 0;
      let approachWait = 0;
      let approachWalking = 0;
      const stops =
        budgets && route && !variant && !replace
          ? new Map<string, { end: number; active: number }>()
          : undefined;
      function travel(parts: Route["legs"]) {
        // Consecutive legs share a clock. The same earliest-start gate applies
        // to the primary, minimum, reduced and substitution simulations.
        let cursor = end;
        let duration = 0;
        for (const leg of parts) {
          const length = variant === "minimum" ? leg.minMinutes : leg.maxMinutes;
          const next = advanceSegment(cursor, length, leg.notBefore ? minutes(leg.notBefore) : 0);
          if (leg.departBy) {
            const deadline = minutes(leg.departBy);
            latestDeparture = Math.min(latestDeparture, deadline - active - duration);
            if (next.start > deadline)
              conflict("departure", "赶不上末班或最晚出发时刻", leg.before ? [leg.before] : [], {
                earliestDeparture: next.start,
                deadline,
              });
          }
          cursor = next.finish;
          duration += length;
        }
        return { duration, wait: cursor - end - duration };
      }
      for (const id of group.selected) {
        const original = arrangements.get(id);
        if (!original) continue;
        const replacement = id === replace ? candidate : undefined;
        const a = replacement ?? original;
        if (free && !original.retained && !replacement) continue;
        const parts = segments.get(id) ?? [];
        const planned = travel(parts);
        const inbound =
          variant === "minimum"
            ? planned.duration
            : parts.some((leg) => leg.notBefore)
              ? Math.max(a.transferMinutes, planned.duration)
              : a.transferMinutes;
        if (id === group.selected[0] && first) {
          approach = inbound;
          approachWait = planned.wait;
          approachWalking = replacement ? 0 : approachWalk(id);
        }
        // Removing a visit must not silently remove the train to the destination,
        // a meal, or a connection. Retain the original transit budget throughout.
        if (variant === "reduced" && route?.reduced?.omit.includes(id)) {
          active += inbound;
          end += inbound + planned.wait;
          transfers += inbound;
          walking += parts.reduce((sum, leg) => sum + (leg.walkingMinutes ?? 0), 0);
          continue;
        }
        const here = areaFor.get(a.activityId);
        if (!free && here) {
          if (area && area !== here) {
            if (seen.has(here) && !a.returnReason)
              conflict("detour", a.id + " 折返缺少具体理由", [a.id]);
            if (previous && !a.transferMinutes)
              conflict("missing_transfer", a.id + " 跨区未留交通时间", [previous, a.id], {
                transferMinutes: a.transferMinutes,
              });
          }
          seen.add(here);
          area = here;
        }
        // An optional checklist item need not share the day with any other option.
        const independent = free && replacement && !original.retained;
        const arrival = independent ? from : end + inbound + planned.wait;
        const { slot, earliest, deadline, close } = bounds(a);
        const target = bounds(original);
        const floor = Math.max(
          arrival,
          earliest,
          target.slot ? minutes(target.slot.start) : target.earliest,
        );
        const ceiling = Math.min(close, target.slot ? minutes(target.slot.end) : target.close);
        const start = slot ? minutes(slot.start) : floor;
        // The on-site clock starts at admission. Arrival already includes any
        // wait for the inbound service, so add only the remaining entry delay.
        if (first && id === group.selected[0]) approachWait += Math.max(0, start - arrival);
        const finish = slot ? minutes(slot.end) : start + a.durationMinutes;
        if (start < floor)
          conflict(
            "conflict",
            a.id + " 时间冲突或交通余量不足",
            previous ? [previous, a.id] : [a.id],
            {
              start,
              earliestStart: floor,
              arrival,
              transferMinutes: a.transferMinutes,
              shortfallMinutes: floor - start,
            },
          );
        if (start > deadline)
          conflict("entry_deadline", a.id + " 无法在保留或截止时段内入场", [a.id], {
            start,
            deadline,
          });
        if (finish > ceiling)
          conflict("finish", a.id + " 超出开放时段或可用时间", [a.id], {
            finish,
            latestFinish: ceiling,
          });
        if (independent) continue;
        // A flexible first visit can start later. Every deadline bounds departure
        // by the travel and visit time that must precede it.
        const latestStart = slot ? start : Math.min(deadline, ceiling - a.durationMinutes);
        active += inbound;
        latestDeparture = Math.min(latestDeparture, latestStart - active);
        active += finish - start;
        end = finish;
        stops?.set(id, { end, active });
        walking += a.walkingMinutes;
        previous = a.id;
        transfers += inbound;
      }
      // Inbound legs are already reserved in transferMinutes. Add only the tail,
      // and preserve idle gaps between appointments when computing the lower bound.
      const { duration: exit, wait: exitWait } = travel(tail);
      const finish = end + exit + exitWait;
      const cumulative = Math.max(active + exit, finish - (trialStart ?? latestDeparture));
      const duration = cumulative - (prior?.elapsed ?? 0);
      // A flexible origin may absorb some waiting. Only the part actually
      // counted before entry or after the last visit falls outside on-site time.
      const departed = finish - cumulative;
      const approachDelay = Math.max(0, approachWait - Math.max(0, departed - origin));
      const exitDelay = Math.min(exitWait, cumulative - active - exit);
      const onsite = duration - approach - approachDelay - (last ? exit + exitDelay : 0);
      const localWalking = walking - approachWalking + (last ? 0 : exitWalking);
      if (exit && finish > fullEnd)
        conflict("return_window", group.id + " 离场或返程超过可用时段", [], {
          finish,
          latestFinish: fullEnd,
          exitMinutes: exit,
        });
      for (const limit of limits) {
        const local = limit.scope === "onsite";
        const durationMinutes = local ? onsite : duration;
        const walkingMinutes = local ? localWalking : walking + exitWalking;
        if (limit.maxMinutes !== undefined && durationMinutes > limit.maxMinutes)
          conflict(
            "duration",
            group.id + (local ? " 现场时长" : " 含转场的总时长") + "超过可用时间",
            [],
            {
              durationMinutes,
              transferMinutes: transfers + exit - (local ? approach + (last ? exit : 0) : 0),
              maxMinutes: limit.maxMinutes,
            },
          );
        if (limit.maxWalkingMinutes !== undefined && walkingMinutes > limit.maxWalkingMinutes)
          conflict("walking", group.id + " 步行负担超限", [], {
            walkingMinutes,
            maxWalkingMinutes: limit.maxWalkingMinutes,
          });
      }
      return {
        duration,
        stops,
        onsite,
        localWalking,
        walking: walking + exitWalking,
        transfers: transfers + exit,
        seen,
        area,
        progress: {
          end: finish,
          active: active + exit,
          latestDeparture,
          elapsed: cumulative,
          seen,
          area,
        },
      };
    }

    const primary = simulate();
    const reduced = route?.reduced && simulate(undefined, undefined, "reduced");
    // Replay each earlier substitution against the unchanged rest of the route.
    // A longer first visit can miss the last shuttle even with no overall limit.
    if (!free) {
      for (const swap of substitutions) {
        const next = simulate(
          swap.replace,
          arrangements.get(swap.candidate),
          undefined,
          swap.progress,
        );
        swap.durationDelta += next.duration - primary.duration;
        swap.onsiteDelta += next.onsite - primary.onsite;
        swap.progress = next.progress;
      }
    }
    for (const id of group.selected) {
      for (const other of arrangements.get(id)?.alternatives ?? []) {
        const choice = arrangements.get(other);
        if (!choice) continue;
        const replacement = simulate(id, choice);
        if (guide.mode === "area" && !free)
          substitutions.push({
            groupId: group.id,
            replace: id,
            candidate: other,
            durationDelta: replacement.duration - primary.duration,
            onsiteDelta: replacement.onsite - primary.onsite,
            walkingDelta: replacement.walking - primary.walking,
            onsiteWalkingDelta: replacement.localWalking - primary.localWalking,
            progress: replacement.progress,
          });
      }
    }
    if (!free) {
      const lower = route && simulate(undefined, undefined, "minimum", minimum);
      if (budgets && primary.stops && lower) {
        const { end, active, elapsed } = primary.progress;
        // The forward pass starts as early as possible. Postponing the
        // origin to absorb avoidable waits shifts each stop until its
        // original clock gate takes over. Fixed appointments stay put.
        const departure = trialStart ?? end - elapsed;
        const remaining = new Map<string, number>();
        for (const [id, stop] of primary.stops) {
          const finish = Math.max(stop.end, departure + stop.active);
          remaining.set(id, end - finish);
        }
        budgets.set(group.id, {
          min: lower.duration,
          max: primary.duration,
          waiting: primary.duration - (active - (progress?.active ?? 0)),
          remaining,
          ...(trialStart !== undefined && { trialEnd: end }),
        });
      }
      totals?.push({
        groupId: group.id,
        durationMinutes: primary.duration,
        walkingMinutes: primary.walking,
        transferMinutes: primary.transfers,
        ...(lower && {
          minDurationMinutes: lower.duration,
          onsiteMinutes: primary.onsite,
          ...(reduced && { reducedMinutes: reduced.duration }),
        }),
      });
      elapsed += primary.duration;
      onsiteElapsed += primary.onsite;
      totalWalking += primary.walking;
      onsiteWalking += primary.localWalking;
      visited = primary.seen;
      lastArea = primary.area;
      if (guide.mode === "area") {
        progress = primary.progress;
        minimum = lower?.progress;
      }
    }
  }

  // A private limit on an area route covers every ordered group. Check each
  // substitution against the complete itinerary, including groups after it.
  for (const overall of wholeRoute) {
    const available = overall.available
      ? minutes(overall.available.end) - minutes(overall.available.start)
      : 1440;
    const maxMinutes = Math.min(available, overall.maxMinutes ?? Infinity);
    const maxWalkingMinutes = overall.maxWalkingMinutes ?? Infinity;
    for (const swap of [undefined, ...substitutions]) {
      const local = overall.scope === "onsite";
      const durationMinutes = local
        ? onsiteElapsed + (swap?.onsiteDelta ?? 0)
        : elapsed + (swap?.durationDelta ?? 0);
      const walkingMinutes = local
        ? onsiteWalking + (swap?.onsiteWalkingDelta ?? 0)
        : totalWalking + (swap?.walkingDelta ?? 0);
      const objects = swap ? [swap.groupId, swap.replace, swap.candidate] : ["guide"];
      const prefix = swap
        ? swap.replace + " 与备选 " + swap.candidate + " 时段不兼容或路线不可行。"
        : "";
      const facts: Facts = swap ? { replace: swap.replace, candidate: swap.candidate } : {};
      if (durationMinutes > maxMinutes)
        issues.push(
          finding("schedule_route_duration", prefix + "整段路线与转场超过可用总时长", objects, {
            ...facts,
            durationMinutes,
            maxMinutes,
          }),
        );
      if (walkingMinutes > maxWalkingMinutes)
        issues.push(
          finding("schedule_route_walking", prefix + "整段路线步行负担超限", objects, {
            ...facts,
            walkingMinutes,
            maxWalkingMinutes,
          }),
        );
    }
  }
  return issues;
}
