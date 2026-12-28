import { z } from "@intloom/loom-sdk/zod";

export const text = z.string().trim().min(1);
const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const window = z.strictObject({ start: time, end: time });
const minutes = z.int().min(0).max(1440);
const date = z.iso.date();
const mode = z.enum(["day", "area", "free"]);

export const briefSchema = z.strictObject({
  purpose: text,
  flexible: text,
  mode,
  dates: z.array(date),
  fixed: z.array(
    z.strictObject({
      id,
      name: text,
      evidence: text.describe("原输入或回答中的连续原句，供本地核对"),
      date: date.optional(),
      window: window.optional(),
      reserved: z.boolean(),
    }),
  ),
  limits: z.array(
    z.strictObject({
      date,
      available: window.optional(),
      maxWalkingMinutes: minutes.optional(),
    }),
  ),
  overview: text.max(160).describe("仅公开地名、时令、节庆展览和年份"),
  focus: z
    .array(text.max(160))
    .min(2)
    .max(6)
    .describe("重点及不同备选各自的公开检索词，含预约及场次"),
});
export type Brief = z.infer<typeof briefSchema>;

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
const quote = text.min(6).max(350).describe("read 原文连续短摘，交付前移除");
const detail = z.strictObject({ claim: text, quote });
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
  hours: window.optional().describe("常规开放区间，须见于本条引文"),
});
const place = z.strictObject({
  id,
  name: text,
  area: text,
  location: text,
  point: z
    .strictObject({
      system: z.enum(["WGS84", "GCJ02", "BD09"]),
      precision: z.enum(["entrance", "area"]),
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
      sourceId: id,
    })
    .optional(),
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
  check: text.describe("只留影响选择的一项待核条件或到场判断，如座位实际视野。不要例行要求询问工作人员"),
});
const arrangement = z.strictObject({
  id,
  activityId: id,
  idea: text,
  suggested: window.optional(),
  session: window.optional(),
  announcement: announcement.optional(),
  fixedId: id.optional(),
  durationMinutes: minutes.min(1),
  walkingMinutes: minutes,
  transferMinutes: minutes,
  returnReason: text.min(8).optional(),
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
});
export type Draft = z.infer<typeof draftSchema>;
export type Page = {
  id: string;
  url: string;
  retrievedAt: string;
  truncated: boolean;
  text: string;
};
export type Research = { pages: Page[]; gaps: string[]; unavailable?: boolean };
export type Review = {
  brief: Brief;
  research: Research;
  draft: Draft;
  words?: string[];
  notes?: string[];
  topics?: string[];
};

// The reader receives references and display facts, never research text or the user's evidence.
export const guideSchema = draftSchema.extend({
  schemaVersion: z.literal(1),
  version: z.string().regex(/^[a-f0-9]{64}$/),
  mode,
  example: z.boolean(),
  availability: z.literal("unknown"),
  groups: z.array(group.extend({ unordered: z.boolean() })).min(1),
  activities: z.array(activity.extend({ facts: z.array(proof.omit({ quote: true })) })).min(1),
  arrangements: z
    .array(
      arrangement.omit({ fixedId: true }).extend({
        announcement: announcement
          .omit({ quote: true })
          .extend({
            details: z.array(detail.omit({ quote: true })).min(1),
          })
          .optional(),
        retained: z.boolean(),
        fixedWindow: window.optional(),
        booking: z
          .strictObject({ basis: z.enum(["user", "simulated"]), window: window.optional() })
          .optional(),
      }),
    )
    .min(1),
  sources: z.array(
    z.strictObject({
      id,
      url: z.httpUrl(),
      retrievedAt: z.iso.datetime({ offset: true }),
      truncated: z.boolean(),
    }),
  ),
  gaps: z.array(text),
});
export type Guide = z.infer<typeof guideSchema>;
