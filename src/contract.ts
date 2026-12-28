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
  focus: z.array(text.max(160)).min(2).max(6).describe("重点及不同备选各自的公开检索词，含预约及场次"),
});
export type Brief = z.infer<typeof briefSchema>;

const note = z.strictObject({ label: text, body: text });
const proof = z.strictObject({
  sourceId: id,
  kind: z.enum(["announced", "standing", "historical", "background"]),
  claim: text,
  quote: text.min(6).max(350).describe("read 原文连续短摘，交付前移除"),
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
  why: text,
  how: text,
  notes: z.array(note).min(1),
  facts: z.array(proof),
  risks: z.array(id).describe("限制标签，同一风险统一命名，如 venue-closed"),
  check: text.describe("尚未核实的事、何时向谁确认"),
});
const arrangement = z.strictObject({
  id,
  activityId: id,
  idea: text,
  suggested: window.optional(),
  session: z
    .strictObject({
      start: time,
      end: time,
      first: date,
      last: date,
      sourceId: id,
    })
    .optional(),
  fixedId: id.optional(),
  durationMinutes: minutes.min(1),
  walkingMinutes: minutes,
  transferMinutes: minutes,
  returnReason: text.min(8).optional(),
  alternative: z
    .strictObject({
      forId: id,
      trigger: id,
      when: text,
      sharedLimit: text,
    })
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
export type Review = { brief: Brief; research: Research; draft: Draft };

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
