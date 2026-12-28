import type { CodeContext, FileApi, LoomInput, StorageApi } from "@intloom/loom-sdk";
import type { Brief, Research } from "./contract.ts";

const credential =
  /(?:订单(?:号|编号|凭证|ID)?|(?:酒店|机票|车票)?(?:确认|预订|预定|预[约約]|订票|订座|订房|预留|取票|取件|核销|入住|验票|支付|付款|登机|票据)(?:编?号|代码|凭证|码|ID)|票号|验证码|PNR|(?:booking|order|confirmation|reservation|ticket)[_ -]*(?:id|ref(?:erence)?|number|no\.?|code|#)|record locator)/iu;
const credentialValue = new RegExp(
  credential.source + String.raw`\s*(?:是|为|[:：=#])?\s*["'“]?[a-z\d][\w+./=@#-]*["'”]?`,
  "giu",
);
const privateData =
  /(?:订单(?:号|编号)?|证件号码?|护照号|家庭地址|家庭住址|私人地址|住址|房间号|收件人|预订编号|预约(?:编号|码|号)|订单凭证|身份证号|取票码|付款码|密钥|密码|酒店房号|居住地址|订单ID|验证码|家住|我家在|住在.{0,30}(?:室|号楼|单元)|小区.{0,12}[幢栋室]|\d+栋\d+室|(?:booking|order|confirmation) (?:id|ref|number|#)|home address|password|authorization|bearer |api[_ -]?key|access[_-]?token|sk-[\w-]{8,}|[\w.+-]+@[\w.-]+\.\w+|1[3-9]\d[ -]?\d{4}[ -]?\d{4}|\d{15,}|\+\d[\d -]{8,})/iu;

export function safeText(value: string) {
  return (
    !credential.test(value) &&
    !privateData.test(value) &&
    !/(?:用户画像|(?:历史|以往|长期|个人|过去|跨次|保存的|已存|记录的)(?:旅行|消费|出行)?偏好|偏好(?:记录|历史|学习|档案)|根据.{0,8}(?:过去|以往|之前|多次)|你(?:们)?(?:过去|以往|上次|之前|一向|多次)|stored preferences?|preference history|(?:your|user.s) (?:profile|past|previous|history)|\/private\b)/iu.test(
      value,
    ) &&
    !/已隐藏私人信息|链接已隐藏/.test(value) &&
    !/(?:https?:\/\/|www\.|<\/?[a-z]|\]\s*\(|file:|data:|javascript:)/iu.test(value)
  );
}

export function clean(s: string) {
  const cleaned = s
    .replace(/https?:\/\/[^\s，。；）)]+/giu, "[链接已隐藏]")
    .replace(credentialValue, "[已隐藏私人信息]")
    .replace(/[（(][^()（）\n]*[)）]/gu, (part) =>
      credential.test(part) || privateData.test(part) ? "（[已隐藏私人信息]）" : part,
    )
    .replace(/[\w.+-]+@[\w.-]+\.\w+|1[3-9]\d[ -]?\d{4}[ -]?\d{4}/gu, "[已隐藏私人信息]")
    .split(/(?<=[，。；,;\n])/u)
    .map((part) => (credential.test(part) || privateData.test(part) ? "[已隐藏私人信息]" : part))
    .join("")
    .trim();
  // Redacting the first sentence must not remove a per-trip opt-out.
  return /^\s*\/private\b/iu.test(s) && !/^\/private\b/iu.test(cleaned)
    ? "/private " + cleaned
    : cleaned;
}

export const isGazetteer = (path: string) => /\.places\.json$/i.test(path);

export async function readRequest(input: LoomInput, fs: Pick<FileApi, "read">) {
  if (input.folders?.length) throw new Error("请直接选择文本或 Markdown 文件。");
  const notes: string[] = [];
  for (const path of input.files ?? []) {
    if (isGazetteer(path)) continue;
    if (!/\.(?:txt|md|markdown)$/i.test(path))
      throw new Error("支持 .txt、.md、.markdown 和可选的 .places.json 地名表。");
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
  if (
    !/^[a-z\d.-]+\.[a-z]{2,}$/i.test(u.hostname) ||
    /\.(local|internal|localhost)$/i.test(u.hostname)
  )
    return false;
  if (
    [...u.searchParams].some(
      ([k, v]) =>
        !/^(?:id|page|lang|year|articleId|newsId)$/i.test(k) || !/^[a-z\d_-]{1,30}$/i.test(v),
    )
  )
    return false;
  try {
    const path = decodeURIComponent(u.pathname + u.search);
    return (
      !credential.test(path) &&
      !privateData.test(decodeURIComponent(u.pathname)) &&
      !/[<>\s]/.test(url)
    );
  } catch {
    return false;
  }
}

export async function researchTrip(
  brief: Pick<Brief, "overview" | "focus" | "experience"> & { priority?: string[] },
  context: Pick<CodeContext, "web" | "signal"> & { storage: Pick<StorageApi, "set"> },
  previous?: Research,
  restart = false,
  reserve = 0,
): Promise<Research> {
  // Both research stages spend a single Run budget, including failed reads and revisions.
  const limit = 20 - reserve;
  let requests = previous?.requests ?? 0;
  const pages = restart ? [] : [...(previous?.pages ?? [])];
  // Retiring a route must not free its source IDs for reuse on a later lookup.
  let sequence = previous?.sourceCount ?? previous?.pages.length ?? 0;
  type Check = NonNullable<Research["checks"]>[number];
  const checks: Check[] = restart ? [] : [...(previous?.checks ?? [])];
  const diagnostics = new Set<string>(previous?.diagnostics);
  const gaps = new Set<string>(restart ? [] : previous?.gaps);
  const exploring = !previous && brief.focus.length === 0;
  if (previous?.unavailable)
    return restart
      ? { pages: [], requests, gaps: ["检索不可用，新目的地的公开资料待确认"], unavailable: true }
      : previous;
  let unavailable = false;
  type Lookup = NonNullable<Research["pages"][number]["lookup"]>;
  const topics: { lookup: Lookup; urls: string[]; check: Check }[] = [];
  const queries = new Map<string, Lookup>();
  if (!previous || restart) queries.set(brief.overview, "overview");
  const experience = new Set(brief.experience);
  for (const query of brief.priority ?? []) {
    if (!queries.has(query)) queries.set(query, experience.has(query) ? "experience" : "reference");
    experience.delete(query);
  }
  const references = [...new Set(brief.focus)].filter((q) => !experience.has(q) && !queries.has(q));
  const capacity = Math.floor((limit - requests) / 2);
  const slots = Math.max(0, capacity - queries.size - experience.size);
  for (const q of references.slice(0, slots)) queries.set(q, "reference");
  for (const q of experience) if (!queries.has(q)) queries.set(q, "experience");
  for (const q of references.slice(slots)) queries.set(q, "reference");
  let scheduled = 0;
  for (const [query, lookup] of queries) {
    context.signal.throwIfAborted();
    if (
      !safeText(query) ||
      /[\/<>@]|(?:我(?:的|们|想|已)|帮我|本人|家人|联系人|手机号|电话|邮箱|\b(?:my|our|contact|passport)\b)/iu.test(
        query,
      )
    ) {
      diagnostics.add("检索词含链接或疑似个人资料，已跳过");
      continue;
    }
    const check: Check = { query, status: "deferred", sourceIds: [] };
    checks.push(check);
    if (unavailable) {
      check.status = "unavailable";
      continue;
    }
    if (scheduled >= capacity) continue;
    scheduled++;
    requests++;
    const hits = await context.web.search({ query, limit: 5 });
    if (hits.status !== "ok") {
      check.status = "failed";
      if (hits.status === "not_configured") gaps.add("未配置网页检索，仅提供游玩建议。");
      else diagnostics.add("检索未完成 · " + hits.status);
      if (
        ["not_configured", "budget_exhausted", "quota_exceeded", "rate_limited"].includes(
          hits.status,
        )
      ) {
        unavailable = true;
        check.status = "unavailable";
      }
      continue;
    }
    // Titles affect discovery alone. Only the body from read can support a claim.
    const authority = ({ url, title }: { url: string; title: string }) =>
      lookup === "experience"
        ? Number(
            /亲历|游记|实测|实拍|体验记|探访|实地|走访|当地人|手记|trip report|travelogue|review|my visit|local guide|field notes/iu.test(
              title,
            ),
          )
        : Number(
            /\.gov(?:\.|$)/iu.test(new URL(url).hostname) ||
              /官方|公告|须知|official|notice/iu.test(title),
          );
    const tokens = query
      .toLowerCase()
      .split(/\s+/u)
      .filter((t) => t.length >= 2 && !/^\d/u.test(t));
    const priority = (hit: { url: string; title: string }) =>
      authority(hit) + tokens.filter((t) => hit.title.toLowerCase().includes(t)).length;
    const urls = hits.results
      .filter((hit) => publicSource(hit.url))
      .sort((a, b) => priority(b) - priority(a))
      .map((hit) => hit.url);
    if (!urls.length) diagnostics.add("部分主题没有可公开引用的页面");
    check.status = "no_page";
    topics.push({ lookup, urls, check });
  }
  const seen = new Set(pages.map((page) => page.url));
  const maxPages = exploring ? 2 : 12;
  const hosts = new Set(pages.map((page) => new URL(page.url).hostname));
  // One page per topic before spending the remaining requests on additional sources.
  for (let pass = 0; pass < 2; pass++) {
    for (const { lookup, urls, check } of topics) {
      context.signal.throwIfAborted();
      const choices = urls.filter((candidate) => !seen.has(candidate));
      const distinct = choices.find((candidate) => !hosts.has(new URL(candidate).hostname));
      const url = (pass ? distinct : undefined) ?? choices[0];
      if (!url || seen.size >= maxPages || requests >= limit) continue;
      requests++;
      seen.add(url);
      const page = await context.web.read({ url, maxChars: 5500 });
      if (page.status !== "ok") {
        check.status = "failed";
        diagnostics.add("页面未能读取 · " + page.status);
        continue;
      }
      if (!publicSource(page.url) || !page.text.trim()) {
        diagnostics.add("页面缺少可引用的公开正文");
        continue;
      }
      if (pages.some((p) => p.url === page.url)) continue;
      hosts.add(new URL(page.url).hostname);
      const id = "s" + ++sequence;
      await context.storage.set("source-" + id, page);
      check.sourceIds.push(id);
      pages.push({
        id,
        lookup,
        ...(page.publishedAt ? { publishedAt: page.publishedAt } : {}),
        url: page.url,
        retrievedAt: page.retrievedAt,
        truncated: page.truncated,
        text: page.text,
      });
    }
  }
  for (const { urls, check } of topics) {
    for (const p of pages) {
      if (urls.includes(p.url) && !check.sourceIds.includes(p.id)) check.sourceIds.push(p.id);
    }
    if (check.sourceIds.length) check.status = "read";
  }
  if (!pages.length && (!exploring || unavailable))
    gaps.add("没有可核对的原文，开放、费用、场次和预约规则均待确认");
  return {
    pages,
    sourceCount: sequence,
    checks,
    gaps: [...gaps],
    ...(diagnostics.size ? { diagnostics: [...diagnostics] } : {}),
    requests,
    unavailable,
  };
}
