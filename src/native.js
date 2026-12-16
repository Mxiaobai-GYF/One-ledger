/**
 * 安卓壳里的原生能力。
 *
 * 装在手机上的时候没有 node 后端可用，所以：
 *  - 聊天：直接用 CapacitorHttp 的原生请求打 api.deepseek.com，
 *    绕开 WebView 的 CORS 限制（浏览器里 fetch 会被拦，原生请求不会）
 *  - 语音：用手机系统自带的语音识别（Google / 厂商引擎），不需要外部模型
 *
 * 网页版仍然走 /api/* 代理，这里的所有导出在浏览器里都是安全的空实现。
 */

import { CapacitorHttp, registerPlugin } from '@capacitor/core'
import { providerConfig } from './providers.js'

export const isNative = () => Boolean(window.Capacitor?.isNativePlatform?.())

const parseMaybeJson = (data) => {
  if (data == null) return null
  if (typeof data !== 'string') return data
  try {
    return JSON.parse(data)
  } catch (error) {
    return null
  }
}

const errorMessageOf = (payload) => {
  if (!payload) return ''
  const error = payload.error
  if (typeof error === 'string') return error
  return error?.message || payload.message || payload.msg || ''
}

const explainStatus = (status, payload, provider) => {
  const detail = errorMessageOf(payload)
  if (status === 401) return 'API Key 无效或已失效，请重新填写'
  if (status === 402) return provider.id === 'deepseek' ? 'DeepSeek 账户余额不足' : detail || `请求失败（${status}）`
  if (status === 429) return '请求太频繁了，稍微等一下再问'
  if (status >= 500) return `${provider.name} 服务暂时不可用，稍后再试`
  return detail || `请求失败（${status}）`
}

/** 手机上直接请求所选服务商（非流式，返回全文，由调用方做打字机动画） */
export const nativeChat = async ({ messages, key, tools, provider }) => {
  const active = provider && typeof provider === 'object' ? provider : providerConfig(provider || 'deepseek')
  const optionalKey = active.id === 'custom'
  if (!key && !optionalKey) throw new Error(`还没有配置 ${active.name} API Key`)
  if (!active.endpoint || !active.model) throw new Error('自定义服务商还需要填写接口地址和模型名')

  const makeData = (glmNoThinking) => ({
    model: active.model,
    messages,
    temperature: 0.3,
    max_tokens: 1200,
    stream: false,
    ...(tools && tools.length ? { tools } : {}),
    ...(active.id === 'glm' && !glmNoThinking ? { thinking: { type: 'disabled' } } : {}),
  })

  const send = (glmNoThinking) =>
    CapacitorHttp.request({
      url: active.endpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      data: makeData(glmNoThinking),
      connectTimeout: 20000,
      readTimeout: 90000,
    })

  let response
  try {
    response = await send(false)
  } catch (error) {
    throw new Error(`连不上 ${active.name}：${error?.message || '网络异常，请检查网络后重试'}`)
  }

  // GLM 默认关闭 thinking；个别接口版本不接受这个字段，则自动去掉重试一次
  if (active.id === 'glm' && (response.status === 400 || response.status === 422)) {
    try {
      response = await send(true)
    } catch (error) {
      throw new Error(`连不上 ${active.name}：${error?.message || '网络异常，请检查网络后重试'}`)
    }
  }

  const payload = parseMaybeJson(response.data)
  const status = response.status
  if (status < 200 || status >= 300) {
    throw new Error(explainStatus(status, payload, active))
  }

  const message = payload?.choices?.[0]?.message || {}
  const toolCalls = (message.tool_calls || []).map((call) => ({
    id: call.id,
    name: call.function?.name,
    args: call.function?.arguments || '',
  }))

  // 只取正文；reasoning_content 等思考过程一律忽略
  const text = typeof message.content === 'string' ? message.content : Array.isArray(message.content)
    ? message.content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('')
    : ''
  return { text, toolCalls }
}

let hapticsModule = null

/**
 * 手机上点按的轻微震动反馈。
 * kind: 'light'（切页/普通按钮）| 'medium'（记账成功）| 'heavy'
 */
export const tapHaptic = async (kind = 'light') => {
  if (!isNative()) return
  try {
    if (!hapticsModule) hapticsModule = await import('@capacitor/haptics')
    const { Haptics, ImpactStyle } = hapticsModule
    const style = kind === 'heavy' ? ImpactStyle.Heavy : kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light
    await Haptics.impact({ style })
  } catch (error) {
    /* 没有马达就算了 */
  }
}

let speechModule = null

const loadSpeech = async () => {
  if (!speechModule) {
    speechModule = await import('@capacitor-community/speech-recognition')
  }
  return speechModule.SpeechRecognition
}

