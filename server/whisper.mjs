import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

/**
 * whisper.cpp 本地语音识别。
 *
 * 二进文件和模型都在仓库外，用环境变量或默认路径指定：
 *   WHISPER_BIN   默认 D:/tools/whisper.cpp/build/bin/whisper-cli.exe
 *   WHISPER_MODEL 默认 D:/tools/whisper.cpp/models/ggml-small.bin
 *
 * 走 spawn 调子进程，音频只落在本机临时目录，识别完就删。
 */

export const whisperBin = process.env.WHISPER_BIN || 'D:/tools/whisper.cpp/build/bin/whisper-cli.exe'
export const whisperModel =
  process.env.WHISPER_MODEL || 'D:/tools/whisper.cpp/models/ggml-small.bin'

export const hasWhisper = () => fs.existsSync(whisperBin) && fs.existsSync(whisperModel)

const stripMarkup = (text) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/\[[^\]]*\]/g, '').trim())
    .filter((line) => line && !/^\(.*\)$/.test(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

/** 把一段 WAV 交给 whisper-cli，返回纯文字 */
export const transcribeWav = async (wavBuffer) => {
  const file = path.join(
    os.tmpdir(),
    `ledger-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`,
  )
  fs.writeFileSync(file, wavBuffer)

  try {
    const raw = await new Promise((resolve, reject) => {
      const child = spawn(
        whisperBin,
        ['-m', whisperModel, '-f', file, '-l', 'zh', '-nt', '-np', '-t', '8'],
        { windowsHide: true },
      )

      let out = ''
      let err = ''
      child.stdout.on('data', (chunk) => {
        out += chunk
      })
      child.stderr.on('data', (chunk) => {
        err += chunk
      })
      child.on('error', reject)
      child.on('close', (code) => {
        if (code === 0) {
          resolve(out)
          return
        }
        const tail = err.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ')
        reject(new Error(tail || `whisper 退出码 ${code}`))
      })
    })

    return stripMarkup(raw)
  } finally {
    fs.unlink(file, () => {})
  }
}