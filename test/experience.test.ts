import assert from "node:assert/strict";
import test from "node:test";
import { auditInput, auditIssues, auditSchema, type Audit } from "../src/audit.ts";
import { guideSchema, type EditorialReview, type Review } from "../src/contract.ts";
import { approvedCopy, editGuide } from "../src/edition.ts";
import { renderGuide } from "../src/deliver.ts";
import { checkGuide } from "../src/validate.ts";

// A fictional venue. These exercises test the review and delivery contracts, not model skill.
const trip = {
  prompt: "我想拍河岸夜景，另给一个人多时的备选。",
  notes: [],
  today: "2026-12-30",
  turns: [
    {
      turnId: "turn-1",
      question: "怎样回住处？",
      context: "回程",
      candidates: ["走路", "接驳"],
      answer: "我偏爱接驳，不要开车。",
    },
  ],
  changes: [
    {
      turnId: "turn-1",
      field: "anchors.transport",
      before: null,
      after: '"bus"',
      quote: "我偏爱接驳",
    },
  ],
};

const claim = "夜间接驳从北口发车";
const quote = "试行期间，夜间接驳从北口发车。";
const camera = "等效 35 mm，手持可从 1/60 秒试拍，灯太亮可试 -0.7 EV。";
const guide: Review = {
  brief: {
    mode: "area",
    purpose: "拍河岸夜景",
    request: "guide",
    flexible: "拍不到灯影可拍桥洞",
    dates: [],
    fixed: [],
    limits: [],
    overview: "青湾",
    focus: ["河岸亮灯", "青湾回程"],
    needs: [
      {
        id: "photo",
        actor: "本人",
        task: "experience",
        decision: "confirmed",
        origin: "prompt",
        quote: "拍河岸夜景",
        expectation: "拍到灯影",
      },
      {
        id: "backup",
        actor: "本人",
        task: "alternative",
        decision: "confirmed",
        origin: "prompt",
        quote: "人多时的备选",
        expectation: "保留河岸主题",
      },
      {
        id: "bus",
        actor: "本人",
        task: "support",
        decision: "preference",
        origin: "turn-1",
        quote: "我偏爱接驳",
        expectation: "晚间回程",
      },
    ],
  },
  research: {
    pages: [
      {
        id: "notice",
        text: quote,
        retrievedAt: "2026-12-30T12:00:00Z",
        url: "https://example.org/notice",
        truncated: false,
      },
    ],
    gaps: [],
  },
  draft: {
    title: "青湾的灯影",
    intro: "趁天还有余光，沿河找倒影。",
    places: [],
    preparation: [{ label: "入住", body: "晚到先核对入住截止，来不及就先办入住再出门。" }],
    activities: [
      {
        id: "bank",
        name: "河岸夜景",
        features: ["photography"],
        summary: "看水面从天光过渡到灯影。",
        why: "能同时拍到水面和屋檐。",
        how: "站在桥头公共步道宽处，用栏杆做前景。",
        facts: [],
        notes: [
          { label: "如何曝光", body: camera },
          { label: "等不到灯光怎么办", body: "天色转暗仍未亮灯就拍剪影，保住余光，放弃灯影。" },
        ],
        risks: ["人多时不要挡路"],
        check: "天还亮时到位，先找能看到水面的空位。",
      },
      {
        id: "arch",
        name: "桥洞剪影",
        features: ["photography"],
        summary: "换到同岸拍剪影。",
        why: "人多也能避开正面机位。",
        how: "沿步道退到空处，用桥洞框住天空。",
        facts: [],
        notes: [{ label: "下雨时", body: "雨大就结束拍摄，退回有遮挡处。" }],
        risks: [],
        check: "留出通行空间。",
      },
      {
        id: "lantern",
        name: "檐下灯光",
        features: ["photography"],
        summary: "顺路拍一张灯笼与屋檐的细部。",
        why: "保留一个近景。",
        how: "在步道上抬高镜头，避开行人。",
        facts: [],
        notes: [{ label: "收尾", body: "拍一张就继续走。" }],
        risks: [],
        check: "若没有亮灯就略过。",
      },
    ],
    arrangements: [
      {
        id: "main",
        activityId: "bank",
        idea: "日落前到位。",
        durationMinutes: 40,
        transferMinutes: 0,
        walkingMinutes: 5,
        alternatives: ["other"],
      },
      {
        id: "other",
        activityId: "arch",
        idea: "桥头拥挤时沿同岸走五分钟，少拍一组，离开时间不变。",
        durationMinutes: 30,
        transferMinutes: 5,
        walkingMinutes: 5,
      },
      {
        id: "extra",
        activityId: "lantern",
        idea: "回程有余量时才去。",
        durationMinutes: 5,
        transferMinutes: 0,
        walkingMinutes: 2,
        optional: true,
      },
    ],
    groups: [
      {
        id: "river",
        title: "河岸",
        advice: "回程前收好器材。",
        pool: ["main", "other", "extra"],
        selected: ["main"],
      },
    ],
    routes: [
      {
        groupId: "river",
        start: "桥头",
        end: "住宿区",
        core: ["main"],
        legs: [
          {
            label: "北口接驳回住处",
            basis: "source",
            kind: "shuttle",
            minMinutes: 20,
            maxMinutes: 30,
            condition: "先核实末班，赶不上就缩短停留，沿来路步行回住处。",
            fact: { sourceId: "notice", claim, quote },
          },
        ],
      },
    ],
  },
};

