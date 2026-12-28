import type { Brief, Draft } from "./contract.ts";

type Arrangement = Draft["arrangements"][number];
type Window = NonNullable<Arrangement["session"]>;
type Group = Draft["groups"][number];
export type Admission = { hours?: Window; last?: string };

export const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

export function itinerary(
  brief: Brief,
  draft: Draft,
  admission: Map<string, Admission>,
  fixed: Map<string, Brief["fixed"][number]>,
  arrangements: Map<string, Arrangement>,
) {
  const areas = new Map(draft.places.map((place) => [place.id, place.area]));
  const areaFor = new Map(draft.activities.map((a) => [a.id, a.placeId && areas.get(a.placeId)]));
  let visited = new Set<string>();
  let lastArea = "";
  const overall = brief.limits.find((l) => !l.date);
  let elapsed = 0;
  let totalWalking = 0;

  return (group: Group) => {
    const issues: string[] = [];
    const free = brief.mode === "free" || group.unordered;
    const limits = brief.limits.find((limit) => limit.date === group.date);
    const from = minutes(limits?.available?.start ?? "00:00");
    const until = limits?.available ? minutes(limits.available.end) : 1440;

    // An entry deadline constrains arrival. It does not shorten a visit already under way.
    function bounds(a: Arrangement) {
      const rule = admission.get(a.activityId);
      const slot = a.suggested ?? a.session;
      const req = a.fixedId ? fixed.get(a.fixedId) : undefined;
      const earliest = Math.max(
        from,
        minutes(rule?.hours?.start ?? "00:00"),
        minutes(req?.window?.start ?? req?.entryTime ?? "00:00"),
      );
      const deadline = Math.min(
        req?.window ? minutes(req.window.end) - 1 : 1440,
        req?.entryTime ? minutes(req.entryTime) : 1440,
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
      if (limits?.maxMinutes !== undefined && a.durationMinutes > limits.maxMinutes)
        issues.push(id + " 单项超过可用总时长");
      if (start < earliest || end > close || end - start < a.durationMinutes)
        issues.push(id + " 与开放时段或可用时间不符");
      if (limits?.maxWalkingMinutes !== undefined && a.walkingMinutes > limits.maxWalkingMinutes)
        issues.push(id + " 单项步行负担超限");
    }

    // Try one actual substitution at a time. Keep later suggestions fixed and schedule
    // flexible visits as early as possible. Only the original route affects later days.
    function simulate(replace?: string, candidate?: Arrangement) {
      const errors: string[] = [];
      const seen = new Set(visited);
      let area = lastArea;
      let walking = 0;
      let end = from;
      let began: number | undefined;
      let previous = false;
      for (const id of group.selected) {
        const original = arrangements.get(id);
        if (!original) continue;
        const replacement = id === replace ? candidate : undefined;
        const a = replacement ?? original;
        if (free && !original.fixedId && !replacement) continue;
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
        const independent = free && replacement && !original.fixedId;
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
        began ??= start - a.transferMinutes;
        end = finish;
        walking += a.walkingMinutes;
        previous = true;
      }
      if (
        began !== undefined &&
        limits?.maxMinutes !== undefined &&
        end - began > limits.maxMinutes
      )
        errors.push(group.id + " 含转场的总时长超过可用时间");
      if (limits?.maxWalkingMinutes !== undefined && walking > limits.maxWalkingMinutes)
        errors.push(group.id + " 步行负担超限");
      const duration = began === undefined ? 0 : end - began;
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
