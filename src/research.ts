import type { CodeContext, FileApi, LoomInput, StorageApi } from "@intloom/loom-sdk";
import type { Brief, Page, Research } from "./contract.ts";

import { credential, privateData, privateLabel, publicSource, safeText } from "./public.ts";
export { publicSource, safeText } from "./public.ts";

const credentialValue = new RegExp(
  credential.source +
    String.raw`\s*(?:是|为|is\b)?\s*[:：=]?\s*#?\s*["'“]?[a-z\d][\w+./=@#-]*(?:[ \t]+\d+(?![\w:：./-]))*["'”]?`,
  "giu",
);

function privateClause(part: string) {
  const normalized = part.normalize("NFKC");
  return (
    credential.test(normalized) || privateData.test(normalized) || privateLabel.test(normalized)
  );
}

export function clean(s: string) {
  const withoutLinks = s.replace(/https?:\/\/[^\s，。；）)]+/giu, "[链接已隐藏]");
  const cleaned = withoutLinks
    .replace(credentialValue, "[已隐藏私人信息]")
    .replace(/[（(][^()（）\n]*[)）]/gu, (part) =>
      privateClause(part) ? "（[已隐藏私人信息]）" : part,
    )
    .replace(/[\w.+-]+@[\w.-]+\.\w+|1[3-9]\d[ -]?\d{4}[ -]?\d{4}/gu, "[已隐藏私人信息]")
    .split(/(?<=[，。；,;\n])/u)
    .map((part) => (privateClause(part) ? "[已隐藏私人信息]" : part))
    .join("")
    .trim();
  // A stop request in a redacted clause still applies. Ignore URL paths.
  const stop = /\/stop\b/iu;
  return stop.test(withoutLinks.normalize("NFKC")) && !stop.test(cleaned)
    ? "/stop " + cleaned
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

type ResearchContext = Pick<CodeContext, "web" | "signal"> & { storage: Pick<StorageApi, "set"> };
type Lookup = NonNullable<Page["lookup"]>;
// A search hit is only a lead. Its URL stays in Run storage, separated from
// the source IDs and bodies that are eligible for citation.
export type Lead = { id: string; topic: string; lookup: Lookup; title: string; url: string };
type Collection<T> = Omit<Research, "pages"> & { pages: T[] };
export const researchBudget = 20;
export const explorationBudget = 4;
export const pageLimit = 12;
const noPages = "没有可核对的原文，开放、费用、场次和预约规则均待确认";
const stopSearching = new Set([
  "not_configured",
  "budget_exhausted",
  "quota_exceeded",
  "rate_limited",
]);

// Some providers return HTTP error documents, challenge pages or empty site
// shells as successful reads. Keep short rules usable, and never rewrite a
// page that passes this check. The verifier needs its original wording.
const blocked =
  /^(?:[45]\d\d\b\s*[-:：]?\s*)?(?:internal (?:server )?error|bad gateway|access denied|forbidden(?=\s*$)|page not found|not found|just a moment|checking your browser|verify (?:that )?you are human|(?:please )?(?:enable|turn on) javascript|you need to enable javascript|访问受限|拒绝访问|请完成安全验证|请开启javascript|页面不存在|该页面无法访问)/iu;
