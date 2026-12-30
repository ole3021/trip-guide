import { finding, type Finding } from "./findings.ts";
import type { Review, Page } from "./contract.ts";
// Collapsing whitespace must not turn the last number of one row and the
// first number of the next into a single value.
// Keep English word boundaries so "pm on weekends" cannot become "pmonweekends".
const normal = (s: string) => s.replace(/\s+/gu, " ").replace(/(?<![a-z\d]) | (?![a-z\d])/giu, "");
type Arrangement = Review["draft"]["arrangements"][number];
type Window = NonNullable<Arrangement["session"]>;

// Use the same conversion for user commitments and published schedules.
// Do it before removing spaces, while English word boundaries are intact.
export function englishClock(text: string) {
  return text
    .replace(/(?<!\d:)\b12(?::00)?\s*(noon|midnight)\b/giu, (_, label) =>
      label.toLowerCase() === "noon" ? "12:00" : "00:00",
    )
    .replace(
      /(?<!\d:)\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?\s*m\b\.?/giu,
      (_, hour, minute, period) => {
        const h = (Number(hour) % 12) + (period.toLowerCase() === "p" ? 12 : 0);
        return String(h).padStart(2, "0") + ":" + (minute ?? "00");
      },
    );
}

// Compare translated times without changing the excerpt stored for source verification.
export function clockText(text: string) {
  return englishClock(text.replaceAll("：", ":"))
    .replace(
      /(?:下午|晚上|中午)(\d{1,2}):/gu,
      (_, hour) => (Number(hour) < 12 ? Number(hour) + 12 : hour) + ":",
    )
    .replace(
      /(上午|下午|晚上|中午)?(\d{1,2})(?:点|时)(?:(半)|(\d{1,2})分?)?/gu,
      (_, period, h, half, m) =>
        String(Number(h) + (period && period !== "上午" && Number(h) < 12 ? 12 : 0)).padStart(
          2,
          "0",
        ) +
        ":" +
        (half ? "30" : (m ?? "00").padStart(2, "0")),
    )
    .replace(/(?<!\d)(\d):/g, "0$1:");
}

export const months =
  "January February March April May June July August September October November December".split(
    " ",
  );

const writtenMonths = "一 二 三 四 五 六 七 八 九 十 十一 十二".split(" ");

// Translate a calendar expression only in a date context. Month names cannot
// substantiate a count, price or the hour part of a time.
function unsupportedNumbers(claim: string, quote: string) {
  const clock = clockText(quote);
  const missing: number[] = [];
  const normalized = clockText(claim);
  // Do not splice times from two distinct sessions into one opening interval.
  if (clock.match(clockRange)) {
    for (const range of normalized.match(clockRange) ?? []) {
      const [start, end] = range.match(/\d\d:\d\d/gu)!;
      if (!hasRange(clock, { start: start!, end: end! })) missing.push(...numbers(range));
    }
  }
  const remainder = normalized
    .replace(
      /(?<!\d)(\d{1,2})月(\d{1,2})(?:日?[-–—至到](\d{1,2}))?日/gu,
      (date, month, day, end) => {
        const name = months[Number(month) - 1];
        if (!name) return date;
        const days = end ? day + "\\s*[-–—]\\s*" + end : day;
        const word = "(?:" + name + "|" + name.slice(0, 3) + ")";
        const match = new RegExp(
          "\\b(?:" + days + "\\s+" + word + "|" + word + "\\.?\\s+" + days + ")\\b",
          "i",
        );
        return match.test(quote) ? "" : date;
      },
    )
    .replace(/(?<!\d)(\d{1,2})月(?!\d)/gu, (value, month) => {
      const index = Number(month) - 1;
      const name = months[index];
      if (!name) return value;
      const pattern = new RegExp(
        "(?<![一二三四五六七八九十])" +
          writtenMonths[index] +
          "月|\\b(?:" +
          name +
          "|" +
          name.slice(0, 3) +
          ")\\b",
        "iu",
      );
      return pattern.test(quote) ? "" : value;
    })
    .replace(/(?<!\d)\d{1,2}[:：][0-5]\d(?!\d)/gu, (time) => {
      if (!new RegExp("(?<!\\d)" + clockText(time) + "(?!\\d)").test(clock))
        missing.push(...numbers(time));
      return "";
    });
  const evidence = numbers(quote);
  return missing.concat(numbers(remainder).filter((n) => !evidence.includes(n)));
}

