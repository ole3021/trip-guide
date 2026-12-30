import { finding, indexById, reasons, reporter } from "./findings.ts";
import { minutes, type RouteTotals } from "./schedule.ts";
import type { EditorialReview, Review } from "./contract.ts";
import { reviewAdvice } from "./editorial.ts";
import { checkedProjection } from "./projection.ts";
import { modeLimitFindings } from "./budgets.ts";
import { routeFindings } from "./route.ts";
import { checkCalendar } from "./calendar.ts";
import {
  optionTiming,
  supportedGate,
  decisionTimings,
  type DecisionMetrics,
} from "./decision-timing.ts";
import { privateLabel, publicSource, publicTextIssues, safeText } from "./public.ts";

import {
  ruleContext,
  reservationRule,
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
  transportSchedule,
} from "./evidence.ts";
export { checkCommitments } from "./commitments.ts";

export function checkGuide(review: Review) {
  return reasons(guideFindings(review));
}

function guideFindings(review: Review, totals?: RouteTotals[]) {
  const { brief, research, draft } = review;
  const issues = reviewAdvice(review);
  const issue = reporter(issues);
  if (brief.conditional?.length || brief.needs?.some((n) => n.decision === "unresolved"))
    issue("conditional_only", "关键选择或路线前提尚未确定，只可交付注明条件的建议。", ["guide"]);
  if (brief.request && brief.request !== "guide")
    issue("request_kind", "用户仅要求比较或答疑，请直接回答，不安排行程", ["guide"], {
      request: brief.request,
    });
  const sources = indexById(research.pages, "来源", issues);
  const activities = indexById(draft.activities, "活动", issues);
  const arrangements = indexById(draft.arrangements, "安排", issues);
  const fixed = indexById(brief.fixed, "保留项", issues);
  issues.push(...checkCalendar(brief).map((reason) => finding("calendar", reason, ["brief"])));
  if (brief.mode === "day" && brief.dates.length && draft.groups.length !== brief.dates.length)
    issue("date_count", "缺少约定日期", ["guide"], {
      expected: brief.dates.length,
      actual: draft.groups.length,
    });
  for (const page of sources.values()) {
    const validUrl = publicSource(page.url);
    const validTimestamp = Number.isFinite(Date.parse(page.retrievedAt));
    if (!validUrl || !validTimestamp)
      issue("source_metadata", page.id + " 来源网址或读取时间无效", [page.id], {
        validUrl,
        validTimestamp,
      });
  }
  const verify = verifier(sources, issues);
  for (const activity of activities.values()) {
    if (activity.features.includes("performance")) {
      for (const title of (activity.name + " " + activity.summary).match(/《[^》]+》/gu) ?? []) {
        if (!activity.facts.some((f) => f.kind === "standing" && f.quote.includes(title)))
          issue("dated_program", activity.id + " 轮换篇目应放在有日期依据的公告中", [activity.id]);
      }
    }
    for (const fact of activity.facts) {
      verify(activity.id, fact.sourceId, fact);
      if (sources.get(fact.sourceId)?.lookup === "experience" && fact.kind !== "background")
        issue("experience_rule", activity.id + " 到访体验只作现场参考，规则请引用可靠发布方", [
          activity.id,
          fact.sourceId,
        ]);
      const cutoff = closingEntry(fact.quote);
      if (
        (fact.lastAdmission && (fact.kind !== "standing" || fact.lastAdmission !== cutoff)) ||
        (closingEntry(fact.claim) && closingEntry(fact.claim) !== cutoff)
      )
        issue("last_admission", activity.id + " 停止入场时间缺少依据", [
          activity.id,
          fact.sourceId,
        ]);
      if (fact.kind === "standing" && cutoff && closingEntry(fact.claim) !== cutoff)
        issue("last_admission_claim", activity.id + " 请在规则说明中保留停止入场时间", [
          activity.id,
          fact.sourceId,
        ]);
      const h = fact.hours ?? (fact.kind === "standing" ? statedHours(fact.quote) : undefined);
      if (h && omittedEntry(sources.get(fact.sourceId)?.text, fact.quote))
        issue("omitted_admission", activity.id + " 请保留同一时段紧邻的停止入场限制", [
          activity.id,
          fact.sourceId,
        ]);
      if (h && !hasRange(fact.quote, h))
        issue("hours_quote", activity.id + " 常规开放时段缺少依据", [activity.id, fact.sourceId]);
    }
  }

  const kept = new Set<string>();
  const sessions = new Map<string, string>();
  for (const [i, group] of draft.groups.entries()) {
    if (group.date !== brief.dates[i])
      issue("group_date", group.id + " 日期与意图不符", [group.id], {
        expected: brief.dates[i] ?? "",
        actual: group.date ?? "",
      });
    for (const id of group.pool) {
      const a = arrangements.get(id);
      if (!a) continue;
      const activity = activities.get(a.activityId);
      const req = a.fixedId ? fixed.get(a.fixedId) : undefined;
      if (a.fixedId) {
        if (
          !req ||
          !group.selected.includes(id) ||
          (req.day !== undefined && req.day !== i + 1) ||
          kept.has(a.fixedId) ||
          (req.date && req.date !== group.date) ||
          (!activity?.name.includes(req.name) &&
            !a.announcement?.details.some(
              (d) => d.claim.includes(req.name) && d.quote.includes(req.name),
            ))
        ) {
          issue("fixed_binding", id + " 已定事项的名称、日期或首选状态不符", [id, a.fixedId], {
            selected: group.selected.includes(id),
            retained: kept.has(a.fixedId),
            found: !!req,
          });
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
        issue("rule_date", id + " 常规规则有效期不覆盖本次安排", [id, a.activityId]);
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
            issue(
              "session_duplicate",
              id + " 不同活动不能照搬同一场次的全部依据，请引用各自的项目说明",
              [id, owner, a.activityId, notice.sourceId],
            );
          sessions.set(key, a.activityId);
        }
        verify(id, notice.sourceId, notice);
        if (sources.get(notice.sourceId)?.lookup === "experience")
          issue("experience_notice", id + " 到访体验不能代替正式公告", [id, notice.sourceId]);
        if (
          !group.date ||
          group.date < notice.first ||
          group.date > notice.last ||
          !coversDates(notice)
        )
          issue("notice_date", id + " 公告日期不适用于本安排或场次", [id, notice.sourceId], {
            first: notice.first,
            last: notice.last,
            date: group.date ?? "",
          });
        for (const detail of notice.details) {
          verify(id, notice.sourceId, detail);
          if (!inNotice(sources.get(notice.sourceId)?.text, notice, detail.quote))
            issue("notice_detail", id + " 公告详情不属于所引日期和场次，请分清同页的不同项目", [
              id,
              notice.sourceId,
            ]);
          for (const title of detail.claim.match(/《[^》]+》/gu) ?? []) {
            if (JSON.stringify(activity)?.includes(title))
              issue("notice_program", id + " 当期篇目只能写入安排公告", [id, notice.sourceId]);
          }
        }
      }
      if (
        a.session &&
        (!notice || !hasRange(notice.quote, a.session) || a.session.start >= a.session.end)
      )
        issue("session_quote", id + " 场次缺少对应公告依据或时间无效", [id], {
          start: a.session.start,
          end: a.session.end,
          hasNotice: !!notice,
        });
    }
  }
  for (const id of fixed.keys())
    if (!kept.has(id)) issue("missing_commitment", id + " 保留项遗漏", [id]);
  // A source ID alone is no evidence. Require a fact actually used on this route.
  // The independent review checks that the original resolves the specific question.
  for (const check of brief.openChecks ?? []) {
    const groups =
      brief.mode === "area" ? draft.groups : draft.groups.slice(check.day - 1, check.day);
    const resolved = groups.some((group) => {
      const route = draft.routes?.find((r) => r.groupId === group.id);
      const cited = new Set(route?.legs.flatMap((l) => (l.fact ? [l.fact.sourceId] : [])));
      for (const id of group.selected) {
        const a = arrangements.get(id);
        if (!a) continue;
        if (a.announcement) cited.add(a.announcement.sourceId);
        for (const f of activities.get(a.activityId)?.facts ?? [])
          if (f.kind !== "historical") cited.add(f.sourceId);
      }
      return (
        route?.resolves?.length &&
        route.resolves.every(
          (id) => cited.has(id) && sources.has(id) && sources.get(id)?.lookup !== "experience",
        )
      );
    });
    if (!resolved)
      issue(
        "open_check",
        "影响首选的条件尚缺本组引用依据。核实后填写 routes.resolves，否则用 conditional 和 timing。",
        ["guide"],
        { day: check.day },
      );
  }
  routeFindings(review, sources, issues);
  issues.push(...modeLimitFindings(brief, draft.groups, draft.routes ?? []));
  issues.push(...checkedProjection(review, totals).findings);
  if (!brief.fixed.every((f) => safeText(f.name)))
    issue("public_text", "已定事项含私人信息、链接或嵌入内容，需移除", ["brief"]);
  return issues;
}

