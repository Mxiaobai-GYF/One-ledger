# 准备安卓离线语音所需的两份资产：
#   1. 标准档中文流式 Zipformer（打进 APK，约 20 MB）
#   2. Silero VAD（用于高精度档切句，约 0.6 MB）
# 高精度档 SenseVoiceSmall 不随仓库分发，App 内按需下载，发布资产单独打包。
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root 'android/app/src/main/assets'
$standardZip = Join-Path $assets 'OneLedger-1.2.0-standard-zh14m.zip'
$vadFile = Join-Path $assets 'silero_vad.onnx'
New-Item -ItemType Directory -Force -Path $assets | Out-Null

$modelName = 'sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23'
$modelDir = Join-Path $root "tools/asr/$modelName"
$files = @(
  'encoder-epoch-99-avg-1.int8.onnx',
  'decoder-epoch-99-avg-1.int8.onnx',
  'joiner-epoch-99-avg-1.int8.onnx',
  'tokens.txt'
)

if (-not (Test-Path $standardZip)) {
  $missing = @($files | Where-Object { -not (Test-Path (Join-Path $modelDir $_)) })
  if ($missing.Count -gt 0) {
    $modelUrl = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$modelName.tar.bz2"
    $downloadDir = Join-Path $root '.tmp/speech-model'
    New-Item -ItemType Directory -Force -Path $downloadDir | Out-Null
    $archive = Join-Path $downloadDir "$modelName.tar.bz2"
    Write-Host "下载标准语音模型：$modelUrl"
    Invoke-WebRequest -Uri $modelUrl -OutFile $archive
    & tar.exe -xjf $archive -C $downloadDir
    if ($LASTEXITCODE -ne 0) { throw '解压标准语音模型失败（需要系统自带 tar.exe）' }
  }
  $paths = $files | ForEach-Object { Join-Path $modelDir $_ }
  Compress-Archive -Path $paths -DestinationPath $standardZip -CompressionLevel Optimal
  Write-Host "已生成 $(Split-Path -Leaf $standardZip)"
}

if (-not (Test-Path $vadFile)) {
  $vadUrl = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx'
  Write-Host "下载 Silero VAD：$vadUrl"
  Invoke-WebRequest -Uri $vadUrl -OutFile $vadFile
}

Write-Host '离线语音资产已就绪：'
foreach ($f in @($standardZip, $vadFile)) {
  $item = Get-Item $f
  $hash = (Get-FileHash $f -Algorithm SHA256).Hash.ToLower()
  Write-Host "  $($item.Name)  $($item.Length) bytes  sha256=$hash"
}
