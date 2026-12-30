import assert from "node:assert/strict";
import test from "node:test";
import type { CodeContext } from "@intloom/loom-sdk";
import type { Review, Route } from "../src/contract.ts";
import { question } from "../src/decisions.ts";
import type { Finding } from "../src/findings.ts";
import { checkOffer } from "../src/review.ts";
import { routeFindings } from "../src/route.ts";

function offer(question: string, context = "") {
  const trip = { prompt: "想短途出游，20:30 前回来", notes: [], today: "2026-12-30" };
  const ctx = {
    storage: {
      async get() {
        return undefined;
      },
    },
  } as unknown as CodeContext;
  return checkOffer.fn({ trip, offer: { context, question } }, ctx);
}

test("a traveler may be asked about a new departure or return preference before research", async () => {
  for (const question of [
    "是否愿意早上6点出发？",
    "你能接受第一天早上06:30出发吗？",
    "是否可以1月15日出发？",
    "晚上8点半之前返回可以吗？",
    "您能否在07:15出发？",
    "你能最早07:00出发吗？",
    "你更希望6点还是7点从住处出发？",
    "早上6点出发，可以吗？",
    "如果早上6点出发，你愿意吗？",
    "能接受早上6点出发，晚上8点回来吗？",
    "Would you be willing to leave at 6 am?",
    "Could you depart at 7 am?",
  ])
    assert.deepEqual(await offer(question), [], question);
});

test("only options under a personal time question inherit the request for a preference", async () => {
  const ask = (heading: string, options: string[]) => {
    const displayed = question({
      primary: "海边散步",
      comparisons: [],
      choices: [
        { question: heading, options },
        { question: "偏好哪种活动？", options: ["看海", "散步"] },
      ],
    })!;
    return offer(displayed.question, displayed.context);
  };
  const choices = ["早上6点出发", "上午8点出发"];
  assert.deepEqual(await ask("你愿意几点出发？", choices), []);
  assert.deepEqual(await ask("你想几点出发？", ["06:00", "上午8点"]), []);
  assert.match((await ask("接驳车几点出发？", choices)).join(), /尚未核实/);
  assert.match((await ask("末班车几点出发？", ["20:30", "再查一查"])).join(), /尚未核实/);
  assert.match((await ask("入场截止是几点？", ["20:30", "待确认"])).join(), /尚未核实/);
  assert.match(
    (await ask("你愿意几点出发？", ["06:00出发，07:00开门", "08:00"])).join(),
    /尚未核实/,
  );
});

test("conditional reservation preferences do not assert a reservation policy", async () => {
  for (const question of [
    "如果必须预约，你愿意提前安排吗？",
    "如果需要预约，可以吗？",
    "若必须预约，能否接受早上6点出发？",
    "景点是否必须预约？",
    "If reservations are required, would you still go?",
  ])
    assert.deepEqual(await offer(question), [], question);
});

test("asking a question cannot validate public conditions or new facts, even at a user time", async () => {
  for (const question of [
    "愿意坐早上6点发车的接驳吗？",
    "是否可以1月15日入园？",
    "能接受06:30出发时门票80元吗？",
    "20:30闭园，方便吗？",
    "末班车，20:30出发，能接受吗？",
    "景点20:30停止入场，能赶上吗？",
    "早上06:30日出，想去吗？",
    "景点必须预约，是否愿意早上6点出发？",
    "景区必须预约是否接受？",
    "今晚入场截止，20:30，可以吗？",
    "20:30，景区闭园，能接受吗？",
  ])
    assert.match((await offer(question)).join(), /尚未核实/, question);
  assert.match((await offer("愿意早上6点出发吗？", "06:00开放")).join(), /尚未核实/);
});

function checkRoute(advice: string, proof?: { quote: string; text?: string; departBy?: string }) {
  const leg: Route["legs"][number] = {
    kind: "travel",
    label: "返程",
    condition: "按平峰预留",
    minMinutes: 10,
    maxMinutes: 20,
    basis: "estimate",
  };
  const review: Review = {
    brief: {
      request: "guide",
      mode: "day",
      dates: [],
      dayCount: 1,
      fixed: [],
      limits: [],
      purpose: "观景散步",
      flexible: "灵活安排",
      overview: "河畔",
      focus: ["散步", "观景"],
    },
    research: { pages: [], gaps: [] },
    draft: {
      title: "河畔游",
      intro: "沿河走",
      preparation: [],
      places: [],
      groups: [{ id: "day", title: "岸边", pool: ["walk"], selected: ["walk"], advice }],
      activities: [
        {
          id: "walk",
          name: "步道",
          summary: "河边",
          features: ["stroll"],
          why: "看河",
          how: "沿岸走",
          notes: [{ label: "休息", body: "长椅" }],
          facts: [],
          risks: [],
          check: "下雨提前结束",
        },
      ],
      arrangements: [
        {
          id: "walk",
          activityId: "walk",
          idea: "河边散步",
          durationMinutes: 30,
          transferMinutes: 0,
          walkingMinutes: 30,
        },
      ],
      routes: [{ groupId: "day", start: "河岸", end: "市区", legs: [leg] }],
    },
  };
  if (proof) {
    leg.basis = "source";
    leg.fact = { sourceId: "s1", quote: proof.quote, claim: "接驳末班18:00发车" };
    if (proof.departBy) leg.departBy = proof.departBy;
    review.research.pages.push({
      id: "s1",
      text: proof.text ?? proof.quote,
      lookup: "reference",
      url: "https://example.org/route",
      retrievedAt: "2026-12-30T12:00:00Z",
      truncated: false,
    });
  }
  const issues: Finding[] = [];
  routeFindings(review, new Map(review.research.pages.map((page) => [page.id, page])), issues);
  return issues.map((i) => i.rule);
}

test("a personal departure suggestion does not assert a scheduled service", () => {
  for (const advice of [
    "建议最早07:30出发。",
    "07:30出发，预防末班接驳赶不上。",
    "建议06:30从住宿点发车。",
  ])
    assert.deepEqual(checkRoute(advice), [], advice);
  for (const advice of [
    "建议坐首班车07:30出发。",
    "末班车，18:00。",
    "班车预计06:30从住宿点发车。",
    "官方通知，最早07:30出发。",
    "景区公告：预计06:30发车。",
    "公交车08:20出发。",
  ])
    assert.ok(checkRoute(advice).includes("route_timetable"), advice);
});

test("the cited text must support the service, time and operational boundary together", () => {
  const advice = "建议17:30从住处出发，接驳末班18:00发车。";
  const proof = { quote: "末班车下午6点发车", departBy: "18:00" };
  assert.deepEqual(checkRoute(advice, proof), []);
  assert.ok(checkRoute(advice, { quote: proof.quote }).includes("route_deadline"));
  assert.ok(checkRoute(advice, { ...proof, text: "没有班车" }).includes("quote_mismatch"));
  for (const quote of ["晚餐18:00。末班车19:00发车。", "首班18:00，末班19:00。", "18:00闭馆"]) {
    assert.ok(checkRoute(advice, { ...proof, quote }).includes("route_timetable"), quote);
  }
});
