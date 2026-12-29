import { isDeepStrictEqual } from "node:util";
import type { WorkflowView } from "@intloom/loom-sdk";
import { checkCalendar } from "./calendar.ts";
import type { Brief, Need } from "./contract.ts";

const selectable = ["experience", "alternative", "support"];

type Choice = NonNullable<Need["choice"]>;
type Orientation = {
  summary: string;
  scenes: string[];
  firstChoice: string;
  tradeoff: string;
  sixthTradeoff?: string | undefined;
  choices?: Choice[] | undefined;
  question?: string | undefined;
};
type Proposal = {
  primary: string;
  comparisons: string[];
  choices?: (Choice & { need?: string })[] | undefined;
  question?: string | undefined;
};

type View = WorkflowView<Orientation | Proposal, {}>["input"] | undefined;
type Needs = WorkflowView<Need[], {}>["input"];

export type Turn = {
  context: string;
  question: string;
  answer: string;
  optionGroups?: readonly { id: string; codes: readonly string[] }[];
};
export type Conversation = {
  prompt: string;
  notes: readonly string[];
  today: string;
  requests?: readonly { id: string; quote: string; open: boolean }[];
  clarify?: Turn;
  decide?: Turn;
  refine?: Turn | undefined;
};

function present(view: View, needs: Needs) {
  const context =
    view && "summary" in view
      ? [view.summary, ...view.scenes, view.firstChoice, view.tradeoff, view.sixthTradeoff]
      : view
        ? [view.primary, ...view.comparisons].map((s, i) => "方案" + (i + 1) + " · " + s)
        : [];
  // A missing proposed replacement never drops an unresolved preference.
  const choices = new Map<string, WorkflowView<Choice, {}>["input"]>();
  for (const need of needs) if (need.choice) choices.set(need.id, need.choice);
  for (const item of view?.choices ?? []) {
    const id = "need" in item && typeof item.need === "string" ? item.need : undefined;
    if (
      id &&
      !needs.some(
        (n) => n.id === id && selectable.includes(n.task) && (n.decision === "unresolved" || n.decision === "preference"),
      )
    )
      continue;
    choices.set(id ?? item.question, item);
  }
  if (!choices.size && !view?.question) return;
  // Bind each code to the exact need shown in this round. A follow-up
  // can contain fewer groups, so "A" may refer to a different need.
  const optionGroups = [...choices].map(([id, item], i) => ({
    id,
    codes: item.options.map(
      (_, j) => (choices.size > 1 ? String(i + 1) : "") + String.fromCharCode(65 + j),
    ),
  }));
  const groups = [...choices.values()].map(
    (item, i) =>
      item.question +
      "\n" +
      item.options
        .map(
          (option, j) =>
            optionGroups[i]!.codes[j] +
            " · " +
            option.replace(/^(?:\d+)?[A-D][.、．:：)）·]\s*/iu, ""),
        )
        .join("\n"),
  );
  return {
    optionGroups,
    ask: {
      mode: "text" as const,
      context:
        (groups.length && view && "primary" in view && !view.question
          ? []
          : context.filter(Boolean)
        )
          .concat(groups)
          .join("\n\n") || "再选一个方向",
      question: [
        ...(groups.length ? ["请按喜欢的方向选择。"] : []),
        view?.question,
        "可以组合、全否、另提想法或让我代选。",
      ]
        .filter(Boolean)
        .join("\n"),
    },
  };
}

export function question(view: View, needs: Needs = []) {
  return present(view, needs)?.ask;
}

export function answered(view: View, needs: Needs, answer: string) {
  const { ask, optionGroups } = present(view, needs)!;
  return { ...ask, answer, optionGroups };
}

const decisions: Record<Need["task"], readonly Need["decision"][]> = {
  experience: ["preference", "confirmed", "delegated", "unresolved"],
  alternative: ["preference", "confirmed", "delegated", "unresolved"],
  support: ["preference", "confirmed", "delegated", "unresolved"],
  fixed: ["confirmed"],
  answer: ["confirmed"],
  constraint: ["constraint"],
  excluded: ["excluded"],
  background: ["background"],
};

// Literal option codes must match their own group. Review interprets free text.
function matchesChoice(need: Need, turn: Turn) {
  const quote = need.quote.normalize("NFKC").toUpperCase();
  if (!/^\d*[A-D](?:[\s、,/和与及+&]+\d*[A-D])*$/u.test(quote)) return true;
  const selected = quote.match(/\d*[A-D]/gu)!;
  const given: readonly string[] =
    turn.answer
      .normalize("NFKC")
      .toUpperCase()
      .match(/\d*[A-D]/gu) ?? [];
  const group = turn.optionGroups?.find((item) => item.id === need.id);
  return group?.codes.some((code) => selected.includes(code) && given.includes(code)) ?? false;
}

function commitment(need: Need, brief: Brief) {
  const { query, choice, ...decision } = need;
  return { ...decision, fixed: brief.fixed.find((f) => f.id === need.fixedId) };
}

