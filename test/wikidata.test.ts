import assert from "node:assert/strict";
import test from "node:test";
import type { Draft, Research } from "../src/contract.ts";
import { wikidataPoints } from "../src/wikidata.ts";

const place: Draft["places"][number] = {
  id: "bridge",
  name: "样例大桥",
  city: "样例城",
  area: "沿河",
  location: "从样例大桥走到集合位置。",
  reference: { landmark: "样例大桥", region: "mainland" },
};
const research: Research = {
  pages: [
    {
      id: "a",
      url: "https://example.org/trip",
      truncated: false,
      retrievedAt: "2026-11-22T00:00:00Z",
      text: "样例城的样例大桥。",
    },
  ],
  gaps: [],
};
const signal = new AbortController().signal;
function entity(id: string, latitude: number, longitude: number, precision = 0.0001) {
  return {
    id,
    claims: {
      P625: [
        {
          rank: "normal",
          mainsnak: {
            datavalue: {
              type: "globecoordinate",
              value: { globe: "http://www.wikidata.org/entity/Q2", latitude, longitude, precision },
            },
          },
        },
      ],
    },
  };
}
function service(extra: unknown = entity("Q4", 40, 100)) {
  const requests: URL[] = [];
  const request = async (url: string, options: RequestInit) => {
    const u = new URL(url);
    requests.push(u);
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    const key = u.searchParams.get("search");
    if (key === "Example City") {
      return Response.json({ search: [{ id: "Q2", match: { text: key } }] });
    }
    if (key) {
      const search =
        key === place.city
          ? [
              { id: "Q1", match: { text: key } },
              { id: "Q2", match: { text: key + "市" } },
            ]
          : [
              { id: "Q3", match: { text: key } },
              { id: "Q4", match: { text: key } },
              { id: "Q5", match: { text: key + "站" } },
            ];
      return Response.json({ search });
    }
    return Response.json({
      entities: {
        Q1: entity("Q1", 40, 100),
        Q2: entity("Q2", 30, 120),
        Q3: entity("Q3", 30.01, 120),
        Q4: extra,
        Q5: entity("Q5", 30.1, 120),
      },
    });
  };
  return { requests, request };
}

test("public lookups reuse names and choose a single exact Earth landmark near the municipality", async () => {
  const { requests, request } = service();
  const result = await wikidataPoints(
    [place, { ...place, id: "second", city: "样例城市" }],
    research,
    signal,
    request,
  );
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map((r) => r.searchParams.get("search")),
    ["样例城", "样例大桥", null],
  );
  assert.ok(
    requests.every(
      (r) =>
        r.origin === "https://www.wikidata.org" && !decodeURIComponent(r.href).includes("集合"),
    ),
  );
  assert.deepEqual(result.bridge, result.second);
  const point = result.bridge!;
  assert.equal(point.preferredSystem, "GCJ02");
  assert.ok("WGS84" in point.coordinates);
  assert.equal(point.coordinates.WGS84.url, "https://www.wikidata.org/wiki/Q3");
  assert.equal(point.coordinates.WGS84.license, "CC0-1.0");
  assert.ok(point.coordinates.GCJ02);
  assert.ok("derived" in point.coordinates.GCJ02);
});

test("a translated display name keeps the public source spellings for map lookup", async () => {
  const { request, requests } = service();
  const source = {
    ...research,
    pages: research.pages.map((p) => ({ ...p, text: "Example Bridge, Example City" })),
  };
  const translated = {
    ...place,
    location: "从 Example Bridge 走到集合位置。",
    reference: { landmark: "Example Bridge", region: "other" as const },
  };
  assert.deepEqual(await wikidataPoints([translated], source, signal, request), {});
  assert.equal(requests.length, 0);
  const result = await wikidataPoints(
    [{ ...translated, city: "Example City" }],
    source,
    signal,
    request,
  );
  assert.equal(result.bridge?.preferredSystem, "WGS84");
  assert.deepEqual(
    requests.map((r) => r.searchParams.get("search")),
    ["Example City", "Example Bridge", null],
  );
});

test("no public evidence, no lookup, even for a plausible-looking draft", async () => {
  const { request, requests } = service();
  for (const invalid of [
    { ...place, reference: undefined },
    { ...place, name: place.name + "（南区）" },
    { ...place, city: undefined },
    { ...place, city: "样例城订单号" },
    { ...place, reference: { landmark: "别的地点", region: "other" as const } },
    { ...place, name: "无关活动", location: "无关方向" },
  ])
    assert.deepEqual(await wikidataPoints([invalid], research, signal, request), {});
  for (const bad of [
    { pages: [], gaps: [] },
    { ...research, unavailable: true },
    { ...research, pages: research.pages.map((p) => ({ ...p, text: "样例大桥" })) },
    { ...research, pages: research.pages.map((p) => ({ ...p, url: "file:///secret" })) },
  ])
    assert.deepEqual(await wikidataPoints([place], bad, signal, request), {});
  assert.equal(requests.length, 0);
});

test("distant, ambiguous and imprecise candidates never supply a point", async () => {
  const { request } = service(entity("Q4", 30.02, 120));
  assert.deepEqual(await wikidataPoints([place], research, signal, request), {});
  const bad = service(entity("Q4", 30.02, 120, 1));
  const ok = await wikidataPoints(
    [{ ...place, reference: { landmark: place.name, region: "other" } }],
    research,
    signal,
    bad.request,
  );
  assert.equal(ok.bridge?.preferredSystem, "WGS84");
  assert.equal(ok.bridge?.coordinates.GCJ02, undefined);
});

test("missing data and rate limits omit optional points, cancellation still propagates", async () => {
  for (const reply of [
    () => Response.json({}),
    () => new Response(null, { status: 429 }),
    () => Response.json({ search: [] }),
  ])
    assert.deepEqual(await wikidataPoints([place], research, signal, async () => reply()), {});
  const controller = new AbortController();
  await assert.rejects(
    wikidataPoints([place], research, controller.signal, async () => {
      controller.abort();
      throw controller.signal.reason;
    }),
    { name: "AbortError" },
  );
});
