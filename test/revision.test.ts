import assert from "node:assert/strict";
import test from "node:test";
import type { Decision } from "../src/contract.ts";
import { plan, revise } from "../src/planning.ts";
import { applyRevision, changesSchema } from "../src/revision.ts";
import { validationReport } from "../src/validation.ts";
import { suzhou } from "./fixtures/suzhou.ts";

test("only repair steps accept compact replacements and full responses still work", () => {
  const original = structuredClone(suzhou.draft);
  const update = {
    changes: [
      { path: "/title", value: "河街慢行" },
      { path: "/arrangements/0/walkingMinutes", value: 12 },
      { path: "/groups/1/selected", value: ["listen"] },
    ],
  };
  assert.equal(plan.resultSchema!.safeParse(update).success, false);
  const { revision } = revise.resultSchema!.parse(update);
  const draft = applyRevision(original, revision);
  assert.ok(draft && !("decision" in draft));
  assert.equal(draft.title, "河街慢行");
  assert.equal(draft.arrangements[0]!.walkingMinutes, 12);
  assert.deepEqual(draft.groups[1]!.selected, ["listen"]);
  assert.deepEqual(draft.activities, original.activities);
  assert.notEqual(draft.activities[0], original.activities[0]);
  assert.deepEqual(original, suzhou.draft);
  const full = revise.resultSchema!.parse(original);
  assert.deepEqual(applyRevision(draft, full.revision), original);
  assert.equal(revise.resultSchema!.safeParse({ ...original, ...update }).success, false);
  assert.ok(JSON.stringify(update).length < JSON.stringify(original).length / 10);
});

test("canonical own paths and schema checks reject an entire bad batch", () => {
  const original = structuredClone(suzhou.draft);
  const first = { path: "/title", value: "改过" };
  for (const path of [
    "",
    "/",
    "/title",
    "intro",
    "/intro/",
    "/intro/0",
    "/groups//title",
    "/groups/-",
    "/groups/00/title",
    "/groups/1e0/title",
    "/groups/99/title",
    "/groups/length",
    "/groups/0/unknown",
    "/places/0/point",
    "/groups/0/__proto__",
    "/constructor/prototype/title",
    "/groups/map",
    "/toString",
    "/groups~10",
  ]) {
    assert.equal(
      applyRevision(original, { changes: [first, { path, value: 0 }] }),
      undefined,
      path,
    );
  }
  const parent = { path: "/groups/0/selected", value: ["new"] };
  const child = { path: "/groups/0/selected/0", value: "other" };
  for (const changes of [
    [parent, child],
    [child, parent],
    [first, first],
  ]) {
    assert.equal(applyRevision(original, { changes }), undefined);
  }
  const replace = (path: string, value: unknown) =>
    applyRevision(original, changesSchema.parse({ changes: [first, { path, value }] }));
  assert.equal(replace("/activities", []), undefined);
  assert.equal(replace("/arrangements/0/walkingMinutes", "15"), undefined);
  assert.equal(replace("/places/0", { ...original.places[0], point: { lat: 0 } }), undefined);
  assert.deepEqual(original, suzhou.draft);
});

test("a structurally valid replacement still has to satisfy the whole schedule", () => {
  const i = suzhou.draft.arrangements.findIndex((item) => item.id === "afternoon");
  const draft = applyRevision(suzhou.draft, {
    changes: [{ path: "/arrangements/" + i + "/transferMinutes", value: 45 }],
  });
  assert.ok(draft);
  const result = validationReport({ ...suzhou, draft });
  assert.deepEqual(
    result.issues.map((issue) => issue.rule),
    ["schedule_conflict"],
  );
});

test("decision repairs can replace an entire option but cannot introduce undeclared fields", () => {
  const option = { name: "散步", tradeoff: "步行较多", condition: "晴天", facts: [] };
  const original: Decision = {
    decision: "question",
    title: "午后怎么安排",
    conclusion: "沿河慢行",
    options: [option],
    next: "出门看天气",
  };
  const patch = (value: object) =>
    changesSchema.parse({ changes: [{ path: "/options/0", value }] });
  const edited = { ...option, condition: "雨后路干再走" };
  assert.deepEqual(applyRevision(original, patch(edited)), { ...original, options: [edited] });
  assert.equal(applyRevision(original, patch({ ...edited, approved: true })), undefined);
  assert.equal(original.options[0]!.condition, "晴天");
});

