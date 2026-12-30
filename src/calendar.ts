import type { Brief } from "./contract.ts";

export function checkCalendar({ mode, dates, dayCount, limits, fixed }: Brief) {
  const issues: string[] = [];
  const numbered = mode === "day" && !dates.length;
  if (dates.length && (mode !== "day" || dates.some((d, i) => i && d <= dates[i - 1]!)))
    issues.push("日期必须唯一、递增且只用于按天的指南");
  if (numbered ? !dayCount : dayCount !== undefined)
    issues.push("仅按天且日期未定时填写总天数 dayCount");
  for (const item of [...limits, ...fixed]) {
    if (item.date && !dates.includes(item.date)) issues.push("时间或步行约束不在约定日期内");
    if (item.day !== undefined && (!numbered || item.day < 1 || item.day > (dayCount ?? 0)))
      issues.push("第几天须在约定天数内，仅用于日期未定的按天指南");
  }
  if (dates.length && limits.some((l) => !l.date)) issues.push("有日期时请按约定日期填写每日约束");
  if (
    new Set(limits.map((l) => [l.date ?? l.day, l.scope ?? "full"].join("/"))).size !==
      limits.length ||
    limits.some((l) => l.available && l.available.start >= l.available.end)
  )
    issues.push("每日约束重复或时间段无效");
  return issues;
}
