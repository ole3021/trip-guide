import type { Brief, Review } from "./contract.ts";
import { reviewAdvice } from "./editorial.ts";
import { publicSource, safeText } from "./research.ts";

const normal = (s: string) => s.replace(/\s+/gu, "");
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
type Arrangement = Review["draft"]["arrangements"][number];
type Window = NonNullable<Arrangement["session"]>;

// Compare translated times without changing the excerpt stored for source verification.
function clockText(text: string) {
  return text
    .replaceAll("：", ":")
    .replace(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/gi, (_, hour, minute, period) => {
      const h = (Number(hour) % 12) + (period.toLowerCase() === "pm" ? 12 : 0);
      return String(h).padStart(2, "0") + ":" + (minute ?? "00");
    })
    .replace(/(?<!\d)(\d):/g, "0$1:");
}

const months =
  "January February March April May June July August September October November December".split(
    " ",
  );

// Match an English date as a unit. "December" alone cannot support a price of 12.
function unsupportedNumbers(claim: string, quote: string) {
  const clock = clockText(quote);
  const remainder = claim
    .replace(
      /(?<!\d)(\d{1,2})月(\d{1,2})(?:日?[-–—至到](\d{1,2}))?日/gu,
      (date, month, day, end) => {
        const name = months[Number(month) - 1];
        if (!name) return date;
        const days = end ? day + "\\s*[-–—]\\s*" + end : day;
        return new RegExp("\\b" + days + "\\s+" + name + "\\b", "i").test(quote) ? "" : date;
      },
    )
    .replace(/(?<!\d)\d{1,2}[:：][0-5]\d(?!\d)/gu, (time) =>
      new RegExp("(?<!\\d)" + clockText(time) + "(?!\\d)").test(clock) ? "" : time,
    );
  const evidence = numbers(quote);
  return numbers(remainder).filter((n) => !evidence.includes(n));
}

function hasRange(quote: string, window: Window) {
  const times = clockText(quote);
  return new RegExp(`(?<!\\d)${window.start}\\s*(?:[-–—~～到至]|to)\\s*${window.end}(?!\\d)`).test(
    times,
  );
}

// Match one date or a complete range, including a second date without a repeated year.
function coversDates({ quote, first, last }: NonNullable<Arrangement["announcement"]>) {
  const interval =
    /(?<!\d)(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})(?:日|(?!\d))(?:\s*(?:[-–—~～到至]|to)\s*(?:(\d{4})[年/.-])?(\d{1,2})[月/.-](\d{1,2})(?:日|(?!\d)))?/u;
  const match = interval.exec(quote);
  if (!match) return false;
  const [, year, month, day, lastYear, lastMonth, lastDay] = match;
  const iso = (y: string, m: string, d: string) =>
    [y, m.padStart(2, "0"), d.padStart(2, "0")].join("-");
  const from = iso(year!, month!, day!);
  return first === from && last === (lastDay ? iso(lastYear ?? year!, lastMonth!, lastDay) : from);
}

const numbers = (s: string) => (s.match(/\d+(?:\.\d+)?/gu) ?? []).map(Number);

