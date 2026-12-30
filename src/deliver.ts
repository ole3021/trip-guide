import { createHash } from "node:crypto";
import { outcome, outcomeSchema, type CodeContext, type FileApi } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import {
  featureLabels,
  guideSchema,
  type Guide,
  type EditorialReview,
  type Review,
} from "./contract.ts";
import { choicesFor } from "./guide.ts";
import { projectGuide } from "./projection.ts";
import { safeText } from "./public.ts";
import { tripMovement, optionTiming, orderedDays } from "./decision-timing.ts";
import { checkDocument } from "./validate.ts";

export { choicesFor };

export const resultSchema = outcomeSchema(
  z.strictObject({
    status: z.enum(["saved", "needs_revision"]),
    issues: z.array(z.string()),
    version: z.string().optional(),
  }),
);

export function versionGuide(data: Omit<Guide, "version">): Guide {
  const version = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  return { ...data, version };
}

export function assemble(review: Review): Guide {
  return versionGuide(projectGuide(review));
}

const range = (time: { start: string; end: string }) => time.start + "–" + time.end;
const kinds = { standing: "常规规则", historical: "历史参考", background: "背景" };

export function renderGuide(guide: Guide) {
  const lines = ["# " + guide.title, ""];
  if (guide.example) lines.push("> 历史模拟。没有实际预订，勿据此判断现在的开放和场次。", "");
  lines.push(
    guide.intro,
    "",
    "如需调整，请保留已确认的预约和必要安排，重新核对交通、时间和入场条件。删去安排不会取消预约，时间不会自动顺延。余票、座位、天气与临时调整请向现场或官方确认。",
    "",
  );
  if (guide.preparation.length || guide.gaps.length) lines.push("## 出发前", "");
  for (const n of guide.preparation) lines.push("- **" + n.label + "**　" + n.body);
  for (const gap of guide.gaps) lines.push("- 待核对 · " + gap);
  const arr = new Map(guide.arrangements.map((a) => [a.id, a]));
  const act = new Map(guide.activities.map((a) => [a.id, a]));
  const name = (id: string) => act.get(arr.get(id)!.activityId)!.name;
  for (const [index, group] of guide.groups.entries()) {
    const choices = choicesFor(guide, group)
      .filter((c) => !c.selected)
      .map((c) => c.id);
    const linked = new Set(group.selected.flatMap((id) => arr.get(id)!.alternatives ?? []));
    const day = group.date ?? (guide.mode === "day" ? "第 " + (index + 1) + " 天" : "");
    lines.push("", "## " + (day ? day + "　" : "") + group.title, "", group.advice, "");
    if (group.selected.length) {
      lines.push(group.unordered ? "**建议顺序，可自由挑选**" : "**建议顺序**", "");
      for (const [index, id] of group.selected.entries()) {
        const { suggested, alternatives } = arr.get(id)!;
        const time = suggested ? suggested.start + "　" : "";
        const options = alternatives ? "　｜　备选 " + alternatives.map(name).join("、") : "";
        lines.push(`${index + 1}. ${time}${name(id)}${options}`);
      }
      lines.push("");
    }
    for (const id of [...group.selected, ...choices]) {
      const a = arr.get(id)!;
      const info = act.get(a.activityId)!;
      const place = guide.places.find((p) => p.id === info.placeId);
      const role = a.pending ? "待核实" : linked.has(id) ? "备选" : "还可以去";
      lines.push(
        "### " + (choices.includes(id) ? role + " · " : "") + info.name,
        "",
        info.features.map((f) => featureLabels[f]).join(" · ") + "　｜　" + info.summary,
        "",
      );
      const timing: string[] = [];
      if (a.suggested) timing.push("建议 " + range(a.suggested));
      if (a.session) timing.push("公告场次 " + range(a.session));
      if (a.entryTime) timing.push("保留入场时刻 " + a.entryTime);
      if (a.fixedWindow) timing.push("保留时段 " + range(a.fixedWindow));
      if (a.retained && !a.booking && !a.entryTime && !a.fixedWindow) timing.push("原定保留");
      if (a.booking)
        timing.push(
          (a.booking.basis === "user" ? "自行确认的预约" : "模拟预约") +
            (a.booking.window ? " " + range(a.booking.window) : ""),
        );
      timing.push("约 " + a.durationMinutes + " 分钟");
      if (place) {
        const point = place.point;
        timing.push(
          place.name +
            " · " +
            place.location +
            (point ? "（地图仅标示" + point.landmark + "一带）" : ""),
        );
      }
      if (timing.length) lines.push(timing.join("　｜　"), "");
      if (a.pending) lines.push("**确认后再考虑**　" + a.pending, "");
      lines.push("**到访提示**　" + info.check, "");
      if (a.announcement) {
        const { first, last, details, sourceId, caveat } = a.announcement;
        lines.push(
          "**当期公告（" +
            first +
            (first === last ? "" : " 至 " + last) +
            "）**　" +
            details.map((d) => d.claim).join(" ") +
            " [^" +
            sourceId +
            "] " +
            caveat,
          "",
        );
      }
      lines.push(a.idea, "", "**为什么去**　" + info.why, "", "**怎么玩**　" + info.how, "");
      if (a.returnReason) lines.push("- **推荐理由**　" + a.returnReason);
      const transfer = !group.unordered && group.selected.includes(id) && a.transferMinutes;
      if (transfer || a.walkingMinutes)
        lines.push(
          "- **时间参考**　" +
            [
              transfer ? "转场预留 " + transfer + " 分钟" : "",
              a.walkingMinutes ? "步行合计约 " + a.walkingMinutes + " 分钟（含游玩）" : "",
            ]
              .filter(Boolean)
              .join("，"),
        );
      for (const n of info.notes) lines.push("- **" + n.label + "**　" + n.body);
      // Keep each excerpt independently checkable, but cite adjacent facts together.
      for (let i = 0; i < info.facts.length; ) {
        const { kind, sourceId } = info.facts[i]!;
        const claims: string[] = [];
        while (info.facts[i]?.kind === kind && info.facts[i]?.sourceId === sourceId) {
          claims.push(info.facts[i++]!.claim);
        }
        lines.push("- **" + kinds[kind] + "**　" + claims.join(" ") + " [^" + sourceId + "]");
      }
      if (info.risks.length) {
        const risks = info.risks.join("；").replace(/([。！？])；/gu, "$1");
        lines.push("- **限制**　" + risks);
      }
      lines.push("");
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
  const points = guide.places.flatMap((place) => (place.point ? [place.point] : []));
  if (points.length) {
    lines.push(
      "## 地图参考",
      "",
      "图上位置仅供认路。入口、集合处和拍摄机位请按文字和现场标志判断。",
      "",
    );
    for (const point of points) {
      const credits = Object.entries(point.coordinates).flatMap(([system, c]) => {
        if (!c) return [];
        if ("derived" in c) return ["GCJ02 由 WGS84 本地近似换算"];
        const license =
          c.license === "ODbL-1.0"
            ? "[ODbL-1.0](https://www.openstreetmap.org/copyright)"
            : c.license;
        return [system + " · [" + c.attribution + "](<" + c.url + ">) · " + license];
      });
      lines.push("- " + point.landmark + "　" + credits.join("　｜　"));
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function needsRevision(diagnostics: string[]) {
  const issues = [
    ...new Set(
      diagnostics.map((issue) =>
        safeText(issue) ? issue : "部分内容可能含私人信息，请去除后重试。",
      ),
    ),
  ];
  return outcome({
    summary: "有些安排还无法核实，未写入指南。请更正以下信息后重试。",
    items: issues.map((text) => ({ label: "待修订", text })),
    data: { status: "needs_revision" as const, issues },
  });
}

export async function deliver(
  review: EditorialReview,
  context: Pick<CodeContext, "runId" | "signal"> & {
    fs: Pick<FileApi, "stat" | "write" | "read">;
  },
) {
  const issues = checkDocument(review);
  if (issues.length) return needsRevision(issues);
  const root = "trip-guide-" + context.runId + "/";
  const draft = review.draft;
  const files = [];
  let summary: string;
  let version: string;
  if ("decision" in draft) {
    const conditional = draft.decision === "conditional";
    const notice = "条件化建议 · 关键前提尚未确认，请先核实再出发。";
    const lines = [
      "# " + draft.title,
      "",
      ...(conditional ? ["> " + notice, ""] : []),
      draft.conclusion,
      "",
    ];
    for (const gap of review.research.gaps) lines.push("待核对 · " + gap, "");
    // On a long trip a traveler needs to see every day's decision before
    // scrolling through individual transfers. Reorder the same projection,
    // without a second writer or a new set of figures.
    const byDay = orderedDays(review.brief, draft) && draft.options.length > 1;
    const details: string[] = [];
    if (byDay) {
      for (const summary of tripMovement(review.brief, draft)) lines.push(summary, "");
      lines.push(
        draft.next,
        "",
        "> 先看每天的取舍和停止条件。文末逐段列出时间和依据。倒推的界线只检验预算，若实际通行要求更早，以更早的时间为准。",
        "",
      );
    }
    const used = new Set<string>();
    for (const [i, option] of draft.options.entries()) {
      lines.push("## " + option.name, "", option.tradeoff, "", option.condition, "");
      const calculation = optionTiming(review.brief, draft, i);
      const expanded = byDay && calculation;
      const ledger = expanded ? details : lines;
      if (expanded) {
        const end = expanded.overviewEnd - (expanded.compact ? expanded.highlights.length : 0);
        lines.push(...expanded.lines.slice(0, end).flatMap((line) => [line, ""]));
        if (expanded.highlights.length)
          lines.push("关键节点（已计入分段预算）", "", ...expanded.highlights, "");
        ledger.push("### " + option.name, "");
      }
      for (const line of calculation?.lines.slice(expanded ? expanded.overviewEnd : 0) ?? [])
        ledger.push(line, "");
      for (const fact of option.facts) {
        used.add(fact.sourceId);
        ledger.push("- " + fact.claim + " [^" + fact.sourceId + "]", "");
      }
    }
    if (byDay) lines.push("## 逐段时间与依据", "", ...details);
    else lines.push(draft.next, "");
    for (const page of review.research.pages)
      if (used.has(page.id))
        lines.push("[^" + page.id + "]: <" + page.url + "> · " + page.retrievedAt, "");
    const content = lines.join("\n");
    files.push({ path: root + "guide.md", label: "旅行建议", content });
    summary =
      (conditional ? notice : "") +
      draft.conclusion +
      " 已保存建议，未生成行程。" +
      (review.research.gaps.length ? "部分资料待确认。" : "");
    version = createHash("sha256").update(content).digest("hex");
  } else {
    const guide = assemble({ ...review, draft });
    if (!guideSchema.safeParse(guide).success)
      return needsRevision(["静态指南字段或关联无效，请检查时间、来源、地图与安排。"]);
    version = guide.version;
    summary = guide.title + " · 已保存到工作目录。" + (guide.gaps.length ? "部分资料待确认。" : "");
    if (guide.places.length)
      summary +=
        " 地图参考 " +
        guide.places.filter((p) => p.point).length +
        "/" +
        guide.places.length +
        " 处。";
    files.push(
      { path: root + "guide.md", label: "阅读指南", content: renderGuide(guide) },
      {
        path: root + "guide.json",
        label: "静态数据",
        content: JSON.stringify(guide, null, 2) + "\n",
      },
    );
  }
  for (const { path, content } of files) {
    context.signal.throwIfAborted();
    const existing = await context.fs.stat({ path, followSymlinks: false });
    if (!existing) await context.fs.write({ path, content, deliver: true });
    else if (existing.type !== "file" || (await context.fs.read({ path })) !== content) {
      throw new Error("交付路径已有不同内容，已保留原文件。请另开一次运行。");
    }
  }
  return outcome({
    summary,
    items: files.map(({ path, label }) => ({ path, label, text: path })),
    data: {
      status: "saved" as const,
      version,
      issues: [] as string[],
    },
  });
}
