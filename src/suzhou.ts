import { matchCity, type Gazetteer } from "./gazetteer.ts";
import type { Draft, Review } from "./contract.ts";

const sources = [
  {
    id: "show",
    retrievedAt: "2026-12-28T04:33:29.194Z",
    url: "https://visitsz.wglj.suzhou.com.cn/festival-detail.aspx?id=2026052816295301",
    text: "长篇弹词《黄金印》\n2026年6月1日-6月15日13:30-15:30\n普通票10，状元桌20\n购票方式：现场购票\n实际演出篇目以书场水牌公告为准",
  },
  {
    id: "heritage",
    retrievedAt: "2026-12-28T04:33:48.087Z",
    url: "https://szfy.wglj.suzhou.com.cn/index.php/fy-project/6",
    text: "运用苏州方言进行说唱\n形成于明末清初\n苏州评话亦称“大书”，只说不唱\n苏州弹词，亦称“小书”，有说有唱",
  },
  {
    id: "museum",
    retrievedAt: "2026-12-28T04:33:29.308Z",
    url: "https://www.szmuseum.com/News/Index/OpenGuide",
    text: "本馆实行实名制分时段预约参观制度\n个人可提前七天（包含预约当天）",
  },
  {
    id: "canal",
    retrievedAt: "2026-12-28T04:33:29.191Z",
    url: "https://water.suzhou.gov.cn/slj/gsq/202512/f62cb034b64749a780f78ca7a50f824a.shtml",
    text: "平江路北起东北街，南至干将路\n平江河与之平行",
  },
  {
    id: "tower",
    retrievedAt: "2026-12-28T04:33:30.106Z",
    url: "https://dfzb.suzhou.gov.cn/dfzb/xfz/201106/e06dc6a18bef497db2d341fb711a7a26.shtml",
    text: "北寺塔位于桃花坞大街东端",
  },
  {
    id: "boat",
    retrievedAt: "2026-12-28T04:33:30.137Z",
    url: "https://wglj.suzhou.gov.cn/szwhgdhlyj/yeguang/202609/e247690defab4fa789a49d4b194bd997.shtml",
    text: "在古戏台码头、白居易码头可乘船夜游山塘河",
  },
  {
    id: "venue",
    retrievedAt: "2026-12-28T04:33:29.261Z",
    url: "https://visitsz.wglj.suzhou.com.cn/venue-detail.aspx?id=45",
    text: "9:00-17:00（16:30停止入馆）",
  },
];

const fri = "2026-06-05";
const sat = "2026-06-06";
const sun = "2026-06-07";
const visit = { start: "09:00", end: "10:00" };
const street: Draft["activities"][number] = {
  id: "along-water",
  placeId: "pingjiang",
  name: "平江路 · 一条河的两种速度",
  summary: "在临河的巷口等一阵水纹，把脚步和倒影放进同一张照片。",
  features: ["photography", "stroll"],
  why: "喜欢街拍又不想追着人走，可以固定一个画面，看看谁会从里面经过。等到合适的一刻比走完全街更花耐心。",
  how: "在桥头侧面的公共空地站定，先沿河取纵深，再退到巷口借门框收窄画面。等一把伞或一道船纹进入空处。",
  notes: [
    {
      label: "拍法",
      body: "先用手机一倍镜头把屋檐放在上三分之一，再用两倍只取水中倒影。人多时拍伞影和脚步，避开正脸。",
    },
    { label: "分寸", body: "别在桥面支架或挡住巷口。雨后石板容易滑，改到平地取景。" },
  ],
  facts: [
    {
      kind: "background",
      sourceId: "canal",
      claim: "平江河沿街延伸，适合用水陆两条平行线构图。",
      quote: "平江河与之平行",
    },
  ],
  risks: ["雨后路滑", "人多时难以停留"],
  check: "步行前看降雨和临时管制。街区开放与沿街店铺营业各自确认。",
};

const wikidata = { license: "CC0-1.0", attribution: "Wikidata contributors" };

