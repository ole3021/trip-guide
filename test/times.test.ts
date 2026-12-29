import assert from "node:assert/strict";
import test from "node:test";
import { clockText, closingEntry, hasRange, statedHours, verifier } from "../src/evidence.ts";
import { type Finding, reasons } from "../src/findings.ts";

function verify(text: string, claim: string, quote = text) {
  const issues: Finding[] = [];
  const page = {
    id: "hours",
    url: "https://museum.example.org/",
    retrievedAt: "2026-06-01T00:00:00Z",
    text,
    truncated: false,
  };
  verifier(new Map([[page.id, page]]), issues)("visit", page.id, { quote, claim });
  return reasons(issues);
}

test("translated opening times retain the original clock period in every notation", () => {
  const hours = { start: "09:00", end: "18:00" };
  for (const text of [
    "Opening hours 9:00 a.m. to 6:00 p.m.",
    "Open 9 A.M. – 6 P.M.",
    "Open 9:00 a. m. TO 6:00 P. M.",
    "Open 9am to 6pm",
    "开放时间09:00至18:00",
  ]) {
    assert.deepEqual(statedHours(text), hours, text);
    assert.equal(hasRange(text, hours), true, text);
    assert.equal(hasRange(text, { ...hours, end: "06:00" }), false, text);
    for (const claim of ["9:00至18:00", "上午9:00至下午6:00", "上午9点至下午6点", "9 am to 6 p.m."])
      assert.deepEqual(verify(text, claim), [], claim);
    for (const claim of ["9:00至06:00", "上午9:00至上午6:00", "开放至6 a.m.", "9:00–18:01"])
      assert.match(verify(text, claim).join(), /数字/, claim);
  }
});

test("clock translations do not change excerpts, prices, dates or join separate sessions", () => {
  const text = "June 6: Open 9 a.m. to 12 noon and 1:00 p.m. to 6 p.m. Admission €15";
  assert.equal(statedHours(text), undefined);
  assert.deepEqual(verify(text, "6月6日 09:00至12:00、13:00至18:00，票价15欧元"), []);
  for (const claim of ["09:00至18:00", "6月7日", "门票18欧元", "门票15英镑"])
    assert.match(verify(text, claim).join(), /数字/, claim);
  assert.match(verify(text, "13:00至18:00", "1 pm to 6 pm").join(), /原文不符/);
  assert.match(verify(text, "06:00", "1:00 p.m. to 6").join(), /原文不符/);
  assert.match(verify("Close 6:00 p.m.", "06:00", "Close 6:00").join(), /原文不符/);
  assert.match(verify(text, "13:00至18:00", "13:00 to 18:00").join(), /原文不符/);
});

test("noon, midnight and 24-hour labels do not collide", () => {
  for (const time of ["12 noon", "12:00 P.M.", "12pm"])
    assert.equal(clockText(time), "12:00", time);
  for (const time of ["12 midnight", "12:00 A.M.", "12 am"])
    assert.equal(clockText(time), "00:00", time);
  assert.equal(clockText("12:30 a.m. – 12:30 p.m."), "00:30 – 12:30");
  assert.equal(clockText("00:05 09:00 12:00 18:00 23:59"), "00:05 09:00 12:00 18:00 23:59");
  assert.equal(closingEntry("Last admission at 5:15 P.M."), "17:15");
  assert.match(verify("Last admission at 5:15 P.M.", "05:15停止入场").join(), /停止入场/);
});

test("a shortened quotation cannot drop the period before an English word", () => {
  for (const period of ["pm", "PM", "p.m.", "p. m.", "p m"]) {
    const full = "Open until 6:00 " + period + " on weekends";
    assert.match(verify(full, "06:00闭馆", "Open until 6:00").join(), /引文/);
    assert.deepEqual(verify(full, "18:00闭馆"), []);
  }
  assert.deepEqual(verify("Doors open 6:00 and 14:00", "06:00开门", "Doors open 6:00"), []);
});
