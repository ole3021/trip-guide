import { lightLines } from "./windows.ts";
import { categories, categorySummary, duration } from "./budgets.ts";
import type { WorkflowView } from "@intloom/loom-sdk";
import type { z } from "zod";
import type { Brief, Draft, Page, Review, Route, outlineSchema } from "./contract.ts";
import {
  applies,
  clockText,
  closingEntry,
  ruleContext,
  transportSchedule,
  verifier,
} from "./evidence.ts";
import { reporter, type Finding } from "./findings.ts";
import { privateLabel } from "./public.ts";
import { minutes, type RouteBudget } from "./schedule.ts";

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

// Keep the original order of every leg, including multiple legs before one
// stop. Only the selected visits take time here. Walking and transferMinutes
// describe time already in the chain, not additional segments.
function routeSteps(route: Input<Route>, draft: Input<Draft>) {
  const group = draft.groups.find((g) => g.id === route.groupId);
  if (!group || group.unordered) return;
  type Stop = { id: string; stop: string; last: boolean };
  const steps: (Input<Route>["legs"][number] | Stop)[] = [];
  let cursor = 0;
  for (const [index, id] of group.selected.entries()) {
    const visit = draft.arrangements.find((a) => a.id === id);
    const activity = draft.activities.find((a) => a.id === visit?.activityId);
    if (!visit || !activity) return;
    while (route.legs[cursor]?.before === id) steps.push(route.legs[cursor++]!);
    // Match the occupied interval in schedule.ts. Admission windows are
    // constraints, never a visit duration or an appointment we may invent.
    const slot = visit.suggested ?? visit.session;
    const span = slot ? minutes(slot.end) - minutes(slot.start) : visit.durationMinutes;
    if (span <= 0) return;
    const time = slot
      ? (visit.suggested ? "建议 " : "公告场次 ") + slot.start + "–" + slot.end + "，"
      : "";
    const core = route.core?.includes(id) ? "（核心）" : "";
    steps.push({
      id,
      stop: `第 ${index + 1} 站 · ${activity.name}${core}，${time}预留 ${span} 分钟。`,
      last: index === group.selected.length - 1,
    });
  }
  const tail = route.legs.slice(cursor);
  // Invalid drafts still pass through projection for diagnostics. Do not
  // silently sort an unbound leg or turn a missing exit into a zero-cost one.
  if (tail.some((leg) => leg.before) || Boolean(tail.length) === Boolean(route.endAtLastStop))
    return;
  if (route.legs.some((leg) => leg.minMinutes > leg.maxMinutes)) return;
  return steps.concat(tail);
}

function trialClock(value: number) {
  const hour = String(Math.floor(value / 60) % 24).padStart(2, "0");
  return (value >= 1440 ? "次日 " : "") + hour + ":" + String(value % 60).padStart(2, "0");
}

export function routeAdvice(route: Input<Route>, draft: Input<Draft>, budget?: RouteBudget) {
  const lines = [
    "原路线 " + route.start + " → " + route.end + "。调整活动后需重新核对交通和时间。",
  ];
  lines.push(...lightLines(route.light));
  const trialEnd = budget?.trialEnd;
  if (trialEnd !== undefined)
    lines.push(
      "建议 " +
        route.trialStart +
        " 动身。以下活动结束和抵达时刻按各段上限试算，不代表实际班次或到达承诺。",
    );
  const movement = categorySummary(route.legs);
  if (movement) lines.push("分项转场预算（已计入原路线，不含停留） · " + movement);
  if (route.legs.some((leg) => leg.notBefore))
    lines.push(
      trialEnd === undefined
        ? "首班前到达须等候。能推迟出发时可减少等候，提前结束上一项不能让首班提前。"
        : "首班前到达须等候。试算已计入等待，调整动身时刻须重新核算。",
    );
  function activityName(id: string) {
    const key = draft.arrangements.find((a) => a.id === id)?.activityId;
    return draft.activities.find((a) => a.id === key)?.name ?? "待核对的安排";
  }
  const steps = routeSteps(route, draft);
  if (steps?.length && budget) {
    const { min, max, waiting } = budget;
    // In a multi-area route a quicker approach may shift a wait to the
    // following group. Never print a reversed range for a single section.
    const total = min > max ? "按各段上限试算 " + max + " 分钟" : duration(min, max);
    lines.push(
      "分段预算合计 " +
        total +
        "。后续预留按各段上限和时段限制试算，" +
        (waiting > 0 ? "本段含必要等候 " + waiting + " 分钟，" : "") +
        "未列出的等候另计。",
    );
  }
  for (const leg of steps ?? route.legs) {
    if ("stop" in leg) {
      const remaining = budget?.remaining.get(leg.id);
      let next = "";
      if (leg.last && route.endAtLastStop) next = "本段到此结束。";
      else if (remaining && remaining > 0)
        next =
          (trialEnd === undefined ? "活动结束至" : "此后至") +
          route.end +
          "还需预留 " +
          remaining +
          " 分钟。";
      const finish =
        trialEnd !== undefined && remaining !== undefined && !(leg.last && route.endAtLastStop)
          ? "预计 " + trialClock(trialEnd - remaining) + " 活动结束。"
          : "";
      lines.push(leg.stop + finish + next);
      continue;
    }
    const basis = leg.basis === "unknown" ? "条件待核，暂留" : "预计";
    const anchor = leg.before ? activityName(leg.before) + "前，" : "";
    const note = [
      leg.category && categories[leg.category],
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
        duration(leg.minMinutes, leg.maxMinutes) +
        "，" +
        note +
        (/[。！.？?]$/u.test(note) ? "" : "。"),
    );
  }
  if (trialEnd !== undefined)
    lines.push(
      "预计 " +
        trialClock(trialEnd) +
        (route.endAtLastStop ? " 在" + route.end + "结束。" : " 抵达" + route.end + "。"),
    );
  if (route.reduced) {
    const names = route.reduced.omit.map(activityName);
    lines.push("精简路线可略过" + names.join("、") + "。" + route.reduced.condition);
  }
  return lines.join("\n");
}