/** 手机上能不能用系统语音识别 */
export const nativeSpeechAvailable = async () => {
  if (!isNative()) return false
  try {
    const speech = await loadSpeech()
    const result = await speech.available()
    return Boolean(result?.available)
  } catch (error) {
    return false
  }
}

/**
 * 开始一次系统语音识别。
 * 结束（说话停顿后）会触发 onStopped，调用方拿最后一次 partial 结果去记账。
 */
export const startNativeSpeech = async ({ language = 'zh-CN', onPartial, onStopped, onError }) => {
  const speech = await loadSpeech()

  const permission = await speech.checkPermissions()
  if (permission.speechRecognition !== 'granted') {
    const asked = await speech.requestPermissions()
    if (asked.speechRecognition !== 'granted') {
      throw new Error('需要麦克风权限，请在系统设置里允许 One记账 使用麦克风')
    }
  }

  let last = ''
  const partialHandle = await speech.addListener('partialResults', (data) => {
    const text = Array.isArray(data?.matches) ? data.matches[0] : ''
    if (text) {
      last = text
      onPartial?.(text)
    }
  })

  const stateHandle = await speech.addListener('listeningState', (data) => {
    if (data?.status === 'stopped') onStopped?.(last)
  })

  let started = true
  try {
    const result = await speech.start({
      language,
      maxResults: 1,
      partialResults: true,
      popup: false,
    })
    if (Array.isArray(result?.matches) && result.matches[0] && !last) {
      last = result.matches[0]
      onPartial?.(last)
    }
  } catch (error) {
    started = false
    const detail = String(error?.message || error || '')
    throw new Error(
      /not available|no service|unavailable/i.test(detail)
        ? '手机里没有可用的语音识别服务（系统设置里开启语音输入）'
        : `语音识别启动失败：${detail || '未知原因'}`,
    )
  }

  return {
    started,
    stop: async () => {
      try {
        await speech.stop()
      } catch (error) {
        onError?.(new Error('停止录音失败'))
      }
    },
    dispose: async () => {
      try {
        await partialHandle.remove()
        await stateHandle.remove()
        await speech.removeAllListeners()
      } catch (error) {
        /* 忽略清理失败 */
      }
    },
  }
}

/* ---------------- 内置离线识别：sherpa-onnx（标准流式 / 高精度 SenseVoice） ---------------- */

const SherpaSpeech = registerPlugin('SherpaSpeech')

const nativeOnly = (error) => {
  const message = error?.message || String(error || '原生语音插件不可用')
  return new Error(message)
}

export const sherpaStatus = async () => {
  if (!isNative()) {
    return { supported: false, ready: false, error: '离线语音只在安卓 App 里可用' }
  }
  try {
    const result = await SherpaSpeech.status()
    return { ...(result || {}), supported: result?.supported !== false }
  } catch (error) {
    return { supported: false, ready: false, error: error?.message || '离线语音插件不可用' }
  }
}

/** 加载 APK 内置的标准流式模型（首次会解压到私有目录） */
export const prepareStandardSpeech = async (onProgress) => {
  if (!isNative()) return { supported: false, ready: false, error: '离线语音只在安卓 App 里可用' }
  onProgress?.({ state: 'loading', percent: 0 })
  try {
    let status = await SherpaSpeech.status()
    if (!status?.standardReady && status?.supported !== false) {
      const loaded = await SherpaSpeech.loadStandard()
      if (loaded && typeof loaded === 'object') status = { ...status, ...loaded, standardReady: Boolean(loaded.standardReady ?? loaded.ready) }
    }
    const ready = Boolean(status?.standardReady)
    onProgress?.({ state: ready ? 'ready' : 'error', percent: ready ? 100 : 0, ...status })
    return { ...status, ready, error: ready ? '' : status?.standardError || status?.error || '标准模型加载失败' }
  } catch (error) {
    const result = { supported: true, ready: false, error: error?.message || '标准模型加载失败' }
    onProgress?.({ state: 'error', percent: 0, ...result })
    return result
  }
}

