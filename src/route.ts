import type { WorkflowView } from "@intloom/loom-sdk";
import type { z } from "zod";
import type { Brief, Draft, Page, Review, Route, outlineSchema } from "./contract.ts";
import { applies, clockText, ruleContext, transportSchedule, verifier } from "./evidence.ts";
import { reporter, type Finding } from "./findings.ts";
import { privateLabel } from "./public.ts";
import { minutes } from "./schedule.ts";

type Input<T> = WorkflowView<T, {}>["input"];

// Reject a proposed envelope before deep research. The time estimate can be revised,
// and uncertainty can lead to a conditional answer. Neither proves impossibility.
export function routeCheck(brief: Input<Brief>, outline?: Input<z.infer<typeof outlineSchema>>) {
  if (brief.request !== "guide" || brief.mode === "free") return [];
  const days = brief.mode === "area" ? 1 : (brief.dayCount ?? brief.dates.length);
  if (!outline || outline.length !== days)
    return ["请先按天预估往返或到住宿点、核心体验和缓冲，按区域时合计整条路线。"];
  const issues: string[] = [];
  for (const [i, part] of outline.entries()) {
    const day = i + 1;
    const slot = brief.mode === "area" ? "整条路线" : "第 " + day + " 天";
    if (part.criticalUnknown)
      issues.push(slot + " 尚有影响首选的条件待核实，请改选、先核实或仅给条件化建议。");
    const total = part.coreMinutes + part.travelMinutes + part.reserveMinutes;
    if (total > 1440) issues.push(slot + " 加上往返和缓冲超过一天，请调整路线。");
    for (const limit of brief.limits) {
      if ((limit.day && limit.day !== day) || (limit.date && limit.date !== brief.dates[i]))
        continue;
      const available = limit.available
        ? minutes(limit.available.end) - minutes(limit.available.start)
        : 1440;
      const max = Math.min(available, limit.maxMinutes ?? 1440);
      const onsite = limit.scope === "onsite";
      const needed = onsite ? part.coreMinutes : total;
      if (needed > max)
        issues.push(
          slot +
            (onsite ? " 现场体验" : " 含往返和缓冲") +
            "预计 " +
            needed +
            " 分钟，超过 " +
            max +
            " 分钟。请调整方案或征得变更同意。",
        );
    }
  }
  return issues;
}

export function routeSourceIds(draft: Input<Draft>) {
  return (
    draft.routes?.flatMap((r) => r.legs.flatMap((l) => (l.fact ? [l.fact.sourceId] : []))) ?? []
  );
}

// No new fields in v3. Bind the public rule to the adjacent visit as scoped background.
// This must never introduce opening hours or entry constraints for that activity.
export function routeFacts(draft: Input<Draft>) {
  const facts = new Map<string, { sourceId: string; claim: string; kind: "background" }[]>();
  const selection = draft.groups.flatMap((g) => g.selected);
  for (const route of draft.routes ?? []) {
    const group = draft.groups.find((g) => g.id === route.groupId);
    if (!group) continue;
    const prior = draft.groups.slice(0, draft.groups.indexOf(group)).flatMap((g) => g.selected);
    for (const leg of route.legs) {
      if (!leg.fact) continue;
      // A return-only day can have an empty selection. Scope that transport
      // reference to the day and place it by the closest prior selected activity.
      const visit = leg.before ?? group.selected.at(-1) ?? prior.at(-1) ?? selection[0];
      const key = draft.arrangements.find((a) => a.id === visit)?.activityId;
      if (!key) continue;
      const rows = facts.get(key) ?? [];
      rows.push({
        kind: "background",
        sourceId: leg.fact.sourceId,
        claim:
          "原路线交通（" + (group.date ?? group.title) + " · " + leg.label + "）" + leg.fact.claim,
      });
      facts.set(key, rows);
    }
  }
  return facts;
}

export function routeAdvice(route: Input<Route>, draft: Input<Draft>) {
  const lines = [
    "原路线 " + route.start + " → " + route.end + "。调整活动后需重新核对交通和时间。",
  ];
  if (route.legs.some((leg) => leg.notBefore))
    lines.push("首班前到达须等候。能推迟出发时可减少等候，提前结束上一项不能让首班提前。");
  function activityName(id: string) {
    const key = draft.arrangements.find((a) => a.id === id)?.activityId;
    return draft.activities.find((a) => a.id === key)?.name;
  }
  for (const leg of route.legs) {
    const range = (leg.minMinutes === leg.maxMinutes ? "" : leg.minMinutes + "–") + leg.maxMinutes;
    const basis = leg.basis === "unknown" ? "条件待核，暂留" : "预计";
    const anchor = leg.before ? activityName(leg.before) + "前，" : "";
    const note = [
      leg.notBefore && "最早 " + leg.notBefore + " 出发",
      leg.departBy && "最晚 " + leg.departBy + " 出发",
      leg.condition,
      leg.check,
      leg.fallback &&
        "如不满足条件，" + leg.fallback.action + "，预留 " + leg.fallback.maxMinutes + " 分钟",
    ]
      .filter(Boolean)
      .join("。")
      .replaceAll("。。", "。");
    lines.push(
      anchor +
        leg.label +
        " " +
        basis +
        " " +
        range +
        " 分钟，" +
        note +
        (/[。！.？?]$/u.test(note) ? "" : "。"),
    );
  }
  if (route.reduced) {
    const names = route.reduced.omit.map(activityName);
    lines.push("精简路线可略过" + names.join("、") + "。" + route.reduced.condition);
  }
  return lines.join("\n");
}

