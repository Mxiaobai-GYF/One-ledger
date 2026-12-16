/**
 * 大模型服务商配置（BYOK）。
 * 每个服务商的 Key 分开保存；旧版 DeepSeek Key 首次读取时自动迁移。
 */

export const LEGACY_DEEPSEEK_KEY = 'ledger.deepseek.key'
export const PROVIDER_STORAGE = 'ledger.api.provider'
export const CUSTOM_STORAGE = 'ledger.api.custom'
export const ASR_MODE_STORAGE = 'ledger.asr.mode'

export const PROVIDERS = {
  glm: {
    id: 'glm',
    name: '智谱 GLM',
    short: 'GLM',
    tag: '免费 · 推荐',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4.7-flash',
    keyPlaceholder: '智谱 API Key',
    note: 'GLM-4.7-Flash 免费，200K 上下文，支持 Function Calling。免费层限 1 并发，已自动排队。',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    short: 'DeepSeek',
    tag: '付费',
    endpoint: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-chat',
    keyPlaceholder: 'sk-...',
    note: 'DeepSeek 官方接口，按量付费；原来的 Key 会自动沿用。',
  },
  custom: {
    id: 'custom',
    name: '自定义',
    short: '自定义',
    tag: 'OpenAI 兼容',
    endpoint: '',
    model: '',
    keyPlaceholder: 'API Key（本机服务可留空）',
    note: '需 OpenAI 兼容接口，支持 Function Calling。Kimi、通义、本地 Ollama / llama-server 等都可以。',
  },
}

export const PROVIDER_ORDER = ['glm', 'deepseek', 'custom']

const storage = () => {
  try {
    return window.localStorage
  } catch (error) {
    return null
  }
}

export const keyStorage = (provider) => `ledger.api.${provider}.key`

/** 旧版只有一个 DeepSeek Key：复制到新键名，旧键保留作只读备份，清除新 Key 时一并清除。 */
export const migrateLegacyKey = () => {
  const ls = storage()
  if (!ls) return
  try {
    const legacy = ls.getItem(LEGACY_DEEPSEEK_KEY) || ''
    const next = ls.getItem(keyStorage('deepseek'))
    if (legacy && !next) ls.setItem(keyStorage('deepseek'), legacy)
  } catch (error) {
    /* 无痕模式写不进去就算了 */
  }
}

export const readKey = (provider = 'deepseek') => {
  const ls = storage()
  if (!ls) return ''
  const id = PROVIDERS[provider] ? provider : 'deepseek'
  try {
    if (id === 'deepseek') {
      const next = ls.getItem(keyStorage('deepseek'))
      if (next) return next
      const legacy = ls.getItem(LEGACY_DEEPSEEK_KEY)
      if (legacy) {
        try {
          ls.setItem(keyStorage('deepseek'), legacy)
        } catch (error) {
          /* 本次会话仍可读取旧键 */
        }
        return legacy
      }
      return ''
    }
    return ls.getItem(keyStorage(id)) || ''
  } catch (error) {
    return ''
  }
}

export const saveKey = (provider, key) => {
  const ls = storage()
  if (!ls) return
  const id = PROVIDERS[provider] ? provider : 'deepseek'
  const clean = String(key || '').trim()
  try {
    if (clean) ls.setItem(keyStorage(id), clean)
    else {
      ls.removeItem(keyStorage(id))
      if (id === 'deepseek') ls.removeItem(LEGACY_DEEPSEEK_KEY)
    }
  } catch (error) {
    /* 无痕模式写不进去，本次会话仍可用 */
  }
}

const cleanEndpoint = (value) => String(value || '').trim().replace(/\/+$/, '')

/**
 * 自定义地址规则：填到 /v1（或任意接口前缀）会自动补上 /chat/completions；
 * 直接填完整的 /chat/completions 地址则原样使用。
 */
export const normalizeEndpoint = (value) => {
  const clean = cleanEndpoint(value)
  if (!clean) return ''
  if (/\/chat\/completions$/i.test(clean)) return clean
  return `${clean}/chat/completions`
}

export const validateEndpoint = (value) => {
  const clean = cleanEndpoint(value)
  if (!clean) return '请填写接口地址'
  try {
    const parsed = new URL(clean)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '接口地址必须以 http:// 或 https:// 开头'
  } catch (error) {
    return '接口地址格式不对，需要以 http:// 或 https:// 开头'
  }
  return ''
}

export const readCustomProvider = () => {
  const ls = storage()
  if (!ls) return { endpoint: '', model: '' }
  try {
    const parsed = JSON.parse(ls.getItem(CUSTOM_STORAGE) || '{}')
    return {
      endpoint: typeof parsed.endpoint === 'string' ? parsed.endpoint : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
    }
  } catch (error) {
    return { endpoint: '', model: '' }
  }
}

export const saveCustomProvider = ({ endpoint, model }) => {
  const ls = storage()
  if (!ls) return
  const clean = { endpoint: normalizeEndpoint(endpoint), model: String(model || '').trim() }
  try {
    if (clean.endpoint || clean.model) ls.setItem(CUSTOM_STORAGE, JSON.stringify(clean))
    else ls.removeItem(CUSTOM_STORAGE)
  } catch (error) {
    /* 忽略 */
  }
}

export const readProvider = () => {
  migrateLegacyKey()
  const ls = storage()
  try {
    const saved = ls?.getItem(PROVIDER_STORAGE)
    if (PROVIDERS[saved]) return saved
  } catch (error) {
    /* 忽略 */
  }
  // 老版本默认是 DeepSeek：已有旧 Key 就继续用它，新用户默认推荐免费的 GLM
  try {
    if (ls?.getItem(LEGACY_DEEPSEEK_KEY) || ls?.getItem(keyStorage('deepseek'))) return 'deepseek'
  } catch (error) {
    /* 忽略 */
  }
  return 'glm'
}

export const saveProvider = (provider) => {
  const ls = storage()
  if (!ls) return
  try {
    ls.setItem(PROVIDER_STORAGE, PROVIDERS[provider] ? provider : 'glm')
  } catch (error) {
    /* 忽略 */
  }
}

export const providerConfig = (provider, custom = readCustomProvider()) => {
  const preset = PROVIDERS[provider] || PROVIDERS.glm
  if (preset.id === 'custom') {
    return {
      ...preset,
      endpoint: normalizeEndpoint(custom.endpoint),
      model: String(custom.model || '').trim(),
    }
  }
  return { ...preset }
}

export const hasAnyKey = () => PROVIDER_ORDER.some((id) => Boolean(readKey(id)))

/** 语音档位：standard（内置流式）/ precise（下载 SenseVoice）/ system（系统语音兜底） */
export const readAsrMode = () => {
  try {
    const saved = window.localStorage.getItem(ASR_MODE_STORAGE)
    if (saved === 'standard' || saved === 'precise' || saved === 'system') return saved
  } catch (error) {
    /* 忽略 */
  }
  return 'standard'
}

export const saveAsrMode = (mode) => {
  try {
    if (mode === 'standard' || mode === 'precise' || mode === 'system') {
      window.localStorage.setItem(ASR_MODE_STORAGE, mode)
    }
  } catch (error) {
    /* 忽略 */
  }
}
