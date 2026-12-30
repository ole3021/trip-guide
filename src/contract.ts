import { readerIssues } from "./reader.ts";
import { pointSchema, type Point } from "./gazetteer.ts";
import { z } from "zod";

export const text = z.string().trim().min(1);
const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const window = z.strictObject({ start: time, end: time });
const minutes = z.int().min(0).max(1440);
const date = z.iso.date();
const day = z.int().positive();
const mode = z.enum(["day", "area", "free"]);

export const requestIndex = z
  .array(
    z.strictObject({
      id,
      quote: text.describe("原输入或附件的一段连续原文"),
      open: z.boolean().describe("尚未决定且不同方向会实质影响交付的委托"),
    }),
  )
  .min(1)
  .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, "每项委托需要独立标识");

export const choiceSchema = z.strictObject({
  question: text.max(100),
  options: z
    .array(text.max(120))
    .min(2)
    .max(4)
    .refine((items) => new Set(items).size === items.length, "给出不同的取舍"),
});

export const needsSchema = z
  .array(
    z.strictObject({
      id,
      actor: text.describe("仅填写适用人群或同行角色，不写身份信息、行程天数、日期及时间"),
      origin: z.string().regex(/^(?:prompt|notes|turn-[1-9]\d*)$/),
      fields: z
        .array(z.enum(["dates", "dayCount", "mode", "limits", "budget", "request"]))
        .optional()
        .describe("这条原话直接约束或授权改变的字段，不从其他选择推断"),
      quote: text.describe("从 origin 逐字摘取连续原话，选项序号取用户回答"),
      task: z.enum([
        "experience",
        "alternative",
        "answer",
        "fixed",
        "support",
        "constraint",
        "background",
        "excluded",
      ]),
      decision: z
        .enum([
          "constraint",
          "preference",
          "confirmed",
          "delegated",
          "unresolved",
          "excluded",
          "background",
        ])
        .describe(
          "用户给定的硬约束、偏好、已决定、明确授权代选、待选择、排除或背景。不得用提案代替用户决定",
        ),
      expectation: text.describe("当前有效决定与完成条件，结合当时展示的选项解释序号和组合"),
      choice: choiceSchema.optional(),
      fixedId: id.optional(),
      query: text.max(160).optional().describe("改变此项取舍的一条公开查询，无需检索时省略"),
    }),
  )
  .min(1);
export type Need = z.infer<typeof needsSchema>[number];

export const briefSchema = z.strictObject({
  needs: needsSchema.optional(),
  region: text.max(100).optional().describe("稳定的公开地理范围，换目的地才改变"),
  anchors: z
    .strictObject({
      destination: id.nullable(),
      transport: id.nullable(),
    })
    .optional()
    .describe("指向目的地与交通的需求 id。仅当与委托无关时用 null"),
  budget: text.optional().describe("用户给出的预算边界和范围，不作推算"),
  stop: text.optional().describe("明确不想再回答时，摘录对应的本轮原话"),
  rejected: text.optional().describe("本轮否决的原话，包含用户说出的理由"),
  openChecks: z.array(z.strictObject({ day, condition: text })).optional(),
  conditional: z.array(text).optional().describe("由工作流登记的待决条件"),
  purpose: text,
  flexible: text,
  mode,
  request: z.enum(["guide", "comparison", "question"]).optional(),
  dates: z.array(date),
  dayCount: day.optional().describe("仅按天且日期未定时填写总天数，dates 留空"),
  fixed: z.array(
    z.strictObject({
      id,
      name: text,
      evidence: text.describe("原输入或回答中的连续原句，供本地核对"),
      date: date.optional(),
      day: day.optional().describe("仅按天且日期未定时使用，从 1 起"),
      window: window.optional(),
      entryTime: time.optional().describe("原文只给一个入场时刻时填写，不能推定结束时刻"),
      reserved: z.boolean(),
    }),
  ),
  limits: z.array(
    z.strictObject({
      date: date.optional().describe("有日历时按日期"),
      day: day.optional().describe("按天且日期未定时，从 1 起。每天都适用的限制可省略 day"),
      scope: z
        .enum(["full", "onsite"])
        .optional()
        .describe("默认含往返，仅明确限制游览时填 onsite"),
      available: window.optional(),
      maxMinutes: minutes
        .min(1)
        .optional()
        .describe("用户明确的整段可用分钟，含移动时间，无须虚构起止时刻"),
      maxWalkingMinutes: minutes.optional(),
      maxDrivingMinutes: minutes
        .optional()
        .describe("仅明确的全日或整条路线累计纯驾驶硬上限，不用于单程或连续驾驶"),
      maxCyclingMinutes: minutes.optional().describe("全日或整条路线累计骑行转场硬上限"),
      maxTransitMinutes: minutes.optional().describe("全日或整条路线累计乘车船硬上限，不含等待"),
    }),
  ),
  overview: text.max(160).describe("仅公开地名、时令、节庆展览和年份"),
  experience: z.array(text.max(160)).max(2).optional(),
  focus: z
    .array(text.max(160))
    .min(2)
    .max(6)
    .describe("按重要性排序，每条只查一个对象的一项条件，关键词要短"),
});
export type Brief = z.infer<typeof briefSchema>;