function timing({ mode, dates, dayCount, limits }: Brief) {
  // In "area" mode the limit covers the whole route. A checklist only
  // needs each individual option to fit, even with the same numbers.
  return { mode: limits.length ? mode : undefined, dates, dayCount, limits };
}

function checkChanges(brief: Brief, trip: Conversation, previous: Brief, original = previous) {
  const issues: string[] = [];
  const current = brief.needs ?? [];
  const initial = original.needs ?? [];
  const prior = previous.needs ?? [];
  const ids = new Set([...initial, ...prior].map((n) => n.id));
  for (const id of ids) {
    const next = current.find((n) => n.id === id);
    if (!next) {
      issues.push(id + " 仍需保留，已放弃的请明确标记。");
      continue;
    }
    // A partially answered round may have gone straight to refine. Protect
    // actual new answers, never let a silent edit become the new baseline.
    const earlier = prior.find((n) => n.id === id);
    const start = initial.find((n) => n.id === id);
    const decided =
      earlier?.origin === "decide" &&
      trip.decide?.answer.includes(earlier.quote) &&
      matchesChoice(earlier, trip.decide);
    const before = decided || !start ? commitment(earlier!, previous) : commitment(start, original);
    const fixedId = start?.fixedId ?? before.fixedId;
    if (fixedId && next.task === "fixed" && next.fixedId !== fixedId)
      issues.push(id + " 改选其他体验时不得改写已定事项的归属");
    if (isDeepStrictEqual(before, commitment(next, brief))) continue;
    if (next.origin !== "refine" && (next.origin !== "decide" || decided))
      issues.push(id + " 更改或结束选择须逐项关联本轮回答，其他决定原样保留");
  }
  const timingBase = prior.some((n) => n.task === "constraint" && n.origin === "decide")
    ? previous
    : original;
  if (
    !isDeepStrictEqual(timing(brief), timing(timingBase)) &&
    !current.some(
      (n) =>
        (n.task === "constraint" ||
          timingBase.needs?.some((old) => old.id === n.id && old.task === "constraint")) &&
        (n.origin === "refine" || (timingBase === original && n.origin === "decide")),
    )
  )
    issues.push("更改日期、天数、时间、步行上限或其适用范围须保留对应约束及本轮原话依据");
  return issues;
}

export function checkNeeds(brief: Brief, trip: Conversation, previous?: Brief, original?: Brief) {
  const issues = checkCalendar(brief);
  const needs = brief.needs ?? [];
  const ids = new Set(needs.map((n) => n.id));
  if (ids.size !== needs.length || !ids.size) issues.push("每项需求须有唯一标识。");
  for (const request of trip.requests ?? []) {
    const need = needs.find((n) => n.id === request.id);
    if (![trip.prompt, ...trip.notes].some((input) => input.includes(request.quote)))
      issues.push(request.id + " 初始摘录与用户材料不符");
    if (!need) issues.push(request.id + " 初始委托遗漏，已撤回也须标明");
    else if (
      request.open &&
      !need.choice &&
      brief.request === "guide" &&
      (need.origin === "prompt" || need.origin === "notes")
    )
      issues.push(request.id + " 重要方向未定，须提供选项");
  }
  if (previous) issues.push(...checkChanges(brief, trip, previous, original));
  for (const need of needs) {
    const { origin, quote, fixedId, task } = need;
    const sources =
      origin === "notes" ? trip.notes : [origin === "prompt" ? trip.prompt : trip[origin]?.answer];
    if (!sources.some((source) => source?.includes(quote)))
      issues.push(need.id + " 的依据必须来自对应原话或实际回答。");
    else if ((origin === "decide" || origin === "refine") && !matchesChoice(need, trip[origin]!))
      issues.push(need.id + " 选项须对应本项实际分组");
    if (
      task === "fixed"
        ? !brief.fixed.some((f) => f.id === fixedId && quote.includes(f.name))
        : !!fixedId
    )
      issues.push(need.id + " 仅明确要保留的本人活动可关联已定事项。");
    if (!decisions[task].includes(need.decision)) issues.push(need.id + " 决策状态与实际委托不符");
    if (
      (need.decision === "unresolved") !== !!need.choice ||
      (need.choice && brief.request !== "guide")
    )
      issues.push(need.id + " 只为未决重要体验提供选项，已有决定或单纯比较无需确认。");
  }
  for (const fixed of brief.fixed) {
    if (needs.filter((n) => n.fixedId === fixed.id).length !== 1)
      issues.push(fixed.id + " 已定事项须有一项独立的保留要求。");
  }
  return issues;
}

// Give independent requests their first source before secondary detail consumes the budget.
export function priorities(brief: Brief) {
  const needs = brief.needs ?? [];
  const queries = (tasks: Need["task"][]) =>
    needs.flatMap((n) => (tasks.includes(n.task) && n.query ? [n.query] : []));
  return [
    ...new Set([
      ...queries(["constraint", "fixed"]),
      ...queries(["experience", "answer", "support", "alternative"]),
    ]),
  ];
}
