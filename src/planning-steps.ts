import { z } from "@intloom/loom-sdk/zod";
import { decisionSchema, timingSchema, type Decision } from "./contract.ts";

// A shorthand for authoring estimates only. Named service times, bookings,
// measured or quoted durations, on-site scopes and solar gates require the
// full object. Review, repair, evidence checks and rendering see one format.
const step = timingSchema.shape.steps.element;
const { category, label, minMinutes, maxMinutes, anchor } = step.shape;
const fields = [category.unwrap(), label, minMinutes, maxMinutes] as const;
const budget = z
  .union([z.tuple(fields), z.tuple([...fields, anchor.unwrap()])])
  .describe(
    "自拟试算段简写 [类别,动作及地点,最少分钟,最多分钟或null,可选事件名]，引用、门槛或其他字段须用完整对象",
  )
  .transform(([category, label, minMinutes, maxMinutes, anchor]) => ({
    category,
    label,
    minMinutes,
    maxMinutes,
    basis: maxMinutes === null ? ("unknown" as const) : ("estimate" as const),
    ...(anchor && { anchor }),
  }));

export const planningStep = z.union([step, budget]);
export const planningTiming = timingSchema.extend({
  steps: z.array(planningStep).min(1).max(64),
});
export const planningDecisionSchema = decisionSchema
  .extend({
    options: z
      .array(decisionSchema.shape.options.element.extend({ timing: planningTiming.optional() }))
      .min(1),
  })
  .pipe(decisionSchema)
  .transform((value): Decision => value);
