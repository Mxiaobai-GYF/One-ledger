# One记账

> 当前版本 **v1.0.0**（2026-12-14）｜更新日志见 [CHANGELOG.md](CHANGELOG.md)｜[MIT License](LICENSE)

一个本地优先的记账应用：React 18 + Vite 写页面，数据存在 localStorage；既能当网页用，也能用 Capacitor 打成安卓 APK。
「问一问」支持接入 DeepSeek，让它基于你的账本回答任意问题，还能直接帮你加、改、删账目。

## 克隆

```bash
git clone https://github.com/Mxiaobai-GYF/One-bookkeeping.git
cd One-bookkeeping
```

## 运行

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # 产物在 dist/
```

## 第一次打开是空账本

装好之后账本是空的——没有演示数据，也没有 AI 猜出来的分类。想先看看界面长什么样：

首页右上角 `···` → **载入演示数据**，写入 765 条两年模拟记录（随时能「清空本月账单…」删掉）。

## 手感

- 切页淡入上浮、卡片依次浮现、标签选中弹一下；手机上切页和记账会有轻微震动（`@capacitor/haptics`）。
- 安卓返回键：不在首页先回上一页，在首页才退出。
- 饼图：手机上点一下扇区固定选中，再点取消；悬停高亮只在有鼠标的设备上生效。

## 安卓版（Capacitor）

页面本身是响应式的（断点 640 / 860 / 1080），装进 WebView 后按手机真实屏幕铺满，不锁死任何手机比例：

- ≤ 640px：侧栏变底部标签栏、抽屉变底部面板、悬浮按钮抬到底栏上方；高度全用 `100dvh`，边距吃 `env(safe-area-inset-*)`。
- 641–860px：侧栏变顶部横条。
- ≥ 861px：桌面双栏。

```bash
npm run build            # 先出网页产物
npx cap sync android     # 同步进 android/ 壳
cd android && gradlew.bat assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk

cd android && gradlew.bat assembleRelease
# 产物：android/app/build/outputs/apk/release/app-release.apk（正式签名版）
```

也可以 `npm run android:apk` 一步做完 debug 包那三步。

正式包用的签名配置在 `android/keystore.properties`（不入库）：

```properties
storeFile=one-ledger-release.jks
storePassword=***
keyAlias=one-ledger
keyPassword=***
```

密钥库 `android/one-ledger-release.jks` 请自己留一份备份——**丢了就再也发不了同签名的升级包**，用户只能卸载重装（本地数据会没）。换机器时把这两个文件一起带过去。没有这个文件时 `assembleRelease` 仍能跑，只是产物没签名，装不上。

本机已装好工具链（换机器要重装）：

- JDK 17：`D:/tools/jdk/extracted/jdk-17.0.13+11`（设为 `JAVA_HOME`）
- Android SDK：`D:/tools/android/sdk`（platform 34 / build-tools 34.0.0 / platform-tools）
- Gradle：`D:/tools/gradle/gradle-8.2.1-all.zip`，`android/gradle/wrapper/gradle-wrapper.properties` 里的 `distributionUrl` 指向这个本地包；换机器请改回
  `https://services.gradle.org/distributions/gradle-8.2.1-all.zip`（或国内镜像），并重新 `sdkmanager --licenses`。

装到手机：手机插上 USB 后 `adb install -r "builds/One记账-1.0-debug.apk"`，或者把 apk 拷进手机直接点安装。

图标和启动图由 `assets/icon.png`、`assets/splash.png`（米色底 + One 标识）生成，已写进 `android/app/src/main/res/`；
启动后先出原生米色闪屏，紧接着是网页里的描线动画。

### 安卓版的系统栏与离线语音

