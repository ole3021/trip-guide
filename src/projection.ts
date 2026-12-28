import type { Guide, Review } from "./contract.ts";
import { bookingParty } from "./commitments.ts";
import { closingEntry, statedHours } from "./evidence.ts";

export function projectGuide(review: Review, example = false): Omit<Guide, "version"> {
  const { brief, research, draft } = review;
  const refs = new Set(draft.activities.flatMap((a) => a.facts.map((f) => f.sourceId)));
  for (const a of draft.arrangements) if (a.announcement) refs.add(a.announcement.sourceId);
  return {
    schemaVersion: 3,
    example,
    mode: brief.mode,
    ...(brief.dayCount !== undefined ? { dayCount: brief.dayCount } : {}),
    availability: "unknown" as const,
    ...draft,
    places: draft.places.map(({ id, name, city, area, location }) => {
      const place = { id, name, ...(city ? { city } : {}), area, location };
      const point = Object.hasOwn(review.points ?? {}, id) ? review.points![id] : undefined;
      return point ? { ...place, point } : place;
    }),
    groups: draft.groups.map((g) => ({ ...g, unordered: brief.mode === "free" || !!g.unordered })),
    activities: draft.activities.map((a) => ({
      ...a,
      facts: a.facts.map(({ quote, ...fact }) => {
        if (fact.kind !== "standing") return fact;
        const lastAdmission = fact.lastAdmission ?? closingEntry(quote);
        const hours = fact.hours ?? statedHours(quote);
        return { ...fact, ...(lastAdmission && { lastAdmission }), ...(hours && { hours }) };
      }),
    })),
    arrangements: draft.arrangements.map(({ fixedId, announcement, pending, ...a }) => {
      const req = brief.fixed.find((item) => item.id === fixedId);
      const party = req?.reserved && bookingParty(req.evidence);
      const retained =
        (party ? "预约范围为" + party + "。" : "") +
        (req?.entryTime ? "保留入场时刻 " + req.entryTime + "。" : "");
      return {
        ...a,
        ...(retained ? { idea: retained + a.idea } : {}),
        ...(req?.entryTime ? { entryTime: req.entryTime } : {}),
        ...(pending ? { pending, idea: "确认后再考虑 · " + pending + "　" + a.idea } : {}),
        ...(announcement
          ? {
              announcement: {
                sourceId: announcement.sourceId,
                first: announcement.first,
                last: announcement.last,
                details: announcement.details.map(({ claim }) => ({ claim })),
                caveat: announcement.caveat,
              },
            }
          : {}),
        retained: Boolean(req),
        ...(!req?.reserved && req?.window ? { fixedWindow: req.window } : {}),
        ...(req?.reserved
          ? {
              booking: {
                basis: example ? ("simulated" as const) : ("user" as const),
                ...(req.window ? { window: req.window } : {}),
              },
            }
          : {}),
      };
    }),
    sources: research.pages
      .filter((p) => refs.has(p.id))
      .map(({ id, url, retrievedAt, truncated }) => ({ id, url, retrievedAt, truncated })),
    gaps: research.gaps,
  };
}
