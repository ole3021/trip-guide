import assert from "node:assert/strict";
import test from "node:test";
import { decisionSchema } from "../src/contract.ts";
import { planningDecisionSchema } from "../src/planning-steps.ts";

function plan(steps: unknown[]) {
  return {
    title: "Ferry",
    conclusion: "Confirm boarding",
    decision: "conditional",
    options: [
      {
        name: "Outbound",
        tradeoff: "Early departure",
        condition: "Check the queue",
        facts: [],
        timing: { day: 1, from: "Town", to: "Island", steps },
      },
    ],
    next: "Ask at the desk",
  };
}

test("only authoring accepts shorthand and never promotes a budget to a sourced fact", () => {
  const named = {
    label: "Board",
    minMinutes: 0,
    maxMinutes: 0,
    notBefore: "10:15",
    basis: "source",
  };
  const proposal = plan([
    ["walking", "Walk to pier", 5, 15],
    ["waiting", "Queue", 0, null, "Ticket office"],
    named,
  ]);
  assert.equal(decisionSchema.safeParse(proposal).success, false);
  assert.deepEqual(
    planningDecisionSchema.parse(proposal),
    decisionSchema.parse(
      plan([
        {
          category: "walking",
          label: "Walk to pier",
          minMinutes: 5,
          maxMinutes: 15,
          basis: "estimate",
        },
        {
          category: "waiting",
          label: "Queue",
          minMinutes: 0,
          maxMinutes: null,
          basis: "unknown",
          anchor: "Ticket office",
        },
        named,
      ]),
    ),
  );
  for (const malformed of [
    ["walking", "Walk to pier", 10],
    ["walking", "Walk to pier", 0, 15, { startBy: "12:00" }],
    ["source", "Pier", 10, 20],
    ["waiting", "Queue", -2, null],
  ])
    assert.equal(planningDecisionSchema.safeParse(plan([malformed])).success, false);
});