- **状态栏**：`overlaysWebView: false` + 状态栏底色 `#E9F1F7`（和页面顶部同一色号，没有分层感）+ 深色图标，网页内容排在状态栏下面，不会被时间和电量压住。
- **离线语音**：`vosk-model-small-cn-0.22`（66MB，14 个文件）随 APK 打进 `assets/`。**App 一启动就在后台线程解压**（`VoskSpeechPlugin.warmUp`，由 `MainActivity.onCreate` 拉起），等你点麦克风时通常已经就绪；解压中断也没关系——没有 `.done` 标记的目录会被整个删掉重建，界面上的「重试」也能手动重来。
- **自检**：问一问右上角「设置」里有一行「本机离线语音」，显示 `就绪 / 解压 x% / 失败原因`，失败时旁边有「重试」。

### 手机端交互（v1.0 之后调整）

- **侧边抽屉按钮是一个可拖动的胶囊**：按住它拖到左边或右边，松手后位置记进 localStorage；它在左边，抽屉就从左边拉开，在右边就从右边拉开。
- **「记一笔 / 问一问」常驻底部**：两枚胶囊固定在页面底部居中，不参与拖动（长按「问一问」可以直接进语音记账）。
- **首次进「问一问」**会弹一张「先配一个 API Key」的说明窗口，四步写清去 platform.deepseek.com 申请、创建、复制、粘贴；不填也能继续用本地规则。
- **键盘不再挡输入框**：布局用 `visualViewport` 高度（CSS 变量 `--vvh`）+ `adjustResize`，输入法弹起时整个聊天区跟着缩，输入框始终贴在键盘上方。
- **首页顶部**展示应用图标与「One记账」，底部还有一张「随便学个词」卡片，随机拉一个英文词 + 音标 + 释义 + 例句，断网时用内置词库兜底。

### 安卓版里的 AI 和语音（全部跑在手机上）

装进手机后**不需要电脑**，两件事都在设备本地完成：

- **AI 问答**：手机上用 `CapacitorHttp` 的原生请求直连 `api.deepseek.com`（WebView 的 fetch 会被 CORS 拦，原生请求不会）。
  在「问一问 → 右上角滑杆」填自己的 DeepSeek API Key 即可，Key 只存在手机的 localStorage 里，不上传任何第三方。
- **语音记账**：APK 里自带 **Vosk 离线识别**（Kaldi 系，模型 `vosk-model-small-cn-0.22` 打包在 assets，约 44MB），
  全部在手机本地跑，不联网、不依赖 Google 语音服务，也不需要电脑。第一次点麦克风时把模型解到应用私有目录，
  之后秒开。`VoskSpeech` 这个原生插件在 `android/app/src/main/java/com/one/ledger/VoskSpeechPlugin.java`。

不填 Key 也能正常记账、看统计、听开屏动画、用离线语音，只是「问一问」会退回本地规则回答。
语音顺序是：内置 Vosk → 系统识别 → 浏览器识别，前一个不可用才落到下一个。

#### 可选：连电脑上的离线模型

开发调试或者想用电脑上那个 sherpa-onnx 离线模型时，可以让手机走局域网后端：
同一个 Wi-Fi 下，在「后端地址」填 `http://192.168.1.7:5173`（电脑上跑着 `npm run dev`）。
后端已经带了 CORS 头（`Access-Control-Allow-Origin: *`，预检直接 204），跨域不用额外配置。

## 品牌资产

- `assets/brand/one-logo.png`：One 的手写标识原图，已复制到 `public/one.png` 作 apple-touch-icon。
- `assets/brand/one-splash.html`：官方开屏动画（三条 SVG 路径依次描出，2350ms）。已移植成 `src/splash.jsx`：
  - `Splash`：开屏遮罩，`inner 350ms → main 1600ms → under 400ms`，描完停 0ms 再淡出 500ms；用 `pathLength="1"` 归一化，省掉 JS 量路径长度。
  - `OneMark`：同一组路径的静态版，侧栏品牌位在用。
- `public/favicon.svg`：把这三条路径裁到字身范围做的矢量图标。
- 首页右上角「···」菜单里的「重播开屏动画」可以不开浏览器刷新就再看一遍；`prefers-reduced-motion` 的用户自动跳过动画。

