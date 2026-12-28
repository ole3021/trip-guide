import { createHash } from "node:crypto";
import { outcome, outcomeSchema, type CodeContext, type FileApi } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import {
  featureLabels,
  type Feature,
  type Guide,
  type EditorialReview,
  type Review,
} from "./contract.ts";
import { bookingParty } from "./commitments.ts";
import { safeText } from "./research.ts";
import { checkDocument } from "./validate.ts";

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
  for (const a of draft.arrangements) if (a.announcement) refs.add(a.announcement.sourceId);
  const data = {
    schemaVersion: 2 as const,
    example,
    mode: brief.mode,
    availability: "unknown" as const,
    ...draft,
    places: draft.places.map(({ id, name, city, area, location }) => {
      const place = { id, name, ...(city ? { city } : {}), area, location };
      const point = Object.hasOwn(review.points ?? {}, id) ? review.points![id] : undefined;
      return point ? { ...place, point } : place;
    }),
    groups: draft.groups.map((g) => ({ ...g, unordered: brief.mode === "free" || !!g.unordered })),
    activities: draft.activities.map((a) => ({
      ...a,
      facts: a.facts.map(({ quote, lastAdmission, ...fact }) => fact),
    })),
    arrangements: draft.arrangements.map(({ fixedId, announcement, pending, ...a }) => {
      const req = brief.fixed.find((item) => item.id === fixedId);
      const party = req?.reserved && bookingParty(req.evidence);
      const retained =
        (party ? "预约范围为" + party + "。" : "") +
        (req?.entryTime ? "保留入场时刻 " + req.entryTime + "。" : "");
      return {
        ...a,
        ...(retained ? { idea: retained + a.idea } : {}),
        ...(pending ? { idea: "确认后再考虑 · " + pending + "　" + a.idea } : {}),
        ...(announcement
          ? {
              announcement: {
                sourceId: announcement.sourceId,
                first: announcement.first,
                last: announcement.last,
                details: announcement.details.map(({ claim }) => ({ claim })),
                caveat: announcement.caveat,
              },
            }
          : {}),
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
    sources: research.pages
      .filter((p) => refs.has(p.id))
      .map(({ id, url, retrievedAt, truncated }) => ({ id, url, retrievedAt, truncated })),
    gaps: research.gaps,
  };
  const version = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  return { ...data, version };
}

const range = (time: { start: string; end: string }) => time.start + "–" + time.end;
const kinds = { standing: "常规规则", historical: "历史参考", background: "背景" };

// Both views use the same arrangement IDs. A shared choice stays visible once selected.
export function choicesFor(
  guide: Guide,
  group: Guide["groups"][number],
  {
    forId,
    feature,
    selected = group.selected,
  }: {
    forId?: string;
    feature?: Feature;
    selected?: readonly string[];
  } = {},
) {
  if (forId !== undefined && !group.selected.includes(forId)) return [];
  const ids =
    forId === undefined
      ? group.pool
      : (guide.arrangements.find((a) => a.id === forId)?.alternatives ?? []);
  return ids
    .filter((id) => {
      if (!feature) return true;
      const item = guide.arrangements.find((a) => a.id === id)!;
      return guide.activities.find((a) => a.id === item.activityId)!.features.includes(feature);
    })
    .map((id) => ({ id, selected: selected.includes(id) }));
}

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
    const choices = choicesFor(guide, group)
      .filter((c) => !c.selected)
      .map((c) => c.id);
    const linked = new Set(group.selected.flatMap((id) => arr.get(id)!.alternatives ?? []));
    lines.push(
      "",
      "## " + (group.date ? group.date + "　" : "") + group.title,
      "",
      group.advice,
      "",
    );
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
      lines.push(
        "### " +
          (choices.includes(id) ? (linked.has(id) ? "备选 · " : "还可以去 · ") : "") +
          info.name,
        "",
        info.features.map((f) => featureLabels[f]).join(" · ") + "　｜　" + info.summary,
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
  context: Pick<CodeContext, "runId" | "signal"> & { fs: Pick<FileApi, "stat" | "write" | "read"> },
  example = false,
) {
  const issues = checkDocument(review);
  if (issues.length) return needsRevision(issues);
  const root = "trip-guide-" + context.runId + "/";
  const draft = review.draft;
  const files = [];
  let summary: string;
  let version: string;
  if ("decision" in draft) {
    const lines = ["# " + draft.title, "", draft.conclusion, ""];
    const used = new Set<string>();
    for (const option of draft.options) {
      lines.push("## " + option.name, "", option.tradeoff, "", option.condition, "");
      for (const fact of option.facts) {
        used.add(fact.sourceId);
        lines.push("- " + fact.claim + " [^" + fact.sourceId + "]", "");
      }
    }
    lines.push(draft.next, "");
    for (const page of review.research.pages)
      if (used.has(page.id))
        lines.push("[^" + page.id + "]: <" + page.url + "> · " + page.retrievedAt, "");
    const content = lines.join("\n");
    files.push({ path: root + "guide.md", label: "旅行建议", content });
    summary = draft.conclusion + " 已保存建议，未生成行程。";
    version = createHash("sha256").update(content).digest("hex");
  } else {
    const guide = assemble({ ...review, draft }, example);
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
    data: { status: "saved" as const, version, issues: [] as string[] },
  });
}
