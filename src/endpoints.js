/**
 * 后端地址解析。
 *
 * 浏览器里跑 vite dev server 时，接口就在同源（''），请求 /api/chat 即可。
 * 打包成 Android 壳以后页面是 localhost 本地文件，没有后端，
 * 这时要在「设置」里填一台电脑的局域网地址（例如 http://192.168.1.7:5173）。
 */

export const SERVER_STORAGE = 'ledger.server.base'

export const readServer = () => {
  try {
    return (window.localStorage.getItem(SERVER_STORAGE) || '').trim().replace(/\/+$/, '')
  } catch (error) {
    return ''
  }
}

export const saveServer = (value) => {
  try {
    const clean = (value || '').trim().replace(/\/+$/, '')
    if (clean) window.localStorage.setItem(SERVER_STORAGE, clean)
    else window.localStorage.removeItem(SERVER_STORAGE)
  } catch (error) {
    /* 无痕模式写不进去，这次会话仍可用 */
  }
}

export const apiUrl = (path) => `${readServer()}${path}`

/** 是否运行在 Capacitor 原生壳里 */
export const isNativeShell = () =>
  typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.())