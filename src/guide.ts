import type { Feature, Guide } from "./contract.ts";

export { featureLabels, guideSchema, type Feature, type Guide } from "./contract.ts";

// forId queries the original links even after a removal. Only the flags follow reader edits.
export function choicesFor(
  guide: Guide,
  group: Guide["groups"][number],
  {
    forId,
    feature,
    selected = group.selected,
  }: {
    forId?: string;
    feature?: Feature;
    selected?: readonly string[];
  } = {},
) {
  if (forId !== undefined && !group.selected.includes(forId)) return [];
  const ids =
    forId === undefined
      ? group.pool
      : (guide.arrangements.find((a) => a.id === forId)?.alternatives ?? []);
  return ids
    .filter((id) => {
      if (!feature) return true;
      const item = guide.arrangements.find((a) => a.id === id)!;
      return guide.activities.find((a) => a.id === item.activityId)!.features.includes(feature);
    })
    .map((id) => ({ id, selected: selected.includes(id) }));
}
