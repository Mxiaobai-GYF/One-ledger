import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './icons.jsx'
import { isNativeShell } from './endpoints.js'
import {
  cancelAppUpdate,
  continueAppUpdate,
  listenAppUpdate,
  openExternalLink,
  startAppUpdate,
} from './native.js'
import { version as APP_VERSION } from '../package.json'

const RELEASES_API = 'https://api.github.com/repos/Mxiaobai-GYF/One-ledger/releases/latest'
const RELEASE_PAGE = 'https://github.com/Mxiaobai-GYF/One-ledger/releases'
const SEEN_KEY = 'ledger.versionSeen'
const BILLING_KEY = 'ledger.aiBillingNoticed'
const CHECKED_KEY = 'ledger.updateCheckedAt'
const FETCH_TIMEOUT = 9000

export const CURRENT_UPDATE = {
  version: APP_VERSION,
  title: '通知自动记账',
  notes: [
    '通知自动记账：安卓端监听微信、支付宝的支付结果通知，解析成待确认条目，核对金额与分类后手动点「录入」才写入账本；通知原文与解析结果只在本机保存，不上传网络，默认关闭。',
    '设置集中：首页右上角齿轮直达整页设置，AI、语音、自动记账、数据、关于五个标签一页收拢，打开时是圆角矩形放大的过渡动画。',
    '支出分类新增「其他」，原有分类不变。',
    '问一问 AI 汇总修复：每月分类汇总与列表合计口径一致，AI 回答的金额不再对不上账单。',
    '升级不丢数据：账本存储键（ledger.records.v3 / ledger.meta.v3）、AI 服务商与 Key、语音设置全部沿用，无需迁移。',
  ],
  billingNotice:
    '自 v1.2.0 起，AI 服务商改为由你自备 API Key：费用由对应服务商按实际用量收取，具体以服务商计费规则为准。标准离线语音免费；高精度语音模型需要一次性下载，识别在本机完成；系统语音可能联网，是否收费取决于手机厂商。请按需选择。',
}

const readStorage = (key) => {
  try {
    return window.localStorage.getItem(key)
  } catch (error) {
    return null
  }
}

const writeStorage = (key, value) => {
  try {
    window.localStorage.setItem(key, value)
  } catch (error) {
    /* 存储不可用时只是无法记住提醒状态 */
  }
}

export const normalizeVersion = (value) => {
  const match = String(value || '')
    .trim()
    .match(/^v?(\d+)\.(\d+)\.(\d+)/i)
  return match ? `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}` : ''
}

export const compareVersions = (left, right) => {
  const a = normalizeVersion(left).split('.').map(Number)
  const b = normalizeVersion(right).split('.').map(Number)
  if (a.length !== 3 || b.length !== 3) return 0
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1
  }
  return 0
}