## 接入 DeepSeek

浏览器不能直连 DeepSeek（CORS + Key 会暴露），所以走本机的 `/api/chat` 代理，由 Vite 插件 `server/deepseek-proxy.mjs` 转发并转成 SSE 流。

两种给 Key 的方式，任选其一：

1. **界面里填**：进入「问一问」→ 右上角滑块图标 → 粘贴 `sk-...` → 保存。
   Key 只存在当前浏览器的 `localStorage`（键名 `ledger.deepseek.key`），随请求头 `x-deepseek-key` 发给本机代理。
2. **环境变量**：把 `.env.example` 复制成 `.env.local`，填入 `DEEPSEEK_API_KEY=sk-...`，重启 dev server。这样浏览器里不用存 Key，适合自己长期用。

两个都没配时，「问一问」会退回本地规则回答，并在消息下标注「本地规则」。

### 数据怎么给模型

每次提问前，前端会把整本账拼成一段纯文本（今天日期、分类表、本月摘要、各月合计、全部流水），作为 `system` 消息发给模型。
也就是说**所有记账数据模型都能读到**；代价是每问一次的输入约 1.2 万 token（DeepSeek 每百万输入 ¥2，一次问答约两三分钱）。
拼装逻辑在 `src/api.js` 的 `buildDataset()`，想剪短（比如只给最近三个月明细）改这里就行。

### 模型能改账（工具调用）

「问一问」不是只读的。`src/tools.js` 里定义了 7 个工具，模型通过 OpenAI 兼容的 `tool_calls` 调用，前端在本机执行、立刻写入 localStorage：

| 工具 | 作用 | 用户怎么说 |
| --- | --- | --- |
| `add_record` | 新增一笔 | 「记一笔 奶茶 12 块」 |
| `update_record` | 改金额/分类/时间/备注 | 「把昨天那笔晚饭改成 30」 |
| `delete_records` | 按 id 删一笔或多笔 | 「删掉 12 月 5 号那笔水果」 |
| `delete_recent` | 删最近 N 笔 | 「刚才那笔删掉」 |
| `query_records` | 查明细并返回 id | 「上周打车花了多少」 |
| `wipe_month` | 清空某月 | 「把 11 月的清空」 |
| `reset_demo_data` | 重置成演示数据 | 「重置一下」 |

安全设计：
- 破坏性操作只由模型在用户明确要求时调用（system prompt 第 7、11 条约束），执行完每条回复下方有「撤销」，一键回到操作前的账本。
- 模型看不到也不需要看原始 id 列表——要精确改某笔时它先 `query_records` 拿 id，避免猜错。
- 工具全部在前端执行，代理只转发，不持有你的账本。

### 语音按不动？

按顺序会尝试三种引擎：

1. **内置 Vosk**（首选）：APK 自带模型，App 启动时已在后台解压，点麦克风基本即开即用；如果还在准备，界面会提示「正在准备本机语音模型 x%…」。
2. **系统识别**：内置模型缺失时的兜底，需要手机上装有「语音服务 / Google App」。
3. **浏览器识别**：只有在普通浏览器里打开网页时才会用到。

如果三种都不可用，按钮下方会给出对应原因，直接手打输入即可。

### 语音记账

「问一问」输入框左边的麦克风按钮：录音在浏览器里完成，编码成 16k 单声道 WAV 上传到本机的 `POST /api/asr`，由 **sherpa-onnx** 在本地 CPU 识别（SenseVoice 中文模型），识别出文字后自动发给模型入账。音频不出本机，只有识别出的文字会随对话发给 DeepSeek。