export function hasRange(quote: string, window: Window) {
  const times = clockText(quote);
  return new RegExp(
    `(?<!\\d)${window.start}\\s*(?:[-–—~～到至]|to)\\s*${window.end}(?!\\d)`,
    "i",
  ).test(times);
}

// Match one date or a complete range, including a second date without a repeated year.
export function coversDates({ quote, first, last }: NonNullable<Arrangement["announcement"]>) {
  const interval =
    /(?<!\d)(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})(?:日|(?!\d))(?:\s*(?:[-–—~～到至]|to)\s*(?:(\d{4})[年/.-])?(\d{1,2})[月/.-](\d{1,2})(?:日|(?!\d)))?/u;
  const match = interval.exec(quote);
  if (
    !match ||
    quote.slice(match.index + match[0].length).match(dayPattern) ||
    (clockText(quote).match(clockRange)?.length ?? 0) > 1
  )
    return false;
  const [, year, month, day, lastYear, lastMonth, lastDay] = match;
  const iso = (y: string, m: string, d: string) =>
    [y, m.padStart(2, "0"), d.padStart(2, "0")].join("-");
  const from = iso(year!, month!, day!);
  return first === from && last === (lastDay ? iso(lastYear ?? year!, lastMonth!, lastDay) : from);
}

const numbers = (s: string) => (s.match(/\d+(?:\.\d+)?/gu) ?? []).map(Number);

export const transportSchedule =
  /(?:末班|首班|第一班|最后一班|最早出发|发车|开车时间|停运|班次|(?:first|last) (?:bus|train|shuttle)|earliest departure|departs?)/iu;

const optional = /无需预约|免预约|不用预约|不需要预约|no reservation (?:required|needed)/iu;
const mandatory =
  /(?:必须|须|需|实行|仅限|只接受)(?:提前|实名制?|分时段|网上|线上|预约制){0,3}预约|reservations? (?:are )?required/iu;

export function reservationRule(value: string) {
  if (/是否|能否|待核|未确认|[?？]|whether/iu.test(value)) return;
  if (optional.test(value)) return "optional";
  if (mandatory.test(value)) return "mandatory";
}

export function verifier(sources: Map<string, Page>, issues: Finding[]) {
  return function verify(
    id: string,
    sourceId: string,
    { quote, claim }: { quote: string; claim?: string },
  ) {
    const page = sources.get(sourceId);
    const evidenceIssue = (rule: string, reason: string) =>
      issues.push(
        finding(rule, id + " " + reason, [id, sourceId], { sourceId, sourceFound: !!page }),
      );
    const excerpt = normal(quote);
    const body = page && normal(page.text);
    const at = body?.indexOf(excerpt) ?? -1;
    if (
      at < 0 ||
      (/^\d/.test(excerpt) && /\d/.test(body?.[at - 1] ?? "")) ||
      (/\d$/.test(excerpt) && /\d/.test(body?.[at + excerpt.length] ?? "")) ||
      (/(?<!\d)(?:1[0-2]|0?[1-9])(?::[0-5]\d)?$/u.test(excerpt) &&
        /^\s*(?:[ap]\.?\s*m(?:\.|\b)|noon|midnight)/iu.test(body?.slice(at + excerpt.length) ?? ""))
    )
      evidenceIssue(
        page ? "quote_mismatch" : "missing_source",
        "的依据缺失或引文与原文不符，请复核 " +
          sourceId +
          " 的引用。用能支持结论的原文短句或单行，长段可用 @span(起始原文|||结束原文)，无法支持就删去相关细节",
      );
    if (!claim) return;
    if (
      (optional.test(claim) && mandatory.test(quote) && !optional.test(quote)) ||
      (mandatory.test(claim) &&
        !optional.test(claim) &&
        optional.test(quote) &&
        !mandatory.test(quote.replace(optional, "")))
    )
      evidenceIssue("reservation_claim", "预约要求与引文含义相反");
    const cutoff = closingEntry(claim);
    if (cutoff && closingEntry(quote) !== cutoff)
      evidenceIssue("closing_entry_claim", "停止入场时刻与引文不符");
    if (/免费|免票|free admission/iu.test(claim) && !/免费|免票|free admission/iu.test(quote))
      evidenceIssue("free_admission_claim", "免费信息缺少对应依据");
    if (/(?:并非|不可|不能|不支持|未提供|不允许|不提供|no |not )$/iu.test(body?.slice(0, at) ?? ""))
      evidenceIssue("omitted_negation", "引文遗漏前置否定条件");
    const missing = unsupportedNumbers(claim, quote);
    if (missing.length || !pricesMatch(claim, quote))
      evidenceIssue(
        "numeric_claim",
        "声称的数字未见本条引文，核对 " + sourceId + " 的数值、单位与时间，推断另写为建议或删去",
      );
    for (const title of claim.match(/《[^》]+》/gu) ?? []) {
      if (!quote.includes(title))
        evidenceIssue("program_claim", "篇目未见本条引文，请保留原文名称或省去未经证实的译名");
    }
  };
}

