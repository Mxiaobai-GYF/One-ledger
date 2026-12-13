# 下载并准备离线语音模型
#
# 用法（在项目根目录）：
#   powershell -ExecutionPolicy Bypass -File scripts/fetch-vosk-model.ps1
#
# 做完之后你会得到：
#   android/app/src/main/assets/vosk-model.zip   —— 已经在 .gitignore 里，不进仓库
#
# 模型来源：Vosk 官方 small-cn 0.22（约 42MB），走 gh-proxy 镜像下载，国内更快。
# 为什么要重新打包：Vosk 官方的 zip 里有一层同名顶层目录，
# 直接在手机上解压会变成 vosk-model-small-cn-0.22/vosk-model-small-cn-0.22/am/...，
# 插件找不到模型就会报「解压后缺少 am/final.mdl」。这里把它压平。

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$assetDir = Join-Path $root "android\app\src\main\assets"
$target = Join-Path $assetDir "vosk-model.zip"

if (Test-Path $target) {
  $size = [math]::Round((Get-Item $target).Length / 1MB, 1)
  Write-Host "模型已存在：$target（$size MB），跳过下载。" -ForegroundColor Green
  exit 0
}

$name = "vosk-model-small-cn-0.22"
$mirrors = @(
  "https://gh-proxy.com/https://github.com/kercre123/vosk-models/raw/main/$name.zip",
  "https://ghfast.top/https://github.com/kercre123/vosk-models/raw/main/$name.zip",
  "https://alphacephei.com/vosk/models/$name.zip"
)

$tmp = Join-Path $env:TEMP "vosk-download"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$raw = Join-Path $tmp "$name.zip"

foreach ($url in $mirrors) {
  Write-Host "尝试下载：$url" -ForegroundColor Cyan
  try {
    & curl.exe -L --fail --max-time 900 -o $raw $url
    if ((Test-Path $raw) -and (Get-Item $raw).Length -gt 20MB) {
      Write-Host "下载完成：$([math]::Round((Get-Item $raw).Length/1MB,1)) MB" -ForegroundColor Green
      break
    }
  } catch {
    Write-Host " 失败，换下一个源" -ForegroundColor Yellow
  }
}

if (-not (Test-Path $raw)) {
  throw "三个源都下载失败，请开代理后重试，或手动下载 $name.zip 放到 $tmp"
}

# 压平顶层目录后重新打包
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
New-Item -ItemType Directory -Force -Path $assetDir | Out-Null
if (Test-Path $target) { Remove-Item $target -Force }

$in = [System.IO.Compression.ZipFile]::OpenRead($raw)
$out = [System.IO.Compression.ZipFile]::Open($target, [System.IO.Compression.ZipArchiveMode]::Create)
$count = 0
foreach ($entry in $in.Entries) {
  if ($entry.FullName.EndsWith("/")) { continue }
  $parts = $entry.FullName.Split("/")
  if ($parts.Length -gt 1 -and $parts[0] -like "vosk-model*") {
    $rel = ($parts[1..($parts.Length - 1)] -join "/")
  } else {
    $rel = $entry.FullName
  }
  $new = $out.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::NoCompression)
  $src = $entry.Open()
  $dst = $new.Open()
  $src.CopyTo($dst)
  $dst.Dispose()
  $src.Dispose()
  $count++
}
$out.Dispose()
$in.Dispose()

Write-Host "已生成：$target（$([math]::Round((Get-Item $target).Length/1MB,1)) MB，$count 个文件）" -ForegroundColor Green
Write-Host "接下来：npm run android:sync 然后 android\gradlew.bat assembleDebug" -ForegroundColor Cyan