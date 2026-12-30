import assert from "node:assert/strict";
import test from "node:test";
import { checkCommitments } from "../src/commitments.ts";
import type { Brief } from "../src/contract.ts";
import { suzhou } from "./fixtures/suzhou.ts";

type Fixed = Brief["fixed"][number];

function check(evidence: string, timing: Partial<Fixed>, replies: string[] = [], numbered = false) {
  const name = evidence.includes("Tate Modern") ? "Tate Modern" : "苏博本馆";
  const brief = {
    ...suzhou.brief,
    ...(numbered && { dayCount: 3, dates: [] }),
    fixed: [{ id: "visit", name, reserved: true, evidence, ...timing }],
  };
  return checkCommitments(brief, [evidence, ...replies]);
}

test("an ordinal binds the visit to the right day, even without calendar dates", () => {
  for (const text of [
    "第二天已约苏博本馆上午9点",
    "第2天，苏博本馆我订好了，上午9点入馆",
    "已约苏博本馆，第二天上午9点",
    "我订好了第二天上午9点的苏博本馆",
    "Day 2, I booked Tate Modern at 9 am",
  ]) {
    const at = { entryTime: "09:00" };
    assert.deepEqual(check(text, { day: 2, ...at }, [], true), [], text);
    assert.match(check(text, { day: 1, ...at }, [], true).join(), /第几天/, text);
    assert.match(check(text, at, [], true).join(), /第几天/, text);
    assert.deepEqual(check(text, { date: "2026-06-06", ...at }), [], text);
    assert.match(check(text, { date: "2026-06-07", ...at }).join(), /第几天/, text);
  }
});

test("separate date and entry clauses retain both details without borrowing an unrelated time", () => {
  const right = { date: "2026-06-06", entryTime: "09:00" };
  for (const text of [
    "我已约苏博本馆，6月6日，上午9点入馆",
    "6月6日，上午9点，已约苏博本馆",
    "6月6日，我已约苏博本馆，上午9点入馆，下午3点去吃面",
  ]) {
    assert.deepEqual(check(text, right), [], text);
    assert.match(check(text, { ...right, date: "2026-06-07" }).join(), /日期/, text);
    assert.match(check(text, { ...right, entryTime: "10:00" }).join(), /时段/, text);
  }
});

test("English ticket dates and 12-hour clocks keep direction, year and minute", () => {
  for (const text of [
    "I booked Tate Modern on June 6 at 3:30 pm",
    "I booked Tate Modern for 6 June 2026 at 3:30pm",
    "I booked Tate Modern on Jun. 6th at 3:30pm",
    "I booked Tate Modern on June 6, 2026 at 3:30 PM",
    "I booked Tate Modern on 2026-06-06 at 3:30 pm",
  ]) {
    const right = { date: "2026-06-06", entryTime: "15:30" };
    assert.deepEqual(check(text, right), [], text);
    assert.match(check(text, { ...right, entryTime: "03:30" }).join(), /时段/, text);
    assert.match(check(text, { ...right, date: "2026-06-07" }).join(), /日期/, text);
    assert.match(check(text, { date: right.date }).join(), /时段/, text);
  }
  assert.deepEqual(check("I booked Tate Modern at 12 pm", { entryTime: "12:00" }), []);
  assert.deepEqual(check("I booked Tate Modern at 12 am", { entryTime: "00:00" }), []);
  assert.match(
    check("I booked Tate Modern on June 6, 2025", { date: "2026-06-06" }).join(),
    /日期/,
  );
});

