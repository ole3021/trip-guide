import assert from "node:assert/strict";
import test from "node:test";
import { checkCommitments, checkGuide } from "../src/validate.ts";
import { safeText } from "../src/research.ts";
import { assemble, renderGuide } from "../src/deliver.ts";
import { suzhou } from "../src/suzhou.ts";

test("tea changes with the question and a hint cannot overrule this trip", () => {
  const r = structuredClone(suzhou);
  const a = r.draft.activities.find((a) => a.id === "break")!;
  assert.doesNotMatch(JSON.stringify(a), /低消|最低消费|续水|合点|机位|点曲/);
  a.notes[0]!.body = "问问两人合点一壶的总价。";
  assert.match(checkGuide(r).join(" "), /比价/);
  r.topics = ["茶座总价 计费规则"];
  assert.deepEqual(checkGuide(r), []);
  r.words = ["喝茶本来想省钱", "这次不用比价，想问能否付费点曲"];
  assert.match(checkGuide(r).join(" "), /比价/);
  a.notes[0]!.body = "能否点曲？先问按桌还是按段收费。";
  assert.deepEqual(checkGuide(r), []);
  assert.doesNotMatch(renderGuide(assemble(r)), /本来想省钱|茶座总价 计费规则/);
  a.notes[0]!.body = "可以点曲，免费续水。";
  assert.match(checkGuide(r).join(" "), /服务未经证实/);
  a.notes[0]!.body = "每段 120 元。";
  assert.match(checkGuide(r).join(" "), /价格/);
  a.notes[0]!.body = "茶桌是最佳机位。";
  assert.match(checkGuide(r).join(" "), /机位/);
});

test("the tags describe activities and the original recommendation covers live listening", () => {
  const r = structuredClone(suzhou);
  r.draft.activities.find((a) => a.id === "break")!.features.push("boat");
  assert.match(checkGuide(r).join(" "), /boat/);
  r.draft.groups[1]!.selected = ["visit", "tea", "afternoon"];
  assert.match(checkGuide(r).join(" "), /听评弹/);
});

test("private references never belong in public copy or queries", () => {
  for (const text of [
    "根据你过去多次比较价格",
    "根据历史偏好",
    "用户画像",
    "your previous trips",
  ]) {
    assert.equal(safeText(text), false);
    const r = structuredClone(suzhou);
    r.draft.preparation[0]!.body = text;
    assert.match(checkGuide(r).join(" "), /私人信息/);
  }
  assert.equal(safeText("平江路 茶座环境 限时"), true);
});

test("a stale booking, a mere wish and a negative excerpt are not current commitments", () => {
  const b = structuredClone(suzhou.brief);
  const original = b.fixed[0]!.evidence;
  for (const correction of ["苏博本馆已经取消", "取消苏博本馆预约", "已经退票", "取消了"]) {
    assert.match(checkCommitments(b, [original, correction]).join(" "), /最新回答/);
  }
  assert.deepEqual(checkCommitments(b, [original, "苏博本馆不取消"]), []);
  assert.deepEqual(checkCommitments(b, [original, "取消游船"]), []);
  assert.match(checkCommitments(b, ["并没有" + original]).join(" "), /否定/);
  b.fixed = [{ id: "x", reserved: false, name: "听书", evidence: "想听书" }];
  assert.match(checkCommitments(b, ["想听书"]).join(" "), /必须保留/);
});
