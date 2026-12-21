// 数据层：分类体系、演示数据、周期与聚合计算
// 演示日期固定为 2026-12-13，12 月数据手工编排，其余月份程序生成

export const EXPENSE_CATEGORIES = [
  { id: 'food', name: '正餐', icon: 'food', color: '#E2907F' },
  { id: 'snack', name: '零食', icon: 'snack', color: '#DFAF7B' },
  { id: 'daily', name: '日用', icon: 'daily', color: '#D6BF84' },
  { id: 'utility', name: '缴费', icon: 'utility', color: '#87AEBE' },
  { id: 'fruit', name: '水果', icon: 'fruit', color: '#A8C095' },
  { id: 'fun', name: '娱乐', icon: 'fun', color: '#A993C6' },
  { id: 'transfer', name: '转账', icon: 'transfer', color: '#86A9CF' },
  { id: 'transport', name: '交通', icon: 'transport', color: '#93AFBD' },
  { id: 'education', name: '教育', icon: 'education', color: '#D89CB9' },
  { id: 'express', name: '快递代取', icon: 'express', color: '#A6BCC6' },
  { id: 'digital', name: '数码', icon: 'digital', color: '#8CBAD0' },
  { id: 'saving', name: '存款', icon: 'saving', color: '#8FC4B0' },
  { id: 'other', name: '其他', icon: 'more', color: '#A8B6BF' },
]

export const INCOME_CATEGORIES = [
  { id: 'living', name: '生活费', icon: 'living', color: '#C9A0B4' },
  { id: 'knowledge', name: '知识收入', icon: 'knowledge', color: '#9FB6D6' },
  { id: 'transferIn', name: '转入', icon: 'transfer', color: '#86A9CF' },
]

export const CATEGORIES = [
  ...EXPENSE_CATEGORIES.map((item) => ({ ...item, type: 'expense' })),
  ...INCOME_CATEGORIES.map((item) => ({ ...item, type: 'income' })),
]

export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((item) => [item.id, item]))

const pad = (n) => String(n).padStart(2, '0')

