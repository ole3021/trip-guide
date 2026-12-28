import library, { type Gcoord } from "gcoord";
import { z } from "@intloom/loom-sdk/zod";
import { publicSource, safeText } from "./research.ts";

const label = z
  .string()
  .trim()
  .min(2)
  .max(160)
  .regex(/^[^<>\r\n\[\]\\]+$/u)
  .refine(safeText);
const coordinate = z.strictObject({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  // Some OSM object IDs have the same digit pattern as a phone number.
  url: z
    .httpUrl()
    .refine(
      (url) =>
        /^https:\/\/www\.openstreetmap\.org\/(?:node|way|relation)\/[1-9]\d{0,13}$/u.test(url) ||
        publicSource(url),
    ),
  license: label,
  attribution: label,
  retrievedAt: z.iso.datetime({ offset: true }).optional(),
});

const chinaCoordinate = coordinate.extend({
  derived: z
    .strictObject({ from: z.literal("WGS84"), method: z.literal("gcoord@1.0.8") })
    .optional(),
});
const positions = z.union([
  z.strictObject({ WGS84: coordinate, GCJ02: chinaCoordinate.optional() }),
  z.strictObject({ GCJ02: coordinate }),
]);

const entry = z.strictObject({
  name: label,
  aliases: z.array(label).optional(),
  district: label.optional(),
  houseNumber: z
    .string()
    .regex(/^\d{1,6}$/u)
    .optional(),
  kind: z.enum(["landmark", "intersection", "address", "road"]),
  WGS84: coordinate.optional(),
  GCJ02: coordinate.optional(),
});
const file = z.strictObject({
  city: label,
  region: z.enum(["mainland", "other"]),
  points: z.array(z.unknown()),
});

export const pointSchema = z
  .strictObject({
    landmark: label,
    precision: z.literal("area"),
    preferredSystem: z.enum(["GCJ02", "WGS84"]),
    coordinates: positions,
  })
  .refine(({ preferredSystem, coordinates }) =>
    plausible(coordinates, preferredSystem === "GCJ02"),
  );
export type Point = z.infer<typeof pointSchema>;
type Row = z.infer<typeof entry>;
export type Gazetteer = { city: string; region: "mainland" | "other"; points: Row[] };

type Pair = { lat: number; lon: number };
export function distance(a: Pair, b: Pair) {
  const dy = a.lat - b.lat;
  const dx = (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180);
  return 111_000 * Math.hypot(dx, dy);
}

function converted(w: Pair): Pair {
  // The package declares its ES default in a CommonJS .d.ts.
  const gcoord = library as unknown as Gcoord;
  const [lon, lat] = gcoord.transform<[number, number]>([w.lon, w.lat], gcoord.WGS84, gcoord.GCJ02);
  return { lon: Number(lon.toFixed(7)), lat: Number(lat.toFixed(7)) };
}

// Broad bounds only reject implausible data. They never decide which region applies.
function plausible(
  { WGS84: w, GCJ02: g }: { WGS84?: Pair | undefined; GCJ02?: Pair | undefined },
  mainland: boolean,
) {
  if (!w && !g) return false;
  for (const pair of [w, g]) {
    if (!pair) continue;
    const { lat, lon } = pair;
    if (!lat && !lon) return false;
    if ((mainland || pair === g) && (lat < 3 || lat > 54 || lon < 73 || lon > 136)) return false;
  }
  if (!w || !g) return true;
  const gap = distance(w, g);
  return gap > 0 && gap < 1500 && (!mainland || distance(converted(w), g) <= 250);
}

export function mapPoint(
  landmark: string,
  region: Gazetteer["region"],
  source: Pick<Row, "WGS84" | "GCJ02">,
): Point | undefined {
  const { WGS84, GCJ02 } = source;
  const mainland = region === "mainland";
  if (!plausible(source, mainland)) return;
  let china: z.infer<typeof chinaCoordinate> | undefined = GCJ02;
  if (mainland && WGS84 && !china) {
    const { lon, lat } = converted(WGS84);
    if (lon !== WGS84.lon || lat !== WGS84.lat)
      china = { ...WGS84, lon, lat, derived: { from: "WGS84", method: "gcoord@1.0.8" } };
  }
  return {
    landmark,
    precision: "area",
    preferredSystem: mainland ? "GCJ02" : "WGS84",
    coordinates: WGS84 ? { WGS84, ...(china ? { GCJ02: china } : {}) } : { GCJ02: GCJ02! },
  };
}

export function readGazetteer(text: string): Gazetteer | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return;
  }
  const parsed = file.safeParse(raw);
  if (!parsed.success) return;
  const { city, region } = parsed.data;
  const points: Row[] = [];
  for (const value of parsed.data.points) {
    const row = entry.safeParse(value);
    if (!row.success) continue;
    if (!plausible(row.data, region === "mainland")) continue;
    points.push(row.data);
  }
  return { city, region, points };
}

