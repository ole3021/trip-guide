import type { CodeContext, FileApi, LoomInput, StorageApi } from "@intloom/loom-sdk";
import type { Brief, Research } from "./contract.ts";

const privateData =
  /(?:订单(?:号|编号)?|证件号码?|护照号|家庭地址|家庭住址|私人地址|住址|房间号|收件人|预订编号|预约(?:编号|码|号)|订单凭证|身份证号|取票码|付款码|密钥|密码|酒店房号|居住地址|订单ID|验证码|家住|我家在|住在.{0,30}(?:室|号楼|单元)|小区.{0,12}[幢栋室]|\d+栋\d+室|(?:booking|order|confirmation) (?:id|ref|number|#)|home address|password|authorization|bearer |api[_ -]?key|access[_-]?token|sk-[\w-]{8,}|[\w.+-]+@[\w.-]+\.\w+|1[3-9]\d[ -]?\d{4}[ -]?\d{4}|\d{15,}|\+\d[\d -]{8,})/iu;

export function safeText(value: string) {
  return (
    !privateData.test(value) &&
    !/(?:用户画像|(?:历史|以往|长期|个人|过去|跨次|保存的|已存|记录的)(?:旅行|消费|出行)?偏好|偏好(?:记录|历史|学习|档案)|根据.{0,8}(?:过去|以往|之前|多次)|你(?:们)?(?:过去|以往|上次|之前|一向|多次)|stored preferences?|preference history|(?:your|user.s) (?:profile|past|previous|history)|\/private\b)/iu.test(value) &&
    !/已隐藏私人信息|链接已隐藏/.test(value) &&
    !/(?:https?:\/\/|www\.|<\/?[a-z]|\]\s*\(|file:|data:|javascript:)/iu.test(value)
  );
}

export function clean(s: string) {
  const cleaned = s
    .split(/(?<=[，。；,;\n])/u)
    .map((part) =>
      privateData.test(part)
        ? "[已隐藏私人信息]"
        : part.replace(/https?:\/\/\S+/giu, "[链接已隐藏]"),
    )
    .join("")
    .trim();
  // Redacting the first sentence must not remove a per-trip opt-out.
  return /^\s*\/private\b/iu.test(s) && !/^\/private\b/iu.test(cleaned)
    ? "/private " + cleaned
    : cleaned;
}

export async function readRequest(input: LoomInput, fs: Pick<FileApi, "read">) {
  if (input.folders?.length) throw new Error("请直接选择文本或 Markdown 文件。");
  const notes: string[] = [];
  for (const path of input.files ?? []) {
    if (!/\.(?:txt|md|markdown)$/i.test(path)) throw new Error("支持 .txt、.md 和 .markdown 文件。");
    const content = await fs.read({ path });
    if (content.includes("\0")) throw new Error("请提供 UTF-8 文本文件。");
    notes.push(content);
  }

  const request = { prompt: clean(input.prompt ?? ""), notes: notes.map(clean).filter(Boolean) };
  if (request.prompt.length + request.notes.join("").length > 48000)
    throw new Error("请保留会改变旅行选择的内容，将需求和附件合计缩短到 48000 字符以内。");
  if (!request.prompt && !request.notes.length)
    throw new Error("请描述旅行想法或提供有内容的攻略文件。");
  return request;
}

export function publicSource(url: string) {
  if (!URL.canParse(url) || url.length > 4096) return false;
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port || u.hash) return false;
  if (!/^[a-z\d.-]+\.[a-z]{2,}$/i.test(u.hostname) || /\.(local|internal|localhost)$/i.test(u.hostname))
    return false;
  if (
    [...u.searchParams].some(
      ([k, v]) => !/^(?:id|page|lang|year|articleId|newsId)$/i.test(k) || !/^[a-z\d_-]{1,30}$/i.test(v),
    )
  )
    return false;
  try {
    return !privateData.test(decodeURIComponent(u.pathname)) && !/[<>\s]/.test(url);
  } catch {
    return false;
  }
}

export async function researchTrip(
  brief: Pick<Brief, "overview" | "focus">,
  context: Pick<CodeContext, "web" | "signal"> & { storage: Pick<StorageApi, "set"> },
  previous?: Research,
): Promise<Research> {
  const pages = [...(previous?.pages ?? [])];
  const gaps = new Set(previous?.gaps);
  const exploring = !previous && brief.focus.length === 0;
  if (previous?.unavailable) return previous;
  let unavailable = false;
  const topics: string[][] = [];
  for (const query of new Set(previous ? brief.focus : [brief.overview, ...brief.focus])) {
    context.signal.throwIfAborted();
    if (!safeText(query) || /[\/<>@]/.test(query)) {
      gaps.add("检索词含链接或疑似个人资料，已跳过");
      continue;
    }
    const hits = await context.web.search({ query, limit: 5 });
    if (hits.status !== "ok") {
      gaps.add(
        hits.status === "not_configured"
          ? "未配置网页检索，仅提供游玩建议。"
          : "检索未完成 · " + hits.status,
      );
      if (
        ["not_configured", "budget_exhausted", "quota_exceeded", "rate_limited"].includes(hits.status)
      ) {
        unavailable = true;
        break;
      }
      continue;
    }
    const urls = hits.results.map((hit) => hit.url).filter(publicSource);
    urls.sort((a, b) => Number(/\.gov\./.test(b)) - Number(/\.gov\./.test(a)));
    if (!urls.length) gaps.add("部分主题没有可公开引用的页面");
    topics.push(urls);
  }
  const seen = new Set(pages.map((page) => page.url));
  // One page per topic before spending the remaining requests on additional sources.
  for (let pass = 0; pass < 2; pass++) {
    for (const urls of topics) {
      context.signal.throwIfAborted();
      const url = urls.find((candidate) => !seen.has(candidate));
      if (!url || seen.size >= (previous ? 10 : 12)) continue;
      seen.add(url);
      const page = await context.web.read({ url, maxChars: 5500 });
      if (page.status !== "ok") {
        gaps.add("页面未能读取 · " + page.status);
        continue;
      }
      if (!publicSource(page.url) || !page.text.trim()) {
        gaps.add("页面缺少可引用的公开正文");
        continue;
      }
      const id = "s" + (pages.length + 1);
      await context.storage.set("source-" + id, page);
      pages.push({
        id,
        url: page.url,
        retrievedAt: page.retrievedAt,
        truncated: page.truncated,
        text: page.text,
      });
    }
  }
  if (!pages.length && (!exploring || unavailable))
    gaps.add("没有可核对的原文，开放、费用、场次和预约规则均待确认");
  return { pages, gaps: [...gaps], unavailable };
}
