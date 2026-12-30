import { matchCity, type Gazetteer } from "../../src/gazetteer.ts";
import { versionGuide } from "../../src/deliver.ts";
import { projectGuide } from "../../src/projection.ts";
import type { Review } from "../../src/contract.ts";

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
    gaps: ["评弹展厅仅查到常规开放时间，当天入馆规则请单独核实。山塘游船未查到六月当晚的班次。"],
  },
  draft: {
    title: "苏州三日",
    intro:
      "把周六下午留给一整回评弹，少逛一座园林。周五等山塘亮灯，周六从苏博的窗景走到书场，周日沿桃花坞找塔影。",
    preparation: [
      {
        label: "两晚住在哪里",
        body: "还没订房的话，可以选去东北街方便、离主街隔一条巷子的住处。连住两晚能省去一次搬行李，去山塘看夜景要多留些时间。",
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
        location: "中张家巷 3 号，书场和展厅在同一处",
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
        name: "山塘河畔 · 拍入夜的灯影",
        summary: "在同一段河岸，看天色渐暗，水上灯影渐亮。",
        features: ["photography", "scenery"],
        why: "守住一处水面，能看出灯和天光怎么交替。晚饭别订得太早。",
        how: "在桥头靠岸一侧找宽处，用栏杆作前景。点亮处测光，稍压曝光，留住灯笼的颜色。",
        notes: [
          {
            label: "为什么要趁天还亮就来？",
            body: "天边还留着一抹蓝，粉墙的纹理也看得清。想把这两样和灯影拍在一起，得有耐心等灯亮。",
          },
          {
            label: "同一段河岸，怎么拍三张？",
            body: "画面里给天空和水面各留些位置。镜头不挪，亮灯前、刚亮灯和天暗后各拍一张。",
          },
        ],
        facts: [],
        risks: ["雨后路滑", "人多时难以停留"],
        check: "亮灯时间不定，趁天还亮就到河边。",
      },
      {
        id: "river",
        placeId: "shantang",
        name: "山塘河 · 乘船看夜景",
        summary: "从水面看桥洞掠过头顶，听船过桥时的回声。",
        features: ["boat", "scenery"],
        why: "想坐着看河岸，游船能省些脚力。等船和返程也要算进时间。",
        how: "排队前先看返程码头离落脚处有多远。上船坐稳后，留心桥洞前后忽明忽暗的水面。",
        notes: [
          {
            label: "坐船和沿岸走，看到的有什么不同？",
            body: "船上离水面近，能看清桥洞怎样把灯影切成两截。碰上喜欢的角度，却没法停下来等光。",
          },
          {
            label: "过桥时，怎么把回声也留下？",
            body: "趁船还没进桥洞就开始录像，出桥洞再停。回放时闭眼听听，能猜出船在哪一刻进了桥洞吗？",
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
        check: "排队前先问末班船从哪个码头返回。",
      },
      {
        id: "garden",
        placeId: "subo",
        name: "苏博本馆 · 隔窗看庭院",
        summary: "同一座庭院，换一扇窗，就换了一幅山水。",
        features: ["exhibition", "scenery"],
        why: "从眼前的窗景入手，展柜里的山水也容易读懂。给最后一件作品多留十分钟。",
        how: "沿开放动线找两扇窗。人多时顺着走廊看明暗如何转换，别为了某个角度逆行。",
        notes: [
          {
            label: "想看园林，展厅里有什么值得留意？",
            body: "可以只挑山水题材的器物，拿眼前的庭院作对照。这样会少看几柜展品，却容易看出画面哪里留了白。",
          },
          {
            label: "窗框里藏起了什么？",
            body: "找一扇朝向庭院的窗，凑近看，再退后两步。留意哪一角庭院消失了，换到下一扇窗再找找看。",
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
        check: "出发前核对本人在本馆的预约记录。",
      },
      {
        id: "story",
        placeId: "pingtan",
        name: "评弹博物馆书场 · 听苏州评弹",
        summary: "看说书人一转身，用苏州话演两人对答。",
        features: ["performance"],
        why: "一张书桌旁就能演出几个人的争执。从长篇中途听起，可能错过情节和笑点。",
        how: "先问讲到哪一回、主要人物是谁。从两个人对答的地方听起，猜猜是谁先急起来。",
        notes: [
          {
            label: "听不懂苏州话，也值得去吗？",
            body: "喜欢看人物表演，值得一试。想跟上长篇故事，买票前先问有没有文字梗概。",
          },
          {
            label: "第一次听，留意一个细节",
            body: "认准一个角色，看说书人扮他时脸朝哪边。等他转过脸、停一拍，再听是谁在接话。",
          },
          {
            label: "一定能听到唱吗？",
            body: "先看水牌。评话只说不唱，弹词有说有唱。听到唱段时，留意最后一个字拖了多久，转回说话时情绪有没有变。",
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
        check: "入场前向书场确认这场还有没有座。",
      },
      {
        id: "display",
        placeId: "pingtan",
        name: "苏州评弹博物馆 · 看展",
        summary: "看图读展签，了解昔日书场。看展不含听书。",
        features: ["exhibition"],
        why: "想按自己的节奏了解评弹，读图更自在。演出时间及购票规则不适用于展览。",
        how: "先看当天开放哪些展厅。遇上乐器，读读展签上的年代、使用者和用途。",
        notes: [
          {
            label: "不懂苏州话，逛展能看懂吗？",
            body: "照片和展签可以反复看，慢慢弄清从前的书场是什么样。少了现场的声腔，也听不到观众在哪儿笑。",
          },
          {
            label: "一张老照片能看出什么？",
            body: "遇到旧书场的照片，先找说书人坐在哪儿，再看桌椅怎么摆。想象自己坐在第一排，抬头能看见什么？",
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
        check: "出发前单独确认展厅当天最晚入馆时间。",
      },
      {
        id: "along-water",
        placeId: "pingjiang",
        name: "平江路 · 在巷口拍倒影",
        summary: "让岸上的行人和水里的屋檐同框。",
        features: ["photography", "stroll"],
        why: "有风时水面破碎，适合拍伞影和脚步。想拍清屋檐，得等风停。",
        how: "在桥头侧面的公共空地站定，先沿河取纵深，再退到巷口，试试只留一小块水面。",
        notes: [
          {
            label: "街拍一定要跟着人走吗？",
            body: "选好一段有倒影的河岸，等行人走进画面。守在一处能仔细琢磨构图，沿街能逛的地方就少了。",
          },
          {
            label: "巷口人多，镜头往哪儿放？",
            body: "从巷口侧面借门框圈住一小段河岸，把镜头压低些，避开正脸。等一双脚迈进画面，再按快门。",
          },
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
        check: "雨后石板易滑，避开桥面和巷口通道。",
      },
      {
        id: "break",
        placeId: "pingjiang",
        name: "平江路支巷 · 喝一壶茶",
        summary: "离开临河的热闹，在巷子里慢慢喝到第二泡。",
        features: ["relax", "tea"],
        why: "想找个能安静说话的地方，值得从主街多走几步。",
        how: "挑个离门口和过道远些的座位，放下手机，比较前两泡的香气。",
        notes: [
          {
            label: "想安静坐一会儿，选哪桌？",
            body: "临水的座位能看河，也可能总有人经过。往里坐一桌，少看些河景，也少些打扰。",
          },
          {
            label: "怎么挑间清静的茶馆？",
            body: "在门口停一停，听听有没有喇叭声和招呼客人的吆喝声。进店再问一句，待会儿有没有表演。",
          },
        ],
        facts: [],
        risks: ["座位可能限时"],
        check: "落座前问问能否坐满一小时。",
      },
      {
        id: "tower-walk",
        placeId: "taohuawu",
        name: "桃花坞大街 · 沿街拍北寺塔",
        summary: "每过一个巷口就回望，看塔尖慢慢藏进屋脊。",
        features: ["stroll", "photography"],
        why: "拿塔尖当路标，适合想看老街又不想爬高的人。雨天很难看清远处的轮廓。",
        how: "从桃花坞大街东端起步，只在公共街面取景，避开车行道。",
        notes: [
          {
            label: "只走一小段，能拍到什么？",
            body: "远看分辨不出塔身的细节，却能把北寺塔和街巷收进同一张照片。走到哪个巷口都可以折返。",
          },
          {
            label: "怎么拍出塔慢慢消失的过程？",
            body: "从街口往西走，回身拍一组照片。试着挑出三张，第一张还露着半截塔，第二张只剩塔尖，第三张只见屋脊。",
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
        check: "站在街上就能拍，不用登塔。",
      },
      {
        id: "quiet-lane",
        placeId: "pingjiang",
        name: "平江路 · 清晨拍水巷空镜",
        summary: "等行人走出画面，只留下两岸的屋檐和倒影。",
        features: ["photography", "stroll"],
        why: "清晨的低光适合拍水巷的轮廓，代价是得早起，天阴时光线也可能不足。",
        how: "找一处看得到水面的巷口，靠边站定，把手机握稳，再等河面平静下来。",
        notes: [
          {
            label: "早起就能拍到空巷吗？",
            body: "清晨的光线和人流都跟午后不同，街上仍可能有人。想拍一张没有行人的水巷，还得等个空当。",
          },
          {
            label: "等不到空当，怎么取景？",
            body: "试试把手机镜头调到两倍，只拍水里的屋檐。等一道水纹漾开，再拍一张，看看屋檐的线条怎么变。",
          },
        ],
        facts: [],
        risks: ["巷口有人通行"],
        check: "先看巷口有没有能停步又不挡路的地方。",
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
        idea: "乘船时间只作估算，另留排队和返程余量。",
        pending: "向山塘码头确认当晚是否开航，有合适的班次再考虑。",
        walkingMinutes: 10,
        transferMinutes: 15,
      },
      {
        id: "visit",
        durationMinutes: 105,
        activityId: "garden",
        fixedId: "reserved",
        idea: "入场按预约窗口，参观可以更久。午间预留近两小时给吃饭、转场与买票。",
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
        idea: "午后或傍晚都可以坐一小时，想歇脚时再决定。",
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
        idea: "按返程时间预留取行李和到站的余量。",
        suggested: { start: "08:30", end: "10:00" },
        walkingMinutes: 45,
        transferMinutes: 0,
      },
      {
        id: "dawn",
        durationMinutes: 50,
        activityId: "quiet-lane",
        idea: "只想去一次平江路，可以在清晨空镜和午后街拍之间选一种。",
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
        title: "七里山塘",
        advice: "傍晚留一小时，拍河面从天光到灯影的变化。",
        pool: ["dusk", "night"],
        selected: ["dusk"],
      },
      {
        id: "saturday",
        date: sat,
        title: "东北街与平江路",
        advice: "上午逛馆，午后听两小时评弹，再沿河慢慢拍。",
        pool: ["visit", "listen", "exhibit", "tea", "afternoon"],
        selected: ["visit", "listen", "afternoon"],
      },
      {
        id: "sunday",
        date: sun,
        title: "古城清晨",
        advice: "从街口往西慢慢走，不用登塔，随时能折返。",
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

// Retain the v3 reader's simulated booking fixture outside the Loom build.
export function historicalGuide(review: Review) {
  const guide = projectGuide(review);
  guide.example = true;
  for (const arrangement of guide.arrangements) {
    if (arrangement.booking) arrangement.booking.basis = "simulated";
  }
  return versionGuide(guide);
}