// A first pass before researching a detailed itinerary. No clock times are invented.
export const outlineSchema = z.array(
  z.strictObject({
    start: text,
    end: text,
    coreMinutes: minutes.describe("含核心活动与内部移动"),
    travelMinutes: minutes.describe("抵达和返程，住宿时算到住处"),
    reserveMinutes: minutes.describe("额外用餐、休息及缓冲"),
    condition: text,
    criticalUnknown: text
      .optional()
      .describe(
        "主线依赖但待查证的外部事实、影响和核查办法。临行才可判断的变化和触发措施写入 condition",
      ),
  }),
);

const note = z.strictObject({ label: text, body: text });
export const featureLabels = {
  relax: "休憩",
  food: "美食",
  tea: "品茶",
  coffee: "咖啡",
  photography: "摄影",
  scenery: "赏景",
  stroll: "漫步",
  hiking: "徒步",
  exhibition: "看展",
  performance: "演出",
  heritage: "访古",
  festival: "节庆",
  boat: "游船",
  market: "市集",
  craft: "手作",
  interactive: "互动",
} as const;
export type Feature = keyof typeof featureLabels;
const feature = z.enum(Object.keys(featureLabels) as Feature[]);
const unique = (ids: string[]) => ids.length === new Set(ids).size;
const quote = text
  .min(6)
  .max(350)
  .describe(
    "原文短摘。长引文可用 @span(起始原文|||结束原文) 定位，两端各至少6字符且各自唯一，展开最多350字符。",
  );
const detail = z.strictObject({ claim: text, quote });
// A hypothetical area, deliberately coarse. No geocoding or network access.
// A fixed offset is only meaningful within one time regime.
const sampleDate = z.iso.date().regex(/^(?:18|19|20|21)\d\d-/);
export const lightSample = z
  .strictObject({
    latitude: z.int().min(-90).max(90),
    longitude: z.int().min(-180).max(180),
    utcOffsetMinutes: z.int().min(-720).max(840),
    start: sampleDate,
    end: sampleDate.optional(),
  })
  .refine(({ start, end = start }) => {
    const elapsed = Date.parse(end) - Date.parse(start);
    return elapsed >= 0 && elapsed < 366 * 86400000;
  }, "日照样本须按日期正序，含首尾不超过 366 天")
  .describe(
    "日照敏感时段的区域试算。取整度，东经北纬为正，UTC 时差分钟，同一时差内选代表日期或不超过一年的季节范围。不是出行日期或地点定位。",
  );

export const solarEvent = z.enum(["dawn", "sunrise", "sunset", "dusk"]);

