/**
 * 本地开发用的 DeepSeek 代理。
 *
 * 浏览器直接请求 api.deepseek.com 会被 CORS 拦住，而且 API Key 也不该写进前端代码。
 * 这里在 vite dev / preview 服务器上挂一个 /api/chat：
 *  - API Key 优先取请求头 x-deepseek-key（用户在界面里填的，只存在浏览器本地）
 *  - 其次取环境变量 DEEPSEEK_API_KEY（.env.local 里放，别提交）
 *  - 上游是 SSE，这里重新包一层简单的 data: {"delta"} / {"done"} / {"error"} 给前端
 */

import { asrStatus, hasWhisper, parseWav, transcribe, transcribeWav } from './asr.mjs'

const UPSTREAM = 'https://api.deepseek.com/chat/completions'
const MODEL = 'deepseek-chat'

const MOCK_REPLY = [
  '这是本地演示回复，**没有调用真实 API**。',
  '',
  '- 本月支出 **¥733.74**，共 68 笔',
  '- 最大分类 **正餐 ¥332.90**，占 45%',
  '- 收入 ¥1,412.39，结余 **¥678.65**',
  '',
  '配上 .env.local 里的 DEEPSEEK_API_KEY 之后，这里就会换成真模型的回答。',
].join('\n')

const send = (res, payload) => {
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
}

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 4_000_000) {
        reject(new Error('请求体过大'))
        req.destroy()
      }
    })
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch (error) {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })

const explain = (text) => {
  const chunks = text.match(/[\s\S]{1,6}/g) || []
  return chunks
}

const streamText = async (res, text) => {
  for (const chunk of explain(text)) {
    send(res, { delta: chunk })
    await new Promise((resolve) => setTimeout(resolve, 16))
  }
}

// 演示模式下的假「工具调用」：让前端的 agent 循环能被真正测到
const mockPlan = (body) => {
  const messages = Array.isArray(body.messages) ? body.messages : []
  const lastUser = [...messages].reverse().find((item) => item.role === 'user')
  const lastTool = [...messages].reverse().find((item) => item.role === 'tool')
  if (lastTool) return { kind: 'text' }

  const text = String(lastUser?.content || '')

  if (/记一笔|记账|记上/.test(text)) {
    const amount = Number((text.match(/(\d+(?:\.\d+)?)\s*(?:元|块)?/) || [])[1] || 12)
    const category = (text.match(/正餐|吃饭|零食|奶茶|交通|打车|日用|水果|娱乐|缴费/) || [])[0] || '正餐'
    return {
      kind: 'tool',
      name: 'add_record',
      args: { type: 'expense', amount, category: category === '吃饭' ? '正餐' : category },
    }
  }

  if (/删掉|删除|撤销/.test(text)) {
    return { kind: 'tool', name: 'delete_recent', args: { count: 1 } }
  }

  return { kind: 'text' }
}

const handleMock = async (req, res, body) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  })

  const plan = mockPlan(body)
  if (plan.kind === 'tool') {
    send(res, { tool: [{ index: 0, id: `call_${Date.now()}`, name: plan.name }] })
    send(res, { tool: [{ index: 0, args: JSON.stringify(plan.args) }] })
    send(res, { finish: 'tool_calls' })
    send(res, { done: true })
    res.end()
    return
  }

  const messages = Array.isArray(body.messages) ? body.messages : []
  const toolResult = [...messages].reverse().find((item) => item.role === 'tool')
  const text = toolResult
    ? `好，已经照做了：${String(toolResult.content).slice(0, 120)}。这是演示模式的回复，接上真 Key 后由模型自己组织语言。`
    : MOCK_REPLY

  await streamText(res, text)
  send(res, { done: true })
  res.end()
}

