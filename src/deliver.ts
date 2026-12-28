import { createHash } from "node:crypto";
import { outcome, outcomeSchema, type CodeContext, type FileApi } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import type { Guide, Review } from "./contract.ts";
import { checkGuide } from "./validate.ts";

export const resultSchema = outcomeSchema(
  z.strictObject({
    status: z.enum(["saved", "needs_revision"]),
    issues: z.array(z.string()),
    version: z.string().optional(),
  }),
);

export function assemble(review: Review, example = false): Guide {
  const { brief, research, draft } = review;
  const refs = new Set(draft.activities.flatMap((a) => a.facts.map((f) => f.sourceId)));
  for (const p of draft.places) if (p.point) refs.add(p.point.sourceId);
  const data = {
    schemaVersion: 1 as const,
    example,
    mode: brief.mode,
    availability: "unknown" as const,
    ...draft,
    groups: draft.groups.map((g) => ({ ...g, unordered: brief.mode === "free" || !!g.unordered })),
    activities: draft.activities.map((a) => ({
      ...a,
      facts: a.facts.map(({ quote, ...fact }) => fact),
    })),
    arrangements: draft.arrangements.map(({ fixedId, ...a }) => {
      const req = brief.fixed.find((item) => item.id === fixedId);
      return {
        ...a,
        retained: Boolean(req),
        ...(!req?.reserved && req?.window ? { fixedWindow: req.window } : {}),
        ...(req?.reserved
          ? {
              booking: {
                basis: example ? ("simulated" as const) : ("user" as const),
                ...(req.window ? { window: req.window } : {}),
              },
            }
          : {}),
      };
    }),
    sources: research.pages.filter((p) => refs.has(p.id)).map(({ text, ...source }) => source),
    gaps: research.gaps,
  };
  const version = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  return { ...data, version };
}

const range = (time: { start: string; end: string }) => time.start + "–" + time.end;
const kinds = { announced: "公告", standing: "常规规则", historical: "历史参考", background: "背景" };

export function renderGuide(guide: Guide) {
  const lines = ["# " + guide.title, ""];
  if (guide.example)
    lines.push("> 历史模拟 · 2026 年 6 月 5–7 日。没有实际预订，勿据此判断现在的开放和场次。", "");
  lines.push(
    guide.intro,
    "",
    "可以换、加、跳过，也可以把一天留空。删去安排不会取消预约，时间不会自动顺延。余票、座位、天气与临时调整请向现场或官方确认。",
    "",
  );
  if (guide.preparation.length || guide.gaps.length) lines.push("## 出发前", "");
  for (const n of guide.preparation) lines.push("- **" + n.label + "**　" + n.body);
  for (const gap of guide.gaps) lines.push("- 待核对 · " + gap);
  const arr = new Map(guide.arrangements.map((a) => [a.id, a]));
  const act = new Map(guide.activities.map((a) => [a.id, a]));
  const name = (id: string) => act.get(arr.get(id)!.activityId)!.name;
  for (const group of guide.groups) {
    const choices = group.pool.filter((id) => !group.selected.includes(id));
    lines.push("", "## " + (group.date ? group.date + "　" : "") + group.title, "", group.advice, "");
    if (group.selected.length) {
      const free = group.unordered;
      lines.push(
        "**" +
          (free ? "自由挑选" : "首选") +
          "**　" +
          group.selected.map(name).join(free ? " · " : " → "),
        "",
      );
    }
    for (const id of [...group.selected, ...choices]) {
      const a = arr.get(id)!;
      const info = act.get(a.activityId)!;
      const place = guide.places.find((p) => p.id === info.placeId);
      lines.push(
        "### " + (choices.includes(id) ? (a.alternative ? "备选 · " : "还可以去 · ") : "") + info.name,
        "",
      );
      const timing: string[] = [];
      if (a.suggested) timing.push("建议 " + range(a.suggested));
      if (a.session) timing.push("公告场次 " + range(a.session));
      if (a.fixedWindow) timing.push("保留时段 " + range(a.fixedWindow));
      if (a.booking)
        timing.push(
          (a.booking.basis === "user" ? "自行确认的预约" : "模拟预约") +
            (a.booking.window ? " " + range(a.booking.window) : ""),
        );
      timing.push("约 " + a.durationMinutes + " 分钟");
      if (place)
        timing.push(
          place.name + " · " + place.location + (place.point ? " [^" + place.point.sourceId + "]" : ""),
        );
      if (timing.length) lines.push(timing.join("　｜　"), "");
      if (a.alternative)
        lines.push(
          "**替换「" +
            name(a.alternative.forId) +
            "」**　" +
            a.alternative.when +
            " " +
            a.alternative.sharedLimit,
          "",
        );
      lines.push(a.idea, "", info.why + " " + info.how, "");
      if (a.returnReason) lines.push("- **再来一次的理由**　" + a.returnReason);
      if ((!group.unordered && a.transferMinutes) || a.walkingMinutes)
        lines.push(
          "- **时间参考**　" +
            [
              !group.unordered && a.transferMinutes ? "转场预留 " + a.transferMinutes + " 分钟" : "",
              a.walkingMinutes ? "步行合计约 " + a.walkingMinutes + " 分钟（含游玩）" : "",
            ]
              .filter(Boolean)
              .join("，"),
        );
      for (const n of info.notes) lines.push("- **" + n.label + "**　" + n.body);
      for (const f of info.facts)
        lines.push("- **" + kinds[f.kind] + "**　" + f.claim + " [^" + f.sourceId + "]");
      lines.push("- **再确认**　" + info.check, "");
    }
  }
  if (guide.sources.length) lines.push("## 查证入口", "");
  for (const s of guide.sources) {
    lines.push(
      "[^" +
        s.id +
        "]: [" +
        new URL(s.url).hostname +
        "](<" +
        s.url +
        ">) · 读取于 " +
        s.retrievedAt +
        (s.truncated ? "（正文截取）" : ""),
      "",
    );
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function needsRevision(issues: string[]) {
  return outcome({
    summary: "有些安排还无法核实，未写入指南。请更正以下信息后重试。",
    items: issues.map((text) => ({ label: "待修订", text })),
    data: { status: "needs_revision" as const, issues },
  });
}

export async function deliver(
  review: Review,
  context: Pick<CodeContext, "runId" | "signal"> & { fs: Pick<FileApi, "stat" | "write" | "read"> },
  example = false,
) {
  const issues = checkGuide(review);
  if (issues.length) return needsRevision(issues);
  const guide = assemble(review, example);
  const root = "trip-guide-" + context.runId + "/";
  const files = [
    { path: root + "guide.md", label: "阅读指南", content: renderGuide(guide) },
    { path: root + "guide.json", label: "静态数据", content: JSON.stringify(guide, null, 2) + "\n" },
  ];
  for (const { path, content } of files) {
    context.signal.throwIfAborted();
    const existing = await context.fs.stat({ path, followSymlinks: false });
    if (!existing) await context.fs.write({ path, content, deliver: true });
    else if (existing.type !== "file" || (await context.fs.read({ path })) !== content) {
      throw new Error("交付路径已有不同内容，已保留原文件。请另开一次运行。");
    }
  }
  return outcome({
    summary: guide.title + " · 已保存到工作目录。" + (guide.gaps.length ? "部分资料待确认。" : ""),
    items: files.map(({ path, label }) => ({ path, label, text: path })),
    data: { status: "saved" as const, version: guide.version, issues: [] as string[] },
  });
}