const first =
  /首班|第一班|最早(?:\s*\d{1,2}:\d{2}\s*)?(?:出发|发车|开行)|first (?:bus|train|shuttle|ferry)|earliest departure/iu;
const last = /末班|最后一班|last (?:bus|train|shuttle|ferry)/iu;
const service =
  /首班|末班|第一班|最后一班|班次|班车|接驳|公交|列车|高铁|火车|地铁|巴士|索道|缆车|轮渡|渡船|班船|航班|时刻表|运营|开行|停运|官方|公告|规定|\b(?:bus|train|shuttle|ferry|flight|tram|timetable)\b/iu;

// A published table may pair a service name and a clock without a verb.
const serviceTime =
  /(?:班车|接驳车?|列车|巴士|航班|轮渡|渡船|班船|\b(?:bus|train|shuttle|ferry|flight|tram)\b)\s*(?:时间|at\b)?\s*[:：]?\s*\d\d:\d\d\s*$/iu;

// Keep a bare clock beside a service label ("末班车，18:00"). A personal
// departure and a warning about a connection can share the same sentence.
function serviceClauses(text: string) {
  // Normalize after splitting. Converting “6 pm.” consumes its period.
  return text
    .split(/[。；;\n]|\.(?=\s|$)/u)
    .map(clockText)
    .flatMap((sentence) => {
      // A list of otherwise unlabelled clocks still belongs to the service.
      const parts = sentence.split(/[，,](?!\s*\d\d:\d\d\s*(?:[，,]|$))/u);
      const detached = parts.some(
        (part) =>
          (service.test(part) || transportSchedule.test(part)) &&
          !/\d\d:\d\d/u.test(part) &&
          !/防|避免|以免|留出|预留|核实|核对|确认|错过|赶不上/u.test(part),
      );
      if (detached) return [sentence];
      return parts.filter((part) => {
        if (service.test(part) || (part.match(/\d\d:\d\d/gu)?.length ?? 0) > 1) return true;
        const personal =
          /建议|计划|倒推|务必|请于|自驾|驾车|驾驶|开车从|从(?:酒店|住处|住宿|停车场)/u.test(part);
        return !personal || !/出发|动身|发车|上路|返程/u.test(part);
      });
    });
}

// A time alone cannot prove a timetable. In particular, opening hours or
// the last departure cannot substantiate a first departure at the same time.
export function timetable(text: string) {
  return serviceClauses(text).flatMap((part) => {
    const firstAt = part.search(first);
    const lastAt = part.search(last);
    if (
      firstAt < 0 &&
      lastAt < 0 &&
      !serviceTime.test(part) &&
      !/发车|开车时间|班次|停运|\bdepart(?:s|ures?)?\b/iu.test(part) &&
      !(
        service.test(part) &&
        /出发|始发|开出|启航|起飞|时刻表|\b(?:leaves?|sails?|timetable)\b/iu.test(part)
      )
    )
      return [];
    const times = part.match(/\d\d:\d\d/gu) ?? [];
    return times.map((time, i) => ({
      time,
      firstService: firstAt >= 0 && (lastAt < 0 || i === (firstAt < lastAt ? 0 : times.length - 1)),
      lastService: lastAt >= 0 && (firstAt < 0 || i === (lastAt < firstAt ? 0 : times.length - 1)),
    }));
  });
}

