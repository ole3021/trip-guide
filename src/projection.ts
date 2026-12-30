import type { Guide, Review } from "./contract.ts";
import { bookingParty } from "./commitments.ts";
import { closingEntry, statedHours } from "./evidence.ts";
import { routeAdvice, routeFacts, routeSourceIds } from "./route.ts";
import { readerFindings } from "./reader.ts";
import type { RouteTotals } from "./schedule.ts";

export function visitIdea(idea: string, reservedEvidence?: string) {
  const party = reservedEvidence && bookingParty(reservedEvidence);
  return party ? "预约范围为" + party + "。" + idea : idea;
}

export function projectGuide(review: Review): Omit<Guide, "version"> {
  return review.draft.routes?.length ? checkedProjection(review).guide : baseGuide(review);
}

export function checkedProjection(review: Review, totals?: RouteTotals[]) {
  const guide = baseGuide(review);
  const { draft, brief } = review;
  const routes = draft.routes;
  const findings = readerFindings(
    guide,
    brief.limits,
    totals,
    routes,
    routes?.length
      ? (budgets) => {
          for (const g of guide.groups) {
            const route = routes.find((r) => r.groupId === g.id);
            if (route) g.advice += "\n" + routeAdvice(route, draft, budgets.get(g.id));
          }
        }
      : undefined,
  );
  return { guide, findings };
}

function baseGuide(review: Review): Omit<Guide, "version"> {
  const { brief, research, draft } = review;
  const { routes, ...content } = draft;
  const traffic = routeFacts(draft);
  const refs = new Set(draft.activities.flatMap((a) => a.facts.map((f) => f.sourceId)));
  for (const a of draft.arrangements) if (a.announcement) refs.add(a.announcement.sourceId);
  for (const id of routeSourceIds(draft)) refs.add(id);
  return {
    schemaVersion: 3,
    example: false,
    mode: brief.mode,
    ...(brief.dayCount !== undefined ? { dayCount: brief.dayCount } : {}),
    availability: "unknown" as const,
    ...content,
    places: draft.places.map(({ id, name, city, area, location }) => {
      const place = { id, name, ...(city ? { city } : {}), area, location };
      const point = Object.hasOwn(review.points ?? {}, id) ? review.points![id] : undefined;
      return point ? { ...place, point } : place;
    }),
    groups: draft.groups.map((g) => ({
      ...g,
      unordered: brief.mode === "free" || !!g.unordered,
    })),
    activities: draft.activities.map((a) => ({
      ...a,
      facts: a.facts
        .map(({ quote, ...fact }) => {
          if (fact.kind !== "standing") return fact;
          const lastAdmission = fact.lastAdmission ?? closingEntry(quote);
          const hours = fact.hours ?? statedHours(quote);
          return { ...fact, ...(lastAdmission && { lastAdmission }), ...(hours && { hours }) };
        })
        .concat(traffic.get(a.id) ?? []),
    })),
    arrangements: draft.arrangements.map(({ fixedId, announcement, optional, ...a }) => {
      const req = brief.fixed.find((item) => item.id === fixedId);
      return {
        ...a,
        idea: visitIdea(a.idea, req?.reserved ? req.evidence : undefined),
        ...(req?.entryTime ? { entryTime: req.entryTime } : {}),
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
                basis: "user" as const,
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
