import assert from "node:assert/strict";
import test from "node:test";
import { draftSchema, guideSchema } from "../src/contract.ts";
import { assemble, renderGuide } from "../src/deliver.ts";
import { matchCity, readGazetteer, resolvePlace } from "../src/gazetteer.ts";
import { suzhou } from "./fixtures/suzhou.ts";

const place = { name: "样例大桥", area: "北区", location: "桥头辨认指示牌" };
const WGS84 = {
  lat: 30,
  lon: 120,
  url: "https://example.org/a",
  attribution: "Test A",
  license: "test",
};
const GCJ02 = {
  ...WGS84,
  lon: 120.004,
  lat: 29.9975,
  attribution: "Test B",
  url: "https://example.org/b",
};
const row = { name: place.name, kind: "landmark", WGS84, GCJ02 };
const read = (points: unknown[], region = "mainland") =>
  readGazetteer(JSON.stringify({ city: "样例", region, points }));
const locate = (...rows: unknown[]) => resolvePlace(place, "样例", read(rows));

test("regional preference is independent of available systems and provenance", () => {
  const point = locate(row);
  assert.deepEqual(point?.coordinates, { WGS84, GCJ02 });
  assert.equal(point?.preferredSystem, "GCJ02");
  assert.equal(point?.precision, "area");
  const local = locate({ ...row, GCJ02: undefined })!.coordinates;
  assert.ok("WGS84" in local);
  assert.deepEqual(local.WGS84, WGS84);
  assert.deepEqual(local.GCJ02, {
    ...WGS84,
    lon: 120.0046604,
    lat: 29.9975343,
    derived: { from: "WGS84", method: "gcoord@1.0.8" },
  });
  assert.deepEqual(
    resolvePlace(place, "样例", read([{ ...row, GCJ02: undefined }], "other"))?.coordinates,
    { WGS84 },
  );
  const other = resolvePlace(place, "样例", read([{ ...row, WGS84: undefined }], "other"));
  assert.equal(other?.preferredSystem, "WGS84");
  assert.deepEqual(other?.coordinates, { GCJ02 });
});

test("a bad file, ambiguous identity or invalid provenance supplies no point", () => {
  assert.equal(readGazetteer("{"), undefined);
  for (const invalid of [
    { ...row, district: "南区" },
    { ...row, GCJ02: WGS84 },
    { ...row, GCJ02: { ...GCJ02, lon: 121 } },
    { ...row, WGS84: { ...WGS84, lat: 91 } },
    { ...row, WGS84: { ...WGS84, url: "https://example.org/?token=secret" } },
    { ...row, WGS84: { ...WGS84, license: "" } },
    { ...row, WGS84: { ...WGS84, attribution: "订单号 PRIVATE" } },
  ])
    assert.equal(locate(invalid), undefined);
  const g = read([row]);
  assert.equal(resolvePlace({ ...place, city: "别城" }, "样例", g), undefined);
  assert.equal(resolvePlace(place, "", g), undefined);
  const a = { ...row, GCJ02: undefined };
  const b = { ...row, WGS84: undefined };
  assert.equal(locate(a, b), undefined);
  assert.equal(locate(a, { ...a, WGS84: { ...WGS84, lat: 30.01 } }), undefined);
  assert.deepEqual(locate(a, { ...a, WGS84: { ...WGS84, lat: 30.0001 } }), locate(a));
});

test("matching prefers the specified junction over a road and preserves landmarks", () => {
  const junction = { ...row, kind: "intersection", name: "东路与西路交叉口" };
  const street = { ...row, kind: "road", name: "西路" };
  const g = read([junction, street, row]);
  const along = { ...place, name: "西路", location: "从西路与东路交会处开始" };
  assert.equal(resolvePlace(along, "样例市", g)?.landmark, junction.name);
  const nearby = { ...along, location: "以样例大桥附近为起点" };
  assert.equal(resolvePlace(nearby, "样例", g)?.landmark, row.name);
});

test("the reader receives only matched source records and never model coordinates", () => {
  const copy = structuredClone(suzhou);
  const original = copy.draft.places[1]!;
  copy.draft = draftSchema.parse({
    ...copy.draft,
    places: [{ ...original, point: row }, ...copy.draft.places.filter((p) => p !== original)],
  });
  assert.ok(!("point" in copy.draft.places[0]!));
  delete copy.points;
  const plain = assemble(copy);
  assert.equal(plain.places[0]?.point, undefined);
  const catalog = read([
    { ...row, name: original.name },
    { ...row, name: "无关附件内容" },
  ])!;
  copy.brief.overview = "样例六月";
  copy.points = matchCity(copy.draft.places, copy.brief.overview, catalog);
  const guide = assemble(copy);
  guideSchema.parse(guide);
  assert.notEqual(guide.version, plain.version);
  assert.deepEqual(guide.places[0]?.point?.coordinates, { WGS84, GCJ02 });
  assert.equal(guide.places[0]?.location, original.location);
  assert.match(renderGuide(guide), /Test A.*Test B/);
  assert.doesNotMatch(JSON.stringify(guide), /无关附件内容/);
});