const gazetteer: Gazetteer = {
  city: "苏州",
  region: "mainland",
  points: [
    {
      kind: "landmark",
      name: "苏州博物馆本馆",
      WGS84: {
        ...wikidata,
        lat: 31.32514,
        lon: 120.62354,
        retrievedAt: "2026-12-28T04:33:29.708Z",
        url: "https://www.wikidata.org/wiki/Special:EntityData/Q998042.json",
      },
    },
    {
      kind: "landmark",
      name: "中国苏州评弹博物馆",
      WGS84: {
        lat: 31.31474,
        lon: 120.63091,
        license: "CC BY-SA 4.0",
        attribution: "Wikipedia contributors",
        retrievedAt: "2026-12-28T04:33:29.320Z",
        url: "https://zh.wikipedia.org/wiki/苏州评弹博物馆",
      },
    },
    {
      kind: "road",
      name: "平江路",
      WGS84: {
        ...wikidata,
        lat: 31.31525,
        lon: 120.62981,
        retrievedAt: "2026-12-28T04:33:29.580Z",
        url: "https://www.wikidata.org/wiki/Special:EntityData/Q10281548.json",
      },
    },
    {
      kind: "landmark",
      name: "北寺塔",
      WGS84: {
        ...wikidata,
        lat: 31.3245,
        lon: 120.615,
        retrievedAt: "2026-12-28T04:33:29.591Z",
        url: "https://www.wikidata.org/wiki/Special:EntityData/Q836041.json",
      },
    },
  ],
};
const example: Review = {
  brief: {
    purpose: "苏州三天两晚，拍河街、听评弹，保留周六苏博本馆预约。",
    flexible: "避开赶场，保留茶歇和清晨摄影。",
    mode: "day",
    dates: [fri, sat, sun],
    fixed: [
      {
        id: "reserved",
        name: "苏博本馆",
        date: sat,
        window: visit,
        reserved: true,
        evidence: "已约苏博本馆 09:00–10:00",
      },
    ],
    limits: [{ date: sat, maxWalkingMinutes: 100, available: { start: "09:00", end: "18:00" } }],
    overview: "苏州六月",
    focus: ["苏博本馆", "评弹博物馆"],
  },
  research: {
    pages: sources.map((s) => ({
      ...s,
      truncated: true,
    })),
    gaps: ["评弹展览当日入馆规则和山塘游船当晚班次尚未核实。"],
  },
  draft: {
    title: "在苏州，等一盏灯和一段书",
    intro:
      "把周六下午留给一整回评弹，少逛一座园林。周五等山塘亮灯，周六从苏博的窗景走到书场，周日沿桃花坞找塔影。",
    preparation: [
      {
        label: "先看预约",
        body: "周六按苏博本馆的模拟入场窗口出发，核对馆区、证件和官方最新通知。书场入场条件需单独确认。",
      },
      {
        label: "给双脚放假",
        body: "周六用午间空档就近吃面，留出排队和转场时间。附近茶歇也可单独安排。",
      },
      {
        label: "两晚落脚",
        body: "若还没订，优先选去东北街方便、离主街有一条巷子距离的住处。少一次搬行李，代价是离周五夜景稍远。",
      },
    ],
    places: [
      { id: "shantang", name: "七里山塘", area: "山塘", location: "山塘河沿岸公共步道一带" },
      {
        id: "subo",
        name: "苏州博物馆本馆",
        area: "东北街",
        location: "东北街 204 号，认准本馆大门",
      },
      {
        id: "pingtan",
        name: "中国苏州评弹博物馆",
        area: "平江",
        location: "中张家巷 3 号，书场与展览分别确认",
      },
      {
        id: "pingjiang",
        name: "平江路",
        area: "平江",
        location: "从中张家巷口就近选一段河街",
      },
      {
        id: "taohuawu",
        name: "北寺塔与桃花坞",
        area: "桃花坞",
        location: "从桃花坞大街东端向西走",
      },
    ],
    activities: [
      {
        id: "blue-hour",
        placeId: "shantang",
        name: "山塘 · 等灯亮，别等天黑",
        summary: "沿山塘河找一段能同时看见天空和灯影的水岸，拍一组入夜前后的变化。",
        features: ["photography", "scenery"],
        why: "想在一张照片里留下蓝天、灯光和粉墙的纹理，值得早点来等。亮灯时刻难预料，最好不把晚饭订得太紧。",
        how: "先站在岸边宽处，找一段水面把灯影连成斜线。用同一画幅拍三次，比较亮灯前、刚亮和天暗后的变化。",
        notes: [
          {
            label: "机位",
            body: "避开桥中段，在桥堍靠岸一侧用栏杆作前景。点亮处测光，略压曝光，别让灯笼变成白点。",
          },
        ],
        facts: [],
        risks: ["雨后路滑", "人多时难以停留"],
        check: "亮灯时间随现场变化。若人群拥挤，退到外围看河，不追桥上机位。",
      },
      {
        id: "river",
        placeId: "shantang",
        name: "坐船看桥底的光",
        summary: "从水面看桥洞掠过头顶，听一听回声有什么变化。",
        features: ["boat", "scenery"],
        why: "喜欢坐着看景的人能换个角度看河岸。低到水面才容易看到灯影被桥洞切开，代价是不能在喜欢的地方停船等光。",
        how: "问清末班和返程码头再决定是否排队。上船后坐稳，试着用短视频记下过桥前后的明暗。",
        notes: [
          {
            label: "是否值得加",
            body: "先问队尾大概要等多久、下船后还需走多远。等候加上返程可能比游船本身费时。",
          },
        ],
        facts: [
          {
            kind: "background",
            sourceId: "boat",
            claim: "九月发布的资料提及古戏台和白居易码头，不能据此倒推六月班次。",
            quote: "在古戏台码头、白居易码头可乘船夜游山塘河",
          },
        ],
        risks: ["天气可能影响开航", "船位有限"],
        check: "出发前向码头核实是否开航、票价和航程，预留的时间并非官方班次。",
      },
      {
        id: "garden",
        placeId: "subo",
        name: "苏博本馆 · 借一扇窗读园林",
        summary: "透过窗框看庭院，再去展柜里找一幅相似的山水。",
        features: ["exhibition", "scenery"],
        why: "对园林感兴趣又怕看不懂文物，可以从眼前的窗景入手。只追一个主题，能看得细，代价是会错过不少展品。",
        how: "沿开放动线找两扇朝向庭院的窗，靠近、退后各看一次。再在展柜中选一件山水题材的器物，找一找相同的留白。",
        notes: [
          {
            label: "少看一点",
            body: "给最后一件作品留十分钟。若动线调整，改看走廊里明暗如何转换，别为了某个角度逆行。",
          },
        ],
        facts: [
          {
            kind: "standing",
            sourceId: "museum",
            claim: "本馆按实名和时段预约。",
            quote: "本馆实行实名制分时段预约参观制度",
          },
          {
            kind: "standing",
            sourceId: "museum",
            claim: "个人预约窗口为七天，含操作当天。",
            quote: "个人可提前七天（包含预约当天）",
          },
        ],
        risks: ["需核实本人入场资格", "可能临时闭馆"],
        check: "到馆前向苏博核实预约记录、证件要求和临时闭馆通知。",
      },
      {
        id: "story",
        placeId: "pingtan",
        name: "在书场听一回苏州评弹",
        summary: "听说书人用苏州话讲故事，看一个转身如何让旁白变成角色对白。",
        features: ["performance"],
        why: "喜欢听人讲故事，可以留意说书人怎样用眼神和手势演出几个人的争执。不熟悉苏州话，又从长篇中途听起，可能会错过情节和笑点。想跟上故事，购票前先问有没有文字梗概。",
        how: "先问今天讲到哪一回、主要人物是谁。挑一个人物，记住说书人演他时身体朝哪边、语速多快。等他转过脸、停一拍，再听听此刻是谁在说话。",
        notes: [
          {
            label: "听不懂苏州话怎么办",
            body: "从两个人对答的地方听起，猜猜是谁先急起来。听到唱段时，留意最后一个字拖了多久，转回说话时情绪有没有变。",
          },
          {
            label: "一定能听到唱吗",
            body: "先看水牌。评话只说不唱，弹词有说有唱。喜欢唱腔的话，可以向书场问清当日这一回有哪些唱段。",
          },
        ],
        facts: [
          {
            kind: "background",
            sourceId: "heritage",
            claim: "苏州评弹形成于明末清初。",
            quote: "形成于明末清初",
          },
          {
            kind: "background",
            sourceId: "heritage",
            claim: "艺人用苏州方言讲故事。",
            quote: "运用苏州方言进行说唱",
          },
          {
            kind: "background",
            sourceId: "heritage",
            claim: "评话也叫“大书”，只说不唱。",
            quote: "苏州评话亦称“大书”，只说不唱",
          },
          {
            kind: "background",
            sourceId: "heritage",
            claim: "弹词也叫“小书”，在叙述中穿插演唱。",
            quote: "苏州弹词，亦称“小书”，有说有唱",
          },
        ],
        risks: ["书场座位有限", "整馆闭馆也影响听书"],
        check: "出发前向书场问演出和入场办法，到场看水牌核对篇目。展厅和书场分别确认。",
      },
      {
        id: "display",
        placeId: "pingtan",
        name: "评弹展览 · 看说书人的手边物",
        summary: "在评弹博物馆里找一件能讲出书场故事的展品。",
        features: ["exhibition"],
        why: "对地方曲艺好奇，又担心跟不上方言，读图和展签更自在。可以在一个细节上停很久，少了现场听到的声腔和观众反应。",
        how: "先问当天可看哪些展厅。若有乐器或旧书场照片，找出乐器怎么抱、桌椅怎么放，想象两人如何对答。",
        notes: [
          {
            label: "看展签找什么",
            body: "留意年代、使用者和用途。如果只写了一个人名，可以问讲解员，这位艺人最出名的是哪一段书。",
          },
        ],
        facts: [
          {
            kind: "standing",
            sourceId: "venue",
            claim: "场馆资料列出常规开放时间 9:00–17:00，16:30 停止入馆。当天展厅安排仍需确认。",
            quote: "9:00-17:00（16:30停止入馆）",
            hours: { start: "09:00", end: "17:00" },
          },
        ],
        risks: ["整馆闭馆也影响看展", "有末次入馆限制"],
        check: "单独核实展厅开放、末次入馆和是否需预约。演出时间及购票规则不适用于展览。",
      },
      street,
      {
        id: "break",
        placeId: "pingjiang",
        name: "在平江路支巷喝一壶茶",
        summary: "找间能安静说话的小茶馆，坐下来慢慢喝一壶茶。",
        features: ["relax", "tea"],
        why: "想歇脚、怕吵，支巷里离门口远一点的座位值得多看一眼。少了临河的景色，也少了门口进出的人打扰。",
        how: "在门口听一会儿有没有扩音和招徕声，选个离过道远、坐着舒服的位置。把手机收起来，慢慢喝到第二泡。",
        notes: [
          {
            label: "临水还是安静",
            body: "若临水那排总有人经过，往里坐一桌。想看河，喝完茶走到巷口就好。",
          },
        ],
        facts: [],
        risks: ["座位可能限时"],
        check: "落座前问店员能否安静坐满一小时，尤其留意店内稍后有无表演。",
      },
      {
        id: "tower-walk",
        placeId: "taohuawu",
        name: "北寺塔与桃花坞 · 让塔慢慢消失",
        summary: "沿桃花坞大街散步，回头看塔身如何隐入屋脊。",
        features: ["stroll", "photography"],
        why: "喜欢街巷和古建筑，又只想走一小段，可以拿塔尖当路标。看的是塔与街巷的关系，近处的建筑细节就看不清了。",
        how: "从街口往西走，每过一个巷口就回身看一次。挑三张塔只剩半截、只露尖顶、完全藏起来的照片。",
        notes: [
          {
            label: "收尾",
            body: "只在公共街面取景，避开车行道。看不见塔尖也能随时结束，不需要登塔或入园。",
          },
        ],
        facts: [
          {
            kind: "background",
            sourceId: "tower",
            claim: "桃花坞大街东头可用北寺塔辨认方向。",
            quote: "北寺塔位于桃花坞大街东端",
          },
        ],
        risks: ["雨天视线受限"],
        check: "出门前看天气和街道施工信息，给返程留出余量。",
      },
    ],
    arrangements: [
      {
        id: "dusk",
        durationMinutes: 60,
        activityId: "blue-hour",
        idea: "晚饭前后，先用眼睛选一处有倒影的位置。",
        suggested: { start: "18:30", end: "19:40" },
        walkingMinutes: 35,
        transferMinutes: 0,
      },
      {
        id: "night",
        durationMinutes: 40,
        activityId: "river",
        idea: "晚间游船另留排队和返程余量。",
        suggested: { start: "20:00", end: "21:00" },
        walkingMinutes: 10,
        transferMinutes: 15,
      },
      {
        id: "visit",
        durationMinutes: 105,
        activityId: "garden",
        fixedId: "reserved",
        idea: "入场按预约窗口，参观可以更久。",
        suggested: { start: "09:15", end: "11:15" },
        walkingMinutes: 35,
        transferMinutes: 0,
      },
      {
        id: "listen",
        durationMinutes: 120,
        activityId: "story",
        idea: "建议提前半小时到书场，先看门口的水牌，问清这场还有没有座。",
        suggested: { start: "13:00", end: "15:30" },
        session: { start: "13:30", end: "15:30" },
        alternatives: ["exhibit", "tea"],
        announcement: {
          first: "2026-06-01",
          last: "2026-06-15",
          sourceId: "show",
          quote: "2026年6月1日-6月15日13:30-15:30",
          details: [
            { claim: "本期为长篇弹词《黄金印》。", quote: "长篇弹词《黄金印》" },
            { claim: "普通票每人 10 元，状元桌 20 元。", quote: "普通票10，状元桌20" },
            { claim: "现场购票。", quote: "购票方式：现场购票" },
          ],
          caveat: "现场购票不保证有座，剧目如有调整，以书场水牌为准。",
        },
        walkingMinutes: 20,
        transferMinutes: 40,
      },
      {
        id: "exhibit",
        durationMinutes: 45,
        activityId: "display",
        idea: "在同一处换个方式了解评弹。展品可以慢看，但听不到现场唱腔。先核实入场条件。",
        walkingMinutes: 20,
        transferMinutes: 40,
      },
      {
        id: "tea",
        durationMinutes: 60,
        activityId: "break",
        idea: "午后或傍晚都可以坐一小时。留给自己一段安静时间，也就少听一回书或少拍一段河街。",
        walkingMinutes: 10,
        transferMinutes: 15,
      },
      {
        id: "afternoon",
        alternatives: ["tea"],
        durationMinutes: 75,
        activityId: "along-water",
        idea: "趁天光还亮，拍街面和水面的反差。",
        suggested: { start: "16:00", end: "17:30" },
        walkingMinutes: 35,
        transferMinutes: 20,
      },
      {
        id: "farewell",
        durationMinutes: 75,
        activityId: "tower-walk",
        idea: "不进馆、不赶场，留一段随时能结束的街拍。",
        suggested: { start: "08:30", end: "10:00" },
        walkingMinutes: 45,
        transferMinutes: 0,
      },
      {
        id: "dawn",
        durationMinutes: 50,
        activityId: "along-water",
        idea: "适合愿意早起、想等一张空镜的人。",
        suggested: { start: "06:30", end: "07:30" },
        walkingMinutes: 25,
        transferMinutes: 0,
        returnReason: "清晨的光线和人流与午后不同，适合尝试河街的空镜。",
      },
    ],
    groups: [
      {
        id: "friday",
        date: fri,
        title: "周五 · 山塘亮灯前后",
        advice: "今天只留一个街区。拍够就吃饭，游船看排队再定。",
        pool: ["dusk", "night"],
        selected: ["dusk"],
      },
      {
        id: "saturday",
        date: sat,
        title: "周六 · 从窗景到书场",
        advice: "上午在东北街，出馆后往平江方向走。午间留出近两小时给吃饭、转场与买票。",
        pool: ["visit", "listen", "exhibit", "tea", "afternoon"],
        selected: ["visit", "listen", "afternoon"],
      },
      {
        id: "sunday",
        date: sun,
        title: "周日 · 看塔或回到水边",
        advice: "建议只挑一段，按返程时间预留取行李和到站的余量。",
        pool: ["farewell", "dawn"],
        selected: ["farewell"],
      },
    ],
  },
};

export const suzhou: Review = {
  ...example,
  points: matchCity(example.draft.places, example.brief.overview, gazetteer),
};
