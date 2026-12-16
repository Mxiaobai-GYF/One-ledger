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

/**
 * 多服务商代理（BYOK）：
 *  - 请求头 x-api-provider: deepseek（默认）| glm | custom
 *  - x-api-key: 用户在界面填的 Key；deepseek 回落 DEEPSEEK_API_KEY，glm 回落 GLM_API_KEY / ZHIPU_API_KEY
 *  - custom 需额外带 x-api-endpoint、x-api-model（自定义 OpenAI 兼容服务，本机服务可不填 Key）
 *  - 上游统一非流式（temperature 0.3 / max_tokens 1200 / stream false），代理再把全文包成 SSE 给前端
 */
const PROVIDERS = {
  deepseek: {
    name: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-chat',
  },
  glm: {
    name: '智谱 GLM',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4.7-flash',
  },
}

const CUSTOM_ID = 'custom'

const normalizeEndpoint = (value) => {
  const clean = String(value || '').trim().replace(/\/+$/, '')
  if (!clean) return ''
  if (/\/chat\/completions$/i.test(clean)) return clean
  return `${clean}/chat/completions`
}

const validHttpUrl = (value) => {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch (error) {
    return false
  }
}

const resolveProvider = (req) => {
  const id = String(req.headers['x-api-provider'] || 'deepseek').toLowerCase()
  if (id === CUSTOM_ID) {
    const endpoint = normalizeEndpoint(req.headers['x-api-endpoint'])
    const model = String(req.headers['x-api-model'] || '').trim()
    if (!validHttpUrl(endpoint)) return { error: '自定义接口地址格式不对，需要以 http:// 或 https:// 开头' }
    if (!model) return { error: '自定义服务商还需要填写模型名' }
    return { provider: { id, name: '自定义服务商', endpoint, model }, key: String(req.headers['x-api-key'] || '').trim() }
  }
  const preset = PROVIDERS[id]
  if (!preset) return { error: `不支持的服务商：${id}` }
  const envKey =
    id === 'deepseek'
      ? process.env.DEEPSEEK_API_KEY
      : process.env.GLM_API_KEY || process.env.ZHIPU_API_KEY
  const key = String(req.headers['x-api-key'] || req.headers['x-deepseek-key'] || envKey || '').trim()
  if (!key) return { error: `还没有配置 ${preset.name} API Key` }
  return { provider: { id, ...preset }, key }
}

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

const errorMessageOf = (payload, fallbackText) => {
  let parsed = payload
  if (!parsed && fallbackText) {
    try {
      parsed = JSON.parse(fallbackText)
    } catch (error) {
      parsed = null
    }
  }
  if (parsed?.error) {
    if (typeof parsed.error === 'string') return parsed.error
    if (parsed.error.message) return String(parsed.error.message)
  }
  return parsed?.message || parsed?.msg || (fallbackText ? String(fallbackText).slice(0, 200) : '')
}

const explainProxyStatus = (status, payload, detail, provider) => {
  const message = errorMessageOf(payload, detail)
  if (status === 401) return 'API Key 无效或已失效，请重新填写'
  if (status === 402) return provider.id === 'deepseek' ? 'DeepSeek 账户余额不足' : message || '请求失败（402）'
  if (status === 429) return '请求太频繁了，稍微等一下再问'
  if (status >= 500) return `${provider.name} 服务暂时不可用，稍后再试`
  return message || `请求失败（${status}）`
}

const handleReal = async (req, res, provider, key, body) => {
  const controller = new AbortController()
  res.on('close', () => controller.abort())

  const makeData = (glmNoThinking) => ({
    model: provider.model,
    stream: false,
    temperature: 0.3,
    max_tokens: 1200,
    messages: body.messages,
    ...(Array.isArray(body.tools) && body.tools.length
      ? { tools: body.tools, tool_choice: body.tool_choice || 'auto' }
      : {}),
    ...(provider.id === 'glm' && !glmNoThinking ? { thinking: { type: 'disabled' } } : {}),
  })

  const requestUpstream = async (glmNoThinking) => {
    const response = await fetch(provider.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify(makeData(glmNoThinking)),
      signal: controller.signal,
    })
    const raw = await response.text()
    let payload = null
    try {
      payload = raw ? JSON.parse(raw) : null
    } catch (error) {
      /* 有些网关返回纯文本错误 */
    }
    return { response, raw, payload }
  }

  let result
  try {
    result = await requestUpstream(false)
  } catch (error) {
    if (controller.signal.aborted) return
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: `连不上 ${provider.name}：${error.message}` }))
    return
  }

  // GLM 默认关闭 thinking；接口不接受该字段时去掉重试一次，不把它暴露成错误
  if (provider.id === 'glm' && !result.response.ok && (result.response.status === 400 || result.response.status === 422)) {
    try {
      result = await requestUpstream(true)
    } catch (error) {
      if (controller.signal.aborted) return
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: `连不上 ${provider.name}：${error.message}` }))
      return
    }
  }

  const { response, raw, payload } = result
  if (!response.ok) {
    const message = explainProxyStatus(response.status, payload, raw, provider)
    res.writeHead(response.status, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: message }))
    return
  }

  const message = payload?.choices?.[0]?.message || {}
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
  const text = typeof message.content === 'string'
    ? message.content
    : Array.isArray(message.content)
      ? message.content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('')
      : ''
  const finish = payload?.choices?.[0]?.finish_reason || (toolCalls.length ? 'tool_calls' : 'stop')

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  })

  toolCalls.forEach((call, index) => {
    const args = call.function?.arguments || ''
    send(res, { tool: [{ index, id: call.id || `call_${Date.now()}_${index}`, name: call.function?.name }] })
    if (args) send(res, { tool: [{ index, args: typeof args === 'string' ? args : JSON.stringify(args) }] })
  })
  if (text) await streamText(res, text)
  send(res, { finish })
  send(res, { done: true })
  res.end()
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
  'Access-Control-Allow-Headers': 'content-type, x-chat-mock, x-deepseek-key, x-api-key, x-api-provider, x-api-endpoint, x-api-model',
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

  const resolved = resolveProvider(req)
  if (resolved.error) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: resolved.error }))
    return
  }

  await handleReal(req, res, resolved.provider, resolved.key, body)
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