<p align="center">
  <img src="assets/icon-rounded.png" width="120" alt="One Ledger 图标" />
</p>

<h1 align="center">One Ledger</h1>

<p align="center"><b>说一句话，账就记好了。</b><br/>把 AI 做成主入口的本地记账应用 —— Web / Android 双端。</p>

<p align="center">
  <a href="https://github.com/Mxiaobai-GYF/One-ledger"><img alt="stars" src="https://img.shields.io/github/stars/Mxiaobai-GYF/One-ledger?style=flat-square&color=5b8ba1"></a>
  <img alt="version" src="https://img.shields.io/badge/version-1.2.1-2f6f7e?style=flat-square">
  <img alt="platform" src="https://img.shields.io/badge/platform-Web%20%7C%20Android-5b8ba1?style=flat-square">
  <img alt="AI" src="https://img.shields.io/badge/AI-GLM%20%C2%B7%20DeepSeek%20%C2%B7%20%E8%87%AA%E5%AE%9A%E4%B9%89-8a7fb5?style=flat-square">
  <img alt="APK" src="https://img.shields.io/badge/APK-46.9%20MB-b489b3?style=flat-square">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-9aa7ae?style=flat-square">
</p>

<p align="center">
  <img src="docs/screenshots/phone-01-home.png" width="215" alt="首页概览" />
  <img src="docs/screenshots/phone-07-chat.png" width="215" alt="问一问" />
  <img src="docs/screenshots/phone-03-stats.png" width="215" alt="统计" />
</p>

---

## 为什么说它是「AI 原生」

大部分记账 App 把 AI 当成一个附加页；这里反过来——**AI 是记账的主入口**，表单是兜底。

|  | 普通记账 App | One Ledger |
| --- | --- | --- |
| 记一笔 | 点「+」→ 选类型 → 选分类 → 输金额 → 选日期 → 保存 | 说「昨天打车 38」，AI 填好全部字段并写入，说错了点撤销 |
| 看账 | 自己翻页面、自己心算 | 问「这个月哪类花得最多」，直接给结论和数字 |
| 改账 | 找到那笔 → 进详情 → 改 → 返回 | 说「把昨天那笔打车改成 45」，AI 找到那笔并改掉，可撤销 |
| 输入方式 | 键盘 | 键盘 + 语音（安卓标准档内置离线、高精度按需下载） |
| 模型 | 不可选 | 智谱 GLM（免费推荐）/ DeepSeek / 自定义 OpenAI 兼容服务，Key 分开保存 |

---

## AI 到底怎么接的

不是「把问题丢给模型让它猜」，而是给它一套**受控的工具**和**真实的数据**。

### 1. Function Calling：让模型「动手」而不是「动嘴」

内置 7 个工具，模型改账只能走这里，且每个调用都要过一遍 `runTool` 的参数校验（金额必须为正；分类必须在账本里存在，对不上就报错让模型重来；日期必须是真实存在的 `YYYY-MM-DD`，`2026-02-31` 会被直接拒绝）：

| 工具 | 作用 |
| --- | --- |
| `query_records` | 按日期区间 / 分类 / 关键词查账，拿回带 id 的记录（上限 100 条） |
| `add_record` | 新增一笔（类型、金额、分类、日期、时间、备注） |
| `update_record` | 按 id 改金额 / 分类 / 日期 / 备注 |
| `delete_records` | 按 id 批量删除 |
| `delete_recent` | 删最近 N 笔（说「刚才那笔记错了」时用） |
| `wipe_month` | 清空某个月（破坏性，仅在你明确要求时调用） |
| `reset_demo_data` | 重置为演示数据（破坏性） |

模型返回的是结构化调用参数，不是一句「已经帮您记好了」的空话；校验不过就返回失败原因，账本不动。

### 2. 动作可见，一键撤销

执行之后不玩「黑箱」：对话里直接列出这一轮干了什么，旁边挂一个 **撤销** 按钮。

```
你：昨天打车 38
AI：已记一笔：交通 · ¥38.00 · 12-13 20:41
    ✓ 已记一笔：交通 · ¥38.00        [撤销]
```

点撤销回到这一轮操作之前的快照；清空整月、重置演示数据这类破坏性动作同样能撤。模型没有绕过 UI 直接吞数据的通道。

