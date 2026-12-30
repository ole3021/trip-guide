import assert from "node:assert/strict";
import test from "node:test";
import type { Decision, Page } from "../src/contract.ts";
import { verifier } from "../src/evidence.ts";
import type { Finding } from "../src/findings.ts";
import { resolveSpans, sourceSpan } from "../src/source-spans.ts";

test("the selected source passage preserves every qualifier and both literal boundaries", () => {
  const passage = "Library members\r\n  may NOT borrow equipment\tunattended, except on Fridays";
  const body = "Notice. " + passage + ". See the desk for details.";
  assert.equal(sourceSpan(body, "@span(Library members|||on Fridays)"), passage);
  assert.equal(sourceSpan(body, "@span(library members|||on Fridays)"), undefined);
  assert.equal(sourceSpan(body, "@span(Library  members|||on Fridays)"), undefined);
  assert.equal(
    sourceSpan("開放日に限り、定員は２０名です", "@span(開放日に限り|||定員は20名です)"),
    undefined,
  );
});

test("each boundary must occur exactly once on the page, in order, without overlap", () => {
  const locator = "@span(ABCDEF|||UVWXYZ)";
  assert.equal(sourceSpan("ABCDEFUVWXYZ", locator), "ABCDEFUVWXYZ");
  for (const body of [
    "ABCDEF only",
    "only UVWXYZ",
    "UVWXYZ before ABCDEF",
    "ABCDEF one ABCDEF two UVWXYZ",
    "ABCDEF one UVWXYZ two UVWXYZ",
    "UVWXYZ before ABCDEF and UVWXYZ",
    "ABCDEF and UVWXYZ before ABCDEF",
  ]) {
    assert.equal(sourceSpan(body, locator), undefined, body);
  }
  assert.equal(sourceSpan("ABCDEFGHI", "@span(ABCDEF|||DEFGHI)"), undefined);
  assert.equal(sourceSpan("AAAAAAA UVWXYZ", "@span(AAAAAA|||UVWXYZ)"), undefined);
});

test("the 350-character cap includes both anchors and ignores surrounding text", () => {
  const locator = "@span(ABCDEF|||UVWXYZ)";
  const passage = "ABCDEF" + "·".repeat(338) + "UVWXYZ";
  assert.equal(sourceSpan("prefix " + passage + " suffix", locator), passage);
  assert.equal(sourceSpan(passage.replace("·", "··"), locator), undefined);
});

test("a plain quote, a partial locator or a nested delimiter cannot select a passage", () => {
  const body = " ABCDE ABCDEF middle UVWXYZ VWXYZ ";
  for (const invalid of [
    body,
    "@span(ABCDEF|||UVWXYZ",
    "before @span(ABCDEF|||UVWXYZ)",
    "@span(ABCDEF|||UVWXYZ) after",
    "@span(ABCDE|||UVWXYZ)",
    "@span( ABCDE|||UVWXYZ)",
    "@span(ABCDEF|||VWXYZ )",
    "@span(ABCDEF||UVWXYZ)",
    "@span(ABCDEF|||middle|||UVWXYZ)",
  ]) {
    assert.equal(sourceSpan(body, invalid), undefined, invalid);
  }
  const nested = "ABCDEF|||middle and UVWXYZ";
  assert.equal(sourceSpan(nested, "@span(ABCDEF|||middle|||UVWXYZ)"), undefined);
  assert.equal(sourceSpan("@span(ABCDEF) and UVWXYZ", "@span(@span(ABCDEF)|||UVWXYZ)"), undefined);
});

test("expansion sees only the cited page read by this author and never bypasses the verifier", () => {
  const marker = "@span(Equipment room|||on weekdays)";
  const original: Decision = {
    decision: "question",
    title: marker,
    conclusion: "Check the notice",
    next: "Check applicability",
    options: [
      {
        name: "Equipment room",
        condition: "Borrowing rules",
        tradeoff: "Limited availability",
        facts: [{ sourceId: "s1", quote: marker, claim: "Open for 60 minutes" }],
      },
    ],
  };
  const page: Page = {
    id: "s1",
    url: "https://example.org/a",
    retrievedAt: "2026-12-30T12:00:00Z",
    truncated: false,
    text: "Notice. Equipment room is open for 30 minutes on weekdays. Staff only.",
  };
  const second = { ...page, id: "s2" };
  assert.deepEqual(resolveSpans(original, [page, second], ["s2"]).invalid, ["s1"]);
  assert.deepEqual(resolveSpans(original, [second], ["s1", "s2"]).invalid, ["s1"]);
  const { draft, invalid } = resolveSpans(original, [page], ["s1"]);
  assert.ok("decision" in draft);
  assert.deepEqual(invalid, []);
  const fact = draft.options[0]!.facts[0]!;
  assert.equal(fact.quote, "Equipment room is open for 30 minutes on weekdays");
  assert.equal(draft.title, marker);
  assert.equal(original.options[0]!.facts[0]!.quote, marker);
  const findings: Finding[] = [];
  verifier(new Map([[page.id, page]]), findings)("option-1", "s1", fact);
  assert.deepEqual(
    findings.map((f) => f.rule),
    ["numeric_claim"],
  );
});