export function routeFindings(
  { brief, draft }: Review,
  sources: Map<string, Page>,
  issues: Finding[],
) {
  const issue = reporter(issues);
  const verify = verifier(sources, issues);
  const visits = new Map(draft.arrangements.map((a) => [a.id, a]));
  const ordered = new Map<string, Draft["groups"][number]>();
  for (const group of draft.groups) {
    if (brief.request === "guide" && brief.mode !== "free" && group.unordered)
      issue("route_ordered", "按天或区域的指南须核算有序路线，不能以清单代替", [group.id]);
    if (brief.mode !== "free" && !group.unordered) ordered.set(group.id, group);
    for (const id of group.selected) {
      const item = visits.get(id);
      if (
        item?.optional ||
        /(?:仅|若|如|有)?(?:有余量|有空余时间|时间充裕|时间允许)(?:时|才|再|就|可|则|去)|仅作备选|only if time (?:allows|permits)/iu.test(
          item?.idea ?? "",
        )
      )
        issue("optional_selection", id + " 有余量才去的活动只能放在候选中", [group.id, id]);
    }
  }
  // Historical examples predate request and routes. Generated briefs always specify request.
  if (brief.request !== "guide" && !draft.routes) return;
  // Summaries can repeat a published time, but must match a checked leg.
  // First and last departures constrain this exact leg's simulation.
  function checkTimes(texts: string[], legs: Route["legs"], objects: string[], detail = false) {
    const references =
      brief.mode === "free"
        ? draft.activities.flatMap((a) =>
            a.facts.map((fact) => ({ fact, notBefore: undefined, departBy: undefined })),
          )
        : legs;
    const first =
      /首班|第一班|最早(?:\s*\d{1,2}:\d{2}\s*)?(?:出发|发车|开行)|first (?:bus|train|shuttle)|earliest departure/iu;
    const last = /末班|最后一班|last (?:bus|train|shuttle)/iu;
    for (const part of texts.flatMap((text) => clockText(text).split(/[。；;\n]/u))) {
      const firstAt = part.search(first);
      const lastAt = part.search(last);
      if (firstAt < 0 && lastAt < 0 && !transportSchedule.test(part)) continue;
      const times = part.match(/\d\d:\d\d/gu) ?? [];
      for (const [i, time] of times.entries()) {
        // A source can state both boundaries in one sentence, in either order.
        const firstService =
          firstAt >= 0 && (lastAt < 0 || i === (firstAt < lastAt ? 0 : times.length - 1));
        const lastService =
          lastAt >= 0 && (firstAt < 0 || i === (lastAt < firstAt ? 0 : times.length - 1));
        const matches = references.filter(
          ({ fact }) =>
            fact &&
            (transportSchedule.test(fact.claim) ||
              first.test(fact.claim) ||
              last.test(fact.claim)) &&
            sources.get(fact.sourceId)?.lookup !== "experience" &&
            clockText(fact.quote).includes(time) &&
            clockText(fact.claim).includes(time),
        );
        if (!matches.length)
          issue(
            detail ? "route_clock" : "route_timetable",
            "正式交通时刻须有对应原文，时间建议请与班次事实分开",
            objects,
            { time },
          );
        if (brief.mode !== "free" && firstService && !matches.some((l) => l.notBefore === time))
          issue(
            "route_first_service",
            "首班时刻须保留在交通事实并用 notBefore 校验最早出发时间",
            objects,
            { time },
          );
        if (brief.mode !== "free" && lastService && !matches.some((l) => l.departBy === time))
          issue(
            "route_deadline",
            "末班时刻须保留在交通事实并用 departBy 校验最晚出发时间",
            objects,
            { time },
          );
      }
    }
  }
  checkTimes(
    [draft.title, draft.intro, ...draft.preparation.map((n) => n.label + " " + n.body)],
    draft.routes?.flatMap((r) => r.legs) ?? [],
    ["guide"],
  );
  for (const group of draft.groups) {
    const route = draft.routes?.find((r) => r.groupId === group.id);
    checkTimes(
      [
        group.title,
        group.advice,
        route?.start ?? "",
        route?.end ?? "",
        route?.reduced?.condition ?? "",
        ...group.pool.map((id) => visits.get(id)?.idea ?? ""),
      ],
      route?.legs ?? [],
      [group.id],
    );
  }
  for (const route of draft.routes ?? []) {
    const { groupId, legs, endAtLastStop, core, reduced } = route;
    const group = ordered.get(groupId);
    if (!group) {
      issue("route_group", "路线须逐一对应有序分组，不能重复", [groupId]);
      continue;
    }
    ordered.delete(groupId);
    const selected = group.selected;
    if (core?.some((id) => !selected.includes(id)) || (core && new Set(core).size !== core.length))
      issue("route_core", "核心项目须为本组不同的首选", [groupId]);
    if (
      reduced &&
      (!core?.length ||
        new Set(reduced.omit).size !== reduced.omit.length ||
        reduced.omit.some(
          (id) => !selected.includes(id) || core.includes(id) || visits.get(id)?.fixedId,
        ))
    )
      issue("route_reduction", "删减方案须列出核心安排，只可省略其余未固定的首选", [groupId]);
    const tail = legs.some((l) => !l.before);
    if (tail === !!endAtLastStop || (!selected.length && !tail))
      issue("route_end", "须列出离场至住宿或返程各段，仅确实止于最后一站时声明 endAtLastStop", [
        groupId,
      ]);
    const incoming = new Map<string, number>();
    const walking = new Map<string, number>();
    let prior = 0;
    for (const [index, leg] of legs.entries()) {
      const { before, minMinutes, maxMinutes, walkingMinutes, fact, basis } = leg;
      const objects = [groupId, "leg-" + (index + 1)];
      const position = before ? selected.indexOf(before) : selected.length;
      if (position < prior)
        issue("route_order", "区段须按首选顺序绑定本组安排，离场段放最后", objects);
      prior = Math.max(prior, position);
      if (before) {
        incoming.set(before, (incoming.get(before) ?? 0) + maxMinutes);
        walking.set(before, (walking.get(before) ?? 0) + (walkingMinutes ?? 0));
      }
      if (minMinutes > maxMinutes || (walkingMinutes ?? 0) > maxMinutes)
        issue("route_range", "区段时间范围无效，入段步行只在对应安排计一次", objects);
      if ((basis === "source") !== !!fact || (basis === "unknown" && !leg.check))
        issue("route_basis", "已核实条件须给原文，未知条件须说明核查办法", objects);
      if (
        (basis === "unknown" && !leg.fallback) ||
        (leg.fallback && leg.fallback.maxMinutes > maxMinutes)
      )
        issue("route_fallback", "交通条件未核须有不超时的独立替代，否则只给条件化建议", objects);
      checkTimes(
        [
          leg.label + " " + leg.condition,
          leg.check ?? "",
          leg.fallback?.action ?? "",
          fact?.claim ?? "",
        ],
        [leg],
        objects,
        true,
      );
      if (
        leg.notBefore &&
        (!fact ||
          !clockText(fact.quote).includes(leg.notBefore) ||
          !clockText(fact.claim).includes(leg.notBefore))
      )
        issue("route_first_service", "最早出发时刻须保留在交通事实及对应原文中", objects);
      if (leg.notBefore && leg.departBy && leg.notBefore > leg.departBy)
        issue("route_service_window", "同段最早出发不能晚于最晚出发", objects);
      if (
        leg.departBy &&
        (!fact ||
          !clockText(fact.quote).includes(leg.departBy) ||
          !clockText(fact.claim).includes(leg.departBy))
      )
        issue("route_deadline", "最晚出发时刻须保留在交通事实及对应原文中", objects);
      if (fact) {
        const page = sources.get(fact.sourceId);
        verify(groupId, fact.sourceId, fact);
        if (page?.lookup === "experience" || !applies(ruleContext(page, fact.quote), group.date))
          issue("route_fact", "交通条件须核对适用日期与发布方，不可引用亲历代替规则", [
            ...objects,
            fact.sourceId,
          ]);
      }
    }
    for (const id of selected) {
      const transfer = visits.get(id)?.transferMinutes;
      const total = incoming.get(id) ?? 0;
      if (transfer !== undefined && transfer !== total)
        issue("route_transfer", "入段时间上限之和应等于转场预留，勿遗漏或重复计算", [groupId, id], {
          transferMinutes: transfer,
          legMinutes: total,
        });
      if ((walking.get(id) ?? 0) > (visits.get(id)?.walkingMinutes ?? 0))
        issue("route_walking", "安排的步行时长须包含入段步行", [groupId, id]);
    }
    const visible = [routeAdvice(route, draft), ...legs.map((l) => l.fact?.claim)];
    if (visible.some((s) => s && privateLabel.test(s.normalize("NFKC"))))
      issue("public_text", "路线不可含私人信息", [groupId]);
  }
  for (const id of ordered.keys())
    issue("route_missing", "缺少完整路线，请列出起终点、入段和离场安排", [id]);
}