### 3. 账本摘要进上下文，数字都有出处

每次提问前，把当前账本压成模型能读的文本：本月摘要、各月合计、逐月逐条明细（演示数据 765 条 / 约 1.1 万 token）。所以「上周吃饭花了多少」这种要真算的问题它答得出来，而不是编。

### 4. 语音提问（双档离线 + 系统兜底）

- **安卓 · 标准档（内置）**：中文流式 Zipformer 14M（约 20.9 MB 压缩包，解压约 25.4 MB）随 APK 打包，首次使用解压到应用私有目录，之后**边说边出字、完全离线**。
- **安卓 · 高精度档（按需下载）**：SenseVoiceSmall int8（约 153 MB 压缩包，解压约 229 MB），在设置里按需下载。支持 Silero VAD 自动切句、断点续传、多下载源和 SHA-256 校验；可随时取消或删除，模型数据只存应用私有目录。
- **统一交互（v1.2.1）**：所有语音档都改为**按住麦克风说话、松手后转文字并发送**；短按只提示不发送。高精度档的离线解码采样率已修正为 16000 Hz。设置弹窗拆成「AI 服务商」与「语音识别」两个标签页。
- **系统语音兜底**：设备架构不支持、模型加载失败或识别报错时，自动改用手机自带语音引擎，并在界面上保留「已切换系统语音」的提示。
- **网页**：浏览器录音 → WAV 编码 → 本机 `/api/asr`（sherpa-onnx，可选 whisper.cpp）识别成文字 → 自动发送。

### 5. 模型可换，没网也能用

- **智谱 GLM（免费 · 推荐）**：`glm-4.7-flash`，200K 上下文，支持 Function Calling；免费层限 1 并发，客户端对请求串行排队并防连点。
- **DeepSeek**：`deepseek-chat`，旧版本的 DeepSeek Key 自动沿用。
- **自定义**：任意 OpenAI 兼容接口，填接口地址与模型名即可（Kimi、通义、本机 Ollama / llama-server 等），本机服务可不填 Key；地址填到 `/v1` 会自动补 `/chat/completions`。
- 每家的 Key 分开保存在本机 localStorage；不填当前服务商的 Key 时自动退回**本地规则问答**：支持「本月 / 上个月 / 今天 / 昨天」四个时间范围，能回答收支结余、单个分类、最大开销、日均；问其它周期会明确说「本地只支持这四个范围」，不会拿本月数字糊弄你。
- 各服务商只读取回答正文 `content`，忽略 `reasoning_content` 等思考字段；DeepSeek 余额不足、Key 失效、限流与服务不可用分别给出对应提示。
- **计费告知**：AI 服务商由用户自备 Key，对话费用由对应服务商按实际用量收取；设置页常驻提示，更新后首次启动的弹窗也会说明费用变化。不填 Key 时只走本地规则，不产生 AI 调用费用。

### 6. 更新提醒与应用内更新

- 每次启动静默检查 GitHub 最新正式 Release；有新版本时在顶部显示弱提醒横幅，可「查看」更新说明或「稍后」——「稍后」不永久关闭，下次启动仍会提醒；设置页底部也可手动检查。
- 安卓端可从应用内下载正式 APK，校验文件大小与 SHA-256 后调起系统安装确认（FileProvider），不会静默安装。网页端提示前往 Release 手动下载。
- 更新完成后首次启动，用弹窗展示本次更新内容；新安装不会收到更新说明弹窗。
- 更新后首次进入「问一问」时，若尚未配置 AI，仍会提示选择服务商与自备 Key。

---

## 界面

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/phone-13-home-fullwidth.png" width="235"><br/><sub>首页概览</sub></td>
    <td align="center"><img src="docs/screenshots/phone-12-drawer-word.png" width="235"><br/><sub>侧边抽屉</sub></td>
    <td align="center"><img src="docs/screenshots/phone-14-api-guide.png" width="235"><br/><sub>连接模型</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/desktop-final.png" width="720" alt="桌面版" /><br/>
  <sub>桌面端：侧栏 + 主区域，宽屏自动展开</sub>
</p>

---

## 记账本身也不糊弄

