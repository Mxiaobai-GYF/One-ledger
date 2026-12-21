/**
 * 通知自动记账：原生插件 LedgerNotify 的 JS 封装。
 *
 * 只在安卓 App（原生壳）里有插件；网页版/测试环境所有接口都安全退化，
 * 不会抛错，也不会访问网络。
 */
import { registerPlugin } from '@capacitor/core'
import { isNativeShell } from './endpoints.js'

const LedgerNotify = registerPlugin('LedgerNotify')

/** 原生插件是否可用（仅安卓 App 内为真） */
export function notifyAvailable() {
  return isNativeShell()
}

/** 桥接层兜底：插件不存在/调用失败都返回安全值，不打断页面 */
function unavailable() {
  return !notifyAvailable()
}

/** 读取通知使用权与 App 内开关状态：{ granted, enabled } */
export async function getNotifyStatus() {
  if (unavailable()) return { granted: false, enabled: false }
  try {
    const status = await LedgerNotify.getStatus()
    return {
      granted: Boolean(status?.granted),
      enabled: Boolean(status?.enabled),
    }
  } catch (error) {
    return { granted: false, enabled: false }
  }
}

/** 写入 App 内开关（不弹系统页）；返回写入后的状态，失败返回 null */
export async function setNotifyEnabled(enabled) {
  if (unavailable()) return null
  try {
    const result = await LedgerNotify.setEnabled({ enabled: Boolean(enabled) })
    if (result && typeof result.enabled === 'boolean') return result.enabled
    return Boolean(enabled)
  } catch (error) {
    return null
  }
}

/** 跳到系统「通知使用权」设置页（用于用户首次开启或重新授权） */
export async function openNotifySettings() {
  if (unavailable()) return false
  try {
    await LedgerNotify.openListenerSettings()
    return true
  } catch (error) {
    return false
  }
}

/**
 * 取出原生层已排队的通知（只读取、不清空原生队列）。
 * 调用方把结果写入本地容器后，必须再调用 ackNotify(ids) 才视为已处理。
 */
export async function drainNotify() {
  if (unavailable()) return { items: [] }
  try {
    const result = await LedgerNotify.drain()
    return { items: Array.isArray(result?.items) ? result.items : [] }
  } catch (error) {
    return { items: [] }
  }
}

/** 通知已写入本地容器后，把这些 id 从原生队列移除（失败时保留在队列里，下次重试） */
export async function ackNotify(ids) {
  if (unavailable()) return false
  if (!Array.isArray(ids) || !ids.length) return true
  try {
    await LedgerNotify.ack({ ids })
    return true
  } catch (error) {
    return false
  }
}