// Only attach a deadline from the same excerpt, never from an unrelated section of the page.
export function closingEntry(text: string) {
  const times = clockText(text);
  const marker =
    /(?:停止(?:检票|入[场园馆内院]|进[场园馆])|最[晚后](?:检票|入[场园馆内院]|进[场园馆])|入[场园馆]截止|last\s+(?:entry|admission)|admission\s+ends)/iu;
  const at = marker.exec(times);
  if (!at) return;
  const after = times.slice(at.index + at[0].length);
  const before = times.slice(0, at.index);
  return (
    /^(?:时间|为|至|at|is|[:：\s])*(\d\d:\d\d)/iu.exec(after)?.[1] ??
    /(\d\d:\d\d)\s*(?:起|后)?\s*$/u.exec(before)?.[1]
  );
}

const dayPattern = /(?<!\d)(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})(?:日|(?!\d))/gu;
const clockRange = /\d\d:\d\d\s*(?:[-–—~～到至]|to)\s*\d\d:\d\d/giu;

export function inNotice(
  body: string | undefined,
  notice: NonNullable<Arrangement["announcement"]>,
  excerpt: string,
) {
  if (!body) return false;
  const text = normal(body);
  const header = normal(notice.quote);
  const start = text.indexOf(header);
  const detail = normal(excerpt);
  if (start < 0) return false;
  if (header.includes(detail)) return true;
  const at = text.indexOf(detail);
  if (at < 0 || text.indexOf(detail, at + 1) !== -1) return false;
  const between =
    at < start ? text.slice(at, start) : text.slice(start + header.length, at + detail.length);
  if (between.length > 900 || between.match(dayPattern) || clockText(between).match(clockRange))
    return false;
  const titles = between.match(/《[^》]+》/gu) ?? [];
  if (titles.some((name) => !notice.details.some((d) => d.claim.includes(name)))) return false;
  // Prices following a new title must not be borrowed for a different program.
  return !titles.length || titles.every((name) => detail.includes(name) || header.includes(name));
}

export function applies(quote: string, date?: string) {
  const interval =
    /(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})日?\s*[-—–~至到]\s*(?:(\d{4})[年/.-])?(\d{1,2})[月/.-](\d{1,2})/u.exec(
      quote,
    );
  if (date) {
    for (const match of quote.matchAll(dayPattern)) {
      const iso = [match[1], match[2]!.padStart(2, "0"), match[3]!.padStart(2, "0")].join("-");
      if (
        date === iso &&
        /^\s*(?:当日|全天|临时|暂停|将|起|[，,：: ])*(?:停演|闭馆|闭园|不开放|停业|停航|取消当日|暂停开放)/u.test(
          quote.slice(match.index + match[0].length),
        )
      )
        return false;
    }
    const closed =
      /(?:每?周|星期)([日天一二三四五六])(?:全天)?(?:闭馆|闭园|休息|不开放|停业)/u.exec(quote);
    if (closed && "日一二三四五六"[new Date(date).getUTCDay()] === closed[1]?.replace("天", "日"))
      return false;
  }
  if (!interval) {
    const cutoff = /(?:截至|截止至?|有效期至|仅限)\s*(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})/u.exec(
      quote,
    );
    if (!cutoff) return true;
    const end = cutoff[1] + "-" + cutoff[2]!.padStart(2, "0") + "-" + cutoff[3]!.padStart(2, "0");
    return !!date && (cutoff[0].startsWith("仅限") ? date === end : date <= end);
  }
  const iso = (year: string, month: string, day: string) =>
    [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  return (
    !!date &&
    iso(interval[1]!, interval[2]!, interval[3]!) <= date &&
    date <= iso(interval[4] ?? interval[1]!, interval[5]!, interval[6]!)
  );
}

