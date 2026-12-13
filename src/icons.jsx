import React from 'react'

const ICONS = {
  food: (
    <>
      <path d="M4 11.5h16a8 8 0 0 1-16 0Z" />
      <path d="M8.5 8.5c0-1.6 1.4-2 1.4-3.5" />
      <path d="M12.5 8.5c0-1.8 1.5-2.2 1.5-4" />
      <path d="M2.8 19.5h18.4" />
    </>
  ),
  snack: (
    <>
      <path d="M12 3.2a8.8 8.8 0 1 0 8.6 10.5A6.2 6.2 0 0 1 12 3.2Z" />
      <circle cx="10" cy="11" r=".9" />
      <circle cx="13.6" cy="14.2" r=".9" />
      <circle cx="9.2" cy="16" r=".9" />
    </>
  ),
  daily: (
    <>
      <path d="M9.5 3.5h5v2.6h-5z" />
      <path d="M8 6.1h8a2.2 2.2 0 0 1 2.2 2.2v9.4a2.4 2.4 0 0 1-2.4 2.4H8.2a2.4 2.4 0 0 1-2.4-2.4V8.3A2.2 2.2 0 0 1 8 6.1Z" />
      <path d="M9.6 11.4h4.8" />
    </>
  ),
  transport: (
    <>
      <path d="M4.5 15.5v-4l1.6-3.2A2.4 2.4 0 0 1 8.3 7h7.4a2.4 2.4 0 0 1 2.2 1.3l1.6 3.2v4" />
      <path d="M4.5 15.5h15v2.6a1 1 0 0 1-1 1h-1.4a1 1 0 0 1-1-1v-.6h-7.2v.6a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1Z" />
      <circle cx="8" cy="13" r=".8" />
      <circle cx="16" cy="13" r=".8" />
    </>
  ),
  fruit: (
    <>
      <path d="M12 8.2c-1.6-1.8-4-2.2-5.6-.8-1.9 1.6-2.2 4.6-1 7.4 1 2.4 2.6 4.3 4.2 4.3.9 0 1.6-.4 2.4-.4s1.5.4 2.4.4c1.6 0 3.2-1.9 4.2-4.3 1.2-2.8.9-5.8-1-7.4-1.6-1.4-4-1-5.6.8Z" />
      <path d="M12 8.2c0-2.2 1.2-3.6 3.2-4.1" />
    </>
  ),
  fun: (
    <>
      <path d="M7.6 7.5h8.8a4.6 4.6 0 0 1 4.5 5.6l-.7 3.4a2.5 2.5 0 0 1-4.3 1.2l-1.2-1.3H9.3l-1.2 1.3a2.5 2.5 0 0 1-4.3-1.2l-.7-3.4A4.6 4.6 0 0 1 7.6 7.5Z" />
      <path d="M8 12v2.4M6.8 13.2h2.4" />
      <circle cx="15.8" cy="12.2" r=".9" />
      <circle cx="17.6" cy="14" r=".9" />
    </>
  ),
  utility: (
    <>
      <path d="M13.4 3 5.8 13.4h5l-1.2 7.6 7.6-10.4h-5Z" />
    </>
  ),
  transfer: (
    <>
      <path d="M4.5 8.5h13.2l-3-3" />
      <path d="M19.5 15.5H6.3l3 3" />
    </>
  ),
  express: (
    <>
      <path d="M12 3.6 20 8v8l-8 4.4L4 16V8Z" />
      <path d="M4 8l8 4.4L20 8" />
      <path d="M12 12.4v8" />
    </>
  ),
  salary: (
    <>
      <rect x="3.2" y="6.4" width="17.6" height="11.2" rx="2" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M6.4 10v4M17.6 10v4" />
    </>
  ),
  gift: (
    <>
      <rect x="3.6" y="9.2" width="16.8" height="11" rx="1.6" />
      <path d="M3.6 12.8h16.8" />
      <path d="M12 9.2v11" />
      <path d="M8.4 9.2c-1.4 0-2.4-1-2.4-2.2S7 4.8 8.4 4.8c2 0 3.6 2.4 3.6 4.4M15.6 9.2c1.4 0 2.4-1 2.4-2.2s-1-2.2-2.4-2.2c-2 0-3.6 2.4-3.6 4.4" />
    </>
  ),
  reimburse: (
    <>
      <path d="M6 3.6h12v16.8l-2.4-1.6-2.4 1.6-2.4-1.6L8.4 20.4 6 18.8Z" />
      <path d="M9.2 8.6h5.6M9.2 12.4h5.6" />
    </>
  ),
  overview: (
    <>
      <rect x="3.6" y="3.6" width="7" height="7" rx="1.4" />
      <rect x="13.4" y="3.6" width="7" height="7" rx="1.4" />
      <rect x="3.6" y="13.4" width="7" height="7" rx="1.4" />
      <rect x="13.4" y="13.4" width="7" height="7" rx="1.4" />
    </>
  ),
  list: (
    <>
      <path d="M8.6 6.4h11.8M8.6 12h11.8M8.6 17.6h11.8" />
      <circle cx="4.6" cy="6.4" r=".9" />
      <circle cx="4.6" cy="12" r=".9" />
      <circle cx="4.6" cy="17.6" r=".9" />
    </>
  ),
  chart: (
    <>
      <path d="M12 3.6a8.4 8.4 0 1 0 8.4 8.4" />
      <path d="M12 3.6v8.4h8.4A8.4 8.4 0 0 0 12 3.6Z" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5.2v13.6M5.2 12h13.6" />
    </>
  ),
  left: <path d="M14.4 5.6 8 12l6.4 6.4" />,
  right: <path d="M9.6 5.6 16 12l-6.4 6.4" />,
  close: <path d="M6.4 6.4l11.2 11.2M17.6 6.4 6.4 17.6" />,
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.2" />
      <path d="M15.4 15.4 20 20" />
    </>
  ),
  spark: (
    <>
      <path d="M12 3.4l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8Z" />
      <path d="M18.6 15.4l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z" />
    </>
  ),
  education: (
    <>
      <path d="M2.8 8.6 12 4.4l9.2 4.2L12 12.8Z" />
      <path d="M6.4 10.9v4.5c0 1.4 2.5 2.6 5.6 2.6s5.6-1.2 5.6-2.6v-4.5" />
      <path d="M21.2 8.6v5.4" />
    </>
  ),
  digital: (
    <>
      <rect x="6.6" y="2.8" width="10.8" height="18.4" rx="2.4" />
      <path d="M10.6 5.6h2.8" />
      <path d="M11 18.4h2" />
    </>
  ),
  saving: (
    <>
      <path d="M4.2 11.4h15.6v5.2a3 3 0 0 1-3 3H7.2a3 3 0 0 1-3-3Z" />
      <path d="M6.6 11.4V8a2.4 2.4 0 0 1 2.4-2.4h6a2.4 2.4 0 0 1 2.4 2.4v3.4" />
      <path d="M9.6 7h4.8" />
      <circle cx="15.4" cy="15.4" r=".9" />
    </>
  ),
  living: (
    <>
      <path d="M4 10.6 12 4l8 6.6" />
      <path d="M6.2 9.6v9.6a1 1 0 0 0 1 1h9.6a1 1 0 0 0 1-1V9.6" />
      <path d="M10.4 20.2v-4.4h3.2v4.4" />
    </>
  ),
  knowledge: (
    <>
      <path d="M3.6 7.4a1.8 1.8 0 0 1 1.8-1.8h3.4l2 2.2h7.8a1.8 1.8 0 0 1 1.8 1.8v7.6a1.8 1.8 0 0 1-1.8 1.8H5.4a1.8 1.8 0 0 1-1.8-1.8Z" />
      <path d="M8.4 13.4h7.2" />
    </>
  ),
  book: (
    <>
      <path d="M5.2 4.6A2.2 2.2 0 0 1 7.4 2.4h11.2v16.4H7.4a2.2 2.2 0 0 0-2.2 2.2Z" />
      <path d="M5.2 4.6v16.4" />
      <path d="M8.8 7.4h6.2M8.8 11h4.6" />
    </>
  ),
  receipt: (
    <>
      <path d="M5.6 3.4h12.8v17.2l-2.2-1.5-2.2 1.5-2-1.5-2.2 1.5-2.2-1.5-2-1.5Z" />
      <path d="M9 8.4h6M9 12.2h6" />
    </>
  ),
  more: (
    <>
      <circle cx="5.6" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="18.4" cy="12" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  edit: (
    <>
      <path d="M4.4 19.6l.9-4.2L15.8 5a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.6 18.7Z" />
      <path d="M14 6.8 17.2 10" />
    </>
  ),
  trash: (
    <>
      <path d="M4.8 6.8h14.4" />
      <path d="M9.4 6.8V4.6h5.2v2.2" />
      <path d="M6.6 6.8 7.4 19a1.4 1.4 0 0 0 1.4 1.3h6.4a1.4 1.4 0 0 0 1.4-1.3l.8-12.2" />
      <path d="M10.6 10.4v6M13.4 10.4v6" />
    </>
  ),
  chat: (
    <>
      <path d="M4.2 6.6A2.2 2.2 0 0 1 6.4 4.4h11.2a2.2 2.2 0 0 1 2.2 2.2v7.2a2.2 2.2 0 0 1-2.2 2.2H10l-4.2 3.6v-3.6a1.6 1.6 0 0 1-1.6-1.6Z" />
      <path d="M8.6 8.8h6.8M8.6 12h4.4" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </>
  ),
  sliders: (
    <>
      <path d="M4.5 8h9M17.5 8H20M4.5 16h3M11.5 16H20" />
      <circle cx="15" cy="8" r="2.1" />
      <circle cx="9" cy="16" r="2.1" />
    </>
  ),
  backspace: (
    <>
      <path d="M8.4 5.6h10.4a1.6 1.6 0 0 1 1.6 1.6v9.6a1.6 1.6 0 0 1-1.6 1.6H8.4L3.2 12Z" />
      <path d="M11.6 9.6 16 14.4M16 9.6l-4.4 4.8" />
    </>
  ),
  check: <path d="M5.2 12.6 10 17.2 19 7.4" />,
  calendar: (
    <>
      <rect x="4" y="5.6" width="16" height="14.4" rx="2" />
      <path d="M4 10h16M8.6 3.6v4M15.4 3.6v4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.6V12l3 2" />
    </>
  ),
  doc: (
    <>
      <path d="M6.4 3.6h7.2l4.4 4.4v12.4H6.4Z" />
      <path d="M13.4 3.6v4.6h4.6" />
    </>
  ),
}

export function Icon({ name, size = 18, stroke = 1.5, className = '' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name] || ICONS.overview}
    </svg>
  )
}