const withTimeout = async (url, options = {}) => {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

export const fetchLatestRelease = async () => {
  const response = await withTimeout(RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`检查更新失败（${response.status}）`)
  const data = await response.json()
  const version = normalizeVersion(data.tag_name) || normalizeVersion(data.name)
  if (!version) throw new Error('更新信息里没有版本号')
  const assets = Array.isArray(data.assets) ? data.assets : []
  const apk = assets.find((item) => /-release\.apk$/i.test(item?.name || ''))
  const shaAsset = assets.find((item) => /\.apk\.sha256$/i.test(item?.name || ''))
  return {
    version,
    tag: data.tag_name || `v${version}`,
    title: data.name || `One记账 v${version}`,
    notes: String(data.body || '').trim(),
    htmlUrl: data.html_url || RELEASE_PAGE,
    publishedAt: data.published_at || '',
    apkUrl: apk?.browser_download_url || '',
    apkName: apk?.name || '',
    apkSize: Number(apk?.size) || 0,
    apkDigest: String(apk?.digest || '').replace(/^sha256:/i, '').toLowerCase(),
    shaUrl: shaAsset?.browser_download_url || '',
  }
}

/** 优先用 Release API 里的 digest；没有则读 .sha256 资源或更新说明中的摘要。 */
export const resolveApkSha256 = async (release) => {
  const hex = /^[a-f0-9]{64}$/i
  if (hex.test(release.apkDigest || '')) return release.apkDigest.toLowerCase()
  if (release.shaUrl) {
    try {
      const response = await withTimeout(release.shaUrl, { cache: 'no-store' })
      if (response.ok) {
        const match = (await response.text()).match(/[a-f0-9]{64}/i)
        if (match) return match[0].toLowerCase()
      }
    } catch (error) {
      /* 继续尝试从更新说明解析 */
    }
  }
  const notes = String(release.notes || '')
  const line = notes.split(/\r?\n/).find((item) => release.apkName && item.includes(release.apkName))
  const match = line?.match(/[a-f0-9]{64}/i)
  return match ? match[0].toLowerCase() : ''
}

const hasExistingLedger = () => {
  try {
    // 必须在本次启动首次写入空账本之前判断：键存在即视为老安装（允许是空账本）
    return window.localStorage.getItem('ledger.records.v3') !== null
  } catch (error) {
    return false
  }
}

const computeIntro = (existingInstall) => {
  const seen = readStorage(SEEN_KEY)
  const billingSeen = readStorage(BILLING_KEY)
  if (existingInstall && (seen !== APP_VERSION || billingSeen !== '1')) {
    return { release: CURRENT_UPDATE, billing: billingSeen !== '1' }
  }
  return null
}

export function useAppUpdates({ ready, onToast }) {
  const toastRef = useRef(onToast)
  toastRef.current = onToast
  const existingInstallRef = useRef(null)
  if (existingInstallRef.current === null) existingInstallRef.current = hasExistingLedger()
  const [intro, setIntro] = useState(() => computeIntro(existingInstallRef.current))
  const [available, setAvailable] = useState(null)
  const [sheet, setSheet] = useState(null)
  const [checking, setChecking] = useState(false)
  const [checkNote, setCheckNote] = useState('')
  const checkingRef = useRef(false)

  // 旧版本升级上来的：记录已看到的版本和费用提醒；全新安装则直接静默标记。
  const markCurrentSeen = useCallback(() => {
    writeStorage(SEEN_KEY, APP_VERSION)
    writeStorage(BILLING_KEY, '1')
  }, [])

  useEffect(() => {
    if (!ready) return
    if (!readStorage(SEEN_KEY) && !existingInstallRef.current) markCurrentSeen()
  }, [ready, markCurrentSeen])

  const runCheck = useCallback(async ({ manual = false } = {}) => {
    if (checkingRef.current) return null
    checkingRef.current = true
    setChecking(true)
    if (manual) setCheckNote('')
    writeStorage(CHECKED_KEY, String(Date.now()))
    try {
      const release = await fetchLatestRelease()
      if (compareVersions(release.version, APP_VERSION) <= 0) {
        if (manual) {
          setCheckNote('已是最新版本')
          toastRef.current?.('已是最新版本')
        }
        return null
      }
      if (manual) {
        setSheet({ kind: 'remote', release })
        setAvailable(null)
      } else {
        setAvailable(release)
      }
      return release
    } catch (error) {
      if (manual) {
        const message = '暂时无法检查更新，请稍后再试'
        setCheckNote(message)
        toastRef.current?.(message)
      }
      return null
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }, [])

  // 每次打开都静默查一次：有新版本只在顶栏挂一条弱提醒，不打断记账。
  useEffect(() => {
    if (!ready) return undefined
    const timer = window.setTimeout(() => {
      runCheck({ manual: false })
    }, 1400)
    return () => window.clearTimeout(timer)
  }, [ready, runCheck])

  const dismissIntro = useCallback(() => {
    markCurrentSeen()
    setIntro(null)
  }, [markCurrentSeen])

  const openRemote = useCallback((release) => {
    setSheet({ kind: 'remote', release })
    setAvailable(null)
  }, [])

  const closeSheet = useCallback(() => setSheet(null), [])

  const dismissVersion = useCallback(() => {
    setSheet(null)
    setAvailable(null)
  }, [])

  return {
    intro,
    dismissIntro,
    available,
    sheet,
    openRemote,
    closeSheet,
    dismissVersion,
    checking,
    checkNote,
    checkForUpdate: () => runCheck({ manual: true }),
  }
}

function UpdateNotes({ release }) {
  const notes = Array.isArray(release.notes) ? release.notes : []
  if (notes.length) {
    return (
      <ul className="update-notes">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    )
  }
  const text = String(release.notes || '').trim()
  return (
    <div className={`update-release__body${text ? '' : ' is-empty'}`}>
      {text || '这次更新主要修复问题并提升稳定性，详细内容可以在 GitHub Release 查看。'}
    </div>
  )
}

export function UpdateIntroDialog({ intro, onClose }) {
  const { release, billing } = intro
  return (
    <div className="overlay overlay--center update-overlay" role="presentation" onClick={onClose}>
      <div
        className="dialog update-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`已更新到 v${release.version}`}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="icon-btn update-dialog__close" aria-label="关闭更新说明" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
        <span className="dialog__badge">
          <Icon name="spark" size={18} />
        </span>
        <h2 className="dialog__title">已更新到 v{release.version}</h2>
        <p className="dialog__body">这次更新做了这些调整：</p>
        <UpdateNotes release={release} />
        {billing ? (
          <div className="update-billing" role="note">
            <strong>AI 服务费用提醒</strong>
            <p>{CURRENT_UPDATE.billingNotice}</p>
          </div>
        ) : null}
        <div className="dialog__actions">
          <button type="button" className="dialog__btn dialog__btn--primary" onClick={onClose}>
            知道了
          </button>
        </div>
      </div>
    </div>
  )
}

export function UpdateBanner({ release, onOpen, onLater }) {
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <div className="update-banner__text">
        <strong>发现新版本 v{release.version}</strong>
        <span>点开查看更新内容</span>
      </div>
      <div className="update-banner__actions">
        <button type="button" className="update-banner__primary" onClick={onOpen}>
          查看
        </button>
        <button type="button" className="update-banner__later" onClick={onLater}>
          稍后
        </button>
      </div>
      <button type="button" className="icon-btn update-banner__close" aria-label="关闭更新提醒" onClick={onLater}>
        <Icon name="close" size={13} />
      </button>
    </div>
  )
}

const formatBytes = (bytes) => {
  const value = Number(bytes) || 0
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
  if (value >= 1024) return `${Math.round(value / 1024)} KB`
  return value ? `${value} B` : ''
}

export function UpdateSheet({ release, onClose, onLater }) {
  const native = isNativeShell()
  const [phase, setPhase] = useState('idle')
  const [progress, setProgress] = useState({ percent: 0, bytes: 0, total: 0 })
  const [message, setMessage] = useState('')
  const busyRef = useRef(false)

  useEffect(() => {
    if (!native) return undefined
    let dead = false
    let handle = null
    listenAppUpdate((payload) => {
      if (dead) return
      const state = payload?.state || ''
      const nextPercent = Math.max(0, Math.min(100, Number(payload?.percent) || 0))
      if (state === 'downloading') {
        setPhase('downloading')
        setProgress({
          percent: nextPercent,
          bytes: Number(payload?.bytes) || 0,
          total: Number(payload?.total) || 0,
        })
        setMessage('')
      } else if (state === 'verifying') {
        setPhase('verifying')
        setMessage('下载完成，正在校验更新包…')
      } else if (state === 'installing') {
        setPhase('installing')
        setMessage('已调起系统安装器，请按提示确认安装。')
      } else if (state === 'permission_required') {
        setPhase('permission')
        setMessage('请在系统设置里允许安装未知来源应用，返回后点「继续安装」。')
      } else if (state === 'cancelled') {
        setPhase('idle')
        setProgress({ percent: 0, bytes: 0, total: 0 })
        setMessage('已取消下载。')
      } else if (state === 'error') {
        setPhase('error')
        setMessage(payload?.message || '更新失败，请稍后再试')
      }
    }).then((created) => {
      if (dead) created?.remove?.()
      else handle = created
    })
    return () => {
      dead = true
      handle?.remove?.()
    }
  }, [native])

  const startNativeUpdate = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setPhase('starting')
    setMessage('正在准备更新包…')
    try {
      if (!release.apkUrl || !release.apkName) {
        throw new Error('这个版本还没有可下载的 APK，请到 GitHub 查看')
      }
      const sha256 = await resolveApkSha256(release)
      if (!sha256) throw new Error('缺少更新包校验信息，请点「在 GitHub 查看」手动下载')
      const fileName = /^[A-Za-z0-9._-]+\.apk$/i.test(release.apkName) ? release.apkName : `OneLedger-${release.version}-release.apk`
      const result = await startAppUpdate({
        url: release.apkUrl,
        fileName,
        sha256,
        version: release.version,
      })
      if (result?.permissionRequired) {
        setPhase('permission')
        setMessage('请允许 One记账 安装未知来源应用，返回后继续。')
      } else if (result?.started === false) {
        throw new Error(result.message || '下载没有启动')
      } else {
        setPhase('downloading')
      }
    } catch (error) {
      setPhase('error')
      setMessage(error?.message || '下载启动失败')
    } finally {
      busyRef.current = false
    }
  }

  const continueInstall = async () => {
    setPhase('installing')
    setMessage('正在继续安装…')
    try {
      const result = await continueAppUpdate()
      if (result?.permissionRequired) {
        setPhase('permission')
        setMessage('还没有获得安装权限，请在系统设置里打开后再试。')
      } else if (result?.started === false) {
        throw new Error(result.message || '无法继续安装')
      }
    } catch (error) {
      setPhase('error')
      setMessage(error?.message || '无法继续安装')
    }
  }

  const handlePrimary = () => {
    if (!native) {
      openExternalLink(release.apkUrl || release.htmlUrl)
      return
    }
    if (phase === 'permission') continueInstall()
    else startNativeUpdate()
  }

  const downloading = phase === 'downloading'
  const verifying = phase === 'verifying'
  const busy = phase === 'starting' || downloading || verifying || phase === 'installing'
  const primaryLabel =
    phase === 'starting'
      ? '正在准备…'
      : phase === 'downloading'
        ? `下载中 ${progress.percent.toFixed(0)}%`
        : phase === 'verifying'
          ? '校验中…'
          : phase === 'installing'
            ? '正在打开安装器…'
            : phase === 'permission'
              ? '继续安装'
              : phase === 'error'
                ? '重试'
                : native
                  ? '下载并安装'
                  : '前往下载'

  return (
    <div className="overlay overlay--center update-overlay" role="presentation" onClick={onClose}>
      <div
        className="dialog update-dialog update-dialog--remote"
        role="dialog"
        aria-modal="true"
        aria-label={`发现新版本 v${release.version}`}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="icon-btn update-dialog__close" aria-label="关闭更新说明" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
        <span className="dialog__badge">
          <Icon name="spark" size={18} />
        </span>
        <h2 className="dialog__title">发现新版本 v{release.version}</h2>
        <p className="dialog__body">更新内容：</p>
        <UpdateNotes release={release} />
        {native ? (
          <div className="update-progress" aria-live="polite">
            <div className="update-progress__head">
              <span>{message || '下载完成后会自动校验并打开系统安装器。'}</span>
              {downloading ? <strong>{progress.percent.toFixed(0)}%</strong> : null}
            </div>
            {downloading ? (
              <>
                <div
                  className="download-bar"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress.percent)}
                >
                  <i style={{ width: `${progress.percent}%` }} />
                </div>
                <span className="update-progress__bytes">
                  {formatBytes(progress.bytes)} / {formatBytes(progress.total)}
                </span>
              </>
            ) : null}
          </div>
        ) : (
          <p className="settings-hint">下载和安装会打开浏览器的下载流程；APK 安装需要系统确认。</p>
        )}
        <div className="update-dialog__links">
          <button type="button" className="text-link" onClick={() => openExternalLink(release.htmlUrl || RELEASE_PAGE)}>
            在 GitHub 查看更新说明
          </button>
        </div>
        <div className="dialog__actions update-dialog__actions">
          {downloading ? (
            <button
              type="button"
              className="dialog__btn"
              onClick={async () => {
                try {
                  await cancelAppUpdate()
                } catch (error) {
                  /* 原生会发 cancelled 事件 */
                }
              }}
            >
              取消下载
            </button>
          ) : (
            <button
              type="button"
              className="dialog__btn"
              onClick={() => onLater(release.version)}
              disabled={phase === 'starting' || verifying}
            >
              稍后
            </button>
          )}
          <button
            type="button"
            className="dialog__btn dialog__btn--primary"
            onClick={handlePrimary}
            disabled={busy}
          >
            {primaryLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
