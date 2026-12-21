import { CATEGORIES, categoryOf, categoryTotals, groupByDay, money, periodOf, inPeriod, sum, byType } from './data.js'
import { apiUrl } from './endpoints.js'
import { isNative, nativeChat } from './native.js'
import { readKey, saveKey, providerConfig, PROVIDERS } from './providers.js'

// 兼容旧调用方：不传服务商时指 DeepSeek。新代码请直接从 providers.js 读取。
export const KEY_STORAGE = 'ledger.deepseek.key'
export { readKey, saveKey }

const pad2 = (value) => String(value).padStart(2, '0')

const money2 = (value) => {
  const rounded = Math.round(value * 100) / 100
  return rounded.toFixed(2)
}

/**
 * 把全部账目压成模型能读的纯文本：先给本月摘要/各月合计，再按月给分类汇总，最后逐条列明细。
 * 目前演示数据 ~800 条、约 1.5 万 token，deepseek-chat 的 64k 上下文放得下；
 * 真正记账几千条以上时再改成按月分片查询。
 */
export const buildDataset = (records, today) => {
  const monthKey = today.slice(0, 7)
  const monthOf = new Map()

  records.forEach((item) => {
    const key = item.date.slice(0, 7)
    if (!monthOf.has(key)) monthOf.set(key, [])
    monthOf.get(key).push(item)
  })

  const keys = [...monthOf.keys()].sort().reverse()
  const lines = []

  lines.push(`# 账本数据（只读，由本地账本导出）`)
  lines.push(`今天：${today}`)
  lines.push(`记录总数：${records.length} 条；记账范围：${keys.length ? `${keys[keys.length - 1]} ~ ${keys[0]}` : '暂无'}`)
  lines.push(
    `分类：${CATEGORIES.map((item) => `${item.name}(${item.type === 'income' ? '收入' : '支出'})`).join('、')}`,
  )
  lines.push('金额单位：元；记录格式：日期 时间 收支 分类 金额 备注。')

  const month = periodOf('month', today)
  const monthRows = inPeriod(records, month)
  const monthExpense = sum(byType(monthRows, 'expense'))
  const monthIncome = sum(byType(monthRows, 'income'))
  const monthDays = Number(today.slice(8, 10))
  lines.push('')
  lines.push(
    `## 本月摘要（${today.slice(0, 7)}）支出 ¥${money2(monthExpense)} / ${byType(monthRows, 'expense').length} 笔；` +
      `收入 ¥${money2(monthIncome)} / ${byType(monthRows, 'income').length} 笔；` +
      `结余 ¥${money2(monthIncome - monthExpense)}；日均支出 ¥${money2(monthDays ? monthExpense / monthDays : 0)}`,
  )

  const totals = keys
    .map((key) => {
      const rows = monthOf.get(key)
      const expense = sum(byType(rows, 'expense'))
      const income = sum(byType(rows, 'income'))
      return `${key} 支出 ¥${money2(expense)}(${byType(rows, 'expense').length} 笔) 收入 ¥${money2(income)}(${byType(rows, 'income').length} 笔)`
    })
    .join('；')
  lines.push(`## 各月合计：${totals || '暂无'}`)

  // 每月分类汇总（收支分开，与统计页饼图同源：byType + categoryTotals），按月从早到晚
  ;[...keys].reverse().forEach((key) => {
    const rows = monthOf.get(key)
    ;[
      ['expense', '支出'],
      ['income', '收入'],
    ].forEach(([type, label]) => {
      const cats = categoryTotals(byType(rows, type))
      if (!cats.length) return
      const body = cats.map((entry) => `${categoryOf(entry.id).name} ¥${money2(entry.amount)}（${entry.count} 笔）`).join('；')
      lines.push(`## ${key} 分类（${label}）：${body}`)
    })
  })

  keys.forEach((key) => {
    const rows = monthOf.get(key).slice().sort((a, b) => (a.date === b.date ? b.time.localeCompare(a.time) : b.date.localeCompare(a.date)))
    lines.push('')
    lines.push(`## ${key}${key === monthKey ? '（本月）' : ''}`)
    rows.forEach((item) => {
      const note = item.note && item.note !== categoryOf(item.cat).name ? ` ${item.note}` : ''
      lines.push(`${item.date.slice(5)} ${item.time} ${item.kind === 'income' ? '收入' : '支出'} ${categoryOf(item.cat).name} ${money2(item.amount)}${note}`)
    })
  })

  return lines.join('\n')
}

