import React, { useMemo, useState } from 'react'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, money } from './data.js'

const QUICK_FALLBACK = {
  expense: ['food', 'snack', 'daily', 'transport', 'other'],
  income: ['living', 'knowledge', 'transferIn'],
}

function categoriesFor(direction) {
  return direction === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
}

function idOf(cat) {
  return typeof cat === 'string' ? cat : cat?.id
}

/** 快捷分类：近 30 天用过的 Top 5 → 常用兜底 → 其余顺序补齐（总取 5 个） */
export function quickCategories(records, direction) {
  if (direction !== 'income' && direction !== 'expense') return []
  const list = categoriesFor(direction)
  const ids = list.map(idOf)
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const cutoffISO = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(
    cutoff.getDate(),
  ).padStart(2, '0')}`
  const counts = new Map()
  for (const record of records || []) {
    if (record.kind !== direction) continue
    if (String(record.date || '') < cutoffISO) continue
    if (!ids.includes(record.cat)) continue
    counts.set(record.cat, (counts.get(record.cat) || 0) + 1)
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, 5)
  for (const id of QUICK_FALLBACK[direction]) {
    if (ranked.length >= 5) break
    if (ids.includes(id) && !ranked.includes(id)) ranked.push(id)
  }
  for (const id of ids) {
    if (ranked.length >= 5) break
    if (!ranked.includes(id)) ranked.push(id)
  }
  return ranked
}

function initialDraft(entry) {
  const direction = entry?.direction === 'income' || entry?.direction === 'expense' ? entry.direction : ''
  const amount = Number(entry?.amount)
  return {
    direction,
    amount: entry?.amount != null && Number.isFinite(amount) ? String(entry.amount) : '',
    cat: '',
    openCats: false,
    error: '',
  }
}

function sourceLabel(source) {
  if (source === 'wechat') return '微信支付'
  if (source === 'alipay') return '支付宝'
  return '通知'
}

/**
 * 通知待确认弹窗。
 *
 * props:
 *  - entries: 待确认列表（来自 ledger.pending.v1）
 *  - records: 已有账目（用于快捷分类与疑似重复）
 *  - droppedCount: 因 200 条上限被丢弃的累计条数
 *  - onConfirm(id, { direction, amount, category }): 确认入账
 *  - onDiscard(id): 丢弃（进最近删除）
 *  - onDraftChange(id, patch): 修改方向/金额时回写 store，重算疑似重复
 *  - onClose(): 全部稍后
 */
export default function NotificationReview({
  entries = [],
  records = [],
  droppedCount = 0,
  onConfirm,
  onDiscard,
  onDraftChange,
  onClose,
}) {
  const [drafts, setDrafts] = useState(() => {
    const map = {}
    for (const entry of entries) map[entry.id] = initialDraft(entry)
    return map
  })

  const suspected = useMemo(() => entries.filter((entry) => entry.suspectedDuplicate), [entries])
  const normal = useMemo(() => entries.filter((entry) => !entry.suspectedDuplicate), [entries])

  const draftOf = (entry) => drafts[entry.id] || initialDraft(entry)

  const patchDraft = (entry, patch) => {
    setDrafts((all) => ({
      ...all,
      [entry.id]: { ...(all[entry.id] || initialDraft(entry)), ...patch },
    }))
  }

  const chooseDirection = (entry, direction) => {
    const current = draftOf(entry)
    const keep = categoriesFor(direction).some((cat) => idOf(cat) === current.cat)
    patchDraft(entry, { direction, cat: keep ? current.cat : '', openCats: false, error: '' })
    onDraftChange?.(entry.id, { direction })
  }

  const changeAmount = (entry, value) => {
    patchDraft(entry, { amount: value, error: '' })
    const amount = Number(value)
    const valid = value.trim() !== '' && Number.isFinite(amount) && amount > 0
    onDraftChange?.(entry.id, { amount: valid ? amount : null })
  }

  const pickCategory = (entry, id) => patchDraft(entry, { cat: id, error: '' })

  const submit = (entry) => {
    const draft = draftOf(entry)
    if (draft.direction !== 'expense' && draft.direction !== 'income') {
      patchDraft(entry, { error: '先选择方向（支出/收入）' })
      return
    }
    const amount = Number(draft.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      patchDraft(entry, { error: '先修正金额（需为大于 0 的数字）' })
      return
    }
    if (!draft.cat) {
      patchDraft(entry, { error: '先选个分类' })
      return
    }
    onConfirm?.(entry.id, { direction: draft.direction, amount, category: draft.cat })
  }

  const renderRow = (entry) => {
    const draft = draftOf(entry)
    const dir = draft.direction
    const amountValue = Number(draft.amount)
    const amountOk = draft.amount.trim() !== '' && Number.isFinite(amountValue) && amountValue > 0
    const list = categoriesFor(dir || 'expense')
    const quick = quickCategories(records, dir)
    const more = dir ? list.map(idOf).filter((id) => !quick.includes(id)) : []
    const nameOf = (id) => list.find((cat) => idOf(cat) === id)?.name || id
    const dateTime = entry.date ? `${entry.date} ${entry.timeText || ''}`.trim() : '时间未知'

    return (
      <li key={entry.id} className={`notify-item${entry.suspectedDuplicate ? ' is-suspected' : ''}`}>
        <div className="notify-item__head">
          <span className={`notify-item__amount notify-item__amount--${dir || 'unknown'}`}>
            {dir === 'income' ? '+' : dir === 'expense' ? '−' : ''}¥{amountOk ? money(amountValue) : '—'}
          </span>
          <span className="notify-item__meta">
            <em>{sourceLabel(entry.source)}</em>
            {entry.merchant ? <strong>{entry.merchant}</strong> : null}
          </span>
          {entry.suspectedDuplicate ? <span className="notify-item__flag">疑似重复</span> : null}
        </div>

        <div className="notify-item__sub">
          <span>{dateTime}</span>
          {!dir ? <span className="notify-item__warn">方向待选</span> : null}
        </div>

        <div className="notify-item__controls">
          <div className="notify-seg" role="group" aria-label="方向">
            <button
              type="button"
              className={`notify-seg__btn${dir === 'expense' ? ' is-active' : ''}`}
              aria-pressed={dir === 'expense'}
              onClick={() => chooseDirection(entry, 'expense')}
            >
              支出
            </button>
            <button
              type="button"
              className={`notify-seg__btn${dir === 'income' ? ' is-active' : ''}`}
              aria-pressed={dir === 'income'}
              onClick={() => chooseDirection(entry, 'income')}
            >
              收入
            </button>
          </div>
          <label className="notify-item__amount-field">
            <span>金额</span>
            <input
              type="text"
              inputMode="decimal"
              value={draft.amount}
              aria-label="金额"
              onChange={(event) => changeAmount(entry, event.target.value)}
            />
          </label>
        </div>

        {dir ? (
          <div className="notify-chips" role="group" aria-label="分类">
            {quick.map((id) => (
              <button
                key={id}
                type="button"
                className={`notify-chip${draft.cat === id ? ' is-active' : ''}`}
                aria-pressed={draft.cat === id}
                onClick={() => pickCategory(entry, id)}
              >
                {nameOf(id)}
              </button>
            ))}
            {draft.openCats
              ? more.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`notify-chip${draft.cat === id ? ' is-active' : ''}`}
                    aria-pressed={draft.cat === id}
                    onClick={() => pickCategory(entry, id)}
                  >
                    {nameOf(id)}
                  </button>
                ))
              : null}
            {more.length ? (
              <button
                type="button"
                className="notify-chip notify-chip--more"
                onClick={() => patchDraft(entry, { openCats: !draft.openCats })}
              >
                {draft.openCats ? '收起' : '更多'}
              </button>
            ) : null}
          </div>
        ) : null}

        {draft.error ? (
          <p className="notify-item__error" role="alert">
            {draft.error}
          </p>
        ) : null}

        <div className="notify-item__actions">
          <button type="button" className="dialog__ghost notify-item__discard" onClick={() => onDiscard?.(entry.id)}>
            丢弃
          </button>
          <button
            type="button"
            className="dialog__btn dialog__btn--primary notify-item__confirm"
            onClick={() => submit(entry)}
          >
            录入
          </button>
        </div>

        <details className="notify-item__raw">
          <summary>查看原文</summary>
          <pre>{entry.rawText || entry.text || ''}</pre>
        </details>
      </li>
    )
  }

  return (
    <div className="overlay overlay--center notify-review__overlay" role="presentation">
      <div className="dialog dialog--wide notify-review" role="dialog" aria-modal="true" aria-label="通知待确认">
        <div className="notify-review__head">
          <div>
            <p className="notify-review__tag">自动记账</p>
            <h2 className="dialog__title">通知待确认</h2>
            <p className="dialog__hint">
              共 {entries.length} 条待确认：核对金额和分类后录入；不用入账的直接丢弃，丢弃后 7 天内可在设置 → 自动记账里找回。
            </p>
          </div>
        </div>

        {droppedCount > 0 ? (
          <p className="notify-review__dropped">
            待确认最多保留 200 条，已有 {droppedCount} 条更早的通知因超出上限被丢弃。
          </p>
        ) : null}

        <div className="notify-review__list">
          {suspected.length ? (
            <>
              <h3 className="notify-review__group">疑似订单（同分钟同金额，请核对后再录入）</h3>
              <ul className="notify-review__group-list">{suspected.map(renderRow)}</ul>
            </>
          ) : null}
          {normal.length ? (
            <>
              {suspected.length ? <h3 className="notify-review__group">待确认</h3> : null}
              <ul className="notify-review__group-list">{normal.map(renderRow)}</ul>
            </>
          ) : null}
          {entries.length === 0 ? <p className="settings-hint">没有待确认的通知。</p> : null}
        </div>

        <div className="notify-review__foot">
          <button type="button" className="dialog__ghost notify-review__later" onClick={() => onClose?.()}>
            全部稍后
          </button>
        </div>
      </div>
    </div>
  )
}