- 模型放在 `tools/asr/`（约 254MB，不入库）：`sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/` 里的 `model.int8.onnx` + `tokens.txt`。放好后 `GET /api/asr/status` 会显示 `ready: true`。
- 录音会在你说完停顿约 1 秒后自动结束；想提前结束就再点一次麦克风（会立刻识别，不会丢弃已录内容）。
- 识别不准时：先看提示行是不是「正在听…」，说话音量太小会提示「没听到声音」；确认麦克风权限已允许。
- 本机模型不可用时自动回落到浏览器 Web Speech API（走云端、需要联网）。

> 有更强的 whisper.cpp 也行：设置 `WHISPER_BIN`（whisper-cli 可执行文件）和 `WHISPER_MODEL`（ggml 模型）两个环境变量，服务端会优先用它，没配就继续用 sherpa-onnx。

### 怎么测语音记账

1. `pnpm dev` 起服务，打开 http://127.0.0.1:5173 → 左侧「问一问」。
2. 先确认 `http://127.0.0.1:5173/api/asr/status` 返回 `"ready": true`。
3. 点麦克风（首次会弹麦克风授权，选允许），说「记一笔 奶茶 12 块」。
4. 停顿约 1 秒后自动停：先显示「正在识别…」，识别出的文字进输入框并自动发送。
5. 底部出现「已记一笔：12-13 支出 零食 ¥12.00」，首页总额同步变化；不对就点消息下的「撤销」。

### 接口约定

```
GET  /api/asr/status          # {"ready":true,"engine":"sherpa-onnx · SenseVoice（…，离线）"}
POST /api/asr                 # 请求体是 audio/wav 原始字节 → {"text":"…","ms":1077,"seconds":3.0}

POST /api/chat
x-deepseek-key: sk-...        # 可选，没有就用环境变量
x-chat-mock: 1                # 可选，返回本地假流式回复

{ "messages": [{ "role": "user", "content": "这个月吃饭花了多少" }] }

→ text/event-stream
data: {"delta":"本月支出"}
data: {"delta":" ¥733.74"}
data: {"done":true}
```

出错时返回 JSON `{ "error": "..." }`：400 未配置 Key、401 Key 无效、402 余额不足、429 请求太频繁。

> 注意：`/api/chat` 只在 dev / preview 服务器里存在。`dist/` 是纯静态产物，直接部署到静态托管时「问一问」需要另配一个同路径的后端。

## 目录

```
src/
  App.jsx       页面与交互（首页 / 账单 / 统计 / 问一问 + 抽屉）
  data.js       演示数据、周期计算、聚合与本地问答
  api.js        DeepSeek 请求、账本 → 提示词
  voice.js      录音、WAV 编码、调用本地识别
  splash.jsx    One 开屏动画与品牌标识
  tools.js      模型可调用的改账工具
  icons.jsx     24×24 线性图标
  styles.css    全部样式
server/
  deepseek-proxy.mjs   /api/chat 与 /api/asr 代理（Vite 插件）
  asr.mjs              sherpa-onnx 本地识别
  whisper.mjs          可选的 whisper.cpp 后端
public/                favicon.svg、one.png（构建时原样拷贝）
assets/
  brand/               One 标识原图、开屏动画源文件
  reference/           设计参考图（记账主页面 / 明细 / 统计 / 配色）
docs/
  记账APP开发规格.md   交互与视觉规格
  screenshots/         正式截图（首页 / 统计 / 问一问 / 抽屉）
  screenshots/_archive 开发过程截图（不入库）
scripts/
  cdp.mjs                     极简 CDP 驱动：node scripts/cdp.mjs <端口> <步骤.json>
  fetch-vosk-model.ps1        下载并压平安卓离线语音模型
tools/asr/             本地开发用的语音模型（254MB，不入库）
android/               Capacitor 安卓工程（图标、启动图、Manifest 都在这里）
capacitor.config.json  壳配置：appId / 应用名 / 主题色
assets/icon.png        应用图标源图（1024）
assets/splash.png      启动图源图（2732）
builds/                打好的 APK（不入库，见下）
CHANGELOG.md           版本记录
LICENSE                MIT
```

## 获取打好的 APK

