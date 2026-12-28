import type { Brief, Review } from "./contract.ts";
import { publicSource, safeText } from "./research.ts";

const normal = (s: string) => s.replace(/\s+/gu, "");
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
// Compare complete dates. A June 1 visit cannot use a June 10 announcement.
function hasSession(
  quote: string,
  session: NonNullable<Review["draft"]["arrangements"][number]["session"]>,
) {
  const { first, last, start, end } = session;
  const normalized = normal(quote)
    .replaceAll("：", ":")
    .replace(/(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})日?/g, (_, year, month, day) =>
      [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-"),
    )
    .replace(
      /(\d{1,2})月(\d{1,2})日/g,
      (_, month, day) => month.padStart(2, "0") + "-" + day.padStart(2, "0"),
    )
    .replace(/(?<!\d)(\d):/g, "0$1:");
  const at = normalized.indexOf(first);
  if (at < 0 || !normalized.includes(start) || !normalized.includes(end)) return false;
  if (first === last) return true;
  const rest = normalized.slice(at + first.length).replace(/^(至|到|–|—|~|～|-)/, "");
  return (
    rest.startsWith(last) || (first.slice(0, 4) === last.slice(0, 4) && rest.startsWith(last.slice(5)))
  );
}

export function checkCommitments(brief: Brief, statements: string[]) {
  const issues: string[] = [];
  for (const fixed of brief.fixed) {
    if (!statements.some((statement) => normal(statement).includes(normal(fixed.evidence)))) {
      issues.push(fixed.id + " 的依据不在原输入或用户回答中");
    }
    if (
      fixed.reserved &&
      (!/已经?[^。]{0,6}(?:约|订|预订|預約|买)|订好|买好|约好|booked|confirmed|reserved/i.test(
        fixed.evidence,
      ) ||
        /未[约订]|还没|没有|想[约订]|没[约订]|not (?:yet )?(?:booked|reserved|confirmed)/i.test(
          fixed.evidence,
        ))
    ) {
      issues.push(fixed.id + " 缺少已预约的明确依据");
    }
    if (fixed.reserved && !normal(fixed.evidence).includes(normal(fixed.name))) {
      issues.push(fixed.id + " 预约项目名不在用户原句中");
    }
    if (
      fixed.reserved &&
      fixed.window &&
      ![fixed.window.start, fixed.window.end].every((t) =>
        fixed.evidence
          .replace(/：/g, ":")
          .replace(/(?<!\d)(\d):/g, "0$1:")
          .includes(t),
      )
    ) {
      issues.push(fixed.id + " 预约时段缺少用户依据，只能建议游玩时间");
    }
    if (fixed.window && fixed.window.start >= fixed.window.end) issues.push(fixed.id + " 时段无效");
    if (fixed.date && !brief.dates.includes(fixed.date)) issues.push(fixed.id + " 日期超出旅行范围");
  }
  return [...new Set(issues)];
}