const handleReal = async (req, res, key, body) => {
  const controller = new AbortController()
  req.on('close', () => controller.abort())

  let upstream
  try {
    upstream = await fetch(UPSTREAM, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: body.model || MODEL,
        stream: true,
        temperature: 0.2,
        max_tokens: 1500,
        messages: body.messages,
        ...(Array.isArray(body.tools) && body.tools.length
          ? { tools: body.tools, tool_choice: body.tool_choice || 'auto' }
          : {}),
      }),
      signal: controller.signal,
    })
  } catch (error) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: `连不上 DeepSeek：${error.message}` }))
    return
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '')
    let message = `DeepSeek 返回 ${upstream.status}`
    if (upstream.status === 401) message = 'API Key 无效或已失效，请重新填写'
    else if (upstream.status === 402) message = '账户余额不足，去 DeepSeek 控制台充值后再试'
    else if (upstream.status === 429) message = '请求太频繁了，等几秒再问'
    else if (detail) message = `${message}：${detail.slice(0, 200)}`
    res.writeHead(upstream.status === 200 ? 502 : upstream.status, {
      'Content-Type': 'application/json; charset=utf-8',
    })
    res.end(JSON.stringify({ error: message }))
    return
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  })

  const reader = upstream.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const payload = trimmed.slice(5).trim()
        if (payload === '[DONE]') {
          send(res, { done: true })
          res.end()
          return
        }
        try {
          const parsed = JSON.parse(payload)
          const choice = parsed.choices?.[0]
          const delta = choice?.delta?.content
          if (delta) send(res, { delta })
          const calls = choice?.delta?.tool_calls
          if (Array.isArray(calls)) {
            send(res, {
              tool: calls.map((call) => ({
                index: call.index ?? 0,
                id: call.id || undefined,
                name: call.function?.name || undefined,
                args: call.function?.arguments || '',
              })),
            })
          }
          if (choice?.finish_reason) send(res, { finish: choice.finish_reason })
        } catch (error) {
          /* 跳过解析不了的心跳包 */
        }
      }
    }
    send(res, { done: true })
    res.end()
  } catch (error) {
    send(res, { error: `读取上游数据失败：${error.message}` })
    res.end()
  }
}

const readBinary = (req, limit = 20_000_000) =>
  new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('音频太大了，控制在一分钟内'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })

const handleAsr = async (req, res) => {
  const status = asrStatus()
  if (!status.ready) {
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: status.note || '本地语音模型还没准备好' }))
    return
  }

  let audio
  try {
    audio = await readBinary(req)
  } catch (error) {
    res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: error.message }))
    return
  }

  try {
    const { sampleRate, samples } = parseWav(audio)
    if (samples.length / sampleRate < 0.2) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: '这段太短了，没听清' }))
      return
    }
    const started = Date.now()
    const text = hasWhisper() ? await transcribeWav(audio) : await transcribe(samples, sampleRate)
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(
      JSON.stringify({
        text,
        ms: Date.now() - started,
        seconds: Number((samples.length / sampleRate).toFixed(1)),
        engine: status.engine,
      }),
    )
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: `本地识别失败：${error.message}` }))
  }
}

// 安卓壳里的页面 origin 是 https://localhost，访问电脑上的 http://192.168.x.x:5173 属于跨域，
// 预检和响应都得带上 CORS 头，否则手机端一律被浏览器拦掉。
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-deepseek-key, x-chat-mock',
  'Access-Control-Max-Age': '86400',
}

const withCors = (res) => {
  for (const [key, value] of Object.entries(CORS)) res.setHeader(key, value)
}

const middleware = async (req, res, next) => {
  if (req.url && req.url.startsWith('/api/')) {
    withCors(res)
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
  }

  if (req.url && req.url.startsWith('/api/asr')) {
    if (req.url.startsWith('/api/asr/status')) {
      const status = asrStatus()
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(status))
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: '只支持 POST' }))
      return
    }
    await handleAsr(req, res)
    return
  }
  if (!req.url || !req.url.startsWith('/api/chat')) return next()
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: '只支持 POST' }))
    return
  }

  let body
  try {
    body = await readBody(req)
  } catch (error) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: error.message }))
    return
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: 'messages 不能为空' }))
    return
  }

  if (process.env.CHAT_MOCK === '1' || req.headers['x-chat-mock'] === '1') {
    await handleMock(req, res, body)
    return
  }

  const key = String(req.headers['x-deepseek-key'] || process.env.DEEPSEEK_API_KEY || '').trim()
  if (!key) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: '还没有配置 DeepSeek API Key' }))
    return
  }

  await handleReal(req, res, key, body)
}

export default function deepseekProxy() {
  return {
    name: 'deepseek-proxy',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}