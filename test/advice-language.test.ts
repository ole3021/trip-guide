import assert from "node:assert/strict";
import test from "node:test";
import { decisionSchema } from "../src/contract.ts";
import { publicTextIssues, safeText } from "../src/public.ts";

function advice(condition: string) {
  return decisionSchema.parse({
    decision: "question",
    title: "入场准备",
    conclusion: "出发前先核对使用条件。",
    options: [{ name: "核验", tradeoff: "预留排队时间", condition, facts: [] }],
    next: "不清楚就先咨询主办方。",
  });
}

test("general verification instructions are distinguishable from a credential and still checked", () => {
  for (const line of [
    "请向主办方确认凭证能否多次使用。",
    "等场馆确认凭证有效后再入场。",
    "先到A厅。请向工作人员确认凭证能否换取门票。",
    "先问清规则，只有工作人员确认凭证可用于复查时才保留原安排。",
  ]) {
    const r = advice(line);
    assert.deepEqual(publicTextIssues(r), []);
    assert.ok(safeText(r.options[0]!.condition));
    assert.equal(r.options[0]!.condition, line.replace("确认", "核实"));
    assert.deepEqual(decisionSchema.parse(r), r);
    assert.equal(safeText(line), false);
  }
});

test("free prose normalization never changes identifiers, facts or raw request guards", () => {
  for (const line of [
    "确认凭证：AB1234",
    "本人的确认凭证为AB1234",
    "请确认凭证可用 AB1234",
    "确认凭证有效：AB1234",
    "确认凭证可用，AB1234",
    "确认凭证可用 １２３４。",
    "预订凭证能重复使用。",
    "确认码能否重发。",
    "请确认凭证可用。预订编号AB1234",
    "确认凭证能否使用。https://example.org/",
  ]) {
    assert.ok(publicTextIssues(advice(line)).length, line);
  }
  const r = advice("请向工作人员确认有效期。");
  const original = "请向工作人员确认凭证能否退回。";
  r.options[0]!.facts = [{ claim: original, quote: original, sourceId: "s1" }];
  assert.deepEqual(decisionSchema.parse(r).options[0]!.facts, r.options[0]!.facts);
  assert.ok(publicTextIssues(r).length);
});

test("document checks cannot hide a credential in the same field", () => {
  for (const line of [
    "请向工作人员确认凭证是否有效。编号为DEMO1234。",
    "请保管好您的确认凭证有效码一二三四。",
    "请确认凭证能否入场。ＡＢＣＤ。",
    "请确认凭证能否入场。三四五六。",
    "请确认凭证能否入场。DEMO。",
    "请确认凭证是否有效。口令春风。",
    "请确认凭证能否入场。编号为叁肆伍陆。",
    "请确认凭证能否入场。A。",
    "请确认凭证可以使用。密碼是春天。",
    "请妥善保存本人的确认凭证有效期至明日。",
  ]) {
    assert.equal(advice(line).options[0]!.condition, line);
    assert.ok(publicTextIssues(advice(line)).length);
  }
});
