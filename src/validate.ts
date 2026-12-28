import type { EditorialReview, Review } from "./contract.ts";
import { reviewAdvice } from "./editorial.ts";
import { itinerary, minutes, type Admission } from "./schedule.ts";
import { publicSource, safeText } from "./research.ts";

import {
  ruleContext,
  clockText,
  pricesMatch,
  coversDates,
  hasRange,
  verifier,
  closingEntry,
  inNotice,
  applies,
  omittedEntry,
  statedHours,
} from "./evidence.ts";
export { checkCommitments } from "./commitments.ts";

export function checkGuide(review: Review) {
  const { brief, research, draft } = review;
  const issues = reviewAdvice(review);
  if (brief.request && brief.request !== "guide")
    issues.push("用户仅要求比较或答疑，请直接回答，不安排行程");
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
  if (brief.limits.some((limit) => (limit.date ? !brief.dates.includes(limit.date) : dated)))
    issues.push("时间或步行约束不在约定日期内");
  if (
    new Set(brief.limits.map((l) => l.date)).size !== brief.limits.length ||
    brief.limits.some((l) => l.available && l.available.start >= l.available.end)
  )
    issues.push("每日约束重复或时间段无效");
  for (const place of places.values()) {
    if (!draft.activities.some((a) => a.placeId === place.id))
      issues.push(place.id + " 地点未使用");
  }
  for (const page of sources.values()) {
    if (!publicSource(page.url) || !Number.isFinite(Date.parse(page.retrievedAt)))
      issues.push(page.id + " 来源网址或读取时间无效");
  }
  const verify = verifier(sources, issues);
  const admission = new Map<string, Admission>();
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
      if (sources.get(fact.sourceId)?.lookup === "experience" && fact.kind !== "background")
        issues.push(activity.id + " 到访体验只作现场参考，规则请引用可靠发布方");
      const cutoff = closingEntry(fact.quote);
      if (
        (fact.lastAdmission && (fact.kind !== "standing" || fact.lastAdmission !== cutoff)) ||
        (closingEntry(fact.claim) && closingEntry(fact.claim) !== cutoff)
      )
        issues.push(activity.id + " 停止入场时间缺少依据");
      if (fact.kind === "standing" && cutoff) {
        const prior = admission.get(activity.id);
        if (prior?.last && prior.last !== cutoff) issues.push(activity.id + " 停止入场时间有冲突");
        admission.set(activity.id, { ...prior, last: cutoff });
      }
      if (fact.kind === "standing" && cutoff && closingEntry(fact.claim) !== cutoff)
        issues.push(activity.id + " 请在规则说明中保留停止入场时间");
      const h = fact.hours ?? (fact.kind === "standing" ? statedHours(fact.quote) : undefined);
      if (h && omittedEntry(sources.get(fact.sourceId)?.text, fact.quote))
        issues.push(activity.id + " 请保留同一时段紧邻的停止入场限制");
      if (h) {
        if (
          fact.kind !== "standing" ||
          admission.get(activity.id)?.hours ||
          h.start >= h.end ||
          !hasRange(fact.quote, h)
        )
          issues.push(activity.id + " 常规开放时段重复、无效或缺少依据");
        admission.set(activity.id, { ...admission.get(activity.id), hours: h });
      }
    }
  }

  if (!draft.groups.some((group) => group.selected.length))
    issues.push("须先给出一套首选，读者之后可自行留空");
  const used = new Set<string>();
  const kept = new Set<string>();
  const sessions = new Map<string, string>();
  const schedule = itinerary(brief, draft, admission, fixed, arrangements);
  for (const [i, group] of draft.groups.entries()) {
    if (group.date !== brief.dates[i]) issues.push(group.id + " 日期与意图不符");
    const free = brief.mode === "free" || group.unordered;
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
      if (a.pending && selected.has(id)) issues.push(id + " 关键参与条件待核实，只能留在活动池");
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
      if (
        activity?.facts.some(
          (f) =>
            f.kind === "standing" &&
            !applies(ruleContext(sources.get(f.sourceId), f.quote), group.date),
        )
      )
        issues.push(id + " 常规规则有效期不覆盖本次安排");
      if (!dated && (a.suggested || a.session || a.announcement || req?.window || req?.entryTime))
        issues.push(id + " 无日期清单不应编造时段");
      if (free && a.suggested) issues.push(id + " 自由清单不应强排建议时段");
      if (a.suggested && a.suggested.start >= a.suggested.end) issues.push(id + " 建议时段无效");
      if (a.suggested && minutes(a.suggested.end) - minutes(a.suggested.start) < a.durationMinutes)
        issues.push(id + " 建议时长不够完成体验");
      const notice = a.announcement;
      if (notice) {
        // A single event can recur in a pool, but copying all of its evidence does
        // not establish a second, distinct activity in that time slot.
        if (a.session) {
          const key = JSON.stringify([
            notice.sourceId,
            notice.quote,
            notice.details.map((d) => d.quote).sort(),
          ]);
          const owner = sessions.get(key);
          if (owner && owner !== a.activityId)
            issues.push(id + " 不同活动不能照搬同一场次的全部依据，请引用各自的项目说明");
          sessions.set(key, a.activityId);
        }
        verify(id, notice.sourceId, notice);
        if (sources.get(notice.sourceId)?.lookup === "experience")
          issues.push(id + " 到访体验不能代替正式公告");
        if (
          !group.date ||
          group.date < notice.first ||
          group.date > notice.last ||
          !coversDates(notice)
        )
          issues.push(id + " 公告日期不适用于本安排或场次");
        for (const detail of notice.details) {
          verify(id, notice.sourceId, detail);
          if (!inNotice(sources.get(notice.sourceId)?.text, notice, detail.quote))
            issues.push(id + " 公告详情不属于所引日期和场次，请分清同页的不同项目");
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
      for (const other of a.alternatives ?? []) {
        const choice = arrangements.get(other);
        if (
          !selected.has(id) ||
          !choice ||
          choice.pending ||
          !group.pool.includes(other) ||
          selected.has(other) ||
          choice.activityId === a.activityId
        ) {
          issues.push(id + " 备选须为本组中另一项未列为首选的活动");
          continue;
        }
      }
    }
    issues.push(...schedule(group));
  }
  if (used.size !== arrangements.size) issues.push("有未分组安排");
  for (const id of fixed.keys()) if (!kept.has(id)) issues.push(id + " 保留项遗漏");
  for (const a of activities.values()) {
    if (!draft.arrangements.some((item) => item.activityId === a.id))
      issues.push(a.id + " 活动未使用");
  }
  issues.push(...checkPublic(review));
  return [...new Set(issues)];
}

