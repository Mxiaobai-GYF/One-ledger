# One Ledger —— 打「完整包」
# 产出（都放在 builds/ 下）：
#   OneLedger-1.0.0-ios-xcode.zip   解压 + pod install + 打开工程即可编译（不需要 npm）
#   OneLedger-1.0.0-web.zip         静态站点包，丢到任意 HTTPS 托管即可用（PWA）
#   OneLedger-1.0.0-package.txt     两个包的 sha256 与说明
#
# 用法（在仓库根目录）：
#   powershell -ExecutionPolicy Bypass -File scripts/pack-ios.ps1
# 前提：已执行 npm run build && npx cap sync ios（脚本会检查 public/ 是否同步）
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

# Windows 自带 Compress-Archive 会把路径写成反斜杠，macOS 解压会得到一堆怪文件名，
# 所以这里用 ZipArchive 手动写入，统一用正斜杠。
function New-Zip {
  param([string]$SourceDir, [string]$ZipPath)
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }
  $archive = [System.IO.Compression.ZipFile]::Open($ZipPath, 'Create')
  try {
    $root = (Resolve-Path $SourceDir).Path.TrimEnd([char]92)
    Get-ChildItem $root -Recurse -File | ForEach-Object {
      $rel = $_.FullName.Substring($root.Length + 1).Replace([char]92, '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $rel, 'Optimal') | Out-Null
    }
  } finally {
    $archive.Dispose()
  }
}

$version = '1.0.0'
$stage = "builds/OneLedger-$version-ios"
$zipIos = "builds/OneLedger-$version-ios-xcode.zip"
$zipWeb = "builds/OneLedger-$version-web.zip"

if (-not (Test-Path 'ios/App/App/public/index.html')) {
  throw 'ios/App/App/public 未同步：先跑 npm run build && npx cap sync ios'
}
if (-not (Test-Path 'dist/index.html')) {
  throw 'dist 不存在：先跑 npm run build'
}

Write-Host "==> 准备目录 $stage"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage | Out-Null

Write-Host '==> 拷贝 Xcode 工程（保持 ios/App 的目录结构，工程里的相对路径才不会断）'
Copy-Item 'ios/App/*' -Destination $stage -Recurse -Force
# workspace 与 lock 由 pod install 生成，带着旧的可能指向不存在的 Pods 工程
Remove-Item (Join-Path $stage 'App.xcworkspace') -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $stage 'Podfile.lock') -Force -ErrorAction SilentlyContinue

Write-Host '==> 内置 Capacitor 原生依赖（Vendor/）'
$pods = @(
  '@capacitor/ios',
  '@capacitor/app',
  '@capacitor/haptics',
  '@capacitor/splash-screen',
  '@capacitor/status-bar',
  '@capacitor-community/speech-recognition'
)
foreach ($pod in $pods) {
  $src = Join-Path 'node_modules' $pod
  $dst = Join-Path (Join-Path $stage 'Vendor') $pod
  New-Item -ItemType Directory -Path $dst -Force | Out-Null
  Get-ChildItem $src -File | Where-Object { $_.Name -like '*.podspec' -or $_.Name -eq 'package.json' -or $_.Name -eq 'LICENSE' } | Copy-Item -Destination $dst
  # @capacitor/ios 的原生在 Capacitor/、CapacitorCordova/、scripts/；插件原生在 ios/
  foreach ($dir in @('Capacitor', 'CapacitorCordova', 'scripts', 'ios')) {
    $candidate = Join-Path $src $dir
    if (Test-Path $candidate) { Copy-Item $candidate -Destination $dst -Recurse }
  }
}

Write-Host '==> 附带说明文档'
New-Item -ItemType Directory -Path (Join-Path $stage 'docs') -Force | Out-Null
Copy-Item 'docs/ios.md' -Destination (Join-Path $stage 'docs')
Copy-Item 'README.md' -Destination (Join-Path $stage 'docs/README-项目说明.md')
Copy-Item 'LICENSE' -Destination $stage

