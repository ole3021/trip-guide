import { planningDecisionSchema, planningStep } from "./planning-steps.ts";
import { z } from "@intloom/loom-sdk/zod";
import {
  decisionSchema,
  draftSchema,
  planningDraftSchema,
  type EditorialReview,
} from "./contract.ts";

type Document = EditorialReview["draft"];
const strictPlaces = z.array(draftSchema.shape.places.element.strict());
const revisedDraft = planningDraftSchema.pipe(draftSchema);

export const changesSchema = z.strictObject({
  changes: z
    .array(
      z.union([
        z.strictObject({ path: z.string(), value: z.json() }),
        z.strictObject({
          path: z.string().regex(/^\/options\/(?:0|[1-9]\d*)\/timing\/steps$/),
          splices: z
            .array(
              z.strictObject({
                at: z.int().min(0).max(64),
                remove: z.int().min(0).max(64),
                insert: z.array(planningStep).max(64),
              }),
            )
            .min(1)
            .max(64),
        }),
      ]),
    )
    .max(64),
});
export type Revision = z.infer<typeof changesSchema> | { draft: Document };

// Only existing fields or an optional service clock on an existing step. No escaping is needed
// for its field names. Reject duplicate and overlapping writes in either order
// so each pointer addresses the original document, never another replacement.
export function applyRevision(original: Document, revision: Revision): Document | undefined {
  if ("draft" in revision) {
    const schema = "decision" in revision.draft ? decisionSchema : draftSchema;
    return schema.safeParse(revision.draft).data;
  }
  const candidate = structuredClone(original);
  const paths: string[] = [];
  for (const change of revision.changes) {
    const { path } = change;
    if (
      !/^(?:\/(?:[a-zA-Z][a-zA-Z0-9]*|0|[1-9]\d*))+$/u.test(path) ||
      paths.some((p) => p === path || p.startsWith(path + "/") || path.startsWith(p + "/"))
    )
      return;
    paths.push(path);
    const keys = path.slice(1).split("/");
    let node: unknown = candidate;
    for (const [i, key] of keys.entries()) {
      if (
        !node ||
        typeof node !== "object" ||
        (!Object.hasOwn(node, key) &&
          !(
            i === keys.length - 1 &&
            "value" in change &&
            /^\/options\/\d+\/timing\/steps\/\d+\/(?:finishBy|startBy|notBefore)$/u.test(path)
          )) ||
        (Array.isArray(node) && !/^\d+$/u.test(key))
      )
        return;
      const parent = node as Record<string, unknown>;
      if (i < keys.length - 1) node = parent[key];
      else if ("value" in change) parent[key] = change.value;
      else {
        const steps = parent[key];
        if (!Array.isArray(steps)) return;
        // Every edit names an original position. Apply backwards so that
        // insertion or removal cannot redirect an unrelated correction.
        let boundary = steps.length + 1;
        for (const { at, remove, insert } of [...change.splices].sort((a, b) => b.at - a.at)) {
          if (at >= boundary || at + remove > Math.min(steps.length, boundary)) return;
          steps.splice(at, remove, ...insert);
          boundary = at;
        }
      }
    }
  }
  if ("decision" in candidate) return planningDecisionSchema.safeParse(candidate).data;
  // Normal planning may discard a model's extra coordinates. A replacement
  // must instead match the existing place contract exactly.
  if (!strictPlaces.safeParse(candidate.places).success) return;
  return revisedDraft.safeParse(candidate).data;
}

// A final wording correction can only replace the exact flagged strings.
// Never ask for new evidence, edits to numeric budgets or a full document.
export function wordingOnly(revision: Revision, paths: readonly string[]) {
  if ("draft" in revision || !paths.length || revision.changes.length !== paths.length)
    return false;
  const pending = new Set(paths);
  return (
    revision.changes.every(
      (c) => "value" in c && typeof c.value === "string" && pending.delete(c.path),
    ) && pending.size === 0
  );
}
