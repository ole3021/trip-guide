import { z } from "@intloom/loom-sdk/zod";
import { daylight } from "./daylight.ts";

import { lightSample, solarEvent } from "./contract.ts";
type Sample = z.infer<typeof lightSample>;
export const lightNames = {
  dawn: "民用晨光始",
  sunrise: "日出",
  sunset: "日落",
  dusk: "民用暮光终",
};
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");

export function solar(sample: Sample) {
  try {
    return daylight(sample);
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
}
export function lightLines(sample?: Sample) {
  if (!sample) return [];
  const data = solar(sample);
  if (!data) return ["日照样本区间无效，不能用于判断。"];
  const { start, end, latitude, longitude, utcOffsetMinutes } = sample;
  const offset = (utcOffsetMinutes < 0 ? "−" : "+") + clock(Math.abs(utcOffsetMinutes));
  const span = (event: keyof typeof data) => {
    const pair = data[event];
    return pair ? clock(pair.earliest) + "–" + clock(pair.latest) : "无稳定估值";
  };
  return [
    "区域日照试算 · " +
      start +
      (end ? " 至 " + end : "") +
      " 样本，纬度约 " +
      latitude +
      "°、经度约 " +
      longitude +
      "°，UTC" +
      offset +
      "。",
    "民用晨光始 " +
      span("dawn") +
      "，日出 " +
      span("sunrise") +
      "，日落 " +
      span("sunset") +
      "，民用暮光终 " +
      span("dusk") +
      "。仅按平地估算。临行按实际日期、位置及时差重查，遮挡、天气和准入另算。",
  ];
}

// Before any prose is drafted, test the shortest critical path and its
// buffered alternative. These hypotheses never prove hours or admission.
export const windowSchema = z.strictObject({
  label: z.string().min(1),
  available: hhmm.describe("最早能动身或开始办理的试算时刻"),
  deadline: z.union([hhmm, solarEvent]),
  minimum: z
    .array(z.int().min(0).max(1440))
    .min(1)
    .max(64)
    .describe("按顺序逐段分钟，含准备、必要等待和退场"),
  reserve: z.int().min(0).max(1440).describe("慢速、排队或遮挡等额外余量合计"),
});

type Window = z.infer<typeof windowSchema>;
type Forecast = Window & {
  earliestFinish: string;
  bufferedFinish: string;
  unresolved?: true;
  cutoff?: string;
  latestStart?: string;
  marginMinutes?: number;
  feasibleEvenWithoutReserve?: boolean;
};

export function checkWindow(w: Window, sample?: Sample): Forecast {
  const start = minutes(w.available);
  const end =
    w.deadline === "sunrise" ||
    w.deadline === "sunset" ||
    w.deadline === "dawn" ||
    w.deadline === "dusk"
      ? sample && solar(sample)?.[w.deadline]?.earliest
      : minutes(w.deadline);
  const earliest = start + w.minimum.reduce((a, b) => a + b, 0);
  const stamp = (value: number) =>
    value < 0 ? "当天无法出发" : value >= 1440 ? "跨日" : clock(value);
  return {
    ...w,
    earliestFinish: stamp(earliest),
    bufferedFinish: stamp(earliest + w.reserve),
    ...(end === undefined
      ? { unresolved: true }
      : {
          cutoff: clock(end),
          latestStart: stamp(end - (earliest - start) - w.reserve),
          marginMinutes: end - earliest - w.reserve,
          feasibleEvenWithoutReserve: earliest <= end,
        }),
  };
}