- **首页**：AI 洞察、本月总支出与较上月、今日收支、日均、近 14 天收支柱、本月按天账单。
- **账单**：按天分组、组内按时间排序，点整条卡片开明细。
- **统计**：月度收支趋势曲线、分类占比环图（点扇区高亮）、分类排行。
- **分类**：内置 15 个分类（支出 12 / 收入 3），点分类看本月该分类支出；当前不支持自定义增删。
- **数据**：全部存 localStorage（`ledger.records.v3`），刷新不丢；可清空或载入演示数据（当前版本没有 CSV 导出）。
- **适配**：手机（底部标签 + 抽屉 + 悬浮胶囊）、平板、桌面三档布局；`env(safe-area-inset-*)` 加原生注入的状态栏高度，不写死任何机型比例。
- **状态栏**：透明 + 边到边，`onCreate` / `onResume` / `onWindowFocusChanged` 三处强制，从后台回来不会变回实色块。
- **动态反馈**：记账后变动金额按位瀑布滚动；记账表单使用自带月历与 24 小时双列滚轮，不弹系统原生日期时间控件；开屏动画任意位置连点两下渐隐跳过。

---

## 技术栈

```
React 18 + Vite 6 ──► 单页前端（无 UI 框架，样式全在 src/styles.css）
      │
      ├── Web：/api/chat（SSE 流式）、/api/asr ──► server/*.mjs（Vite 插件）
      │                                     └──► GLM / DeepSeek / 自定义 · sherpa-onnx
      │
      └── Android：Capacitor 6 壳
             ├── CapacitorHttp 直连所选服务商（绕开 WebView 的 CORS）
             ├── sherpa-onnx 离线语音（Java 插件；标准档内置，高精度按需下载）
             ├── 系统语音识别兜底（@capacitor-community/speech-recognition）
             ├── UpdaterPlugin 应用内下载 APK + SHA-256 校验 + 系统安装确认
             └── 透明状态栏 + 返回键接管
```

| 层 | 选型 |
| --- | --- |
| 前端 | React 18、Vite 6、纯 CSS |
| AI | 智谱 GLM `glm-4.7-flash` / DeepSeek `deepseek-chat` / 自定义 OpenAI 兼容协议（Function Calling） |
| 语音（安卓） | sherpa-onnx Android v2.0.2：流式 Zipformer 14M（标准）+ SenseVoiceSmall int8（高精度，按需下载）+ Silero VAD |
| 语音（网页） | sherpa-onnx（可选 whisper.cpp） |
| 壳 | Capacitor 6；安卓 SDK 34 + JDK 17 |

---

## 快速开始（网页版）

```bash
git clone https://github.com/Mxiaobai-GYF/One-ledger.git
cd One-ledger
npm install
npm run dev            # http://127.0.0.1:5173
```

第一次打开是空账本。想先看界面：首页右上角 `···` → **载入演示数据**（765 条、覆盖 12 个月的模拟记录，可随时清空）。

要用 AI，在设置弹窗的「AI 服务商」标签页里选服务商并填 Key（智谱 GLM 有免费额度，设置页有申领指引）；语音档位在同级的「语音识别」标签页里选择。也可以在 `.env.local` 里给 dev server 设 `DEEPSEEK_API_KEY` 或 `GLM_API_KEY` / `ZHIPU_API_KEY`。Key 只存本机 localStorage，AI 调用按服务商规则计费；不填也能用，只是「问一问」退回本地规则且不产生 AI 调用费用。

```bash
npm run build          # 产出 dist/（含 PWA manifest 与 Service Worker）
npm run preview        # 预览构建结果
```

构建产物可以直接部署到任意静态托管：手机浏览器打开后「添加到主屏幕」就是 App，断网也能记账（AI 问答与本地语音识别需要本机/远程服务）。

## 安卓版

```bash
npm run build
npx cap sync android
cd android && gradlew.bat assembleRelease   # 正式包，需 android/keystore.properties
cd android && gradlew.bat assembleDebug     # 调试包
```

产物：`android/app/build/outputs/apk/release/app-release.apk`。

- 工具链：JDK 17、Android SDK 34（platform 34 / build-tools 34.0.0）、Gradle 8.2.1。
- Gradle Wrapper 首次运行会自动从官方源 `services.gradle.org` 下载 Gradle 8.2.1（`gradle-8.2.1-all.zip`，约 193 MB），无需本机预装 Gradle；
  离线或国内网络较慢时（可选）：提前备好 `gradle-8.2.1-all.zip` 放入 `~/.gradle/wrapper/dists/gradle-8.2.1-all/<哈希>/` 缓存目录，Wrapper 会直接复用。
