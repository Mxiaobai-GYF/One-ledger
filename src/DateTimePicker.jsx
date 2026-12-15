import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './icons.jsx'

/**
 * 应用内的日期 / 时间选择面板。
 * 不唤起系统日期时钟，外观跟随 One Ledger 的雾蓝玻璃风格：
 * 日期用月历，时间用带惯性的双列滚轮，桌面与手机同一套。
 */

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']
const ITEM_HEIGHT = 44

const pad = (number) => String(number).padStart(2, '0')

const parseDate = (value) => {
  const parts = String(value || '').split('-').map(Number)
  const fallback = new Date()
  const year = parts[0] || fallback.getFullYear()
  const month = parts[1] || fallback.getMonth() + 1
  const day = parts[2] || fallback.getDate()
  return { year, month, day }
}

const isoOf = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`

const nowParts = () => {
  const date = new Date()
  return {
    date: isoOf(date.getFullYear(), date.getMonth() + 1, date.getDate()),
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  }
}

const weekdayOf = (value) => {
  const { year, month, day } = parseDate(value)
  return WEEKDAYS[(new Date(year, month - 1, day).getDay() + 6) % 7]
}

function WheelColumn({ label, value, max, onChange }) {
  const [active, setActive] = useState(value)
  const listRef = useRef(null)
  const internalRef = useRef(value)

  // 首次挂载就把滚轮停在当前值，否则会出现「显示 23:10、滚轮却停在 00」的错位
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = internalRef.current * ITEM_HEIGHT
  }, [])

  useEffect(() => {
    if (value === internalRef.current) return
    internalRef.current = value
    setActive(value)
    if (listRef.current) listRef.current.scrollTop = value * ITEM_HEIGHT
  }, [value])

  const commit = (next, fromClick = false) => {
    const index = Math.min(max, Math.max(0, next))
    if (index !== internalRef.current) {
      internalRef.current = index
      setActive(index)
      onChange(index)
    }
    if (fromClick && listRef.current) {
      listRef.current.scrollTo({ top: index * ITEM_HEIGHT, behavior: 'smooth' })
    }
  }

  const onScroll = () => {
    const el = listRef.current
    if (!el) return
    commit(Math.round(el.scrollTop / ITEM_HEIGHT))
  }

  return (
    <div className="wheel">
      <span className="wheel__label">{label}</span>
      <div className="wheel__well" role="listbox" aria-label={label}>
        <span className="wheel__highlight" aria-hidden="true" />
        <div className="wheel__list" ref={listRef} onScroll={onScroll}>
          {Array.from({ length: max + 1 }, (_, index) => (
            <button
              key={index}
              type="button"
              role="option"
              aria-selected={index === active}
              tabIndex={index === active ? 0 : -1}
              className={`wheel__item${index === active ? ' is-active' : ''}`}
              onClick={() => commit(index, true)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  commit(active + (event.key === 'ArrowDown' ? 1 : -1))
                }
              }}
            >
              {pad(index)}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function DateTimePicker({ mode = 'date', date, time, onClose, onApply }) {
  const [tab, setTab] = useState(mode === 'time' ? 'time' : 'date')
  const [draftDate, setDraftDate] = useState(date)
  const [draftTime, setDraftTime] = useState(time || '00:00')
  const initial = parseDate(date)
  const [view, setView] = useState({ year: initial.year, month: initial.month })
  const panelRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const previous = document.activeElement
    panelRef.current?.focus({ preventScroll: true })
    const onKey = (event) => {
      if (event.key === 'Escape') closeRef.current?.()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (previous && typeof previous.focus === 'function') previous.focus({ preventScroll: true })
    }
  }, [])

  const cells = useMemo(() => {
    const { year, month } = view
    const offset = (new Date(year, month - 1, 1).getDay() + 6) % 7
    return Array.from({ length: 42 }, (_, index) => {
      const day = new Date(year, month - 1, 1 - offset + index)
      const value = isoOf(day.getFullYear(), day.getMonth() + 1, day.getDate())
      return {
        value,
        day: day.getDate(),
        outside: day.getMonth() + 1 !== month,
        date: day,
      }
    })
  }, [view])

  const today = nowParts().date
  const [hour, minute] = draftTime.split(':').map(Number)
  const picked = parseDate(draftDate)

  const moveMonth = (delta) => {
    setView((current) => {
      const next = new Date(current.year, current.month - 1 + delta, 1)
      return { year: next.getFullYear(), month: next.getMonth() + 1 }
    })
  }

  const chooseDay = (cell) => {
    setDraftDate(cell.value)
    if (cell.outside) setView({ year: cell.date.getFullYear(), month: cell.date.getMonth() + 1 })
  }

  const useNow = () => {
    const now = nowParts()
    setDraftDate(now.date)
    setDraftTime(now.time)
    const parsed = parseDate(now.date)
    setView({ year: parsed.year, month: parsed.month })
  }

  const setHour = (next) =>
    setDraftTime((current) => `${pad(next)}:${current.split(':')[1] || '00'}`)
  const setMinute = (next) =>
    setDraftTime((current) => `${current.split(':')[0] || '00'}:${pad(next)}`)

  const presets = [
    { label: '早上', time: '08:00' },
    { label: '中午', time: '12:00' },
    { label: '傍晚', time: '18:00' },
    { label: '睡前', time: '22:30' },
  ]

  return createPortal(
    <div
      className="picker-layer"
      role="presentation"
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="picker"
        role="dialog"
        aria-modal="true"
        aria-label="选择记账日期和时间"
        tabIndex={-1}
        ref={panelRef}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="picker__head">
          <div>
            <span className="picker__eyebrow">记账时间</span>
            <h2>{tab === 'date' ? '选个日期' : '定个时间'}</h2>
          </div>
          <button type="button" className="picker__close" onClick={onClose} aria-label="关闭">
            <Icon name="close" size={16} />
          </button>
        </header>

        <div className="picker__tabs" role="tablist" aria-label="选择日期或时间">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'date'}
            className={tab === 'date' ? 'is-active' : ''}
            onClick={() => setTab('date')}
          >
            <Icon name="calendar" size={15} />
            日期
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'time'}
            className={tab === 'time' ? 'is-active' : ''}
            onClick={() => setTab('time')}
          >
            <Icon name="clock" size={15} />
            时间
          </button>
          <button type="button" className="picker__now" onClick={useNow}>
            此刻
            <span>{nowParts().date.slice(5).replace('-', '/')} {nowParts().time}</span>
          </button>
        </div>

        <div className="picker__stage">
          {tab === 'date' ? (
            <div className="calendar">
              <div className="calendar__bar">
                <button type="button" onClick={() => moveMonth(-1)} aria-label="上个月">
                  <Icon name="left" size={15} />
                </button>
                <strong>
                  {view.year} 年 {view.month} 月
                </strong>
                <button type="button" onClick={() => moveMonth(1)} aria-label="下个月">
                  <Icon name="right" size={15} />
                </button>
              </div>
              <div className="calendar__week" aria-hidden="true">
                {WEEKDAYS.map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>
              <div className="calendar__grid">
                {cells.map((cell) => {
                  const selected = cell.value === draftDate
                  return (
                    <button
                      key={cell.value}
                      type="button"
                      aria-label={`${cell.date.getFullYear()}年${cell.date.getMonth() + 1}月${cell.date.getDate()}日 周${weekdayOf(cell.value)}`}
                      aria-pressed={selected}
                      className={[
                        'calendar__day',
                        cell.outside ? 'is-outside' : '',
                        selected ? 'is-selected' : '',
                        cell.value === today ? 'is-today' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => chooseDay(cell)}
                    >
                      {cell.day}
                    </button>
                  )
                })}
              </div>
              <div className="calendar__foot">
                <span>
                  已选 {picked.year} 年 {picked.month} 月 {picked.day} 日 · 周{weekdayOf(draftDate)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const now = parseDate(today)
                    setDraftDate(today)
                    setView({ year: now.year, month: now.month })
                  }}
                >
                  回到今天
                </button>
              </div>
            </div>
          ) : (
            <div className="time-panel">
              <div className="time-panel__display">
                <span>{pad(hour)}</span>
                <i>:</i>
                <span>{pad(minute)}</span>
                <em>24 小时制</em>
              </div>
              <div className="time-panel__wheels">
                <WheelColumn label="时" value={hour} max={23} onChange={setHour} />
                <span className="time-panel__colon">:</span>
                <WheelColumn label="分" value={minute} max={59} onChange={setMinute} />
              </div>
              <div className="time-panel__presets" aria-label="常用时间">
                {presets.map((preset) => (
                  <button
                    key={preset.time}
                    type="button"
                    className={draftTime === preset.time ? 'is-active' : ''}
                    onClick={() => setDraftTime(preset.time)}
                  >
                    <span>{preset.label}</span>
                    {preset.time}
                  </button>
                ))}
              </div>
              <p className="time-panel__hint">上下拨动滚轮，或直接点数字</p>
            </div>
          )}
        </div>

        <footer className="picker__foot">
          <button type="button" className="picker__btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="picker__btn picker__btn--primary" onClick={() => onApply(draftDate, draftTime)}>
            <Icon name="check" size={15} />
            选好了
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
