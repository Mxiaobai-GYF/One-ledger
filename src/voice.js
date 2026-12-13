import { apiUrl } from './endpoints.js'

/**
 * 语音输入：麦克风 → 16k 单声道 WAV → 本机 sherpa-onnx 识别（/api/asr）。
 * 全程不出本机：浏览器只负责采集和编码，识别在 vite 的代理进程里跑。
 * 安卓壳里没有这个进程，需要在设置里填电脑的局域网地址。
 */

export const asrStatus = async () => {
  try {
    const response = await fetch(apiUrl('/api/asr/status'))
    if (!response.ok) return { ready: false, note: `代理没起来（HTTP ${response.status}）` }
    return await response.json()
  } catch (error) {
    return { ready: false, note: '连不上本地识别服务' }
  }
}

/**
 * 开始录音，返回句柄：
 *  - stop()：主动结束，resolve 出 WAV Blob
 *  - cancel()：丢弃
 *  - 说话后停顿约 1 秒会自动结束（onAutoStop 回调）
 */
export const startRecording = async ({ onLevel, onDuration, silenceMs = 1000, maxMs = 15000 } = {}) => {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('这个浏览器拿不到麦克风')
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })

  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  const context = new AudioContextClass({ sampleRate: 16000 })
  const source = context.createMediaStreamSource(stream)
  const processor = context.createScriptProcessor(4096, 1, 1)

  const chunks = []
  const startedAt = performance.now()
  let silentSince = null
  let heardVoice = false
  let finished = false

  let resolveStop
  let rejectStop
  const done = new Promise((resolve, reject) => {
    resolveStop = resolve
    rejectStop = reject
  })

  const cleanup = () => {
    if (finished) return
    finished = true
    try {
      processor.disconnect()
    } catch (error) {
      /* 忽略 */
    }
    try {
      source.disconnect()
    } catch (error) {
      /* 忽略 */
    }
    stream.getTracks().forEach((track) => track.stop())
    context.close().catch(() => {})
  }

  const finish = (cancelled) => {
    if (finished) return
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
    cleanup()
    if (cancelled) {
      resolveStop(null)
      return
    }
    if (total < 1600) {
      rejectStop(new Error('没听到声音，再说一次？'))
      return
    }
    const merged = new Float32Array(total)
    let offset = 0
    chunks.forEach((chunk) => {
      merged.set(chunk, offset)
      offset += chunk.length
    })
    resolveStop(encodeWav(merged, 16000))
  }

  processor.onaudioprocess = (event) => {
    const data = event.inputBuffer.getChannelData(0)
    chunks.push(new Float32Array(data))

    let sum = 0
    for (let index = 0; index < data.length; index += 1) sum += data[index] * data[index]
    const rms = Math.sqrt(sum / data.length)
    if (onLevel) onLevel(Math.min(1, rms * 14))

    const elapsed = performance.now() - startedAt
    if (onDuration) onDuration(elapsed)
    if (rms > 0.012) {
      heardVoice = true
      silentSince = null
    } else if (heardVoice && silentSince === null) {
      silentSince = performance.now()
    } else if (heardVoice && silentSince !== null && performance.now() - silentSince > silenceMs && elapsed > 700) {
      finish(false)
    } else if (elapsed > maxMs) {
      finish(false)
    }
  }

  source.connect(processor)
  processor.connect(context.destination)

  return {
    done,
    stop: () => finish(false),
    cancel: () => finish(true),
  }
}

const encodeWav = (samples, sampleRate) => {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)

  const writeText = (offset, text) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index))
  }

  writeText(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, samples.length * 2, true)

  let offset = 44
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }

  return new Blob([view], { type: 'audio/wav' })
}

/** 把 WAV Blob 发给本机识别服务 */
export const transcribeAudio = async (blob) => {
  const response = await fetch(apiUrl('/api/asr'), {
    method: 'POST',
    headers: { 'Content-Type': 'audio/wav' },
    body: blob,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `识别失败（HTTP ${response.status}）`)
  return data
}

/** 识别结果里的高频同音错字纠正 */
export const normalizeVoice = (text = '') =>
  text
    .replace(/[寄记及进继纪]一笔/g, '记一笔')
    .replace(/记一比/g, '记一笔')
    .replace(/记帐/g, '记账')
    .trim()
