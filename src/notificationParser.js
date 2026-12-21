/**
 * 通知自动记账：单点解析规则。
 *
 * 输入是原生层 drain 出来的原始通知项：
 *   { id, pkg, title, text, postTime, key, receivedAt }
 * 输出统一条目（解析失败或非支付通知返回 null）：
 *   { id, amount, direction, source, merchant, title, text, rawText, postTime,
 *     time, date, timeText, minute, anomalies }
 *
 * 这里只做纯函数解析，不读写存储、不碰 UI，便于 node --test 直接覆盖。
 * 方向词规则：收入词优先，其次支出词，都没有则为 unknown（不丢弃，交给用户选）。
 */

export const WECHAT_PACKAGE = 'com.tencent.mm'
export const ALIPAY_PACKAGE = 'com.eg.android.AlipayGphone'

const SOURCE_BY_PACKAGE = {
  [WECHAT_PACKAGE]: 'wechat',
  [ALIPAY_PACKAGE]: 'alipay',
}

// 必须同时命中「支付/金额事件」结构化语义，才可能是账目通知
const EVENT_RE = /(已支付|支付成功|付款成功|已付款|成功付款|付款|扣款|消费|收款|到账|退款|退回|红包|已存入零钱|转账|转入|收入|支出)/

// 营销型通知：满减 / 立减 / 优惠 / 券 / 抽奖 / 积分 / 最高可省 / 点击领取 / 查看
const MARKETING_RE = /(满\s*[0-9][0-9,.]*\s*元?\s*(?:减|立减)|立减|优惠券|优惠|[券抽奖积分]|最高可省|点击领取|点击查看|查看详情)/

// 明确的支付成功事件：带这些词时即便文案里出现「优惠」也按真实账目处理
const STRONG_SUCCESS_RE = /(已支付|支付成功|付款成功|已付款|成功付款|已到账|到账|已收款|收款成功|收款|退款|已原路退回|退回|已存入零钱|扣款成功|转账成功)/

const INCOME_RE = /(收款|到账|红包|退款|退回|转入|收入|已存入零钱)/
const EXPENSE_RE = /(支付|付款|消费|扣款|支出|已付款|付费)/

// 金额上下文：余额 / 优惠 / 立减 / 积分 / 折扣 / 手续费 等不是本次交易金额
const AMOUNT_EXCLUDE_RE = /(余额|优惠|立减|积分|折扣|手续费)/

// 金额：¥12.34 / ￥12.34 / 12.34元 / 12.34 元 / 千分位 1,234.56
const AMOUNT_RE = /([¥￥])\s*([0-9][0-9,]*(?:\.[0-9]+)?)|([0-9][0-9,]*(?:\.[0-9]+)?)\s*元/g

const MERCHANT_PATTERNS = [
  /向(.{1,24}?)(?:付款|转账|支付)/,
  /(?:付款给|转账给|支付给)(.{1,24}?)(?:[，,。；;！!\s]|$)/,
  /来自(.{1,24}?)(?:的)?(?:收款|转账|红包|退款)/,
  /(?:^|[，,。；;！!\s])([^\s，,。；;！!]{1,24})\s+收款/,
  /([^\s，,。；;！!]{1,24})向你(?:收款|付款|转账)/,
]

const two = (n) => String(n).padStart(2, '0')

