import React, { useEffect, useRef, useState } from 'react'
import { money } from './data.js'

/**
 * 金额滚动数字。
 *
 * 数值变化时，按「从个位向左」的顺序错峰滚动：
 * 上涨时数字自下而上翻到新值，下跌时从上往下翻，像小瀑布一样接力。
 * 首次出现不播动画；不支持或关闭动效时直接显示静态金额。
 */

const reduceMotion = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

export default function RollingMoney({ value, prefix = '¥', className = '', label }) {
  const number = Number(value) || 0
  const text = money(number)
  const [still] = useState(reduceMotion)
  const [display, setDisplay] = useState({ current: text, previous: text, dir: 'up', step: 0 })
  const textRef = useRef(text)
  const numberRef = useRef(number)

  useEffect(() => {
    const previousNumber = numberRef.current
    numberRef.current = number
    if (text === textRef.current) return
    const previousText = textRef.current
    textRef.current = text
    setDisplay((state) => ({
      current: text,
      previous: previousText,
      dir: number >= previousNumber ? 'up' : 'down',
      step: state.step + 1,
    }))
  }, [text, number])

  // 动画播完再收掉旧数字那一条，避免长期保留两层文字
  useEffect(() => {
    if (display.step === 0 || display.previous === display.current) return undefined
    const timer = window.setTimeout(() => {
      setDisplay((state) => (state.previous === state.current ? state : { ...state, previous: state.current }))
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [display.step, display.previous, display.current])

  if (still) {
    return (
      <span className={`money-roll${className ? ` ${className}` : ''}`}>
        {prefix && <span className="money-roll__prefix">{prefix}</span>}
        {text}
      </span>
    )
  }

  const current = Array.from(display.current)
  const previous = Array.from(display.previous)
  const width = Math.max(current.length, previous.length)
  const settled = display.previous === display.current

  const at = (chars, position) => chars[position - (width - chars.length)] || ''

  return (
    <span
      className={`money-roll${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={label ? `${label} ${prefix}${text}` : `${prefix}${text}`}
    >
      {prefix && (
        <span className="money-roll__prefix" aria-hidden="true">
          {prefix}
        </span>
      )}
      <span className="money-roll__digits" aria-hidden="true">
        {Array.from({ length: width }, (_, position) => {
          const next = at(current, position)
          const before = at(previous, position)
          if (settled || next === before) {
            return (
              <span className="money-roll__slot" key={`slot-${position}`}>
                <span className="money-roll__glyph">{next}</span>
              </span>
            )
          }
          const order = width - 1 - position
          return (
            <span className="money-roll__slot" key={`slot-${position}-${display.step}`}>
              <span
                className={`money-roll__strip money-roll__strip--${display.dir}`}
                style={{ '--roll-delay': `${order * 14}ms` }}
              >
                {display.dir === 'up' ? (
                  <>
                    <span className="money-roll__glyph">{before}</span>
                    <span className="money-roll__glyph">{next}</span>
                  </>
                ) : (
                  <>
                    <span className="money-roll__glyph">{next}</span>
                    <span className="money-roll__glyph">{before}</span>
                  </>
                )}
              </span>
            </span>
          )
        })}
      </span>
    </span>
  )
}