test("repair feedback identifies public fields without echoing the rejected values", async () => {
  const { unsafeFields } = await import("../src/review.ts");
  assert.deepEqual(
    unsafeFields({
      next: "家住海岸路",
      options: [{ tradeoff: "visit https://example.org", quote: "旅客姓名" }],
    }),
    ["/next", "/options/0/tradeoff"],
  );
});

test("masked wording omits excerpts and blocks residual private text across fields", async () => {
  const { wordingContext } = await import("../src/review.ts");
  const draft: Decision = {
    decision: "question",
    title: "河岸",
    conclusion: "沿河慢行",
    next: "待重写",
    options: [
      {
        name: "散步",
        tradeoff: "步行较多",
        condition: "晴天",
        facts: [{ claim: "沿岸慢行", sourceId: "s1", quote: "原文仅供审核" }],
      },
    ],
  };
  const context = wordingContext(draft);
  assert.ok(context);
  assert.doesNotMatch(JSON.stringify(context), /原文仅供审核/);
  assert.equal(wordingContext({ ...draft, title: "住在", conclusion: "河街三室" }), undefined);
});

test("updated reader text rejects normalized contact details and keeps excerpts private", async () => {
  const { publicTextIssues } = await import("../src/public.ts");
  for (const intro of ["旅客姓名：示例甲", "微信：test_guest", "手机：１３９１２３４５６７８"]) {
    assert.ok(publicTextIssues({ intro }).length);
    assert.deepEqual(publicTextIssues({ quote: intro }), []);
  }
});

test("local timeline edits use original positions and reject shifting or ambiguous instructions", () => {
  const step = (label: string) => ({
    label,
    category: "walking" as const,
    basis: "estimate" as const,
    minMinutes: 10,
    maxMinutes: 12,
  });
  const doc: Decision = {
    decision: "question",
    title: "路线",
    conclusion: "沿街走",
    next: "核对天气",
    options: [
      {
        name: "路线",
        condition: "晴天",
        tradeoff: "无遮阴",
        facts: [],
        timing: {
          from: "车站",
          to: "河岸",
          day: 1,
          steps: [step("西门"), step("小街"), step("市场")],
        },
      },
    ],
  };
  const apply = (splices: unknown[]) =>
    applyRevision(
      doc,
      changesSchema.parse({
        changes: [{ path: "/options/0/timing/steps", splices }],
      }),
    );
  const replacement = { path: "/options/0/timing/steps/0", value: ["walking", "过桥", 10, 12] };
  const replace = (changes: unknown[]) => applyRevision(doc, changesSchema.parse({ changes }));
  const setClock = (field: string, value: string) =>
    replace([{ path: "/options/0/timing/steps/0/" + field, value }]);
  const scheduled = setClock("finishBy", "11:15");
  assert.ok(scheduled && "decision" in scheduled);
  assert.equal(scheduled.options[0]!.timing!.steps[0]!.finishBy, "11:15");
  assert.equal(setClock("notBefore", "25:01"), undefined);
  assert.equal(setClock("anchor", "移除"), undefined);
  const badClock = validationReport({ ...suzhou, draft: scheduled });
  assert.ok(badClock.issues.some((i) => i.reason.includes("正式时刻须由 given 或 source 支持")));
  const updated = replace([replacement]);
  assert.ok(updated && "decision" in updated);
  assert.deepEqual(updated.options[0]!.timing!.steps[0], step("过桥"));
  assert.equal(replace([replacement, { path: "/options/0/gate", value: {} }]), undefined);
  assert.equal(
    replace([{ ...replacement, value: ["walking", "过桥", 10, 12, "到桥", "extra"] }]),
    undefined,
  );
  const first = { at: 0, remove: 1, insert: [["walking", "过桥", 10, 20], step("走到市场")] };
  const last = { at: 2, remove: 1, insert: [["waiting", "排队", 0, null]] };
  const result = apply([first, last]);
  assert.ok(result && "decision" in result);
  assert.deepEqual(
    result.options[0]!.timing!.steps.map((s) => s.label),
    ["过桥", "走到市场", "小街", "排队"],
  );
  assert.deepEqual(apply([last, first]), result);
  assert.equal(apply([first, first]), undefined);
  assert.equal(apply([{ ...first, remove: 3 }, last]), undefined);
  assert.equal(apply([{ ...last, at: 3 }]), undefined);
  assert.equal(apply([{ at: 0, remove: 3, insert: [] }]), undefined);
  assert.equal(doc.options[0]!.timing!.steps[0]!.label, "西门");
});