export const buildSystemPrompt = (dataset) => `你是「One Ledger」里的记账助手，既能查账，也能直接改账本（你有工具权限）。

回答规则：
1. 只回答与这份账本、记账、消费习惯有关的问题；无关问题礼貌拒绝。
2. 数字必须来自数据；金额保留两位小数，带上「¥」。
3. 涉及金额汇总（按分类/按月/合计/占比/排行/日均）时，必须直接引用数据中给出的「本月摘要」「各月合计」「分类（支出/收入）」汇总数字，或工具返回的合计；不得自行逐条累加明细。数据没有给出的汇总，先调用 query_records 取合计再回答。
4. 回答简短、口语化，一般 2～4 句；需要列点就用「- 」开头的短列表。
5. 数据里没有的信息（比如预算、其他账户）就说「账本里没有这项数据」，不要猜。
6. 比较类问题请给出具体数字和差值，不要只说「多」或「少」。
7. 不要输出代码块，不要提「数据集」「上下文」这类词，像人一样说话。

改账规则（你能调用下面的函数，调用后账本会立刻变）：
8. 只有用户明确要求改账时才调用工具：说「记一笔/帮我记/加上」才 add_record，说「删掉/去掉/撤销」才删除，说「改成」才 update_record。用户只是在聊天或提问时，绝对不要动账本。
9. 金额和分类必须来自用户这句话；分类只能用上面「分类：」清单里的名字，不确定就先问用户是哪一类，不要自己凑近似名。
10. 删改具体某一笔之前，先用 query_records 拿到 id 和明细，再 delete_records / update_record，不要凭印象猜 id。
11. 用户没说日期时间，就用「今天」和当前时间，不要自己编别的日期。
12. 破坏性操作（wipe_month 清空某月、reset_demo_data 重置）只有用户明确说了才执行；执行前一句确认性的话即可，不要反复追问。
13. 工具执行完，用一句话汇报改了什么（金额、分类、日期），不要复述函数名和参数。

${dataset}`

const parseSseChunk = (buffer, onEvent) => {
  const lines = buffer.split('\n')
  const rest = lines.pop() || ''
  lines.forEach((line) => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) return
    const payload = trimmed.slice(5).trim()
    if (!payload) return
    try {
      onEvent(JSON.parse(payload))
    } catch (error) {
      /* 忽略解析不了的包 */
    }
  })
  return rest
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export const streamAnswer = async ({ messages, key, mock, signal, onDelta, tools, provider }) => {
  const active =
    provider && typeof provider === 'object'
      ? provider
      : providerConfig(typeof provider === 'string' && PROVIDERS[provider] ? provider : 'deepseek')

  // 安卓壳里没有 node 后端：直接用原生请求打所选服务商，再把全文拆成小块做打字机动画
  if (isNative() && !mock) {
    const { text, toolCalls } = await nativeChat({ messages, key, tools, provider: active })
    const chunks = text.match(/[\s\S]{1,3}/g) || []
    let shown = ''
    for (const chunk of chunks) {
      if (signal?.aborted) break
      shown += chunk
      onDelta(chunk, shown)
      await sleep(12)
    }
    return { text, toolCalls }
  }

  const headers = { 'Content-Type': 'application/json' }
  headers['x-api-provider'] = active.id
  if (key) headers['x-api-key'] = key
  if (active.id === 'custom') {
    headers['x-api-endpoint'] = active.endpoint
    headers['x-api-model'] = active.model
  }
  if (mock) headers['x-chat-mock'] = '1'

  const response = await fetch(apiUrl('/api/chat'), {
    method: 'POST',
    headers,
    body: JSON.stringify(tools && tools.length ? { messages, tools } : { messages }),
    signal,
  })

  if (!response.ok || !response.body) {
    let message = `请求失败（${response.status}）`
    try {
      const payload = await response.json()
      if (payload && payload.error) message = payload.error
    } catch (error) {
      /* 保持默认文案 */
    }
    throw new Error(message)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  let failure = ''
  const calls = []

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    buffer = parseSseChunk(buffer, (event) => {
      if (event.delta) {
        text += event.delta
        onDelta(event.delta, text)
      }
      if (Array.isArray(event.tool)) {
        event.tool.forEach((piece) => {
          const index = piece.index ?? 0
          if (!calls[index]) calls[index] = { id: '', name: '', args: '' }
          if (piece.id) calls[index].id = piece.id
          if (piece.name) calls[index].name = piece.name
          if (piece.args) calls[index].args += piece.args
        })
      }
      if (event.error) failure = event.error
    })
  }

  if (failure) throw new Error(failure)
  return { text, toolCalls: calls.filter((call) => call && call.name) }
}

export const groupLineCount = (records, monthKey) => groupByDay(records.filter((item) => item.date.startsWith(monthKey))).length

export { money }