import { z } from "zod";

const hostname = z.hostname();

export const credential =
  /(?:订单\s*(?:号码?|编号|凭证|ID|(?=[是为:：=#"'“(（a-z\d]))|(?:酒店|机票|车票)?(?:确认|预订|预定|预[约約]|订票|订座|订房|预留|取票|取件|核销|入住|验票|支付|付款|登机|票据)\s*(?:编?号码?|代码|凭证|码|ID)|票号|验证码|护照\s*号码?|PNR|(?:booking|order|confirmation|reservation|ticket|passport)[_ -]*(?:id|ref(?:erence)?(?:[_ -]+number)?\.?|number|no(?![a-z])\.?|code|#)|record locator)/iu;
// Distinguish counted lodgings (两家住宿) from a home disclosure, including 家住宿迁.
export const privateData =
  /(?:证件号码?|护照号|家庭地址|家庭住址|私人地址|住址|房间号|收件人|预订编号|预约(?:编号|码|号)|订单凭证|身份证号|取票码|付款码|密钥|密码|酒店房号|居住地址|订单ID|验证码|(?<![一二两三四五六七八九十几多每各这那哪0-9])家住|家住(?!宿(?:的|都|地点|条件|位置|安排|费用|方案|价格|选项|[，。、]))|我家在|住在.{0,30}(?:室|号楼|单元)|小区.{0,12}[幢栋室]|\d+栋\d+室|(?:booking|order|confirmation) (?:id|ref|number|#)|home address|password|authorization|bearer |api[_ -]?key|access[_-]?token|sk-[\w-]{8,}|[\w.+-]+@[\w.-]+\.\w+|1[3-9]\d[ -]?\d{4}[ -]?\d{4}|\d{15,}|\+\d[\d -]{8,})/iu;

// Match normalized traveler and messaging labels before planning or requesting research.
export const privateLabel =
  /姓名|联系人|入住人|预[约订]人|旅客名|乘客名|收件人|我的(?:名字|电话|手机|微信)|我叫|(?:乘客|旅客|微信|邮箱|手机|wechat|passenger|travell?er|guest)(?:号码?|账号| id)?\s*[:=]|(?:护照|身份证|证件|passport)\s*[:=]?\s*[a-z]{0,2}\d{5}|\b(?:passenger|guest|travell?er|my)\s+(?:name|phone|email)|\b(?:contact person|named guest|my name is)\b/iu;

export function safeText(value: string) {
  return (
    !credential.test(value) &&
    !privateData.test(value) &&
    !/(?:用户画像|(?:历史|以往|长期|个人|过去|跨次|保存的|已存|记录的)(?:旅行|消费|出行)?偏好|偏好(?:记录|历史|学习|档案)|根据.{0,8}(?:过去|以往|之前|多次)|你(?:们)?(?:过去|以往|上次|之前|一向|多次)|stored preferences?|preference history|(?:your|user.s) (?:profile|past|previous|history))/iu.test(
      value,
    ) &&
    !/已隐藏私人信息|链接已隐藏/.test(value) &&
    !/(?:https?:\/\/|www\.|<\/?[a-z]|\]\s*\(|file:|data:|javascript:)/iu.test(value)
  );
}

export function publicSource(url: string) {
  if (!URL.canParse(url) || url.length > 4096) return false;
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port || u.hash) return false;
  if (
    !hostname.safeParse(u.hostname).success ||
    !/\.(?:[a-z]{2,}|xn--[a-z\d-]+)$/i.test(u.hostname) ||
    /(?:^|\.)(localhost|local|lan|internal|localdomain|home\.arpa|onion|invalid)$/i.test(u.hostname)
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

// URLs and map attribution have separate validators. Do not treat their IDs as personal numbers.
export function publicTextIssues(content: unknown) {
  const issues: string[] = [];
  const publicText = JSON.stringify(content, (key, value) =>
    ["quote", "point", "url", "version"].includes(key) ? undefined : value,
  );
  if (
    /已(?:经)?(?:成功)?(?:预[约订]|订票|购票|买票)|confirmed booking|already booked/iu.test(
      publicText,
    )
  ) {
    issues.push("预约状态只能取自用户已定事项，不可在自由文字中声称已预约");
  }
  const normalized = publicText.normalize("NFKC");
  if (!safeText(publicText) || !safeText(normalized) || privateLabel.test(normalized))
    issues.push("包含私人信息、链接或嵌入内容，需移除");
  if (
    /(?:保证有[票座]|余票充足|确认有[票座]|仍有余票|一定有[票座]|(?:余票|余座)\s*(?:为|有|[:：])?\s*\d+|(?:剩余|仅剩|还剩|尚余|还有|可订|剩下)\s*\d+\s*(?:张|个座|个名额|票|席|座|位)|(?:现有|当前|目前|今天|实时)(?:仍|还)?有?(?:余票|空位|空座|票可买|座位)|(?:已经|现已|目前)?(?:售罄|满座|已售完)|(?:tickets?|seats?) (?:are )?(?:available|left|remaining)|guaranteed seats?|sold out)/i.test(
      publicText.replace(/(?:不保证有[票座]|若售罄|如售罄|是否售罄|若满座|如满座)/g, ""),
    )
  ) {
    issues.push("不可声称有余票或座位");
  }
  return [...new Set(issues)];
}
