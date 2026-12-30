import { reporter, type Finding } from "./findings.ts";
import { closingEntry, pricesMatch } from "./evidence.ts";
import type { Feature, Review } from "./contract.ts";

const visible: Partial<Record<Feature, RegExp>> = {
  boat: /游船|坐船|乘船|上船|泛舟|划船|船游|渡船|摇橹|船票|boat ride|cruise|ferry/iu,
  photography: /拍|摄影|取景|镜头|机位|构图|相机|photo|camera/iu,
  performance:
    /听书|评弹|说书|曲艺|演出|弹词|演奏|戏曲|听曲|表演|音乐会|剧场|演唱|舞台|看戏|演艺|concert|show|performance|theat(?:re|er)/iu,
  exhibition: /展|藏品|陈列|文物|博物馆|美术馆|作品|艺术空间|艺术装置|museum|galler|exhibit/iu,
  tea: /茶|冲泡|tea\b/iu,
  coffee: /咖啡|拿铁|手冲|coffee|latte|espresso/iu,
};

// Concrete unsupported claims are different from questions to put to a venue.
const services =
  /免费(?:续水|续杯|加水)|(?:续水|续杯|加水)(?:免费|不收费)|不限时|免费点曲|(?:可(?:以)?|能|支持|允许|提供|随时能)(?:直接|免费|自行|付费|现场)?(?:点曲|点唱|选曲|续水|包场|自带茶叶|字幕|普通话导赏)|(?:提供|配有|设有)(?:电梯|无障碍通道|普通话字幕)|free refills?|song requests? (?:allowed|available)/giu;
const prices =
  /(?:[¥￥$€£]\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:元|美元|欧元|英镑|块钱|人民币|rmb|cny|usd|eur))/iu;
const tentative =
  /是否|能否|有无|可否|能不能|可不可以|待核|未核实|还需确认|先问|问问|不保证|[？?]|whether|ask if/iu;
const refill = /续水|续杯|续茶|免费加水|refills?/iu;
const minimum = /低消|最低消费|minimum spend/iu;
const savings = /比价|省钱|更便宜|最便宜|省预算|划算|实惠|性价比|save money|cheapest/iu;
const sharedBill = /合点一壶|两人总价|合点一杯|拼单/iu;
const feeGoal =
  /比价|省钱|预算|价格|费用|总价|便宜|花费|多少钱|收费|低消|最低消费|price|cost|budget/iu;
const declinedFee =
  /(?:不(?:用|想|要|必|谈|在意|关心|考虑|需要)|别|省略|忽略|无需).{0,10}(?:价格|省钱|比价|低消|收费|费用|续水|便宜|预算)|(?:价格|费用).{0,5}(?:无所谓|不重要|不用)/iu;