两个包都不随仓库上传（`builds/` 已忽略），构建方式见上面的「安卓版」：

| 文件 | 说明 |
| --- | --- |
| `builds/OneLedger-1.0.0-release.apk` | **正式版**，约 51MB。`android:debuggable=false`，用上面那把自己的密钥签名，`zipalign` 通过，可直接分发/装手机 |
| `builds/OneLedger-1.0.0-debug.apk` | 调试版，约 52MB。带 `debuggable`，用 Android Debug 证书签名，只适合自己调试（可连 `chrome://inspect`） |

> 两包签名不同，**不能直接覆盖安装**：装正式版前要卸载调试版，卸载会清掉本地账单数据，先导出 CSV 再换。
自己构建时，如果本地没有语音模型，先跑一次：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/fetch-vosk-model.ps1
```

`.gitignore` 已忽略 `node_modules/`、`dist/`、`.npm-cache/`、`.tmp/`、`.shots/`、`.env*`、`tools/asr/` 与 `android/app/src/main/assets/vosk-model.zip`（模型太大，用 `scripts/fetch-vosk-model.ps1` 下载）、`android/.gradle/`、`android/app/build/`、`android/local.properties`、`builds/`（APK）、`docs/screenshots/_archive/` 和签名文件。

## 状态栏为什么是透明的

安卓 WebView 既不支持 `env(safe-area-inset-top)`，也没法自己知道状态栏多高，所以顶栏一直是一条「假色块」。现在改成：

1. `capacitor.config.json` 里 `StatusBar.overlaysWebView = true`、`backgroundColor = #00000000`——状态栏彻底透明，网页画到屏幕最顶端。
2. `MainActivity.applyStatusBarInset()` 量出真实状态栏高度（`status_bar_height`），除以 `density` 折成 CSS 像素，写进 `--status-h`；`onCreate` 与 `onResume` 都会写一次。
3. 样式统一用 `max(env(safe-area-inset-top), var(--status-h, 0px))` 计算顶部内边距，iOS 与安卓都能对上。
4. `MainActivity.applyEdgeToEdge()` 在 `onCreate` / `onResume` / `onWindowFocusChanged` 各调一次，并在启动后 700ms、1500ms 再补两次——因为系统（启动图收起、系统语音弹窗、切回前台）会按主题把窗口装饰重刷一遍，只在前端调一次插件的话，第二次打开就会退回那个色块。
5. 主题 `styles.xml` 里 `android:statusBarColor` 也改成 `@android:color/transparent`，就算原生代码没跑到，兜底也不会是实色条。
6. `.status-scrim` 是一条固定在最顶上的柔化渐变（颜色取页面顶端的 `#f2f8fc`，往下渐变到透明），静置时看不出边界，内容滚上来也不会被时钟压住。

> 桌面浏览器里 `--status-h` 恒为 0，样子不变。

## 换一台手机装，会不会又坏？—— 已针对通用机型加固的 6 处

1. **CPU 架构**：包里只有 `arm64-v8a` / `armeabi-v7a` 的原生库（x86 模拟器没有）。现在 `DeviceSupport.supportsOfflineModel()` 先判架构，不支持就**干脆不注册插件**，前端检测不到插件会自动回落到系统语音识别，不会 `UnsatisfiedLinkError` 闪退。
2. **存储空间**：解压前用 `StatFs` 查可用空间，不够就直说「还要约 N MB，现在只剩 M MB」，不再抛看不懂的 `IOException`。
3. **解压被打断**：`.done` 标记 + 关键文件校验，缺任一项就整目录删掉重来，不会留下半截模型。
4. **停麦二次释放**：`SpeechService.shutdown()` 已经关掉 Recognizer，代码不再重复 `close()`（这是之前 SIGTRAP 闪退的根因）。
5. **并发点麦克风**：`ensureModel()` / `beginListening()` 加了 `synchronized`，连点两下不会起两个识别线程。
6. **Vosk 回调线程**：识别结果现在经 `bridge.executeOnMainThread` 回主线程再发事件，避免个别机型上「识别到了但界面不动」。

