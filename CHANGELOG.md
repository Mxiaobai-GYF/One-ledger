# 更新日志

本文件记录每个正式版本的变化。版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## v1.2.0 — 2026-12-16

一次幅度较大的版本：AI 从单一服务商升级为**多服务商 + 自定义接口**，安卓语音从 Vosk 换成 **sherpa-onnx 双档离线识别**，并重做了 AI 与语音设置页。账本存储键与数据格式不变，升级不丢账目。

### AI 与语音设置

- **三家服务商**：新增智谱 GLM（`glm-4.7-flash`，免费推荐、200K 上下文、支持 Function Calling）与「自定义（OpenAI 兼容）」；DeepSeek 继续保留。
- 每个服务商的 API Key **分开保存**在本机，切换服务商不会丢别家的配置；旧版 DeepSeek Key 首次打开设置时自动迁移。
- 当前服务商不填 Key 也可使用，AI 问答自动退回本地规则；本机自定义服务（Ollama / llama-server 等）可不填 Key，地址只填到 `/v1` 时自动补 `/chat/completions`。
- 设置页改为可点击的服务商卡片，并带各服务商说明、Key 显隐按钮与申领指引（智谱免费 Key 的注册步骤）。
- 兼容 OpenAI 兼容协议的 `tools` 调用与流式/非流式响应；只读取回答 `content`，忽略 `reasoning_content`；对余额不足、Key 失效、限流、服务不可用分别提示。

### 语音（安卓）

- 移除 Vosk，接入 **sherpa-onnx Android v2.0.2**。
- **标准档**：中文流式 Zipformer 14M（压缩包约 20.9 MB）内置 APK，边说边出字、完全离线，首次使用解压到私有目录；点一下开始、再点一下结束。
- **高精度档**：SenseVoiceSmall int8（压缩包约 153 MB，解压约 229 MB）在设置页按需下载；按住说话、松手识别并带标点，支持 Silero VAD 自动切句、进度/速度显示、暂停/继续、取消与重新下载、多下载源自动重试、SHA-256 校验、仅 Wi-Fi 提示；已下载的模型可随时删除。
- 下载使用应用私有前台服务（带进度通知，Android 8+ 注册通知渠道），不经过 WebView 内存缓存；模型只存应用私有目录。
- 设备架构不支持、模型未就绪、加载失败或识别报错时自动改用系统语音识别，并保留原因提示。
- 语音提问统一走新的双档逻辑：离线识别完成后仍沿用「识别 → 填入并发送」的流程；语音按钮的状态提示、进度文案同步更新。

### 工程与发布

- versionCode 6 / versionName 1.2.0；正式 APK 46.9 MB（49,148,853 字节），RSA-4096 签名与 1.0.2 相同证书，支持 arm64-v8a / armeabi-v7a。
- 下载：`OneLedger-1.2.0-release.apk`（sha256 `a3f299564efa7f5d4ab464c0dc647811105c1f9e1a1d20c7d9bdbd3d60b7c594`）、`OneLedger-1.2.0-web.zip`（sha256 `1df36a9f6da5ed6b8acf6c72dff9b5109848e470f7f4774d5e24cdc154350c3a`）、高精度语音模型 `OneLedger-1.2.0-precise-model.zip`（sha256 `458e53119713252cf905f7dc70c842fd8632b4f2b748dd4d5b6ee1617262f476`）。
- 新增 `scripts/fetch-speech-models.ps1` 准备标准档模型与 Silero VAD；`fetch-vosk-model.ps1` 保留为转向新脚本的兼容入口。
- `README.md` 更新为多服务商、双档语音与 v1.2.0 构建/下载说明。
- 数据仍存 `localStorage` 的 `ledger.records.v3`，无迁移步骤。

## v1.0.2 — 2026-12-15

一次体验向的小版本：不增加新的记账功能，把「数字变化、选时间、开屏」这三个每天都会碰到的瞬间做得更顺手。

### 体验优化

- **金额瀑布滚动**：新增、修改或删除账目后，首页总支出、今日收支、日均支出、侧栏本月结余，以及账单 / 统计页的汇总金额与日均、单日最高，会按位从个位向左错峰翻滚到新值。金额增加向上滚、减少向下滚，旧数字保留到动画结束再收起；首次进入页面不播，系统开启「减少动态效果」时直接显示静态数字。
- **自绘日期 / 时间选择器**：记账表单里的日期、时间不再调用系统原生弹窗。日期用月历（支持跨月、回到今天），时间用 24 小时制双列滚轮（支持滑动、点选、方向键、此刻，以及早上 / 中午 / 傍晚 / 睡前快捷时段）；点「选好了」才写回表单，点「取消」不改原值。手机与桌面使用同一套外观。
- **开屏双击渐隐**：开屏动画播放中，在任意位置 420ms 内连点两下即可跳过；跳过与自然结束走同一套约 0.5 秒的渐隐（内容轻微上移），不硬切、不闪屏。底部增加「连点两下 · 跳过」提示。

### 版本与产物

- versionCode 5 / versionName 1.0.2；正式包 51.0 MB，RSA-4096 签名，含离线语音模型，支持 arm64-v8a / armeabi-v7a。
- 下载：`OneLedger-1.0.2-release.apk`（sha256 `36665b9a81fe5111ac68c418b5b49090697bd020f7ab6c62f82e8a3db30ba79e`）、`OneLedger-1.0.2-web.zip`（sha256 `490771a0f3d2a8c1cee25c95d5ce88972d8f1657539ab3e59a3ada6bb72fb2f1`）。
- 账本存储键（`ledger.records.v3`）与数据格式不变，网页端与安卓端同步更新，升级不丢已有账目。

## v1.0.1 — 2026-12-14