export const parseISO = (value) => {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const toISO = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const NOW = new Date()
export const TODAY = toISO(NOW)
export const TIME_NOW = `${pad(NOW.getHours())}:${pad(NOW.getMinutes())}`

export const addDays = (value, amount) => {
  const date = parseISO(value)
  date.setDate(date.getDate() + amount)
  return toISO(date)
}

export const addMonths = (value, amount) => {
  const date = parseISO(value)
  date.setDate(1)
  date.setMonth(date.getMonth() + amount)
  return toISO(date)
}

export const addYears = (value, amount) => {
  const date = parseISO(value)
  date.setFullYear(date.getFullYear() + amount)
  return toISO(date)
}

export const monthKeyOf = (value) => value.slice(0, 7)

export const daysInMonth = (value) => {
  const [y, m] = value.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

export const money = (value) =>
  value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const round2 = (value) => Math.round(value * 100) / 100

export const sum = (records) => round2(records.reduce((acc, rec) => acc + rec.amount, 0))

export const mdLabel = (value) => `${Number(value.slice(5, 7))}月${Number(value.slice(8, 10))}日`

export const weekdayName = (value) =>
  ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][parseISO(value).getDay()]

export const shortWeekday = (value) => weekdayName(value).replace('周', '')

/* ---------------- 演示数据 ---------------- */

const rec = (id, date, time, cat, note, amount, kind = 'expense') => ({
  id,
  date,
  time,
  cat,
  note,
  amount,
  kind,
  source: 'manual',
})

const DEC_EXPENSE = [
  rec('r001', '2026-12-01', '08:10', 'food', '早饭', 7),
  rec('r002', '2026-12-01', '12:20', 'food', '午饭', 8),
  rec('r003', '2026-12-01', '15:40', 'snack', '奶茶', 9.5),
  rec('r004', '2026-12-01', '19:10', 'food', '晚饭', 12),
  rec('r005', '2026-12-01', '20:30', 'fruit', '苹果', 6),
  rec('r006', '2026-12-02', '08:12', 'transport', '地铁', 7),
  rec('r007', '2026-12-02', '12:10', 'food', '午饭', 12),
  rec('r008', '2026-12-02', '15:00', 'fruit', '苹果', 12.8),
  rec('r009', '2026-12-02', '20:00', 'daily', '纸巾', 2),
  rec('r010', '2026-12-02', '20:05', 'daily', '湿巾', 4),
  rec('r011', '2026-12-03', '12:00', 'food', '午饭', 12),
  rec('r012', '2026-12-03', '12:20', 'food', '加餐', 10),
  rec('r013', '2026-12-03', '18:30', 'transport', '地铁', 7),
  rec('r014', '2026-12-03', '18:40', 'food', '晚饭', 19),
  rec('r015', '2026-12-03', '20:00', 'fun', '电影票', 20.94),
  rec('r016', '2026-12-03', '21:00', 'snack', '冰淇淋', 8),
  rec('r018', '2026-12-04', '12:30', 'food', '午饭', 9),
  rec('r019', '2026-12-04', '14:00', 'express', '快递', 1),
  rec('r020', '2026-12-04', '15:00', 'fruit', '香蕉', 12),
  rec('r021', '2026-12-04', '15:20', 'snack', '咖啡', 7),
  rec('r022', '2026-12-04', '18:00', 'daily', '洗衣液', 18.9),
  rec('r023', '2026-12-04', '19:00', 'food', '晚饭', 14),
  rec('r025', '2026-12-05', '12:00', 'food', '午饭', 14),
  rec('r026', '2026-12-05', '14:00', 'express', '快递', 1),
  rec('r027', '2026-12-05', '18:30', 'food', '晚饭', 8),
  rec('r028', '2026-12-05', '21:00', 'food', '夜宵', 9),
  rec('r029', '2026-12-05', '21:30', 'transfer', '转账', 13),
  rec('r030', '2026-12-06', '09:00', 'food', '早饭', 9),
  rec('r031', '2026-12-06', '12:20', 'food', '午饭', 18),
  rec('r032', '2026-12-06', '17:40', 'transport', '地铁', 7),
  rec('r033', '2026-12-06', '19:00', 'fun', '游戏充值', 19),
  rec('r034', '2026-12-06', '19:30', 'food', '晚饭', 13),
  rec('r035', '2026-12-06', '22:00', 'food', '夜宵', 12),
  rec('r036', '2026-12-07', '12:00', 'food', '午饭', 14),
  rec('r037', '2026-12-07', '13:10', 'fruit', '水果', 12),
  rec('r038', '2026-12-07', '18:00', 'transfer', '转账', 20),
  rec('r039', '2026-12-07', '18:20', 'transfer', '水电分摊', 26),
  rec('r040', '2026-12-07', '19:20', 'food', '晚饭', 19),
  rec('r041', '2026-12-07', '20:30', 'fun', '演出票', 32),
  rec('r042', '2026-12-07', '21:10', 'daily', '日用', 26),
  rec('r043', '2026-12-08', '08:30', 'transport', '地铁', 7),
  rec('r044', '2026-12-08', '12:00', 'food', '午饭', 12),
  rec('r045', '2026-12-08', '16:00', 'snack', '面包', 6),
  rec('r046', '2026-12-08', '18:00', 'daily', '洗面奶', 14),
  rec('r047', '2026-12-08', '19:30', 'food', '晚饭', 10.5),
  rec('r049', '2026-12-08', '22:10', 'food', '夜宵', 10),
  rec('r050', '2026-12-09', '12:00', 'food', '午饭', 6.5),
  rec('r051', '2026-12-09', '12:30', 'food', '加餐', 6.5),
  rec('r052', '2026-12-09', '15:20', 'fruit', '橙子', 8.5),
  rec('r053', '2026-12-09', '18:00', 'fun', '会员充值', 11),
  rec('r054', '2026-12-09', '20:00', 'snack', '零食', 9),
  rec('r055', '2026-12-09', '21:00', 'food', '晚饭', 6.5),
  rec('r056', '2026-12-10', '12:00', 'food', '午饭', 11),
  rec('r057', '2026-12-10', '14:00', 'utility', '话费', 15),
  rec('r058', '2026-12-10', '14:05', 'utility', '流量包', 10),
  rec('r060', '2026-12-10', '18:30', 'food', '晚饭', 12),
  rec('r061', '2026-12-10', '20:00', 'snack', '薯片', 9),
  rec('r062', '2026-12-11', '07:30', 'food', '早饭', 3.4),
  rec('r063', '2026-12-11', '10:00', 'daily', '洗发水', 12.97),
  rec('r064', '2026-12-11', '10:10', 'daily', '牙膏', 6),
  rec('r065', '2026-12-11', '12:30', 'food', '午饭', 6.5),
  rec('r066', '2026-12-12', '11:57', 'transport', '打车', 7),
  rec('r067', '2026-12-12', '12:29', 'express', '快递代取', 1),
  rec('r068', '2026-12-12', '15:39', 'snack', '甜品', 9),
  rec('r069', '2026-12-12', '15:49', 'food', '正餐', 7),
  rec('r070', '2026-12-12', '18:05', 'daily', '漱口水', 3.23),
  rec('r071', '2026-12-12', '21:00', 'food', '夜宵', 8),
  rec('r072', '2026-12-13', '12:57', 'food', '正餐', 14),
]

const DEC_INCOME = [
  rec('i001', '2026-12-05', '09:00', 'living', '生活费', 1200, 'income'),
  rec('i002', '2026-12-08', '20:00', 'knowledge', '稿费', 200, 'income'),
  rec('i003', '2026-12-10', '15:00', 'transferIn', '转入', 12.39, 'income'),
]

const WEIGHTED = [
  ['food', 30, 8, 34],
  ['snack', 12, 3, 16],
  ['daily', 10, 6, 46],
  ['transport', 12, 3, 12],
  ['fruit', 8, 5, 26],
  ['fun', 7, 10, 62],
  ['utility', 4, 15, 60],
  ['transfer', 4, 10, 100],
  ['express', 4, 1, 3],
  ['education', 3, 20, 80],
  ['digital', 2, 60, 220],
  ['saving', 1, 80, 200],
]

const TOTAL_WEIGHT = WEIGHTED.reduce((acc, item) => acc + item[1], 0)

const makeRng = (seed) => {
  let state = seed % 2147483647
  if (state <= 0) state += 2147483646
  return () => {
    state = (state * 16807) % 2147483647
    return (state - 1) / 2147483646
  }
}

const pickCategory = (rng) => {
  let ticket = rng() * TOTAL_WEIGHT
  for (const [id, weight] of WEIGHTED) {
    ticket -= weight
    if (ticket <= 0) return id
  }
  return 'food'
}

const buildGenerated = (months = []) => {
  const out = []
  for (const prefix of months) {
    const [year, month] = prefix.split('-').map(Number)
    const rng = makeRng(year * 1000 + month * 977)
    const total = daysInMonth(`${prefix}-01`)
    for (let day = 1; day <= total; day += 1) {
      const date = `${prefix}-${pad(day)}`
      const count = 1 + Math.floor(rng() * 3)
      for (let i = 0; i < count; i += 1) {
        const cat = pickCategory(rng)
        const [, , min, max] = WEIGHTED.find((item) => item[0] === cat)
        const amount = round2(min + rng() * (max - min))
        const hour = 7 + Math.floor(rng() * 15)
        const minute = Math.floor(rng() * 60)
        out.push(rec(`g${prefix}${pad(day)}${i}`, date, `${pad(hour)}:${pad(minute)}`, cat, '', amount))
      }
    }
    // 每月生活费
    out.push(rec(`gl${prefix}`, `${prefix}-05`, '09:00', 'living', '生活费', 1200, 'income'))
    if (month % 3 === 0) {
      out.push(rec(`gk${prefix}`, `${prefix}-18`, '16:20', 'knowledge', '稿费', 120 + month * 10, 'income'))
    }
    if (month % 4 === 0) {
      out.push(rec(`gt${prefix}`, `${prefix}-22`, '21:10', 'transferIn', '转入', 88, 'income'))
    }
  }
  return out
}

const shiftTemplate = (list, prefix, today, nowTime) =>
  list
    .map((item) => ({ ...item, id: `${item.id}-${prefix}`, date: `${prefix}-${item.date.slice(8, 10)}` }))
    .filter((item) => item.date <= today && (item.date < today || item.time <= nowTime))

export const buildDemoRecords = (today = TODAY) => {
  const [year, month] = today.split('-').map(Number)
  const current = `${year}-${pad(month)}`
  const months = []
  for (let back = 11; back >= 1; back -= 1) {
    const date = new Date(year, month - 1 - back, 1)
    months.push(`${date.getFullYear()}-${pad(date.getMonth() + 1)}`)
  }
  return [
    ...buildGenerated(months),
    ...shiftTemplate(DEC_EXPENSE, current, today, TIME_NOW),
    ...shiftTemplate(DEC_INCOME, current, today, TIME_NOW),
  ]
}

/* ---------------- 周期与聚合 ---------------- */

export const periodOf = (kind, anchor) => {
  if (kind === 'week') {
    const day = parseISO(anchor)
    const offset = (day.getDay() + 6) % 7
    const start = addDays(anchor, -offset)
    const end = addDays(start, 6)
    return {
      kind,
      start,
      end,
      label: `${mdLabel(start)}-${mdLabel(end)}`,
      shortLabel: `${mdLabel(start)} - ${mdLabel(end)}`,
      days: 7,
      unit: '日',
    }
  }
  if (kind === 'month') {
    const start = `${anchor.slice(0, 7)}-01`
    const total = daysInMonth(start)
    return {
      kind,
      start,
      end: `${anchor.slice(0, 7)}-${pad(total)}`,
      label: `${Number(anchor.slice(5, 7))}月`,
      shortLabel: `${anchor.slice(0, 4)}年${Number(anchor.slice(5, 7))}月`,
      days: total,
      unit: '日',
    }
  }
  const year = anchor.slice(0, 4)
  return {
    kind: 'year',
    start: `${year}-01-01`,
    end: `${year}-12-31`,
    label: year,
    shortLabel: `${year}年`,
    days: 365,
    unit: '月',
  }
}

export const shiftPeriod = (kind, anchor, direction) => {
  if (kind === 'week') return addDays(anchor, direction * 7)
  if (kind === 'month') return addMonths(anchor, direction)
  return addYears(anchor, direction)
}

export const inPeriod = (records, period) =>
  records.filter((item) => item.date >= period.start && item.date <= period.end)

export const byType = (records, type) => records.filter((item) => item.kind === type)

// 月视图按当月已过天数，周视图按 7 天，年视图按已过月份
export const elapsedDivisor = (period) => {
  if (period.kind === 'year') {
    const year = period.start.slice(0, 4)
    const todayYear = TODAY.slice(0, 4)
    if (year < todayYear) return 12
    if (year > todayYear) return 1
    return Number(TODAY.slice(5, 7))
  }
  if (period.kind === 'month') {
    if (TODAY >= period.start && TODAY <= period.end) {
      return Number(TODAY.slice(8, 10))
    }
    return period.days
  }
  return 7
}

export const groupByDay = (records) => {
  const map = new Map()
  for (const item of records) {
    if (!map.has(item.date)) map.set(item.date, [])
    map.get(item.date).push(item)
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, items]) => {
      const expense = round2(items.filter((item) => item.kind === 'expense').reduce((acc, item) => acc + item.amount, 0))
      const income = round2(items.filter((item) => item.kind === 'income').reduce((acc, item) => acc + item.amount, 0))
      return {
        date,
        items: [...items].sort((a, b) => b.time.localeCompare(a.time)),
        expense,
        income,
      }
    })
}

