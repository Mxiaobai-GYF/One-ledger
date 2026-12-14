#!/usr/bin/env bash
# One Ledger —— iOS 构建脚本
# 必须在 macOS + Xcode 上运行；Windows 只能生成工程与同步资源（npx cap sync ios）。
#
# 用法：
#   scripts/build-ios.sh screen     # 模拟器可跑的无签名包（自测用）
#   scripts/build-ios.sh archive    # 真机 Release 归档（需要签名配置）
#   scripts/build-ios.sh export     # 归档后导出 ipa，用于 TestFlight / Ad Hoc
#
# 首次运行前请先确认：
#   1. Xcode 已登录 Apple 开发者账号（Xcode → Settings → Accounts）
#   2. ios/App/App.xcworkspace 已在 Xcode 里打开过一次
#   3. 团队 ID 写进环境变量：export APPLE_TEAM_ID=XXXXXXXXXX
set -euo pipefail

MODE="${1:-screen}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "==> 1/4 安装依赖"
if [ -f package-lock.json ]; then npm ci; else npm install; fi

echo "==> 2/4 构建 Web 产物"
npm run build

echo "==> 3/4 同步到 Xcode 工程"
npx cap sync ios

if ! command -v pod >/dev/null 2>&1; then
  echo "✗ 找不到 CocoaPods，请先执行：sudo gem install cocoapods" >&2
  exit 1
fi

echo "==> 4/4 安装 Pod 并构建"
cd ios/App
pod install

if [ -n "${APPLE_TEAM_ID:-}" ]; then
  TEAM_FLAG=(DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic)
else
  TEAM_FLAG=()
  echo "提示：未设置 APPLE_TEAM_ID，真机/归档构建会因签名失败。"
fi

case "$MODE" in
  screen)
    xcodebuild \
      -workspace App.xcworkspace \
      -scheme App \
      -configuration Debug \
      -sdk iphonesimulator \
      -destination 'generic/platform=iOS Simulator' \
      -derivedDataPath build \
      build
    echo "✓ 模拟器包在 ios/App/build/Build/Products/Debug-iphonesimulator/"
    ;;
  archive)
    mkdir -p build
    xcodebuild \
      -workspace App.xcworkspace \
      -scheme App \
      -configuration Release \
      -sdk iphoneos \
      -destination 'generic/platform=iOS' \
      -archivePath build/OneLedger.xcarchive \
      ${TEAM_FLAG[@]+"${TEAM_FLAG[@]}"} \
      archive
    echo "✓ 归档在 ios/App/build/OneLedger.xcarchive"
    ;;
  export)
    if [ ! -d build/OneLedger.xcarchive ]; then
      echo "✗ 先运行 scripts/build-ios.sh archive" >&2
      exit 1
    fi
    OPTIONS_PLIST="ExportOptions.plist"
    if [ -n "${APPLE_TEAM_ID:-}" ]; then
      OPTIONS_PLIST="build/ExportOptions.resolved.plist"
      sed "s/__TEAM_ID__/$APPLE_TEAM_ID/" ExportOptions.plist > "$OPTIONS_PLIST"
    fi
    xcodebuild \
      -exportArchive \
      -archivePath build/OneLedger.xcarchive \
      -exportPath build/ipa \
      -exportOptionsPlist "$OPTIONS_PLIST" \
      ${TEAM_FLAG[@]+"${TEAM_FLAG[@]}"}
    echo "✓ ipa 在 ios/App/build/ipa/"
    ;;
  *)
    echo "未知模式：$MODE（可选 screen / archive / export）" >&2
    exit 1
    ;;
esac