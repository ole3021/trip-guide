import { randomUUID, createHash } from "node:crypto";
import type { CodeContext } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

// A topic is also the limit of what a stored hint may add to public research.
const tea = /茶馆|茶座|喝茶|茶歇|品茶|茶楼|茶室|茶店|茶单|\btea\b/iu;
const rules = {
  quiet: {
    context: tea,
    intent: /安静|清静|静坐|quiet/iu,
    topic: "茶座环境 安静座位",
    tip: "写一句在落座前怎样辨别安静位置，给出与这个场所相关的观察方法。",
  },
  linger: {
    context: tea,
    intent: /久坐|坐得久|坐久|多坐一会|sit longer|linger/iu,
    topic: "茶座 停留时长 限时",
    tip: "提示怎样判断能否坐到想离开的时间，不假定不限时。",
  },
  total: {
    context: tea,
    intent:
      /总价|总费用|总花费|(?:一共|总共|合计).{0,3}多少钱|便宜|省钱|比价|控制预算|比较价格|性价比|total cost/iu,
    topic: "茶座总价 计费规则",
    tip: "说清应看哪些计价单位和必付项目，如何估算合计，不推断想省钱。",
  },
  menu: {
    context: tea,
    intent: /茶单|各点|分开点|单价|按杯|每杯|按壶|tea menu/iu,
    topic: "茶单 份量 单价",
    tip: "在茶馆玩法里写清怎样看茶单，区分按杯或按壶、份量与单价。未知时教人看价目，不编金额或推荐便宜款。",
  },
  song: {
    context: tea,
    intent: /点曲|点唱|选曲|点一段|点个曲|点一首|request a song/iu,
    topic: "茶馆点曲 计费 等候",
    tip: "只在有演出的茶馆提示如何确认可否点曲、如何计价。不承诺可点。",
  },
  synopsis: {
    context: /评弹|听书|书场|弹词|曲艺|地方戏|戏曲|演出|opera/iu,
    intent: /梗概|剧情介绍|字幕|导赏|synopsis|subtitles/iu,
    topic: "演出导赏 字幕",
    tip: "写清去哪里找剧情梗概或确认字幕，不保证场馆提供。",
  },
  pace: {
    context: /旅行|旅游|行程|度假|周末|自由行|慢游|慢慢逛|itinerary|trip/iu,
    intent: /慢慢逛|慢游|慢节奏|留白|留空|少排|慢一点|slow pace|slow travel/iu,
    topic: "少排项目 多留空档",
    tip: "用留白代替紧密衔接，把次要体验留作可选。",
  },
  specialties: {
    context: /餐饮|小吃|美食|吃饭|吃什么|吃点|餐馆|food|dining/iu,
    intent: /本地菜|地方菜|特色菜|当地小吃|地方小吃|当地美食|当地特色|local dishes/iu,
    topic: "地方菜 当地小吃",
    tip: "餐饮建议中选当地有代表性的吃法，说明如何点。",
  },
  exhibits: {
    context: /博物馆|看展|美术馆|博物院|展览|museum|gallery/iu,
    intent: /讲解|导览|解说|guided tour|audio guide/iu,
    topic: "展览讲解 导览方式",
    tip: "提示如何选择适合本次参观的讲解形式，核实可用条件。",
  },
  framing: {
    context: /拍照|摄影|拍摄|街拍|取景|photo/iu,
    intent: /机位|构图|取景角度|composition/iu,
    topic: "摄影机位 取景限制",
    tip: "只在摄影项目中给一个实用视角、取景办法及必要的拍摄限制。",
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
  changed: z.iso.datetime(),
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
    return row.basis === "explicit" || age <= 90 * 86400000;
  });
  return data;
}

async function write(ctx: Context, data: State) {
  data.revision = randomUUID();
  data.changed = ctx.startedAt;
  await ctx.storage.set(storeKey, data, shared);
}