- 签名信息在 `android/keystore.properties`（不入库），密钥库请自行备份——丢了就发不了同签名升级包。
- 离线语音资产不进仓库，首次构建先跑（标准档约 20 MB + VAD 约 0.6 MB）：
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/fetch-speech-models.ps1
  ```
- 高精度模型 ZIP（约 153 MB）作为发布资产上传，App 内按需下载并校验 SHA-256；可用 `tools/asr/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17` 的 `model.int8.onnx` 与 `tokens.txt` 重新打包。

已发布安装包：去 GitHub Releases（v1.2.1）下载 `OneLedger-1.2.1-release.apk`（46.9 MB，versionCode 7 / versionName 1.2.1，RSA-4096 正式签名，内含标准档语音模型与 VAD，支持 arm64-v8a / armeabi-v7a）。高精度模型仍使用 v1.2.0 Release 中的 `OneLedger-1.2.0-precise-model.zip`（文件与校验值未变），应用内下载地址也固定指向它。自己构建的产物落在 `builds/`，该目录不提交进仓库。

也可以在 [Releases](https://github.com/Mxiaobai-GYF/One-ledger/releases/latest) 直接下载 APK、高精度语音模型与各包的 sha256 校验文件。

> 装到手机后，桌面图标名显示为「One记账」——这是安装包里的 `app_name`，按需求保留；应用内标题、文档与仓库统一叫 One Ledger。

---

## 隐私：数据在自己手里，但要知道边界

- 账本存在**本机** localStorage，没有账号、没有云端数据库，卸载即清空。
- 用 AI 时，为了让模型算出真实数字，会把**问题与必要的账本摘要/明细**发给所选服务商（智谱 GLM / DeepSeek / 你填的自定义地址）。不想发就别填 Key，本地规则问答不联网。
- API Key 只存本机：网页端经同源代理转发，安卓端由原生请求直连；切换到其他服务商不会丢掉各家的 Key。
- 语音识别：安卓标准档与高精度档在设备本地完成，音频不上传；触发系统语音兜底时由手机自带引擎处理，是否联网取决于系统/引擎；网页端音频只发到本机 `/api/asr` 服务。
- 高精度模型下载会访问 GitHub Releases 及其备用镜像，只下载模型文件，不上传账本或音频。
- 启动时的更新检查只向 GitHub API 请求最新 Release 信息（不携带账本、Key 或设备标识）；应用内更新下载的是正式 APK 及其 SHA-256 文件，安装前由系统确认。

---

## 目录结构

```
src/                页面与逻辑：App.jsx、api.js、providers.js、data.js、tools.js、voice.js、
                    words.js、endpoints.js、icons.jsx、native.js、speechModels.js、splash.jsx、
                    updates.jsx（更新提醒与说明）、DateTimePicker.jsx、RollingNumber.jsx、main.jsx
src/styles.css      全部样式
server/             Vite 中间件：deepseek-proxy.mjs（/api/chat，多服务商）、asr.mjs、whisper.mjs
android/            Capacitor 安卓工程（SherpaSpeechPlugin、SherpaModels、ModelDownloadService、
                    UpdaterPlugin、DeviceSupport、MainActivity）
public/             PWA 资源（manifest、Service Worker、图标）
scripts/            fetch-speech-models.ps1（拉取标准语音模型与 VAD）、fix-hosts-github.ps1、cdp.mjs
docs/               历史资料：记账APP开发规格.md（历史规格·已过期，以 README/CHANGELOG/v1.2.1 为准）、
                    screenshots/ 界面截图
assets/             图标与启动图源文件
审查报告/           One Ledger 三次核查报告.md（基线 v1.0.0 的历史核查记录，所列修复已于 v1.0.1 落地）
迭代计划/           版本迭代规格（设计稿，不参与构建）：
                    One记账-版本迭代规格-多服务商与语音双档.md（已落地于 v1.2.0）
                    One记账-v2.0.0开发指南-通知自动记账与设置集中.md（待开发）
                    One记账-本地备份导出规格.md（待开发）
```

---

## License

[MIT](LICENSE) © 2026 Mxiaobai-GYF
