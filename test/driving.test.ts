import assert from "node:assert/strict";
import test from "node:test";
import { driveEstimate } from "../evaluation/driving.ts";

const options = { enabled: true, signal: new AbortController().signal };
const a = { lat: 40.00000001, lon: 10.00000001 };
const b = { lat: 40.1, lon: 10 };
const loop = [a, b, a];
function reply() {
  return {
    code: "Ok",
    waypoints: loop.map((p) => ({
      distance: 11.1,
      location: [10, p.lat + 0.0001],
      name: "untrusted road name",
    })),
    routes: [
      {
        distance: 25400.4,
        duration: 1701.3,
        legs: [
          { distance: 12000.1, duration: 800.2 },
          { distance: 13400.3, duration: 901.1 },
        ],
      },
    ],
  };
}

test("one driving query preserves direction and sends only rounded public positions", async () => {
  const calls: [string, RequestInit | undefined][] = [];
  const withLabels = [{ ...a, label: "omit" }, b, a];
  const trip = await driveEstimate(withLabels, {
    ...options,
    request: async (url, init) => {
      calls.push([String(url), init]);
      return Response.json(reply());
    },
  });
  assert.ok(trip);
  assert.equal(calls.length, 1);
  const [url, init] = calls[0]!;
  assert.equal(
    url,
    "https://router.project-osrm.org/route/v1/driving/10.00000,40.00000;10.00000,40.10000;10.00000,40.00000?overview=false&steps=false&generate_hints=false&radiuses=500;500;500",
  );
  assert.equal(trip.url, url);
  assert.equal(init?.redirect, "error");
  assert.equal(init?.credentials, "omit");
  assert.match(new Headers(init?.headers).get("user-agent")!, /TripGuide/);
  assert.ok(init?.signal && init.signal !== options.signal);
  assert.deepEqual(trip.legs, [
    { meters: 12001, seconds: 801 },
    { meters: 13401, seconds: 902 },
  ]);
  assert.deepEqual(trip.snapMeters, [12, 12, 12]);
  assert.ok(Number.isFinite(Date.parse(trip.retrievedAt)));
  assert.match(trip.attribution, /OSRM .*© OpenStreetMap contributors .*ODbL/);
  assert.match(trip.caveat, /未计实时交通/);
  assert.equal(trip.licenseUrl, "https://www.openstreetmap.org/copyright");
  assert.equal(trip.correctionsUrl, "https://www.openstreetmap.org/fixthemap");
  assert.equal(trip.providerUrl, "https://project-osrm.org/");
  assert.ok(!JSON.stringify(trip).includes("untrusted"));
});

test("no requests without opt-in or for invalid, oversized or collapsed routes", async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    return Response.json(reply());
  };
  assert.equal(await driveEstimate(loop, { ...options, request, enabled: false }), undefined);
  for (const bad of [
    [],
    [a],
    [...loop, ...loop, ...loop],
    [a, b, b],
    [a, { lat: 40, lon: 10 }],
    [a, { lat: Infinity, lon: 0 }],
    [a, { lat: 91, lon: 0 }],
    [a, { lat: 0, lon: -181 }],
    [a, { lat: 0, lon: 0 }],
    [a, { lat: 0, lon: NaN }],
  ]) {
    assert.equal(await driveEstimate(bad, { ...options, request }), undefined);
  }
  assert.equal(calls, 0);
});

test("rejects changed endpoints, implausible speeds, inconsistent totals and partial replies", async () => {
  for (const edit of [
    (v) => (v.code = "NoRoute"),
    (v) => v.routes.push(v.routes[0]!),
    (v) => v.waypoints.pop(),
    (v) => v.routes[0]!.legs.pop(),
    (v) => (v.waypoints[0]!.location = [10, 95]),
    (v) => (v.waypoints[0]!.location = [10, 40.1]),
    (v) => (v.waypoints[0]!.distance = 501),
    (v) => (v.waypoints[1]!.distance = 0),
    (v) => (v.routes[0]!.duration += 5),
    (v) => (v.routes[0]!.distance += 100),
    (v) => (v.routes[0]!.legs[0]!.duration = -1),
    (v) => {
      v.routes[0]!.legs[0]!.distance = 10;
      v.routes[0]!.distance = 13410.3;
    },
    (v) => {
      v.routes[0]!.legs[0]!.duration = 1;
      v.routes[0]!.duration = 902.1;
    },
  ] satisfies ((v: ReturnType<typeof reply>) => unknown)[]) {
    const body = reply();
    edit(body);
    assert.equal(
      await driveEstimate(loop, { ...options, request: async () => Response.json(body) }),
      undefined,
    );
  }
});

test("keeps close points on opposite sides of the antimeridian local", async () => {
  const points = [
    { lat: 10, lon: 179.95 },
    { lat: 10, lon: -179.95 },
  ];
  const result = await driveEstimate(points, {
    ...options,
    request: async () =>
      Response.json({
        code: "Ok",
        waypoints: points.map(({ lon, lat }) => ({ location: [lon, lat], distance: 0 })),
        routes: [{ distance: 12000, duration: 1200, legs: [{ distance: 12000, duration: 1200 }] }],
      }),
  });
  assert.deepEqual(result?.legs, [{ meters: 12000, seconds: 1200 }]);
});

test("limits request frequency even on failure and never retries a rejected request", async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    return new Response("rate limited", { status: 429 });
  };
  const estimates = await Promise.all([
    driveEstimate(loop, { ...options, request }),
    driveEstimate(loop, { ...options, request }),
  ]);
  assert.deepEqual(estimates, [undefined, undefined]);
  assert.equal(calls, 1);
});

test("oversize, truncated and non-JSON responses fail closed while cancellation propagates", async () => {
  for (const response of [
    Response.json(reply(), { headers: { "content-length": "50000" } }),
    Response.json({ ...reply(), noise: "a".repeat(50000) }),
    new Response("{", { headers: { "content-type": "application/json" } }),
    new Response(JSON.stringify(reply())),
    new Response(null, { status: 301 }),
  ]) {
    assert.equal(
      await driveEstimate(loop, { ...options, request: async () => response }),
      undefined,
    );
  }
  const request = async () => {
    throw new DOMException("Deadline exceeded", "TimeoutError");
  };
  assert.equal(await driveEstimate(loop, { ...options, request }), undefined);
  const controller = new AbortController();
  const run = () =>
    driveEstimate(loop, {
      enabled: true,
      signal: controller.signal,
      request: async () => {
        controller.abort(new Error("cancel travel"));
        return Response.json(reply());
      },
    });
  await assert.rejects(run(), /cancel travel/);
  await assert.rejects(run(), /cancel travel/);
});
