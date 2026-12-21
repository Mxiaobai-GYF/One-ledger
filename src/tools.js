import { CATEGORIES, CATEGORY_MAP, buildDemoRecords, money, sum } from './data.js'

/**
 * 给模型用的工具定义。数组直接塞进 /api/chat 的 tools 字段。
 * 只描述「能做什么」，具体校验在 runTool 里做。
 */
export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'add_record',
      description: '新增一笔账。用户说「记一笔」「帮我记上」时调用。金额必须来自用户的话，不要自己编。',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['expense', 'income'], description: '支出或收入，默认支出' },
          amount: { type: 'number', description: '金额，单位元，正数' },
          category: { type: 'string', description: '分类名，必须是账本里已有的分类，比如 正餐/零食/交通/日用/生活费' },
          date: { type: 'string', description: '日期 YYYY-MM-DD，用户没说就不填' },
          time: { type: 'string', description: '时间 HH:mm，用户没说就不填' },
          note: { type: 'string', description: '备注，用户提到的细节，比如 奶茶、公司聚餐' },
        },
        required: ['amount', 'category'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_record',
      description: '修改一笔已有账目。需要先用 query_records 拿到 id。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '账目 id' },
          amount: { type: 'number' },
          category: { type: 'string', description: '新的分类名' },
          type: { type: 'string', enum: ['expense', 'income'] },
          date: { type: 'string' },
          time: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_records',
      description: '按 id 删除账目，可以一次删多条。用户说「删掉那笔」时用。',
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: '要删除的账目 id 列表' },
        },
        required: ['ids'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_recent',
      description: '删除最近记的 N 笔账（默认 1 笔），用户说「删掉刚才那笔」「撤销最后一笔」时用。',
      parameters: {
        type: 'object',
        properties: {
          count: { type: 'integer', description: '删几笔，默认 1' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_records',
      description:
        '查询账目明细，返回带 id 的记录列表。要删改具体某一笔、或用户问细节时先用它。合计为全部命中记录的合计；记录只返回前 limit 条（默认 30，最大 100）。',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: '起始日期 YYYY-MM-DD，含' },
          to: { type: 'string', description: '结束日期 YYYY-MM-DD，含' },
          type: { type: 'string', enum: ['expense', 'income'] },
          category: { type: 'string', description: '分类名' },
          keyword: { type: 'string', description: '备注关键词' },
          limit: { type: 'integer', description: '最多返回多少条，默认 30，上限 100' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'wipe_month',
      description: '清空某个月的全部账单。破坏性操作，只有用户明确说要清空某月时才调用。',
      parameters: {
        type: 'object',
        properties: {
          month: { type: 'string', description: '月份 YYYY-MM' },
        },
        required: ['month'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reset_demo_data',
      description: '把账本重置成演示数据（会丢掉所有真实记录）。只有用户明确要求重置时才调用。',
      parameters: { type: 'object', properties: {} },
    },
  },
]

const ALIASES = {
  吃饭: 'food',
  外卖: 'food',
  餐饮: 'food',
  打车: 'transport',
  地铁: 'transport',
  公交: 'transport',
  咖啡: 'snack',
  奶茶: 'snack',
  房租: 'utility',
  水电: 'utility',
  工资: 'living',
}

// 只认「精确分类名 / 分类 id / 别名」三种，模糊近似一律不猜：
// 记账写错分类比报错更麻烦，宁可让模型回头问用户。
const resolveCategory = (input) => {
  if (!input) return null
  const name = String(input).trim()
  const byName = CATEGORIES.find((item) => item.name === name)
  if (byName) return byName
  const byId = CATEGORY_MAP[name]
  if (byId) return byId
  const byAlias = ALIASES[name]
  if (byAlias) return CATEGORY_MAP[byAlias]
  return null
}

// 失败时给模型一点线索：哪几个分类名字像，但不替它做决定
const categoryHint = (input) => {
  const name = String(input || '').trim()
  if (!name) return ''
  const near = CATEGORIES.filter((item) => name.includes(item.name) || item.name.includes(name)).map((item) => item.name)
  return near.length ? `；最接近的是「${near.join('、')}」，请确认后用确切分类名` : ''
}

const isRealDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

const isRealTime = (value) => {
  if (!/^\d{2}:\d{2}$/.test(value)) return false
  const [hour, minute] = value.split(':').map(Number)
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

const pad2 = (value) => String(value).padStart(2, '0')

const todayOf = () => {
  const now = new Date()
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

const timeOf = () => {
  const now = new Date()
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
}

const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

const sortKey = (item) => `${item.date} ${item.time}`

const describe = (item) =>
  `${item.date.slice(5)} ${item.kind === 'income' ? '收入' : '支出'} ${
    (CATEGORY_MAP[item.cat] || {}).name || item.cat
  } ¥${money(item.amount)}${item.note ? ` ${item.note}` : ''}`

/**
 * 执行一次工具调用。纯函数：不碰 React 状态，返回新的 records 数组。
 * @returns {{ ok: boolean, records: any[], reply: string, summary?: string }}
 */
export const runTool = (name, args, records) => {
  const fail = (reply) => ({ ok: false, records, reply })

  try {
    if (name === 'add_record') {
      const amount = Number(args.amount)
      if (!Number.isFinite(amount) || amount <= 0) return fail('金额不合法，add_record 失败')
      const cat = resolveCategory(args.category)
      if (!cat) return fail(`没有「${args.category}」这个分类${categoryHint(args.category)}，add_record 失败`)
      const rawDate = String(args.date || '').trim()
      if (rawDate && !isRealDate(rawDate)) {
        return fail(`日期「${rawDate}」不合法：需要 YYYY-MM-DD 且日历上真实存在（如 2026-02-31 不存在），add_record 失败`)
      }
      const rawTime = String(args.time || '').trim()
      if (rawTime && !isRealTime(rawTime)) {
        return fail(`时间「${rawTime}」不合法：需要 HH:mm（00:00–23:59），add_record 失败`)
      }
      const type = args.type === 'income' ? 'income' : 'expense'
      const record = {
        id: newId(),
        date: rawDate || todayOf(),
        time: rawTime || timeOf(),
        cat: cat.id,
        note: String(args.note || '').trim(),
        amount: Math.round(amount * 100) / 100,
        kind: type,
        source: 'ai',
      }
      const next = [record, ...records]
      return {
        ok: true,
        records: next,
        reply: `已新增：${describe(record)}（id ${record.id}）`,
        summary: `已记一笔：${describe(record)}`,
      }
    }

    if (name === 'update_record') {
      const target = records.find((item) => item.id === args.id)
      if (!target) return fail(`找不到 id 为 ${args.id} 的账目`)
      const patch = { ...target }
      if (args.amount !== undefined) {
        const amount = Number(args.amount)
        if (!Number.isFinite(amount) || amount <= 0) return fail('金额不合法')
        patch.amount = Math.round(amount * 100) / 100
      }
      if (args.category) {
        const cat = resolveCategory(args.category)
        if (!cat) return fail(`没有「${args.category}」这个分类${categoryHint(args.category)}`)
        patch.cat = cat.id
      }
      if (args.type) patch.kind = args.type === 'income' ? 'income' : 'expense'
      const rawDate = String(args.date ?? '').trim()
      if (rawDate) {
        if (!isRealDate(rawDate)) return fail(`日期「${rawDate}」不合法：需要 YYYY-MM-DD 且日历上真实存在`)
        patch.date = rawDate
      }
      const rawTime = String(args.time ?? '').trim()
      if (rawTime) {
        if (!isRealTime(rawTime)) return fail(`时间「${rawTime}」不合法：需要 HH:mm（00:00–23:59）`)
        patch.time = rawTime
      }
      if (args.note !== undefined) patch.note = String(args.note).trim()
      const next = records.map((item) => (item.id === target.id ? patch : item))
      return {
        ok: true,
        records: next,
        reply: `已修改：${describe(patch)}`,
        summary: `已修改：${describe(patch)}`,
      }
    }

    if (name === 'delete_records') {
      const ids = Array.isArray(args.ids) ? args.ids : [args.ids].filter(Boolean)
      const hit = records.filter((item) => ids.includes(item.id))
      if (hit.length === 0) return fail('没有匹配到要删除的账目')
      const next = records.filter((item) => !ids.includes(item.id))
      const text = hit.map(describe).join('；')
      return {
        ok: true,
        records: next,
        reply: `已删除 ${hit.length} 笔：${text}`,
        summary: `已删除 ${hit.length} 笔：${text}`,
      }
    }

    if (name === 'delete_recent') {
      const count = Math.max(1, Math.min(20, Number(args.count) || 1))
      const sorted = [...records].sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1))
      const hit = sorted.slice(0, count)
      if (hit.length === 0) return fail('账本里没有记录')
      const ids = new Set(hit.map((item) => item.id))
      const next = records.filter((item) => !ids.has(item.id))
      const text = hit.map(describe).join('；')
      return {
        ok: true,
        records: next,
        reply: `已删除最近 ${hit.length} 笔：${text}`,
        summary: `已删除最近 ${hit.length} 笔：${text}`,
      }
    }

    if (name === 'query_records') {
      const cat = args.category ? resolveCategory(args.category) : null
      if (args.category && !cat) return fail(`没有「${args.category}」这个分类${categoryHint(args.category)}`)
      const limit = Math.max(1, Math.min(100, Number(args.limit) || 30))
      const rows = records
        .filter((item) => {
          if (args.type && item.kind !== args.type) return false
          if (cat && item.cat !== cat.id) return false
          if (args.from && item.date < args.from) return false
          if (args.to && item.date > args.to) return false
          if (args.keyword && !String(item.note || '').includes(args.keyword)) return false
          return true
        })
        .sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1))

      const shown = rows.slice(0, limit)
      return {
        ok: true,
        records,
        reply: JSON.stringify({
          命中: rows.length,
          返回: shown.length,
          合计: Math.round(sum(rows) * 100) / 100,
          记录: shown.map((item) => ({
            id: item.id,
            date: item.date,
            time: item.time,
            type: item.kind === 'income' ? '收入' : '支出',
            category: (CATEGORY_MAP[item.cat] || {}).name || item.cat,
            amount: item.amount,
            note: item.note,
          })),
        }),
        summary: `查询到 ${rows.length} 条记录`,
      }
    }

    if (name === 'wipe_month') {
      const month = String(args.month || '').slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(month)) return fail('月份格式应为 YYYY-MM')
      const hit = records.filter((item) => item.date.startsWith(month))
      if (hit.length === 0) return fail(`${month} 没有记录`)
      const next = records.filter((item) => !item.date.startsWith(month))
      return {
        ok: true,
        records: next,
        reply: `已清空 ${month}，删除 ${hit.length} 笔，合计 ¥${money(sum(hit))}`,
        summary: `已清空 ${month}：${hit.length} 笔`,
      }
    }

    if (name === 'reset_demo_data') {
      const next = buildDemoRecords()
      return {
        ok: true,
        records: next,
        reply: `已重置为演示数据，共 ${next.length} 条`,
        summary: `已重置演示数据：${next.length} 条`,
      }
    }
  } catch (error) {
    return fail(`工具执行出错：${error.message}`)
  }

  return fail(`未知工具 ${name}`)
}