export function corroborates(text: string, claim: ReturnType<typeof timetable>[number]) {
  return timetable(text).some(
    (row) =>
      row.time === claim.time &&
      (!claim.firstService || row.firstService) &&
      (!claim.lastService || row.lastService),
  );
}

// A passenger can leave their lodging before boarding. Keep the fields joined
// for service labels, ambiguous subjects and conditions carrying another claim.
function leavingLodging({ kind, label, condition }: Route["legs"][number]) {
  return (
    kind === "travel" &&
    /^(?:乘|搭|坐)/u.test(label) &&
    !transportSchedule.test(label) &&
    !/时刻|官方|公告|规定|入场|入园|检票|\d\d:\d\d/u.test(clockText(label)) &&
    /^建议(?:您|你们?|旅客|游客)?(?:在|于)?(?:早上|清晨|凌晨|上午|下午|傍晚|晚上)?\d\d:\d\d(?:左右|前)?从(?:酒店|住处|住宿点|民宿|宾馆|家里?)出发[。.]?$/u.test(
      clockText(condition).replace(/\s+/gu, ""),
    )
  );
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
    for (const claim of texts.flatMap(timetable)) {
      const { time, firstService, lastService } = claim;
      const matches = references.filter(
        ({ fact }) =>
          fact &&
          sources.get(fact.sourceId)?.lookup !== "experience" &&
          corroborates(fact.claim, claim) &&
          corroborates(fact.quote, claim),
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
        issue("route_deadline", "末班时刻须保留在交通事实并用 departBy 校验最晚出发时间", objects, {
          time,
        });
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
    // A partial mode total is misleading, especially when the return leg is missing.
    const grouped = legs.some((l) => l.category);
    const incoming = new Map<string, number>();
    const walking = new Map<string, number>();
    let prior = 0;
    for (const [index, leg] of legs.entries()) {
      const { before, minMinutes, maxMinutes, walkingMinutes, fact, basis } = leg;
      const objects = [groupId, "leg-" + (index + 1)];
      const movement = leg.kind === "travel" || leg.kind === "shuttle";
      if (
        grouped &&
        (movement !== !!leg.category ||
          (leg.kind === "shuttle" && leg.category !== "transit") ||
          (leg.category !== "walking" && walkingMinutes) ||
          (leg.category === "walking" && walkingMinutes !== maxMinutes))
      )
        issue(
          "route_category",
          "按方式合计时，全部移动段须分类，接驳用 transit，步行单列并计入步行上限，餐休等候另列",
          objects,
        );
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
      const caption = leg.label + " " + leg.condition;
      checkTimes(
        [
          ...(leavingLodging(leg) ? [leg.label, leg.condition] : [caption]),
          leg.check ?? "",
          leg.fallback?.action ?? "",
          fact?.claim ?? "",
        ],
        [leg],
        objects,
        true,
      );
      // Operational bounds become public departure times even when the
      // author never mentions a timetable in free text.
      const departure = (time: string) =>
        fact &&
        [fact.claim, fact.quote].every((text) => timetable(text).some((row) => row.time === time));
      const boarding = /(\d\d:\d\d)\s*(?:乘车|上车|乘坐|搭乘)/u.exec(clockText(leg.condition));
      if (boarding && service.test(leg.label) && !departure(boarding[1]!))
        issue("route_clock", "乘车时刻须有对应的班次原文", objects, { time: boarding[1]! });
      const cutoff = closingEntry(caption);
      if (cutoff) {
        const next = before && visits.get(before)?.activityId;
        const rules =
          draft.activities.find((a) => a.id === next)?.facts.filter((f) => f.kind === "standing") ??
          [];
        if (
          ![fact, ...rules].some(
            (f) => f && closingEntry(f.claim) === cutoff && closingEntry(f.quote) === cutoff,
          )
        )
          issue("cutoff_basis", "停止入场时刻须有相应入场规则原文", objects, { cutoff });
      }
      if (leg.notBefore && !departure(leg.notBefore))
        issue("route_first_service", "最早出发时刻须保留在交通事实及对应原文中", objects);
      if (leg.notBefore && leg.departBy && leg.notBefore > leg.departBy)
        issue("route_service_window", "同段最早出发不能晚于最晚出发", objects);
      if (leg.departBy && !departure(leg.departBy))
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
