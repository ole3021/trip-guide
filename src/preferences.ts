import { randomUUID, createHash } from "node:crypto";
import type { CodeContext } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

// A topic is also the limit of what a stored hint may add to public research.
const tea = /茶馆|茶座|喝茶|茶歇|品茶|茶楼|茶室|茶店|茶单|\btea\b/iu;
const rules = {
  quiet: {
    context: tea,
    intent: /安静|清静|静坐|久坐|坐得久|坐久|quiet/iu,
    topic: "茶座环境 限时",
  },
  total: {
    context: tea,
    intent:
      /总价|总费用|总花费|一共多少钱|合计|便宜|省钱|比价|总共|控制预算|比较价格|性价比|total cost/iu,
    topic: "茶座总价 计费规则",
  },
  menu: {
    context: tea,
    intent: /茶单|各点|分开点|单价|按杯|每杯|按壶|tea menu/iu,
    topic: "茶单 份量 单价",
  },
  song: {
    context: tea,
    intent: /点曲|点唱|选曲|点一段|点个曲|点一首|request a song/iu,
    topic: "茶馆点曲 计费 等候",
  },
  synopsis: {
    context: /评弹|听书|书场|弹词|曲艺|地方戏|戏曲|演出|opera/iu,
    intent: /梗概|剧情介绍|字幕|导赏|synopsis|subtitles/iu,
    topic: "演出导赏 字幕",
  },
  framing: {
    context: /拍照|摄影|拍摄|街拍|取景|photo/iu,
    intent: /机位|构图|取景角度|composition/iu,
    topic: "摄影机位 取景限制",
  },
} as const;
const names = Object.keys(rules) as (keyof typeof rules)[];
type Key = keyof typeof rules;
const record = z.strictObject({
  key: z.enum(names),
  basis: z.enum(["explicit", "once", "repeated"]),
  updated: z.iso.datetime(),
  marker: z.string().regex(/^[0-9a-f]{24}$/),
});
const schema = z.strictObject({
  version: z.literal(1),
  enabled: z.boolean(),
  revision: z.uuid(),
  records: z
    .array(record)
    .max(names.length)
    .refine((rows) => new Set(rows.map((row) => row.key)).size === rows.length),
});
type State = z.infer<typeof schema>;
type Context = Pick<CodeContext, "storage" | "startedAt" | "runId">;
const storeKey = "preferences";
const shared = { scope: "loom" } as const;
const marker = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

async function read(ctx: Context) {
  const result = schema.safeParse(await ctx.storage.get(storeKey, shared));
  if (!result.success) return;
  const now = Date.parse(ctx.startedAt);
  const data = result.data;
  data.records = data.records.filter((row) => {
    const age = now - Date.parse(row.updated);
    return age >= 0 && (row.basis === "explicit" || age <= 90 * 86400000);
  });
  return data;
}

async function write(ctx: Context, data: State) {
  data.revision = randomUUID();
  await ctx.storage.set(storeKey, data, shared);
}

export async function manage(command: string, ctx: Context) {
  const data: State = (await read(ctx)) ?? {
    version: 1,
    enabled: false,
    revision: randomUUID(),
    records: [],
  };
  const parts = (command.trim() || "show").split(/\s+/);
  const [action, key, replacement] = parts;
  const validKey = (s?: string): s is Key => !!s && Object.hasOwn(rules, s);
  if (parts.length === 1 && (action === "enable" || action === "disable")) {
    data.enabled = action === "enable";
  } else if (parts.length === 1 && action === "clear") {
    data.records = [];
  } else if (parts.length === 2 && action === "forget" && validKey(key)) {
    data.records = data.records.filter((row) => row.key !== key);
  } else if (
    parts.length === 3 &&
    action === "replace" &&
    validKey(key) &&
    validKey(replacement) &&
    data.records.some((row) => row.key === key)
  ) {
    data.records = data.records.filter((row) => row.key !== key && row.key !== replacement);
    data.records.push({
      key: replacement,
      basis: "explicit",
      updated: ctx.startedAt,
      marker: marker(ctx.runId),
    });
  } else if (parts.length !== 1 || action !== "show") {
    throw new Error("请使用 show、enable、disable、forget KEY、replace KEY NEW_KEY 或 clear。");
  }
  if (action !== "show") await write(ctx, data);
  return {
    enabled: data.enabled,
    preferences: data.records.map(({ key, basis, updated }) => ({ key, basis, updated })),
  };
}

export const preferenceTopics = names.map((key) => key + "（" + rules[key].topic + "）").join("、");

const skip =
  /\/private\b|(?:仅限?|只限?|就)(?:这次|本次|这回|一回|一次)|这次例外|only this time|just this once|(?:帮|替|为|给).{0,6}(?:别人|他人|朋友|同事|客户|爸妈|父母|家人|客人|亲戚|伴侣|同学)|(?:不|别|跳过|忽略|停用|关闭).{0,6}(?:偏好|记忆|历史|学习|记录|记住)|(?:for (?:my |a )?(?:friend|parents?|client|others?)|no (?:memory|history)|skip (?:memory|history))/iu;
