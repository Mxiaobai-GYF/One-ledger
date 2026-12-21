/**
 * 通知自动记账：待确认 / 最近删除 / 查看时间等本地容器。
 *
 * 所有容器都用 localStorage 的 `ledger.` 前缀键，不改动账本键与数据格式：
 *   ledger.pending.v1            待确认数组（上限 200，超了丢最旧）
 *   ledger.recentlyDeleted.v1    最近删除数组（上限 200，保留 7 天）
 *   ledger.notify.lastViewAt.v1  上次查看待确认的时间戳（判断「有新通知才自动弹」）
 *   ledger.notify.dropped.v1     因 200 条上限被丢弃的累计条数
 *
 * 存储通过参数注入，node --test 里用内存实现即可直接测。
 */

import {
  formatLocalDate,
  formatLocalMinute,
  formatLocalTime,
  isDuplicatePush,
  isSameMinuteSameAmount,
  parseNotification,
  round2,
} from './notificationParser.js'

export const PENDING_KEY = 'ledger.pending.v1'
export const TRASH_KEY = 'ledger.recentlyDeleted.v1'
export const LAST_VIEW_KEY = 'ledger.notify.lastViewAt.v1'
export const DROPPED_KEY = 'ledger.notify.dropped.v1'

export const QUEUE_LIMIT = 200
export const RECENT_DAYS = 7
export const RECENT_MS = RECENT_DAYS * 24 * 60 * 60 * 1000

const defaultStorage = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch (error) {
    return null
  }
}

function readJson(storage, key, fallback) {
  if (!storage) return fallback
  try {
    const raw = storage.getItem(key)
    if (!raw) return fallback
    const value = JSON.parse(raw)
    return value == null ? fallback : value
  } catch (error) {
    return fallback
  }
}

function writeJson(storage, key, value) {
  if (!storage) return
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch (error) {
    /* 存储不可用时退化为内存态，不打断记账 */
  }
}

const readList = (storage, key) => {
  const list = readJson(storage, key, [])
  return Array.isArray(list) ? list : []
}

const readCount = (storage, key) => {
  const value = Number(readJson(storage, key, 0))
  return Number.isFinite(value) && value > 0 ? value : 0
}

/** 录音条目对应的本地分钟（与通知条目的 minute 同格式） */
export function recordMinute(record) {
  const date = String(record?.date || '')
  const time = String(record?.time || '').slice(0, 5)
  if (!date) return ''
  return `${date} ${time || '00:00'}`
}

/** 按当前待确认 + 已有账目重算「疑似重复」：同分钟同金额的任意两条都标 */
export function markSuspected(list, records = []) {
  const recordMinutes = []
  for (const r of records || []) {
    const minute = recordMinute(r)
    const cents = Math.round(Number(r?.amount) * 100)
    if (minute && Number.isFinite(cents)) recordMinutes.push({ minute, cents })
  }
  return list.map((item) => {
    const cents = Math.round(Number(item.amount) * 100)
    const matchPending = list.some((other) => other.id !== item.id && isSameMinuteSameAmount(item, other))
    const matchRecord = recordMinutes.some((r) => r.minute === item.minute && r.cents === cents)
    return { ...item, suspectedDuplicate: Boolean(matchPending || matchRecord) }
  })
}