export const startSherpaSpeech = async ({ mode = 'standard', onPartial, onFinal, onRecognizing, onError } = {}) => {
  if (!isNative()) throw new Error('离线语音只在安卓 App 里可用')
  const handles = []
  let finished = false
  let cancelled = false

  const cleanup = async () => {
    while (handles.length) {
      const handle = handles.pop()
      try {
        await handle?.remove?.()
      } catch (error) {
        /* 已经移除 */
      }
    }
  }

  const finish = (text) => {
    if (finished || cancelled) return
    finished = true
    onFinal?.(text || '')
    cleanup()
  }

  try {
    handles.push(
      await SherpaSpeech.addListener('partial', (payload) => {
        if (!cancelled && !finished && payload?.text) onPartial?.(payload.text)
      }),
    )
    handles.push(
      await SherpaSpeech.addListener('status', (payload) => {
        if (!cancelled && !finished) onRecognizing?.(payload?.stage === 'recognizing' || Boolean(payload?.recognizing))
      }),
    )
    handles.push(
      await SherpaSpeech.addListener('result', (payload) => finish(payload?.text || '')),
    )
    handles.push(
      await SherpaSpeech.addListener('error', (payload) => {
        if (cancelled || finished) return
        const message = payload?.message || payload?.text || '离线语音识别失败'
        finished = true
        onError?.(message)
        cleanup()
      }),
    )
  } catch (error) {
    await cleanup()
    throw nativeOnly(error)
  }

  try {
    const started = await SherpaSpeech.start({ mode })
    if (started?.started === false) throw new Error(started.error || '离线语音启动失败')
  } catch (error) {
    cancelled = true
    await cleanup()
    throw nativeOnly(error)
  }

  return {
    stop: async () => {
      try {
        await SherpaSpeech.stop()
      } catch (error) {
        /* 忽略 */
      }
    },
    cancel: async () => {
      cancelled = true
      try {
        await SherpaSpeech.cancel()
      } catch (error) {
        /* 忽略 */
      }
      await cleanup()
    },
  }
}

/* ---------------- 高精度模型下载 / 删除（原生前台服务） ---------------- */

export const speechDownloadStatus = async () => {
  if (!isNative()) return { supported: false, state: 'idle' }
  try {
    return (await SherpaSpeech.downloadStatus()) || { supported: false, state: 'idle' }
  } catch (error) {
    return { supported: false, state: 'error', message: error?.message || '无法读取下载状态' }
  }
}

export const downloadHighModel = async ({ urls, sha256, sizeBytes }) => {
  if (!isNative()) return { state: 'error', message: '高精度模型只在安卓 App 里可用' }
  try {
    return (await SherpaSpeech.downloadHigh({ urls, sha256, sizeBytes })) || { state: 'starting' }
  } catch (error) {
    return { state: 'error', message: error?.message || '下载启动失败' }
  }
}

export const cancelHighDownload = async () => {
  if (!isNative()) return { state: 'idle' }
  try {
    return (await SherpaSpeech.cancelDownload()) || { state: 'cancelled' }
  } catch (error) {
    return { state: 'error', message: error?.message || '取消失败' }
  }
}

export const deleteHighModel = async () => {
  if (!isNative()) return { supported: false, deleted: false }
  try {
    return (await SherpaSpeech.deleteHigh()) || { supported: true, deleted: true }
  } catch (error) {
    return { supported: true, deleted: false, message: error?.message || '删除失败' }
  }
}

export const listenHighDownload = async (callback) => {
  if (!isNative()) return { remove: async () => {} }
  try {
    return await SherpaSpeech.addListener('download', (payload) => callback?.(payload || {}))
  } catch (error) {
    return { remove: async () => {} }
  }
}

export const listenStandardProgress = async (callback) => {
  if (!isNative()) return { remove: async () => {} }
  try {
    return await SherpaSpeech.addListener('modelProgress', (payload) => callback?.(payload || {}))
  } catch (error) {
    return { remove: async () => {} }
  }
}

export const openExternalLink = async (url) => {
  if (!url) return false
  if (!isNative()) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return true
  }
  try {
    await SherpaSpeech.openExternal({ url })
    return true
  } catch (error) {
    return false
  }
}

/* ---------------- 应用内更新下载 / 安装 ---------------- */

const AppUpdater = registerPlugin('AppUpdater')

export const startAppUpdate = async ({ url, fileName, sha256, version }) => {
  if (!isNative()) return { started: false, message: '网页版请前往 GitHub 下载' }
  try {
    return (await AppUpdater.downloadAndInstall({ url, fileName, sha256, version })) || { started: true }
  } catch (error) {
    throw nativeOnly(error)
  }
}

export const continueAppUpdate = async () => {
  if (!isNative()) return { started: false, message: '网页版不支持安装 APK' }
  try {
    return (await AppUpdater.installDownloaded()) || {}
  } catch (error) {
    throw nativeOnly(error)
  }
}

export const cancelAppUpdate = async () => {
  if (!isNative()) return { cancelled: true }
  try {
    return (await AppUpdater.cancelDownload()) || { cancelled: true }
  } catch (error) {
    return { cancelled: false, message: error?.message || '取消失败' }
  }
}

export const listenAppUpdate = async (callback) => {
  if (!isNative()) return { remove: async () => {} }
  try {
    return await AppUpdater.addListener('updateProgress', (payload) => callback?.(payload || {}))
  } catch (error) {
    return { remove: async () => {} }
  }
}
