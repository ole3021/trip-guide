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

export type Turn = { context: string; question: string; answer: string };
export type Conversation = {
  prompt: string;
  notes: readonly string[];
  today: string;
  requests?: readonly { id: string; quote: string; open: boolean }[];
  clarify?: Turn;
  decide?: Turn;
  refine?: Turn | undefined;
};

export function question(
  view: WorkflowView<Orientation | Proposal, {}>["input"] | undefined,
  needs: WorkflowView<Need[], {}>["input"] = [],
) {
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
    if (id && !needs.some((n) => n.id === id && selectable.includes(n.task))) continue;
    choices.set(id ?? item.question, item);
  }
  if (!choices.size && !view?.question) return;
  const groups = [...choices.values()].map(
    (item, i) =>
      item.question +
      "\n" +
      item.options
        .map(
          (option, j) =>
            (choices.size > 1 ? String(i + 1) : "") +
            String.fromCharCode(65 + j) +
            " · " +
            option.replace(/^(?:\d+)?[A-D][.、．:：)）·]\s*/iu, ""),
        )
        .join("\n"),
  );
  return {
    mode: "text" as const,
    context:
      (groups.length && view && "primary" in view && !view.question ? [] : context.filter(Boolean))
        .concat(groups)
        .join("\n\n") || "再选一个方向",
    question: [
      ...(groups.length ? ["请按喜欢的方向选择。"] : []),
      view?.question,
      "可以组合、全否、另提想法或让我代选。",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export function checkNeeds(brief: Brief, trip: Conversation, previous?: Brief) {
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
  for (const old of previous?.needs ?? []) {
    const current = needs.find((n) => n.id === old.id);
    if (!current) issues.push(old.id + " 仍需保留，已放弃的请明确标记。");
    else if (
      (current.task !== old.task || (old.choice && !current.choice)) &&
      current.origin !== (trip.refine ? "refine" : "decide")
    )
      issues.push(old.id + " 更改或结束选择须逐项关联本轮回答");
    else if (old.fixedId && current.task === "fixed" && current.fixedId !== old.fixedId)
      issues.push(old.id + " 改选其他体验时不得改写已定事项的归属");
  }
  for (const need of needs) {
    const { origin, quote, fixedId, task } = need;
    const sources =
      origin === "notes" ? trip.notes : [origin === "prompt" ? trip.prompt : trip[origin]?.answer];
    if (!sources.some((source) => source?.includes(quote)))
      issues.push(need.id + " 的依据必须来自对应原话或实际回答。");
    if (
      task === "fixed"
        ? !brief.fixed.some((f) => f.id === fixedId && quote.includes(f.name))
        : !!fixedId
    )
      issues.push(need.id + " 仅明确要保留的本人活动可关联已定事项。");
    if (need.choice && (!selectable.includes(task) || brief.request !== "guide"))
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
