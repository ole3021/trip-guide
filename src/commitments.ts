import type { Brief } from "./contract.ts";
import { clockText, hasRange } from "./evidence.ts";

type Fixed = Brief["fixed"][number];
const compact = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .replace(/(?<!\d)\s+|\s+(?!\d)/gu, "");
const booked =
  /已(?:经)?(?:成功)?(?:预?[约订]|買|買好|买|购票|預約)|[买订约]好|预[约订](?:成功|了)|booked|confirmed|reserved/iu;
const required =
  /必须|务必|一定要|保留|不能错过|非去不可|专程|只为|想听的只有|必看|必去|不能换|不可替代|must|keep|required/iu;
const negative =
  /(?:没(?:有)?|不|别|并未|还未|未曾|尚未|从未|尚没|不曾|并非|不是|未|想|准备|打算|希望|计划)(?:已(?:经)?)?(?:预?[约订]|买|购票|預約)|(?:没(?:有)?|并未|尚未|不是|并非|未|不算)已|(?:预?[约订]|购票)(?:未成功|失败)|(?:不必|不用|不再|无需|不要|别|并非|不是|不)(?:保留|必须|一定|必去|必看)|(?:not|never|n't|un)(?:yet|already)?(?:booked|confirmed|reserved)/iu;
const hypothetical =
  /假如|例如|比如|举例|如果|万一|是否|能否|可以.{0,4}吗|[?？]|whatif|forexample|suppose/iu;
const other =
  /(?:替|帮|给|为)(?:朋友|同事|别人|他|她)|(?:朋友|同事|别人|其他人|邻居|客户|他|她)(?:自己|单独|个人|的)?(?:那边|说|告诉我)?(?:已|订|预|买|约|有票|会去|需要|必须|一定|保留)|(?:已订|已约|已预约)给(?:朋友|同事|别人|他|她)|(?:myfriend|he|she|they)(?:has|have|already)?(?:booked|reserved)|(?:booked|reserved)for(?:myfriend|them|someoneelse)/iu;
const withdrawal =
  /取消|撤回|不去|不看|不听|不再保留|不要保留|放弃|退票|退订|cancel(?:led|ed)?|dropit|skipit/iu;
const essential =
  /(?:必须|务必|一定要)(?:保留|参加|参观|去|看|听)|不能错过|非去不可|不可替代|must(?:visit|keep|attend)/iu;
const changed =
  /改(?:期|成|为|到|约|签|在)|换(?:成|到)|重新预?[订约]|推迟|提前到|调整至|reschedul|movedto|changedto/iu;

function cancelled(part: string) {
  return (
    withdrawal.test(part) &&
    !hypothetical.test(part) &&
    !/不(?:会|要|用|想)?取消|未取消|没(?:有)?取消|别取消|不退票|无需取消|怎么取消|取消吗|取消怎么办|donotcancel|don'tcancel/iu.test(
      part,
    )
  );
}

