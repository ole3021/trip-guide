import type { Brief, Route } from "./contract.ts";
import { finding, type Finding } from "./findings.ts";

// One calculation for the itinerary, conditional options and independent review.
export function duration(lo: number, hi: number | null) {
  if (hi === null) return "下限 " + lo + " 分钟，上限待核";
  return (hi === lo ? String(lo) : lo + "–" + hi) + " 分钟";
}

export const categories = {
  driving: "纯驾驶",
  walking: "步行",
  cycling: "骑行",
  transit: "乘车船等交通",
  activity: "活动",
  rest: "餐休",
  waiting: "单列等候",
  buffer: "预留缓冲",
};

// Add only explicit durations. Forced waits before a service belong to the
// elapsed chain, never to the mode of travel that follows them.
type Segment = {
  readonly category?: keyof typeof categories | undefined;
  readonly minMinutes: number;
  readonly maxMinutes: number | null;
};

export function categoryDurations(steps: readonly Segment[]) {
  const totals = new Map<keyof typeof categories, { min: number; max: number | null }>();
  for (const { category, minMinutes, maxMinutes } of steps) {
    if (!category) continue;
    const previous = totals.get(category) ?? { min: 0, max: 0 };
    totals.set(category, {
      min: previous.min + minMinutes,
      max: previous.max === null || maxMinutes === null ? null : previous.max + maxMinutes,
    });
  }
  return totals;
}

export function categorySummary(steps: readonly Segment[]) {
  return Array.from(
    categoryDurations(steps),
    ([category, { min, max }]) => categories[category] + " " + duration(min, max),
  ).join(" · ");
}

const caps = {
  driving: "maxDrivingMinutes",
  transit: "maxTransitMinutes",
  cycling: "maxCyclingMinutes",
} as const;

export function modeLimits(limits: ReadonlyArray<Readonly<Brief["limits"][number]>>) {
  return (Object.keys(caps) as (keyof typeof caps)[]).flatMap((mode) => {
    const max = Math.min(...limits.map((l) => l[caps[mode]] ?? Infinity));
    return Number.isFinite(max) ? [{ mode, max }] : [];
  });
}

// An area route can cross multiple groups. Compare its total only once.
// A tolerance per journey or per continuous stretch is a different constraint.
export function modeLimitFindings(
  brief: Pick<Brief, "mode" | "limits">,
  groups: readonly { id: string; date?: string | undefined }[],
  routes: readonly Route[],
) {
  const issues: Finding[] = [];
  for (const limit of brief.limits) {
    const active = modeLimits([limit]);
    if (!active.length) continue;
    if (limit.scope === "onsite" || brief.mode === "free") {
      issues.push(
        finding("route_category_scope", "累计交通上限只适用于含返程的有序路线", ["brief"]),
      );
      continue;
    }
    const applicable = groups.filter(
      (g, i) => (!limit.date || g.date === limit.date) && (!limit.day || i + 1 === limit.day),
    );
    for (const part of brief.mode === "area" ? [applicable] : applicable.map((g) => [g])) {
      const ids = part.map((g) => g.id);
      const legs = routes.filter((r) => ids.includes(r.groupId)).flatMap((r) => r.legs);
      if (legs.some((l) => (l.kind === "travel" || l.kind === "shuttle") && !l.category)) {
        issues.push(finding("route_category", "有累计交通上限时，每个移动段必须标明方式", ids));
        continue;
      }
      const totals = categoryDurations(legs);
      for (const { mode, max } of active) {
        const planned = totals.get(mode)?.max ?? 0;
        if (planned > max)
          issues.push(
            finding(
              "schedule_mode_limit",
              categories[mode] + "累计上界 " + planned + " 分钟，超过 " + max + " 分钟",
              ids,
              { mode, planned, max },
            ),
          );
      }
    }
  }
  return issues;
}