修复第三方核查报告指出的 4 个真实缺陷与 7 处文档失真：数据更准，模型拿到的账本不再出错。

### 修复（账本与 AI 数据正确性）

- `buildDataset` 逐条明细的收支判断由 `item.type` 改为 `item.kind`：此前发给模型的上下文把每一笔收入都标成了「支出」。
- 工具参数校验收紧：分类不再按分类名模糊包含兜底，对不上直接报错并列出可用分类；日期校验日历真实性（`2026-02-31` 拒绝）；`time` 校验 `00:00–23:59`；`update_record` 遇到非法日期不再静默忽略。
- 收入分类「转账」更名「转入」，消除与支出分类「转账」重名，模型拿到的分类清单不再有歧义。
- 本地规则问答支持「上个月 / 昨天」；问其它周期（去年、上周、某年某月）明确回复「本地只支持本月 / 上个月 / 今天 / 昨天」，不再静默按本月作答。
- 系统提示词品牌名改回 One Ledger；分类规则改为「只能用账本里已有的分类，不确定先问用户」。

### 文档对齐

- README / CHANGELOG 与实现逐条对齐：分类数量（15 个 = 支出 12 / 收入 3）、无 CSV 导出、首页实际模块、统计页图表、演示数据规模（765 条 / 12 个月）、存储键 `ledger.records.v3`、安装包来源（GitHub Releases）。
- 删除 CHANGELOG 中已过时的 iOS 章节；README 目录结构补齐全部源码文件。

### 版本与产物

- versionCode 4 / versionName 1.0.1；正式包 51.0 MB，RSA-4096 签名，含离线语音模型，支持 arm64-v8a / armeabi-v7a。
- 下载：`OneLedger-1.0.1-release.apk`（sha256 `f322aa213410d9b7761e0aef53b40ed9f9717c665859cd6f4a9e27e7316ecc91`）、`OneLedger-1.0.1-web.zip`。

## v1.0.0 — 2026-12-14

项目正式更名为 **One Ledger**：网页标题、界面品牌、文档与安装包文件名统一改为 One Ledger；
手机桌面图标名仍保留「One记账」（`strings.xml` 的 `app_name` 未改），方便已装旧版的用户辨识。

第一个正式版本。网页端与安卓端功能对齐，账本数据只存在本机。

Web 分发包：Release 附带的 `OneLedger-1.0.0-web.zip`，丢到任意 HTTPS 静态托管即 PWA。
iOS 端不再提供（需 macOS + Xcode 签名，维护成本高于收益），工程与脚本已从仓库移除。

安装包：Release 附带的 `OneLedger-1.0.0-release.apk`（51.0 MB，versionCode 3 / versionName 1.0.0，
RSA-4096 正式签名，`debuggable=false`，含内置离线语音模型，支持 arm64-v8a 与 armeabi-v7a）。

### 记账

- 首页概览：AI 洞察、本月总支出与较上月、今日收支、日均、近 14 天收支柱、本月按天账单。
- 账单页：按天分组、同一天内按时间排序、点整条卡片打开明细。
- 记账表单：金额、分类、日期、时间、备注；支持编辑与删除。
- 分类页：内置 15 个分类（支出 12 / 收入 3），当前不支持自定义增删；点分类看本月该分类支出。
- 统计页：月度收支趋势曲线、分类占比环图（点扇区高亮）、分类排行。
- 所有记录存 localStorage（`ledger.records.v3`），刷新不丢。

### 问一问（AI）

- 接 DeepSeek，基于当前账本回答「这个月花了多少」「哪类涨得最快」这类问题。
- 支持直接改账：模型调用工具后立刻执行，界面显示这次动了哪几条账，并给一步「撤销」。
- 支持语音提问：录音 → 本地离线识别 → 自动发送。
- 走 OpenAI 兼容协议，换服务商只需改 `server/deepseek-proxy.mjs` 与 `src/native.js` 里的接口地址；不填 Key 时退回本地规则问答。

### 语音

- 网页端：浏览器录音，WAV 编码后交给本机服务识别（sherpa-onnx / 可选 whisper.cpp）。
- 安卓端：内置 Vosk 中文小模型，以 `assets/vosk-model.zip` 打进 APK；首次启动在后台解压到应用私有目录（进度可读，解压后校验关键文件），之后完全离线；解压失败或架构不支持时自动回落到系统语音识别。

### 安卓

- Capacitor 6 打包，透明状态栏 + 边到边显示，`MainActivity` 在 `onCreate`/`onResume`/`onWindowFocusChanged` 各强制一次，避免从后台回来被主题刷回实色。
- 手机上侧栏变抽屉（左侧导航 / 右侧最近一笔），底部标签栏；可拖动的悬浮胶囊用来切换 AI / 记账 / 语音。
- 返回键：不在首页先回上一页，在首页才退出。
- 刘海屏/挖孔屏：`env(safe-area-inset-*)` + 原生注入的状态栏高度变量，不写死任何机型比例。

### 工程

- Vite 6 + React 18，无 UI 框架，样式全在 `src/styles.css`。
- `server/deepseek-proxy.mjs` 作为 Vite 插件同时提供 `/api/chat`（SSE 流式）和 `/api/asr`。
- 离线语音模型不入库，用 `scripts/fetch-vosk-model.ps1` 下载；构建时由 `android/app/build.gradle` 打包进 APK。
- 打包产物：release 走 `gradlew.bat assembleRelease`，输出 `android/app/build/outputs/apk/release/app-release.apk`；debug 版在 `.../apk/debug/app-debug.apk`。两者都含离线语音模型。

### PWA

- `public/manifest.webmanifest`、`public/sw.js`（导航网络优先、静态资源缓存优先、`/api/` 直连）、多尺寸图标；iPhone Safari「添加到主屏幕」即为全屏离线 App。