test("a single rescheduled reservation retains its other original constraints", () => {
  const text = "已约苏博本馆 2026年6月6日 09:00";
  const update = ["后来改签到了6月7日"];
  assert.match(check(text, { date: "2026-06-06", entryTime: "09:00" }, update).join(), /日期/);
  assert.deepEqual(check(text, { date: "2026-06-07", entryTime: "09:00" }, update), []);
  assert.match(check(text, { date: "2026-06-07" }, update).join(), /时段/);
  for (const reply of ["改签车票到6月7日", "如果改签到6月7日怎么办？", "取消游船"]) {
    assert.deepEqual(check(text, { date: "2026-06-06", entryTime: "09:00" }, [reply]), [], reply);
  }
  const numbered = "已约苏博本馆第二天9点";
  const revised = ["改到第三天", "改到下午2点"];
  assert.deepEqual(check(numbered, { day: 3, entryTime: "14:00" }, revised, true), []);
  assert.match(check(numbered, { day: 2, entryTime: "14:00" }, revised, true).join(), /第几天/);
});

test("time-only changes preserve partial dates and weekdays across replies", () => {
  for (const evidence of ["我已约苏博本馆6日上午9点", "周六我已约苏博本馆上午9点"]) {
    const later = ["改到上午10点"];
    const entryTime = "10:00";
    assert.deepEqual(check(evidence, { date: "2026-06-06", entryTime }, later), []);
    assert.match(check(evidence, { date: "2026-06-07", entryTime }, later).join(), /日期/);
  }
});

test("calendar normalization never turns a rewritten quote into a direct user statement", () => {
  const text = "I booked Tate Modern on June 6 at 3:30 pm";
  const evidence = "I booked Tate Modern on June 6 at 15:30";
  const timing = { date: "2026-06-06", entryTime: "15:30" };
  assert.match(check(text, { ...timing, evidence }).join(), /依据不在原输入/);
});

test("English bookings use the same clock translation as venue rules", () => {
  const text = "I booked Tate Modern on June 6 from 3:30 p.m. to 5:00 P.M.";
  const right = { date: "2026-06-06", window: { start: "15:30", end: "17:00" } };
  assert.deepEqual(check(text, right), []);
  assert.match(check(text, { ...right, window: { start: "03:30", end: "05:00" } }).join(), /时段/);
  assert.deepEqual(check("I booked Tate Modern at 12 noon", { entryTime: "12:00" }), []);
  assert.deepEqual(check("I booked Tate Modern at 12 midnight", { entryTime: "00:00" }), []);
});

test("one adjacent fragment can contain both a date and a Chinese clock period", () => {
  for (const text of [
    "我已经订了苏博本馆，6月6日下午3点",
    "6月6日下午3点入馆，苏博本馆我订好了",
    "苏博本馆已约，6月6日周六下午3点",
  ]) {
    const right = { date: "2026-06-06", entryTime: "15:00" };
    assert.deepEqual(check(text, right), [], text);
    assert.match(check(text, {}).join(), /日期.*时段/, text);
    assert.match(check(text, { ...right, entryTime: "03:00" }).join(), /时段/, text);
  }
});

test("English weekdays bind the date and survive a change to the clock", () => {
  for (const text of [
    "I booked Tate Modern for Saturday at 3 pm",
    "I booked Tate Modern, Saturday at 3 pm",
    "Saturday, I booked Tate Modern at 3 pm",
  ]) {
    const right = { date: "2026-06-06", entryTime: "15:00" };
    assert.deepEqual(check(text, right), [], text);
    assert.match(check(text, { ...right, date: "2026-06-07" }).join(), /日期/, text);
    assert.match(
      check(text, { ...right, date: "2026-06-07", entryTime: "14:00" }, [
        "I moved it to 2 pm",
      ]).join(),
      /日期/,
      text,
    );
  }
});