const indirect =
  /他|她|爸|妈|朋友|父母|长辈|爱人|同行|同伴|我们|大家|孩子|老人|伴侣|先生|太太|老婆|老公|家人|客人|客户|同事|同学|儿子|女儿|游客|举例|示范|示例|例如|比如|假如|假设|如果|原话|引用|模板|攻略|示意|有人说|提示词|模型|听说|选项|[“”「」‘’"<>《》]|\b(?:they|he|she|we|example|imagine|partner|wife|husband|parents?|friends?)\b/iu;
const enduring = /以后|今后|每次|一直|记住|总是|长期|往后|下次也|always|from now on/iu;
const choice =
  /优先|更想|更喜欢|偏爱|喜欢|倾向|在意|看重|偏好|希望|我选|想要|我想|比较|首选|prefer|i (?:want|like|choose)/iu;
const negative =
  /不|没|别|无须|取消|撤回|算了|忽略|放弃|忘掉|忘记|\b(?:not|never|no|don't|forget|skip)\b/iu;
const competing =
  /(?:歇脚|休息|发呆|坐一会|安静|清静|省钱|价格|便宜|低消|收费|续水|点单|点曲|听曲|热闹|看菜单|茶单|各点|一楼|无障碍|quiet|relax|bill|price|cheap|menu)/iu;
const unrelated =
  /交通|酒店|住宿|车票|餐厅|机票|火车|飞机|航班|门票|房费|午餐|hotel|lodging|train|flight/iu;

function interpretWords(words: string[]) {
  const direct = words.join("\n");
  if (!direct.trim() || skip.test(direct) || indirect.test(direct)) return;
  const changes = new Map<Key, "explicit" | "once" | "forget">();
  const blocked = new Set<Key>();
  const contexts = new Set(names.map((key) => rules[key].context).filter((re) => re.test(direct)));
  for (const [index, word] of words.entries()) {
    for (const line of word.split(/[。！.!\n；;]/u)) {
      if (!line.trim() || /[?？]/u.test(line) || unrelated.test(line)) continue;
      const lasting = enduring.test(line);
      if (/(?:取消|撤回|算了|不要了|作废|改主意)/u.test(line)) changes.clear();
      for (const key of names) {
        const rule = rules[key];
        const inContext =
          rule.context.test(line) ||
          (contexts.size === 1 && contexts.has(rule.context) && (index > 0 || negative.test(line)));
        if (!rule.intent.test(line) || !inContext) continue;
        blocked.add(key);
        if (negative.test(line)) {
          if (
            (lasting && /不用|不要|不再|不必|别再|不喜欢|no longer/iu.test(line)) ||
            /忘掉|忘记|forget/iu.test(line)
          )
            changes.set(key, "forget");
          else changes.delete(key);
        } else if (choice.test(line) || lasting) {
          const existing = changes.get(key);
          changes.set(key, lasting || existing === "explicit" ? "explicit" : "once");
        }
      }
    }
  }
  return { direct, changes, blocked };
}

export type Plan = { revision: string; topics: string[] };

export async function planPreferences(
  words: string[],
  ctx: Context,
  original?: Plan,
): Promise<Plan> {
  const off = { revision: "", topics: [] };
  const intent = interpretWords(words);
  if (!intent || (original && !original.revision)) return off;
  try {
    const data = await read(ctx);
    if (!data?.enabled || (original && original.revision !== data.revision)) return off;
    const { direct, changes, blocked } = intent;
    if (data.records.some(({ key }) => changes.get(key) === "forget")) {
      data.records = data.records.filter(({ key }) => changes.get(key) !== "forget");
      await write(ctx, data);
    }
    const topics = data.records
      .filter(({ key, basis }) => {
        const rule = rules[key];
        if (basis === "once" || blocked.has(key) || !rule.context.test(direct)) return false;
        if (negative.test(direct.replace(/听不懂|不懂方言|不熟悉/gu, ""))) return false;
        if (rule.context !== tea) return true;
        if (
          key === "total" &&
          /久坐|坐久|坐得久/.test(direct) &&
          !/点曲|点唱|各点|按杯|按壶|歇脚|一楼/.test(direct)
        )
          return true;
        return !competing.test(direct);
      })
      .sort((a, b) => a.basis.localeCompare(b.basis) || b.updated.localeCompare(a.updated))
      .filter(
        ({ key }, index, active) =>
          active.findIndex((row) => rules[row.key].context === rules[key].context) === index,
      )
      .map(({ key }) => rules[key].topic);
    return { revision: data.revision, topics };
  } catch {
    return off;
  }
}

export function targetQueries(focus: string[], topics: string[]) {
  return focus.map((query) => {
    const additions = names.flatMap((key) => {
      const { topic, context } = rules[key];
      return topics.includes(topic) && context.test(query) ? [topic] : [];
    });
    const enriched = [query, ...additions].join(" ");
    return enriched.length <= 160 ? enriched : query;
  });
}

// Apply only after both files are saved. A management action invalidates pending updates.
export async function learn(words: string[], plan: Plan, ctx: Context) {
  if (!plan.revision) return;
  const intent = interpretWords(words);
  if (!intent?.changes.size) return;
  const data = await read(ctx);
  if (!data?.enabled || plan.revision !== data.revision) return;
  const run = marker(ctx.runId);
  let changed = false;
  for (const [key, value] of intent.changes) {
    const previous = data.records.find((row) => row.key === key);
    if (
      value === "forget" ||
      previous?.marker === run ||
      (value === "once" && previous?.basis === "explicit")
    )
      continue;
    const basis = value === "once" && previous ? "repeated" : value;
    data.records = data.records.filter((row) => row.key !== key);
    data.records.push({ key, basis, updated: ctx.startedAt, marker: run });
    changed = true;
  }
  if (changed) await write(ctx, data);
}
