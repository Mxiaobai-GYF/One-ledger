// 极简 CDP 驱动：node cdp.mjs <port> <steps.json>
import fs from 'node:fs'

const [, , portArg, stepsFile] = process.argv
const port = Number(portArg)
const steps = JSON.parse(fs.readFileSync(stepsFile, 'utf8').replace(/^﻿/, ''))

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const page = list.find((target) => target.type === 'page' && target.url.includes('127.0.0.1'))
if (!page) {
  console.error('no page target', list.map((t) => `${t.type} ${t.url}`).join('\n'))
  process.exit(1)
}

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.onopen = resolve
  ws.onerror = reject
})

let nextId = 1
const pending = new Map()
ws.onmessage = (event) => {
  const data = JSON.parse(event.data)
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id)
    pending.delete(data.id)
    if (data.error) reject(new Error(data.error.message))
    else resolve(data.result)
  }
}

const call = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

for (const step of steps) {
  if (step.t === 'emulate') {
    await call('Emulation.setDeviceMetricsOverride', {
      width: step.w,
      height: step.h,
      deviceScaleFactor: step.scale || 2,
      mobile: step.mobile !== false,
    })
    console.log('emulate', step.w + 'x' + step.h)
  } else if (step.t === 'wait') {
    await sleep(step.ms)
  } else if (step.t === 'eval') {
    const result = await call('Runtime.evaluate', {
      expression: step.js,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) {
      console.log('EXCEPTION', JSON.stringify(result.exceptionDetails.exception?.description || result.exceptionDetails.text))
    } else {
      console.log('=>', JSON.stringify(result.result?.value))
    }
  } else if (step.t === 'shot') {
    const shot = await call('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(step.path, Buffer.from(shot.data, 'base64'))
    console.log('shot', step.path)
  }
}

ws.close()
process.exit(0)