const accepted: Audit = {
  issues: [],
  stress: {
    earlyReturn: "先拍剪影再回北口。",
    transportChange: "改为步行须重算到达住处所需时间。",
    removeOptions: "删除桥洞备选仍可拍河岸灯影。",
  },
  checks: [
    {
      id: "photo",
      outcome: "fulfilled",
      evidence: [
        { target: "arrangement-main", quote: "用栏杆做前景" },
        { target: "arrangement-extra", quote: "有余量时才去" },
      ],
    },
    {
      id: "backup",
      outcome: "fulfilled",
      evidence: [{ target: "arrangement-other", quote: "桥头拥挤时" }],
    },
    {
      id: "bus",
      outcome: "fulfilled",
      evidence: [
        { target: "arrangement-main", quote: claim },
        { target: "guide", quote: "先核实末班" },
      ],
    },
  ],
};

test("review sees changes and route claims while an offline reader can find the actions without private records", () => {
  assert.deepEqual(checkGuide(guide), []);
  assert.deepEqual(auditIssues(guide, auditSchema.parse(accepted)), []);
  const packet = JSON.parse(auditInput(trip, guide));
  assert.deepEqual(packet.trip.changes, trip.changes);
  assert.deepEqual(packet.trip.turns, trip.turns);
  assert.deepEqual(packet.routes[0].legs[0].fact, { sourceId: "notice", claim });
  const reader = guideSchema.parse(packet.reader);
  assert.deepEqual(reader.groups[0]!.selected, ["main"]);
  for (const copy of [renderGuide(reader), JSON.stringify(reader)]) {
    assert.doesNotMatch(copy, /我偏爱接驳|turn-1|试行期间|"routes"/);
    for (const action of [
      "日落前到位",
      camera,
      "仍未亮灯就拍剪影",
      "桥头拥挤时沿同岸走五分钟",
      "雨大就结束拍摄",
      "先办入住",
      "先核实末班",
      claim,
    ]) {
      assert.ok(copy.includes(action), action);
    }
  }
});

test("neither an activity title nor the other choice's directions satisfy an experience review", () => {
  const result = structuredClone(accepted);
  const main = result.checks[0]!.evidence;
  main[0]!.quote = "河岸夜景";
  main.push(...result.checks[1]!.evidence);
  assert.match(auditIssues(guide, result).join(), /photo.*现场做法/);
  main[0]!.quote = "手持可从";
  assert.deepEqual(auditIssues(guide, result), []);
  result.checks[1]!.evidence[0]!.quote = "桥洞剪影";
  assert.match(auditIssues(guide, result).join(), /backup.*现场做法/);
});

