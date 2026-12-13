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

const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions'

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

const explainStatus = (status, payload) => {
  if (status === 401) return 'API Key 无效或已失效，请重新填写'
  if (status === 402) return 'DeepSeek 账户余额不足'
  if (status === 429) return '请求太频繁了，稍微等一下再问'
  if (status >= 500) return 'DeepSeek 服务暂时不可用，稍后再试'
  return payload?.error?.message || `请求失败（${status}）`
}

/** 手机上直接请求 DeepSeek（非流式，返回全文，由调用方做打字机动画） */
export const nativeChat = async ({ messages, key, tools }) => {
  if (!key) throw new Error('还没有配置 DeepSeek API Key')

  const response = await CapacitorHttp.request({
    url: DEEPSEEK_ENDPOINT,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    data: {
      model: 'deepseek-chat',
      messages,
      temperature: 0.3,
      max_tokens: 1200,
      stream: false,
      ...(tools && tools.length ? { tools } : {}),
    },
    connectTimeout: 20000,
    readTimeout: 90000,
  })

  const payload = parseMaybeJson(response.data)
  const status = response.status
  if (status < 200 || status >= 300) {
    throw new Error(explainStatus(status, payload))
  }

  const message = payload?.choices?.[0]?.message || {}
  const toolCalls = (message.tool_calls || []).map((call) => ({
    id: call.id,
    name: call.function?.name,
    args: call.function?.arguments || '',
  }))

  return { text: message.content || '', toolCalls }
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

/* ---------------- 内置离线识别：Vosk（不依赖系统语音服务） ---------------- */

const VoskSpeech = registerPlugin('VoskSpeech')

export const voskStatus = async () => {
  try {
    const result = await VoskSpeech.status()
    return result || { ready: false }
  } catch (error) {
    return { ready: false, error: error?.message || 'Vosk 插件不可用' }
  }
}

export const voskPrepare = async (onProgress) => {
  let status = await voskStatus()
  if (status.error) return { ready: false, error: status.error }
  if (status.ready) {
    // 解压好了还要把模型读进内存，这一步才是真正能用的「就绪」
    try {
      const loaded = await VoskSpeech.load({})
      if (loaded?.ready) return { ...status, ...loaded, ready: true }
    } catch (error) {
      return { ready: false, error: error?.message || '模型加载失败' }
    }
  }
  // 预热线程没跑起来（比如系统把进程提前杀掉），这里主动踢一脚
  if (!status.preparing) {
    VoskSpeech.load({}).catch(() => {})
  }

  // 轮询解压进度
  for (let i = 0; i < 240; i += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, 400))
    status = await voskStatus()
    onProgress?.(status)
    if (status.ready) {
      try {
        const loaded = await VoskSpeech.load({})
        if (loaded?.ready) return { ...status, ...loaded, ready: true }
      } catch (error) {
        return { ready: false, error: error?.message || '模型加载失败' }
      }
    }
    if (status.error) return { ready: false, error: status.error }
  }
  return { ready: false, error: '模型解压超时，点「重新解压」再来一次' }
}

export const voskReset = async () => {
  try {
    return (await VoskSpeech.reset()) || { ready: false }
  } catch (error) {
    return { ready: false, error: error?.message || '重置失败' }
  }
}

export const startVoskSpeech = async ({ onPartial, onFinal, onError } = {}) => {
  const handles = []
  handles.push(
    await VoskSpeech.addListener('partial', (payload) => {
      if (payload?.text) onPartial?.(payload.text)
    }),
  )
  handles.push(
    await VoskSpeech.addListener('result', (payload) => {
      // Vosk 没听到端点时会先给一次完整结果，这里当最终结果用
      if (payload?.text) onFinal?.(payload.text)
    }),
  )
  handles.push(
    await VoskSpeech.addListener('final', (payload) => {
      onFinal?.(payload?.text || '')
    }),
  )
  handles.push(
    await VoskSpeech.addListener('error', (payload) => {
      onError?.(payload?.text || '识别出错')
    }),
  )

  const cleanup = async () => {
    for (const handle of handles) {
      try {
        await handle.remove()
      } catch (error) {
        /* 已经移除 */
      }
    }
  }

  try {
    await VoskSpeech.start({})
  } catch (error) {
    await cleanup()
    throw error
  }

  return {
    stop: async () => {
      try {
        await VoskSpeech.stop()
      } catch (error) {
        /* 忽略 */
      }
    },
    cancel: async () => {
      try {
        await VoskSpeech.cancel()
      } catch (error) {
        /* 忽略 */
      }
      await cleanup()
    },
  }
}
