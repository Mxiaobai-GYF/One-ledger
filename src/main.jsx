import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './styles.css'

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

// 只在 Capacitor 安卓壳里执行：状态栏跟着米色主题走，原生启动图淡出后交给自己的描线动画
const capacitor = typeof window !== 'undefined' ? window.Capacitor : null
if (capacitor?.isNativePlatform?.()) {
  import('@capacitor/status-bar')
    .then(({ StatusBar }) =>
      Promise.all([
        // 透明悬浮状态栏：网页画到屏幕最顶端，时间/电量直接浮在页面背景上
        StatusBar.setOverlaysWebView({ overlay: true }),
        StatusBar.setStyle({ style: 'DARK' }),
        StatusBar.setBackgroundColor({ color: '#00000000' }),
      ]),
    )
    .catch(() => {})

  import('@capacitor/splash-screen')
    .then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 220 }))
    .catch(() => {})
}
// 浏览器安装（PWA）：注册 Service Worker，让「添加到主屏幕」后离线也能打开。
// 原生壳里不注册——壳子本身已经是离线 App，多一层缓存只会拖慢发版。
if (!capacitor?.isNativePlatform?.() && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {})
  })
}