const navigation =
  /^(?:[\s*#|·>»/\-]|首页|导航|资讯|搜索|登录|注册|网站地图|联系我们|返回顶部|home\b|menu\b|search\b|sign in\b|log in\b|skip to (?:main )?content\b)+$/iu;

export function contentLine(line: string) {
  return /[\p{L}\p{N}]/u.test(line) && !navigation.test(line) && !blocked.test(line);
}

function hasBody(text: string) {
  const lines = text
    .trim()
    .split(/\r?\n/u)
    .map((s) => s.trim());
  return !blocked.test(lines[0]!) && lines.some(contentLine);
}

// Discovery only. Exact words in a title miss multi-part names with no
// whitespace. Bound the contribution of neighboring character matches and
// untrusted snippets. Neither is retained as evidence.
export function relevance(query: string) {
  const normalize = (value: string) => value.normalize("NFKC").toLowerCase();
  const tokens = normalize(query)
    .split(/\s+/u)
    .filter((t) => t.length >= 2 && !/^\d/u.test(t));
  const pairs = new Set<string>();
  for (const word of tokens) {
    for (const match of word.matchAll(/(?=(\p{Script=Han}{2}))/gu)) pairs.add(match[1]!);
  }
  return (hit: { title: string; snippet?: string | undefined }) => {
    const title = normalize(hit.title);
    const preview = normalize((hit.snippet ?? "").slice(0, 500));
    const words = tokens.reduce(
      (n, t) => n + (title.includes(t) ? 1 : preview.includes(t) ? 0.4 : 0),
      0,
    );
    if (!pairs.size) return words;
    let count = 0;
    for (const pair of pairs) {
      if (title.includes(pair)) count += 2;
      else if (preview.includes(pair)) count++;
    }
    return words + (2 * count) / pairs.size;
  };
}

export async function researchTrip(
  brief: Pick<Brief, "overview" | "focus" | "experience"> & { priority?: string[] },
  context: ResearchContext,
  previous?: Research,
  restart = false,
  reserve = 0,
): Promise<Research> {
  const exploring = !previous && brief.focus.length === 0;
  const limit = Math.min(researchBudget - reserve, exploring ? explorationBudget : researchBudget);
  const queries = new Map<string, Lookup>();
  if (!previous || restart) queries.set(brief.overview, "overview");
  const experience = new Set(brief.experience);
  for (const query of brief.priority ?? []) {
    if (!queries.has(query)) queries.set(query, experience.has(query) ? "experience" : "reference");
    experience.delete(query);
  }
  const references = [...new Set(brief.focus)].filter((q) => !experience.has(q) && !queries.has(q));
  const capacity = Math.floor((limit - (previous?.requests ?? 0)) / 2);
  const slots = Math.max(0, capacity - queries.size - experience.size);
  for (const q of references.slice(0, slots)) queries.set(q, "reference");
  for (const q of experience) if (!queries.has(q)) queries.set(q, "experience");
  for (const q of references.slice(slots)) queries.set(q, "reference");
  return collectPages(queries, context, previous, {
    limit,
    exploring,
    restart,
    project: (page) => page,
  });
}

// Agents keep only the index, so a follow-up can deduplicate sources without reloading bodies.
export async function collectPages<T extends Omit<Page, "text">>(
  queries: ReadonlyMap<string, Lookup>,
  context: ResearchContext,
  previous: Collection<T> | undefined,
  {
    limit,
    exploring,
    restart,
    project,
    beforeRequest,
    breadth,
    picks = [],
    onLeads,
  }: {
    limit: number;
    exploring: boolean;
    restart?: boolean;
    project: (page: Page, topic: string) => T;
    beforeRequest?: (requests: number, sourceCount: number) => Promise<void>;
    breadth?: boolean;
    picks?: Lead[];
    onLeads?: (hits: Lead[], attempted: ReadonlySet<string>) => void;
  },
): Promise<Collection<T>> {
  let requests = previous?.requests ?? 0;
  const pages = restart ? [] : [...(previous?.pages ?? [])];
  const maxPages = exploring ? 2 : pageLimit;
  const capacity = Math.min(maxPages - pages.length, Math.floor((limit - requests) / 2));
  let sequence = previous?.sourceCount ?? previous?.pages.length ?? 0;
  type Check = NonNullable<Research["checks"]>[number];
  const checks: Check[] = restart ? [] : [...(previous?.checks ?? [])];
  const diagnostics = new Set<string>(previous?.diagnostics);
  const gaps = new Set<string>(restart ? [] : previous?.gaps);
  let unavailable = previous?.unavailable ?? false;
  if (unavailable && restart) gaps.add("检索不可用，新目的地的公开资料待确认");
  const topics: { lookup: Lookup; urls: string[]; check: Check }[] = [];
  const hitsForLater: Lead[] = [];
  // One topic per selected URL preserves the requested order, even when
  // several leads originally belonged to a single query.
  for (const hit of picks) {
    if (!publicSource(hit.url)) continue;
    const check: Check = { query: hit.topic, status: "deferred", sourceIds: [] };
    topics.push({ lookup: hit.lookup, urls: [hit.url], check });
  }
  let scheduled = 0;
  for (const [query, lookup] of queries) {
    context.signal.throwIfAborted();
    // Check common full-width spellings before sending the original public name to the provider.
    const normalized = query.normalize("NFKC");
    if (
      !safeText(normalized) ||
      privateLabel.test(normalized) ||
      /[\/<>@\p{Cc}\p{Cf}]|(?:我(?:的|们|想|已)|帮我|本人|家人|联系人|手机号|电话|邮箱|\b(?:my|our|contact|passport)\b)/iu.test(
        normalized,
      )
    ) {
      diagnostics.add("检索词含链接或疑似个人资料，已跳过");
      continue;
    }
    // A previously read visitor report must not suppress an independent rule lookup.
    if (
      checks.some(
        (row) =>
          row.query === query &&
          pages.some((p) => p.lookup === lookup && row.sourceIds.includes(p.id)),
      )
    )
      continue;
    const check: Check = { query, status: "deferred", sourceIds: [] };
    const retry = checks.findIndex((row) => row.query === query && row.status !== "read");
    if (retry < 0) checks.push(check);
    else checks[retry] = check;
    if (unavailable) {
      check.status = "unavailable";
      continue;
    }
    if (scheduled >= capacity) continue;
    scheduled++;
    requests++;
    await beforeRequest?.(requests, sequence);
    const hits = await context.web.search({ query, limit: 5 });
    if (hits.status !== "ok") {
      check.status = "failed";
      if (hits.status === "not_configured") gaps.add("未配置网页检索，仅提供游玩建议。");
      else diagnostics.add("检索未完成 · " + hits.status);
      if (stopSearching.has(hits.status)) {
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
    const score = relevance(query);
    const priority = (hit: { url: string; title: string }) => authority(hit) + score(hit);
    const ranked = hits.results
      .filter((hit) => publicSource(hit.url))
      .sort((a, b) => priority(b) - priority(a))
      .slice(0, 5);
    const urls = ranked.map((hit) => hit.url);
    if (breadth) {
      for (const [i, { title, url }] of ranked.entries()) {
        const label = title
          .normalize("NFKC")
          .replace(/[\p{Cc}\p{Cf}]/gu, " ")
          .trim();
        if (!label || !safeText(label) || privateLabel.test(label)) continue;
        hitsForLater.push({
          id: "h" + (requests * 10 + i),
          topic: query,
          lookup,
          title: label.slice(0, 80),
          url,
        });
      }
    }
    if (!urls.length) diagnostics.add("部分主题没有可公开引用的页面");
    check.status = "no_page";
    topics.push({ lookup, urls, check });
  }
  const known = new Map(pages.map((page) => [page.url, page]));
  const attempted = new Set(known.keys());
  const hosts = new Set(pages.map((page) => new URL(page.url).hostname));
  type Topic = (typeof topics)[number];
  function sources({ urls, lookup }: Topic) {
    const ids = new Set<string>();
    for (const url of urls) {
      const p = known.get(url);
      // Discovery by a different route cannot promote a visitor report to a rule.
      if (p && p.lookup === lookup) ids.add(p.id);
    }
    return [...ids];
  }
  const canRead = () => !unavailable && requests < limit && pages.length < maxPages;
  // Give each topic a turn. Retry gaps before collecting a second source for
  // any covered topic. Failed attempts cost requests, never usable page slots.
  for (const count of breadth || picks.length ? [1] : [1, 2]) {
    let progress = true;
    while (progress && canRead()) {
      progress = false;
      for (const topic of topics) {
        context.signal.throwIfAborted();
        if (!canRead()) break;
        if (sources(topic).length >= count) continue;
        const { lookup, urls, check } = topic;
        const choices = urls.filter((candidate) => !attempted.has(candidate));
        const distinct = choices.find((candidate) => !hosts.has(new URL(candidate).hostname));
        const url = (count === 2 ? distinct : undefined) ?? choices[0];
        if (!url) continue;
        progress = true;
        attempted.add(url);
        requests++;
        await beforeRequest?.(requests, sequence);
        const page = await context.web.read({ url, maxChars: 5500 });
        if (page.status !== "ok") {
          unavailable = stopSearching.has(page.status);
          check.status = unavailable ? "unavailable" : "failed";
          if (page.status === "not_configured") gaps.add("未配置网页检索，仅提供游玩建议。");
          diagnostics.add("页面未能读取 · " + page.status);
          continue;
        }
        if (!publicSource(page.url) || !hasBody(page.text)) {
          check.status = "failed";
          diagnostics.add("页面缺少可引用的公开正文");
          continue;
        }
        attempted.add(page.url);
        const prior = known.get(page.url);
        if (prior) {
          known.set(url, prior);
          continue;
        }
        hosts.add(new URL(page.url).hostname);
        const id = "s" + ++sequence;
        await context.storage.set("source-" + id, page);
        const saved = project(
          {
            id,
            lookup,
            ...(page.publishedAt ? { publishedAt: page.publishedAt } : {}),
            url: page.url,
            retrievedAt: page.retrievedAt,
            truncated: page.truncated,
            text: page.text,
          },
          check.query,
        );
        pages.push(saved);
        known.set(page.url, saved);
        known.set(url, saved);
      }
    }
  }
  for (const topic of topics) {
    const { check } = topic;
    check.sourceIds = sources(topic);
    if (check.sourceIds.length) check.status = "read";
    else if (unavailable) check.status = "unavailable";
    if (picks.length) {
      const prior = checks.find(
        (row) =>
          row.query === check.query &&
          (!row.sourceIds.length ||
            pages.some((p) => row.sourceIds.includes(p.id) && p.lookup === topic.lookup)),
      );
      if (!prior) checks.push(check);
      else if (check.sourceIds.length) {
        prior.sourceIds = [...new Set([...prior.sourceIds, ...check.sourceIds])];
        prior.status = "read";
      }
    }
  }
  onLeads?.(hitsForLater, attempted);
  if (pages.length) gaps.delete(noPages);
  else if (!exploring || unavailable) gaps.add(noPages);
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