export function checkDocument(review: EditorialReview) {
  return reasons(documentFindings(review));
}

export function documentFindings(
  review: EditorialReview,
  totals?: RouteTotals[],
  metrics: DecisionMetrics[] = [],
) {
  const { draft, research, brief } = review;
  if (!("decision" in draft)) return guideFindings({ ...review, draft }, totals);
  const issues = publicTextIssues([draft, research.gaps, brief.fixed.map((f) => f.name)]).map(
    (reason) => finding("public_text", reason, ["answer"]),
  );
  const issue = reporter(issues);
  decisionTimings({ ...review, draft }, issues, metrics);
  for (const field of [
    draft.title,
    draft.conclusion,
    draft.next,
    ...research.gaps,
    ...draft.options.flatMap((o) => o.facts.map((f) => f.claim)),
  ])
    if (privateLabel.test(field.normalize("NFKC")))
      issue("public_text", "请从建议中移除个人资料", ["answer"]);
  if (brief.conditional?.length && draft.decision !== "conditional")
    issue("conditional_only", "尚有关键条件待核实，须交代影响、核查与改选办法。", ["answer"]);
  const sources = indexById(research.pages, "来源", issues);
  const verify = verifier(sources, issues);
  if (
    draft.decision === "comparison" &&
    (brief.request !== "comparison" || draft.options.length < 2)
  )
    issue("comparison_request", "比较答复需要明确的比较目标与不同选择", ["answer"], {
      optionCount: draft.options.length,
    });
  if (draft.decision === "question" && brief.request !== "question")
    issue("question_request", "请按请求交付指南或比较建议", ["answer"]);
  for (const fixed of brief.fixed)
    if (
      !JSON.stringify(
        draft.options.map((o) => [
          o.name,
          o.tradeoff,
          o.condition,
          o.timing?.steps.map((s) => s.label),
        ]),
      ).includes(fixed.name)
    )
      issue("fixed_answer", fixed.id + " 请说明已定事项对判断的影响", [fixed.id]);
  if (new Set(draft.options.map((o) => o.name.trim().toLowerCase())).size !== draft.options.length)
    issue("option_name", "选项需要可区分的名称", ["answer"]);
  for (const [index, option] of draft.options.entries()) {
    const label = "option-" + (index + 1);
    for (const fact of option.facts) {
      const page = sources.get(fact.sourceId);
      if (!page || !publicSource(page.url) || !Number.isFinite(Date.parse(page.retrievedAt)))
        issue(
          "source_metadata",
          fact.sourceId + " 来源网址或读取时间无效",
          [label, fact.sourceId],
          { sourceFound: !!page },
        );
      if (
        page?.lookup === "experience" &&
        (/开放时间|停止入场|票价|预约规则|入场费|每人\s*\d+/.test(fact.claim) ||
          transportSchedule.test(fact.claim))
      )
        issue("experience_rule", label + " 规则请引用可靠发布方", [label, fact.sourceId]);
      verify(label, fact.sourceId, fact);
    }
  }
  // A conclusion may repeat a supported condition. Arrival estimates and preparation
  // margins are advice, and need not appear in the external source.
  const { options } = draft;
  const userConditions = [...(review.words ?? []), ...(review.notes ?? [])]
    .flatMap((s) => clockText(s).split(/[。；，,;\n]/u))
    .filter((s) => transportSchedule.test(s));
  const trialTimes = new Map(
    options.map((o, i) => [o, optionTiming(brief, draft, i)?.requiredDeparture]),
  );
  const checkStatement = (text: string, owners: typeof options, target: string) => {
    for (const part of text.split(/[。；，,;\n]/u)) {
      const named = options.filter((o) => part.includes(o.name));
      const facts = (named.length ? named : owners).flatMap((o) => o.facts);
      const relevant = facts.filter(
        (f) => !brief.dates.length || brief.dates.some((date) => applies(f.quote, date)),
      );
      const rule = reservationRule(part);
      if (
        rule &&
        !relevant.some(
          (f) =>
            sources.get(f.sourceId)?.lookup !== "experience" && reservationRule(f.quote) === rule,
        )
      )
        issue("reservation_statement", "预约要求须有相符的适用规则原文", [target]);
      const cutoff = closingEntry(part);
      if (cutoff && !relevant.some((f) => closingEntry(f.quote) === cutoff))
        issue("cutoff_statement", "停止入场时刻需对应适用的规则原文", [target], { cutoff });
      if (!pricesMatch(part, relevant.map((f) => f.quote).join("。")))
        issue("price_statement", "费用须有对应金额和单位的引文", [target]);
      const time = clockText(part);
      const transport = transportSchedule.test(part);
      if (
        transport ||
        /(?:营业|开放|闭馆|闭园|开场|开馆|关门)(?:时间)?(?:为|至|是|:)?\s*\d\d:\d\d|\d\d:\d\d\s*(?:闭馆|闭园|关门|开馆|开场)/u.test(
          time,
        )
      ) {
        for (const value of time.match(/\d\d:\d\d/gu) ?? []) {
          // Compare like with like. The required departure is a calculated
          // threshold, never evidence that a service departs at that time.
          if (transport) {
            const scheduled =
              /首班|末班|第一班|最后一班|班次|停运|(?:first|last) (?:bus|train|shuttle)/iu.test(
                part,
              );
            const tied = named.length ? named : owners;
            if (
              !scheduled &&
              /须|需要|最晚|倒推|必须|must|would need/iu.test(part) &&
              tied.some((o) => trialTimes.get(o) === minutes(value))
            )
              continue;
            if (
              tied.some((o) =>
                o.timing?.steps.some(
                  (s) => s.basis === "given" && (s.notBefore === value || s.startBy === value),
                ),
              ) &&
              userConditions.some(
                (s) =>
                  s.includes(value) &&
                  (!/首班|第一班|first (?:bus|train|shuttle)/iu.test(part) ||
                    /首班|第一班|first (?:bus|train|shuttle)/iu.test(s)) &&
                  (!/末班|最后一班|last (?:bus|train|shuttle)/iu.test(part) ||
                    /末班|最后一班|last (?:bus|train|shuttle)/iu.test(s)),
              )
            )
              continue;
          }
          if (
            !relevant.some(
              (f) =>
                clockText(f.quote).includes(value) &&
                (!transport ||
                  (sources.get(f.sourceId)?.lookup !== "experience" &&
                    transportSchedule.test(f.claim))),
            )
          )
            issue("time_statement", "正式时刻 " + value + " 缺少对应的适用依据", [target], {
              time: value,
            });
        }
      }
    }
  };
  for (const [index, option] of options.entries()) {
    const t = option.timing;
    const target = "option-" + (index + 1);
    const prose: Record<string, string> = {
      name: option.name,
      tradeoff: option.tradeoff,
      condition: option.condition,
    };
    if (t) {
      prose["timing.from"] = t.from;
      prose["timing.to"] = t.to;
      for (const [i, step] of t.steps.entries()) {
        const path = "timing.steps[" + i + "]";
        prose[path + ".label"] = step.label;
        if (step.anchor) prose[path + ".anchor"] = step.anchor;
      }
    }
    for (const field of [
      ...Object.values(prose),
      ...(t?.gate ? [t.gate.check, t.gate.fallback] : []),
    ]) {
      if (privateLabel.test(field.normalize("NFKC")))
        issue("public_text", "请从建议中移除个人资料", [target]);
      checkStatement(field, [option], target);
    }
    if (t && draft.decision === "conditional" && !supportedGate(t))
      issue(
        "timing_prose",
        target +
          " 的 gate 含钟点或预算外时长。按本方案已列出的步骤和分项小计说明判断方法。未计入的额外项目应另行核算，不能据此缩短主线。",
        [target],
        { field: "gate" },
      );
    if (t && draft.decision === "conditional") {
      const { title, conclusion, next } = draft;
      const bad = Object.entries({ ...prose, title, conclusion, next }).flatMap(([field, value]) =>
        /\d{1,2}[:：]\d{2}|\d+(?:\.\d+)?\s*(?:小时|分钟|hours?\b|minutes?\b)/iu.test(value)
          ? [field]
          : [],
      );
      if (bad.length)
        issue(
          "timing_prose",
          target +
            " 的 " +
            bad.join("、") +
            " 含钟点或数字时长。不要移到另一处正文。各天与跨日移动小计由系统从分类步骤生成。正文只解释负担与取舍，事件名只写动作，将提前到位或等待列为独立计时步骤，实际规则写入 facts。",
          [target],
          { fields: bad.join(",") },
        );
    }
  }
  for (const text of [draft.title, draft.conclusion, draft.next])
    checkStatement(text, options, "answer");
  return issues;
}