const route = z.strictObject({
  light: lightSample.optional(),
  groupId: id,
  start: text,
  end: text,
  trialStart: time
    .optional()
    .describe(
      "仅 day 有序路线的建议动身时刻。主线、精简和替代都从此时起算，不能代替班次或预约依据",
    ),
  resolves: z
    .array(id)
    .optional()
    .describe("本组经过核实可解除 openChecks 的来源 ID，必须有本组事实对应"),
  endAtLastStop: z.boolean().optional().describe("行程范围确实止于最后一站，无离场或返程"),
  core: z.array(id).min(1).optional().describe("不可省略的首选安排"),
  reduced: z
    .strictObject({
      omit: z.array(id).min(1),
      condition: text.describe("何时删减、改走路径及影响，保留其余转场预算"),
    })
    .optional(),
  legs: z.array(
    z.strictObject({
      kind: z.enum(["travel", "parking", "shuttle", "wait", "meal", "rest", "buffer"]),
      label: text.describe("公开区段与具体方式"),
      category: z
        .enum(["driving", "walking", "cycling", "transit"])
        .optional()
        .describe("纯移动段的交通方式。核算分项时将同组 travel、shuttle 全部分类，餐休与等待分开"),
      before: id.optional().describe("计入此首选的转场，省略则为最后一站之后"),
      minMinutes: minutes,
      maxMinutes: minutes.min(1),
      walkingMinutes: minutes.optional().describe("入段步行已计入对应安排，末段另加"),
      notBefore: time.optional().describe("首班等最早可出发时刻，须有对应交通依据"),
      departBy: time.optional().describe("末班等最晚出发时刻，须有对应交通依据"),
      condition: text.describe("适用前提、变化后果及调整"),
      basis: z.enum(["source", "estimate", "unknown"]),
      fact: detail.extend({ sourceId: id }).optional(),
      check: text.optional(),
      fallback: z
        .strictObject({ action: text, maxMinutes: minutes.min(1) })
        .optional()
        .describe("条件未核时，独立成立且不超出本段预留的替代做法"),
    }),
  ),
});
export type Route = z.infer<typeof route>;
const announcement = z.strictObject({
  sourceId: id,
  first: date,
  last: date,
  quote: quote.describe("同一公告中的完整起止日期和场次时间"),
  details: z.array(detail).min(1),
  caveat: text,
});
const proof = detail.extend({
  sourceId: id,
  kind: z.enum(["standing", "historical", "background"]),
  lastAdmission: time.optional().describe("停止入场的时刻，原文须明确区分闭馆与入场"),
  hours: window.optional().describe("常规开放区间，须见于本条引文"),
});
// Model replies may include obsolete numeric guesses. Only Code can supply a map point.
const place = z.object({
  id,
  name: text,
  city: text.optional(),
  reference: z.strictObject({ landmark: text, region: z.enum(["mainland", "other"]) }).optional(),
  area: text,
  location: text,
});
const activity = z.strictObject({
  id,
  placeId: id.optional(),
  name: text,
  summary: text.max(160),
  features: z.array(feature).min(1).max(3).refine(unique, "特点重复").meta({ uniqueItems: true }),
  why: text,
  how: text,
  notes: z.array(note).min(1),
  facts: z.array(proof),
  risks: z.array(text).describe("读者需考虑的限制，简短描述"),
  check: text.describe(
    "只留影响选择的一项待核条件或到场判断，突出改变决定的前提。不要例行要求询问工作人员",
  ),
});
const arrangement = z.strictObject({
  id,
  activityId: id,
  idea: text,
  suggested: window.optional(),
  session: window.optional(),
  announcement: announcement.optional(),
  fixedId: id.optional(),
  optional: z.boolean().optional().describe("有余量才考虑，不能默认选中"),
  durationMinutes: minutes.min(1),
  walkingMinutes: minutes,
  transferMinutes: minutes,
  returnReason: text.min(8).optional(),
  pending: text.optional().describe("仅限核实关键参加条件后才可考虑的候选，说明前提"),
  alternatives: z
    .array(id)
    .min(1)
    .refine(unique, "备选重复")
    .meta({ uniqueItems: true })
    .optional(),
});
const group = z.strictObject({
  id,
  title: text,
  date: date.optional(),
  advice: text,
  unordered: z.boolean().optional(),
  pool: z.array(id).min(1),
  selected: z.array(id),
});
export const draftSchema = z.strictObject({
  title: text,
  intro: text,
  preparation: z.array(note),
  places: z.array(place),
  activities: z.array(activity).min(1),
  arrangements: z.array(arrangement).min(1),
  groups: z.array(group).min(1),
  routes: z.array(route).optional(),
});
export type Draft = z.infer<typeof draftSchema>;

