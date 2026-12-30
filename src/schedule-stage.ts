import { z } from "@intloom/loom-sdk/zod";
import { decisionSchema, type Brief, type Decision, type Timing } from "./contract.ts";
import { evaluateTiming, tripMovement } from "./decision-timing.ts";

// The writer can opt into the entire tested route. This is intentionally not
// a partial merge and is never available to subsequent editorial revisions.
export const dayCopy = decisionSchema.extend({
  decision: z.literal("conditional"),
  options: z
    .array(
      decisionSchema.shape.options.element.omit({ timing: true }).extend({
        useDay: z.int().positive().describe("采用排程中同一位置的一整天，所有日期依次对应"),
      }),
    )
    .min(1),
});
export type DayCopy = z.infer<typeof dayCopy>;
export function joinDays(copy: DayCopy, days: Timing[]): Decision {
  const matched =
    copy.options.length === days.length &&
    copy.options.every((o, i) => o.useDay === i + 1 && days[i]?.day === o.useDay);
  return {
    ...copy,
    options: copy.options.map(({ useDay, ...o }, i) => (matched ? { ...o, timing: days[i]! } : o)),
  };
}

// A clock check has no authority over factual or editorial acceptance.
// Returning all conflicts allows the author to replace a bad schedule before
// writing the document. A trial that fails cannot prove the trip impossible.
export function projectDays(brief: Brief, days: Timing[]) {
  const count = brief.dayCount ?? brief.dates.length;
  const issues: string[] = [];
  if (brief.mode !== "day" || days.length !== count || days.some((d, i) => d.day !== i + 1)) {
    return {
      days,
      lines: [] as string[][],
      movement: [] as string[],
      issues: ["需要从第一天开始逐日列齐行程，不能合并或跳过日期。"],
    };
  }
  const lines = days.map((t, i) => {
    const next = days[i + 1];
    const result = evaluateTiming(brief, t, next?.start ?? next?.trialStart, !!next?.trialStart);
    const label = "第 " + t.day + " 天 ";
    issues.push(...result.issues.map((x) => label + x));
    if (result.metrics.status === "impossible")
      issues.push(label + "试算已冲突，须重排。单次试算不能证明行程不可行。");
    if (!t.gate || !(t.trialStart || t.start) || t.steps.some((s) => !s.category))
      issues.push(label + "补齐起步时刻、每一步分类和采用条件。");
    return result.lines;
  });
  const movement = tripMovement(brief, {
    decision: "conditional",
    title: "",
    conclusion: "",
    next: "",
    options: days.map((timing) => ({ name: "", tradeoff: "", condition: "", facts: [], timing })),
  });
  return { days, lines, movement, issues };
}