const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
const cityName = (s: string) => normalize(s).replace(/(?<=\p{Script=Han})市$/u, "");
// A site qualifier distinguishes branches of the same name in one city.
export function dropsQualifier(name: string, key: string) {
  const full = normalize(name);
  const candidate = normalize(key);
  return (
    full !== candidate &&
    full.includes(candidate) &&
    /\([^()]+\)/u.test(full.replace(candidate, ""))
  );
}

type Place = { name: string; area: string; location: string; city?: string | undefined };

export function resolvePlace(place: Place, city: string, gazetteer?: Gazetteer): Point | undefined {
  if (!gazetteer || cityName(place.city ?? city) !== cityName(gazetteer.city)) return;
  const name = normalize(place.name);
  const location = normalize(place.location).replace(/交会处|交汇处|交叉处/gu, "交叉口");
  const area = normalize(place.area);
  const district = area.match(/^[\p{Script=Han}]{1,6}?[区县]/u)?.[0];
  const parts = name.split(/[·、与]/u);
  const address = location.replace(/ /gu, "");
  const number = address.match(/^[^，。；、,\d]{1,40}?(\d{1,6})(?:[-–—~至](\d{1,6}))?号/u);
  const first = Number(number?.[1]);
  const last = Number(number?.[2] ?? number?.[1]);
  const boundary = /(?:^|[，。；、, ]|从|在|到|至|区|县|市)$/u;
  let best = 0;
  let match: Row | undefined;
  for (const row of gazetteer.points) {
    if (district && row.district && !area.includes(normalize(row.district))) continue;
    // A conflicting number rules out every alias, including names embedded in directions.
    if (
      number &&
      row.houseNumber &&
      (Number(row.houseNumber) < first || Number(row.houseNumber) > last)
    )
      continue;
    for (const alias of [row.name, ...(row.aliases ?? [])]) {
      const key = normalize(alias);
      let score = 0;
      if (row.kind === "intersection") {
        if (!location.includes("交叉口")) continue;
        const roads = key.replace(/交叉口$/u, "").split("与");
        if (
          roads.length === 2 &&
          [roads, [roads[1], roads[0]]].some(([a, b]) => {
            const start = location.indexOf(a + "与" + b + "交叉口");
            return start >= 0 && boundary.test(location.slice(0, start));
          })
        )
          score = 6;
      } else if (row.kind === "address") {
        const start = address.indexOf(key.replace(/ /gu, ""));
        if (
          start >= 0 &&
          boundary.test(address.slice(0, start)) &&
          !/^[0-9]/u.test(address.slice(start + key.replace(/ /gu, "").length))
        )
          score = 6;
      } else if (name === key) {
        if (row.kind === "road") score = location.includes("交叉口") ? 0 : 1;
        else if (number && row.houseNumber) score = 6;
        else score = 5;
      } else if (row.kind === "landmark" && key.length >= 3) {
        if (dropsQualifier(name, key)) continue;
        if (parts.includes(key)) {
          if (number && !row.houseNumber) continue;
          const base = key.replace(/(?:广场|大楼|公园|街区)$/u, "");
          score = base.length >= 3 && location.includes(base) ? 4 : 3;
        } else if (location.includes(key)) {
          const before = location.slice(0, location.indexOf(key));
          const after = location.slice(before.length + key.length);
          if (
            /(?:^|[，。；、, ]|从|到|至|找|以|沿|在|地标是|\d+号)$/u.test(before) &&
            /^(?:$|[，。；、, ]|附近|一带|楼下|旁|门口|周边|入口|方向|为|前|\d+[楼层]|[东西南北]端)/u.test(
              after,
            )
          )
            score = 2;
        }
      }
      if (!score || score < best) continue;
      if (score === best && match && row !== match) {
        // Several mapped segments may describe the same bridge or crossing.
        // Keep one observed row intact, without averaging or combining data.
        const system = match.WGS84 ? "WGS84" : "GCJ02";
        const a = match[system],
          b = row[system];
        if (match.name !== row.name || !a || !b || distance(a, b) > 40) match = undefined;
      } else if (score > best) match = row;
      best = score;
    }
  }
  if (match) return mapPoint(match.name, gazetteer.region, match);
}

export function matchCity(
  places: (Place & { id: string })[],
  overview: string,
  catalog: Gazetteer,
) {
  const city = catalog.city;
  const fallback =
    overview.toLowerCase().startsWith(city.toLowerCase()) &&
    !/^[a-z]/iu.test(overview.slice(city.length))
      ? city
      : "";
  const points: Record<string, Point> = {};
  for (const place of places) {
    const point = resolvePlace(place, fallback, catalog);
    if (point) points[place.id] = point;
  }
  return points;
}
