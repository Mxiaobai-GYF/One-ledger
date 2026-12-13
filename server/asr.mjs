import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasWhisper, transcribeWav, whisperModel } from './whisper.mjs'

/**
 * 本地语音识别：sherpa-onnx（next-gen Kaldi）+ 开源中文模型。
 * 全部在本机 CPU 跑，不联网、不上传音频。
 *
 * 先用 whisper.cpp（见 server/whisper.mjs，中文更准），
 * 没有就退到 sherpa-onnx 的 SenseVoice，再退到流式 zipformer。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ASR_HOME = process.env.ASR_MODEL_DIR
  ? path.dirname(process.env.ASR_MODEL_DIR)
  : path.join(ROOT, 'tools', 'asr')

export { hasWhisper, transcribeWav }

const SENSE_VOICE_DIR = 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17'
const ZIPFORMER_DIR = 'sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23'

let loading = null
let engine = null
let warning = ''

const exists = (...parts) => fs.existsSync(path.join(...parts))
const firstFile = (dir, test) => {
  if (!fs.existsSync(dir)) return null
  const name = fs.readdirSync(dir).find(test)
  return name ? path.join(dir, name) : null
}

const detect = () => {
  if (process.env.ASR_MODEL_DIR) {
    const dir = process.env.ASR_MODEL_DIR
    const isSense = exists(dir, 'tokens.txt') && Boolean(firstFile(dir, (n) => n.startsWith('model') && n.endsWith('.onnx')))
    return { kind: isSense ? 'sensevoice' : 'zipformer', dir }
  }

  const sense = path.join(ASR_HOME, SENSE_VOICE_DIR)
  const model = firstFile(sense, (name) => name === 'model.int8.onnx') || firstFile(sense, (name) => name.startsWith('model') && name.endsWith('.onnx'))
  if (model && exists(sense, 'tokens.txt')) return { kind: 'sensevoice', dir: sense, model }

  const zip = path.join(ASR_HOME, ZIPFORMER_DIR)
  if (exists(zip, 'tokens.txt') && firstFile(zip, (name) => name.startsWith('encoder'))) {
    return { kind: 'zipformer', dir: zip }
  }

  return { kind: 'none', dir: ASR_HOME }
}

export const asrStatus = () => {
  const found = detect()
  if (hasWhisper()) {
    return {
      ready: true,
      engine: `whisper.cpp · ${path.basename(whisperModel, '.bin')}（离线）`,
      model: path.basename(whisperModel),
      note: 'whisper.cpp 本地推理',
      warning,
    }
  }
  return {
    ready: found.kind !== 'none',
    engine:
      found.kind === 'sensevoice'
        ? 'sherpa-onnx · SenseVoice（中英日韩粤，离线）'
        : found.kind === 'zipformer'
          ? 'sherpa-onnx · streaming zipformer zh 14M（离线）'
          : '未找到本地模型',
    model: found.kind === 'none' ? '' : path.basename(found.dir),
    note:
      found.kind === 'none'
        ? `没有找到语音模型，把 sherpa-onnx 中文模型解压到 ${ASR_HOME}`
        : '',
    warning,
  }
}

const load = async () => {
  if (engine) return engine
  if (loading) return loading

  loading = (async () => {
    const found = detect()
    if (found.kind === 'none') throw new Error(`没有找到语音模型：${ASR_HOME}`)

    const sherpa = (await import('sherpa-onnx-node')).default
    const numThreads = Number(process.env.ASR_THREADS || 2)
    const tokens = path.join(found.dir, 'tokens.txt')

    try {
      if (found.kind === 'sensevoice') {
        const model =
          found.model ||
          firstFile(found.dir, (name) => name === 'model.int8.onnx') ||
          firstFile(found.dir, (name) => name.startsWith('model') && name.endsWith('.onnx'))

        const recognizer = new sherpa.OfflineRecognizer({
          featConfig: { sampleRate: 16000, featureDim: 80 },
          modelConfig: {
            senseVoice: {
              model,
              language: process.env.ASR_LANG || 'zh',
              useInverseTextNormalization: 1,
            },
            tokens,
            numThreads,
            provider: 'cpu',
            debug: 0,
          },
        })
        engine = { kind: 'sensevoice', recognizer, model: path.basename(found.dir) }
        return engine
      }

      const encoder = firstFile(found.dir, (name) => name.startsWith('encoder') && name.endsWith('.int8.onnx')) || firstFile(found.dir, (name) => name.startsWith('encoder') && name.endsWith('.onnx'))
      const decoder = firstFile(found.dir, (name) => name.startsWith('decoder') && name.endsWith('.int8.onnx')) || firstFile(found.dir, (name) => name.startsWith('decoder') && name.endsWith('.onnx'))
      const joiner = firstFile(found.dir, (name) => name.startsWith('joiner') && name.endsWith('.int8.onnx')) || firstFile(found.dir, (name) => name.startsWith('joiner') && name.endsWith('.onnx'))

      const recognizer = new sherpa.OnlineRecognizer({
        featConfig: { sampleRate: 16000, featureDim: 80 },
        modelConfig: {
          transducer: { encoder, decoder, joiner },
          tokens,
          numThreads,
          provider: 'cpu',
          debug: 0,
        },
        decodingMethod: 'greedy_search',
        enableEndpoint: true,
      })
      engine = { kind: 'zipformer', recognizer, model: path.basename(found.dir) }
      return engine
    } catch (error) {
      warning = error.message
      loading = null
      throw error
    }
  })()

  return loading
}

/** 解析 16-bit PCM WAV（浏览器端已转成 16k 单声道） */
export const parseWav = (buffer) => {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('这不是 WAV 文件')
  }

  let offset = 12
  let sampleRate = 16000
  let channels = 1
  let bits = 16
  let dataOffset = -1
  let dataLength = 0

  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    if (id === 'fmt ') {
      channels = buffer.readUInt16LE(offset + 10)
      sampleRate = buffer.readUInt32LE(offset + 12)
      bits = buffer.readUInt16LE(offset + 22)
    } else if (id === 'data') {
      dataOffset = offset + 8
      dataLength = Math.min(size, buffer.length - dataOffset)
      break
    }
    offset += 8 + size + (size % 2)
  }

  if (dataOffset < 0) throw new Error('WAV 里没有音频数据')
  if (bits !== 16) throw new Error(`只支持 16-bit PCM，收到 ${bits}-bit`)

  const frames = Math.floor(dataLength / 2 / channels)
  const samples = new Float32Array(frames)
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0
    for (let channel = 0; channel < channels; channel += 1) {
      sum += buffer.readInt16LE(dataOffset + (frame * channels + channel) * 2)
    }
    samples[frame] = sum / channels / 32768
  }

  return { sampleRate, samples }
}