export const barSeries = (period, records) => {
  if (period.kind === 'week') {
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(period.start, index)
      const amount = round2(records.filter((item) => item.date === date).reduce((acc, item) => acc + item.amount, 0))
      return { key: date, label: shortWeekday(date), sub: mdLabel(date), amount, isCurrent: date === TODAY }
    })
  }
  if (period.kind === 'month') {
    const total = daysInMonth(period.start)
    return Array.from({ length: total }, (_, index) => {
      const date = `${period.start.slice(0, 7)}-${pad(index + 1)}`
      const amount = round2(records.filter((item) => item.date === date).reduce((acc, item) => acc + item.amount, 0))
      return { key: date, label: String(index + 1), sub: mdLabel(date), amount, isCurrent: date === TODAY }
    })
  }
  const year = period.start.slice(0, 4)
  return Array.from({ length: 12 }, (_, index) => {
    const prefix = `${year}-${pad(index + 1)}`
    const amount = round2(records.filter((item) => item.date.startsWith(prefix)).reduce((acc, item) => acc + item.amount, 0))
    return {
      key: prefix,
      label: `${index + 1}月`,
      sub: `${year}年${index + 1}月`,
      amount,
      isCurrent: prefix === TODAY.slice(0, 7),
    }
  })
}

export const categoryTotals = (records) => {
  const map = new Map()
  for (const item of records) {
    const entry = map.get(item.cat) || { id: item.cat, amount: 0, count: 0 }
    entry.amount = round2(entry.amount + item.amount)
    entry.count += 1
    map.set(item.cat, entry)
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount)
}

