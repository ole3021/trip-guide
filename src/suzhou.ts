import type { Draft, Review } from "./contract.ts";

const sources = [
  {
    id: "show",
    retrievedAt: "2026-12-28T03:12:19.065Z",
    url: "https://visitsz.wglj.suzhou.com.cn/festival-detail.aspx?id=2026052816295301",
    text: "2026年6月1日-6月15日13:30-15:30\n普通票10，状元桌20\n现场购票",
  },
  {
    id: "museum",
    retrievedAt: "2026-12-28T03:12:19.206Z",
    url: "https://www.szmuseum.com/News/Index/OpenGuide",
    text: "本馆实行实名制分时段预约参观制度\n个人可提前七天（包含预约当天）",
  },
  {
    id: "canal",
    retrievedAt: "2026-12-28T03:12:19.453Z",
    url: "https://water.suzhou.gov.cn/slj/gsq/202512/f62cb034b64749a780f78ca7a50f824a.shtml",
    text: "平江路北起东北街，南至干将路\n平江河与之平行",
  },
  {
    id: "tower",
    retrievedAt: "2026-12-28T03:18:42.833Z",
    url: "https://dfzb.suzhou.gov.cn/dfzb/xfz/201106/e06dc6a18bef497db2d341fb711a7a26.shtml",
    text: "北寺塔位于桃花坞大街东端",
  },
  {
    id: "boat",
    retrievedAt: "2026-12-28T03:18:42.983Z",
    url: "https://wglj.suzhou.gov.cn/szwhgdhlyj/yeguang/202609/e247690defab4fa789a49d4b194bd997.shtml",
    text: "在古戏台码头、白居易码头可乘船夜游山塘河",
  },
  {
    id: "venue",
    retrievedAt: "2026-12-28T03:12:19.098Z",
    url: "https://visitsz.wglj.suzhou.com.cn/venue-detail.aspx?id=45",
    text: "9:00-17:00（16:30停止入馆）",
  },
  {
    id: "museum-area",
    retrievedAt: "2026-12-28T03:16:28.491Z",
    url: "https://www.wikidata.org/wiki/Special:EntityData/Q998042.json",
    text: "31.32514 120.62354",
  },
  {
    id: "venue-area",
    retrievedAt: "2026-12-28T03:16:51.357Z",
    url: "https://zh.wikipedia.org/wiki/苏州评弹博物馆",
    text: "31.31474°N 120.63091°E",
  },
  {
    id: "canal-area",
    retrievedAt: "2026-12-28T03:16:29.508Z",
    url: "https://www.wikidata.org/wiki/Special:EntityData/Q10281548.json",
    text: "31.31525 120.62981",
  },
  {
    id: "tower-area",
    retrievedAt: "2026-12-28T03:16:29.161Z",
    url: "https://www.wikidata.org/wiki/Special:EntityData/Q836041.json",
    text: "31.3245 120.615",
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
  why: "拍一张街上脚步很快、水里屋檐很静的照片，留住河和街并排的样子。",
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
  risks: ["rain", "crowds"],
  check: "步行前看降雨和临时管制。街区开放与沿街店铺营业各自确认。",
};

export const suzhou: Review = {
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
    gaps: ["评弹展览当日规则及山塘游船历史班次未核实，各自保留不依赖入场的选择。"],
  },
  draft: {
    title: "在苏州，等一盏灯和一段书",
    intro:
      "把周六下午留给一整回评弹，少逛一座园林。周五等山塘亮灯，周六从苏博的窗景走到书场，周日沿桃花坞找塔影。",
    preparation: [
      {
        label: "先看预约",
        body: "周六按苏博本馆的模拟入场窗口出发，核对馆区、证件和官方最新通知。下午的书场另行售票。",
      },
      {
        label: "给双脚放假",
        body: "周六用午间空档就近吃面，留出排队和转场时间。走累了直接选茶歇，不为拍照绕回去。",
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
        point: {
          system: "WGS84",
          precision: "area",
          lat: 31.32514,
          lon: 120.62354,
          sourceId: "museum-area",
        },
        name: "苏州博物馆本馆",
        area: "东北街",
        location: "东北街 204 号，认准本馆大门",
      },
      {
        id: "pingtan",
        point: {
          system: "WGS84",
          precision: "area",
          lat: 31.31474,
          lon: 120.63091,
          sourceId: "venue-area",
        },
        name: "中国苏州评弹博物馆",
        area: "平江",
        location: "中张家巷 3 号，书场与展览分别确认",
      },
      {
        id: "pingjiang",
        point: {
          system: "WGS84",
          precision: "area",
          lat: 31.31525,
          lon: 120.62981,
          sourceId: "canal-area",
        },
        name: "平江路",
        area: "平江",
        location: "从中张家巷口就近选一段河街",
      },
      {
        id: "taohuawu",
        point: {
          system: "WGS84",
          precision: "area",
          lat: 31.3245,
          lon: 120.615,
          sourceId: "tower-area",
        },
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
        why: "天还有蓝色时，灯笼和粉墙都能留下细节。",
        how: "先站在岸边宽处，找一段水面把灯影连成斜线。用同一画幅拍三次，比较亮灯前、刚亮和天暗后的变化。",
        notes: [
          {
            label: "机位",
            body: "避开桥中段，在桥堍靠岸一侧用栏杆作前景。点亮处测光，略压曝光，别让灯笼变成白点。",
          },
        ],
        facts: [],
        risks: ["rain", "crowds"],
        check: "亮灯时间随现场变化。若人群拥挤，退到外围看河，不追桥上机位。",
      },
      {
        id: "river",
        placeId: "shantang",
        name: "坐船看桥底的光",
        why: "岸上看见的是一排灯，低到水面才容易看到灯影被桥洞切开。",
        how: "问清末班和返程码头再决定是否排队。上船后坐稳，试着用短视频记下过桥前后的明暗。",
        notes: [
          { label: "是否值得加", body: "排队超过半小时就把时间留给晚饭。夜景已经看够也可直接离开。" },
        ],
        facts: [
          {
            kind: "background",
            sourceId: "boat",
            claim: "九月发布的资料提及古戏台和白居易码头，不能据此倒推六月班次。",
            quote: "在古戏台码头、白居易码头可乘船夜游山塘河",
          },
        ],
        risks: ["rain", "sold-out"],
        check: "出发前向码头核实是否开航、票价和航程，预留的时间并非官方班次。",
      },
      {
        id: "garden",
        placeId: "subo",
        name: "苏博本馆 · 借一扇窗读园林",
        why: "先看一座建筑怎样把园景折进室内，再看器物上的山水。",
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
            claim: "本馆按实名和时段预约，个人预约窗口为七天，含操作当天。",
            quote: "个人可提前七天（包含预约当天）",
          },
        ],
        risks: ["museum-closed", "no-booking"],
        check: "到馆前核查预约记录和临时闭馆通知。若进不去，可沿东北街慢走，再提前去午餐。",
      },
      {
        id: "story",
        placeId: "pingtan",
        name: "吴苑深处 · 听《黄金印》",
        why: "长篇弹词听一回也有意思。先听叙述时的语气，再听角色换声的瞬间。",
        how: "故事从一枚印和一场脱险展开。若方言听不全，先辨琵琶和人声怎样轮流接话，再猜人物此刻在争什么。",
        notes: [
          {
            label: "入场策略",
            body: "先去看书场水牌，问是否还有座。带着午饭后的余量去，别压着开演时间到。",
          },
        ],
        facts: [
          {
            kind: "announced",
            sourceId: "show",
            claim: "六月上半月公告列出《黄金印》，现场购票，普通票每人 10 元、状元桌 20 元。",
            quote: "2026年6月1日-6月15日13:30-15:30",
          },
        ],
        risks: ["sold-out", "hall-closed"],
        check: "现场购票不保证有座。临时换目看书场水牌，没座可先问展厅，整馆关闭就去茶歇。",
      },
      {
        id: "display",
        placeId: "pingtan",
        name: "评弹展览 · 看说书人的手边物",
        why: "听不到现场也能弄清书场里的器物怎样配合表演。",
        how: "先问当天可看哪些展厅。若有乐器或旧书场照片，找出乐器怎么抱、桌椅怎么放，想象两人如何对答。",
        notes: [
          {
            label: "不同体验",
            body: "展览适合细看器物与沿革，少了现场的声腔和观众反应。只留半小时也可看完一个主题。",
          },
        ],
        facts: [
          {
            kind: "standing",
            sourceId: "venue",
            claim: "场馆资料列出常规开放时间 9:00–17:00，16:30 停止入馆。当天展厅安排仍需确认。",
            quote: "9:00-17:00（16:30停止入馆）",
          },
        ],
        risks: ["hall-closed", "exhibit-booking"],
        check: "单独核实展厅开放、末次入馆和是否需预约。演出时间及购票规则不适用于展览。",
      },
      street,
      {
        id: "break",
        placeId: "pingjiang",
        name: "留一壶茶的空白",
        why: "让耳朵休息一会儿，或坐下来挑刚才拍的三张照片。",
        how: "沿支巷找一家能看到窗外、没有扩音的茶馆。问清茶位和续水，选靠里的一桌，留足一小时。",
        notes: [{ label: "怎么加", body: "接在展览后很从容。若听完整场，就缩短或跳过下一段摄影。" }],
        facts: [],
        risks: ["tea-full"],
        check: "到店看空位和低消。窗边满了就选内侧，不必等位。",
      },
      {
        id: "tower-walk",
        placeId: "taohuawu",
        name: "北寺塔与桃花坞 · 让塔慢慢消失",
        why: "先看一座塔的全貌，再看它怎样被屋脊一点点遮住。",
        how: "从街口往西走，每过一个巷口就回身看一次。挑三张塔只剩半截、只露尖顶、完全藏起来的照片。",
        notes: [{ label: "收尾", body: "走到视线里找不到塔就折回取行李，不把登塔或入园当作前提。" }],
        facts: [
          {
            kind: "background",
            sourceId: "tower",
            claim: "桃花坞大街东头可用北寺塔辨认方向。",
            quote: "北寺塔位于桃花坞大街东端",
          },
        ],
        risks: ["rain", "early-return"],
        check: "按返程时间倒推，另留取行李和到站余量。雨大或起晚就留空。",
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
        idea: "若还想换个视角，再加这一段。",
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
        idea: "午饭后先确认有没有座，再决定如何用这两小时。",
        suggested: { start: "13:00", end: "15:30" },
        session: {
          first: "2026-06-01",
          last: "2026-06-15",
          start: "13:30",
          end: "15:30",
          sourceId: "show",
        },
        walkingMinutes: 20,
        transferMinutes: 40,
      },
      {
        id: "exhibit",
        durationMinutes: 45,
        activityId: "display",
        idea: "先核实入场条件，再拨半小时到一小时。",
        walkingMinutes: 20,
        transferMinutes: 40,
        alternative: {
          forId: "listen",
          trigger: "sold-out",
          when: "若书场满座且展厅允许入场，改看展览。",
          sharedLimit: "同址，整馆关闭时两项都不可用。",
        },
      },
      {
        id: "tea",
        durationMinutes: 60,
        activityId: "break",
        idea: "把茶歇当成独立的一站，也能在展览后加上。",
        walkingMinutes: 10,
        transferMinutes: 15,
        alternative: {
          forId: "listen",
          trigger: "hall-closed",
          when: "若整馆关闭，改到附近坐一小时。",
          sharedLimit: "不依赖书场，但节假日也可能要排队。",
        },
      },
      {
        id: "afternoon",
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
        idea: "若比起新街道更想要一张空镜，就用它换掉北寺塔。",
        suggested: { start: "06:30", end: "07:30" },
        walkingMinutes: 25,
        transferMinutes: 0,
        returnReason: "周六下午人多遮住倒影，清晨能尝试同机位的空镜。",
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
        advice: "只选一段。赶早车就把整天留空。",
        pool: ["farewell", "dawn"],
        selected: ["farewell"],
      },
    ],
  },
};
