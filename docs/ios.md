# iOS 版说明

iPhone 上有两条路，功能覆盖不同，先看结论：

| 方式 | 需要 Mac | 语音记账 | AI 问账 | 账本数据 |
| --- | --- | --- | --- | --- |
| A. 原生 App（Xcode 构建） | 需要 | Apple 系统语音识别 | 需要 API Key，走原生网络请求 | 本机 |
| B. 网页版「添加到主屏幕」（PWA） | 不需要 | Safari 语音识别 | 需要自建代理，否则只用本地规则 | 本机 |

两种方式共用同一份 `dist/` 产物，界面与安卓完全一致，`--status-h` 会被 iOS 的安全区（刘海/灵动岛）自动接管。

---

## B. 先说不折腾的：手机上直接装成 App

1. 把网站部署到任意 HTTPS 地址（GitHub Pages / Vercel / 自己的服务器都行；必须是 HTTPS，`http://` 不能装）。
2. iPhone 用 **Safari** 打开这个地址。
3. 点底部「分享」→「添加到主屏幕」，图标名会显示「One记账」。
4. 从桌面图标打开，就是无地址栏的全屏 App；断网也能打开、能记账（`public/sw.js` 做了离线缓存）。

注意：PWA 里点「问一问」时，浏览器直连 `https://api.deepseek.com` 会被跨域策略拦住（这也是安卓端要用 `CapacitorHttp` 的原因）。此时的兜底行为是使用本机规则回答——「本月花了多少」「某分类多少」这类问题照样能答；要完整的 AI 能力，请用方式 A，或自己在同域搭一层转发 `/api/chat`。

---

## A. 原生 App：在 Mac 上构建

工程已经生成并配好（`ios/App/App.xcodeproj`），Windows 上只能同步资源，不能编译——这一步必须有 macOS + Xcode。

### 1. 准备

```bash
xcode-select --install          # 命令行工具
sudo gem install cocoapods      # CocoaPods
```

Xcode → Settings → Accounts 登录 Apple 开发者账号（免费账号也能在自己的 iPhone 上跑 7 天）。

### 2. 拉代码、同步、打开

```bash
git clone git@github.com:Mxiaobai-GYF/One-ledger.git
cd One-ledger
npm ci
npm run build
npx cap sync ios
npx cap open ios
```

`npx cap sync ios` 做三件事：把 `dist/` 拷进 `ios/App/App/public`、更新 `capacitor.config.json`、按插件清单更新 Podfile。

### 3. 一键构建脚本

```bash
scripts/build-ios.sh screen    # 模拟器包，无需签名
export APPLE_TEAM_ID=XXXXXXXXXX
scripts/build-ios.sh archive   # 真机 Release 归档
scripts/build-ios.sh export    # 导出 ipa（TestFlight / Ad Hoc）
```

`export` 会读取 `ios/App/ExportOptions.plist`，把里面的 `__TEAM_ID__` 换成 `$APPLE_TEAM_ID` 再导出。

### 4. 在 Xcode 里手动跑

1. 左边选 `App` target → Signing & Capabilities → Team 选自己的账号（Bundle Identifier 已是 `com.one.ledger`，个人账号若冲突就在前面加后缀）。
2. 顶部选自己的 iPhone 或模拟器，⌘R 运行。
3. 首次真机运行要在 iPhone「设置 → 通用 → VPN与设备管理」里信任开发者证书。

---

## 已经配好的东西

- **应用名**：桌面图标名 `One记账`（`Info.plist` 的 `CFBundleDisplayName`），工程名/品牌 `One Ledger`，与安卓一致。
- **包名/版本**：`com.one.ledger`，`MARKETING_VERSION = 1.0.0`，`CURRENT_PROJECT_VERSION = 3`。
- **图标**：`assets/icon.png` 生成的 1024×1024 无透明通道 `AppIcon`（App Store 要求无 alpha）。
- **启动图**：米色 `#F4F2ED` 底 + 居中圆角图标，2732×2732 三档。
- **权限文案**（`Info.plist`，缺了会直接闪退）：
  - `NSMicrophoneUsageDescription`：记账时用语音说出金额和分类，录音只在本机转文字。
  - `NSSpeechRecognitionUsageDescription`：把说的话转成文字，用来记账或向账本提问。
- **网络**：`NSAllowsLocalNetworking = true`；AI 请求走 `CapacitorHttp` 原生通道，不经过 WKWebView 的跨域限制。
- **安全区**：`capacitor.config.json` 的 `ios.contentInset = "never"`，页面自己用 `env(safe-area-inset-*)` 处理刘海与底部横条。
- **状态栏**：沿用与安卓相同的逻辑（透明悬浮、深色文字），由 `@capacitor/status-bar` 在原生侧设置。

## 和安卓的差别（诚实版）

- **离线语音**：安卓内置 Vosk 中文模型，完全离线；iOS 用 Apple 的 `SFSpeechRecognizer`（`@capacitor-community/speech-recognition`），首次使用要在弹窗里允许麦克风与语音识别，中文识别质量取决于系统语言包。Vosk 的原生插件只有安卓实现，iOS 调用会自然回落到系统识别。
- **AI 问账**：原生 App 与安卓一致，需要填自己的 DeepSeek API Key（设置里可填），请求由原生层发出；网页版/PWA 受浏览器跨域限制。
- **编译环境**：Windows 无法执行 `pod install` 与 `xcodebuild`，`npx cap sync ios` 会提示跳过——这是正常的，工程与资源仍会同步过去。

## 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| Xcode 报 `No such module 'Capacitor'` | 没装 Pod：`cd ios/App && pod install`，或直接跑 `scripts/build-ios.sh screen` |
| 首次启动白屏 | `dist/` 没构建就 sync 了：`npm run build && npx cap sync ios` |
| 图标是 Capacitor 默认图 | 没跑资源脚本：`npm run ios:assets` 后重新构建 |
| 语音没反应 | iPhone 设置 → 隐私与安全性 → 麦克风/语音识别，给「One记账」打开 |
| 装到手机上名字不对 | 改 `ios/App/App/Info.plist` 的 `CFBundleDisplayName` |

## 发版到 TestFlight

```bash
export APPLE_TEAM_ID=XXXXXXXXXX
scripts/build-ios.sh archive
scripts/build-ios.sh export
xcrun altool --upload-app -f ios/App/build/ipa/App.ipa -t ios --apiKey <KEY_ID> --apiIssuer <ISSUER_ID>
```

上传后在 App Store Connect 里补截图与隐私信息（本应用不收集数据，隐私清单选「不收集」即可）。