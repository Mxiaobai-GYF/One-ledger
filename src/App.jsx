import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './icons.jsx'
import Splash, { OneMark } from './splash.jsx'
import RollingMoney from './RollingNumber.jsx'
import DateTimePicker from './DateTimePicker.jsx'
import { TOOLS, runTool } from './tools.js'
import { asrStatus, normalizeVoice, startRecording, transcribeAudio } from './voice.js'
import { buildDataset, buildSystemPrompt, streamAnswer } from './api.js'
import { isNativeShell } from './endpoints.js'
import { fetchWord } from './words.js'
import { UpdateBanner, UpdateIntroDialog, UpdateSheet, useAppUpdates } from './updates.jsx'
import { version as APP_VERSION } from '../package.json'
import {
  nativeSpeechAvailable,
  startNativeSpeech,
  tapHaptic,
  prepareStandardSpeech,
  startSherpaSpeech,
  speechDownloadStatus,
  downloadHighModel,
  cancelHighDownload,
  deleteHighModel,
  openExternalLink,
} from './native.js'
import {
  PROVIDER_ORDER,
  PROVIDERS,
  providerConfig,
  readProvider,
  saveProvider,
  readKey as readProviderKey,
  saveKey as saveProviderKey,
  readCustomProvider,
  saveCustomProvider,
  normalizeEndpoint,
  validateEndpoint,
  readAsrMode,
  saveAsrMode,
} from './providers.js'
import { HIGH_MODEL } from './speechModels.js'
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  TIME_NOW,
  TODAY,
  SUGGESTED_QUESTIONS,
  answerQuestion,
  barSeries,
  buildDemoRecords,
  buildInsight,
  byType,
  categoryOf,
  categoryTotals,
  compactAmount,
  elapsedDivisor,
  formatPercent,
  fullTimeLabel,
  groupByDay,
  inPeriod,
  mdLabel,
  money,
  percentOf,
  periodOf,
  round2,
  shiftPeriod,
  signedAmount,
  sum,
  timeLabel,
  weekdayName,
} from './data.js'

const STORAGE_KEY = 'ledger.records.v3'
const META_KEY = 'ledger.meta.v3'
const TABS = [
  { id: 'home', label: '首页', icon: 'overview', hint: '总额与每日流水' },
  { id: 'bills', label: '账单', icon: 'list', hint: '按周 / 月 / 年翻账' },
  { id: 'stats', label: '统计', icon: 'chart', hint: '趋势与分类占比' },
  { id: 'chat', label: '问一问', icon: 'chat', hint: '说话记账、问数据' },
]
const KIND_TABS = [
  { id: 'week', label: '周' },
  { id: 'month', label: '月' },
  { id: 'year', label: '年' },
]

const readMeta = () => {
  try {
    return JSON.parse(window.localStorage.getItem(META_KEY) || '{}')
  } catch (error) {
    return {}
  }
}

// 每个月自动重置：跨月后当前月账单清空，历史月份保留（在挂载副作用里执行，避免 StrictMode 双调用读到已改写的元信息）
const loadRecords = () => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null')
    if (Array.isArray(parsed)) return parsed
  } catch (error) {
    /* 忽略损坏的本地数据 */
  }
  // 第一次打开就是空账本，演示数据在「···」里手动载入
  return []
}

const todayISO = TODAY
const nowTime = TIME_NOW
const pressProps = (onActivate, label) => ({
  role: 'button',
  tabIndex: 0,
  'aria-label': label,
  onClick: onActivate,
  onKeyDown: (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onActivate()
    }
  },
})

const CURRENT_YEAR = TODAY.slice(0, 4)
const CURRENT_MONTH = Number(TODAY.slice(5, 7))
const PAGES = ['home', 'bills', 'stats', 'chat']