export function formatLocalDate(value) {
  const d = new Date(Number(value) || 0)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

export function formatLocalTime(value) {
  const d = new Date(Number(value) || 0)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

export function formatLocalMinute(value) {
  return `${formatLocalDate(value)} ${formatLocalTime(value)}`
}

/** 两位小数四舍五入（避开 1.005 / 12.345 这类二进制浮点误差） */
export function round2(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return n
  return Number(`${Math.round(Number(`${n}e2`))}e-2`)
}

function extractAmount(text) {
  const candidates = []
  AMOUNT_RE.lastIndex = 0
  let m
  while ((m = AMOUNT_RE.exec(text)) !== null) {
    const rawNumber = m[2] != null ? m[2] : m[3]
    const value = Number(String(rawNumber).replace(/,/g, ''))
    if (!Number.isFinite(value)) continue
    const before = text.slice(Math.max(0, m.index - 6), m.index)
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 4)
    if (AMOUNT_EXCLUDE_RE.test(before) || AMOUNT_EXCLUDE_RE.test(after)) continue
    candidates.push({ value, index: m.index })
  }
  if (!candidates.length) return null
  // 取与支付语义最邻近的金额
  const keywords = []
  const kwRe = new RegExp(EVENT_RE.source, 'g')
  let k
  while ((k = kwRe.exec(text)) !== null) keywords.push({ start: k.index, end: k.index + k[0].length })
  let best = candidates[0]
  let bestDistance = Infinity
  for (const c of candidates) {
    for (const w of keywords) {
      const distance = c.index >= w.end ? c.index - w.end : w.start >= c.index ? w.start - c.index : 0
      if (distance < bestDistance) {
        bestDistance = distance
        best = c
      }
    }
  }
  return round2(best.value)
}

function extractMerchant(text) {
  for (const re of MERCHANT_PATTERNS) {
    const m = re.exec(text || '')
    if (m && m[1]) {
      const name = m[1].replace(/^[的了\s]+|[的了\s]+$/g, '').trim()
      if (name && name !== '微信支付' && name !== '支付宝') return name
    }
  }
  return ''
}

function detectDirection(text) {
  if (INCOME_RE.test(text)) return 'income'
  if (EXPENSE_RE.test(text)) return 'expense'
  return 'unknown'
}

/**
 * 解析一条原始通知。now 用作「未来时间」判断基准与缺省时间兜底。
 * title 与 text 合并后才做事件/营销/金额判断；原文 rawText 用于去重与展示。
 */
export function parseNotification(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null
  const pkg = String(raw.pkg || '')
  const source = SOURCE_BY_PACKAGE[pkg]
  if (!source) return null

  const title = String(raw.title || '').trim()
  const text = String(raw.text || '').trim()
  const rawText = `${title} ${text}`.trim()
  if (!rawText) return null

  const numericNow = Number.isFinite(Number(now)) ? Number(now) : Date.now()

  // 营销型通知：没有明确支付成功事件时一律过滤
  if (MARKETING_RE.test(rawText) && !STRONG_SUCCESS_RE.test(rawText)) return null

  // 必须命中支付/金额事件结构化语义
  if (!EVENT_RE.test(rawText)) return null

  const amount = extractAmount(rawText)
  if (amount == null) return null

  const postTime = Number(raw.postTime)
  const time = Number.isFinite(postTime) && postTime > 0 ? postTime : Number(raw.receivedAt) || numericNow
  const direction = detectDirection(text || title)
  const anomalies = []
  if (!Number.isFinite(amount) || amount <= 0) anomalies.push('amount')
  if (time > numericNow + 5 * 60 * 1000) anomalies.push('future-time')

  return {
    id: String(raw.id || `n${numericNow}`),
    pkg,
    amount,
    direction,
    source,
    merchant: extractMerchant(rawText),
    title,
    text,
    rawText,
    key: String(raw.key || ''),
    postTime: time,
    time,
    date: formatLocalDate(time),
    timeText: formatLocalTime(time),
    minute: formatLocalMinute(time),
    anomalies,
  }
}

/** 同包 + 原文 trim 全等 + postTime 差 ≤ 60 秒 = 重复推送 */
export function isDuplicatePush(a, b) {
  if (!a || !b) return false
  return (
    a.pkg === b.pkg &&
    String(a.rawText || '').trim() === String(b.rawText || '').trim() &&
    Math.abs((Number(a.time) || 0) - (Number(b.time) || 0)) <= 60000
  )
}

/** 本地时区同一分钟 + 金额按分相等 = 疑似重复 */
export function isSameMinuteSameAmount(a, b) {
  if (!a || !b) return false
  const minuteA = a.minute || formatLocalMinute(a.time)
  const minuteB = b.minute || formatLocalMinute(b.time)
  if (minuteA !== minuteB) return false
  return Math.round(Number(a.amount) * 100) === Math.round(Number(b.amount) * 100)
}
