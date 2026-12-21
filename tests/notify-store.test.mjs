import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createNotifyStore,
  markSuspected,
  recordMinute,
  PENDING_KEY,
  TRASH_KEY,
  LAST_VIEW_KEY,
  DROPPED_KEY,
  QUEUE_LIMIT,
  RECENT_MS,
} from '../src/notifyStore.js'
import { WECHAT_PACKAGE, ALIPAY_PACKAGE } from '../src/notificationParser.js'

const memoryStorage = () => {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  }
}

const NOW = new Date(2026, 11, 21, 12, 0, 0).getTime()
const raw = (over = {}) => ({
  id: 'r1',
  pkg: WECHAT_PACKAGE,
  title: '微信支付',
  text: '已支付¥25.80',
  postTime: NOW,
  key: 'k1',
  receivedAt: NOW,
  ...over,
})

test('容器键名都是 ledger. 前缀', () => {
  for (const key of [PENDING_KEY, TRASH_KEY, LAST_VIEW_KEY, DROPPED_KEY]) {
    assert.ok(key.startsWith('ledger.'))
  }
  assert.equal(PENDING_KEY, 'ledger.pending.v1')
  assert.equal(TRASH_KEY, 'ledger.recentlyDeleted.v1')
})

test('ingest：解析、过滤、同批去重、疑似标记', () => {
  const storage = memoryStorage()
  const store = createNotifyStore(storage)
  const result = store.ingest(
    [
      raw(),
      raw({ id: 'r2', postTime: NOW + 2000, receivedAt: NOW + 2000 }), // 同批重复推送
      raw({ id: 'r3', title: '张三', text: '晚上吃饭吗？人均50元' }), // 聊天
      raw({ id: 'r4', pkg: ALIPAY_PACKAGE, title: '支付宝', text: '付款成功 ¥25.80', postTime: NOW + 20000 }), // 同分钟同金额
    ],
    [],
    NOW,
  )
  assert.equal(result.total, 4)
  assert.equal(result.filtered, 1)
  assert.equal(result.duplicates, 1)
  assert.equal(result.added, 2)
  assert.equal(result.pending.length, 2)
  assert.equal(result.pending.every((item) => item.suspectedDuplicate === true), true)
  assert.equal(storage.getItem(PENDING_KEY) !== null, true)
})

test('ingest：与已有账目同分钟同金额 → 疑似重复', () => {
  const storage = memoryStorage()
  const store = createNotifyStore(storage)
  const records = [{ id: 'x', date: '2026-12-21', time: '12:00', amount: 25.8, kind: 'expense' }]
  const result = store.ingest([raw()], records, NOW)
  assert.equal(result.pending[0].suspectedDuplicate, true)

  const storage2 = memoryStorage()
  const store2 = createNotifyStore(storage2)
  const other = store2.ingest([raw()], [{ ...records[0], amount: 25.81 }], NOW)
  assert.equal(other.pending[0].suspectedDuplicate, false)
})

test('ingest：超过 200 条丢最旧并累计 dropped', () => {
  const storage = memoryStorage()
  const store = createNotifyStore(storage)
  const items = Array.from({ length: 205 }, (_, i) =>
    raw({ id: `m${i}`, text: `已支付¥${(i + 1).toFixed(2)}`, postTime: NOW + i * 1000, receivedAt: NOW + i * 1000 }),
  )
  const result = store.ingest(items, [], NOW)
  assert.equal(result.pending.length, QUEUE_LIMIT)
  assert.equal(result.dropped, 5)
  assert.ok(!result.pending.some((item) => item.id === 'm0'))
  assert.ok(result.pending.some((item) => item.id === 'm204'))
  assert.equal(store.getDroppedCount(), 5)
})

test('discard / restore / purge 与 7 天清理', () => {
  const storage = memoryStorage()
  const store = createNotifyStore(storage)
  store.ingest([raw()], [], NOW)
  const d = store.discardPending('r1', [], NOW)
  assert.equal(d.ok, true)
  assert.equal(store.getPending().length, 0)
  assert.equal(store.getTrash().length, 1)
  assert.equal(store.getTrash()[0].deletedAt, NOW)

  const r = store.restoreFromTrash('r1', [])
  assert.equal(r.ok, true)
  assert.equal(store.getPending().length, 1)
  assert.equal(store.getTrash().length, 0)

  store.discardPending('r1', [], NOW)
  // 超过 7 天的条目会被清掉
  const kept = store.pruneTrash(NOW + RECENT_MS + 1)
  assert.equal(kept.length, 0)
  assert.equal(store.getTrash().length, 0)
})

test('restoreFromTrash：待确认已满 200 时拒绝', () => {
  const storage = memoryStorage()
  const store = createNotifyStore(storage)
  store.ingest([raw()], [], NOW)
  store.discardPending('r1', [], NOW)
  const items = Array.from({ length: QUEUE_LIMIT }, (_, i) =>
    raw({ id: `f${i}`, text: `已支付¥${(i + 2).toFixed(2)}`, postTime: NOW + i * 1000, receivedAt: NOW + i * 1000 }),
  )
  store.ingest(items, [], NOW)
  assert.equal(store.getPending().length, QUEUE_LIMIT)
  const r = store.restoreFromTrash('r1', [])
  assert.equal(r.ok, false)
  assert.equal(r.reason, 'full')
})

test('lastViewAt 与新通知判定', () => {
  const storage = memoryStorage()
  const store = createNotifyStore(storage)
  store.ingest([raw()], [], NOW)
  assert.equal(store.hasNewSinceLastView(), true)
  store.setLastViewAt(NOW + 10)
  assert.equal(store.hasNewSinceLastView(), false)
})

test('markSuspected 与录入记录后重算', () => {
  const list = [
    { id: 'a', minute: '2026-12-21 12:00', amount: 10 },
    { id: 'b', minute: '2026-12-21 12:00', amount: 10.0 },
    { id: 'c', minute: '2026-12-21 12:01', amount: 10 },
  ]
  const marked = markSuspected(list, [])
  assert.deepEqual(
    marked.map((x) => x.suspectedDuplicate),
    [true, true, false],
  )
  assert.equal(recordMinute({ date: '2026-12-21', time: '12:00' }), '2026-12-21 12:00')
})

test('ingest：落盘失败返回 persisted=false，恢复后重试能入容器，重放同批被去重', () => {
  const storage = memoryStorage()
  const store = createNotifyStore(storage)
  const realSetItem = storage.setItem
  storage.setItem = () => {
    throw new Error('QuotaExceededError')
  }
  const first = store.ingest([raw({ id: 'r1', key: 'k1' })], [], NOW)
  assert.equal(first.persisted, false)
  assert.equal(store.getPending().length, 0)

  // 存储恢复后，原生队列里同一批通知重试：正常入容器
  storage.setItem = realSetItem
  const second = store.ingest([raw({ id: 'r1', key: 'k1' })], [], NOW + 5000)
  assert.equal(second.persisted, true)
  assert.equal(second.added, 1)
  assert.equal(store.getPending().length, 1)

  // 模拟 ack 失败后再次 drain 同一批：被 isDuplicatePush 挡住，不重复入容器
  const third = store.ingest([raw({ id: 'r1', key: 'k1' })], [], NOW + 90000)
  assert.equal(third.added, 0)
  assert.equal(third.duplicates, 1)
  assert.equal(store.getPending().length, 1)
})