export function checkGuide({ brief, research, draft }: Review) {
  const issues: string[] = [];
  function index<T extends { id: string }>(rows: T[], label: string) {
    const map = new Map(rows.map((item) => [item.id, item]));
    if (rows.length !== map.size) issues.push(label + " ID 重复");
    return map;
  }
  const sources = index(research.pages, "来源");
  const places = index(draft.places, "地点");
  const activities = index(draft.activities, "活动");
  const arrangements = index(draft.arrangements, "安排");
  const fixed = index(brief.fixed, "保留项");
  index(draft.groups, "分组");
  const dated = brief.mode === "day";
  if (
    dated !== Boolean(brief.dates.length) ||
    brief.dates.some((date, i) => i > 0 && date <= brief.dates[i - 1]!)
  ) {
    issues.push("日期必须唯一、递增且只用于按天的指南");
  }
  if (dated && draft.groups.length !== brief.dates.length) issues.push("缺少约定日期");
  if (brief.limits.some((limit) => !brief.dates.includes(limit.date)))
    issues.push("时间或步行约束不在约定日期内");
  if (
    new Set(brief.limits.map((l) => l.date)).size !== brief.limits.length ||
    brief.limits.some((l) => l.available && l.available.start >= l.available.end)
  )
    issues.push("每日约束重复或时间段无效");
  for (const page of sources.values()) {
    if (!publicSource(page.url) || !Number.isFinite(Date.parse(page.retrievedAt)))
      issues.push(page.id + " 来源网址或读取时间无效");
  }
  for (const place of places.values()) {
    if (place.point) {
      const { sourceId, lat, lon } = place.point;
      const page = sources.get(sourceId);
      if (
        !page ||
        !page.text.includes(String(lat)) ||
        !page.text.includes(String(lon)) ||
        (place.point.precision === "entrance" && !/入口|大门|entrance/iu.test(page.text))
      ) {
        issues.push(place.id + " 位置未核实，请省略坐标");
      }
    }
  }
  for (const activity of activities.values()) {
    if (activity.placeId && !places.has(activity.placeId)) issues.push(activity.id + " 地点不存在");
    for (const fact of activity.facts) {
      const page = sources.get(fact.sourceId);
      if (!page || !normal(page.text).includes(normal(fact.quote))) {
        issues.push(activity.id + " 的依据缺失或引文与原文不符");
      }
      const numbers = fact.claim.match(/\d+/g) ?? [];
      if (numbers.some((n) => !page?.text.includes(n))) issues.push(activity.id + " 声称的数字未见原文");
      if (
        fact.kind === "announced" &&
        !activity.facts.some(
          (f) =>
            f.kind === "announced" &&
            f.sourceId === fact.sourceId &&
            brief.dates.some((d) => f.quote.includes(d.slice(0, 4))),
        )
      ) {
        issues.push(activity.id + " 公告缺少目标年份，往年活动只能作背景");
      }
    }
  }

  if (!draft.groups.some((group) => group.selected.length))
    issues.push("须先给出一套首选，读者之后可自行留空");
  const used = new Set<string>();
  const kept = new Set<string>();
  const visited = new Set<string>();
  let lastArea = "";
  for (const [i, group] of draft.groups.entries()) {
    if (group.date !== brief.dates[i]) issues.push(group.id + " 日期与意图不符");
    const limits = brief.limits.find((limit) => limit.date === group.date);
    const free = brief.mode === "free" || !!group.unordered;
    const selected = new Set(group.selected);
    if (
      selected.size !== group.selected.length ||
      group.selected.some((id) => !group.pool.includes(id))
    ) {
      issues.push(group.id + " 首选重复或跨组");
    }
    for (const id of group.pool) {
      const a = arrangements.get(id);
      if (!a || used.has(id)) {
        issues.push(id + " 不存在或重复分组");
        continue;
      }
      used.add(id);
      const activity = activities.get(a.activityId);
      if (!activity) issues.push(id + " 活动不存在");
      const req = a.fixedId ? fixed.get(a.fixedId) : undefined;
      if (a.fixedId) {
        if (
          !req ||
          !selected.has(id) ||
          kept.has(a.fixedId) ||
          (req.date && req.date !== group.date) ||
          !activity?.name.includes(req.name)
        ) {
          issues.push(id + " 已定事项的名称、日期或首选状态不符");
        }
        kept.add(a.fixedId);
      }
      if (!dated && (a.suggested || a.session || req?.window))
        issues.push(id + " 无日期清单不应编造时段");
      if (a.suggested && a.suggested.start >= a.suggested.end) issues.push(id + " 建议时段无效");
      if (free && a.suggested) issues.push(id + " 自由清单不应强排建议时段");
      if (a.suggested && minutes(a.suggested.end) - minutes(a.suggested.start) < a.durationMinutes)
        issues.push(id + " 建议时长不够完成体验");
      if (a.session) {
        const s = a.session;
        const proof = activity?.facts.some(
          (f) => f.sourceId === s.sourceId && f.kind === "announced" && hasSession(f.quote, s),
        );
        if (!proof || !group.date || group.date < s.first || group.date > s.last || s.start >= s.end) {
          issues.push(id + " 场次未获该活动公告或日期支持");
        }
      }
      const slot = a.suggested ?? a.session ?? req?.window;
      if (slot && a.session && (slot.start > a.session.start || slot.end < a.session.end))
        issues.push(id + " 未覆盖场次");
      if (slot && req?.window && (slot.start < req.window.start || slot.start >= req.window.end))
        issues.push(id + " 入场时间不符合已定时段");
      if (a.alternative) {
        const alt = a.alternative;
        const original = arrangements.get(alt.forId);
        const risks = original && activities.get(original.activityId)?.risks;
        if (
          selected.has(id) ||
          !selected.has(alt.forId) ||
          !risks?.includes(alt.trigger) ||
          activity?.risks.includes(alt.trigger)
        ) {
          issues.push(id + " 备选目标无效或也受同一限制");
        }
      }
    }

    let end = limits?.available ? minutes(limits.available.start) : 0;
    let walking = 0;

    for (const [position, id] of group.selected.entries()) {
      const a = arrangements.get(id);
      if (!a) continue;
      if (free) {
        if (limits?.maxWalkingMinutes !== undefined && a.walkingMinutes > limits.maxWalkingMinutes)
          issues.push(id + " 单项步行负担超限");
        continue;
      }
      const activity = activities.get(a.activityId);
      const area = activity?.placeId && places.get(activity.placeId)?.area;
      if (area) {
        if (lastArea && area !== lastArea) {
          if (visited.has(area) && !a.returnReason) issues.push(id + " 折返缺少具体理由");
          if (position && !a.transferMinutes) issues.push(id + " 跨区未留交通时间");
        }
        visited.add(area);
        lastArea = area;
      }
      walking += a.walkingMinutes;
      const admission = a.fixedId ? fixed.get(a.fixedId)?.window : undefined;
      const slot = a.suggested ?? a.session;
      end += a.transferMinutes;
      if (slot) {
        if (minutes(slot.start) < end) issues.push(id + " 时间冲突或交通余量不足");
        end = minutes(slot.end);
      } else {
        if (admission) {
          end = Math.max(end, minutes(admission.start));
          if (end >= minutes(admission.end)) issues.push(id + " 无法在保留时段内入场");
        }
        end += a.durationMinutes;
      }
      if (end > (limits?.available ? minutes(limits.available.end) : 1440))
        issues.push(id + " 超出可用时间");
    }
    if (limits?.maxWalkingMinutes !== undefined && walking > limits.maxWalkingMinutes)
      issues.push(group.id + " 步行负担超限");
  }
  if (used.size !== arrangements.size) issues.push("有未分组安排");
  for (const id of fixed.keys()) if (!kept.has(id)) issues.push(id + " 保留项遗漏");
  for (const a of activities.values()) {
    if (!draft.arrangements.some((item) => item.activityId === a.id)) issues.push(a.id + " 活动未使用");
  }
  const publicText = JSON.stringify(draft, (key, value) => (key === "quote" ? undefined : value));
  if (
    /已(?:经)?(?:成功)?(?:预[约订]|订票|购票|买票)|confirmed booking|already booked/iu.test(publicText)
  ) {
    issues.push("预约状态只能取自用户已定事项，不可在自由文字中声称已预约");
  }
  if (!safeText(publicText) || !brief.fixed.every((f) => safeText(f.name)))
    issues.push("包含私人信息、链接或嵌入内容，需移除");
  if (
    /(?:保证有[票座]|余票充足|确认有[票座]|仍有余票|一定有[票座]|tickets? (?:are )?available|guaranteed seats?)/i.test(
      publicText.replace(/不保证有[票座]/g, ""),
    )
  ) {
    issues.push("不可声称有余票或座位");
  }
  return [...new Set(issues)];
}
