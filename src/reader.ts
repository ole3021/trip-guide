import { finding, indexById, reasons, reporter, type Finding } from "./findings.ts";
import type { Brief, Guide, Route } from "./contract.ts";
import { applies, closingEntry } from "./evidence.ts";
import { publicSource, publicTextIssues } from "./public.ts";
import { itinerary, minutes, type Admission, type RouteBudget, type RouteTotals } from "./schedule.ts";

// The reader can replay the same route checks without the traveler's private limits.
export function readerIssues(guide: Omit<Guide, "version">, limits: Brief["limits"] = []) {
  return reasons(readerFindings(guide, limits));
}

export function readerFindings(
  guide: Omit<Guide, "version">,
  limits: Brief["limits"],
  totals?: RouteTotals[],
  routes?: Route[],
  projectBudgets?: (budgets: Map<string, RouteBudget>) => void,
) {
  const issues: Finding[] = [];
  const issue = reporter(issues);
  const sources = indexById(guide.sources, "来源", issues);
  const places = indexById(guide.places, "地点", issues);
  const activities = indexById(guide.activities, "活动", issues);
  const arrangements = indexById(guide.arrangements, "安排", issues);
  indexById(guide.groups, "分组", issues);
  const dated = guide.mode === "day" && guide.dayCount === undefined;
  if (
    guide.dayCount !== undefined &&
    (guide.mode !== "day" || guide.groups.length !== guide.dayCount)
  )
    issue("day_count", "按天分组须与约定天数一致", ["guide"], {
      expected: guide.dayCount,
      actual: guide.groups.length,
    });
  const referenced = new Set<string>();
  const admission = new Map<string, Admission>();
  for (const place of places.values()) {
    if (!guide.activities.some((a) => a.placeId === place.id))
      issue("unused_place", place.id + " 地点未使用", [place.id]);
  }
  for (const activity of activities.values()) {
    if (!guide.arrangements.some((a) => a.activityId === activity.id))
      issue("unused_activity", activity.id + " 活动未使用", [activity.id]);
    if (activity.placeId && !places.has(activity.placeId))
      issue("missing_place", activity.id + " 地点不存在", [activity.id, activity.placeId]);
    const rule: Admission = {};
    for (const fact of activity.facts) {
      referenced.add(fact.sourceId);
      if (fact.kind !== "standing") {
        if (fact.hours || fact.lastAdmission)
          issue(
            "source_kind",
            activity.id + " 仅常规规则可约束入场和开放时段",
            [activity.id, fact.sourceId],
            { kind: fact.kind },
          );
        continue;
      }
      if (fact.hours) {
        if (rule.hours || fact.hours.start >= fact.hours.end)
          issue(
            "opening_hours",
            activity.id + " 常规开放时段重复或无效",
            [activity.id, fact.sourceId],
            { start: fact.hours.start, end: fact.hours.end },
          );
        rule.hours = fact.hours;
      }
      if (closingEntry(fact.claim) !== fact.lastAdmission)
        issue("closing_entry_claim", activity.id + " 停止入场时间与规则说明不符", [
          activity.id,
          fact.sourceId,
        ]);
      if (fact.lastAdmission) {
        if (rule.last && rule.last !== fact.lastAdmission)
          issue(
            "entry_conflict",
            activity.id + " 停止入场时间有冲突",
            [activity.id, fact.sourceId],
            { previous: rule.last, current: fact.lastAdmission },
          );
        rule.last = fact.lastAdmission;
      }
    }
    if (rule.last && rule.hours && (rule.last <= rule.hours.start || rule.last > rule.hours.end))
      issue("entry_hours", activity.id + " 停止入场时间不在开放时段内", [activity.id], {
        start: rule.hours.start,
        end: rule.hours.end,
        last: rule.last,
      });
    admission.set(activity.id, rule);
  }
  if (!guide.groups.some((group) => group.selected.length))
    issue(
      "empty_selection",
      guide.arrangements.every((a) => a.pending)
        ? "所有候选都有待核实的参与条件，暂时无法推荐首选。请补充条件依据，或先只比较候选，不安排行程。"
        : "须先给出一套首选，读者之后可自行留空",
      ["guide"],
    );
  const used = new Set<string>();
  for (const [i, group] of guide.groups.entries()) {
    if (dated !== !!group.date || (group.date && group.date <= (guide.groups[i - 1]?.date ?? "")))
      issue("date_order", group.id + " 日期必须唯一、递增且只用于有日历的按天指南", [group.id]);
    if (guide.mode === "free" && !group.unordered)
      issue("free_order", group.id + " 自由清单不可强排顺序", [group.id]);
    const selected = new Set(group.selected);
    const pool = new Set(group.pool);
    if (selected.size !== group.selected.length || group.selected.some((id) => !pool.has(id)))
      issue("selected_membership", group.id + " 首选重复或跨组", [
        group.id,
        ...group.selected.filter((id, i) => !pool.has(id) || group.selected.indexOf(id) !== i),
      ]);
    for (const id of group.pool) {
      const a = arrangements.get(id);
      if (!a || used.has(id)) {
        issue("pool_membership", id + " 不存在或重复分组", [group.id, id], {
          found: !!a,
          alreadyGrouped: used.has(id),
        });
        continue;
      }
      used.add(id);
      const activity = activities.get(a.activityId);
      if (!activity) issue("missing_activity", id + " 活动不存在", [id, a.activityId]);
      if (activity?.facts.some((f) => f.kind === "standing" && !applies(f.claim, group.date)))
        issue("rule_date", id + " 常规规则有效期不覆盖本次安排", [id, a.activityId]);
      if (a.pending && selected.has(id))
        issue("pending_selection", id + " 关键参与条件待核实，只能留在活动池", [group.id, id]);
      if (a.retained && !selected.has(id))
        issue("retained_selection", id + " 保留项须为首选", [group.id, id]);
      const window = a.fixedWindow ?? a.booking?.window;
      if (
        (!a.retained && (window || a.booking || a.entryTime)) ||
        (a.booking &&
          (a.fixedWindow || a.booking.basis !== (guide.example ? "simulated" : "user"))) ||
        (window && (a.entryTime || window.start >= window.end))
      )
        issue("retained_booking", id + " 保留状态或预约入场约束不符", [id]);
      if (
        !dated &&
        (a.suggested ||
          a.session ||
          a.announcement ||
          (guide.mode !== "day" && (window || a.entryTime)))
      )
        issue("undated_time", id + " 无日期清单不应编造时段", [group.id, id]);
      if (group.unordered && a.suggested)
        issue("unordered_slot", id + " 自由清单不应强排建议时段", [group.id, id]);
      if (a.suggested && minutes(a.suggested.end) - minutes(a.suggested.start) < a.durationMinutes)
        issue("schedule_slot_duration", id + " 建议时长不够完成体验", [group.id, id], {
          slotMinutes: minutes(a.suggested.end) - minutes(a.suggested.start),
          durationMinutes: a.durationMinutes,
        });
      if (a.announcement) {
        const { sourceId, first, last } = a.announcement;
        referenced.add(sourceId);
        if (!group.date || group.date < first || group.date > last)
          issue("notice_date", id + " 公告日期不适用于本安排或场次", [id, sourceId], {
            first,
            last,
            date: group.date ?? "",
          });
      }
      if (a.session) {
        if (!a.announcement || a.session.start >= a.session.end)
          issue("session_notice", id + " 场次缺少对应公告或时间无效", [id]);
        if (a.suggested && (a.suggested.start > a.session.start || a.suggested.end < a.session.end))
          issue("schedule_session", id + " 未覆盖场次", [group.id, id], {
            start: a.suggested.start,
            end: a.suggested.end,
            sessionStart: a.session.start,
            sessionEnd: a.session.end,
          });
      }
      for (const other of a.alternatives ?? []) {
        const choice = arrangements.get(other);
        if (
          !selected.has(id) ||
          !choice ||
          choice.pending ||
          !pool.has(other) ||
          selected.has(other) ||
          choice.activityId === a.activityId
        )
          issue(
            "alternative_membership",
            id + " 备选须为本组中另一项未列为首选的活动",
            [group.id, id, other],
            {
              found: !!choice,
              pending: !!choice?.pending,
              inPool: pool.has(other),
              selected: selected.has(other),
              sameActivity: choice?.activityId === a.activityId,
            },
          );
      }
    }
  }
  const budgets = projectBudgets && new Map<string, RouteBudget>();
  issues.push(...itinerary(guide, limits, admission, arrangements, totals, routes, budgets));
  if (budgets) projectBudgets?.(budgets);
  // Check the finished public copy, including any route advice generated
  // from this pass. A standalone reader never requests a projection.
  issues.unshift(
    ...publicTextIssues(guide).map((reason) => finding("public_text", reason, ["guide"])),
  );
  if (used.size !== arrangements.size)
    issue(
      "unassigned_arrangement",
      "有未分组安排",
      [...arrangements.keys()].filter((id) => !used.has(id)),
    );
  for (const id of referenced)
    if (!sources.has(id))
      issue("missing_source", id + " 来源缺失", [id], { sourceId: id, sourceFound: false });
  for (const { id, url } of sources.values()) {
    if (!referenced.has(id) || !publicSource(url))
      issue("invalid_source", id + " 来源未使用或网址无效", [id], {
        referenced: referenced.has(id),
      });
  }
  return issues;
}
