import { z } from "@intloom/loom-sdk/zod";
import type { Draft, Research } from "./contract.ts";
import { distance, dropsQualifier, mapPoint, type Point } from "./gazetteer.ts";
import { publicSource, safeText } from "./research.ts";

function publicName(key: string) {
  return (
    /^[\p{L}\p{M} '’·-]{2,64}$/u.test(key) &&
    safeText(key) &&
    !/(?:我家|住宅|住处|公寓|房间|电话|联系人|私人|住址|home|private|contact|address)/iu.test(key)
  );
}

const hits = z.object({
  search: z.array(
    z.object({
      id: z.string().regex(/^Q[1-9]\d*$/),
      match: z.object({ text: z.string() }),
    }),
  ),
});
const coordinates = z.object({
  rank: z.enum(["normal", "preferred", "deprecated"]),
  mainsnak: z.object({
    datavalue: z.object({
      type: z.literal("globecoordinate"),
      value: z.object({
        globe: z.string().regex(/^https?:\/\/www\.wikidata\.org\/entity\/Q2$/),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        precision: z.number().positive(),
      }),
    }),
  }),
});
const batch = z.object({
  entities: z.record(
    z.string(),
    z.object({ id: z.string(), claims: z.object({ P625: z.unknown().optional() }) }),
  ),
});
function earthPoint(entity: unknown, city = false) {
  const claims = z.array(coordinates).safeParse(entity);
  if (!claims.success) return;
  const rank = claims.data.some((c) => c.rank === "preferred") ? "preferred" : "normal";
  const candidates = claims.data.filter((c) => c.rank === rank);
  if (candidates.length !== 1) return;
  const value = candidates[0]!.mainsnak.datavalue.value;
  if (value.precision > (city ? 0.1 : 0.005)) return;
  return { lat: value.latitude, lon: value.longitude };
}

// Only names attested together in an already-read public page may leave the Run.
export async function wikidataPoints(
  places: Draft["places"],
  research: Research,
  signal: AbortSignal,
  request: (url: string, options: RequestInit) => Promise<Response> = fetch,
) {
  signal.throwIfAborted();
  const points: Record<string, Point> = {};
  if (research.unavailable || !research.pages.length) return points;
  const targets = places.flatMap(({ id, name, location, city: givenCity, reference }) => {
    if (!reference || !givenCity || !publicName(givenCity)) return [];
    const city = givenCity.replace(/(?<=\p{Script=Han}{2})市$/u, "");
    const { landmark, region } = reference;
    if (
      landmark === city ||
      dropsQualifier(name, landmark) ||
      !publicName(landmark) ||
      !(name.includes(landmark) || location.includes(landmark))
    )
      return [];
    if (
      !research.pages.some(
        (page) =>
          publicSource(page.url) && page.text.includes(landmark) && page.text.includes(city),
      )
    )
      return [];
    return [{ id, city, landmark, region }];
  });
  if (!targets.length) return points;
  const names = new Map<string, string[]>();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  async function lookup(params: Record<string, string>) {
    const query = new URLSearchParams({ ...params, format: "json" });
    const response = await request("https://www.wikidata.org/w/api.php?" + query, {
      headers: { "user-agent": "TripGuide/0.1.0 (https://github.com/ole3021/trip-guide)" },
      signal: AbortSignal.any([deadline, AbortSignal.timeout(3500)]),
      redirect: "error",
      credentials: "omit",
    });
    if (!response.ok) throw new Error("Wikidata unavailable");
    return response.json();
  }
  try {
    for (const { city, landmark } of targets) {
      for (const key of [city, landmark]) {
        if (names.has(key) || names.size >= 10) continue;
        deadline.throwIfAborted();
        const language = /\p{Script=Han}/u.test(key) ? "zh" : "en";
        const reply = hits.parse(
          await lookup({
            action: "wbsearchentities",
            language,
            uselang: language,
            search: key,
            limit: "5",
          }),
        );
        const ids = reply.search.filter(({ match }) => match.text === key).map((hit) => hit.id);
        if (key === city) {
          // A bare name can rank unrelated entities above the municipality.
          const municipal = reply.search
            .filter(({ match }) => match.text === key + "市")
            .map((hit) => hit.id);
          names.set(key, (municipal.length ? municipal : ids).slice(0, 1));
        } else names.set(key, ids);
      }
    }
    const ids = [...new Set([...names.values()].flat())].slice(0, 50);
    if (ids.length) {
      const { entities } = batch.parse(
        await lookup({
          action: "wbgetentities",
          ids: ids.join("|"),
          props: "claims",
        }),
      );
      const retrievedAt = new Date().toISOString();
      const get = (id: string, city = false) =>
        entities[id]?.id === id ? earthPoint(entities[id].claims.P625, city) : undefined;
      for (const { id, city, landmark, region } of targets) {
        const center = get(names.get(city)?.[0] ?? "", true);
        if (!center) continue;
        const matches = (names.get(landmark) ?? []).flatMap((qid) => {
          const point = get(qid);
          return point && qid !== names.get(city)?.[0] && distance(center, point) <= 40_000
            ? [{ qid, point }]
            : [];
        });
        if (matches.length !== 1) continue;
        const { qid, point } = matches[0]!;
        const result = mapPoint(landmark, region, {
          WGS84: {
            ...point,
            retrievedAt,
            url: "https://www.wikidata.org/wiki/" + qid,
            license: "CC0-1.0",
            attribution: "Wikidata contributors",
          },
        });
        if (result) points[id] = result;
      }
    }
  } catch {
    // A failed optional lookup leaves the written directions intact.
    signal.throwIfAborted();
  }
  signal.throwIfAborted();
  return points;
}