> 换机后如果语音仍不行：`adb logcat -s VoskSpeech:*` 看 `stage` / `error`，界面的「重新解压」按钮也能自救。

## 安卓端语音模型：三个已修的坑（真机复现过）

1. **解压出来的是套娃目录**：早期 `vosk-model.zip` 里带着顶层目录 `vosk-model-small-cn-0.22/`，解压后变成 `files/vosk-model-small-cn-0.22/vosk-model-small-cn-0.22/...`，校验 `am/final.mdl` 必然失败。现在压缩包内是**相对模型根的路径**，`unzip()` 里也会剥掉一层同名前缀兜底。
2. **停麦闪退**：`SpeechService.shutdown()` 自己会关掉 Recognizer，再手动 `recognizer.close()` 就是二次释放，native 直接 `SIGTRAP`。现在只把引用置空，不重复 close。
3. **开麦时模型还没读进内存**：解压完成 ≠ 已加载。`start()` 现在发现 `model == null` 会先在后台 `new Model(dir)` 再开麦，不再返回「模型还在准备」。

排障命令（连上 USB 调试后）：

```bash
adb logcat -s VoskSpeech:*           # 解压进度、失败原因、模型加载
adb shell run-as com.one.ledger find files -maxdepth 2   # 看 .done 与 14 个模型文件
```

> 改过 `assets/` 或 `noCompress` 之后请用 `gradlew clean assembleDebug`：增量打包会把旧资源再塞一份，APK 会莫名从 52MB 涨到 94MB。

## 手机端布局与语音模型（2026-12 修复）

> 获取 API Key 请用 DeepSeek 官方开放平台：<https://platform.deepseek.com>（左侧「API keys」），文档在 <https://api-docs.deepseek.com>。本项目不经过任何第三方中转。

本轮专门解决真机上暴露的两个问题：

**1. 底部按钮压住内容 / 页面滚不动。** 根因是 `.shell` 在窄屏改成 `display:block` 后自身高度等于内容高度，而 `html/body` 被锁在视口高度、`overflow` 又是 `hidden auto`，导致页面根本没有滚动容器。现在窄屏下：

- `html, body { height:100%; overflow:hidden }`，滚动交给 `.shell`（`height:100dvh; overflow-y:auto`）；
- 底部按钮组的高度由 JS 量出写进 CSS 变量 `--dock-h`，`.main` 的 `padding-bottom` 跟它走，最后一张卡永远在按钮之上；
- `.main::after` 是一层同色渐变，内容滚到按钮附近会自然淡出，不再「硬切」；
- 侧边悬浮按钮（抽屉入口）缩小到 34px 并贴边，正文右侧留 30px 走廊，金额不会被挡住。

**2. 语音模型解不开 / 一直「没准备好」。** 模型不再以散装目录打进 assets —— Android 的 AssetManager 在部分机型上对深层目录的 `list()` / `open()` 行为不一致，会出现「解压了但文件是空的」这种静默失败。现在改成：

- 打包成单个 `assets/vosk-model.zip`（41.9 MB，AAPT 不再二次压缩）；
- `VoskSpeechPlugin.prepare()` 用 `ZipInputStream` 顺序解压，进度按已读字节数计算；
- 解完校验 `am/final.mdl`、`conf/mfcc.conf`、`graph/phones/word_boundary.int` 三个关键文件，缺一个就报错并整目录重来；
- `status()` 返回 `stage`（`check / extract / verify / ready / failed`）、`percent`、`error`，问一问页会显示「正在准备本机语音模型 42%…」；
- 失败会**自动回落到手机自带语音识别**，并给一个「重新解压模型」按钮，不会卡死在原地。

重新出包命令：

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

产物：`builds/One记账-1.0-debug.apk`（约 53MB）。