export const categoryOf = (id) => CATEGORY_MAP[id] || { name: '未分类', color: '#95A3AD', icon: 'food' }

export const percentOf = (part, total) => (total <= 0 ? 0 : (part / total) * 100)

export const formatPercent = (value) => `${Math.round(value)}%`

export const timeLabel = (item) => `${Number(item.date.slice(5, 7))}/${Number(item.date.slice(8, 10))} ${item.time}`

export const fullTimeLabel = (item) =>
  `${item.date.slice(0, 4)}/${item.date.slice(5, 7)}/${item.date.slice(8, 10)} ${item.time}`

export const signedAmount = (item) => `${item.kind === 'income' ? '+' : '−'}¥${money(item.amount)}`

export const compactAmount = (value) => {
  if (value >= 10000) return `${(value / 10000).toFixed(1)}w`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
  return String(Math.round(value))
}

// AI 洞察：近 7 天 vs 前 7 天，按分类次数找最显著变化
export const buildInsight = (records) => {
  const recent = { start: addDays(TODAY, -6), end: TODAY }
  const previous = { start: addDays(TODAY, -13), end: addDays(TODAY, -7) }
  const countIn = (range) => {
    const map = new Map()
    for (const item of records) {
      if (item.kind !== 'expense') continue
      if (item.date < range.start || item.date > range.end) continue
      map.set(item.cat, (map.get(item.cat) || 0) + 1)
    }
    return map
  }
  const now = countIn(recent)
  const before = countIn(previous)
  let best = null
  for (const [cat, count] of now) {
    const last = before.get(cat) || 0
    if (count < 3) continue
    const delta = count - last
    if (!best || delta > best.delta) best = { cat, count, last, delta }
  }
  if (best && best.delta > 0) {
    const category = categoryOf(best.cat)
    const ratio = best.last === 0 ? null : (best.count / best.last).toFixed(1)
    return {
      title: `${category.name}${best.last === 0 ? '新增消费' : '高频增'}`,
      body: ratio
        ? `近 7 天${category.name}消费 ${best.count} 次，是上一个 7 天的 ${ratio} 倍`
        : `近 7 天${category.name}消费 ${best.count} 次，上期还没有这类支出`,
      cat: best.cat,
    }
  }
  const todayExpense = round2(
    records.filter((item) => item.kind === 'expense' && item.date === TODAY).reduce((acc, item) => acc + item.amount, 0),
  )
  return {
    title: '消费节奏平稳',
    body: `近 7 天没有明显的消费波动，今天支出 ¥${money(todayExpense)}，继续保持`,
    cat: 'daily',
  }
}