export async function manage(command: string, ctx: Context) {
  const data: State = (await read(ctx)) ?? {
    version: 1,
    enabled: false,
    revision: randomUUID(),
    changed: ctx.startedAt,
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
  /\/private\b|(?:仅限?|只限?|就)(?:这次|本次|这回|一回|一次)|这次例外|only this time|just this once|(?:帮|替|为|给).{0,6}(?:别人|他人|朋友|同事|客户|爸妈|父母|家人|客人|亲戚|伴侣|同学)|(?:不|别|跳过|忽略|停用|关闭).{0,6}(?:偏好|记忆|历史|学习|记录|记住|存储|保存)|(?:for (?:my |a )?(?:friend|parents?|client|others?)|do not (?:remember|learn|save)|no (?:memory|history)|skip (?:memory|history))/iu;
const indirect =
  /(?<!其)他|她|爸|妈|兄弟|姐|妹|哥|弟|亲戚|朋友|父母|长辈|爱人|同行|同伴|我们|大家|孩子|老人|伴侣|先生|太太|老婆|老公|家人|客人|客户|同事|同学|儿子|女儿|游客|举例|示范|示例|例如|比如|假如|假设|如果|原话|引用|模板|攻略里|攻略说|示意|有人说|同事说|提示词|模型|听说|选项|[“”「」‘’"<>《》]|\b(?:they|he|she|we|example|imagine|partner|wife|husband|parents?|friends?)\b/iu;
const enduring =
  /^(?:我|请|那|我想|希望|我希望|请你)?(?:以后|今后|往后)|每次|一向|平时|一直|记住|总是|长期|下次也|always|from now on/iu;
const choice =
  /优先|更想|更喜欢|偏爱|喜欢|倾向|在意|看重|偏好|希望|我选|想要|我想|首选|prefer|i (?:want|like|choose)/iu;
const negative =
  /不|没|别|无须|取消|撤回|算了|忽略|放弃|忘掉|忘记|\b(?:not|never|no|don't|forget|skip)\b/iu;
const competing =
  /(?:歇脚|休息|发呆|坐一会|久坐|坐久|坐得久|安静|清静|省钱|价格|便宜|低消|收费|续水|点单|点曲|听曲|热闹|看菜单|茶单|各点|一楼|无障碍|quiet|relax|bill|price|cheap|menu)/iu;
const unrelated =
  /交通|酒店|住宿|车票|餐厅|机票|火车|飞机|航班|门票|房费|午餐|hotel|lodging|train|flight/iu;

function interpretWords(words: string[]) {
  const direct = words.join("\n");
  if (!direct.trim() || skip.test(direct) || indirect.test(direct)) return;
  const changes = new Map<Key, "explicit" | "once" | "forget">();
  const blocked = new Set<Key>();
  const contexts = new Set(names.map((key) => rules[key].context).filter((re) => re.test(direct)));
  for (const [index, word] of words.entries()) {
    for (const sentence of word.split(/[。！.!\n；;]/u)) {
      if (!sentence.trim()) continue;
      if (/取消|撤回|算了|不要了|作废|改主意/u.test(sentence)) changes.clear();
      if (
        /[?？]|是否|能否|可否|吗$|举个例|也好|也行|都行|无所谓|可能|或者|想知道|想了解多少钱/u.test(
          sentence,
        )
      )
        continue;
      const clauses = sentence.split(/[，,]/u);
      const lasting = enduring.test(sentence.trim()) && !/这次|本次|这回|今天/u.test(sentence);
      for (const clause of clauses) {
        if (unrelated.test(clause)) continue;
        for (const key of names) {
          const rule = rules[key];
          const inContext =
            rule.context.test(clause) ||
            (contexts.size === 1 &&
              contexts.has(rule.context) &&
              (index > 0 || negative.test(clause) || rule.context.test(sentence)));
          if (!rule.intent.test(clause) || !inContext) continue;
          blocked.add(key);
          if (negative.test(clause)) {
            if (
              (lasting && /不用|不要|不再|不必|别再|不喜欢|no longer/iu.test(clause)) ||
              /忘掉|忘记|forget/iu.test(clause)
            )
              changes.set(key, "forget");
            else changes.delete(key);
          } else if (
            (choice.test(clause) || (lasting && /都|先看|记住|选|找|要|always/iu.test(clause))) &&
            !/这次|本次|这回|今天|this time/iu.test(sentence)
          ) {
            changes.set(key, lasting || changes.get(key) === "explicit" ? "explicit" : "once");
          }
        }
      }
    }
  }
  return { direct, changes, blocked };
}

export type Plan = { revision: string; topics: string[]; tips: string[] };

export async function planPreferences(
  words: string[],
  ctx: Context,
  original?: Plan,
  preview = false,
): Promise<Plan> {
  const off = { revision: "", topics: [], tips: [] };
  const intent = interpretWords(words);
  if (!intent || (original && !original.revision)) return off;
  try {
    const data = await read(ctx);
    // A resumed Run can reach its first read after another trip or a management command.
    if (
      !data?.enabled ||
      data.changed > ctx.startedAt ||
      (original && original.revision !== data.revision)
    )
      return off;
    const { direct, changes, blocked } = intent;
    if (data.records.some(({ key }) => changes.get(key) === "forget")) {
      data.records = data.records.filter(({ key }) => changes.get(key) !== "forget");
      if (!preview) await write(ctx, data);
    }
    const request = direct.replace(
      /听不懂|不懂方言|不熟悉|(?:不用|不要|无需|不必|别)再?追问/gu,
      "",
    );
    const clauses = request.split(/[，。,;；！!\n]/u);
    const applicable = data.records
      .filter(({ key, basis }) => {
        const rule = rules[key];
        if (basis === "once" || blocked.has(key) || !rule.context.test(direct)) return false;
        if (
          clauses.some(
            (clause) =>
              negative.test(clause) && (rule.context.test(clause) || rule.intent.test(clause)),
          )
        )
          return false;
        if (key === "pace" && /打卡|紧凑|排满|多去|多逛|多安排|特种兵|fast pace/iu.test(direct))
          return false;
        if (rule.context !== tea) return true;
        return !competing.test(direct);
      })
      .sort((a, b) => a.basis.localeCompare(b.basis) || b.updated.localeCompare(a.updated))
      .filter(
        ({ key }, index, active) =>
          active.findIndex((row) => rules[row.key].context === rules[key].context) === index,
      )
      .map(({ key }) => rules[key]);
    return {
      revision: data.revision,
      topics: applicable.map((r) => r.topic),
      tips: applicable.map((r) => r.tip),
    };
  } catch {
    return off;
  }
}

export function targetQueries(focus: string[], topics: string[]) {
  return focus.map((query) => {
    const additions = names.flatMap((key) => {
      const { topic, context } = rules[key];
      return key !== "pace" && topics.includes(topic) && context.test(query) ? [topic] : [];
    });
    const enriched = [query, ...additions].join(" ");
    return enriched.length <= 160 ? enriched : query;
  });
}

// Apply only after successful delivery. A management action invalidates pending updates.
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
