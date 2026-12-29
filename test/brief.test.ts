import assert from "node:assert/strict";
import { test } from "node:test";
import { briefSchema, type Brief, type Need } from "../src/contract.ts";
import { answered, checkNeeds, question, type Conversation } from "../src/decisions.ts";

const trip: Conversation = {
  today: "2027-01-01",
  prompt: "步行最多30分钟。偏爱湖景。保留茶馆。午饭你来选。想拍照和看演出。",
  notes: [],
  requests: [
    { id: "photo", quote: "拍照", open: true },
    { id: "show", quote: "看演出", open: true },
  ],
};

function need(id: string, quote: string, decision: Need["decision"], task: Need["task"]): Need {
  return { id, quote, decision, task, actor: "本人", origin: "prompt", expectation: quote };
}

const walk = need("walk", "步行最多30分钟", "constraint", "constraint");
const lake = need("lake", "偏爱湖景", "preference", "experience");
const tea = { ...need("tea", "保留茶馆", "confirmed", "fixed"), fixedId: "tea-room" };
const lunch = need("lunch", "午饭你来选", "delegated", "support");
const photo = {
  ...need("photo", "拍照", "unresolved", "experience"),
  choice: { question: "想拍什么？", options: ["倒影", "街头"] },
};
const show = {
  ...need("show", "看演出", "unresolved", "experience"),
  choice: { question: "听什么？", options: ["民歌", "器乐"] },
};
const pending = {
  needs: [walk, lake, tea, lunch, photo, show],
  mode: "area",
  request: "guide",
  dates: [],
  limits: [{ maxWalkingMinutes: 30 }],
  purpose: "半日散步",
  flexible: "午饭代选",
  fixed: [{ id: "tea-room", name: "茶馆", evidence: "保留茶馆", reserved: false }],
  overview: "杭州",
  focus: ["西湖", "运河"],
} satisfies Brief;

test("the same brief distinguishes preferences, open decisions, delegation, fixed plans and constraints", () => {
  assert.deepEqual(checkNeeds(briefSchema.parse(pending), trip), []);
  assert.equal(
    briefSchema.safeParse({ ...pending, needs: [{ ...walk, decision: undefined }] }).success,
    false,
  );
  const proposal = {
    primary: "湖边",
    comparisons: [],
    choices: [
      { need: lunch.id, question: "想吃什么？", options: ["面", "饭"] },
      { need: tea.id, question: "去哪？", options: ["公园", "书店"] },
      { need: photo.id, question: "想拍什么？", options: ["水面", "小巷"] },
    ],
  };
  const view = question(proposal, pending.needs)!;
  assert.doesNotMatch(view.context, /想吃什么|去哪/);
  assert.match(view.context, /1A · 水面[\s\S]*2B · 器乐/);
  const invalid: Brief = {
    ...pending,
    needs: [
      { ...walk, decision: "preference" },
      { ...photo, decision: "delegated" },
      { ...show, choice: undefined },
    ],
  };
  const issues = checkNeeds(invalid, trip).join(" ");
  assert.match(issues, /walk.*决策/);
  assert.match(issues, /photo.*选项/);
  assert.match(issues, /show.*选项/);
});

const selected: Need = {
  ...need("photo", "1A", "confirmed", "experience"),
  origin: "decide",
  expectation: "拍倒影",
};
const decide = answered(undefined, pending.needs, "1A，演出都不要，换一批");
const partial = {
  ...pending,
  needs: [
    walk,
    lake,
    tea,
    lunch,
    selected,
    { ...show, choice: { question: "换成哪种？", options: ["话剧", "木偶戏"] } },
  ],
};

test("a reply must use its own displayed group and the user's words, not a proposal or another reply", () => {
  const replied = { ...trip, decide };
  assert.deepEqual(checkNeeds(partial, replied, pending), []);
  for (const quote of ["1A", "A", "器乐"]) {
    const other: Need = { ...selected, id: "show", quote };
    const invalid = { ...partial, needs: [...partial.needs.slice(0, -1), other] };
    assert.match(checkNeeds(invalid, replied, pending).join(), /show.*分组|show.*依据/);
  }
  assert.match(
    checkNeeds(
      { ...partial, needs: [...partial.needs, { ...lunch, id: "new", quote: "倒影" }] },
      replied,
      pending,
    ).join(),
    /new.*依据/,
  );
});