export function checkCommitments(brief: Brief, statements: string[]) {
  const issues: string[] = [];
  const original = statements.map(normal).join("\n");
  for (const fixed of brief.fixed) {
    const evidence = normal(fixed.evidence);
    const at = original.lastIndexOf(evidence);
    if (at < 0) {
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
    const name = normal(fixed.name);
    if (!evidence.includes(name)) issues.push(fixed.id + " 项目名不在用户原句中");
    if (
      !fixed.reserved &&
      !/必须|务必|一定|保留|不能错过|非去不可|专程|只为|想听的只有|必看|必去|不能换|不可替代|must|keep|required/iu.test(
        evidence,
      )
    )
      issues.push(fixed.id + " 缺少必须保留的明确依据");
    if (at >= 0) {
      const tail = original.slice(at + evidence.length);
      const cancelled =
        /取消|撤回|不去|不看|不听|不再保留|不要保留|放弃|退票|退订|改期|取消预订|cancel(?:led|ed)?|drop it|skip it/iu;
      const later = tail.split(/[。！？\n；;.!?]/u);
      if (
        /(?:并未|没有|还没|尚未|并非|不是|假如|比如|例如|如果|no|not)$/iu.test(
          original.slice(0, at),
        ) ||
        cancelled.test(evidence) ||
        later.some(
          (part) =>
            cancelled.test(part) &&
            !/不(?:会|要|用|想)?取消|未取消|没取消|别取消|不退票|无需取消|如果|假如|万一|怎么取消|能否取消|取消吗|取消怎么办|是否取消|what if|do not cancel/iu.test(
              part,
            ) &&
            (part.includes(name) ||
              /全部取消|都取消|全取消|全部退票/u.test(part) ||
              (brief.fixed.length === 1 &&
                /^[，,我已后来经刚现在还是这次它票预约那场张个项都把]{0,20}(?:取消了?$|取消了|撤回|退票|退订|不去了|放弃了|cancelled)/iu.test(
                  part,
                ))),
        )
      ) {
        issues.push(fixed.id + " 已撤回、更改或否定，按最新回答重核");
      }
    }
    if (fixed.window && !hasRange(fixed.evidence, fixed.window)) {
      issues.push(fixed.id + " 预约时段缺少用户依据，只能建议游玩时间");
    }
    if (fixed.window && fixed.window.start >= fixed.window.end) issues.push(fixed.id + " 时段无效");
    if (fixed.date && !brief.dates.includes(fixed.date))
      issues.push(fixed.id + " 日期超出旅行范围");
  }
  return [...new Set(issues)];
}

export function checkGuide(review: Review) {
  const { brief, research, draft } = review;
  const issues = reviewAdvice(review);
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
  function verify(
    id: string,
    sourceId: string,
    { quote, claim }: { quote: string; claim?: string },
  ) {
    const page = sources.get(sourceId);
    const excerpt = normal(quote);
    const body = page && normal(page.text);
    const at = body?.indexOf(excerpt) ?? -1;
    if (
      at < 0 ||
      (/^\d/.test(excerpt) && /\d/.test(body?.[at - 1] ?? "")) ||
      (/\d$/.test(excerpt) && /\d/.test(body?.[at + excerpt.length] ?? ""))
    )
      issues.push(id + " 的依据缺失或引文与原文不符");
    if (!claim) return;
    const missing = unsupportedNumbers(claim, quote);
    if (missing.length) issues.push(id + " 声称的数字未见本条引文，请按对应原文修正或删去次要细节");
    for (const title of claim.match(/《[^》]+》/gu) ?? []) {
      if (!quote.includes(title))
        issues.push(id + " 篇目未见本条引文，请保留原文名称或省去未经证实的译名");
    }
  }
  const hours = new Map<string, Window>();
  for (const activity of activities.values()) {
    if (activity.placeId && !places.has(activity.placeId)) issues.push(activity.id + " 地点不存在");
    if (activity.features.includes("performance")) {
      for (const title of (activity.name + " " + activity.summary).match(/《[^》]+》/gu) ?? []) {
        if (!activity.facts.some((f) => f.kind === "standing" && f.quote.includes(title)))
          issues.push(activity.id + " 轮换篇目应放在有日期依据的公告中");
      }
    }
    for (const fact of activity.facts) {
      verify(activity.id, fact.sourceId, fact);
      const h = fact.hours;
      if (h) {
        if (
          fact.kind !== "standing" ||
          hours.has(activity.id) ||
          h.start >= h.end ||
          !hasRange(fact.quote, h)
        )
          issues.push(activity.id + " 常规开放时段重复、无效或缺少依据");
        hours.set(activity.id, h);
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
    const free = brief.mode === "free" || group.unordered;
    const selected = new Set(group.selected);
    if (
      selected.size !== group.selected.length ||
      group.selected.some((id) => !group.pool.includes(id))
    ) {
      issues.push(group.id + " 首选重复或跨组");
    }
    // Compare one pair at a time. Reader edits do not trigger route or schedule changes.
    const bounds = (a: Arrangement) => {
      const open = hours.get(a.activityId);
      const slot = a.suggested ?? a.session;
      const admission = a.fixedId ? fixed.get(a.fixedId)?.window : undefined;
      const start = Math.max(
        minutes(limits?.available?.start ?? "00:00"),
        minutes(open?.start ?? "00:00"),
        minutes(slot?.start ?? admission?.start ?? "00:00"),
      );
      const end = Math.min(
        limits?.available ? minutes(limits.available.end) : 1440,
        open ? minutes(open.end) : 1440,
        slot ? minutes(slot.end) : admission ? minutes(admission.end) + a.durationMinutes : 1440,
      );
      return { start, end };
    };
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
          (!activity?.name.includes(req.name) &&
            !a.announcement?.details.some(
              (d) => d.claim.includes(req.name) && d.quote.includes(req.name),
            ))
        ) {
          issues.push(id + " 已定事项的名称、日期或首选状态不符");
        }
        kept.add(a.fixedId);
      }
      if (!dated && (a.suggested || a.session || a.announcement || req?.window))
        issues.push(id + " 无日期清单不应编造时段");
      if (free && a.suggested) issues.push(id + " 自由清单不应强排建议时段");
      if (a.suggested && a.suggested.start >= a.suggested.end) issues.push(id + " 建议时段无效");
      if (a.suggested && minutes(a.suggested.end) - minutes(a.suggested.start) < a.durationMinutes)
        issues.push(id + " 建议时长不够完成体验");
      const notice = a.announcement;
      if (notice) {
        verify(id, notice.sourceId, notice);
        if (
          !group.date ||
          group.date < notice.first ||
          group.date > notice.last ||
          !coversDates(notice)
        )
          issues.push(id + " 公告日期不适用于本安排或场次");
        for (const detail of notice.details) {
          verify(id, notice.sourceId, detail);
          for (const title of detail.claim.match(/《[^》]+》/gu) ?? []) {
            if (JSON.stringify(activity)?.includes(title))
              issues.push(id + " 当期篇目只能写入安排公告");
          }
        }
      }
      if (
        a.session &&
        (!notice || !hasRange(notice.quote, a.session) || a.session.start >= a.session.end)
      )
        issues.push(id + " 场次缺少对应公告依据或时间无效");
      const slot = a.suggested ?? a.session;
      if (slot && a.session && (slot.start > a.session.start || slot.end < a.session.end))
        issues.push(id + " 未覆盖场次");
      if (slot && req?.window && (slot.start < req.window.start || slot.start >= req.window.end))
        issues.push(id + " 入场时间不符合已定时段");
      const span = bounds(a);
      if (
        span.end - span.start < a.durationMinutes ||
        (slot && (minutes(slot.start) < span.start || minutes(slot.end) > span.end))
      )
        issues.push(id + " 与开放时段或可用时间不符");
      if (limits?.maxWalkingMinutes !== undefined && a.walkingMinutes > limits.maxWalkingMinutes)
        issues.push(id + " 单项步行负担超限");
      for (const other of a.alternatives ?? []) {
        const choice = arrangements.get(other);
        if (
          !selected.has(id) ||
          !choice ||
          !group.pool.includes(other) ||
          selected.has(other) ||
          choice.activityId === a.activityId
        ) {
          issues.push(id + " 备选须为本组中另一项未列为首选的活动");
          continue;
        }
        const candidate = bounds(choice);
        const start = Math.max(span.start, candidate.start);
        const end = Math.min(span.end, candidate.end);
        if (
          end - start < choice.durationMinutes ||
          (choice.session &&
            (minutes(choice.session.start) < start || minutes(choice.session.end) > end))
        )
          issues.push(
            id +
              " 与备选 " +
              other +
              " 时段不兼容。须留足停留时间并覆盖完整场次。灵活备选可省略建议时段，保留真实开放和场次限制。",
          );
      }
    }

    let end = limits?.available ? minutes(limits.available.start) : 0;
    let walking = 0;

    for (const [position, id] of group.selected.entries()) {
      const a = arrangements.get(id);
      // A checklist need not fit every suggestion into a single walk.
      if (!a || (free && !a.fixedId)) continue;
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
        const open = hours.get(a.activityId);
        if (open) end = Math.max(end, minutes(open.start));
        if (admission) {
          end = Math.max(end, minutes(admission.start));
          if (end >= minutes(admission.end)) issues.push(id + " 无法在保留时段内入场");
        }
        end += a.durationMinutes;
        if (open && end > minutes(open.end)) issues.push(id + " 超出开放时段");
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
    if (!draft.arrangements.some((item) => item.activityId === a.id))
      issues.push(a.id + " 活动未使用");
  }
  const publicText = JSON.stringify([draft, research.gaps], (key, value) =>
    key === "quote" ? undefined : value,
  );
  if (
    /已(?:经)?(?:成功)?(?:预[约订]|订票|购票|买票)|confirmed booking|already booked/iu.test(
      publicText,
    )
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
