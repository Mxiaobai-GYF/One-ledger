import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseNotification,
  isDuplicatePush,
  isSameMinuteSameAmount,
  formatLocalMinute,
  formatLocalDate,
  formatLocalTime,
  WECHAT_PACKAGE,
  ALIPAY_PACKAGE,
} from '../src/notificationParser.js'

const NOW = new Date(2026, 11, 21, 12, 0, 0).getTime()
const base = (over = {}) => ({
  id: 'n1',
  pkg: WECHAT_PACKAGE,
  title: '微信支付',
  text: '已支付¥25.80',
  postTime: NOW,
  key: '0|com.tencent.mm|1|null|10001',
  receivedAt: NOW,
  ...over,
})

/* ---------------- 14 个解析样本 ---------------- */

test('#1 微信支付 已支付¥25.80 → 支出 25.80', () => {
  const r = parseNotification(base(), NOW)
  assert.ok(r)
  assert.equal(r.source, 'wechat')
  assert.equal(r.direction, 'expense')
  assert.equal(r.amount, 25.8)
})

test('#2 微信支付收款0.01元(朋友到店) → 收入 0.01', () => {
  const r = parseNotification(base({ title: '微信收款助手', text: '微信支付收款0.01元(朋友到店)' }), NOW)
  assert.ok(r)
  assert.equal(r.source, 'wechat')
  assert.equal(r.direction, 'income')
  assert.equal(r.amount, 0.01)
})

test('#3 微信红包 8.88 已存入零钱 → 收入 8.88', () => {
  const r = parseNotification(base({ title: '微信', text: '恭喜发财，大吉大利！领取红包¥8.88，已存入零钱' }), NOW)
  assert.ok(r)
  assert.equal(r.source, 'wechat')
  assert.equal(r.direction, 'income')
  assert.equal(r.amount, 8.88)
})

test('#4 支付宝 成功付款 12.50元 → 支出 12.50', () => {
  const r = parseNotification(base({ pkg: ALIPAY_PACKAGE, title: '支付宝', text: '你已成功付款 12.50元' }), NOW)
  assert.ok(r)
  assert.equal(r.source, 'alipay')
  assert.equal(r.direction, 'expense')
  assert.equal(r.amount, 12.5)
})

test('#5 支付宝到账 100.00元 → 收入 100', () => {
  const r = parseNotification(base({ pkg: ALIPAY_PACKAGE, title: '支付宝', text: '支付宝到账 100.00元' }), NOW)
  assert.ok(r)
  assert.equal(r.source, 'alipay')
  assert.equal(r.direction, 'income')
  assert.equal(r.amount, 100)
})

test('#6 退款￥19.90元已原路退回 → 收入 19.90', () => {
  const r = parseNotification(base({ pkg: ALIPAY_PACKAGE, title: '支付宝', text: '退款￥19.90元已原路退回' }), NOW)
  assert.ok(r)
  assert.equal(r.source, 'alipay')
  assert.equal(r.direction, 'income')
  assert.equal(r.amount, 19.9)
})

test('#7 付款成功 ¥35.00，余额¥108.00，优惠¥2.00 → 支出 35', () => {
  const r = parseNotification(
    base({ pkg: ALIPAY_PACKAGE, title: '支付宝', text: '付款成功 ¥35.00，当前账户余额¥108.00，优惠¥2.00' }),
    NOW,
  )
  assert.ok(r)
  assert.equal(r.direction, 'expense')
  assert.equal(r.amount, 35)
})

test('#8 聊天 人均50元 → null', () => {
  const r = parseNotification(base({ title: '张三', text: '晚上一起吃饭吗？人均50元' }), NOW)
  assert.equal(r, null)
})

test('#9 营销 满100元立减20元，点击查看 → null', () => {
  const r = parseNotification(base({ pkg: ALIPAY_PACKAGE, title: '支付宝', text: '消费满100元立减20元，点击查看' }), NOW)
  assert.equal(r, null)
})

