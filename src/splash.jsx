/**
 * One 品牌标识与开屏动画。
 *
 * 三条笔画依次描出（来自 开屏动画/One-开屏动画.html 的原始路径）：
 *   inner 350ms → main 1600ms → under 400ms，合计 2350ms。
 * 这里用 pathLength="1" + stroke-dasharray 归一化，省掉 JS 量长度。
 */

import React, { useRef } from 'react'

const PATHS = [
  { id: 'splash-inner', d: 'M 312 408 C 278 446, 240 512, 230 570', dur: 350, delay: 0 },
  {
    id: 'splash-main',
    d: 'M 448 392 C 438 342, 372 322, 312 350 C 242 382, 192 466, 196 550 C 199 626, 244 668, 296 650 C 358 628, 424 540, 442 458 C 448 430, 450 410, 448 392 C 440 448, 420 502, 402 530 C 434 498, 462 468, 486 462 C 476 498, 462 536, 454 566 C 474 520, 506 472, 538 458 C 562 448, 568 486, 558 530 C 552 558, 548 578, 560 584 C 582 540, 600 492, 610 452 C 648 436, 694 430, 724 436 C 680 448, 640 478, 624 506 C 646 496, 666 492, 680 494 C 654 516, 624 544, 612 566 C 660 582, 768 546, 850 520 C 874 514, 884 524, 872 540',
    dur: 1600,
    delay: 350,
  },
  { id: 'splash-under', d: 'M 340 664 C 446 642, 604 618, 714 614', dur: 400, delay: 1950 },
]

/** 静态标识：侧栏、加载态复用 */
export function OneMark({ width = 96, className = '', stroke = 9, ink = 'currentColor' }) {
  return (
    <svg
      className={className}
      width={width}
      viewBox="160 280 760 420"
      fill="none"
      role="img"
      aria-label="One"
    >
      {PATHS.map((path) => (
        <path
          key={path.id}
          d={path.d}
          stroke={ink}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  )
}

/** 开屏动画：三条路径描完后向上淡出；播放中任意位置连点两下，整层平滑渐隐 */
export default function Splash({ phase = 'in', onSkip }) {
  const lastTapRef = useRef(0)

  const handlePointerDown = (event) => {
    if (phase !== 'in') return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const now = performance.now()
    if (lastTapRef.current && now - lastTapRef.current <= 420) {
      lastTapRef.current = 0
      onSkip?.()
      return
    }
    lastTapRef.current = now
  }

  return (
    <div
      className={`splash${phase === 'out' ? ' is-done' : ''}`}
      aria-hidden="true"
      onPointerDown={handlePointerDown}
    >
      <svg className="splash__mark" viewBox="160 280 760 420" fill="none">
        {PATHS.map((path) => (
          <path
            key={path.id}
            className={`splash__stroke splash__stroke--${path.id.replace('splash-', '')}`}
            d={path.d}
            pathLength="1"
            style={{ animationDuration: `${path.dur}ms`, animationDelay: `${path.delay}ms` }}
          />
        ))}
      </svg>
      <span className="splash__word">记账 · 让每一笔都有迹可循</span>
      <span className="splash__skip">连点两下 · 跳过</span>
    </div>
  )
}