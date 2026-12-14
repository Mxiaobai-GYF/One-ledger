# 修复 hosts：把指向 127.0.0.1 的 GitHub 域名条目注释掉
#
# 用法（二选一）：
#   1. 右键本文件 ->「使用 PowerShell 运行」（会自动请求管理员权限）
#   2. 管理员 PowerShell 里执行：
#        powershell -ExecutionPolicy Bypass -File scripts\fix-hosts-github.ps1
#
# 只看会改什么、不写文件：
#        powershell -ExecutionPolicy Bypass -File scripts\fix-hosts-github.ps1 -DryRun

[CmdletBinding()]
param(
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$HostsPath = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'

$GitHubHosts = @(
  'github.com', 'www.github.com', 'api.github.com', 'gist.github.com',
  'github.io', 'www.github.io', 'pages.github.com', 'github.dev',
  'githubapp.com', 'githubassets.com', 'github.githubassets.com',
  'support-assets.githubassets.com', 'education.github.com',
  'resources.github.com', 'uploads.github.com', 'archiveprogram.github.com',
  'raw.github.com', 'githubusercontent.com', 'raw.githubusercontent.com',
  'camo.githubusercontent.com', 'cloud.githubusercontent.com',
  'avatars.githubusercontent.com', 'avatars0.githubusercontent.com',
  'avatars1.githubusercontent.com', 'avatars2.githubusercontent.com',
  'avatars3.githubusercontent.com', 'user-images.githubusercontent.com',
  'objects.githubusercontent.com', 'private-user-images.githubusercontent.com',
  'github-releases.githubusercontent.com', 'release-assets.githubusercontent.com',
  'media.githubusercontent.com', 'collector.github.com', 'alive.github.com',
  'central.github.com', 'api.githubcopilot.com',
  'copilot-proxy.githubusercontent.com'
)

$BlockIps = @('127.0.0.1', '0.0.0.0', '::1', 'localhost')

function Test-Admin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal $id
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

$isAdmin = Test-Admin

if (-not $isAdmin -and -not $DryRun) {
  Write-Host '需要管理员权限，正在请求提权……' -ForegroundColor Yellow
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'))
  try {
    Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argList | Out-Null
  } catch {
    Write-Host '提权被取消。请右键本文件，选「以管理员身份运行」。' -ForegroundColor Red
    exit 1
  }
  exit 0
}

if (-not (Test-Path $HostsPath)) {
  Write-Host ('找不到 hosts 文件：' + $HostsPath) -ForegroundColor Red
  exit 1
}

$permText = '只读（DryRun）'
if ($isAdmin) { $permText = '管理员' }

Write-Host ('hosts: ' + $HostsPath) -ForegroundColor Cyan
Write-Host ('权限: ' + $permText) -ForegroundColor DarkGray

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$lines = [System.IO.File]::ReadAllLines($HostsPath, $utf8NoBom)

$removed = New-Object System.Collections.ArrayList
$kept = New-Object System.Collections.ArrayList
$lineNo = 0
$stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'

foreach ($line in $lines) {
  $lineNo++
  $trim = $line.Trim()

  if ($trim -eq '' -or $trim.StartsWith('#')) {
    [void]$kept.Add($line)
    continue
  }

  $body = ($trim -split '#', 2)[0].Trim()
  $tokens = @($body -split '\s+' | Where-Object { $_ })

  if ($tokens.Count -lt 2) {
    [void]$kept.Add($line)
    continue
  }

  $ip = $tokens[0]
  $names = @($tokens[1..($tokens.Count - 1)])

  $hits = @($names | Where-Object { $GitHubHosts -contains $_.ToLower() })
  $blocked = $BlockIps -contains $ip.ToLower()

  if ($hits.Count -gt 0 -and $blocked) {
    [void]$removed.Add([PSCustomObject]@{
      Line = $lineNo
      Ip   = $ip
      Host = ($hits -join ', ')
    })
    [void]$kept.Add(('#' + ' [已禁用 ' + $stamp + '] ' + $line))
    continue
  }

  [void]$kept.Add($line)
}

Write-Host ''
if ($removed.Count -eq 0) {
  Write-Host '没发现需要清理的 GitHub 条目，hosts 是干净的。' -ForegroundColor Green
} else {
  Write-Host ('发现 ' + $removed.Count + ' 条被劫持的 GitHub 条目：') -ForegroundColor Yellow
  $removed | Format-Table Line, Ip, Host -AutoSize | Out-String | Write-Host
}

if ($DryRun) {
  if ($removed.Count -gt 0) {
    Write-Host 'DryRun：没有写入文件。去掉 -DryRun 再跑一次才会生效。' -ForegroundColor Cyan
  }
  exit 0
}

$backup = $HostsPath + '.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
Copy-Item $HostsPath $backup -Force
Write-Host ('已备份：' + $backup) -ForegroundColor Green

if ($removed.Count -gt 0) {
  [System.IO.File]::WriteAllLines($HostsPath, [string[]]$kept, $utf8NoBom)
  Write-Host 'hosts 已更新（原行以 # [已禁用 …] 注释保留，回滚直接改回来即可）' -ForegroundColor Green
}

Write-Host '刷新 DNS 缓存……' -ForegroundColor Cyan
& ipconfig /flushdns | Out-Null

Write-Host '连通性检查：' -ForegroundColor Cyan
foreach ($h in @('github.com', 'api.github.com')) {
  $ok = $false
  $ip = '-'
  try {
    $res = Resolve-DnsName $h -Type A -ErrorAction Stop | Where-Object { $_.IPAddress } | Select-Object -First 1
    if ($res) { $ip = $res.IPAddress }
    $ok = (Test-NetConnection $h -Port 443 -WarningAction SilentlyContinue).TcpTestSucceeded
  } catch { }

  $state = 'FAIL'
  $color = 'Red'
  if ($ok) { $state = 'OK'; $color = 'Green' }
  Write-Host ('  ' + $h.PadRight(16) + ' -> ' + $ip.PadRight(16) + ' 443: ' + $state) -ForegroundColor $color
}

Write-Host ''
Write-Host '完成。浏览器如果还打不开，完全退出浏览器再重新打开。' -ForegroundColor Green
Write-Host ('回滚：把 ' + $backup + ' 复制回 hosts 即可。') -ForegroundColor DarkGray
Write-Host '按回车关闭窗口……' -ForegroundColor DarkGray
Read-Host | Out-Null
