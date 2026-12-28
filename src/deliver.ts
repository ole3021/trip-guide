import { createHash } from "node:crypto";
import { outcome, outcomeSchema, type CodeContext, type FileApi } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import type { Review } from "./contract.ts";
import { checkGuide } from "./validate.ts";

export const resultSchema = outcomeSchema(
  z.strictObject({
    status: z.enum(["saved", "needs_revision"]),
    issues: z.array(z.string()),
    version: z.string().optional(),
  }),
);

export function assemble(review: Review, example = false) {
  const { brief, research, draft } = review;
  const refs = new Set(draft.activities.flatMap((a) => a.facts.map((f) => f.sourceId)));
  for (const p of draft.places) if (p.point) refs.add(p.point.sourceId);
  const data = {
    schemaVersion: 1,
    example,
    mode: brief.mode,
    availability: "unknown" as const,
    ...draft,
    activities: draft.activities.map((a) => ({
      ...a,
      facts: a.facts.map(({ quote, ...fact }) => fact),
    })),
    arrangements: draft.arrangements.map(({ fixedId, ...a }) => {
      const req = brief.fixed.find((item) => item.id === fixedId);
      return {
        ...a,
        retained: Boolean(req),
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

export type Guide = ReturnType<typeof assemble>;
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
  if (guide.preparation.length) lines.push("## 出发前", "");
  for (const n of guide.preparation) lines.push("- **" + n.label + "**　" + n.body);
  for (const gap of guide.gaps) lines.push("- 待核对 · " + gap);
  const arr = new Map(guide.arrangements.map((a) => [a.id, a]));
  const act = new Map(guide.activities.map((a) => [a.id, a]));
  const name = (id: string) => act.get(arr.get(id)!.activityId)!.name;
  for (const group of guide.groups) {
    const choices = group.pool.filter((id) => !group.selected.includes(id));
    lines.push("", "## " + (group.date ? group.date + "　" : "") + group.title, "", group.advice, "");
    if (group.selected.length) {
      const free = guide.mode === "free";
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
      lines.push("### " + (choices.includes(id) ? "备选 · " : "") + info.name, "");
      const timing: string[] = [];
      if (a.suggested) timing.push("建议 " + range(a.suggested));
      if (a.session) timing.push("公告场次 " + range(a.session));
      if (a.booking)
        timing.push(
          (a.booking.basis === "user" ? "自行确认的预约" : "模拟预约") +
            (a.booking.window ? " " + range(a.booking.window) : ""),
        );
      if (place) timing.push(place.name + " · " + place.location);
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
      if (a.transferMinutes || a.walkingMinutes)
        lines.push(
          "- **留量**　" +
            [
              a.transferMinutes ? "转场预留 " + a.transferMinutes + " 分钟" : "",
              a.walkingMinutes ? "预计步行 " + a.walkingMinutes + " 分钟" : "",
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

export async function deliver(
  review: Review,
  context: Pick<CodeContext, "runId" | "signal"> & { fs: Pick<FileApi, "stat" | "write" | "read"> },
  example = false,
) {
  const issues = checkGuide(review);
  if (issues.length)
    return outcome({
      summary: "原推荐还有冲突，未写入指南。请核实下列事项后重试。",
      items: issues.map((text) => ({ label: "待修订", text })),
      data: { status: "needs_revision" as const, issues },
    });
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