test('#10 转账 50.00元 无方向词 → direction unknown 不丢弃', () => {
  const r = parseNotification(base({ title: '微信支付', text: '转账 50.00元' }), NOW)
  assert.ok(r)
  assert.equal(r.direction, 'unknown')
  assert.equal(r.amount, 50)
})

test('#11 同包+原文+3 秒内重复推送 → duplicate', () => {
  const a = parseNotification(base(), NOW)
  const b = parseNotification(base({ id: 'n2', postTime: NOW + 3000, receivedAt: NOW + 3000 }), NOW + 3000)
  assert.ok(a && b)
  assert.equal(isDuplicatePush(a, b), true)
  assert.equal(isDuplicatePush(a, parseNotification(base({ text: '已支付¥25.81' }), NOW)), false)
})

test('#12 同分钟同金额 → suspected', () => {
  const a = parseNotification(base(), NOW)
  const b = parseNotification(
    base({ id: 'n2', text: '微信支付收款25.80元(朋友到店)', title: '微信支付', postTime: NOW + 20000 }),
    NOW + 20000,
  )
  assert.ok(a && b)
  assert.equal(isSameMinuteSameAmount(a, b), true)
  assert.equal(a.minute, '2026-12-21 12:00')
  assert.equal(isSameMinuteSameAmount(a, parseNotification(base({ text: '已支付¥25.81' }), NOW)), false)
})

test('#13 金额 0 → anomalies 含 amount，仍入库', () => {
  const r = parseNotification(base({ text: '已支付¥0.00' }), NOW)
  assert.ok(r)
  assert.equal(r.amount, 0)
  assert.ok(r.anomalies.includes('amount'))
})

test('#14 postTime 超前 1 小时 → anomalies 含 future-time', () => {
  const r = parseNotification(base({ postTime: NOW + 3600 * 1000 }), NOW)
  assert.ok(r)
  assert.ok(r.anomalies.includes('future-time'))
  assert.equal(r.time, new Date(NOW + 3600 * 1000).getTime())
})

/* ---------------- 附加规则 ---------------- */

test('非白名单包直接忽略', () => {
  assert.equal(parseNotification(base({ pkg: 'com.tencent.mobileqq', text: '已支付¥5.00' }), NOW), null)
})

test('千分位与四舍五入', () => {
  const a = parseNotification(base({ text: '付款成功 ¥1,234.56' }), NOW)
  assert.equal(a.amount, 1234.56)
  const b = parseNotification(base({ text: '付款成功 ¥12.345' }), NOW)
  assert.equal(b.amount, 12.35)
  const c = parseNotification(base({ text: '付款成功 8元' }), NOW)
  assert.equal(c.amount, 8)
})

test('时间与字段格式化（本地时区）', () => {
  const t = new Date(2026, 0, 2, 3, 4, 5).getTime()
  assert.equal(formatLocalDate(t), '2026-01-02')
  assert.equal(formatLocalTime(t), '03:04')
  assert.equal(formatLocalMinute(t), '2026-01-02 03:04')
  const r = parseNotification(base({ postTime: t }), t)
  assert.equal(r.date, '2026-01-02')
  assert.equal(r.timeText, '03:04')
  assert.equal(r.id, 'n1')
  assert.equal(r.key, '0|com.tencent.mm|1|null|10001')
})

test('postTime 缺失或为 0 用 receivedAt 兜底', () => {
  const r = parseNotification(base({ postTime: 0, receivedAt: NOW - 5000 }), NOW)
  assert.equal(r.time, NOW - 5000)
})

test('原文取 title + text 合并', () => {
  const r = parseNotification(base({ title: '微信支付', text: '已支付¥9.90' }), NOW)
  assert.ok(r.rawText.includes('微信支付'))
  assert.ok(r.rawText.includes('已支付¥9.90'))
  assert.equal(r.title, '微信支付')
  assert.equal(r.text, '已支付¥9.90')
})
