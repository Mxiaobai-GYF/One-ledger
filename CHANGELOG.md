# 更新日志

本文件记录每个正式版本的变化。版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## v1.0.0 — 2026-12-14

项目正式更名为 **One Ledger**：网页标题、界面品牌、文档与安装包文件名统一改为 One Ledger；
手机桌面图标名仍保留「One记账」（`strings.xml` 的 `app_name` 未改），方便已装旧版的用户辨识。

第一个正式版本。网页端与安卓端功能对齐，账本数据只存在本机。

分发包：`scripts/pack-ios.ps1` 生成 `builds/OneLedger-1.0.0-ios-xcode.zip`（Xcode 工程 + 内置 Capacitor 原生源码，
Mac 上 `pod install` 即可编译，无需 npm）与 `builds/OneLedger-1.0.0-web.zip`（可直接托管的 PWA）。

安装包：`builds/OneLedger-1.0.0-release.apk`（50.9 MB，versionCode 3 / versionName 1.0.0，
RSA-4096 正式签名，`debuggable=false`，含内置离线语音模型，支持 arm64-v8a 与 armeabi-v7a）。

### 记账

- 首页概览：月份切换、收支/结余、支出排行、近半年柱状图、最近记录、分类占比环图。
- 账单页：按天分组、同一天内按时间排序、点整条卡片打开明细。
- 记账表单：金额、分类、日期、时间、备注；支持编辑与删除。
- 分类页：支出/收入分栏，自定义分类的增删。
- 统计页：月份环形占比、分类日曲线、月度趋势。
- 所有记录存 localStorage（`ledger.records.v3`），刷新不丢。

### 问一问（AI）

- 接 DeepSeek，基于当前账本回答「这个月花了多少」「哪类涨得最快」这类问题。
- 支持直接改账：模型调用工具后立刻执行，界面显示这次动了哪几条账，并给一步「撤销」。
- 支持语音提问：录音 → 本地离线识别 → 自动发送。
- 走 OpenAI 兼容协议，换服务商只需改 `server/deepseek-proxy.mjs` 与 `src/native.js` 里的接口地址；不填 Key 时退回本地规则问答。

### 语音

- 网页端：浏览器录音，WAV 编码后交给本机服务识别（sherpa-onnx / 可选 whisper.cpp）。
- 安卓端：内置 Vosk 中文小模型，装好后首次启动在后台解压（约 40MB，15 秒左右），之后完全离线；解压失败或架构不支持时自动回落到系统语音识别。

### 安卓

- Capacitor 6 打包，透明状态栏 + 边到边显示，`MainActivity` 在 `onCreate`/`onResume`/`onWindowFocusChanged` 各强制一次，避免从后台回来被主题刷回实色。
- 手机上侧栏变抽屉（左侧导航 / 右侧最近一笔），底部标签栏；可拖动的悬浮胶囊用来切换 AI / 记账 / 语音。
- 返回键：不在首页先回上一页，在首页才退出。
- 刘海屏/挖孔屏：`env(safe-area-inset-*)` + 原生注入的状态栏高度变量，不写死任何机型比例。

### 工程

- Vite 6 + React 18，无 UI 框架，样式全在 `src/styles.css`。
- `server/deepseek-proxy.mjs` 作为 Vite 插件同时提供 `/api/chat`（SSE 流式）和 `/api/asr`。
- 语音模型不入库，用 `scripts/fetch-vosk-model.ps1` 下载并压平目录结构。
- 打包产物：release 走 `gradlew.bat assembleRelease`，输出 `android/app/build/outputs/apk/release/app-release.apk`；debug 版在 `.../apk/debug/app-debug.apk`。两者都含离线语音模型。

### iOS 与 PWA（2026-12-14 增补）

同一版本新增 iOS 支持，安卓安装包不受影响（仍是 1.0.0 / versionCode 3）。

- 新增 `ios/` Capacitor 工程：包名 `com.one.ledger`，应用名 `One记账`，最低 iOS 13，版本 1.0.0 / build 3。
- `Info.plist` 配好麦克风与语音识别用途说明、允许本地网络、`ITSAppUsesNonExemptEncryption = false`。
- 图标与启动图由 `npm run ios:assets`（`scripts/gen-ios-assets.py`）从 `assets/` 生成，米色 `#F4F2ED` 与网页一致。
- 语音在 iOS 上使用 Apple 系统识别（Vosk 离线模型仍只在安卓原生实现），无权限或不可用时自然回落。
- 新增 `scripts/build-ios.sh`（screen / archive / export 三种模式）、`ios/App/ExportOptions.plist` 与 `docs/ios.md`。
- 新增 PWA：`public/manifest.webmanifest`、`public/sw.js`（导航网络优先、静态资源缓存优先、`/api/` 直连）、多尺寸图标；iPhone Safari「添加到主屏幕」即为全屏离线 App。