test("house numbers disambiguate exact names without matching longer numbers", () => {
  const east = { ...row, houseNumber: "108" };
  const west = { ...row, houseNumber: "1080", WGS84: { ...WGS84, lon: 120.02 }, GCJ02: undefined };
  const both = read([west, east]);
  assert.equal(resolvePlace(place, "样例", both), undefined);
  assert.deepEqual(
    resolvePlace({ ...place, location: "北路108号，从南门进。" }, "样例", both)?.coordinates,
    { WGS84, GCJ02 },
  );
  assert.equal(resolvePlace({ ...place, location: "北路10号。" }, "样例", both), undefined);
});

test("an explicit junction does not fall back to a road center or a road suffix", () => {
  const a = { ...row, kind: "intersection", name: "东路与西路交叉口" };
  const b = { ...row, kind: "road", name: "西路" };
  const p = { ...place, name: "西路", location: "从黄浦东路与西路交叉口出发" };
  assert.equal(resolvePlace(p, "样例", read([a, b])), undefined);
  const building = { ...row, name: "样例百货" };
  assert.equal(
    resolvePlace({ ...place, location: "中路10号样例百货4楼。" }, "样例", read([building]))
      ?.landmark,
    building.name,
  );
});

test("invalid pairs, private credits and name collisions leave readable directions", () => {
  for (const bad of [
    { ...row, WGS84: { ...WGS84, lon: 0, lat: 0 }, GCJ02: undefined },
    { ...row, WGS84: { ...WGS84, lon: -74 }, GCJ02: undefined },
    { ...row, GCJ02: { ...GCJ02, lat: 30.006 } },
    { ...row, GCJ02: { ...GCJ02, url: "http://localhost/" } },
    { ...row, WGS84: { ...WGS84, attribution: "[link](evil)" } },
    { ...row, GCJ02: { ...GCJ02, derived: { from: "WGS84", method: "untrusted" } } },
  ])
    assert.equal(locate(bad), undefined);
  const g = read([row, { ...row, name: "第二座桥", aliases: [place.name] }]);
  assert.equal(resolvePlace(place, "样例", g), undefined);
  assert.equal(resolvePlace({ ...place, city: "样例市" }, "", read([row]))?.landmark, place.name);
});

test("reader drops private lookup hints and refuses guessed precision or missing datum", () => {
  const r = structuredClone(suzhou);
  const first = r.draft.places[1]!;
  first.reference = { landmark: "reference-only", region: "other" };
  const guide = assemble(r);
  assert.ok(!JSON.stringify(guide).includes("reference-only"));
  const p = guide.places[1]!.point!;
  assert.ok("WGS84" in p.coordinates);
  for (const bad of [
    { ...p, precision: "entrance" },
    { ...p, coordinates: {} },
    { ...p, coordinates: { WGS84, GCJ02: WGS84 } },
    { ...p, coordinates: { WGS84, third: GCJ02 } },
  ]) {
    assert.equal(
      guideSchema.safeParse({
        ...guide,
        places: guide.places.map((place, i) => (i === 1 ? { ...place, point: bad } : place)),
      }).success,
      false,
    );
  }
});

test("numeric OSM object IDs are valid only on canonical public source paths", () => {
  const at = (url: string) => locate({ ...row, WGS84: { ...WGS84, url } });
  const url = "https://www.openstreetmap.org/node/13000000000";
  assert.ok(at(url));
  assert.equal(at(url + "?token=x"), undefined);
  assert.equal(at(url.replace("node", "user")), undefined);
  assert.equal(at(url.replace("www.openstreetmap.org", "private.example")), undefined);
});

test("a partial name cannot override a branch qualifier or conflicting street number", () => {
  const branch = { ...place, name: "样例书屋·书店（湖滨店）", location: "中路28–32号二楼" };
  const store = { ...row, name: "样例书屋" };
  const locate = (p: typeof place, candidate: object) => resolvePlace(p, "样例", read([candidate]));
  assert.equal(locate(branch, store), undefined);
  assert.equal(locate(branch, { ...store, houseNumber: "29" }), undefined);
  const chain = { ...branch, name: "样例书屋·书店" };
  assert.equal(locate(chain, { ...store, houseNumber: "207" }), undefined);
  assert.equal(locate(chain, store), undefined);
  assert.equal(
    locate(
      { ...branch, location: "中路28-32号" },
      { ...store, name: branch.name, houseNumber: "207" },
    ),
    undefined,
  );
  assert.equal(
    locate(branch, { ...store, name: branch.name, houseNumber: "30" })?.landmark,
    branch.name,
  );
  assert.equal(
    locate(branch, { ...store, aliases: [branch.name], houseNumber: "28" })?.landmark,
    store.name,
  );
  assert.equal(
    locate({ ...place, location: "北路12号样例书屋2楼" }, { ...store, houseNumber: "120" }),
    undefined,
  );
});
