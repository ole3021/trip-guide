import type { Brief, Guide } from "./contract.ts";
import { applies, closingEntry } from "./evidence.ts";
import { publicSource, publicTextIssues } from "./public.ts";
import { itinerary, minutes, type Admission } from "./schedule.ts";

// The reader can replay the same route checks without the traveler's private limits.
export function readerIssues(guide: Omit<Guide, "version">, limits: Brief["limits"] = []) {
  const issues = publicTextIssues(guide);
  function index<T extends { id: string }>(rows: T[], label: string) {
    const map = new Map(rows.map((item) => [item.id, item]));
    if (rows.length !== map.size) issues.push(label + " ID 重复");
    return map;
  }
  const sources = index(guide.sources, "来源");
  const places = index(guide.places, "地点");
  const activities = index(guide.activities, "活动");
  const arrangements = index(guide.arrangements, "安排");
  index(guide.groups, "分组");
  const dated = guide.mode === "day" && guide.dayCount === undefined;
  if (
    guide.dayCount !== undefined &&
    (guide.mode !== "day" || guide.groups.length !== guide.dayCount)
  )
    issues.push("按天分组须与约定天数一致");
  const referenced = new Set<string>();
  const admission = new Map<string, Admission>();
  for (const place of places.values()) {
    if (!guide.activities.some((a) => a.placeId === place.id))
      issues.push(place.id + " 地点未使用");
  }
  for (const activity of activities.values()) {
    if (!guide.arrangements.some((a) => a.activityId === activity.id))
      issues.push(activity.id + " 活动未使用");
    if (activity.placeId && !places.has(activity.placeId)) issues.push(activity.id + " 地点不存在");
    const rule: Admission = {};
    for (const fact of activity.facts) {
      referenced.add(fact.sourceId);
      if (fact.kind !== "standing") {
        if (fact.hours || fact.lastAdmission)
          issues.push(activity.id + " 仅常规规则可约束入场和开放时段");
        continue;
      }
      if (fact.hours) {
        if (rule.hours || fact.hours.start >= fact.hours.end)
          issues.push(activity.id + " 常规开放时段重复或无效");
        rule.hours = fact.hours;
      }
      if (closingEntry(fact.claim) !== fact.lastAdmission)
        issues.push(activity.id + " 停止入场时间与规则说明不符");
      if (fact.lastAdmission) {
        if (rule.last && rule.last !== fact.lastAdmission)
          issues.push(activity.id + " 停止入场时间有冲突");
        rule.last = fact.lastAdmission;
      }
    }
    if (rule.last && rule.hours && (rule.last <= rule.hours.start || rule.last > rule.hours.end))
      issues.push(activity.id + " 停止入场时间不在开放时段内");
    admission.set(activity.id, rule);
  }
  if (!guide.groups.some((group) => group.selected.length))
    issues.push(
      guide.arrangements.every((a) => a.pending)
        ? "所有候选都有待核实的参与条件，暂时无法推荐首选。请补充条件依据，或先只比较候选，不安排行程。"
        : "须先给出一套首选，读者之后可自行留空",
    );
  const used = new Set<string>();
  const schedule = itinerary(guide, limits, admission, arrangements);
  for (const [i, group] of guide.groups.entries()) {
    if (dated !== !!group.date || (group.date && group.date <= (guide.groups[i - 1]?.date ?? "")))
      issues.push(group.id + " 日期必须唯一、递增且只用于有日历的按天指南");
    if (guide.mode === "free" && !group.unordered) issues.push(group.id + " 自由清单不可强排顺序");
    const selected = new Set(group.selected);
    const pool = new Set(group.pool);
    if (selected.size !== group.selected.length || group.selected.some((id) => !pool.has(id)))
      issues.push(group.id + " 首选重复或跨组");
    for (const id of group.pool) {
      const a = arrangements.get(id);
      if (!a || used.has(id)) {
        issues.push(id + " 不存在或重复分组");
        continue;
      }
      used.add(id);
      const activity = activities.get(a.activityId);
      if (!activity) issues.push(id + " 活动不存在");
      if (activity?.facts.some((f) => f.kind === "standing" && !applies(f.claim, group.date)))
        issues.push(id + " 常规规则有效期不覆盖本次安排");
      if (a.pending && selected.has(id)) issues.push(id + " 关键参与条件待核实，只能留在活动池");
      if (a.retained && !selected.has(id)) issues.push(id + " 保留项须为首选");
      const window = a.fixedWindow ?? a.booking?.window;
      if (
        (!a.retained && (window || a.booking || a.entryTime)) ||
        (a.booking &&
          (a.fixedWindow || a.booking.basis !== (guide.example ? "simulated" : "user"))) ||
        (window && (a.entryTime || window.start >= window.end))
      )
        issues.push(id + " 保留状态或预约入场约束不符");
      if (
        !dated &&
        (a.suggested ||
          a.session ||
          a.announcement ||
          (guide.mode !== "day" && (window || a.entryTime)))
      )
        issues.push(id + " 无日期清单不应编造时段");
      if (group.unordered && a.suggested) issues.push(id + " 自由清单不应强排建议时段");
      if (a.suggested && minutes(a.suggested.end) - minutes(a.suggested.start) < a.durationMinutes)
        issues.push(id + " 建议时长不够完成体验");
      if (a.announcement) {
        const { sourceId, first, last } = a.announcement;
        referenced.add(sourceId);
        if (!group.date || group.date < first || group.date > last)
          issues.push(id + " 公告日期不适用于本安排或场次");
      }
      if (a.session) {
        if (!a.announcement || a.session.start >= a.session.end)
          issues.push(id + " 场次缺少对应公告或时间无效");
        if (a.suggested && (a.suggested.start > a.session.start || a.suggested.end < a.session.end))
          issues.push(id + " 未覆盖场次");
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
          issues.push(id + " 备选须为本组中另一项未列为首选的活动");
      }
    }
    issues.push(...schedule(group, i + 1));
  }
  if (used.size !== arrangements.size) issues.push("有未分组安排");
  for (const id of referenced) if (!sources.has(id)) issues.push(id + " 来源缺失");
  for (const { id, url } of sources.values()) {
    if (!referenced.has(id) || !publicSource(url)) issues.push(id + " 来源未使用或网址无效");
  }
  return issues;
}
