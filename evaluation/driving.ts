import { z } from "zod";

type Position = { lat: number; lon: number };
type Options = { enabled: boolean; signal: AbortSignal; request?: typeof fetch };
export type DriveEstimate = {
  legs: { meters: number; seconds: number }[];
  snapMeters: number[];
  url: string;
  retrievedAt: string;
  attribution: string;
  caveat: string;
  licenseUrl: string;
  correctionsUrl: string;
  providerUrl: string;
};

// https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server
// Low-volume, non-commercial use. One ordered request, no automatic retries.
// Independent evaluation only. The caller must use confirmed public WGS84
// points, respect the 1 request per second limit across processes, and include
// the attribution and links in any reports. The service logs route requests.
// https://routing.openstreetmap.de/about.html
const nextCall = new WeakMap<typeof fetch, number>();
const maxSnap = 500;
const maxBytes = 16384;
const lat = z.number().min(-90).max(90);
const lon = z.number().min(-180).max(180);
const position = z.object({ lat, lon }).refine((p) => p.lat !== 0 || p.lon !== 0);
const travel = z.object({
  distance: z.number().positive().max(40_000_000),
  duration: z
    .number()
    .positive()
    .max(30 * 86400),
});
const route = z.object({
  code: z.literal("Ok"),
  waypoints: z.array(
    z.object({
      distance: z.number().min(0).max(maxSnap),
      location: z.tuple([lon, lat]),
    }),
  ),
  routes: z.tuple([travel.extend({ legs: z.array(travel) })]),
});

// Check snapped endpoints independently, including paths across the antimeridian.
function meters(a: Position, b: Position) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lon - b.lon) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

async function readRoute(response: Response, url: string) {
  if (
    response.status !== 200 ||
    response.redirected ||
    (response.url && response.url !== url) ||
    !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "") ||
    Number(response.headers.get("content-length")) > maxBytes
  ) {
    await response.body?.cancel();
    return;
  }
  if (!response.body) return;
  // An absent or compressed Content-Length does not bound the decoded stream.
  let length = 0;
  const bytes = new Uint8Array(maxBytes);
  for await (const chunk of response.body) {
    if (length + chunk.length > maxBytes) return;
    bytes.set(chunk, length);
    length += chunk.length;
  }
  return route.parse(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length))),
  );
}

/** Only pass resolved public nodes. A map estimate cannot establish parking, entry or live traffic. */
export async function driveEstimate(
  points: readonly Position[],
  { enabled, signal, request = fetch }: Options,
): Promise<DriveEstimate | undefined> {
  signal.throwIfAborted();
  if (enabled !== true || !Array.isArray(points) || points.length < 2 || points.length > 8) return;
  const input = z.array(position).safeParse(points);
  if (!input.success) return;
  const coords = input.data.map(({ lat, lon }) => lon.toFixed(5) + "," + lat.toFixed(5));
  if (coords.some((p, i) => p === coords[i - 1])) return;
  const url =
    "https://router.project-osrm.org/route/v1/driving/" +
    coords.join(";") +
    "?overview=false&steps=false&generate_hints=false&radiuses=" +
    coords.map(() => maxSnap).join(";");
  const now = Date.now();
  if (now < (nextCall.get(request) ?? 0)) return;
  nextCall.set(request, now + 1100);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(5500)]);
  try {
    const response = await request(url, {
      signal: deadline,
      credentials: "omit",
      redirect: "error",
      headers: { "user-agent": "TripGuide/0.1.0 (https://github.com/ole3021/trip-guide)" },
    });
    const result = await readRoute(response, url);
    deadline.throwIfAborted();
    if (!result || result.waypoints.length !== coords.length) return;
    const [trip] = result.routes;
    if (trip.legs.length !== coords.length - 1) return;
    const snapped = result.waypoints.map(({ location: [lon, lat] }) => ({ lon, lat }));
    const snapMeters = snapped.map((point, i) => meters(input.data[i]!, point));
    if (
      snapMeters.some(
        (gap, i) => gap > maxSnap || Math.abs(gap - result.waypoints[i]!.distance) > 6,
      )
    )
      return;
    for (const [i, leg] of trip.legs.entries()) {
      const direct = meters(snapped[i]!, snapped[i + 1]!);
      if (direct < 1 || leg.distance + 5 < direct * 0.98 || leg.distance / leg.duration > 70)
        return;
    }
    // OSRM rounds individual legs and the entire route independently.
    for (const key of ["distance", "duration"] as const) {
      if (Math.abs(trip.legs.reduce((sum, leg) => sum + leg[key], 0) - trip[key]) > 1) return;
    }
    return {
      legs: trip.legs.map((leg) => ({
        meters: Math.ceil(leg.distance),
        seconds: Math.ceil(leg.duration),
      })),
      snapMeters: snapMeters.map(Math.ceil),
      url,
      retrievedAt: new Date().toISOString(),
      attribution: "OSRM · © OpenStreetMap contributors (ODbL)",
      caveat:
        "公开坐标附近路网的自驾估算。未计实时交通、临时管制、餐休及停车接驳。出发前按实际取还车点复查导航。",
      licenseUrl: "https://www.openstreetmap.org/copyright",
      correctionsUrl: "https://www.openstreetmap.org/fixthemap",
      providerUrl: "https://project-osrm.org/",
    };
  } catch {
    signal.throwIfAborted();
    return;
  }
}
