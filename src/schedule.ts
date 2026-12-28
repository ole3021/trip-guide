import type { Brief, Guide } from "./contract.ts";

type Arrangement = Guide["arrangements"][number];
type Window = NonNullable<Arrangement["session"]>;
type Group = Guide["groups"][number];
export type Admission = { hours?: Window; last?: string };

export const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

export function itinerary(
  guide: Omit<Guide, "version">,
  constraints: Brief["limits"],
  admission: Map<string, Admission>,
  arrangements: Map<string, Arrangement>,
) {
  const areas = new Map(guide.places.map((place) => [place.id, place.area]));
  const areaFor = new Map(guide.activities.map((a) => [a.id, a.placeId && areas.get(a.placeId)]));
  let visited = new Set<string>();
  let lastArea = "";
  const common = constraints.find((l) => !l.date && !l.day);
  const overall = guide.mode === "area" ? common : undefined;
  let elapsed = 0;
  let totalWalking = 0;

  return (group: Group, day: number) => {
    const issues: string[] = [];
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
    if (from >= until) issues.push(group.id + " 每日可用时段没有交集");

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
        issues.push(id + " 入场时间不符合预约、开放或停止入场限制");
      if (a.durationMinutes > maxMinutes) issues.push(id + " 单项超过可用总时长");
      if (start < earliest || end > close || end - start < a.durationMinutes)
        issues.push(id + " 与开放时段或可用时间不符");
      if (a.walkingMinutes > maxWalkingMinutes) issues.push(id + " 单项步行负担超限");
    }

    // Try one actual substitution at a time. Keep later suggestions fixed and schedule
    // flexible visits as early as possible. Only the original route affects later days.
    function simulate(replace?: string, candidate?: Arrangement) {
      const errors: string[] = [];
      const seen = new Set(visited);
      let area = lastArea;
      let walking = 0;
      let end = from;
      let active = 0;
      let latestDeparture = until;
      let previous = false;
      for (const id of group.selected) {
        const original = arrangements.get(id);
        if (!original) continue;
        const replacement = id === replace ? candidate : undefined;
        const a = replacement ?? original;
        if (free && !original.retained && !replacement) continue;
        const here = areaFor.get(a.activityId);
        if (!free && here) {
          if (area && area !== here) {
            if (seen.has(here) && !a.returnReason) errors.push(a.id + " 折返缺少具体理由");
            if (previous && !a.transferMinutes) errors.push(a.id + " 跨区未留交通时间");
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
        if (start < floor) errors.push(a.id + " 时间冲突或交通余量不足");
        if (start > deadline) errors.push(a.id + " 无法在保留或截止时段内入场");
        if (finish > ceiling) errors.push(a.id + " 超出开放时段或可用时间");
        if (independent) continue;
        // A flexible first visit can start later. Every deadline bounds departure
        // by the travel and visit time that must precede it.
        const latestStart = slot ? start : Math.min(deadline, ceiling - a.durationMinutes);
        active += a.transferMinutes;
        latestDeparture = Math.min(latestDeparture, latestStart - active);
        active += finish - start;
        end = finish;
        walking += a.walkingMinutes;
        previous = true;
      }
      const duration = Math.max(active, end - latestDeparture);
      if (duration > maxMinutes) errors.push(group.id + " 含转场的总时长超过可用时间");
      if (walking > maxWalkingMinutes) errors.push(group.id + " 步行负担超限");
      if (overall && !free) {
        if (elapsed + duration > Math.min(until - from, overall.maxMinutes ?? Infinity))
          errors.push(group.id + " 整段路线与转场超过可用总时长");
        if (totalWalking + walking > (overall.maxWalkingMinutes ?? Infinity))
          errors.push(group.id + " 整段路线步行负担超限");
      }
      if (!candidate && !free) {
        elapsed += duration;
        totalWalking += walking;
        visited = seen;
        lastArea = area;
      }
      return errors;
    }

    for (const id of group.selected) {
      for (const other of arrangements.get(id)?.alternatives ?? []) {
        const choice = arrangements.get(other);
        if (!choice) continue;
        const errors = simulate(id, choice);
        if (errors.length)
          issues.push(
            id +
              " 与备选 " +
              other +
              " 时段不兼容或路线不可行。" +
              errors.join("，") +
              "。可改为仅在本组列出。",
          );
      }
    }
    return [...issues, ...simulate()];
  };
}
