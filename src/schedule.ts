import { finding, type Facts, type Finding } from "./findings.ts";
import type { Brief, Guide } from "./contract.ts";

type Arrangement = Guide["arrangements"][number];
type Window = NonNullable<Arrangement["session"]>;

export type Admission = { hours?: Window; last?: string };

export type RouteTotals = {
  groupId: string;
  durationMinutes: number;
  walkingMinutes: number;
  transferMinutes: number;
};

export const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

export function itinerary(
  guide: Omit<Guide, "version">,
  constraints: Brief["limits"],
  admission: Map<string, Admission>,
  arrangements: Map<string, Arrangement>,
  totals?: RouteTotals[],
) {
  const areas = new Map(guide.places.map((place) => [place.id, place.area]));
  const areaFor = new Map(guide.activities.map((a) => [a.id, a.placeId && areas.get(a.placeId)]));
  let visited = new Set<string>();
  let lastArea = "";
  const common = constraints.find((l) => !l.date && !l.day);
  const overall = guide.mode === "area" ? common : undefined;
  let elapsed = 0;
  let totalWalking = 0;

  const issues: Finding[] = [];
  type Substitution = {
    groupId: string;
    replace: string;
    candidate: string;
    durationDelta: number;
    walkingDelta: number;
  };
  const substitutions: Substitution[] = [];

  for (const [i, group] of guide.groups.entries()) {
    const day = i + 1;
    function reject(rule: string, reason: string, objects: string[], facts: Facts = {}) {
      issues.push(finding("schedule_" + rule, reason, [group.id, ...objects], facts));
    }
    const free = group.unordered;
    const specific = constraints.find((l) => (group.date ? l.date === group.date : l.day === day));
    const limits = [common, specific].filter((l) => l !== undefined);
    const from = Math.max(0, ...limits.map((l) => minutes(l.available?.start ?? "00:00")));
    const until = Math.min(
      1440,
      ...limits.map((l) => (l.available ? minutes(l.available.end) : 1440)),
    );
    const maxMinutes = Math.min(...limits.map((l) => l.maxMinutes ?? Infinity));
    const maxWalkingMinutes = Math.min(...limits.map((l) => l.maxWalkingMinutes ?? Infinity));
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
      if (a.walkingMinutes > maxWalkingMinutes)
        reject("visit_walking", id + " 单项步行负担超限", [id], {
          walkingMinutes: a.walkingMinutes,
          maxWalkingMinutes,
        });
    }

    // Try one actual substitution at a time. Keep later suggestions fixed and schedule
    // flexible visits as early as possible. Only the original route affects later days.
    function simulate(replace?: string, candidate?: Arrangement) {
      function conflict(rule: string, reason: string, objects: string[], facts: Facts = {}) {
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
      const seen = new Set(visited);
      let area = lastArea;
      let walking = 0;
      let end = from;
      let active = 0;
      let latestDeparture = until;
      let previous = "";
      let transfers = 0;
      for (const id of group.selected) {
        const original = arrangements.get(id);
        if (!original) continue;
        const replacement = id === replace ? candidate : undefined;
        const a = replacement ?? original;
        if (free && !original.retained && !replacement) continue;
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
        const arrival = independent ? from : end + a.transferMinutes;
        const { slot, earliest, deadline, close } = bounds(a);
        const target = bounds(original);
        const floor = Math.max(
          arrival,
          earliest,
          target.slot ? minutes(target.slot.start) : target.earliest,
        );
        const ceiling = Math.min(close, target.slot ? minutes(target.slot.end) : target.close);
        const start = slot ? minutes(slot.start) : floor;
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
        active += a.transferMinutes;
        latestDeparture = Math.min(latestDeparture, latestStart - active);
        active += finish - start;
        end = finish;
        walking += a.walkingMinutes;
        previous = a.id;
        transfers += a.transferMinutes;
      }
      const duration = Math.max(active, end - latestDeparture);
      if (duration > maxMinutes)
        conflict("duration", group.id + " 含转场的总时长超过可用时间", [], {
          durationMinutes: duration,
          transferMinutes: transfers,
          maxMinutes,
        });
      if (walking > maxWalkingMinutes)
        conflict("walking", group.id + " 步行负担超限", [], {
          walkingMinutes: walking,
          maxWalkingMinutes,
        });
      return { duration, walking, transfers, seen, area };
    }

    const primary = simulate();
    for (const id of group.selected) {
      for (const other of arrangements.get(id)?.alternatives ?? []) {
        const choice = arrangements.get(other);
        if (!choice) continue;
        const replacement = simulate(id, choice);
        if (overall && !free)
          substitutions.push({
            groupId: group.id,
            replace: id,
            candidate: other,
            durationDelta: replacement.duration - primary.duration,
            walkingDelta: replacement.walking - primary.walking,
          });
      }
    }
    if (!free) {
      totals?.push({
        groupId: group.id,
        durationMinutes: primary.duration,
        walkingMinutes: primary.walking,
        transferMinutes: primary.transfers,
      });
      elapsed += primary.duration;
      totalWalking += primary.walking;
      visited = primary.seen;
      lastArea = primary.area;
    }
  }

  // A private limit on an area route covers every ordered group. Check each
  // substitution against the complete itinerary, including groups after it.
  if (overall) {
    const available = overall.available
      ? minutes(overall.available.end) - minutes(overall.available.start)
      : 1440;
    const maxMinutes = Math.min(available, overall.maxMinutes ?? Infinity);
    const maxWalkingMinutes = overall.maxWalkingMinutes ?? Infinity;
    for (const swap of [undefined, ...substitutions]) {
      const durationMinutes = elapsed + (swap?.durationDelta ?? 0);
      const walkingMinutes = totalWalking + (swap?.walkingDelta ?? 0);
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
