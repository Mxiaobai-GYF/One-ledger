<p align="center">
  <img src="assets/icon-rounded.png" width="120" alt="One Ledger 图标" />
</p>

<h1 align="center">One Ledger</h1>

<p align="center"><b>说一句话，账就记好了。</b><br/>把 AI 做成主入口的本地记账应用 —— Web / Android 双端。</p>

<p align="center">
  <a href="https://github.com/Mxiaobai-GYF/One-ledger"><img alt="stars" src="https://img.shields.io/github/stars/Mxiaobai-GYF/One-ledger?style=flat-square&color=5b8ba1"></a>
  <img alt="version" src="https://img.shields.io/badge/version-1.0.2-2f6f7e?style=flat-square">
  <img alt="platform" src="https://img.shields.io/badge/platform-Web%20%7C%20Android-5b8ba1?style=flat-square">
  <img alt="AI" src="https://img.shields.io/badge/AI-DeepSeek%20Function%20Calling-8a7fb5?style=flat-square">
  <img alt="APK" src="https://img.shields.io/badge/APK-51.0%20MB-b489b3?style=flat-square">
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
| 输入方式 | 键盘 | 键盘 + 语音（安卓上完全离线） |
| 模型 | 不可选 | DeepSeek 默认；换别的 OpenAI 兼容服务改一处配置即可 |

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

### 4. 语音提问

- **安卓**：内置 Vosk 中文小模型（`vosk-model-small-cn-0.22`，随 APK 打包在 assets），首次启动后台解压，之后**完全离线**；CPU 架构不支持时自动回落到系统语音识别。
- **网页**：录音 → WAV 编码 → 本机服务（sherpa-onnx，可选 whisper.cpp）识别成文字 → 自动发送。

### 5. 模型可换，没网也能用

默认走 DeepSeek 官方接口（地址与模型名写在 `server/deepseek-proxy.mjs` 与 `src/native.js` 里，改一处就能换成 Kimi / 通义 / 本地 Ollama 等任何 OpenAI 兼容服务）。
不填 Key 时自动退回**本地规则问答**：支持「本月 / 上个月 / 今天 / 昨天」四个时间范围，能回答收支结余、单个分类、最大开销、日均；问其它周期会明确说「本地只支持这四个范围」，不会拿本月数字糊弄你。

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
      │                                     └──► DeepSeek / sherpa-onnx
      │
      ├── Android：Capacitor 6 壳
      │      ├── 直连 api.deepseek.com（CapacitorHttp，绕开 WebView 的 CORS）
      │      ├── Vosk 离线语音（Java 插件，模型内置 assets）
      │      └── 透明状态栏 + 返回键接管
      │
```

| 层 | 选型 |
| --- | --- |
| 前端 | React 18、Vite 6、纯 CSS |
| AI | DeepSeek `deepseek-chat`（Function Calling），OpenAI 兼容协议，换服务商改一处 baseURL |
| 语音（安卓） | Vosk + Kaldi，`vosk-model-small-cn-0.22` |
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

要用 AI，在「设置 → 连接 DeepSeek API」填 Key（或给 dev server 设环境变量 `DEEPSEEK_API_KEY`）。Key 只存本机 localStorage，不填也能用，只是「问一问」退回本地规则回答。

```bash
npm run build          # 产出 dist/（含 PWA manifest 与 Service Worker）
npm run preview        # 预览构建结果
```

构建产物可以直接部署到任意静态托管：手机浏览器打开后「添加到主屏幕」就是 App，断网也能记账。

## 安卓版

```bash
npm run build
npx cap sync android
cd android && gradlew.bat assembleRelease   # 正式包，需 android/keystore.properties
cd android && gradlew.bat assembleDebug     # 调试包
```

产物：`android/app/build/outputs/apk/release/app-release.apk`。

- 工具链：JDK 17、Android SDK 34（platform 34 / build-tools 34.0.0）、Gradle 8.2.1。
- 签名信息在 `android/keystore.properties`（不入库），密钥库请自行备份——丢了就发不了同签名升级包。
- 语音模型不进仓库，首次构建先跑：
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/fetch-vosk-model.ps1
  ```

已发布安装包：去 GitHub Releases（v1.0.2）下载 `OneLedger-1.0.2-release.apk`（51.0 MB，versionCode 5 / versionName 1.0.2，RSA-4096 正式签名，含离线语音模型，支持 arm64-v8a / armeabi-v7a）。自己构建的产物落在 `builds/`，该目录不提交进仓库。

也可以在 [Releases](https://github.com/Mxiaobai-GYF/One-ledger/releases/latest) 直接下载 APK 与 sha256 校验文件。

> 装到手机后，桌面图标名显示为「One记账」——这是安装包里的 `app_name`，按需求保留；应用内标题、文档与仓库统一叫 One Ledger。

---

## 隐私：数据在自己手里，但要知道边界

- 账本存在**本机** localStorage，没有账号、没有云端数据库，卸载即清空。
- 用 AI 时，为了让模型算出真实数字，会把**账本摘要与明细**发给所选模型服务商（默认 DeepSeek）。不想发就别填 Key，本地问答不联网。
- API Key 只存本机：网页端经同源代理转发，安卓端由原生请求直连。
- 语音识别在设备本地完成（安卓 Vosk / 网页本机服务），音频不上传。

---

## 目录结构

```
src/                页面与逻辑：App.jsx、api.js、data.js、tools.js、voice.js、words.js、
                    endpoints.js、icons.jsx、native.js、splash.jsx、DateTimePicker.jsx、
                    RollingNumber.jsx、main.jsx
src/styles.css      全部样式
server/             Vite 中间件：deepseek-proxy.mjs（/api/chat）、asr.mjs、whisper.mjs
android/            Capacitor 安卓工程（VoskSpeechPlugin、DeviceSupport、MainActivity）
public/             PWA 资源（manifest、Service Worker、图标）
scripts/            fetch-vosk-model.ps1（拉取离线语音模型）、fix-hosts-github.ps1、cdp.mjs
docs/screenshots/   界面截图
assets/             图标与启动图源文件
```

---

## License

[MIT](LICENSE) © 2026 Mxiaobai-GYF