/** 把 16k 单声道 Float32 音频转成文字 */
export const transcribe = async (samples, sampleRate = 16000) => {
  const { kind, recognizer } = await load()
  const input = sampleRate === 16000 ? samples : resample(samples, sampleRate, 16000)

  // 尾巴补 150ms 静音，避免最后一个字被切掉（必须一次性 accept：SenseVoice 的离线流不接受二次写入）
  const padded = new Float32Array(input.length + 2400)
  padded.set(input, 0)

  const stream = recognizer.createStream()
  stream.acceptWaveform({ sampleRate: 16000, samples: padded })

  if (kind === 'sensevoice') {
    recognizer.decode(stream)
  } else {
    stream.inputFinished()
    while (recognizer.isReady(stream)) recognizer.decode(stream)
  }

  const { text } = recognizer.getResult(stream)
  return (text || '').trim()
}

const resample = (samples, from, to) => {
  const ratio = from / to
  const length = Math.round(samples.length / ratio)
  const out = new Float32Array(length)
  for (let index = 0; index < length; index += 1) {
    const position = index * ratio
    const left = Math.floor(position)
    const right = Math.min(left + 1, samples.length - 1)
    const weight = position - left
    out[index] = samples[left] * (1 - weight) + samples[right] * weight
  }
  return out
}