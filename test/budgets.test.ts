import assert from "node:assert/strict";
import test from "node:test";
import type { Route } from "../src/contract.ts";
import { modeLimitFindings } from "../src/budgets.ts";

test("transport caps apply across areas but restart each day and include the return", () => {
  const groups = [{ id: "one" }, { id: "two" }];
  const routes: Route[] = groups.map(({ id }) => ({
    groupId: id,
    start: "山脚",
    end: "河边",
    legs: [
      {
        kind: "travel",
        label: "驾车",
        minMinutes: 60,
        maxMinutes: 90,
        basis: "estimate",
        condition: "按平峰预留",
        category: "driving",
      },
    ],
  }));
  const limits = [{ maxDrivingMinutes: 100 }];
  assert.deepEqual(modeLimitFindings({ mode: "day", limits }, groups, routes), []);
  const over = modeLimitFindings({ mode: "area", limits }, groups, routes);
  assert.deepEqual(over[0]?.facts, { mode: "driving", planned: 180, max: 100 });
  assert.equal(
    modeLimitFindings(
      { mode: "day", limits: [{ day: 2, maxDrivingMinutes: 75 }] },
      groups,
      routes,
    )[0]?.objects[0],
    "two",
  );
  for (const r of routes) delete r.legs[0]!.category;
  assert.equal(
    modeLimitFindings({ mode: "area", limits }, groups, routes)[0]?.rule,
    "route_category",
  );
});