// Keep offsets into the original statements. A shortened excerpt cannot discard a
// negation, a different subject or an inconvenient date beside the named object.
function clauses(statements: string[]) {
  const original = statements.map(compact).join("\n");
  const parts = Array.from(original.matchAll(/[^,。!?;\n]+[!?]?/gu), (m) => ({
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));
  return { original, parts };
}

function schedule(s: string) {
  const dates = Array.from(
    s.matchAll(/(?<!\d)(?:(\d{4})[年/.-])?(\d{1,2})[月/.-](\d{1,2})(?:[号日]|(?![\d:]))/gu),
    ([, year, month, day]) =>
      (year ? year + "-" : "") + month!.padStart(2, "0") + "-" + day!.padStart(2, "0"),
  );
  if (!dates.length) {
    const day = /(?<!\d)(\d{1,2})[日号]/u.exec(s);
    if (day) dates.push("-" + day[1]!.padStart(2, "0"));
  }
  const text = clockText(s);
  const times = text.match(/(?<!\d)(?:[01]\d|2[0-3]):[0-5]\d(?!\d)/gu) ?? [];
  return { dates, times, text };
}

function checkSchedule(f: Fixed, statement: string, issues: string[]) {
  const { dates, times, text } = schedule(statement);
  const weekday = /(?:周|星期)([日天一二三四五六])/u.exec(statement)?.[1];
  if (
    dates.some((date) => !f.date?.endsWith(date)) ||
    (weekday &&
      (!f.date ||
        new Date(f.date).getUTCDay() !== "日一二三四五六".indexOf(weekday.replace("天", "日"))))
  )
    issues.push(f.id + " 日期缺失或与用户原话不符");
  if (f.date && !dates.length && !weekday && /(?:另一天|日期未定|没定日期)/u.test(statement))
    issues.push(f.id + " 日期未定");
  const start = f.window?.start ?? f.entryTime;
  if (
    start &&
    ((/上午|早上/u.test(statement) && start >= "12:00") ||
      (/下午|晚上/u.test(statement) && start < "12:00"))
  )
    issues.push(f.id + " 入场时刻与原话不符");
  if (f.window && f.window.start >= f.window.end) issues.push(f.id + " 时段无效");
  if (
    (f.window && (!hasRange(text, f.window) || !!f.entryTime)) ||
    (f.entryTime && (times.length !== 1 || times[0] !== f.entryTime)) ||
    (times.length === 1 && !f.entryTime) ||
    (times.length > 1 && (!f.window || times.length !== 2))
  )
    issues.push(f.id + " 预约时段缺失或与原话不符，单一入场时刻用 entryTime，不能推测结束时间");
}

// A booking verb must refer to this object. Strip intervening schedule words,
// never arbitrary words that could be another object of the verb.
function belongs(s: string, name: string, predicate = booked) {
  const verb = predicate.exec(s);
  if (!verb) return false;
  const at = s.indexOf(name);
  if (at < 0) return false;
  const middle =
    at < verb.index
      ? s.slice(at + name.length, verb.index)
      : s.slice(verb.index + verb[0].length, at);
  return !middle.replace(
    /\s|周[日天一二三四五六]|上午|下午|中午|晚上|早上|今天|明天|后天|入场|入馆|[年月日号点分时半\d:./~～–—-]|的|在|了|好|妥|门?票|预[订约]|已经?|这次|参加|参观|去|看|听|项目|体验|安排|一下|the|visit|本人|我们|我|[《》「」()“”]|(?:for|at|the|tickets?|have|has|is|am|pm)/giu,
    "",
  );
}

export function bookingParty(evidence: string) {
  const text = compact(evidence);
  if (/只有我|仅我|就我一人|只(?:给|为)我|onlyi(?:have|booked)|justforme/iu.test(text))
    return "仅限本人";
  if (
    /我们(?:全员|两人|俩|都)|所有同行者|全员(?:都)?已|(?:everyone|weall)(?:has|have|booked)/iu.test(
      text,
    )
  )
    return "同行全员";
}

// Only a coordinated list can share a reservation verb. A separate action
// following a conjunction does not name another reservation.
function coordinatedItems(clause: string) {
  const items = clause.split(/、|以及|和|与|及/gu);
  const action = items.findIndex(
    (item, i) =>
      i > 0 &&
      /(?:会[合面]|汇合|碰面|一起|再去|想去|计划|准备|打算|见面|讨论|商量|同行)/u.test(item),
  );
  return action > 0 ? items.slice(0, action) : items;
}

export function checkCommitments(brief: Brief, statements: string[]) {
  const issues: string[] = [];
  const { original, parts } = clauses(statements);
  const covered = new Set<number>();
  for (const fixed of brief.fixed) {
    const evidence = compact(fixed.evidence);
    const name = compact(fixed.name);
    const at = original.lastIndexOf(evidence);
    const index = parts.findIndex(
      (p) => p.end > at && p.start < at + evidence.length && p.text.includes(name),
    );
    if (at < 0) issues.push(fixed.id + " 的依据不在原输入或用户回答中");
    if (!evidence.includes(name)) issues.push(fixed.id + " 项目名不在用户原句中");
    const part = index >= 0 ? parts[index]!.text : evidence;
    const prior = parts[index - 1];
    const contextual =
      prior &&
      original.slice(prior.end, parts[index]!.start) === "," &&
      /(?:比如|例如|假如|如果|举例|朋友的行程|别人的行程)$/u.test(prior.text);
    const invalid =
      contextual ||
      negative.test(part) ||
      hypothetical.test(part) ||
      other.test(part) ||
      cancelled(part);
    if (fixed.reserved && bookingParty(part) !== bookingParty(evidence))
      issues.push(fixed.id + " 不得省略或改变预约适用人");
    const items = coordinatedItems(part);
    const related = brief.fixed.filter((f) => f.reserved && part.includes(compact(f.name)));
    const coordinated =
      items.length > 1 &&
      related.length === items.length &&
      related.some((f) => belongs(part, compact(f.name))) &&
      items.every((clause) => related.some((f) => clause.includes(compact(f.name))));
    if (
      fixed.reserved &&
      (invalid || !booked.test(evidence) || (!belongs(part, name) && !coordinated))
    )
      issues.push(fixed.id + " 缺少本人对该项目已预约的明确依据");
    if (!fixed.reserved && (invalid || !belongs(part, name, required) || !required.test(evidence)))
      issues.push(fixed.id + " 缺少必须保留的明确依据");
    if (invalid) issues.push(fixed.id + " 已撤回、更改或否定，按最新回答重核");
    if (!fixed.reserved && !booked.test(part)) covered.add(index);
    if (fixed.reserved) {
      covered.add(index);
      for (let i = 0; i < index; i++) {
        if (belongs(parts[i]!.text, name)) covered.add(i);
      }
    }
    if (fixed.date && !brief.dates.includes(fixed.date))
      issues.push(fixed.id + " 日期超出旅行范围");

    let effective = part;
    if (
      prior &&
      original.slice(prior.end, parts[index]!.start) === "," &&
      /^(?:日期|时间|定在|在)?[\d./年月日号:-]+$/u.test(prior.text)
    )
      effective = prior.text + " " + effective;
    for (let i = index + 1; i < parts.length; i++) {
      const next = parts[i]!.text;
      if (hypothetical.test(next) || other.test(next)) continue;
      const implicit =
        brief.fixed.length === 1 &&
        /^(?:我|已|后来|经|刚|现在|还是|这次|它|票|预约|那场|张|个|项|都|把|时间|日期)*(?:取消了?$|撤回$|退票了?$|退订了?$|不去了|放弃了|cancelled|改[为到成期]|推迟|换到)/iu.test(
          next,
        );
      const continuation =
        index >= 0 &&
        i === index + 1 &&
        original.slice(parts[index]!.end, parts[i]!.start) === "," &&
        /^(?:日期|时间|入场|预约时间|定在|场次|是|为|[: ])*(?:上午|下午|晚上|早上)?\d[\d:./年月日号点时分~～–— -]*(?:进场|入场|入馆|开始)?$/u.test(
          next,
        );
      if (continuation) {
        effective += " " + next;
        continue;
      }
      if (!(next.includes(name) || implicit || /全部取消|都取消|全取消|全部退票/u.test(next)))
        continue;
      if (cancelled(next) || negative.test(next)) {
        issues.push(fixed.id + " 已撤回、更改或否定，按最新回答重核");
      } else if (changed.test(next) || belongs(next, name)) {
        const update = schedule(next);
        if (!update.dates.length && !update.times.length)
          issues.push(fixed.id + " 变更缺少明确时间，按最新回答重核");
        else {
          const old = schedule(effective);
          effective =
            next +
            (update.dates.length ? "" : " " + old.dates.join(" ")) +
            (update.times.length ? "" : " " + old.times.join("-"));
          covered.add(i);
        }
      }
    }
    checkSchedule(fixed, effective, issues);
  }
  // Account for bookings outside the requested itinerary without making them activities.
  if (brief.request === "question" || brief.request === "comparison") {
    if (brief.fixed.length) issues.push("答疑与比较时已有安排仅作判断依据");
    return [...new Set(issues)];
  }
  const privateBookings = (brief.needs ?? [])
    .filter((n) => ["background", "excluded"].includes(n.task))
    .map((n) => compact(n.quote))
    .filter((s) => original.includes(s) && booked.test(s));
  for (const excerpt of privateBookings) {
    for (const [i, part] of parts.entries()) {
      if ((excerpt.includes(part.text) || part.text.includes(excerpt)) && booked.test(part.text))
        covered.add(i);
    }
  }
  for (const i of covered) {
    const part = parts[i]?.text;
    if (!part || !booked.test(part)) continue;
    const items = coordinatedItems(part);
    if (
      brief.fixed.some(
        (f) =>
          part.includes(compact(f.name)) && !items.some((item) => item.includes(compact(f.name))),
      )
    )
      continue;
    if (items.length < 2) continue;
    const accounted = items.map(
      (item) =>
        brief.fixed.some((f) => item.includes(compact(f.name))) ||
        privateBookings.some((excerpt) => excerpt.includes(item) || item.includes(excerpt)),
    );
    if (accounted.some(Boolean) && !accounted.every(Boolean))
      issues.push("并列的已订事项须逐项核对，不得合并或遗漏");
  }
  // A repair must not make an explicit booking disappear by returning fixed: [].
  for (const [i, { text }] of parts.entries()) {
    if (
      covered.has(i) ||
      (!booked.test(text) && !essential.test(text)) ||
      negative.test(text) ||
      hypothetical.test(text) ||
      other.test(text) ||
      cancelled(text)
    )
      continue;
    if (/^(?:请)?保留已订(?:项目|事项)?$/u.test(text)) continue;
    if (i && /(?:比如|例如|假如|如果|举例|朋友的行程|别人的行程)$/u.test(parts[i - 1]!.text))
      continue;
    const later = parts.slice(i + 1);
    if (
      later.some(
        (p) =>
          (cancelled(p.text) || negative.test(p.text)) &&
          (/全部取消|都取消|^取消了?$|^已经退票$/u.test(p.text) ||
            p.text
              .split(/取消|退票|退订|改期|已|改到|改为|未[约订]/u)
              .some((n) => n.length >= 2 && text.includes(n))),
      )
    )
      continue;
    issues.push("原输入含未核对的预约或必选事项，按最新回答补齐或核对本人及活动归属");
  }
  return [...new Set(issues)];
}
