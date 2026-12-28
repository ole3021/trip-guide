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

test("a generated plan cannot make an unrequested service relevant", () => {
  const r = structuredClone(suzhou);
  r.words = ["在苏州喝茶放松，也想听评弹。"];
  r.brief.flexible = "询问低消与免费续水。";
  const a = r.draft.activities.find((item) => item.features.includes("performance"))!;
  a.notes[0]!.body = "演出前问清能否免费续杯。";
  assert.match(checkGuide(r).join(" "), /关注续杯/);
  r.words.push("我想知道中途能否续杯。");
  assert.deepEqual(checkGuide(r), []);
  a.notes[0]!.body = "先问还有没有座位，茶水可以免费续杯。";
  assert.match(checkGuide(r).join(" "), /服务未经证实/);
  a.notes[0]!.body = "演出前问清能否免费续杯。";
  r.words.push("不用再提续水。");
  assert.match(checkGuide(r).join(" "), /关注续杯/);
  for (const reply of ["我不太在意能否免费续杯。", "能不能续杯无所谓。"]) {
    r.words.push(reply);
    assert.match(checkGuide(r).join(" "), /关注续杯/);
  }
  a.notes[0]!.body = "听听不同角色之间的声调变化。";
  r.draft.preparation[0]!.body = "先问清最低消费。";
  assert.match(checkGuide(r).join(" "), /低消/);
});

test("ordering information is useful without a bargain preference", () => {
  const r = structuredClone(suzhou);
  const a = r.draft.activities.find((item) => item.id === "break")!;
  r.words = ["喝茶，想看看按壶还是按杯收费。"];
  a.how = "看茶单的计价单位，按想喝的量选杯或壶。";
  assert.deepEqual(checkGuide(r), []);
  a.check = "先比较哪家最便宜。";
  assert.match(checkGuide(r).join(" "), /比价/);
  r.words.push("也想省钱。");
  assert.deepEqual(checkGuide(r), []);
});

test("cancellation questions and requests to keep the reservation do not withdraw it", () => {
  const b = suzhou.brief;
  const original = b.fixed[0]!.evidence;
  for (const followup of [
    "苏博本馆不要取消。",
    "如果苏博本馆取消怎么办？",
    "取消别的活动，苏博本馆不取消。",
  ]) {
    assert.deepEqual(checkCommitments(b, [original, followup]), []);
  }
});

test("the same source can express a time and date in another locale", () => {
  const r = structuredClone(suzhou);
  const a = r.draft.activities.find((it) => it.id === "break")!;
  const quote = "Open daily 10am–7pm Friday until 9pm (Closed 24–26 December and 1 January)";
  const page = r.research.pages[0]!;
  page.text += "\n" + quote;
  const fact = {
    kind: "standing" as const,
    sourceId: page.id,
    quote,
    claim: "常规10:00–19:00，周五至21:00，12月24日至26日及1月1日休息。",
  };
  a.facts.push(fact);
  assert.deepEqual(checkGuide(r), []);
  for (const claim of ["营业至22:00", "11月24日至26日休息", "数字12", "12月24日至28日休息"]) {
    fact.claim = claim;
    assert.match(checkGuide(r).join(" "), /数字/);
  }
});

test("a direct correction overrides an earlier note without becoming a saved preference", () => {
  const r = structuredClone(suzhou);
  r.notes = ["关注茶馆能否免费续水。希望拍照。"];
  r.draft.activities.find((a) => a.id === "break")!.check = "点单前确认能否免费续水。";
  assert.deepEqual(checkGuide(r), []);
  r.words = ["后来想想，不用再提续水，也不想拍照。"];
  const issues = checkGuide(r).join(" ");
  assert.match(issues, /关注续杯/);
  assert.match(issues, /摄影建议/);
});