const pageFromHash = () => {
  const raw = window.location.hash.replace(/^#\/?/, '')
  return PAGES.includes(raw) ? raw : 'home'
}

/* ---------------- 磁吸 + 果冻手感 ---------------- */

const useMagnetic = () => {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    // 触屏没有 hover，磁吸只会让点按发抖，直接关掉
    if (window.matchMedia('(hover: none)').matches) return undefined
    let frame = 0
    let current = null
    let base = null

    const rest = (el) => {
      if (!el) return
      el.style.setProperty('--mx', '0px')
      el.style.setProperty('--my', '0px')
    }

    const shiftOf = (el) => {
      const value = getComputedStyle(el).transform
      if (!value || value === 'none') return { x: 0, y: 0 }
      const parts = value.match(/matrix(3d)?\(([^)]+)\)/)
      if (!parts) return { x: 0, y: 0 }
      const nums = parts[2].split(',').map(Number)
      const is3d = Boolean(parts[1])
      return { x: nums[is3d ? 12 : 4] || 0, y: nums[is3d ? 13 : 5] || 0 }
    }

    // 记录元素「未位移」时的盒子，磁吸计算永远基于这个稳定盒子，
    // 否则元素一动命中框跟着动，边缘就会来回抖。
    const measure = (el) => {
      const rect = el.getBoundingClientRect()
      const shift = shiftOf(el)
      return {
        left: rect.left - shift.x,
        top: rect.top - shift.y,
        width: rect.width,
        height: rect.height,
      }
    }

    const pick = (node) => {
      const el = node instanceof Element ? node.closest('button, [role="button"], .nav-item') : null
      if (!el) return null
      if (el.closest('.keypad, .segmented, .cat-grid, .day-grid, .rows, .chat__suggest, .menu, .overlay')) return null
      return el
    }

    const inside = (x, y) => {
      if (!base) return false
      return x >= base.left && x <= base.left + base.width && y >= base.top && y <= base.top + base.height
    }

    const onOver = (event) => {
      const el = pick(event.target)
      if (el === current) return
      if (current) rest(current)
      current = el
      base = el ? measure(el) : null
    }

    const onMove = (event) => {
      if (!current || !base) return
      if (frame) cancelAnimationFrame(frame)
      const { clientX, clientY } = event
      frame = requestAnimationFrame(() => {
        const reach = Math.min(7, base.width / 10)
        const dx = ((clientX - (base.left + base.width / 2)) / Math.max(base.width / 2, 1)) * reach
        const dy = ((clientY - (base.top + base.height / 2)) / Math.max(base.height / 2, 1)) * reach * 0.75
        current.style.setProperty('--mx', `${dx.toFixed(2)}px`)
        current.style.setProperty('--my', `${dy.toFixed(2)}px`)
      })
    }

    const onOut = (event) => {
      if (!current) return
      if (event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return
      // 元素被自己吸走后会触发假的 pointerout：指针其实还在原盒子里，忽略它
      if (inside(event.clientX, event.clientY)) return
      rest(current)
      current = null
      base = null
    }

    window.addEventListener('pointerover', onOver, { passive: true })
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerout', onOut, { passive: true })
    return () => {
      window.removeEventListener('pointerover', onOver)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerout', onOut)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])
}

export default function App() {
  // 安卓返回键：不在首页就先回首页，在首页才真的退出
  useEffect(() => {
    if (!isNativeShell()) return undefined
    let handle = null
    let dead = false
    import('@capacitor/app')
      .then(({ App: CapApp }) =>
        CapApp.addListener('backButton', () => {
          const hash = window.location.hash
          if (hash && hash !== '#/' && hash !== '#') window.history.back()
          else CapApp.exitApp()
        }),
      )
      .then((created) => {
        if (dead) created?.remove?.()
        else handle = created
      })
      .catch(() => {})
    return () => {
      dead = true
      handle?.remove?.()
    }
  }, [])

  const [records, setRecords] = useState(loadRecords)
  const [page, setPage] = useState(pageFromHash)
  const [type, setType] = useState('expense')
  const [kind, setKind] = useState('month')
  const [anchor, setAnchor] = useState(todayISO)
  const [sheet, setSheet] = useState(null)
  useMagnetic()
  const [toast, setToast] = useState('')
  const [navOpen, setNavOpen] = useState(false)
  const [navClosing, setNavClosing] = useState(false)
  const [dockSide, setDockSide] = useState(() => {
    try {
      return window.localStorage.getItem('ledger.dock.side') === 'left' ? 'left' : 'right'
    } catch (error) {
      return 'right'
    }
  })
  const [dockRatio, setDockRatio] = useState(() => {
    try {
      const raw = Number(window.localStorage.getItem('ledger.dock.ratio'))
      return raw > 0.05 && raw < 0.95 ? raw : 0.62
    } catch (error) {
      return 0.62
    }
  })

  const dockRef = useRef(null)
  const bottomDockRef = useRef(null)
  const dragRef = useRef(null)
  const suppressRef = useRef(false)
  const [dragging, setDragging] = useState(false)

  const closeNav = useCallback(() => {
    setNavClosing(true)
    window.setTimeout(() => {
      setNavOpen(false)
      setNavClosing(false)
    }, 200)
  }, [])

  const onDockDown = (event) => {
    const el = dockRef.current
    if (!el) return
    suppressRef.current = false
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      rect: el.getBoundingClientRect(),
      moved: false,
    }
  }

  const onDockMove = (event) => {
    const drag = dragRef.current
    const el = dockRef.current
    if (!drag || !el) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 8) {
      drag.moved = true
      suppressRef.current = true
      setDragging(true)
    }
    drag.dx = dx
    drag.dy = dy
    if (!drag.moved) return
    el.style.transform = `translate(${dx}px, ${dy}px)`
  }

  const onDockUp = () => {
    const drag = dragRef.current
    const el = dockRef.current
    dragRef.current = null
    setDragging(false)
    if (!drag || !drag.moved || !el) return
    el.style.transform = ''
    const left = drag.rect.left + (drag.dx || 0)
    const top = drag.rect.top + (drag.dy || 0)
    const side = left + drag.rect.width / 2 < window.innerWidth / 2 ? 'left' : 'right'
    const ratio = Math.min(Math.max((top + drag.rect.height / 2) / window.innerHeight, 0.12), 0.82)
    setDockSide(side)
    setDockRatio(ratio)
    try {
      window.localStorage.setItem('ledger.dock.side', side)
      window.localStorage.setItem('ledger.dock.ratio', String(ratio))
    } catch (error) {
      /* 忽略 */
    }
  }

  const [moreOpen, setMoreOpen] = useState(false)
  const [wipeOpen, setWipeOpen] = useState(false)
  const pageRef = useRef(null)

  // 网页的返回键、安卓的返回手势都会改 hash，这里跟上状态，别让页面和地址不一致
  useEffect(() => {
    const sync = () => {
      setPage(pageFromHash())
      setSheet(null)
      setMoreOpen(false)
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  // 底部悬浮按钮组的高度实测写进 CSS 变量，不同机型都不会压住最后一张卡
  useEffect(() => {
    const measure = () => {
      const height = bottomDockRef.current?.offsetHeight
      if (height) document.documentElement.style.setProperty('--dock-h', `${Math.round(height)}px`)
    }
    measure()
    const timer = window.setTimeout(measure, 300)
    window.addEventListener('resize', measure)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', measure)
    }
  }, [page])

  // 切页时重新播放入场动画（不重新挂载，页面内部状态不会被清掉）
  useEffect(() => {
    const el = pageRef.current
    if (!el) return
    el.classList.remove('page-in')
    void el.offsetWidth
    el.classList.add('page-in')
  }, [page])

  const [splash, setSplash] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 'off'
      : 'in',
  )
  const [splashKey, setSplashKey] = useState(0)
  const updates = useAppUpdates({ ready: splash === 'off', onToast: setToast })

  // 开屏：描完 2350ms 再淡出，淡出结束就卸载
  useEffect(() => {
    if (splash !== 'in') return undefined
    const timer = window.setTimeout(() => setSplash('out'), 2350)
    return () => window.clearTimeout(timer)
  }, [splash, splashKey])

  useEffect(() => {
    if (splash !== 'out') return undefined
    const timer = window.setTimeout(() => setSplash('off'), 520)
    return () => window.clearTimeout(timer)
  }, [splash])

  useEffect(() => {
    if (splash === 'off') return undefined
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [splash])

  const playSplash = () => {
    setSplashKey((value) => value + 1)
    setSplash('in')
  }

  // 开屏播到一半连点两下：进入与自然结束相同的渐隐分支，不硬切、不闪屏
  const skipSplash = useCallback(() => {
    setSplash((current) => (current === 'in' ? 'out' : current))
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records))
    } catch (error) {
      /* 存储不可用时退化为内存态 */
    }
  }, [records])

  useEffect(() => {
    const monthKey = TODAY.slice(0, 7)
    const meta = readMeta()
    if (meta.month && meta.month !== monthKey) {
      setRecords((prev) => prev.filter((item) => item.date.slice(0, 7) !== monthKey))
    }
    try {
      window.localStorage.setItem(META_KEY, JSON.stringify({ month: monthKey }))
    } catch (error) {
      /* 忽略存储失败 */
    }
  }, [])


  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(''), 2200)
    return () => window.clearTimeout(timer)
  }, [toast])

  const period = useMemo(() => periodOf(kind, anchor), [kind, anchor])
  const homePeriod = useMemo(() => periodOf('month', todayISO), [])
  const homeRecords = useMemo(() => inPeriod(records, homePeriod), [records, homePeriod])

  const saveRecord = (draft) => {
    const isNew = !records.some((item) => item.id === draft.id)
    setRecords((list) => (isNew ? [draft, ...list] : list.map((item) => (item.id === draft.id ? draft : item))))
    setSheet(null)
    setToast(isNew ? '已记账' : '已保存修改')
    tapHaptic('medium')
  }

  const deleteRecord = (id) => {
    setRecords((list) => list.filter((item) => item.id !== id))
    setSheet(null)
    setToast('已舍弃该笔')
  }

  const go = (next) => {
    if (next !== page) tapHaptic('light')
    setPage(next)
    setSheet(null)
    setMoreOpen(false)
    const hash = next === 'home' ? '#/' : `#/${next}`
    if (window.location.hash !== hash) window.location.hash = hash
  }

  const monthKey = TODAY.slice(0, 7)
  const monthRows = records.filter((item) => item.date.slice(0, 7) === monthKey)

  const seedDemo = () => {
    const demo = buildDemoRecords()
    setRecords(demo)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(demo))
    window.localStorage.setItem(META_KEY, JSON.stringify({ month: TODAY.slice(0, 7) }))
    setMoreOpen(false)
    setToast(`已载入 ${demo.length} 条演示记录`)
    tapHaptic('medium')
  }

  const wipeMonth = () => {
    const removed = monthRows.length
    setRecords((list) => list.filter((item) => item.date.slice(0, 7) !== monthKey))
    setWipeOpen(false)
    setToast(removed ? `已清空本月 ${removed} 条记录` : '本月本来就没有记录')
  }

  const openRecord = (id) => setSheet({ kind: 'record', id })
  const openCategory = (catId) => setSheet({ kind: 'category', catId })
  const openForm = (record) => setSheet({ kind: 'form', record: record || null })

  return (
    <div className={`shell shell--dock-${dockSide}`}>
      {splash !== 'off' && <Splash key={splashKey} phase={splash} onSkip={skipSplash} />}
      {/* 透明状态栏下的一层柔化，保证内容滚到底下时时钟依然看得清 */}
      <div className="status-scrim" aria-hidden="true" />

      <Sidebar
        page={page}
        onNav={(next) => {
          if (next === 'bills') setKind('month')
          go(next)
        }}
        records={records}
        onAdd={() => openForm(null)}
      />

      {navOpen && (
        <div
          className={`drawer-layer${navClosing ? ' is-closing' : ''}`}
          role="presentation"
          onClick={closeNav}
        >
          <aside
            className={`drawer drawer--${dockSide}${navClosing ? ' is-closing' : ''}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="drawer__brand">
              <img className="drawer__logo" src="./one.png" alt="" width="40" height="40" />
              <span className="brand-text">
                <strong>One Ledger</strong>
                <em>{CURRENT_YEAR} 年</em>
              </span>
            </div>

            <nav className="nav nav--drawer">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`nav-item${page === tab.id ? ' is-active' : ''}`}
                  onClick={() => {
                    if (tab.id === 'bills') setKind('month')
                    closeNav()
                    go(tab.id)
                  }}
                >
                  <Icon name={tab.icon} size={18} />
                  <span>{tab.label}</span>
                  <em>{tab.hint}</em>
                </button>
              ))}
            </nav>

            <div className="drawer__stats">
              <div>
                <span>本月支出</span>
                <strong>¥{money(sum(byType(records.filter((item) => item.date.slice(0, 7) === TODAY.slice(0, 7)), 'expense')))}</strong>
              </div>
            </div>

            <div className="drawer__foot">
              <WordCard compact />
              <p className="side-foot">本地存储 · 无账号 · 可离线</p>
            </div>
          </aside>
        </div>
      )}

      <nav
        ref={dockRef}
        className={`side-pill side-pill--${dockSide}${dragging ? ' is-dragging' : ''}`}
        style={{ top: `${dockRatio * 100}%` }}
        onPointerDown={onDockDown}
        onPointerMove={onDockMove}
        onPointerUp={onDockUp}
        onPointerCancel={onDockUp}
      >
        <button
          type="button"
          className="side-pill__btn"
          aria-label="打开侧边抽屉"
          onClick={() => {
            if (suppressRef.current) {
              suppressRef.current = false
              return
            }
            tapHaptic('light')
            setNavOpen(true)
            setNavClosing(false)
          }}
        >
          <Icon name="list" size={19} />
        </button>
      </nav>

      {page !== 'chat' && (
        <nav className="dock" ref={bottomDockRef}>
          <button
            type="button"
            className="dock__btn dock__btn--solid"
            onClick={() => {
              tapHaptic('light')
              openForm(null)
            }}
          >
            <Icon name="plus" size={18} />
            记一笔
          </button>
          <button
            type="button"
            className="dock__btn dock__btn--ghost"
            onClick={() => {
              tapHaptic('light')
              go('chat')
            }}
          >
            <Icon name="chat" size={18} />
            问一问
          </button>
        </nav>
      )}

      <main className="main" ref={pageRef}>
        {page === 'home' && (
          <HomePage
            records={records}
            monthRecords={homeRecords}
            period={homePeriod}
            onAll={() => {
              setType('expense')
              setKind('month')
              setAnchor(todayISO)
              go('bills')
            }}
            onOpenRecord={openRecord}
            onOpenCategory={openCategory}
            onAdd={() => openForm(null)}
            onChat={() => go('chat')}
            moreOpen={moreOpen}
            onMore={() => setMoreOpen((value) => !value)}
            onWipe={() => {
              setMoreOpen(false)
              setWipeOpen(true)
            }}
            onSplash={playSplash}
            onReset={seedDemo}
            toast={toast}
          />
        )}

        {(page === 'bills' || page === 'stats') && (
          <LedgerPage
            mode={page === 'stats' ? 'charts' : 'list'}
            records={records}
            type={type}
            setType={setType}
            kind={kind}
            setKind={setKind}
            anchor={anchor}
            setAnchor={setAnchor}
            period={period}
            onToggleMode={() => go(page === 'stats' ? 'bills' : 'stats')}
            onOpenRecord={openRecord}
            onOpenCategory={openCategory}
            onAdd={() => openForm(null)}
          />
        )}

        {page === 'chat' && (
          <ChatPage
            records={records}
            onRecords={setRecords}
            go={go}
            appVersion={APP_VERSION}
            checkingUpdate={updates.checking}
            updateNote={updates.checkNote}
            onCheckUpdate={() => updates.checkForUpdate()}
          />
        )}
      </main>

      {sheet && sheet.kind === 'category' && (
        <CategoryDrawer
          catId={sheet.catId}
          records={records}
          period={page === 'home' ? homePeriod : period}
          type={page === 'home' ? null : type}
          onClose={() => setSheet(null)}
          onOpenRecord={openRecord}
        />
      )}

      {sheet && sheet.kind === 'record' && (
        <RecordSheet
          record={records.find((item) => item.id === sheet.id)}
          onClose={() => setSheet(null)}
          onEdit={(record) => openForm(record)}
          onDelete={deleteRecord}
        />
      )}

      {sheet && sheet.kind === 'form' && (
        <FormDrawer
          record={sheet.record}
          records={records}
          onClose={() => setSheet(null)}
          onSave={saveRecord}
          onDelete={deleteRecord}
        />
      )}

      {wipeOpen && (
        <WipeDialog
          count={monthRows.length}
          expense={sum(byType(monthRows, 'expense'))}
          income={sum(byType(monthRows, 'income'))}
          monthLabel={`${TODAY.slice(0, 4)} 年 ${Number(TODAY.slice(5, 7))} 月`}
          onCancel={() => setWipeOpen(false)}
          onConfirm={wipeMonth}
        />
      )}

      {splash === 'off' && updates.intro && (
        <UpdateIntroDialog intro={updates.intro} onClose={updates.dismissIntro} />
      )}
      {splash === 'off' && updates.available && !updates.intro && !updates.sheet && (
        <UpdateBanner
          release={updates.available}
          onOpen={() => updates.openRemote(updates.available)}
          onLater={updates.dismissVersion}
        />
      )}
      {splash === 'off' && updates.sheet && (
        <UpdateSheet release={updates.sheet.release} onClose={updates.closeSheet} onLater={updates.dismissVersion} />
      )}
    </div>
  )
}

/* ---------------- 侧边栏 ---------------- */

function Sidebar({ page, onNav, records, onAdd }) {
  const month = periodOf('month', todayISO)
  const monthRecords = inPeriod(records, month)
  const expense = sum(byType(monthRecords, 'expense'))
  const income = sum(byType(monthRecords, 'income'))

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <OneMark width={29} stroke={32} ink="currentColor" />
        </span>
        <span className="brand-text">
          <strong>One Ledger</strong>
          <em>{CURRENT_YEAR} 年</em>
        </span>
      </div>

      <nav className="nav">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`nav-item${page === tab.id ? ' is-active' : ''}`}
            onClick={() => onNav(tab.id)}
          >
            <Icon name={tab.icon} size={17} />
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      <div className="side-summary">
        <p className="side-summary__label">{month.label}结余</p>
        <p className="side-summary__value">
          <RollingMoney value={round2(income - expense)} prefix="¥" label="结余" />
        </p>
        <div className="side-summary__row">
          <span>支出 ¥{money(expense)}</span>
          <span>收入 ¥{money(income)}</span>
        </div>
      </div>

      <button type="button" className="side-add" onClick={onAdd}>
        <Icon name="plus" size={16} />
        记一笔
      </button>
      <p className="side-foot">本地存储 · 无账号</p>
    </aside>
  )
}

/* ---------------- 首页 ---------------- */

function HomePage({
  records,
  monthRecords,
  period,
  onAll,
  onOpenRecord,
  onOpenCategory,
  onAdd,
  onChat,
  moreOpen,
  onMore,
  onWipe,
  onReset,
  onSplash,
  toast,
}) {
  const expense = byType(monthRecords, 'expense')
  const income = byType(monthRecords, 'income')
  const total = sum(expense)
  const incomeTotal = sum(income)
  const todayExpense = sum(expense.filter((item) => item.date === todayISO))
  const todayIncome = sum(income.filter((item) => item.date === todayISO))
  const avg = round2(total / elapsedDivisor(period))
  const groups = groupByDay(monthRecords)
  const insight = buildInsight(records)
  const miniBars = barSeries(period, expense).filter((bar) => bar.key <= todayISO).slice(-14)
  const miniMax = Math.max(...miniBars.map((bar) => bar.amount), 1)

  const receiptTotal = total

  return (
    <div className="home">
      <header className="home-head">
        <div>
          <div className="home-brand">
            <img className="home-brand__logo" src="./one.png" alt="" width="34" height="34" />
            <span className="home-brand__text">
              <strong>One Ledger</strong>
              <em>每一笔都有迹可循</em>
            </span>
          </div>
          <p className="home-head__eyebrow">
            {CURRENT_YEAR} · {CURRENT_MONTH} 月
          </p>
          <h1>我的账单</h1>
          <p className="home-head__sub">{expense.length} 条记账 · 支出 ¥{money(total)}</p>
        </div>
        <div className="home-head__right">
          <div className="ticket" aria-hidden="true">
            <div className="ticket__top">
              <span>¥{money(receiptTotal)}</span>
              <em>本月</em>
            </div>
            <div className="ticket__rows">
              <span />
              <span />
              <span />
            </div>
            <div className="ticket__barcode" />
          </div>
          <div className="more-wrap">
            <button type="button" className="icon-btn" onClick={onMore} aria-label="更多">
              <Icon name="more" size={18} />
            </button>
            {moreOpen && (
              <div className="menu">
                <button type="button" className="menu__danger" onClick={onWipe}>
                  清空本月账单…
                </button>
                <button type="button" onClick={onReset}>
                  载入演示数据
                </button>
                <button type="button" onClick={onSplash}>
                  重播开屏动画
                </button>
                <button type="button" onClick={onAdd}>
                  记一笔
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {monthRecords.length > 0 && (
      <section className="insight" role="status">
        <span className="insight__icon">
          <Icon name={categoryOf(insight.cat).icon} size={18} />
        </span>
        <div>
          <p className="insight__title">
            {categoryOf(insight.cat).name}
            <em>{insight.title.replace(categoryOf(insight.cat).name, '') || '消费提醒'}</em>
          </p>
          <p className="insight__body">{insight.body}</p>
        </div>
        <span className="insight__tag">AI</span>
      </section>
      )}

      <section className="overview">
        <div className="card card--main is-clickable" {...pressProps(onAll, '查看本月支出明细')}>
          <div className="card__head">
            <span>{period.label}总支出</span>
            <span className="link-ghost">
              全部明细
              <Icon name="right" size={12} />
            </span>
          </div>
          <p className="hero-amount">
            <span className="hero-amount__unit">¥</span>
            <RollingMoney value={total} prefix="" label={`${period.label}总支出`} />
          </p>
          <div className="today-row">
            <div>
              <span>今日支出</span>
              <strong className={todayExpense > 0 ? 'neg' : ''}>
                <RollingMoney value={todayExpense} prefix={`${todayExpense > 0 ? '-' : ''}¥`} label="今日支出" />
              </strong>
            </div>
            <div>
              <span>今日收入</span>
              <strong className="pos">
                <RollingMoney value={todayIncome} prefix="¥" label="今日收入" />
              </strong>
            </div>
          </div>
        </div>

        <div className="card card--side is-clickable" {...pressProps(onAll, '查看日均支出明细')}>
          <div className="card__head">
            <span>{period.label}日均支出</span>
            <span className="chip-soft">{elapsedDivisor(period)} 天</span>
          </div>
          <div className="avg-row">
            <p className="avg-amount">
              <RollingMoney value={avg} prefix="¥" label={`${period.label}日均支出`} />
            </p>
            <MiniBars bars={miniBars} max={miniMax} />
          </div>
          <p className="card__foot">
            本月收入 ¥{money(incomeTotal)} · 结余 ¥{money(round2(incomeTotal - total))}
          </p>
        </div>
      </section>

      <section className="block">
        <div className="block__head">
          <h2>{Number(period.start.slice(5, 7))}月账单</h2>
          <button type="button" className="link-ghost" onClick={onAll}>
            全部
            <Icon name="right" size={13} />
          </button>
        </div>
        {groups.length ? (
          <div className="day-grid">
            {groups.map((group) => (
              <DayCard key={group.date} group={group} onOpenRecord={onOpenRecord} />
            ))}
          </div>
        ) : (
          <div className="empty-state card">
            <span className="empty-state__icon">
              <Icon name="receipt" size={22} />
            </span>
            <p className="empty-state__title">本月还没有记账</p>
            <p className="empty-state__body">每月初账单会自动归零，记下第一笔就开始啦。</p>
            <button type="button" className="empty-state__btn" onClick={onAdd}>
              <Icon name="plus" size={14} />
              记一笔
            </button>
          </div>
        )}
      </section>

      <div className="fab">
        <button type="button" className="fab-btn fab-btn--solid" onClick={onAdd}>
          <Icon name="edit" size={15} />
          记一笔
        </button>
        <button type="button" className="fab-btn" onClick={onChat}>
          <Icon name="spark" size={15} />
          问一问
        </button>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

const WORD_KEY = 'ledger.word.v1'

function WordCard({ compact = false }) {
  const [word, setWord] = useState(() => {
    try {
      const raw = window.localStorage.getItem(WORD_KEY)
      return raw ? JSON.parse(raw) : null
    } catch (error) {
      return null
    }
  })
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const next = await fetchWord()
    setWord(next)
    setLoading(false)
    try {
      window.localStorage.setItem(WORD_KEY, JSON.stringify(next))
    } catch (error) {
      /* 存不下就算了 */
    }
  }, [])

  useEffect(() => {
    if (!word) load()
  }, [word, load])

  return (
    <section className={`word-card card${compact ? ' word-card--compact' : ''}`}>
      <div className="word-card__head">
        <span className="word-card__label">
          <Icon name="spark" size={13} />
          随便学个词
        </span>
        <button
          type="button"
          className="word-card__refresh"
          onClick={load}
          disabled={loading}
          aria-label="换一个单词"
        >
          <Icon name="right" size={13} />
        </button>
      </div>
      {word ? (
        <>
          <p className="word-card__word">
            {word.word}
            {word.phonetic ? <span>{word.phonetic}</span> : null}
            {word.pos ? <em>{word.pos}</em> : null}
          </p>
          <p className="word-card__meaning">{word.meaning}</p>
          {word.example ? <p className="word-card__example">“{word.example}”</p> : null}
          {word.sentence ? <p className="word-card__sentence">{word.sentence}</p> : null}
        </>
      ) : (
        <p className="word-card__meaning">{loading ? '正在找一个词…' : '点右边换一个词'}</p>
      )}
    </section>
  )
}

function WordPage() {
  return (
    <div className="page words-page">
      <header className="words-page__head">
        <p className="eyebrow">随手背几个词</p>
        <h1>单词</h1>
        <p className="sub">{`每天拉一个英文词，音标、释义、例句一块看`}</p>
      </header>

      <WordCard />

      <div className="card words-page__tip">
        <p className="words-page__tip-title">用法</p>
        <p className="words-page__tip-body">
          点卡片右上角换下一个；词是从公开词库里随机取的，断网时用内置词表顶上。
          记住的词想复习就再点几下，同一个词会留在本地。
        </p>
      </div>
    </div>
  )
}

function MiniBars({ bars, max }) {
  if (!bars.length || bars.every((bar) => bar.amount === 0)) {
    return null
  }
  return (
    <div className="mini-chart">
      <span className="mini-chart__max">{Math.round(max)}</span>
      <div className="mini-bars">
        {bars.map((bar) => (
          <span
            key={bar.key}
            className={`mini-bar${bar.isCurrent ? ' is-current' : ''}`}
            style={{ height: `${Math.max((bar.amount / max) * 100, 3)}%` }}
          />
        ))}
      </div>
      <span className="mini-chart__zero">0.0</span>
    </div>
  )
}

function DayCard({ group, onOpenRecord, showSign = false }) {
  const weekday = weekdayName(group.date)
  return (
    <article className="day-card">
      <header className="day-card__head">
        <span className="day-card__date">
          {mdLabel(group.date)}
          <em>{weekday}</em>
        </span>
        <span className="day-card__sum">
          支出： ¥{money(group.expense)} <i>|</i> 收入： ¥{money(group.income)}
        </span>
      </header>
      <ul className="rows">
        {group.items.map((item) => {
          const category = categoryOf(item.cat)
          return (
            <li key={item.id}>
              <button type="button" className="row" onClick={() => onOpenRecord(item.id)}>
                <span className="row__icon" style={{ color: category.color, borderColor: `${category.color}55` }}>
                  <Icon name={category.icon} size={16} />
                </span>
                <span className="row__main">
                  <span className="row__title">
                    {category.name}
                    {item.note && item.note !== category.name ? <em>{item.note}</em> : null}
                  </span>
                  <span className="row__meta">{timeLabel(item)}</span>
                </span>
                <span className={`row__amount ${item.kind === 'income' ? 'is-income' : ''}`}>
                  {showSign || item.kind === 'income' ? signedAmount(item) : `-¥${money(item.amount)}`}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </article>
  )
}

/* ---------------- 账单 / 统计页 ---------------- */

function LedgerPage({
  mode,
  records,
  type,
  setType,
  kind,
  setKind,
  anchor,
  setAnchor,
  period,
  onToggleMode,
  onOpenRecord,
  onOpenCategory,
  onAdd,
}) {
  const scoped = useMemo(() => byType(inPeriod(records, period), type), [records, period, type])
  const total = sum(scoped)
  const groups = groupByDay(scoped)
  const categories = categoryTotals(scoped)
  const bars = barSeries(period, scoped)
  const divisor = elapsedDivisor(period)
  const avg = round2(total / divisor)
  const peakBar = bars.reduce((best, bar) => (bar.amount > best.amount ? bar : best), bars[0])
  const peakLabel = kind === 'year' ? '单月最高' : '单日最高'
  const avgLabel = kind === 'year' ? '月均' : '日均'
  const visibleCount = kind === 'year' ? 30 : 400

  return (
    <div className="ledger">
      <div className="ledger__top">
        <div className="type-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={type === 'expense'}
            className={`type-tab${type === 'expense' ? ' is-active' : ''}`}
            onClick={() => setType('expense')}
          >
            支出
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={type === 'income'}
            className={`type-tab${type === 'income' ? ' is-active' : ''}`}
            onClick={() => setType('income')}
          >
            收入
          </button>
        </div>

        <div className="ledger__controls">
          <div className="segmented">
            {KIND_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`seg${kind === item.id ? ' is-active' : ''}`}
                onClick={() => setKind(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="period-switch">
            <button type="button" className="arrow-btn" onClick={() => setAnchor(shiftPeriod(kind, anchor, -1))} aria-label="上一周期">
              <Icon name="left" size={14} />
            </button>
            <span className="period-switch__label">
              {period.label}
            </span>
            <button type="button" className="arrow-btn" onClick={() => setAnchor(shiftPeriod(kind, anchor, 1))} aria-label="下一周期">
              <Icon name="right" size={14} />
            </button>
          </div>
        </div>
      </div>

      <div className="ledger__summary">
        <div>
          <p className="summary-label">
            {period.shortLabel} {type === 'expense' ? '总支出' : '总收入'}
          </p>
          <p className="summary-amount">
            <span>¥</span>
            <RollingMoney value={total} prefix="" label={`${period.shortLabel}${type === 'expense' ? '总支出' : '总收入'}`} />
          </p>
          <p className="summary-sub">{scoped.length} 条记账</p>
        </div>
        <div className="ledger__summary-right">
          <button type="button" className="view-toggle" onClick={onToggleMode} aria-label="切换视图">
            <Icon name={mode === 'list' ? 'chart' : 'list'} size={17} />
          </button>
          <button type="button" className="ghost-btn" onClick={onAdd}>
            <Icon name="plus" size={15} />
            记一笔
          </button>
        </div>
      </div>

      {mode === 'list' ? (
        groups.length ? (
          <>
            <div className="day-grid">
              {groups.slice(0, visibleCount).map((group) => (
                <DayCard key={group.date} group={group} onOpenRecord={onOpenRecord} showSign />
              ))}
            </div>
            {groups.length > visibleCount && (
              <p className="list-more">已显示最近 {visibleCount} 天，共 {groups.length} 天记录 · 切到「周 / 月」看更细的账</p>
            )}
          </>
        ) : (
          <p className="empty">这个周期还没有{type === 'expense' ? '支出' : '收入'}记录。</p>
        )
      ) : (
        <div className="charts">
          <section className="card trend">
            <div className="trend__head">
              <h3>{kind === 'year' ? '每月' : '每日'}{type === 'expense' ? '支出' : '收入'}趋势</h3>
              <div className="trend__metrics">
                <div>
                  <span>{avgLabel}</span>
                  <strong><RollingMoney value={avg} prefix="¥" label={avgLabel} /></strong>
                </div>
                <div>
                  <span>{peakLabel}</span>
                  <strong><RollingMoney value={peakBar.amount} prefix="¥" label={peakLabel} /></strong>
                </div>
              </div>
            </div>
            <TrendChart bars={bars} kind={kind} type={type} />
          </section>

          <section className="card structure">
            <div className="structure__head">
              <h3>{type === 'expense' ? '支出' : '收入'}结构</h3>
              <span className="chip-soft">{categories.length} 个分类</span>
            </div>
            {categories.length ? (
              <div className="structure__body">
                <Donut data={categories} total={total} type={type} onOpenCategory={onOpenCategory} />
                <ul className="rank">
                  {categories.map((item) => {
                    const category = categoryOf(item.id)
                    const percent = percentOf(item.amount, total)
                    return (
                      <li key={item.id}>
                        <button type="button" className="rank__row" onClick={() => onOpenCategory(item.id)}>
                          <span className="rank__icon" style={{ color: category.color }}>
                            <Icon name={category.icon} size={15} />
                          </span>
                          <span className="rank__name">{category.name}</span>
                          <span className="rank__bar">
                            <i style={{ width: `${Math.max(percent, 2)}%`, background: category.color }} />
                          </span>
                          <span className="rank__amount">
                            {type === 'income' ? '+' : '-'}¥{money(item.amount)}
                          </span>
                          <Icon name="right" size={13} className="rank__chevron" />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : (
              <p className="empty">这个周期还没有记录，记一笔就有图看了。</p>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

function TrendChart({ bars, kind, type }) {
  const [active, setActive] = useState(null)
  const max = Math.max(...bars.map((bar) => bar.amount), 1)
  const silent = bars.every((bar) => bar.amount === 0)

  if (silent) {
    return (
      <div className="trend-chart trend-chart--empty">
        <p>这个周期还没有{type === 'expense' ? '支出' : '收入'}，记一笔就有趋势了。</p>
      </div>
    )
  }

  const dense = kind === 'month'
  const activeBar = active === null ? null : bars[active]

  return (
    <div className={`trend-chart${dense ? ' is-dense' : ''}`}>
      {activeBar && (
        <div className="bubble" style={{ left: `${((active + 0.5) / bars.length) * 100}%` }}>
          {activeBar.sub} {type === 'expense' ? '支出' : '收入'} ¥{money(activeBar.amount)}
        </div>
      )}
      <div className="trend-chart__plot">
        <span className="axis-max">{compactAmount(max)}</span>
        <div className="bars">
          {bars.map((bar, index) => {
            const future = kind === 'month' && bar.key > todayISO
            const height = bar.amount === 0 ? 3 : Math.max((bar.amount / max) * 100, 4)
            if (future) {
              return (
                <div key={bar.key} className="bar bar--future">
                  {index % 5 === 4 && <span className="bar__label">{bar.label}</span>}
                </div>
              )
            }
            return (
              <button
                key={bar.key}
                type="button"
                className={`bar${bar.isCurrent ? ' is-current' : ''}${active === index ? ' is-active' : ''}`}
                onMouseEnter={() => setActive(index)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(index)}
                aria-label={`${bar.sub} ${money(bar.amount)}`}
              >
                {!dense && <span className="bar__value">{compactAmount(bar.amount)}</span>}
                <span className="bar__fill" style={{ height: `${height}%` }} />
                {(!dense || index % 5 === 4) && <span className="bar__label">{bar.label}</span>}
              </button>
            )
          })}
        </div>
        <span className="axis-zero">0</span>
      </div>
    </div>
  )
}

function Donut({ data, total, type, onOpenCategory }) {
  const size = 320
  const cx = 160
  const cy = 160
  const r = 104
  const thickness = 30
  const circumference = 2 * Math.PI * r
  const [hovered, setHovered] = useState(null)
  const [pinned, setPinned] = useState(null)
  const [ready, setReady] = useState(false)
  const tapRef = useRef({ id: '', at: 0 })

  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 90)
    return () => window.clearTimeout(timer)
  }, [])

  // 手指点住的那块优先，其次是鼠标悬停
  const focus = pinned || hovered
  const focused = focus ? data.find((item) => item.id === focus) : null

  if (!data.length || !(total > 0)) {
    return (
      <div className="donut-wrap donut-wrap--empty">
        <p>这个周期还没有记录</p>
      </div>
    )
  }

  let cursor = 0

  return (
    <div className="donut-wrap">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="donut"
        role="img"
        aria-label="分类占比"
        onClick={() => setPinned(null)}
      >
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(38,54,68,.06)" strokeWidth={thickness} />
        {data.map((item) => {
          const share = item.amount / total
          const full = share * circumference
          const dash = ready ? Math.max(full - 2.4, 0) : 0
          const start = cursor
          const mid = -Math.PI / 2 + (start + share / 2) * Math.PI * 2
          const active = focus === item.id
          const pull = active ? 7 : 0
          cursor += share
          return (
            <circle
              key={item.id}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={categoryOf(item.id).color}
              strokeLinecap="butt"
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-start * circumference}
              style={{
                strokeWidth: active ? thickness + 10 : thickness,
                transform: `translate(${(Math.cos(mid) * pull).toFixed(2)}px, ${(Math.sin(mid) * pull).toFixed(2)}px)`,
              }}
              className={`donut__slice${active ? ' is-active' : ''}${focus && !active ? ' is-dim' : ''}`}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') setHovered(item.id)
              }}
              onPointerLeave={() => setHovered((current) => (current === item.id ? null : current))}
              onClick={(event) => {
                event.stopPropagation()
                const now = Date.now()
                const last = tapRef.current
                // 连点两下 = 直接看这个分类本月全部账单
                if (last.id === item.id && now - last.at < 400) {
                  tapRef.current = { id: '', at: 0 }
                  setPinned(null)
                  onOpenCategory?.(item.id)
                  return
                }
                tapRef.current = { id: item.id, at: now }
                setPinned((current) => (current === item.id ? null : item.id))
              }}
            >
              <title>{`${categoryOf(item.id).name} ${formatPercent(share * 100)}`}</title>
            </circle>
          )
        })}

        {data.map((item, index) => {
          const share = item.amount / total
          const start = data.slice(0, index).reduce((acc, prev) => acc + prev.amount, 0) / total
          const angle = -Math.PI / 2 + (start + share / 2) * Math.PI * 2
          const lx = cx + Math.cos(angle) * (r + thickness / 2 + 22)
          const ly = cy + Math.sin(angle) * (r + thickness / 2 + 22)
          if (share < 0.035) return null
          const anchor = Math.cos(angle) > 0.15 ? 'start' : Math.cos(angle) < -0.15 ? 'end' : 'middle'
          return (
            <text
              key={`label-${item.id}`}
              x={lx}
              y={ly}
              textAnchor={anchor}
              dominantBaseline="middle"
              className={`donut__label${focus === item.id ? ' is-active' : ''}`}
              fill={categoryOf(item.id).color}
            >
              {categoryOf(item.id).name} {formatPercent(share * 100)}
            </text>
          )
        })}
        <text x={cx} y={cy - 8} textAnchor="middle" className="donut__unit">
          {focused ? categoryOf(focused.id).name : type === 'expense' ? '支出' : '收入'}
        </text>
        <text x={cx} y={cy + 18} textAnchor="middle" className="donut__total">
          ¥{compactAmount(focused ? focused.amount : total)}
        </text>
      </svg>
    </div>
  )
}

/* ---------------- 分类抽屉 ---------------- */

function WipeDialog({ count, expense, income, monthLabel, onCancel, onConfirm }) {
  const [step, setStep] = useState(1)
  const [word, setWord] = useState('')
  const ready = word.trim() === '清空'

  return (
    <div className="overlay overlay--center" role="presentation" onClick={onCancel}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="清空本月账单"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="dialog__badge">
          <Icon name="trash" size={18} />
        </span>

        {count === 0 ? (
          <>
            <h2 className="dialog__title">{monthLabel}还没有账单</h2>
            <p className="dialog__body">这个月一条记录都没有，不用清空。</p>
            <div className="dialog__actions">
              <button type="button" className="dialog__btn" onClick={onCancel}>
                知道了
              </button>
            </div>
          </>
        ) : step === 1 ? (
          <>
            <h2 className="dialog__title">清空 {monthLabel} 的账单？</h2>
            <p className="dialog__body">
              这一步会删除本月全部 <b>{count}</b> 条记录
              {count > 0 ? `（支出 ¥${money(expense)} · 收入 ¥${money(income)}）` : ''}
              。删除后无法恢复，其他月份的账单不受影响。
            </p>
            <div className="dialog__actions">
              <button type="button" className="dialog__btn" onClick={onCancel}>
                取消
              </button>
              <button
                type="button"
                className="dialog__btn dialog__btn--danger"
                onClick={() => setStep(2)}
                disabled={count === 0}
              >
                继续
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="dialog__title">再确认一次</h2>
            <p className="dialog__body">
              输入「清空」两个字后，确认按钮才会亮起。这一步删掉的 {count} 条记录找不回来。
            </p>
            <input
              className="dialog__input"
              value={word}
              autoFocus
              placeholder="请输入：清空"
              onChange={(event) => setWord(event.target.value)}
              aria-label="输入清空以确认"
            />
            <div className="dialog__actions">
              <button type="button" className="dialog__btn" onClick={() => setStep(1)}>
                上一步
              </button>
              <button
                type="button"
                className="dialog__btn dialog__btn--danger"
                onClick={onConfirm}
                disabled={!ready}
              >
                确认清空
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function CategoryDrawer({ catId, records, period, type, onClose, onOpenRecord }) {
  const category = categoryOf(catId)
  const scoped = inPeriod(records, period).filter((item) => item.cat === catId && (type ? item.kind === type : true))
  const total = sum(scoped)
  const groups = groupByDay(scoped)

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <aside className="sheet sheet--right" onClick={(event) => event.stopPropagation()}>
        <header className="sheet__head">
          <button type="button" className="link" onClick={onClose}>
            关闭
          </button>
          <span className="sheet__handle" />
          <span className="sheet__spacer" />
        </header>
        <div className="sheet__title">
          <span className="row__icon row__icon--lg" style={{ color: category.color, borderColor: `${category.color}55` }}>
            <Icon name={category.icon} size={20} />
          </span>
          <div>
            <h2>{category.name}</h2>
            <p>
              {scoped.length} 条记账 <i>|</i> {type === 'income' ? '收入' : '支出'} {money(total)}
            </p>
          </div>
        </div>
        <div className="sheet__body">
          {groups.map((group) => (
            <div key={group.date} className="mini-day">
              <div className="mini-day__head">
                <span>{mdLabel(group.date)}</span>
                <em>¥{money(sum(group.items))}</em>
              </div>
              <ul className="rows">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <button type="button" className="row" onClick={() => onOpenRecord(item.id)}>
                      <span className="row__main">
                        <span className="row__title">
                          {category.name}
                          {item.note && item.note !== category.name ? <em>{item.note}</em> : null}
                        </span>
                        <span className="row__meta">{timeLabel(item)}</span>
                      </span>
                      <span className="row__amount">{signedAmount(item)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}

/* ---------------- 账目详情 ---------------- */

function RecordSheet({ record, onClose, onEdit, onDelete }) {
  if (!record) return null
  const category = categoryOf(record.cat)
  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <aside className="sheet sheet--mid" onClick={(event) => event.stopPropagation()}>
        <header className="sheet__head">
          <button type="button" className="link" onClick={onClose}>
            关闭
          </button>
          <span className="sheet__handle" />
          <button type="button" className="link link--icon" onClick={() => onEdit(record)}>
            <Icon name="edit" size={14} />
            编辑
          </button>
        </header>

        <div className="detail">
          <p className="detail__amount">{signedAmount(record)}</p>
          <span className="detail__cat" style={{ color: category.color }}>
            <Icon name={category.icon} size={16} />
            {category.name}
          </span>
          <dl className="detail__meta">
            <div>
              <dt>类别</dt>
              <dd>{record.kind === 'income' ? '收入' : '支出'}</dd>
            </div>
            <div>
              <dt>时间</dt>
              <dd>{fullTimeLabel(record)}</dd>
            </div>
            {record.note && record.note !== category.name ? (
              <div>
                <dt>备注</dt>
                <dd>{record.note}</dd>
              </div>
            ) : null}
          </dl>
          <p className="detail__tip">这笔记录只保存在本机浏览器，不会上传</p>
          <button type="button" className="danger" onClick={() => onDelete(record.id)}>
            <Icon name="trash" size={15} />
            舍弃该笔
          </button>
        </div>
      </aside>
    </div>
  )
}

/* ---------------- 记账表单 ---------------- */

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back']

function FormDrawer({ record, records, onClose, onSave, onDelete }) {
  const editing = Boolean(record)
  const [kind, setKind] = useState(record ? record.kind : 'expense')
  const [amount, setAmount] = useState(record ? record.amount.toFixed(2) : '')
  const [cat, setCat] = useState(record ? record.cat : 'food')
  const [date, setDate] = useState(record ? record.date : todayISO)
  const [time, setTime] = useState(record ? record.time : nowTime)
  const [note, setNote] = useState(record ? record.note : '')
  const [keypad, setKeypad] = useState(true)
  const [error, setError] = useState('')
  const [picker, setPicker] = useState(null)

  const list = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES

  const sameMonthHint = (() => {
    const category = categoryOf(cat)
    const month = date.slice(0, 7)
    const rows = records.filter(
      (item) => item.kind === kind && item.cat === cat && item.date.slice(0, 7) === month && item.id !== (record && record.id)
    )
    if (!rows.length) return `${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月还没有「${category.name}」的${kind === 'income' ? '收入' : '支出'}记录`
    const total = sum(rows)
    return `${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月「${category.name}」共 ${rows.length} 笔 · 合计 ¥${money(total)}`
  })()

  useEffect(() => {
    if (!list.some((item) => item.id === cat)) setCat(list[0].id)
  }, [kind, list, cat])

  const press = (key) => {
    setError('')
    if (key === 'back') {
      setAmount((value) => value.slice(0, -1))
      return
    }
    setAmount((value) => {
      if (key === '.' && value.includes('.')) return value
      if (value.includes('.') && value.split('.')[1]?.length >= 2) return value
      const next = `${value}${key}`
      if (next.replace('.', '').length > 9) return value
      return next
    })
  }

  const submit = () => {
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('先输入金额')
      return
    }
    onSave({
      id: record ? record.id : `n${Date.now()}`,
      kind,
      cat,
      amount: round2(value),
      date,
      time: time || '00:00',
      note: note.trim(),
      source: 'manual',
    })
  }

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <aside className="sheet sheet--form" onClick={(event) => event.stopPropagation()}>
        <header className="form-head">
          <button type="button" className="link" onClick={onClose}>
            取消
          </button>
          <div className="form-head__switch">
            <button
              type="button"
              className={kind === 'expense' ? 'is-active' : ''}
              onClick={() => {
                setKind('expense')
                setCat((current) => (INCOME_CATEGORIES.some((item) => item.id === current) ? 'food' : current))
              }}
            >
              支出
            </button>
            <button
              type="button"
              className={kind === 'income' ? 'is-active' : ''}
              onClick={() => {
                setKind('income')
                setCat((current) => (INCOME_CATEGORIES.some((item) => item.id === current) ? current : 'living'))
              }}
            >
              收入
            </button>
          </div>
          <button type="button" className="link link--strong" onClick={submit}>
            完成
          </button>
        </header>

        <div className="form-amount">
          <span>¥</span>
          <input
            autoFocus
            value={amount}
            inputMode="none"
            onFocus={() => setKeypad(true)}
            placeholder="0.00"
            onChange={(event) => {
              const raw = event.target.value.replace(/[^\d.]/g, '')
              setAmount(raw)
            }}
            aria-label="金额"
          />
        </div>
        {error && <p className="form-error">{error}</p>}

        <div className="form-chips">
          <button
            type="button"
            className={`chip chip--pick${picker === 'date' ? ' is-open' : ''}`}
            onClick={() => setPicker('date')}
            aria-label={`选择日期，当前 ${date}`}
          >
            <Icon name="calendar" size={14} />
            <span>{date.replace(/-/g, '.')}</span>
          </button>
          <button
            type="button"
            className={`chip chip--pick${picker === 'time' ? ' is-open' : ''}`}
            onClick={() => setPicker('time')}
            aria-label={`选择时间，当前 ${time}`}
          >
            <Icon name="clock" size={14} />
            <span>{time}</span>
          </button>
          <label className="chip chip--note">
            <Icon name="doc" size={14} />
            <input
              value={note}
              placeholder="请输入备注"
              onFocus={() => setKeypad(false)}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          {editing && (
            <button type="button" className="chip chip--danger" onClick={() => onDelete(record.id)}>
              <Icon name="trash" size={13} />
              舍弃该笔
            </button>
          )}
        </div>

        <div className="form-scroll">
        <div className="cat-grid">
          {list.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`cat-cell${cat === item.id ? ' is-active' : ''}`}
              onClick={() => setCat(item.id)}
              style={cat === item.id ? { '--cat': item.color } : undefined}
            >
              <span className="cat-cell__icon">
                <Icon name={item.icon} size={18} />
              </span>
              <span className="cat-cell__name">{item.name}</span>
            </button>
          ))}
        </div>

        <p className="form-hint">{sameMonthHint}</p>
        </div>

        <div className={`keypad${keypad ? '' : ' is-hidden'}`}>
          {KEYS.map((key) => (
            <button key={key} type="button" onClick={() => press(key)} className={key === 'back' ? 'is-fn' : ''}>
              {key === 'back' ? <Icon name="backspace" size={19} /> : key}
            </button>
          ))}
        </div>
      </aside>
      {picker && (
        <DateTimePicker
          mode={picker}
          date={date}
          time={time}
          onClose={() => setPicker(null)}
          onApply={(nextDate, nextTime) => {
            setDate(nextDate)
            setTime(nextTime)
            setPicker(null)
          }}
        />
      )}
    </div>
  )
}

/* ---------------- 问一问 ---------------- */

const ChatText = ({ text }) => {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const blocks = []
  let bullets = null

  const renderInline = (line) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((piece, index) =>
      piece.startsWith('**') && piece.endsWith('**') ? (
        <strong key={index}>{piece.slice(2, -2)}</strong>
      ) : (
        <React.Fragment key={index}>{piece}</React.Fragment>
      ),
    )

  lines.forEach((line, index) => {
    const bullet = line.match(/^[-*·]\s+(.*)$/)
    if (bullet) {
      if (!bullets) {
        bullets = []
        blocks.push({ type: 'list', items: bullets, key: `list-${index}` })
      }
      bullets.push(<li key={index}>{renderInline(bullet[1])}</li>)
      return
    }
    bullets = null
    blocks.push({ type: 'p', node: <p key={index}>{renderInline(line)}</p>, key: `p-${index}` })
  })

  return blocks.map((block) =>
    block.type === 'list' ? <ul key={block.key}>{block.items}</ul> : block.node,
  )
}

const withTimeout = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((_, reject) => {
      window.setTimeout(() => reject(new Error('等太久了，模型没响应')), ms)
    }),
  ])

const normalizeHighInfo = (status) => ({
  supported: status?.supported !== false,
  state: status?.state || 'idle',
  percent: Number(status?.percent) || 0,
  bytes: Number(status?.bytes) || 0,
  total: Number(status?.total) || HIGH_MODEL.sizeBytes,
  installed: Boolean(status?.installed ?? status?.modelReady),
  installedBytes: Number(status?.installedBytes) || 0,
  message: status?.message || '',
  source: status?.source || '',
})

function ChatPage({ records, onRecords, go, appVersion, checkingUpdate, updateNote, onCheckUpdate }) {
  const [messages, setMessages] = useState([
    {
      role: 'ai',
      text: '我是你的记账助手，也能直接改账本。\n\n- 「记一笔 奶茶 12 块」我加进去\n- 「刚才那笔删掉」我删掉\n- 「这个月吃饭花了多少」我查了告诉你',
    },
  ])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [providerId, setProviderId] = useState(readProvider)
  const [provider, setProvider] = useState(() => providerConfig(readProvider()))
  const [apiKey, setApiKey] = useState(() => readProviderKey(readProvider()))
  const [customProvider, setCustomProvider] = useState(readCustomProvider)
  const [asrMode, setAsrMode] = useState(readAsrMode)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [listening, setListening] = useState(false)
  const [introOpen, setIntroOpen] = useState(() => {
    try {
      return !window.localStorage.getItem('ledger.chat.intro')
    } catch (error) {
      return true
    }
  })
  const [guideOpen, setGuideOpen] = useState(false)
  const [voiceHint, setVoiceHint] = useState('')
  const [voiceError, setVoiceError] = useState(false)
  const listRef = useRef(null)
  const abortRef = useRef(null)
  const undoRef = useRef(null)
  const busyRef = useRef(false)
  const mock = typeof window !== 'undefined' && window.location.search.includes('mock')
  const native = isNativeShell()
  const needsServer = false

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [messages, pending])

  // 输入法弹出来时，用 visualViewport 把整个聊天区顶上去，别让键盘压住输入框
  useEffect(() => {
    const viewport = window.visualViewport
    const apply = () => {
      const height = viewport ? viewport.height : window.innerHeight
      document.documentElement.style.setProperty('--vvh', `${Math.round(height)}px`)
    }
    apply()
    viewport?.addEventListener('resize', apply)
    viewport?.addEventListener('scroll', apply)
    window.addEventListener('resize', apply)
    return () => {
      viewport?.removeEventListener('resize', apply)
      viewport?.removeEventListener('scroll', apply)
      window.removeEventListener('resize', apply)
    }
  }, [])

  useEffect(() => {
    const savedCustom = readCustomProvider()
    const hasCustom = Boolean(savedCustom.endpoint && savedCustom.model && !validateEndpoint(savedCustom.endpoint))
    const anyKey = PROVIDER_ORDER.some((id) => Boolean(readProviderKey(id)))
    if (!mock && !anyKey && !hasCustom) setGuideOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(
    () => () => {
      if (abortRef.current) abortRef.current.abort()
      if (recogRef.current) {
        try {
          recogRef.current.abort()
        } catch (error) {
          /* 忽略 */
        }
      }
    },
    [],
  )

  const pushMessage = (message) => setMessages((list) => [...list, message])
  const patchLast = (patch) =>
    setMessages((list) => {
      if (list.length === 0) return list
      const next = [...list]
      const last = next[next.length - 1]
      next[next.length - 1] = { ...last, ...patch }
      return next
    })
  const dropLast = () => setMessages((list) => list.slice(0, -1))

  const send = async (text) => {
    const question = text.trim()
    if (!question || pending || busyRef.current) return

    setDraft('')
    setError('')
    const history = [...messages, { role: 'user', text: question }]
    setMessages(history)

    const active = provider
    const customReady = Boolean(active.endpoint && active.model && !validateEndpoint(active.endpoint))
    const keyReady = active.id === 'custom' ? customReady : Boolean(apiKey && apiKey.trim())
    const canCallApi = mock || keyReady
    if (!canCallApi) {
      setMessages([...history, { role: 'ai', text: answerQuestion(records, question), local: true }])
      return
    }

    // GLM 免费层只有 1 并发：用 ref 同步占位，连点或输入框回车都不会并发打出去
    if (busyRef.current) return
    busyRef.current = true
    setPending(true)
    setStatus('正在想…')

    const controller = new AbortController()
    abortRef.current = controller

    let working = records
    const actions = []
    const touched = { done: false }
    const convo = [
      {
        role: 'system',
        content: buildSystemPrompt(buildDataset(working, todayISO)),
      },
      ...history
        .filter((item) => item.text)
        .map((item) => ({ role: item.role === 'ai' ? 'assistant' : 'user', content: item.text })),
    ]

    const commit = (next) => {
      if (!touched.done) {
        undoRef.current = working
        touched.done = true
      }
      working = next
      if (onRecords) onRecords(next)
    }

    try {
      for (let round = 0; round < 5; round += 1) {
        pushMessage({ role: 'ai', text: '', streaming: true })

        const { text: answer, toolCalls } = await streamAnswer({
          messages: convo,
          tools: TOOLS,
          key: apiKey.trim(),
          mock,
          provider: active,
          signal: controller.signal,
          onDelta: (_delta, full) => patchLast({ text: full }),
        })

        if (toolCalls.length === 0) {
          patchLast({
            text: answer,
            streaming: false,
            actions: actions.length ? actions : undefined,
            undo: touched.done ? undoRef.current : undefined,
          })
          break
        }

        if (answer.trim()) patchLast({ text: answer, streaming: false })
        else dropLast()

        convo.push({
          role: 'assistant',
          content: answer || null,
          tool_calls: toolCalls.map((call) => ({
            id: call.id || `call_${Math.random().toString(36).slice(2, 8)}`,
            type: 'function',
            function: { name: call.name, arguments: call.args || '{}' },
          })),
        })

        toolCalls.forEach((call) => {
          let args = {}
          try {
            args = JSON.parse(call.args || '{}')
          } catch (parseError) {
            args = {}
          }
          setStatus(`正在执行 ${call.name}…`)
          const result = runTool(call.name, args, working)
          if (result.ok) {
            commit(result.records)
            if (result.summary) actions.push(result.summary)
          }
          convo.push({
            role: 'tool',
            tool_call_id: call.id || '',
            content: result.ok ? result.reply : `失败：${result.reply}`,
          })
        })

        if (round === 4) {
          pushMessage({
            role: 'ai',
            text: '这轮操作太多了，我先停一下。',
            actions: actions.length ? actions : undefined,
            undo: touched.done ? undoRef.current : undefined,
          })
        }
      }
    } catch (failure) {
      if (failure.name === 'AbortError') return
      dropLast()
      setError(failure.message || '请求失败，稍后再试')
    } finally {
      busyRef.current = false
      setPending(false)
      setStatus('')
      abortRef.current = null
      setMessages((list) =>
        list.map((item) => (item.streaming ? { ...item, streaming: false } : item)),
      )
    }
  }

  const voiceSupported =
    typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)

  const [level, setLevel] = useState(0)
  const [asr, setAsr] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const recorderRef = useRef(null)
  const sherpaRef = useRef(null)
  const nativeVoiceRef = useRef(null)
  const recogRef = useRef(null)
  const holdRef = useRef(false)
  const holdStartRef = useRef(0)
  const voiceSessionRef = useRef(0)
  const voiceStartingRef = useRef(false)
  const MIC_MIN_HOLD = 320
  const [standardInfo, setStandardInfo] = useState({ state: native ? 'loading' : 'off', percent: 0 })
  const [highInfo, setHighInfo] = useState({
    supported: native,
    state: 'idle',
    percent: 0,
    bytes: 0,
    total: HIGH_MODEL.sizeBytes,
    installed: false,
    installedBytes: 0,
    message: '',
    source: '',
  })

  useEffect(() => {
    let alive = true
    asrStatus().then((info) => {
      if (alive) setAsr(info)
    })
    return () => {
      alive = false
    }
  }, [])

  const stopVoice = () => {
    // 松开麦克风就是「我说完了」，交给识别；真正丢弃走 cancelVoice
    if (sherpaRef.current) {
      setVoiceHint('正在识别…')
      sherpaRef.current.stop()
      return
    }
    if (nativeVoiceRef.current) {
      setVoiceHint('正在识别…')
      nativeVoiceRef.current.stop()
      return
    }
    if (recorderRef.current) {
      setVoiceHint('正在识别…')
      setListening(false)
      recorderRef.current.stop()
      return
    }
    if (recogRef.current) {
      setListening(false)
      setVoiceHint('正在识别…')
      try {
        recogRef.current.stop()
      } catch (error) {
        /* 忽略 */
      }
      return
    }
    if (voiceStartingRef.current) {
      setVoiceHint('正在准备语音识别…')
      return
    }
    setListening(false)
    setLevel(0)
  }

  /** 丢弃这一轮识别：令回调失效，并取消所有正在进行的录音/识别句柄 */
  const cancelVoice = () => {
    voiceSessionRef.current += 1
    voiceStartingRef.current = false
    holdRef.current = false
    if (sherpaRef.current) {
      const handle = sherpaRef.current
      sherpaRef.current = null
      handle.cancel?.()
    }
    if (nativeVoiceRef.current) {
      const handle = nativeVoiceRef.current
      nativeVoiceRef.current = null
      try {
        handle.stop?.()
      } catch (error) {
        /* 忽略 */
      }
    }
    if (recorderRef.current) {
      const handle = recorderRef.current
      recorderRef.current = null
      handle.cancel?.()
    }
    if (recogRef.current) {
      const recog = recogRef.current
      recogRef.current = null
      try {
        recog.abort?.()
      } catch (error) {
        /* 忽略 */
      }
    }
    setListening(false)
    setLevel(0)
    setVoiceHint('')
    setElapsed(0)
  }

  /** 网页本地模型识别：按住期间只录音，松手后才上传并转文字 */
  const startLocalVoice = async (session) => {
    const current = () => session === voiceSessionRef.current
    const handle = await startRecording({
      onLevel: (value) => current() && setLevel(value),
      onDuration: (ms) => current() && setElapsed(ms),
      silenceMs: 60000,
      maxMs: 60000,
    })
    if (!current()) {
      handle.cancel()
      return 'cancelled'
    }
    if (!holdRef.current) {
      handle.cancel()
      voiceStartingRef.current = false
      setListening(false)
      setVoiceHint('还没开始听，按住多说一会儿再松手')
      return 'cancelled'
    }
    recorderRef.current = handle
    voiceStartingRef.current = false
    setListening(true)
    setVoiceError(false)
    setElapsed(0)
    setVoiceHint('正在听…说完松手会自动发送')

    let blob
    try {
      blob = await handle.done
    } catch (failure) {
      recorderRef.current = null
      if (!current()) return 'cancelled'
      setListening(false)
      setLevel(0)
      setVoiceHint(failure.message || '没听清，再说一次？')
      setVoiceError(false)
      return 'empty'
    } finally {
      if (recorderRef.current === handle) recorderRef.current = null
      if (current()) {
        setListening(false)
        setLevel(0)
      }
    }

    if (!current()) return 'cancelled'
    if (!blob) {
      setVoiceHint('')
      return 'cancelled'
    }

    setVoiceHint('正在识别…')
    try {
      const result = await transcribeAudio(blob)
      if (!current()) return 'cancelled'
      const text = normalizeVoice(String(result.text || ''))
      if (!text) {
        setVoiceHint('没听清，再说一次？')
        return 'empty'
      }
      setVoiceHint('')
      setDraft(text)
      send(text)
      return 'ok'
    } catch (failure) {
      if (!current()) return 'cancelled'
      setVoiceHint(`本地识别没成功：${failure.message}`)
      setVoiceError(true)
      return 'failed'
    }
  }

  /** APK 内置的标准流式模型（sherpa-onnx Zipformer）：进页面就后台加载，点麦克风不用等 */
  const standardLoadRef = useRef(null)
  const prepareStandard = useCallback(async () => {
    if (!native) {
      setStandardInfo({ state: 'off', percent: 0 })
      return { ready: false, error: '离线语音只在安卓 App 里可用' }
    }
    if (standardLoadRef.current) return standardLoadRef.current
    setStandardInfo((current) =>
      current.state === 'ready' ? current : { state: 'loading', percent: 0 },
    )
    const task = (async () => {
      try {
        const result = await prepareStandardSpeech((payload) => {
          if (payload?.state === 'loading') {
            setStandardInfo({ state: 'loading', percent: Number(payload.percent) || 0 })
          }
        })
        if (result?.ready) {
          setStandardInfo({
            state: 'ready',
            percent: 100,
            model: result.model || 'sherpa-onnx 中文流式 Zipformer',
          })
          return result
        }
        const failure = result?.error || '未知原因'
        setStandardInfo({ state: 'error', percent: 0, message: failure })
        return { ready: false, error: failure }
      } catch (error) {
        const failure = error?.message || '未知原因'
        setStandardInfo({ state: 'error', percent: 0, message: failure })
        return { ready: false, error: failure }
      } finally {
        standardLoadRef.current = null
      }
    })()
    standardLoadRef.current = task
    return task
  }, [native])

  useEffect(() => {
    if (native && asrMode === 'standard') prepareStandard()
  }, [native, asrMode, prepareStandard])

  // 高精度模型状态轮询：下载/校验在前台服务里跑，切页面、锁屏也会继续
  useEffect(() => {
    if (!native) return undefined
    let alive = true
    const tick = async () => {
      try {
        const status = await speechDownloadStatus()
        if (!alive) return
        const next = normalizeHighInfo(status)
        setHighInfo((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next))
      } catch (error) {
        /* 插件未就绪时保持当前状态，不打扰记账 */
      }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [native])

  const refreshHighInfo = async () => {
    try {
      setHighInfo(normalizeHighInfo(await speechDownloadStatus()))
    } catch (error) {
      setHighInfo((previous) => ({
        ...previous,
        state: 'error',
        message: error?.message || '读取不了模型状态',
      }))
    }
  }

  const startHighDownload = async () => {
    setHighInfo((previous) => ({ ...previous, state: 'downloading', message: '', percent: 0, bytes: 0 }))
    try {
      const result = await downloadHighModel({
        urls: HIGH_MODEL.urls,
        sha256: HIGH_MODEL.sha256,
        sizeBytes: HIGH_MODEL.sizeBytes,
      })
      if (result?.state === 'error') {
        setHighInfo((previous) => ({
          ...previous,
          state: 'error',
          message: result.message || '下载启动失败',
        }))
        return
      }
    } catch (error) {
      setHighInfo((previous) => ({
        ...previous,
        state: 'error',
        message: error?.message || '下载启动失败',
      }))
      return
    }
    await refreshHighInfo()
  }

  const cancelHigh = async () => {
    try {
      await cancelHighDownload()
    } catch (error) {
      /* 取消失败最多是已经下载完，刷新看真实状态 */
    }
    await refreshHighInfo()
  }

  const removeHigh = async () => {
    try {
      await deleteHighModel()
    } catch (error) {
      /* 删除失败时下面的刷新会把真实状态带回来 */
    }
    await refreshHighInfo()
  }

  /** 内置 sherpa-onnx 识别：按住期间持续录音，松手后才出最终文字并发送 */
  const startSherpaVoice = async (mode, session = voiceSessionRef.current) => {
    const current = () => session === voiceSessionRef.current
    setVoiceError(false)
    setVoiceHint('正在打开麦克风…')
    setListening(true)
    setDraft('')
    try {
      const handle = await startSherpaSpeech({
        mode,
        onPartial: (text) => {
          if (current() && mode === 'standard' && holdRef.current) setDraft(text)
        },
        onRecognizing: (active) => {
          if (current() && active) {
            setListening(false)
            setVoiceHint('正在识别…')
          }
        },
        onFinal: (text) => {
          if (!current()) return
          setListening(false)
          setVoiceHint('')
          sherpaRef.current = null
          const clean = normalizeVoice(String(text || '').trim())
          if (!clean) {
            setVoiceError(true)
            setVoiceHint('没听清，再说一次？')
            return
          }
          send(clean)
        },
        onError: (message) => {
          if (!current()) return
          setListening(false)
          sherpaRef.current = null
          const detail = message || '离线语音识别失败'
          if (holdRef.current && !pending) {
            startSystemVoice(`离线识别没成功（${detail}），继续用手机自带语音`, session)
          } else {
            setVoiceError(true)
            setVoiceHint(`离线识别没成功：${detail}`)
          }
        },
      })
      if (!current()) {
        handle.cancel?.()
        return
      }
      if (!holdRef.current) {
        await handle.cancel?.()
        voiceStartingRef.current = false
        setListening(false)
        setVoiceHint('还没开始听，按住多说一会儿再松手')
        return
      }
      sherpaRef.current = handle
      voiceStartingRef.current = false
      setVoiceHint(mode === 'precise' ? '正在听（高精度）…松手后识别并发送' : '正在听…松手后识别并发送')
    } catch (error) {
      if (!current()) return
      if (!holdRef.current) {
        voiceStartingRef.current = false
        setVoiceError(false)
        setListening(false)
        setVoiceHint('还没开始听，按住多说一会儿再松手')
        return
      }
      const detail = error?.message || '未知原因'
      setVoiceError(false)
      await startSystemVoice(`离线识别没启动起来（${detail}），继续用手机自带语音`, session)
    }
  }

  const startSystemVoice = async (notice, session = voiceSessionRef.current) => {
    const current = () => session === voiceSessionRef.current
    let available = false
    try {
      available = Boolean(await nativeSpeechAvailable())
    } catch (error) {
      available = false
    }
    if (!current()) return
    if (!available) {
      voiceStartingRef.current = false
      setListening(false)
      setVoiceError(true)
      setVoiceHint(
        notice
          ? `${notice}；但手机自带语音识别也不可用，可以在设置里换回「标准」或下载「高精度」离线模型`
          : '手机自带语音识别不可用，可以在设置里换回「标准」或下载「高精度」离线模型',
      )
      return
    }
    await startNativeVoice(notice, session)
  }

  /** 手机上用系统自带的语音识别；松开麦克风时 stop，等它把最后的文字交回来 */
  const startNativeVoice = async (notice, session = voiceSessionRef.current) => {
    const current = () => session === voiceSessionRef.current
    setVoiceError(false)
    setVoiceHint(notice || '正在打开手机语音识别…')
    setListening(true)
    setDraft('')
    let heard = false
    let disposed = false
    let handle = null
    const watchdog = window.setTimeout(() => {
      if (!heard && current()) {
        setVoiceError(true)
        setVoiceHint('没听到声音：确认麦克风没被占用，靠近一点再说一次')
        nativeVoiceRef.current?.stop?.()
      }
    }, 8000)

    const finish = async () => {
      window.clearTimeout(watchdog)
      if (disposed) return
      disposed = true
      await handle?.dispose?.()
    }

    try {
      handle = await startNativeSpeech({
        onPartial: (text) => {
          if (!current()) return
          heard = true
          window.clearTimeout(watchdog)
          setDraft(text)
        },
        onStopped: async (text) => {
          window.clearTimeout(watchdog)
          if (!current()) return
          setListening(false)
          setVoiceHint('')
          nativeVoiceRef.current = null
          await finish()
          const clean = String(text || '').trim()
          if (clean) send(clean)
          else {
            setVoiceError(true)
            setVoiceHint('没听清，再按住说一次？')
          }
        },
        onError: (error) => {
          window.clearTimeout(watchdog)
          if (!current()) return
          setListening(false)
          setVoiceError(true)
          setVoiceHint(error?.message || '手机语音识别出错了')
        },
      })
      if (!current()) {
        await handle.stop?.()
        await handle.dispose?.()
        return 'cancelled'
      }
      if (handle.started === false) {
        window.clearTimeout(watchdog)
        voiceStartingRef.current = false
        setListening(false)
        setVoiceError(true)
        setVoiceHint('手机的语音识别没有启动起来：检查系统设置里是否开启了语音服务')
        return 'failed'
      }
      if (!holdRef.current) {
        // 松手时系统服务还没有真正开始：停掉并丢弃这次结果
        voiceSessionRef.current += 1
        voiceStartingRef.current = false
        await handle.stop?.()
        await finish()
        setListening(false)
        setVoiceHint('还没开始听，按住多说一会儿再松手')
        return 'cancelled'
      }
      nativeVoiceRef.current = handle
      voiceStartingRef.current = false
      setVoiceHint('正在听（手机自带识别）…松手后转文字并发送')
      return 'ok'
    } catch (failure) {
      window.clearTimeout(watchdog)
      if (!current()) return 'cancelled'
      voiceStartingRef.current = false
      setListening(false)
      setVoiceError(true)
      setVoiceHint(failure?.message || '手机语音识别启动失败')
      return 'failed'
    }
  }

  /** 浏览器自带语音识别（联网，作为兜底）：按住说话，松手才发送 */
  const startBrowserVoice = (session = voiceSessionRef.current) => {
    const current = () => session === voiceSessionRef.current
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) {
      voiceStartingRef.current = false
      setListening(false)
      setVoiceError(true)
      setVoiceHint('这台机器既没有本地模型，浏览器也不支持语音识别')
      return
    }

    const recog = new Recognition()
    recog.lang = 'zh-CN'
    recog.continuous = true
    recog.interimResults = true
    recog.maxAlternatives = 1

    let finalText = ''
    let interimText = ''
    let delivered = false

    const deliver = () => {
      if (delivered || !current()) return
      const text = (finalText || interimText).trim()
      if (!text) return
      delivered = true
      recogRef.current = null
      setListening(false)
      setVoiceHint('')
      setDraft(text)
      send(text)
    }

    recog.onstart = () => {
      if (!current()) return
      if (!holdRef.current) {
        voiceStartingRef.current = false
        try {
          recog.abort()
        } catch (error) {
          /* 忽略 */
        }
        setListening(false)
        setVoiceHint('还没开始听，按住多说一会儿再松手')
        return
      }
      voiceStartingRef.current = false
      setListening(true)
      setVoiceError(false)
      setVoiceHint('正在听（浏览器识别）…松手后转文字并发送')
      setDraft('')
    }

    recog.onresult = (event) => {
      if (!current()) return
      let finalAdd = ''
      let interim = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (result.isFinal) finalAdd += result[0].transcript
        else interim += result[0].transcript
      }
      if (finalAdd) finalText += finalAdd
      interimText = interim
      setDraft((finalText + interimText).trim())
      if (!holdRef.current && finalText.trim()) deliver()
    }

    recog.onerror = (event) => {
      if (!current()) return
      setListening(false)
      setVoiceError(true)
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setVoiceHint('麦克风被浏览器挡住了，去地址栏右侧允许麦克风')
      } else if (event.error === 'no-speech' || event.error === 'aborted') {
        setVoiceHint('没听清，再按住说一次？')
      } else if (event.error === 'network') {
        setVoiceHint('语音服务连不上，检查下网络')
      } else {
        setVoiceHint(`语音识别出错：${event.error || '未知原因'}`)
      }
    }

    recog.onend = () => {
      if (!current()) return
      recogRef.current = null
      setListening(false)
      if (!delivered && !holdRef.current) deliver()
      else setVoiceHint((hint) => (hint.startsWith('正在听') ? '' : hint))
    }

    recogRef.current = recog
    try {
      recog.start()
    } catch (error) {
      recogRef.current = null
      voiceStartingRef.current = false
      setListening(false)
      setVoiceError(true)
      setVoiceHint('麦克风启动不了，可能被别的程序占用了')
    }
  }

  const startVoice = async () => {
    if (pending) return
    if (voiceStartingRef.current || listening) cancelVoice()
    const session = voiceSessionRef.current + 1
    voiceSessionRef.current = session
    voiceStartingRef.current = true
    const current = () => session === voiceSessionRef.current

    setVoiceError(false)
    setVoiceHint('正在打开麦克风…')

    if (native) {
      setDraft('')

      if (asrMode === 'precise') {
        if (!highInfo.installed) {
          voiceStartingRef.current = false
          setListening(false)
          setVoiceError(true)
          setVoiceHint('高精度模型还没下载，去设置里下载（约 153 MB）')
          setSettingsOpen(true)
          return
        }
        await startSherpaVoice('precise', session)
        return
      }

      if (asrMode === 'system') {
        await startSystemVoice('', session)
        return
      }

      setVoiceHint('正在唤醒本机语音模型…')
      if (standardInfo.state !== 'ready') {
        let failure = ''
        try {
          const prepared = await withTimeout(prepareStandard(), 20000)
          if (!prepared?.ready) failure = prepared?.error || '模型还没准备好'
        } catch (error) {
          failure = error?.message || '准备超时'
        }
        if (!current()) return
        if (failure) {
          await startSystemVoice(`标准模型没准备好（${failure}），改用手机自带语音`, session)
          return
        }
      }
      if (!current()) return
      await startSherpaVoice('standard', session)
      return
    }

    const useLocal = asr ? asr.ready : true
    if (useLocal) {
      try {
        await startLocalVoice(session)
        return
      } catch (error) {
        if (!current()) return
        voiceStartingRef.current = false
        setVoiceError(true)
        setVoiceHint(`打不开麦克风：${error.message}`)
        setListening(false)
      }
    }
    startBrowserVoice(session)
  }

  const handleMicDown = (event) => {
    if (pending) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.preventDefault()
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch (error) {
      /* 键盘或旧浏览器没有指针捕获 */
    }
    if (listening || voiceStartingRef.current) cancelVoice()
    holdRef.current = true
    holdStartRef.current = performance.now()
    startVoice()
  }

  const handleMicUp = () => {
    if (!holdRef.current) return
    holdRef.current = false
    if (performance.now() - holdStartRef.current < MIC_MIN_HOLD) {
      cancelVoice()
      setVoiceHint('按住麦克风说话，说完再松手')
      setVoiceError(false)
      return
    }
    stopVoice()
  }

  const handleMicKeyDown = (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      handleMicDown({ preventDefault: () => event.preventDefault(), pointerType: 'key', button: 0, currentTarget: event.currentTarget })
    }
  }

  const handleMicKeyUp = (event) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      handleMicUp()
    }
  }

  // 离开问一问页面时，把还在进行的录音/识别一律停掉，避免松开后还挂在后台占用麦克风
  useEffect(
    () => () => {
      voiceSessionRef.current += 1
      holdRef.current = false
      try {
        sherpaRef.current?.cancel?.()
      } catch (error) {
        /* 忽略 */
      }
      try {
        nativeVoiceRef.current?.stop?.()
      } catch (error) {
        /* 忽略 */
      }
      try {
        recorderRef.current?.cancel?.()
      } catch (error) {
        /* 忽略 */
      }
      if (recogRef.current) {
        try {
          recogRef.current.abort?.()
        } catch (error) {
          /* 忽略 */
        }
      }
    },
    [],
  )

  return (
    <div className="chat">
      <header className="chat__head">
        <button type="button" className="chat__back" aria-label="回到首页" onClick={() => go('home')}>
          <Icon name="left" size={17} />
        </button>
        <div className="chat__title">
          <h1>问一问</h1>
        </div>
        <button
          type="button"
          className="icon-btn chat__settings"
          onClick={() => setSettingsOpen(true)}
          aria-label="API 设置"
        >
          <Icon name="sliders" size={17} />
        </button>
      </header>

      <div className="chat__body" ref={listRef}>
        {messages.map((message, index) => (
          <div key={index} className={`msg msg--${message.role}`}>
            {message.role === 'ai' && (
              <span className="msg__avatar">
                <Icon name="spark" size={14} />
              </span>
            )}
            <div className="msg__bubble">
              {message.text ? <ChatText text={message.text} /> : null}
              {message.streaming && message.text ? <i className="msg__caret" /> : null}
              {message.streaming && !message.text ? (
                <span className="msg__thinking">
                  <i />
                  <i />
                  <i />
                </span>
              ) : null}
              {message.local ? <em className="msg__tag">本地规则</em> : null}
              {message.actions && message.actions.length ? (
                <div className="msg__actions">
                  {message.actions.map((action, actionIndex) => (
                    <span key={actionIndex} className="msg__action">
                      <Icon name="check" size={12} />
                      {action}
                    </span>
                  ))}
                  <button
                    type="button"
                    className="msg__undo"
                    onClick={() => {
                      if (!message.undo) return
                      onRecords(message.undo)
                      setMessages((list) =>
                        list.map((item) =>
                          item === message ? { ...item, undone: true, undo: undefined } : item,
                        ),
                      )
                    }}
                    disabled={!message.undo}
                  >
                    撤销
                  </button>
                </div>
              ) : null}
              {message.undone ? <em className="msg__tag">已撤销</em> : null}
            </div>
          </div>
        ))}
        {pending && status ? <p className="chat__hint">{status}</p> : null}
      </div>

      {error && (
        <div className="chat__error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setSettingsOpen(true)}>
            去设置
          </button>
        </div>
      )}

      <div className="chat__suggest">
        {[...SUGGESTED_QUESTIONS, '记一笔 奶茶 12 块'].map((question) => (
          <button key={question} type="button" onClick={() => send(question)} disabled={pending}>
            {question}
          </button>
        ))}
      </div>

      <form
        className="chat__input"
        onSubmit={(event) => {
          event.preventDefault()
          send(draft)
        }}
      >
        <button
          type="button"
          className={`chat__mic${listening ? ' is-listening' : ''}`}
          aria-label="按住说话，松开后转文字并发送"
          title={
            native
              ? asrMode === 'system'
                ? '按住说话 · 手机自带识别'
                : asrMode === 'precise'
                  ? '按住说话 · 高精度离线识别'
                  : '按住说话 · 标准离线识别'
              : asr && !asr.ready
                ? '按住说话 · 本地模型没就绪时用浏览器语音'
                : '按住说话 · 松手转文字并发送'
          }
          onPointerDown={handleMicDown}
          onPointerUp={handleMicUp}
          onPointerCancel={handleMicUp}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={handleMicKeyDown}
          onKeyUp={handleMicKeyUp}
          disabled={pending}
          style={listening ? { '--level': level.toFixed(2) } : undefined}
        >
          <Icon name="mic" size={16} />
        </button>
        <input
          value={draft}
          placeholder={
            listening
              ? '我在听，说吧…'
              : pending
                ? '正在回答…'
                : '记一笔奶茶 12 块 / 这个月吃饭花了多少'
          }
          onChange={(event) => setDraft(event.target.value)}
          disabled={pending}
        />
        <button type="submit" aria-label="发送" disabled={pending || !draft.trim()}>
          <Icon name="right" size={16} />
        </button>
      </form>

      {voiceHint ? (
        <p className={`chat__voice${voiceError ? ' is-error' : ''}`}>
          {voiceHint}
          {listening && elapsed > 0 ? ` · ${(elapsed / 1000).toFixed(1)}s` : ''}
          {native && voiceError ? (
            <button
              type="button"
              className="chat__voice-retry"
              onClick={() => {
                if (asrMode === 'standard') prepareStandard()
                else setSettingsOpen(true)
              }}
            >
              {asrMode === 'standard' ? '重新加载模型' : '打开语音设置'}
            </button>
          ) : null}
        </p>
      ) : null}

      {guideOpen && (
        <ApiGuide
          onClose={() => setGuideOpen(false)}
          onGo={() => {
            setGuideOpen(false)
            setSettingsOpen(true)
          }}
        />
      )}

      {introOpen && !guideOpen && (
        <ChatIntro
          onClose={() => {
            try {
              window.localStorage.setItem('ledger.chat.intro', '1')
            } catch (error) {
              /* 忽略 */
            }
            setIntroOpen(false)
          }}
        />
      )}

      {settingsOpen && (
        <AiSettings
          providerId={providerId}
          custom={customProvider}
          native={native}
          asrMode={asrMode}
          standardInfo={standardInfo}
          highInfo={highInfo}
          onStandardRetry={() => prepareStandard()}
          onHighDownload={startHighDownload}
          onHighCancel={cancelHigh}
          onHighDelete={removeHigh}
          appVersion={appVersion}
          checkingUpdate={checkingUpdate}
          updateNote={updateNote}
          onCheckUpdate={onCheckUpdate}
          onClose={() => setSettingsOpen(false)}
          onSave={(payload) => {
            saveProvider(payload.providerId)
            PROVIDER_ORDER.forEach((id) => saveProviderKey(id, payload.keys?.[id] || ''))
            saveCustomProvider(payload.custom)
            saveAsrMode(payload.asrMode)
            setProviderId(payload.providerId)
            setProvider(providerConfig(payload.providerId, payload.custom))
            setApiKey(payload.keys?.[payload.providerId] || '')
            setCustomProvider(payload.custom)
            setAsrMode(payload.asrMode)
            setSettingsOpen(false)
            setError('')
          }}
        />
      )}
    </div>
  )
}

function ApiGuide({ onClose, onGo }) {
  return (
    <div className="overlay overlay--center" role="presentation" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="怎么获取 AI 服务的 API Key"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="dialog__badge">
          <Icon name="sliders" size={18} />
        </span>
        <h2 className="dialog__title">挑一家 AI 服务商，填上 Key</h2>
        <p className="dialog__body">
          「问一问」支持智谱 GLM、DeepSeek，以及任何 OpenAI 兼容接口。推荐先用智谱 GLM 的免费额度。
        </p>
        <ol className="dialog__steps">
          <li>
            打开{' '}
            <a href="https://open.bigmodel.cn" target="_blank" rel="noreferrer">
              open.bigmodel.cn
            </a>
            ，用手机号注册并登录智谱开放平台（可能需实名认证）。
          </li>
          <li>进入控制台 →「API Keys」创建一把 Key，复制那串字符（通常只完整显示一次）。</li>
          <li>回到这里打开设置，选「智谱 GLM」，粘贴 Key 后保存。</li>
        </ol>
        <p className="dialog__hint">
          Key 只存在这台设备里；问一问时会把你的问题和必要账本摘要发给所选服务商。不填 Key
          也能记账、看统计、用离线语音，只是问一问会走本地规则。
        </p>
        <div className="dialog__actions">
          <button type="button" className="dialog__btn" onClick={onClose}>
            先不用
          </button>
          <button type="button" className="dialog__btn dialog__btn--primary" onClick={onGo}>
            去设置
          </button>
        </div>
      </div>
    </div>
  )
}

function ChatIntro({ onClose }) {
  return (
    <div className="overlay overlay--center" role="presentation" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="问一问怎么用"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="dialog__badge">
          <Icon name="chat" size={18} />
        </span>
        <h2 className="dialog__title">问一问能干什么</h2>
        <ul className="dialog__list">
          <li>说「记一笔 奶茶 12 块」，直接记进账本</li>
          <li>说「刚才那笔删掉」「改成 15 块」，它会动手改</li>
          <li>问「这个月吃饭花了多少」，它按你的明细回答</li>
        </ul>
        <div className="dialog__actions">
          <button type="button" className="dialog__btn dialog__btn--primary" onClick={onClose}>
            知道了
          </button>
        </div>
      </div>
    </div>
  )
}

const ASR_OPTIONS = [
  {
    id: 'standard',
    title: '标准',
    badge: '内置 · 离线',
    note: '流式识别，边说边出字；模型随 App 打包，开箱即用。',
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
    note: '调用系统语音识别，不占额外存储；是否联网或收费取决于手机厂商。',
  },
]

const formatModelSize = (bytes) => {
  const value = Number(bytes) || 0
  if (value >= 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
  if (value >= 1024) return `${Math.round(value / 1024)} KB`
  return `${value} B`
}

function AiSettings({
  providerId,
  custom,
  native,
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
  onClose,
  onSave,
}) {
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
  const [tab, setTab] = useState('ai')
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

  return (
    <div className="overlay overlay--center" role="presentation" onClick={onClose}>
      <div
        className="dialog dialog--wide"
        role="dialog"
        aria-modal="true"
        aria-label="设置"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="dialog__badge">
          <Icon name="sliders" size={18} />
        </span>
        <h2 className="dialog__title">设置</h2>
        <div className="settings-tabs" role="tablist" aria-label="设置分类">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ai'}
            className={`settings-tab${tab === 'ai' ? ' is-active' : ''}`}
            onClick={() => setTab('ai')}
          >
            AI 服务商
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'voice'}
            className={`settings-tab${tab === 'voice' ? ' is-active' : ''}`}
            onClick={() => setTab('voice')}
          >
            语音识别
          </button>
        </div>
        <p className="dialog__body">
          {tab === 'ai'
            ? '每一家服务的 Key 分开保存；切换服务商不会丢掉其他家的配置。'
            : '选择语音识别档位，并管理高精度离线模型。'}
        </p>

        {tab === 'ai' ? (
          <p className="settings-billing">
            AI 服务商由你自备 Key，对话费用由对应服务商按实际用量收取；不填 Key 时只使用本地规则，不产生 AI 调用费用。
          </p>
        ) : null}

        {tab === 'ai' ? (
        <section className="settings-section" aria-label="AI 服务商">
          <h3 className="settings-section__title">AI 服务商</h3>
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
                填到 /v1 会自动补全 /chat/completions；也可以直接填完整地址。需要接口支持 Function
                Calling；Kimi、通义、本地 Ollama / llama-server 都可以。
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
                免费额度以智谱官方为准；Key 只保存在这台设备。记账时只把问题与必要的账本摘要发给智谱；不填
                Key 时问一问会走本地规则。
              </p>
            </div>
          ) : null}

          {chosen === 'deepseek' ? (
            <p className="settings-hint">
              DeepSeek 官方接口按量计费；旧版本的 DeepSeek Key 会自动沿用。只有 DeepSeek
              会提示账户余额不足，其他服务商不会误报。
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

        {tab === 'voice' ? native ? (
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
                          {highInfo.source ? ` · 来源 ${String(highInfo.source).replace(/^https?:\/\//, '').split('/')[0]}` : ''}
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
        ) : null}

        <div className="settings-update">
          <span>
            One记账 v{appVersion}
            {updateNote ? ` · ${updateNote}` : ''}
          </span>
          <button type="button" className="text-link" onClick={onCheckUpdate} disabled={checkingUpdate}>
            {checkingUpdate ? '正在检查…' : '检查更新'}
          </button>
        </div>
        <div className="dialog__actions">
          <button type="button" className="dialog__btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="dialog__btn dialog__btn--primary" onClick={submit}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