function checkPublic({ draft, brief, research }: EditorialReview) {
  const issues: string[] = [];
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
    /(?:保证有[票座]|余票充足|确认有[票座]|仍有余票|一定有[票座]|(?:余票|余座)\s*(?:为|有|[:：])?\s*\d+|(?:剩余|仅剩|还剩|尚余|还有|可订|剩下)\s*\d+\s*(?:张|个座|个名额|票|席|座|位)|(?:现有|当前|目前|今天|实时)(?:仍|还)?有?(?:余票|空位|空座|票可买|座位)|(?:已经|现已|目前)?(?:售罄|满座|已售完)|(?:tickets?|seats?) (?:are )?(?:available|left|remaining)|guaranteed seats?|sold out)/i.test(
      publicText.replace(/(?:不保证有[票座]|若售罄|如售罄|是否售罄|若满座|如满座)/g, ""),
    )
  ) {
    issues.push("不可声称有余票或座位");
  }
  return [...new Set(issues)];
}

export function checkDocument(review: EditorialReview) {
  const { draft, research, brief } = review;
  if (!("decision" in draft)) return checkGuide({ ...review, draft });
  const issues = checkPublic(review);
  const sources = new Map(research.pages.map((page) => [page.id, page]));
  const verify = verifier(sources, issues);
  if (
    draft.decision === "comparison" &&
    (brief.request !== "comparison" || draft.options.length < 2)
  )
    issues.push("比较答复需要明确的比较目标与不同选择");
  if (draft.decision === "question" && brief.request !== "question")
    issues.push("请按请求交付指南或比较建议");
  for (const fixed of brief.fixed)
    if (
      !JSON.stringify(draft.options.map((o) => [o.name, o.tradeoff, o.condition])).includes(
        fixed.name,
      )
    )
      issues.push(fixed.id + " 请说明已定事项对判断的影响");
  if (new Set(draft.options.map((o) => o.name.trim().toLowerCase())).size !== draft.options.length)
    issues.push("选项需要可区分的名称");
  for (const [index, option] of draft.options.entries()) {
    const label = "第" + (index + 1) + "项";
    for (const fact of option.facts) {
      const page = sources.get(fact.sourceId);
      if (!page || !publicSource(page.url) || !Number.isFinite(Date.parse(page.retrievedAt)))
        issues.push(fact.sourceId + " 来源网址或读取时间无效");
      if (
        page?.lookup === "experience" &&
        /开放时间|停止入场|票价|预约规则|入场费|每人\s*\d+/.test(fact.claim)
      )
        issues.push(label + " 规则请引用可靠发布方");
      verify(label, fact.sourceId, fact);
    }
  }
  // A conclusion may repeat a supported condition. Arrival estimates and preparation
  // margins are advice, and need not appear in the external source.
  const { options } = draft;
  const checkStatement = (text: string, owners: typeof options) => {
    for (const part of text.split(/[。；，,;\n]/u)) {
      const named = options.filter((o) => part.includes(o.name));
      const facts = (named.length ? named : owners).flatMap((o) => o.facts);
      const relevant = facts.filter(
        (f) => !brief.dates.length || brief.dates.some((date) => applies(f.quote, date)),
      );
      const cutoff = closingEntry(part);
      if (cutoff && !relevant.some((f) => closingEntry(f.quote) === cutoff))
        issues.push("停止入场时刻需对应适用的规则原文");
      if (!pricesMatch(part, relevant.map((f) => f.quote).join("。")))
        issues.push("费用须有对应金额和单位的引文");
      const time = clockText(part);
      if (
        /(?:营业|开放|闭馆|闭园|开场|开馆|关门)(?:时间)?(?:为|至|是|:)?\s*\d\d:\d\d|\d\d:\d\d\s*(?:闭馆|闭园|关门|开馆|开场)/u.test(
          time,
        )
      ) {
        for (const value of time.match(/\d\d:\d\d/gu) ?? []) {
          if (!relevant.some((f) => clockText(f.quote).includes(value)))
            issues.push("正式时刻 " + value + " 缺少对应的适用依据");
        }
      }
    }
  };
  for (const option of options) {
    for (const field of [option.name, option.tradeoff, option.condition])
      checkStatement(field, [option]);
  }
  for (const text of [draft.title, draft.conclusion, draft.next]) checkStatement(text, options);
  return [...new Set(issues)];
}