// 本地问答：基于账目数据回答常见问题
const QUESTION_ALIASES = {
  吃饭: 'food',
  外卖: 'food',
  餐饮: 'food',
  打车: 'transport',
  地铁: 'transport',
  公交: 'transport',
  房租: 'utility',
  水电: 'utility',
  咖啡: 'snack',
  奶茶: 'snack',
  水果: 'fruit',
  工资: 'living',
  转入: 'transferIn',
}

// 本地规则问答只认四个时间范围：本月、上个月、今天、昨天。
// 其它周期（去年、上周、某年某月）必须明说「不支持」，绝不能静默按本月回答。
const UNSUPPORTED_PERIOD = /(?:去年|前年|明年|上个季度|上季度|本季度|上个礼拜|上星期|上周|本周|这周|20\d{2}\s*年|\d{4}-\d{1,2})/

export const answerQuestion = (records, question) => {
  const text = String(question || '').trim()
  if (!text) return '想问点什么？比如「这个月花了多少」「上个月正餐花了多少」。'

  if (/上上个月/.test(text) || UNSUPPORTED_PERIOD.test(text)) {
    return '本地规则问答只支持「本月 / 上个月 / 今天 / 昨天」。要查更早或更细的账，在设置里填上 DeepSeek API Key，用 AI 模式问我。'
  }

  const lastMonth = /上个月|上月/.test(text)
  const yesterday = /昨天|昨日/.test(text)
  const isToday = !yesterday && /今天|今日/.test(text)
  const byDay = yesterday || isToday
  const dayValue = yesterday ? addDays(TODAY, -1) : TODAY
  const monthPeriod = lastMonth ? periodOf('month', addMonths(TODAY, -1)) : periodOf('month', TODAY)

  const scoped = byDay ? records.filter((item) => item.date === dayValue) : inPeriod(records, monthPeriod)
  const scopeLabel = byDay ? mdLabel(dayValue) : monthPeriod.shortLabel.replace('年', ' 年 ').replace('月', ' 月')
  const expense = byType(scoped, 'expense')
  const income = byType(scoped, 'income')

  const aliasKey = Object.keys(QUESTION_ALIASES).find((key) => text.includes(key))
  const hitCategory =
    CATEGORIES.find((item) => text.includes(item.name)) ||
    (aliasKey ? CATEGORY_MAP[QUESTION_ALIASES[aliasKey]] : null)

  if (hitCategory) {
    const list = scoped.filter((item) => item.cat === hitCategory.id)
    if (list.length === 0) return `${scopeLabel}还没有「${hitCategory.name}」的记录。`
    return `${scopeLabel}「${hitCategory.name}」共 ${list.length} 笔，合计 ¥${money(sum(list))}，占同期支出的 ${formatPercent(
      percentOf(sum(list), sum(expense)),
    )}。`
  }

  if (/收入|进账/.test(text)) {
    return `${scopeLabel}收入 ¥${money(sum(income))}，共 ${income.length} 笔，最多的一笔是 ¥${money(
      Math.max(...income.map((item) => item.amount), 0),
    )}。`
  }

  if (/最多|最高|第一|最大/.test(text)) {
    const cats = categoryTotals(expense)
    if (cats.length === 0) return `${scopeLabel}还没有支出记录。`
    const top = cats[0]
    return `${scopeLabel}花得最多的是「${categoryOf(top.id).name}」，¥${money(top.amount)}，共 ${top.count} 笔。`
  }

  if (/日均|平均/.test(text)) {
    if (byDay) return `${scopeLabel}只有一天，算不出日均；换个问法，比如「这个月日均支出」。`
    return `${scopeLabel}日均支出 ¥${money(round2(sum(expense) / elapsedDivisor(monthPeriod)))}（按 ${elapsedDivisor(
      monthPeriod,
    )} 天算）。`
  }

  return `${scopeLabel}支出 ¥${money(sum(expense))}，收入 ¥${money(sum(income))}，结余 ¥${money(
    round2(sum(income) - sum(expense)),
  )}。想细看某个分类可以直接问我，比如「零食花了多少」。`
}

export const SUGGESTED_QUESTIONS = ['这个月花了多少', '正餐花了多少', '支出最多的是哪个分类', '日均支出是多少']

export { pad }
