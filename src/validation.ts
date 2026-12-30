import { code, type CodeContext } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import type { EditorialReview } from "./contract.ts";
import type { DecisionMetrics } from "./decision-timing.ts";
import { safeText } from "./public.ts";
import { documentFindings } from "./validate.ts";

const reportSchema = z.strictObject({
  ok: z.boolean(),
  totals: z.array(
    z.strictObject({
      groupId: z.string(),
      durationMinutes: z.number(),
      walkingMinutes: z.number(),
      transferMinutes: z.number(),
      minDurationMinutes: z.number().exactOptional(),
      onsiteMinutes: z.number().exactOptional(),
      reducedMinutes: z.number().exactOptional(),
    }),
  ),
  timelines: z
    .array(
      z.strictObject({
        option: z.number(),
        day: z.number(),
        status: z.enum(["impossible", "conditional", "estimated"]),
        lower: z.number(),
        upper: z.number().nullable(),
        shortfall: z.number().nullable(),
      }),
    )
    .exactOptional(),
  issues: z.array(
    z.strictObject({
      rule: z.string(),
      objects: z.array(z.string()),
      reason: z.string(),
      facts: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    }),
  ),
});
export type ValidationReport = z.infer<typeof reportSchema>;

export function validationReport(review: EditorialReview): ValidationReport {
  const totals: ValidationReport["totals"] = [];
  const timelines: DecisionMetrics[] = [];
  const findings = documentFindings(review, totals, timelines);
  const unique = new Map(findings.map((issue) => [JSON.stringify(issue), issue]));
  const report = {
    ok: !unique.size,
    issues: [...unique.values()],
    totals,
    ...(timelines.length ? { timelines } : {}),
  };
  // Even a syntactically valid object ID may contain a credential.
  if (!safeText(JSON.stringify(report)))
    return {
      ok: false,
      totals: [],
      issues: [
        {
          rule: "public_text",
          reason: "请移除私人标识、链接或凭证。",
          objects: ["document"],
          facts: {},
        },
      ],
    };
  return report;
}

// Structural errors may invalidate the independent reviewer's object graph.
// Time conflicts still allow a review but always block delivery.
export function canReview(report: { readonly issues: readonly { readonly rule: string }[] }) {
  return report.issues.every(({ rule }) => rule.startsWith("schedule_"));
}

const key = "trip-validation";

// The Workflow checks the exact candidate before every review, even if the
// model skips the tool. Only that report crosses the tool boundary.
export async function prepareValidation(
  review: EditorialReview,
  context: Pick<CodeContext, "storage">,
): Promise<ValidationReport> {
  const report = validationReport(review);
  await context.storage.set(key, report, { scope: "run" });
  return report;
}

export const validateTrip = code({
  name: "validateTrip",
  description:
    "核对当前送审稿的时间、转场、步行、引用和交付约束。只检查当前稿，无需提交行程。totals 按有序分组汇总首选。完整路线的 durationMinutes 取各段上限，含往返、缓冲和空档，另列估算下限、现场时长和可用的删减方案总时长。timelines 按建议项列用时上下限和超出分钟，null 表示无上限或无已知缺口。impossible 只表示该组输入下冲突。数字时刻从当日零点起算，单位分钟。仍须独立审查原意和证据含义。",
  inputSchema: z.strictObject({}),
  outputSchema: reportSchema,
  async fn(_, context) {
    const report = await context.storage.get(key, { scope: "run" });
    return reportSchema.parse(report);
  },
});