// Only the planner can request arithmetic. A concrete number is an assertion
// that routeFindings must still check, even if it differs from the leg sum.
export const planningDraftSchema = draftSchema
  .extend({
    arrangements: z
      .array(
        arrangement.extend({
          transferMinutes: z
            .union([minutes, z.literal("derive")])
            .describe(
              "有序首选有绑定入段时可填 derive，按本组 before 指向它的区段上限求和。其余填分钟数。",
            ),
        }),
      )
      .min(1),
  })
  .transform((draft, ctx): Draft => {
    const arrangements = draft.arrangements.map((visit, index) => {
      const { id, transferMinutes } = visit;
      if (transferMinutes !== "derive") return { ...visit, transferMinutes };
      const owners = draft.groups.filter((g) => g.selected.includes(id));
      const group = owners[0];
      const routes = draft.routes?.filter((r) => r.groupId === group?.id) ?? [];
      const incoming = routes[0]?.legs.filter((leg) => leg.before === id) ?? [];
      const total = incoming.reduce((sum, leg) => sum + leg.maxMinutes, 0);
      if (
        !group ||
        group.unordered ||
        owners.length !== 1 ||
        group.selected.filter((key) => key === id).length !== 1 ||
        draft.arrangements.filter((a) => a.id === id).length !== 1 ||
        draft.groups.filter((g) => g.id === group.id).length !== 1 ||
        routes.length !== 1 ||
        !incoming.length ||
        !minutes.safeParse(total).success
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["arrangements", index, "transferMinutes"],
          message: "derive 需要唯一有序首选和对应路线，且有绑定入段，合计不超过 1440 分钟。",
        });
        return z.NEVER;
      }
      return { ...visit, transferMinutes: total };
    });
    return { ...draft, arrangements };
  });

export type Page = {
  id: string;
  url: string;
  lookup?: "overview" | "reference" | "experience";
  publishedAt?: string;
  retrievedAt: string;
  truncated: boolean;
  text: string;
};
export type Research = {
  pages: Page[];
  gaps: string[];
  diagnostics?: string[];
  sourceCount?: number;
  checks?: {
    query: string;
    status: "deferred" | "unavailable" | "failed" | "no_page" | "read";
    sourceIds: string[];
  }[];
  requests?: number;
  unavailable?: boolean;
};
export type Review = {
  brief: Brief;
  research: Research;
  draft: Draft;
  points?: Record<string, Point>;
  words?: string[];
  notes?: string[];
};

// The reader receives references and display facts, never research text or the user's evidence.
const guideShape = draftSchema.omit({ routes: true }).extend({
  schemaVersion: z.literal(3),
  dayCount: day.optional(),
  places: z.array(
    place.omit({ reference: true }).strict().extend({ point: pointSchema.optional() }),
  ),
  version: z.string().regex(/^[a-f0-9]{64}$/),
  mode,
  example: z.boolean(),
  availability: z.literal("unknown"),
  groups: z.array(group.extend({ unordered: z.boolean() })).min(1),
  activities: z.array(activity.extend({ facts: z.array(proof.omit({ quote: true })) })).min(1),
  arrangements: z
    .array(
      arrangement.omit({ fixedId: true, optional: true }).extend({
        announcement: announcement
          .omit({ quote: true })
          .extend({
            details: z.array(detail.omit({ quote: true })).min(1),
          })
          .optional(),
        retained: z.boolean(),
        fixedWindow: window.optional(),
        entryTime: time.optional(),
        booking: z
          .strictObject({ basis: z.enum(["user", "simulated"]), window: window.optional() })
          .optional(),
      }),
    )
    .min(1),
  sources: z.array(
    z.strictObject({
      id,
      url: z.url({ protocol: /^https?$/ }),
      retrievedAt: z.iso.datetime({ offset: true }),
      truncated: z.boolean(),
    }),
  ),
  gaps: z.array(text),
});
export type Guide = z.infer<typeof guideShape>;
export const guideSchema = guideShape.superRefine((guide, ctx) => {
  for (const message of readerIssues(guide)) ctx.addIssue({ code: "custom", message });
});

