import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './icons.jsx'
import {
  PROVIDER_ORDER,
  PROVIDERS,
  readKey as readProviderKey,
  normalizeEndpoint,
  validateEndpoint,
} from './providers.js'
import { HIGH_MODEL } from './speechModels.js'
import { openExternalLink } from './native.js'

const GROUPS = [
  { id: 'ai', label: 'AI' },
  { id: 'voice', label: '语音' },
  { id: 'auto', label: '自动记账' },
  { id: 'data', label: '数据' },
  { id: 'about', label: '关于' },
]

const ASR_OPTIONS = [
  {
    id: 'standard',
    title: '标准',
    badge: '内置 · 离线',
    note: '轻量离线识别，随 App 打包，不需要下载，识别后自动加标点。',
  },
  {
    id: 'precise',
    title: '高精度',
    badge: '按需下载 · 离线',
    note: 'SenseVoiceSmall，按住说话、松手后识别并加标点；下载约 153 MB。',
  },
  {
    id: 'system',
    title: '系统语音',
    badge: '手机自带',
    note: '调用手机自带的语音识别；可能需要联网。',
  },
]

function formatModelSize(bytes) {
  const value = Number(bytes) || 0
  if (value >= 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`
  if (value >= 1024 * 1024) return `${Math.round(value / (1024 * 1024))} MB`
  if (value >= 1024) return `${Math.round(value / 1024)} KB`
  return `${value} B`
}

const OPEN_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const OPEN_MS = 300
const REDUCE_MS = 140

function prefersReduced() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch (error) {
    return false
  }
}

/**
 * 整页集中设置：AI / 语音 / 自动记账（占位）/ 数据（占位）/ 关于。
 * 打开时从入口元素（齿轮或按钮）的矩形放大到整屏，关闭时反向收回；内容层单独淡入，不随 scale 拉伸。
 */
export default function SettingsPage({
  group = 'ai',
  origin = null,
  native,
  providerId,
  custom,
  asrMode,
  standardInfo,
  highInfo,
  onStandardRetry,
  onHighDownload,
  onHighCancel,
  onHighDelete,
  appVersion,
  checkingUpdate,
  updateNote,
  onCheckUpdate,
  onSave,
  onClose,
  closeRef,
  toast,
}) {
  const [tab, setTab] = useState(group)
  const [chosen, setChosen] = useState(providerId)
  const [keys, setKeys] = useState(() => ({
    glm: readProviderKey('glm'),
    deepseek: readProviderKey('deepseek'),
    custom: readProviderKey('custom'),
  }))
  const [customDraft, setCustomDraft] = useState(() => ({
    endpoint: custom?.endpoint || '',
    model: custom?.model || '',
  }))
  const [mode, setMode] = useState(asrMode)
  const [visible, setVisible] = useState(false)
  const [formError, setFormError] = useState('')

  const [reduce] = useState(prefersReduced)
  const [phase, setPhase] = useState('enter')
  const phaseRef = useRef('enter')
  const lockedRef = useRef(true)
  const doneRef = useRef(false)
  const pushedRef = useRef(false)
  const timerRef = useRef(0)
  const unlockRef = useRef(0)
  const rootRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // 入口矩形 → 起始 transform（相对视口，transform-origin: top left）
  const geom = useMemo(() => {
    const vw = window.innerWidth || 360
    const vh = window.innerHeight || 640
    const hasRect = origin && origin.width > 0 && origin.height > 0
    const left = hasRect ? origin.left : vw - 62
    const top = hasRect ? origin.top : 14
    const width = hasRect ? origin.width : 44
    const height = hasRect ? origin.height : 44
    return {
      dx: left,
      dy: top,
      sx: width / vw,
      sy: height / vh,
      radius: Math.min(12, width / 2, height / 2),
    }
  }, [origin])

  const finish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    window.clearTimeout(timerRef.current)
    window.clearTimeout(unlockRef.current)
    if (pushedRef.current) {
      pushedRef.current = false
      try {
        window.history.back()
      } catch (error) {
        /* 忽略 */
      }
    }
    onCloseRef.current?.()
  }, [])

  const requestClose = useCallback(() => {
    if (doneRef.current || phaseRef.current === 'closing' || lockedRef.current) return
    phaseRef.current = 'closing'
    window.clearTimeout(unlockRef.current)
    if (pushedRef.current) {
      pushedRef.current = false
      try {
        window.history.back()
      } catch (error) {
        /* 忽略 */
      }
    }
    setPhase('closing')
    timerRef.current = window.setTimeout(finish, prefersReduced() ? REDUCE_MS + 40 : OPEN_MS + 60)
  }, [finish])

  // 暴露给 App 的 Android 返回键监听：先走收回动画，不退出 App
  useEffect(() => {
    if (!closeRef) return undefined
    closeRef.current = requestClose
    return () => {
      if (closeRef.current === requestClose) closeRef.current = null
    }
  }, [closeRef, requestClose])

  // 打开动画：双 rAF 让起始样式先落一帧，再过渡到 open
  useEffect(() => {
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (phaseRef.current !== 'enter') return
        phaseRef.current = 'open'
        setPhase('open')
        unlockRef.current = window.setTimeout(
          () => {
            lockedRef.current = false
          },
          prefersReduced() ? REDUCE_MS + 30 : OPEN_MS + 60,
        )
      })
    })
    return () => {
      cancelAnimationFrame(raf1)
      if (raf2) cancelAnimationFrame(raf2)
      window.clearTimeout(unlockRef.current)
    }
  }, [])

  // 浏览器/系统返回（popstate）、Esc 都触发收回
  useEffect(() => {
    try {
      window.history.pushState({ ...(window.history.state || {}), ledgerSettings: true }, '')
      pushedRef.current = true
    } catch (error) {
      pushedRef.current = false
    }
    const onPop = () => {
      const wasPushed = pushedRef.current
      pushedRef.current = false
      if (phaseRef.current !== 'closing') {
        if (wasPushed || phaseRef.current === 'enter' || phaseRef.current === 'open') {
          lockedRef.current = false
          requestClose()
        }
      }
    }
    const onKey = (event) => {
      if (event.key === 'Escape' || event.key === 'Esc') requestClose()
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('keydown', onKey)
    }
  }, [requestClose])

  // 锁定背景滚动 + 打开后焦点移入
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const node = rootRef.current
    if (node) {
      try {
        node.focus({ preventScroll: true })
      } catch (error) {
        node.focus()
      }
    }
    return () => {
      document.body.style.overflow = previous
      window.clearTimeout(timerRef.current)
      window.clearTimeout(unlockRef.current)
    }
  }, [])

  const onBgTransitionEnd = (event) => {
    if (event.target !== event.currentTarget) return
    if (phaseRef.current === 'closing') {
      finish()
    } else if (phaseRef.current === 'open') {
      lockedRef.current = false
      window.clearTimeout(unlockRef.current)
    }
  }

  // 收起态（入口矩形）与展开态（整屏）：打开 enter→open 过渡到展开态，收回 closing 过渡回收起态
  const collapsedStyle = {
    transform: `translate(${geom.dx}px, ${geom.dy}px) scale(${geom.sx}, ${geom.sy})`,
    borderRadius: `${geom.radius}px`,
  }
  const openTransition = `transform ${OPEN_MS}ms ${OPEN_EASE}, border-radius ${OPEN_MS}ms ${OPEN_EASE}`
  const bgStyle = reduce
    ? {
        opacity: phase === 'enter' || phase === 'closing' ? 0 : 1,
        transition: `opacity ${REDUCE_MS}ms ease`,
      }
    : phase === 'enter'
      ? collapsedStyle
      : phase === 'open'
        ? { transform: 'none', borderRadius: '0px', transition: openTransition }
        : { ...collapsedStyle, transition: openTransition }

  const selected = PROVIDERS[chosen] || PROVIDERS.glm
  const keyValue = keys[chosen] || ''

  const pickProvider = (id) => {
    setChosen(id)
    setVisible(false)
    setFormError('')
  }

  const submit = () => {
    if (chosen === 'custom') {
      const endpointError = validateEndpoint(customDraft.endpoint)
      if (endpointError) {
        setTab('ai')
        setFormError(endpointError)
        return
      }
      if (!customDraft.model.trim()) {
        setTab('ai')
        setFormError('请填写自定义服务的模型名，例如 moonshot-v1-8k')
        return
      }
    }
    setFormError('')
    onSave({
      providerId: chosen,
      keys: {
        glm: String(keys.glm || '').trim(),
        deepseek: String(keys.deepseek || '').trim(),
        custom: String(keys.custom || '').trim(),
      },
      custom: {
        endpoint: normalizeEndpoint(customDraft.endpoint),
        model: customDraft.model.trim(),
      },
      asrMode: mode,
    })
  }

  const highInstalled = Boolean(highInfo?.installed)
  const highState = highInfo?.state || 'idle'
  const highBusy = highState === 'downloading' || highState === 'verifying'
  const highPercent = Math.max(0, Math.min(100, Number(highInfo?.percent) || 0))

  const toastNode = toast ? <div className="toast settings-page__toast">{toast}</div> : null

  return (
    <div
      className="settings-page"
      data-phase={phase}
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="设置"
      tabIndex={-1}
    >
      <div className="settings-page__bg" style={bgStyle} onTransitionEnd={onBgTransitionEnd} aria-hidden="true" />
      <div className="settings-page__content" aria-hidden={phase === 'closing'}>
        <header className="settings-page__head">
          <button type="button" className="icon-btn settings-page__back" aria-label="返回" onClick={requestClose}>
            <Icon name="left" size={18} />
          </button>
          <h1 className="settings-page__title">设置</h1>
        </header>

        <nav className="settings-nav" role="tablist" aria-label="设置分组">
          {GROUPS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`settings-nav__tab${tab === item.id ? ' is-active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="settings-page__body" role="tabpanel" aria-label={GROUPS.find((item) => item.id === tab)?.label || '设置'}>
          {tab === 'ai' ? (
            <section className="settings-section" aria-label="AI 服务商">
              <h3 className="settings-section__title">AI 服务商</h3>
              <p className="settings-billing">
                AI 服务商由你自备 Key，对话费用由对应服务商按实际用量收取；不填 Key 时只使用本地规则，不产生 AI 调用费用。
              </p>
              <div className="provider-tabs" role="tablist" aria-label="选择 AI 服务商">
                {PROVIDER_ORDER.map((id) => {
                  const item = PROVIDERS[id]
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={chosen === id}
                      className={`provider-tab${chosen === id ? ' is-active' : ''}`}
                      onClick={() => pickProvider(id)}
                    >
                      <strong>{item.name}</strong>
                      <span>{item.tag}</span>
                    </button>
                  )
                })}
              </div>
              <p className="provider-note">{selected.note}</p>

              {chosen === 'custom' ? (
                <>
                  <label className="dialog__field">
                    <span>接口地址</span>
                    <input
                      className="dialog__input"
                      type="url"
                      value={customDraft.endpoint}
                      placeholder="https://api.moonshot.cn/v1"
                      spellCheck={false}
                      autoCapitalize="none"
                      onChange={(event) => {
                        setCustomDraft((draft) => ({ ...draft, endpoint: event.target.value }))
                        setFormError('')
                      }}
                    />
                  </label>
                  <label className="dialog__field">
                    <span>模型名</span>
                    <input
                      className="dialog__input"
                      type="text"
                      value={customDraft.model}
                      placeholder="moonshot-v1-8k"
                      spellCheck={false}
                      autoCapitalize="none"
                      onChange={(event) => {
                        setCustomDraft((draft) => ({ ...draft, model: event.target.value }))
                        setFormError('')
                      }}
                    />
                  </label>
                  <p className="settings-hint">
                    填到 /v1 会自动补全 /chat/completions；也可以直接填完整地址。需要接口支持 Function Calling；Kimi、通义、本地
                    Ollama / llama-server 都可以。
                  </p>
                </>
              ) : null}

              <label className="dialog__field">
                <span>
                  {selected.name} API Key
                  <em className="dialog__field-tag">{chosen === 'custom' ? '可留空' : '必填'}</em>
                </span>
                <div className="dialog__field-row">
                  <input
                    className="dialog__input"
                    type={visible ? 'text' : 'password'}
                    value={keyValue}
                    placeholder={selected.keyPlaceholder}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => {
                      const next = event.target.value
                      setKeys((previous) => ({ ...previous, [chosen]: next }))
                      setFormError('')
                    }}
                  />
                  <button type="button" className="dialog__ghost" onClick={() => setVisible((flag) => !flag)}>
                    {visible ? '隐藏' : '显示'}
                  </button>
                </div>
              </label>

              {chosen === 'glm' ? (
                <div className="glm-guide">
                  <div className="glm-guide__head">
                    <strong>没有 API Key？免费申领智谱 GLM</strong>
                    <span>推荐</span>
                  </div>
                  <ol>
                    <li>
                      打开{' '}
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => openExternalLink('https://open.bigmodel.cn')}
                      >
                        open.bigmodel.cn
                      </button>
                      ，用手机号注册并登录智谱开放平台（可能需实名认证）。
                    </li>
                    <li>进入控制台 →「API Keys」创建一把 Key，复制那串字符（通常只完整显示一次）。</li>
                    <li>回到这里粘贴到上面的输入框，点保存即可用。</li>
                  </ol>
                  <p>
                    免费额度以智谱官方为准；Key 只保存在这台设备。记账时只把问题与必要的账本摘要发给智谱；不填 Key
                    时问一问会走本地规则。
                  </p>
                </div>
              ) : null}

              {chosen === 'deepseek' ? (
                <p className="settings-hint">
                  DeepSeek 官方接口按量计费；旧版本的 DeepSeek Key 会自动沿用。只有 DeepSeek 会提示账户余额不足，其他服务商不会误报。
                </p>
              ) : null}

              {chosen === 'custom' && !keyValue.trim() ? (
                <p className="settings-hint">自定义服务商的 Key 可以留空（适合本机 Ollama 等不需要鉴权的接口）。</p>
              ) : null}

              {formError ? (
                <p className="dialog__error" role="alert">
                  {formError}
                </p>
              ) : null}
            </section>
          ) : null}

          {tab === 'voice' ? (
            native ? (
              <section className="settings-section voice-settings" aria-label="语音识别">
                <h3 className="settings-section__title">语音识别</h3>
                <div className="voice-cards" role="radiogroup" aria-label="选择语音识别档位">
                  {ASR_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={mode === option.id}
                      className={`voice-card${mode === option.id ? ' is-active' : ''}`}
                      onClick={() => setMode(option.id)}
                    >
                      <span className="voice-card__head">
                        <strong>{option.title}</strong>
                        <em>{option.badge}</em>
                      </span>
                      <span className="voice-card__note">{option.note}</span>
                    </button>
                  ))}
                </div>

                {mode === 'standard' ? (
                  <div className="model-panel">
                    <div className="model-panel__head">
                      <strong>标准模型</strong>
                      <span className="model-panel__state">
                        {standardInfo?.state === 'ready'
                          ? '已就绪 · 离线'
                          : standardInfo?.state === 'error'
                            ? '加载失败'
                            : '正在加载…'}
                      </span>
                    </div>
                    {standardInfo?.state === 'error' ? (
                      <>
                        <p className="model-panel__error">没加载起来：{standardInfo.message || '未知原因'}</p>
                        <button type="button" className="dialog__ghost" onClick={onStandardRetry}>
                          重新加载
                        </button>
                      </>
                    ) : (
                      <p className="settings-hint">模型随 App 打包，不需要下载；加载完成后点麦克风即可离线流式识别。</p>
                    )}
                  </div>
                ) : null}

                {mode === 'precise' ? (
                  <div className="model-panel">
                    <div className="model-panel__head">
                      <strong>高精度模型 · SenseVoiceSmall int8</strong>
                      <span className="model-panel__state">
                        {highInstalled
                          ? '已安装'
                          : highBusy
                            ? highState === 'verifying'
                              ? '校验中…'
                              : '下载中'
                            : highState === 'error'
                              ? '下载失败'
                              : highState === 'cancelled'
                                ? '已取消'
                                : '未安装'}
                      </span>
                    </div>

                    {highInstalled && !highBusy ? (
                      <>
                        <p className="settings-hint">
                          已安装 · 占用约 {formatModelSize(highInfo.installedBytes || HIGH_MODEL.installBytes)}。按住麦克风说话，松开后识别。
                        </p>
                        <button
                          type="button"
                          className="dialog__ghost"
                          onClick={() => {
                            if (window.confirm('删除后下次用高精度需要重新下载，确定删除？')) onHighDelete()
                          }}
                        >
                          删除模型
                        </button>
                      </>
                    ) : highBusy ? (
                      <>
                        {highState === 'downloading' ? (
                          <>
                            <div
                              className="download-bar"
                              role="progressbar"
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={Math.round(highPercent)}
                            >
                              <i style={{ width: `${highPercent}%` }} />
                            </div>
                            <p className="settings-hint">
                              {highPercent.toFixed(1)}% · {formatModelSize(highInfo.bytes)} /{' '}
                              {formatModelSize(highInfo.total || HIGH_MODEL.sizeBytes)}
                              {highInfo.source
                                ? ` · 来源 ${String(highInfo.source).replace(/^https?:\/\//, '').split('/')[0]}`
                                : ''}
                            </p>
                          </>
                        ) : (
                          <p className="settings-hint">下载完成，正在核对 SHA-256 并解压安装…</p>
                        )}
                        {highState === 'downloading' ? (
                          <button type="button" className="dialog__ghost" onClick={onHighCancel}>
                            取消下载
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <p className="model-panel__error">
                          {highState === 'error'
                            ? highInfo.message || '下载失败了，点下面重试'
                            : highState === 'cancelled'
                              ? '下载已取消，已下载的部分会保留。'
                              : `尚未下载（约 ${formatModelSize(HIGH_MODEL.sizeBytes)}，解压后约 ${formatModelSize(HIGH_MODEL.installBytes)}）`}
                        </p>
                        <button type="button" className="dialog__ghost" onClick={onHighDownload}>
                          {highState === 'error' ? '重试下载' : highState === 'cancelled' ? '继续下载' : '下载高精度模型'}
                        </button>
                      </>
                    )}

                    <p className="settings-hint">
                      支持断点续传与多源自动切换；校验不通过会自动删除。安装完成后，识别全程在本机进行。
                    </p>
                  </div>
                ) : null}

                {mode === 'system' ? (
                  <p className="settings-hint">
                    系统语音不占额外存储，但可能联网或使用厂商服务；识别的可用性与费用取决于手机系统设置。
                  </p>
                ) : null}
              </section>
            ) : (
              <p className="settings-hint">网页版暂不提供语音识别设置，请在安卓 App 内使用。</p>
            )
          ) : null}

          {tab === 'auto' ? (
            <section className="settings-section" aria-label="自动记账">
              <h3 className="settings-section__title">自动记账</h3>
              <div className="settings-placeholder">
                <strong>通知自动记账 · 下一轮接入</strong>
                <p>
                  通知自动记账将在下一轮接入：监听微信/支付宝支付通知 → 待确认 → 手动确认入账。当前版本尚未启用。
                </p>
              </div>
            </section>
          ) : null}

          {tab === 'data' ? (
            <section className="settings-section" aria-label="数据">
              <h3 className="settings-section__title">数据</h3>
              <ul className="settings-placeholder-list">
                <li>
                  <span>备份导出</span>
                  <em>暂未开放</em>
                </li>
                <li>
                  <span>导入恢复</span>
                  <em>暂未开放</em>
                </li>
                <li>
                  <span>CSV 导出</span>
                  <em>暂未开放</em>
                </li>
              </ul>
              <p className="settings-hint">备份与导出将在后续版本提供。</p>
            </section>
          ) : null}

          {tab === 'about' ? (
            <section className="settings-section" aria-label="关于">
              <h3 className="settings-section__title">关于</h3>
              <div className="settings-about">
                <div className="settings-about__row">
                  <span>One记账</span>
                  <strong>v{appVersion}</strong>
                </div>
                <div className="settings-about__row">
                  <span>版本更新</span>
                  <button type="button" className="text-link" onClick={onCheckUpdate} disabled={checkingUpdate}>
                    {checkingUpdate ? '正在检查…' : '检查更新'}
                  </button>
                </div>
                {updateNote ? <p className="settings-hint">{updateNote}</p> : null}
              </div>
            </section>
          ) : null}
        </div>

        {tab === 'ai' || tab === 'voice' ? (
          <div className="settings-page__foot">
            <button type="button" className="dialog__btn dialog__btn--primary settings-page__save" onClick={submit}>
              保存
            </button>
          </div>
        ) : null}
      </div>
      {toastNode}
    </div>
  )
}
