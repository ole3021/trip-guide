import type { EditorialReview, Page } from "./contract.ts";

// The author can select an excerpt by its two ends instead of retyping
// a whole table. Never guess between matches or splice disjoint passages.
export function sourceSpan(body: string, locator: string): string | undefined {
  if (!locator.startsWith("@span(") || !locator.endsWith(")")) return;
  const inner = locator.slice(6, -1);
  const parts = inner.split("|||").map((s) => s.trim());
  if (parts.length !== 2 || inner.includes("@span(") || parts.some((s) => s.length < 6)) return;
  const [first, last] = parts as [string, string];
  const start = body.indexOf(first);
  const end = body.indexOf(last);
  if (
    start < 0 ||
    end < start + first.length ||
    body.lastIndexOf(first) !== start ||
    body.lastIndexOf(last) !== end ||
    end + last.length - start > 350
  )
    return;
  return body.slice(start, end + last.length);
}

// Resolve only citations against their own source and the current author's
// receipts. User quotes, reader copy and reviewer excerpts are separate data.
export function resolveSpans(
  original: EditorialReview["draft"],
  pages: readonly Page[],
  read: readonly string[],
) {
  const draft = structuredClone(original);
  const sources = new Map(pages.filter((p) => read.includes(p.id)).map((p) => [p.id, p.text]));
  const invalid = new Set<string>();
  function resolve(item: { quote: string }, id: string) {
    if (!item.quote.startsWith("@span(")) return;
    const excerpt = sourceSpan(sources.get(id) ?? "", item.quote);
    if (excerpt) item.quote = excerpt;
    else invalid.add(id);
  }
  if ("decision" in draft) {
    for (const option of draft.options)
      for (const fact of option.facts) resolve(fact, fact.sourceId);
  } else {
    for (const activity of draft.activities)
      for (const fact of activity.facts) resolve(fact, fact.sourceId);
    for (const route of draft.routes ?? [])
      for (const leg of route.legs) if (leg.fact) resolve(leg.fact, leg.fact.sourceId);
    for (const { announcement } of draft.arrangements) {
      if (!announcement) continue;
      resolve(announcement, announcement.sourceId);
      for (const detail of announcement.details) resolve(detail, announcement.sourceId);
    }
  }
  return { draft, invalid: [...invalid] };
}