test("the independent reviewer must examine route changes and cite only visible transport facts", () => {
  const result = structuredClone(accepted);
  assert.equal(
    auditSchema.safeParse({ ...result, stress: { earlyReturn: "不晚走" } }).success,
    false,
  );
  delete result.stress;
  assert.match(auditIssues(guide, result).join(), /提前返程.*交通改变.*删除备选/);
  result.stress = accepted.stress!;
  result.checks[2]!.evidence[0]!.quote = quote;
  assert.match(auditIssues(guide, result).join(), /bus.*成稿依据/);
});

test("edition review sees the locked risk behind a repeated tip", () => {
  const original = structuredClone(guide.draft);
  const first = original.activities[0]!;
  const risk = "过度数码变焦会损失细节。";
  first.risks = [risk];
  const draft = editGuide(original, {
    activities: [{ id: first.id, notes: [...first.notes, { label: "手机拍摄", body: risk }] }],
    groups: [],
  })!;
  const packet = JSON.parse(auditInput(trip, { ...guide, draft }, approvedCopy(original)));
  const before = packet.approvedCopy.activities[0];
  assert.deepEqual(before.risks, [risk]);
  assert.equal(before.check, first.check);
  assert.deepEqual(before.notes, first.notes);
  assert.equal(packet.reader.activities[0].notes.at(-1).body, risk);
  assert.doesNotMatch(JSON.stringify(packet.approvedCopy), /"quote"/);
});

test("editing preserves units and signed exposure, and old evidence must match the new copy", () => {
  const edit = (body: string) =>
    editGuide(guide.draft, {
      activities: [
        { id: "bank", notes: [{ label: "试拍参数", body }, guide.draft.activities[0]!.notes[1]!] },
      ],
      groups: [],
    });
  for (const changed of ["35 mm", "1/60 秒", "-0.7 EV"]) {
    const other = camera.replace(
      changed,
      changed.replace("mm", "m").replace("秒", "分钟").replace("-", "+"),
    );
    assert.equal(edit(other), undefined);
  }
  const draft = edit(camera.replace("手持可从", "手持先用"))!;
  assert.ok(draft);
  const result = structuredClone(accepted);
  result.checks[0]!.evidence[0]!.quote = "手持可从";
  assert.deepEqual(auditIssues(guide, result), []);
  assert.match(auditIssues({ ...guide, draft }, result).join(), /photo.*成稿依据/);
});

test("a conditional answer identifies an unresolved decision and a reader-visible way forward", () => {
  const brief = structuredClone(guide.brief);
  brief.needs = [
    {
      ...brief.needs![2]!,
      decision: "unresolved",
      choice: { question: "怎么走？", options: ["步行", "接驳"] },
    },
  ];
  const review: EditorialReview = {
    brief,
    research: { gaps: [], pages: [] },
    draft: {
      decision: "conditional",
      title: "返程建议",
      conclusion: "交通方式未定",
      next: "确定交通后再核算",
      options: [{ name: "接驳", tradeoff: "省脚力", condition: "先核实末班能否赶上", facts: [] }],
    },
  };
  const result: Audit = {
    checks: [
      { id: "bus", outcome: "fulfilled", evidence: [{ target: "option-1", quote: "先核实末班" }] },
    ],
    issues: [],
  };
  assert.match(auditIssues(review, result).join(), /条件化建议.*缺口/);
  result.checks[0]!.outcome = "gap";
  assert.deepEqual(auditIssues(review, result), []);
  result.checks[0]!.evidence[0]!.quote = "接驳";
  assert.match(auditIssues(review, result).join(), /待核事项/);
});
