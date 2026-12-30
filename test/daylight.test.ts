import assert from "node:assert/strict";
import test from "node:test";
import { daylight } from "../src/daylight.ts";

const hk = { latitude: 22.302, longitude: 114.174, utcOffsetMinutes: 480, start: "2026-01-01" };

test("level horizon estimates agree with published local sunrise, sunset and civil twilight", () => {
  // Hong Kong Observatory Almanac 2026, Jan 1 and duration of civil twilight.
  // https://www.hko.gov.hk/en/gts/astron2026/files/HKO_almanac_2026.pdf
  const sun = daylight(hk);
  const rise = 7 * 60 + 3;
  const set = 17 * 60 + 51;
  for (const [event, minute] of [
    ["dawn", rise - 24],
    ["sunrise", rise],
    ["sunset", set],
    ["dusk", set + 24],
  ] as const) {
    const range = sun[event];
    assert.ok(range);
    assert.equal(range.latest - range.earliest, 1);
    assert.ok(range.earliest <= minute && range.latest >= minute, event);
  }
  // Sydney, AEST, June 22. Approximate times in the Judicial Commission of NSW table.
  // https://www.judcom.nsw.gov.au/publications/benchbks/local/perpetual_calendar.html
  const south = daylight({
    latitude: -33.87,
    longitude: 151.21,
    utcOffsetMinutes: 600,
    start: "2026-06-22",
  });
  assert.ok(south.sunrise && Math.abs(south.sunrise.earliest - 420) <= 1);
  assert.ok(south.sunset && Math.abs(south.sunset.earliest - 1014) <= 1);
});

test("a season includes the interior extrema and both dates, across calendar years", () => {
  const site = { latitude: 35.65, longitude: 139.78, utcOffsetMinutes: 540 };
  const start = "2026-12-01";
  const end = "2027-01-31";
  const first = daylight({ ...site, start });
  const last = daylight({ ...site, start: end });
  const season = daylight({ ...site, start, end });
  assert.equal(season.sunrise!.earliest, first.sunrise!.earliest);
  assert.equal(season.sunset!.latest, last.sunset!.latest);
  assert.ok(season.sunrise!.latest > Math.max(first.sunrise!.latest, last.sunrise!.latest));
  assert.ok(daylight({ ...site, start: "2024-01-01", end: "2024-12-31" }).sunset);
});

test("local dates can cross the international date line and offsets need not be whole hours", () => {
  const island = { latitude: 1.87, longitude: -157.4 };
  const east = daylight({ ...island, start: "2024-03-01", utcOffsetMinutes: 840 });
  const west = daylight({ ...island, start: "2024-02-29", utcOffsetMinutes: -600 });
  assert.deepEqual(east, west);
  const offset = daylight({ ...hk, utcOffsetMinutes: 345 });
  assert.equal(offset.sunrise!.earliest, daylight(hk).sunrise!.earliest - 135);
});

test("an adjacent evening's dusk or the next morning's dawn cannot set today's wait", () => {
  const summer = { latitude: 60, longitude: 5, utcOffsetMinutes: 120, start: "2027-06-21" };
  const late = daylight(summer);
  assert.ok(late.dawn && late.sunrise);
  assert.equal(late.sunset!.earliest, 23 * 60 + 7);
  assert.equal(late.dusk, null); // 00:54 belongs to yesterday's sunset.
  const early = daylight({ ...summer, longitude: 35, utcOffsetMinutes: 60 });
  assert.equal(early.dawn, null);
  assert.ok(early.sunrise && early.sunset && early.dusk);

  const spring = { ...summer, start: "2027-04-01" };
  assert.ok(daylight(spring).dusk);
  assert.equal(daylight({ ...spring, end: summer.start }).dusk, null);
});

test("sunrise and sunset cannot roll across midnight when civil twilight is absent", () => {
  const high = { latitude: 65, utcOffsetMinutes: 0, start: "2027-06-21" };
  const west = daylight({ ...high, longitude: -22 });
  assert.ok(west.sunrise);
  assert.equal(west.sunset, null);
  const east = daylight({ ...high, longitude: 50 });
  assert.equal(east.sunrise, null);
  assert.ok(east.sunset);
});

test("one missing crossing invalidates that event only, including inside a range", () => {
  const site = { latitude: 69.65, longitude: 18.96, utcOffsetMinutes: 60 };
  assert.deepEqual(daylight({ ...site, start: "2026-06-21" }), {
    dawn: null,
    sunrise: null,
    sunset: null,
    dusk: null,
  });
  const end = "2027-01-31";
  assert.ok(daylight({ ...site, start: end }).sunrise);
  const winter = daylight({ ...site, start: "2026-12-21", end });
  assert.ok(winter.dawn && winter.dusk);
  assert.equal(winter.sunrise, null);
  assert.equal(winter.sunset, null);
});

test("coordinates, calendar dates and inclusive bounds require valid finite inputs", () => {
  for (const change of [
    { start: "2026-02-29" },
    { start: "2026-1-1" },
    { start: "2026-01-01T00:00:00Z" },
    { start: "2024-01-01", end: "2025-01-01" },
    { end: "2025-12-31" },
    { longitude: 190 },
    { latitude: -91 },
    { latitude: NaN },
    { longitude: Infinity },
    { utcOffsetMinutes: 841 },
    { utcOffsetMinutes: -721 },
    { utcOffsetMinutes: 5.5 },
  ])
    assert.throws(() => daylight({ ...hk, ...change }), RangeError);
});