export function reviewAdvice({ brief, draft, topics = [], notes = [], words = [] }: Review) {
  const issues: Finding[] = [];
  const issue = reporter(issues);
  const current = [...notes, ...words].join("\n");
  // A model-written brief cannot supply evidence for an unasked extra.
  const clauses = current.split(/[。！？，；,;\n]/u).reverse();
  const refillRequest = clauses.find((s) => refill.test(s));
  const wantsRefill =
    refillRequest &&
    !/不用|无需|不必|别|省略|不太?(?:关心|在意|重要)|无所谓|不要|忽略|例如|比如|举例|skip|ignore|don't care/iu.test(
      refillRequest,
    );
  const feeRequest = clauses.find((s) => feeGoal.test(s) || declinedFee.test(s));
  const wantsCost = feeRequest
    ? !declinedFee.test(feeRequest)
    : topics.some((t) => t.includes("总价"));
  const savingRequest = clauses.find((s) =>
    /比价|省钱|便宜|省预算|性价比|经济实惠|控制预算|save money|cheapest/iu.test(s),
  );
  const wantsSavings = savingRequest && !declinedFee.test(savingRequest);
  const photoRequest = clauses.find((s) => /拍照|摄影|拍摄|photo/iu.test(s));
  const declinesPhotos =
    photoRequest && /不想|不用|不要|不爱|无需|别|no photos/iu.test(photoRequest);
  const selected = new Set(draft.groups.flatMap((group) => group.selected));
  const performed = new Set(
    draft.arrangements.filter((a) => selected.has(a.id)).map((a) => a.activityId),
  );
  const programs = draft.arrangements.flatMap((row) => row.announcement?.details ?? []);
  const publicParts = [
    ...draft.places.flatMap((p) => [p.name, p.area, p.location]),
    draft.title,
    draft.intro,
    ...draft.preparation.flatMap((note) => [note.label, note.body]),
    ...draft.groups.flatMap((g) => [g.advice, g.title]),
    ...(draft.routes ?? []).flatMap((r) => [
      r.start,
      r.end,
      r.reduced?.condition ?? "",
      ...r.legs.flatMap((l) => [
        l.label,
        l.condition,
        l.check ?? "",
        l.fact?.claim ?? "",
        l.fallback?.action ?? "",
      ]),
    ]),
  ];
  const inspect = (id: string, parts: string[], proof: string, tea = false) => {
    for (const sentence of parts.flatMap((s) => s.split(/[。！\n]/u))) {
      if (refill.test(sentence) && !wantsRefill)
        issue("refill_intent", id + " 没有关注续杯的依据，请删除相关提醒或提问", [id]);
      if (minimum.test(sentence) && !minimum.test(proof) && !wantsCost)
        issue("minimum_intent", id + " 无需例行比价，删除与本次目标无关的低消问题", [id]);
      if (
        tea &&
        ((savings.test(sentence) && !wantsSavings) || (sharedBill.test(sentence) && !wantsCost))
      )
        issue("shared_price_intent", id + " 无需例行比价或拼单，保留影响本次体验的提示", [id]);
      if (prices.test(sentence)) {
        const budgets = clauses.filter((c) => /预算|上限|控制在|不超过|以内|budget/iu.test(c));
        const budget =
          /预算|上限|控制在|不超过|以内|budget/iu.test(sentence) &&
          !/售价|票价|收费|标价|低消|起售/u.test(sentence) &&
          pricesMatch(
            sentence.replace(/块钱|rmb/giu, "元"),
            budgets.join("。").replace(/块钱|rmb/giu, "元"),
          );
        if (!budget) issue("dated_price", id + " 具体价格须移到有当期依据的公告中", [id]);
      }
      if (
        /《[^》]+》/.test(sentence) &&
        /上演|演出|唱段|讲的是|曲目|剧目|弹词|听《|书目/.test(sentence)
      )
        issue("dated_program", id + " 演出篇目须移到有当期依据的公告中", [id]);
      for (const part of sentence.split(/[，,；;？?]/u)) {
        if (tentative.test(part)) continue;
        for (const claim of part.match(services) ?? []) {
          if (!proof.includes(claim))
            issue("unsupported_service", id + " 服务未经证实，删除或改问场地方是否提供", [id]);
        }
      }
    }
  };
  inspect("行前建议", publicParts, "");
  for (const a of draft.activities) {
    const play = [a.name, a.summary, a.how, a.why, ...a.notes.flatMap((n) => [n.label, n.body])];
    const text = play.join(" ");
    const tea = a.features.includes("tea") || /茶馆|茶座|喝茶|茶歇/.test(a.name);
    const facts = a.facts
      .filter((f) => f.kind === "standing")
      .map((f) => f.quote)
      .join("\n");
    const related = draft.arrangements.filter((row) => row.activityId === a.id);
    const reusable = [...play, a.check, ...a.risks];
    // Repeating a program excerpt as a standing fact does not establish a separate exhibit.
    const claims = [...reusable, ...a.facts.map((f) => f.claim)];
    for (const title of new Set(claims.join("\n").match(/《[^》]+》/gu))) {
      const notices = programs.filter((d) => d.claim.includes(title));
      if (!notices.length) continue;
      const independent = a.facts.some((fact) => {
        if (fact.kind !== "standing" || !fact.quote.includes(title)) return false;
        const excerpt = fact.quote.replace(/\s+/gu, "");
        return !notices.some((d) => d.quote.replace(/\s+/gu, "").includes(excerpt));
      });
      if (!independent)
        issue("notice_as_rule", a.id + " 当期篇目不能作为其他活动的依据，请提供独立的常规资料", [
          a.id,
        ]);
    }
    for (const part of reusable.flatMap((value) => value.split(/[。；，,;\n]/u))) {
      const cutoff = closingEntry(part);
      if (cutoff && !a.facts.some((f) => f.kind === "standing" && closingEntry(f.quote) === cutoff))
        issue("cutoff_basis", a.id + " 停止入场时刻须有本活动的规则依据", [a.id]);
    }
    inspect(
      a.id,
      [
        ...reusable,
        ...related.flatMap((row) => [row.idea, row.pending ?? "", row.returnReason ?? ""]),
      ],
      facts,
      tea,
    );
    for (const f of a.facts) inspect(a.id, [f.claim], f.quote, tea);
    for (const { announcement } of related) {
      if (!announcement) continue;
      inspect(a.id, [announcement.caveat], "");
      for (const detail of announcement.details) {
        if (refill.test(detail.claim) && (!wantsRefill || !refill.test(detail.quote)))
          issue("refill_basis", a.id + " 活动公告包含缺乏依据的续杯信息", [a.id]);
      }
    }
    if (
      declinesPhotos &&
      (a.features.includes("photography") || /机位|焦段|拍照技巧|构图建议/u.test(text))
    )
      issue("excluded_photography", a.id + " 本次不需要摄影建议，请移除相关标签与拍摄指导", [a.id]);
    for (const feature of a.features) {
      const match = visible[feature];
      if (match && /[\u3400-\u9fff]/u.test(text) && !match.test(text))
        issue("feature_label", a.id + " 的 " + feature + " 标签缺少对应玩法", [a.id], { feature });
    }
    if (tea) {
      if (
        /机位|焦段|构图|曝光|镜头/.test(text) &&
        !/拍茶|茶(?:馆|歇|座|室)?(?:也要|也想|里|内|的|适合|怎么|如何)?(?:拍摄|机位|摄影|拍照)/.test(
          current,
        )
      )
        issue("tea_photography", a.id + " 茶歇未要求摄影，删除机位提示", [a.id]);
    }
  }
  // A related exhibition or a rest stop cannot fulfill a request to hear a performance.
  const request =
    /(?:想|希望|专程|安排|保留|、|，|^).{0,5}听.{0,5}(评弹|弹词|戏曲|音乐会|昆曲|京剧|相声)/u.exec(
      brief.purpose,
    );
  if (
    request &&
    !/(?:不|取消|放弃|可不|备选|可选|不能|无场次).{0,6}听/.test(brief.purpose) &&
    !draft.activities.some(
      (a) =>
        performed.has(a.id) &&
        a.features.includes("performance") &&
        (a.name + a.summary + a.how).includes(request[1]!),
    )
  ) {
    issue(
      "performance_coverage",
      "首选漏掉听" +
        request[1] +
        "的愿望。保留可核实的听赏机会，无法实现时说明原因，勿以看展或休息冒充",
      ["guide"],
    );
  }
  return issues;
}