test("an extra choice discovered during research cannot settle another request", () => {
  const proposal = {
    primary: "走湖边",
    comparisons: [],
    choices: [{ need: lake.id, question: "偏好哪段？", options: ["山边", "市区"] }],
  };
  const answer = answered(proposal, pending.needs, "1A 和 3B");
  assert.deepEqual(answer.optionGroups, [
    { id: photo.id, codes: ["1A", "1B"] },
    { id: show.id, codes: ["2A", "2B"] },
    { id: lake.id, codes: ["3A", "3B"] },
  ]);
  const chosen: Need = {
    ...lake,
    decision: "confirmed",
    origin: "decide",
    quote: "3B",
    expectation: "市区湖边",
  };
  const needs = [walk, chosen, tea, lunch, selected, show];
  assert.deepEqual(checkNeeds({ ...pending, needs }, { ...trip, decide: answer }, pending), []);
  const invalid = { ...pending, needs: [...needs.slice(0, -1), { ...chosen, id: show.id }] };
  assert.match(checkNeeds(invalid, { ...trip, decide: answer }, pending).join(), /show.*分组/);
  const typo = answered(proposal, pending.needs, "11A 和 3B");
  assert.match(
    checkNeeds({ ...pending, needs }, { ...trip, decide: typo }, pending).join(),
    /photo.*分组/,
  );
});

test("refine can delegate, reject or change plans while preserving the unrelated first answer", () => {
  const refine = answered(undefined, partial.needs, "演出你定，午饭自理，步行最多20分钟");
  const revised: Brief = {
    ...partial,
    limits: [{ maxWalkingMinutes: 20 }],
    needs: [
      { ...walk, origin: "refine", quote: "步行最多20分钟", expectation: "最多走20分钟" },
      { ...lake, query: "西湖景色" },
      tea,
      { ...need("lunch", "午饭自理", "excluded", "excluded"), origin: "refine" },
      selected,
      { ...need("show", "演出你定", "delegated", "experience"), origin: "refine" },
    ],
  };
  const current = { ...trip, decide, refine };
  assert.deepEqual(checkNeeds(revised, current, partial, pending), []);
  for (const edit of [
    { ...selected, actor: "同行者" },
    { ...selected, expectation: "改拍街头" },
    { ...selected, decision: "delegated" as const },
    photo,
  ]) {
    const needs = revised.needs!.map((n) => (n.id === "photo" ? edit : n));
    assert.match(
      checkNeeds({ ...revised, needs }, current, partial, pending).join(),
      /photo.*保留/,
    );
  }
});

test("an unauthorized intermediate edit cannot become the baseline after a second question", () => {
  const refine = answered(undefined, partial.needs, "B");
  const current = { ...trip, decide, refine };
  const resolved: Need = {
    ...need("show", "B", "confirmed", "experience"),
    origin: "refine",
    expectation: "木偶戏",
  };
  const replaced: Need = { ...lake, decision: "confirmed", expectation: "一定要去西湖" };
  const altered = {
    ...partial,
    limits: [{ maxWalkingMinutes: 120 }],
    needs: partial.needs.map((n) => (n.id === lake.id ? replaced : n)),
  };
  const issues = checkNeeds(
    { ...altered, needs: [...altered.needs.slice(0, -1), resolved] },
    current,
    altered,
    pending,
  ).join();
  assert.match(issues, /lake.*保留/);
  assert.match(issues, /步行上限/);
  const restored = { ...pending, needs: [walk, lake, tea, lunch, selected, resolved] };
  assert.deepEqual(checkNeeds(restored, current, altered, pending), []);
  assert.match(
    checkNeeds({ ...restored, mode: "free" }, current, altered, pending).join(),
    /适用范围/,
  );
  const swapped = { ...restored, fixed: [{ ...pending.fixed[0]!, reserved: true }] };
  assert.match(checkNeeds(swapped, current, altered, pending).join(), /tea.*保留/);
});