// In free advice a verb followed by a document can look like a credential
// label. Leave the entire field alone if it could contain a value, even in
// another sentence. Only a single letter embedded in prose (e.g. A厅) is
// allowed. The rewritten instruction still goes through public checks.
const adviceText = text.transform((value) => {
  if (
    !value.includes("确认凭证") ||
    /[^\p{Script=Han}，。！？；、A-Za-z]|[A-Za-z](?!\p{Script=Han})|[号號码碼密]|口令|暗语|[零〇一二三四五六七八九十百千壹贰叁肆伍陆柒捌玖拾]{2}/u.test(
      value,
    ) ||
    /(?:的|本人|个人|您的?|我的?|他的?|她的?)确认凭证/u.test(value)
  )
    return value;
  return value.replace(
    /(^|[。！？；])([\p{Script=Han}，]{0,90}(?:请|需|须|等|向|经|若|待|只有|先|应)[\p{Script=Han}]{0,32})确认(?=凭证(?:能否|是否|可|需|须|应|有效)[\p{Script=Han}]{1,32}(?:[。！？；]|$))/gu,
    "$1$2核实",
  );
});

// A decision can test a candidate chain without creating an executable H5 itinerary.
// The model supplies inputs only. Elapsed time, cutoffs and conflicts are derived.
export const timingSchema = z.strictObject({
  light: lightSample.optional(),
  day: day.describe("第几天，从 1 开始"),
  from: text,
  to: text,
  start: time.optional().describe("题设或本项引文给出的起算时刻，与 trialStart 二选一"),
  trialStart: time
    .optional()
    .describe(
      "仅 conditional 可建议的出发时刻，须有 gate。只用于试算，不能作为班次、预约或不可行依据",
    ),
  steps: z
    .array(
      z.strictObject({
        label: text.describe("动作和地点。不填时长或计算结果"),
        category: z
          .enum([
            "driving",
            "walking",
            "cycling",
            "transit",
            "activity",
            "rest",
            "waiting",
            "buffer",
          ])
          .optional()
          .describe("需单独核算的项目。所有同类段用同一类别，含义不同的动作分段"),
        basis: z
          .enum(["given", "estimate", "source", "unknown"])
          .describe("题设、估算、引用原文、未知"),
        minMinutes: minutes,
        maxMinutes: minutes.nullable().describe("确定时与下限相同，未知填 null"),
        anchor: text
          .optional()
          .describe(
            "只写事件名，不写数字时长和钟点。提前准备的分钟数另列步骤。系统按相邻事件分段核算",
          ),
        reachBy: solarEvent
          .optional()
          .describe("在区域样本最早的日照事件前完成此步。仅条件试算，准备提前量另列"),
        waitUntil: solarEvent
          .optional()
          .describe(
            "按样本早晚范围等到日照事件再开始此步，按最晚核算余量。仅条件试算，不能用作班次或亮灯依据",
          ),
        notBefore: time.optional().describe("实际可开始的下界，如首班"),
        startBy: time.optional().describe("最晚开始"),
        finishBy: time.optional().describe("最晚完成"),
        fixedId: id.optional().describe("属于某项固定活动时关联，自动应用其入场限制"),
        onsite: z.boolean().optional().describe("仅区分现场与全程时填写，标记连续现场范围"),
      }),
    )
    .min(1)
    .max(64),
  gate: z
    .strictObject({
      check: adviceText.describe("采用前核实哪些前提、向谁核实或如何判断"),
      fallback: adviceText.describe("未满足时怎么做、代价及对后程的影响"),
    })
    .optional(),
});
export type Timing = z.infer<typeof timingSchema>;

export const decisionSchema = z.strictObject({
  decision: z.enum(["comparison", "question", "infeasible", "conditional"]),
  title: text,
  conclusion: adviceText,
  options: z
    .array(
      z.strictObject({
        name: text,
        tradeoff: adviceText,
        condition: adviceText,
        timing: timingSchema.optional(),
        facts: z.array(detail.extend({ sourceId: id })),
      }),
    )
    .min(1),
  next: adviceText,
});
export type Decision = z.infer<typeof decisionSchema>;
export type EditorialReview = Omit<Review, "draft"> & { draft: Draft | Decision };
