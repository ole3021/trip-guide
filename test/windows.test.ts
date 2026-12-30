import { lightSample } from "../src/contract.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { checkWindow, lightLines, windowSchema } from "../src/windows.ts";

const arrival = windowSchema.parse({
  label: "Ferry check-in",
  available: "09:05",
  deadline: "10:30",
  minimum: [20, 15, 40],
  reserve: 20,
});
const sample = {
  latitude: 49,
  longitude: 2,
  utcOffsetMinutes: 60,
  start: "2027-01-01",
  end: "2027-02-28",
};

test("preflight separates a tight transfer, a missed gate and an exact fit", () => {
  assert.deepEqual(checkWindow(arrival), {
    ...arrival,
    earliestFinish: "10:20",
    bufferedFinish: "10:40",
    cutoff: "10:30",
    latestStart: "08:55",
    marginMinutes: -10,
    feasibleEvenWithoutReserve: true,
  });
  const impossible = checkWindow({ ...arrival, deadline: "10:15" });
  assert.equal(impossible.feasibleEvenWithoutReserve, false);
  assert.equal(impossible.marginMinutes, -25);
  assert.equal(checkWindow({ ...arrival, reserve: 10 }).marginMinutes, 0);
  assert.equal(checkWindow({ ...arrival, available: "23:50" }).earliestFinish, "跨日");
  assert.equal(checkWindow({ ...arrival, deadline: "00:30" }).latestStart, "当天无法出发");
});

test("seasonal preflight uses the early edge, never an invented event, date or cutoff", () => {
  const transfer = { ...arrival, deadline: "sunset" as const };
  const result = checkWindow(transfer, sample);
  assert.match(result.cutoff!, /^17:/);
  const lines = lightLines(sample).join("");
  assert.ok(lines.includes("日落 " + result.cutoff));
  assert.match(lines, /UTC\+01:00/);
  assert.match(lines, /样本/);
  assert.deepEqual(lightLines(), []);
  assert.equal(checkWindow(transfer).unresolved, true);
  assert.equal(checkWindow(transfer, { ...sample, latitude: 90 }).unresolved, true);
  assert.equal(checkWindow(transfer, { ...sample, end: "2026-12-01" }).unresolved, true);
  assert.equal(lightSample.safeParse({ ...sample, latitude: 12.34 }).success, false);
  assert.equal(lightSample.safeParse({ ...sample, start: "2026-02-29" }).success, false);
  assert.equal(windowSchema.safeParse({ ...transfer, reserve: -1 }).success, false);
});

test("reverse or overlong light samples are rejected even without an event", () => {
  assert.equal(lightSample.safeParse({ ...sample, end: "2026-12-01" }).success, false);
  assert.equal(lightSample.safeParse({ ...sample, end: "2028-01-02" }).success, false);
});