export function createNotifyStore(storage = defaultStorage()) {
  const getPending = () => readList(storage, PENDING_KEY)
  const setPending = (list) => writeJson(storage, PENDING_KEY, list)
  const getTrash = () => readList(storage, TRASH_KEY)
  const setTrash = (list) => writeJson(storage, TRASH_KEY, list)
  const getLastViewAt = () => readCount(storage, LAST_VIEW_KEY)
  const setLastViewAt = (time) => writeJson(storage, LAST_VIEW_KEY, Number(time) || 0)
  const getDroppedCount = () => readCount(storage, DROPPED_KEY)

  /** 清掉超过 7 天的最近删除条目 */
  const pruneTrash = (now = Date.now()) => {
    const list = getTrash()
    const kept = list.filter((item) => now - (Number(item.deletedAt) || now) <= RECENT_MS)
    if (kept.length !== list.length) setTrash(kept)
    return kept
  }

  /**
   * 把原生队列里 drain 出来的原始通知并入待确认容器。
   * - 解析失败/非白名单：丢弃（不计数进 dropped，dropped 只记 200 条上限挤掉的）
   * - 重复推送（容器内已有 + 同批）：丢后者
   * - 超过 200：按时间丢最旧的，并累计 dropped 计数
   * - 重算疑似重复
   */
  const ingest = (rawItems, records = [], now = Date.now()) => {
    const list = rawItems?.items && Array.isArray(rawItems.items) ? rawItems.items : Array.isArray(rawItems) ? rawItems : []
    let pending = getPending()
    let added = 0
    let duplicates = 0
    let filtered = 0
    let index = 0
    for (const raw of list) {
      const parsed = parseNotification(raw, now)
      index += 1
      if (!parsed) {
        filtered += 1
        continue
      }
      const entry = {
        id: parsed.id,
        amount: parsed.amount,
        direction: parsed.direction,
        source: parsed.source,
        merchant: parsed.merchant,
        title: parsed.title,
        text: parsed.text,
        rawText: parsed.rawText,
        time: parsed.time,
        date: parsed.date,
        timeText: parsed.timeText,
        minute: parsed.minute,
        suspectedDuplicate: false,
        anomalies: parsed.anomalies,
        createdAt: now + index,
      }
      if (pending.some((existing) => isDuplicatePush(existing, entry))) {
        duplicates += 1
        continue
      }
      pending.push(entry)
      added += 1
    }

    let dropped = 0
    if (pending.length > QUEUE_LIMIT) {
      // 按通知时间从旧到新排，保留最新的 200 条
      pending = [...pending].sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0))
      dropped = pending.length - QUEUE_LIMIT
      pending = pending.slice(dropped)
    }
    pending = markSuspected(pending, records)
    let persisted = true
    if (added > 0 || dropped > 0) {
      setPending(pending)
      if (dropped > 0) writeJson(storage, DROPPED_KEY, getDroppedCount() + dropped)
      if (storage) {
        // 写后读回校验：只有新条目真的落盘了，调用方才应 ack 原生队列
        const saved = readList(storage, PENDING_KEY)
        const savedIds = new Set(saved.map((item) => item && item.id))
        persisted = pending.every((item) => savedIds.has(item.id))
      }
    }
    return { pending, added, duplicates, filtered, dropped, total: list.length, persisted }
  }

  /** 移除一条待确认并重算其余条目的疑似标记 */
  const removePending = (id, records = []) => {
    const next = markSuspected(
      getPending().filter((item) => item.id !== id),
      records,
    )
    setPending(next)
    return next
  }

  /** 修改一条待确认（改金额/方向/分类等）并重算疑似标记 */
  const updatePending = (id, patch, records = []) => {
    const next = markSuspected(
      getPending().map((item) =>
        item.id === id
          ? {
              ...item,
              ...patch,
              amount: patch.amount != null ? round2(patch.amount) : item.amount,
            }
          : item,
      ),
      records,
    )
    setPending(next)
    return next.find((item) => item.id === id) || null
  }

  /** 丢弃一条待确认 → 进最近删除（带 deletedAt），最近删除同样上限 200 */
  const discardPending = (id, records = [], now = Date.now()) => {
    const pending = getPending()
    const target = pending.find((item) => item.id === id)
    if (!target) return { ok: false, reason: 'missing' }
    setPending(markSuspected(pending.filter((item) => item.id !== id), records))
    let trash = pruneTrash(now)
    trash = [{ ...target, deletedAt: now }, ...trash.filter((item) => item.id !== id)]
    if (trash.length > QUEUE_LIMIT) {
      trash = [...trash].sort((a, b) => (Number(b.deletedAt) || 0) - (Number(a.deletedAt) || 0)).slice(0, QUEUE_LIMIT)
    }
    setTrash(trash)
    return { ok: true, entry: target, trash }
  }

  /** 从最近删除恢复到待确认；待确认已满 200 时拒绝 */
  const restoreFromTrash = (id, records = []) => {
    const trash = pruneTrash(Date.now())
    const target = trash.find((item) => item.id === id)
    if (!target) return { ok: false, reason: 'missing' }
    const pending = getPending()
    if (pending.length >= QUEUE_LIMIT) return { ok: false, reason: 'full' }
    const { deletedAt, ...restored } = target
    const next = markSuspected([...pending, restored], records)
    setPending(next)
    setTrash(trash.filter((item) => item.id !== id))
    return { ok: true, entry: restored }
  }

  /** 从最近删除彻底移除 */
  const purgeFromTrash = (id) => {
    const trash = pruneTrash(Date.now())
    const next = trash.filter((item) => item.id !== id)
    setTrash(next)
    return next
  }

  const hasNewSinceLastView = () => {
    const last = getLastViewAt()
    return getPending().some((item) => (Number(item.createdAt) || 0) > last)
  }

  return {
    storage,
    getPending,
    setPending,
    getTrash,
    setTrash,
    getLastViewAt,
    setLastViewAt,
    getDroppedCount,
    pruneTrash,
    ingest,
    removePending,
    updatePending,
    discardPending,
    restoreFromTrash,
    purgeFromTrash,
    hasNewSinceLastView,
  }
}

export { formatLocalDate, formatLocalMinute, formatLocalTime }