test("an English correction to one booking cannot silently keep stale dates or cancellations", () => {
  const text = "I booked Tate Modern on June 6 at 3 pm";
  const original = { date: "2026-06-06", entryTime: "15:00" };
  for (const reply of [
    "I rescheduled to June 7",
    "I moved it to Sunday.",
    "We changed it to June 7",
  ]) {
    assert.match(check(text, original, [reply]).join(), /日期/, reply);
    assert.deepEqual(check(text, { ...original, date: "2026-06-07" }, [reply]), [], reply);
  }
  for (const reply of ["I cancelled it", "I've canceled it.", "We cancelled it"]) {
    assert.match(check(text, original, [reply]).join(), /撤回/, reply);
    assert.deepEqual(checkCommitments({ ...suzhou.brief, fixed: [] }, [text, reply]), [], reply);
  }
  const hotel = "I booked a hotel";
  assert.ok(
    checkCommitments({ ...suzhou.brief, fixed: [] }, [text, hotel, "I cancelled it"]).length,
  );
  for (const reply of [
    "What if I cancelled it?",
    "I moved my train to Sunday",
    "I cancelled my hotel",
    "I did not cancel it",
  ]) {
    assert.deepEqual(check(text, original, [reply]), [], reply);
    assert.ok(checkCommitments({ ...suzhou.brief, fixed: [] }, [text, reply]).length, reply);
  }
});

test("a same-day booking can use the unique earlier date without inheriting other times", () => {
  const evidence = "我已预约当天10:20开始的品茶课，课长40分钟。";
  const text = "安排一次慢游，2027年3月15日。09:00出发，先看船，再走到茶室。" + evidence;
  const fixed = {
    id: "session",
    name: "品茶课",
    reserved: true,
    date: "2027-03-15",
    entryTime: "10:20",
    evidence,
  };
  const brief = { ...suzhou.brief, dates: ["2027-03-15"], fixed: [fixed] };
  assert.deepEqual(checkCommitments(brief, [text]), []);
  assert.deepEqual(checkCommitments(brief, ["2027年3月15日出发，09:00开始。", evidence]), []);
  assert.match(
    checkCommitments({ ...brief, fixed: [{ ...fixed, entryTime: "09:00" }] }, [text]).join(),
    /时段/,
  );
  assert.match(checkCommitments(brief, [text.replace("3月15日", "3月16日")]).join(), /日期/);
  assert.deepEqual(checkCommitments(brief, [text, "不要取消这门品茶课"]), []);
  assert.match(checkCommitments(brief, [text, "取消品茶课"]).join(), /撤回/);
});

test("same-day language requires an unambiguous date on a multi-day trip", () => {
  const evidence = "我已约当日15:30开场的木偶戏。";
  const fixed = {
    id: "show",
    name: "木偶戏",
    reserved: true,
    date: "2026-06-06",
    entryTime: "15:30",
    evidence,
  };
  const brief = { ...suzhou.brief, fixed: [fixed] };
  for (const prefix of [
    "6月5日到6月7日出行。",
    "6月5日和6月6日都在城内，",
    "6月6日和7日都有空，",
    "周六和周日都行，",
    "第二天或第三天，",
    "",
  ]) {
    assert.match(checkCommitments(brief, [prefix + evidence]).join(), /日期/);
  }
  assert.deepEqual(checkCommitments(brief, ["6月5日到6月7日出行。6月6日到剧院，" + evidence]), []);
  assert.match(checkCommitments(brief, ["6月7日到剧院，" + evidence]).join(), /日期/);
});

test("timing words cannot convert negation, another person's booking or a different activity into a reservation", () => {
  const prefix = "6月6日出行。";
  const statement = "已预约当天10:20开始的讲解";
  const fixed = {
    id: "talk",
    name: "讲解",
    reserved: true,
    date: "2026-06-06",
    entryTime: "10:20",
    evidence: statement,
  };
  const brief = { ...suzhou.brief, dates: ["2026-06-06"], fixed: [fixed] };
  for (const text of [
    "我并未" + statement,
    "朋友" + statement,
    "假如我" + statement + "？",
    "我不是" + statement,
    "不是我" + statement,
    "我没说自己" + statement,
    "假设我" + statement,
  ]) {
    assert.match(checkCommitments(brief, [prefix + text]).join(), /明确依据/);
  }
  const evidence = "我已预约当天10:20开始的游船再去听讲解";
  assert.match(
    checkCommitments({ ...brief, fixed: [{ ...fixed, evidence }] }, [prefix + evidence]).join(),
    /明确依据/,
  );
});