$readme = @"
# One Ledger iOS 完整包（$version）

这个包已经内置 Capacitor 原生依赖，**不需要 npm**。只需要 macOS + Xcode。

## 三步跑起来

1. 双击解压，终端进入解压出来的目录。
2. 装依赖（只需一次）：
   ``sudo gem install cocoapods``（已装可跳过）然后
   ``pod install``
3. 打开 ``App.xcworkspace``，左上角选 "App" scheme 和自己的设备，⌘R。

## 想装到自己 iPhone 上

Xcode → 左侧 App target → Signing & Capabilities → Team 选自己的 Apple ID。
免费账号也能装，7 天有效；Bundle Identifier 冲突就在前面加个前缀。

## 想发 TestFlight

``export APPLE_TEAM_ID=XXXXXXXXXX``
修改 ``ExportOptions.plist`` 里的 ``method``（默认 app-store-connect）后：
``xcodebuild -workspace App.xcworkspace -scheme App -configuration Release -sdk iphoneos -archivePath build/OneLedger.xcarchive archive``
``xcodebuild -exportArchive -archivePath build/OneLedger.xcarchive -exportPath build/ipa -exportOptionsPlist ExportOptions.plist``

详细说明见 ``docs/ios.md``。

## 包里有什么

- ``App.xcodeproj`` / ``App/``：Xcode 工程（应用名 One记账，包名 com.one.ledger，版本 $version / build 3）
- ``App/App/public``：已经同步好的网页产物（含 PWA 资源），不用再 build
- ``Vendor/``：Capacitor 6 与 5 个插件的原生源码（离线可用）
- ``Podfile``：会自动优先使用 ``Vendor/``
- ``ExportOptions.plist``：导出 ipa 的模板
- ``docs/ios.md``：安装、签名、常见问题

## 注意

- Windows 上无法 ``pod install`` 与 ``xcodebuild``，这是苹果的限制，不是包缺东西。
- 离线语音在这版走 Apple 系统识别（Vosk 离线模型只有安卓原生实现）。
- 想改界面就改源码重新 ``npm run build`` 后 ``npx cap sync ios``，或者直接用仓库版本。
"@
$readme | Set-Content -Path (Join-Path $stage 'README-先看我.md') -Encoding UTF8

# macOS 上一键：装 Pod + 打开工程（用 ASCII 写，避免 BOM 影响 bash）
$run = @'
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v pod >/dev/null 2>&1; then
  echo "CocoaPods 未安装：sudo gem install cocoapods"
  exit 1
fi

echo "==> pod install"
pod install

echo "==> 打开 App.xcworkspace"
open App.xcworkspace
'@
# 必须用 LF 写，CRLF 会让 macOS 上的 bash 报 "command not found" 之类的怪错
$runLf = ($run -split "`r?`n") -join "`n"
[System.IO.File]::WriteAllText((Join-Path $stage 'run.sh'), $runLf, (New-Object System.Text.ASCIIEncoding))

Write-Host "==> 压缩 $zipIos"
New-Zip -SourceDir $stage -ZipPath $zipIos

Write-Host "==> 压缩 $zipWeb"
New-Zip -SourceDir 'dist' -ZipPath $zipWeb

$lines = @()
foreach ($z in @($zipIos, $zipWeb)) {
  $hash = (Get-FileHash $z -Algorithm SHA256).Hash.ToLower()
  $size = [math]::Round((Get-Item $z).Length / 1MB, 1)
  $lines += "$hash  $(Split-Path $z -Leaf)  ($size MB)"
}
$lines += ''
$lines += 'iOS 包：解压后 pod install，打开 App.xcworkspace，签名后 ⌘R。'
$lines += 'Web 包：解压 dist 内容放到任意 HTTPS 静态托管，手机 Safari「添加到主屏幕」即为 PWA。'
$lines | Set-Content -Path "builds/OneLedger-$version-package.txt" -Encoding UTF8
$lines | ForEach-Object { Write-Host $_ }

Write-Host '==> 完成'