// Keep adjacent restrictions when an excerpt stops immediately after the opening interval.
export function ruleContext(page: Page | undefined, quote: string) {
  if (!page) return quote;
  const paragraph = page.text
    .split(/[。；;\n]/u)
    .find((part) => normal(part).includes(normal(quote)));
  if (!paragraph || (paragraph.match(/\d{1,2}[:：]\d{2}\s*[-—–~至到]/gu)?.length ?? 0) > 1)
    return quote;
  return paragraph;
}

export function pricesMatch(claim: string, quote: string) {
  const prices = normal(claim).matchAll(
    /(?:[¥￥$€£]\d+(?:\.\d+)?|\d+(?:\.\d+)?(?:元|人民币|美元|欧元|英镑|CNY|USD|EUR))/giu,
  );
  const currency = (s: string) => {
    if (/\$|美元|USD/iu.test(s)) return "USD";
    if (/€|欧元|EUR/iu.test(s)) return "EUR";
    if (/£|英镑/iu.test(s)) return "GBP";
    if (/[¥￥]|元|人民币|CNY/iu.test(s)) return "CNY";
  };
  const parts = quote.replace(/[^\S\n]+/gu, "").split(/[。，、,；;\n]/u);
  for (const match of prices) {
    const price = match[0];
    const amount = numbers(price)[0];
    const before = match.input
      .slice(0, match.index)
      .split(/[。，、,；;]/u)
      .at(-1)!;
    const label = /([\p{L}]{1,12}(?:票|桌|席|座))(?:(?:每|一)[位人张])?[：:]?$/u.exec(before)?.[1];
    if (
      !parts.some((part) => {
        if (label && parts.some((p) => p.includes(label)) && !part.includes(label)) return false;
        for (const token of part.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d.])/gu)) {
          if (Number(token[0]) !== amount) continue;
          const left = part.slice(0, token.index);
          const right = part.slice(token.index + token[0].length);
          if (/^(?:人次?|张|位|个|天|场|次|分|岁|年|日|月|小时|[:：%])/u.test(right)) continue;
          const unit = currency(
            (/[¥￥$€£]$|(?:CNY|USD|EUR)$/iu.exec(left)?.[0] ?? "") +
              (/^(?:美元|欧元|英镑|元|人民币|CNY|USD|EUR)/iu.exec(right)?.[0] ?? ""),
          );
          if (
            unit
              ? unit === currency(price)
              : currency(price) === "CNY" && /(?:票|桌|席|座|价格|费)[：:]?$/u.test(left)
          )
            return true;
        }
        return false;
      })
    )
      return false;
  }
  return true;
}

// When the excerpt ends directly before a parenthetical entry deadline, require
// retaining that condition as well. Never search across unrelated page sections.
export function omittedEntry(body: string | undefined, quote: string) {
  const text = normal(body ?? "");
  const at = text.indexOf(normal(quote));
  if (at < 0 || closingEntry(quote)) return false;
  const suffix = text.slice(at + normal(quote).length);
  const adjacent = /^[（(，,；;](?:[\d:：]{4,5})?(?:起|后)?(?:停止|最[晚后]|last)/iu.test(suffix);
  return adjacent && !!closingEntry(suffix.slice(0, 30));
}

export function statedHours(quote: string) {
  const ranges = clockText(quote).match(clockRange);
  if (ranges?.length !== 1 || !/开放|开馆|开园|营业|参观|open|hours|入馆|入场/iu.test(quote))
    return;
  const [start, end] = ranges[0]!.match(/\d\d:\d\d/gu) ?? [];
  if (start && end && start < end) return { start, end };
}
