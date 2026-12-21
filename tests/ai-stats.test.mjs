// 热修 H1 回归测试：AI 汇总口径（数据包分类汇总 / system prompt 规则 / query_records 合计）
// 运行：node --test tests/ai-stats.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDemoRecords, byType, categoryTotals, categoryOf } from '../src/data.js'
import { buildDataset, buildSystemPrompt } from '../src/api.js'
import { runTool, TOOLS } from '../src/tools.js'

const TODAY = '2026-12-21'

test('buildDataset 含每月分类汇总，本月正餐为 ¥332.90（31 笔），且与 categoryTotals 同源', () => {
  const records = buildDemoRecords()
  const text = buildDataset(records, TODAY)
  const lines = text.split('\n')

  // 本月（2026-12）正餐行
  const decExpense = lines.find((line) => line.startsWith('## 2026-12 分类（支出）：'))
  assert.ok(decExpense, '缺少 2026-12 支出分类汇总行')
  assert.match(decExpense, /正餐 ¥332\.90（31 笔）/)

  // 同一行内分类按金额从大到小排序
  const parts = decExpense.replace(/^## 2026-12 分类（支出）：/, '').split('；')
  const amounts = parts.map((part) => Number(part.match(/¥([\d.]+)（\d+ 笔）$/)[1]))
  assert.deepEqual(amounts, [...amounts].sort((a, b) => b - a), '分类未按金额降序')

  // 收支分开：收入行存在且不含支出分类
  const decIncome = lines.find((line) => line.startsWith('## 2026-12 分类（收入）：'))
  assert.ok(decIncome, '缺少 2026-12 收入分类汇总行')
  assert.match(decIncome, /生活费 ¥1200\.00（1 笔）/)
  assert.doesNotMatch(decIncome, /正餐/)
  assert.doesNotMatch(decExpense, /生活费/)

  // 逐月核对：每个出现过的月份都有两条汇总行，且数字与 categoryTotals/byType 完全一致
  const months = [...new Set(records.map((item) => item.date.slice(0, 7)))].sort()
  for (const key of months) {
    const rows = records.filter((item) => item.date.startsWith(key))
    for (const [type, label] of [['expense', '支出'], ['income', '收入']]) {
      const totals = categoryTotals(byType(rows, type))
      const line = lines.find((item) => item.startsWith(`## ${key} 分类（${label}）：`))
      if (totals.length === 0) {
        assert.equal(line, undefined, `${key} ${label} 无数据不应输出汇总行`)
        continue
      }
      const expected = totals
        .map((entry) => `${categoryOf(entry.id).name} ¥${entry.amount.toFixed(2)}（${entry.count} 笔）`)
        .join('；')
      assert.equal(line, `## ${key} 分类（${label}）：${expected}`, `${key} ${label} 汇总与 categoryTotals 不一致`)
    }
  }

  // 原有内容保持不变
  assert.match(text, /## 本月摘要（2026-12）支出 ¥733\.74 \/ 68 笔；收入 ¥1412\.39 \/ 3 笔；/)
  assert.match(text, /## 各月合计：/)
  assert.ok(text.includes('## 2026-12（本月）'), '月度明细段应保留')
})

test('query_records 合计为全部命中的合计，记录只返回前 limit 条', () => {
  const records = buildDemoRecords()

  const def = runTool('query_records', { category: '正餐', from: '2026-12-01', to: '2026-12-31', type: 'expense' }, records)
  assert.equal(def.ok, true)
  const defReply = JSON.parse(def.reply)
  assert.equal(defReply.命中, 31)
  assert.equal(defReply.返回, 30)
  assert.equal(defReply.合计, 332.9)
  assert.equal(defReply.记录.length, 30)

  const all = runTool('query_records', { category: '正餐', from: '2026-12-01', to: '2026-12-31', type: 'expense', limit: 100 }, records)
  const allReply = JSON.parse(all.reply)
  assert.equal(allReply.命中, 31)
  assert.equal(allReply.返回, 31)
  assert.equal(allReply.合计, 332.9)
  assert.equal(allReply.记录.length, 31)

  const few = runTool('query_records', { category: '正餐', from: '2026-12-01', to: '2026-12-31', type: 'expense', limit: 5 }, records)
  const fewReply = JSON.parse(few.reply)
  assert.equal(fewReply.命中, 31)
  assert.equal(fewReply.返回, 5)
  assert.equal(fewReply.合计, 332.9)

  // 工具描述写明口径
  const desc = TOOLS.find((tool) => tool.function.name === 'query_records').function.description
  assert.match(desc, /合计为全部命中/)
  assert.match(desc, /默认 30，最大 100/)
})

test('buildSystemPrompt 含汇总规则：只引用汇总数字或工具合计，不得自行逐条累加', () => {
  const prompt = buildSystemPrompt(buildDataset(buildDemoRecords(), TODAY))
  assert.match(prompt, /不得自行逐条累加明细/)
  assert.match(prompt, /先调用 query_records 取合计/)
  assert.match(prompt, /本月摘要/)
  assert.match(prompt, /各月合计/)
  assert.match(prompt, /分类（支出\/收入）/)
  // 与旧规则「涉及汇总要自己算准」不应同时出现
  assert.doesNotMatch(prompt, /涉及汇总要自己算准/)
  // 原有改账规则仍在
  assert.match(prompt, /只有用户明确要求改账时才调用工具/)
  assert.match(prompt, /wipe_month 清空某月、reset_demo_data 重置/)
})
