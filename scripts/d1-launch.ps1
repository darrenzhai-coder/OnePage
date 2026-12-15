# d1-launch.ps1 —— D1 首启向导验收：隔离数据 → 全新库启动 → 截图
#
# 安全说明：
#   1. 只移动应用自己的数据目录（%APPDATA%\com.team.studentworkbench 与
#      %LOCALAPPDATA%\com.team.studentworkbench），移动前必须已有一份完整备份。
#   2. 只结束本脚本用 Start-Process -PassThru 拿到的 PID（见 -StopIfRunning）。
#   3. 绝不按进程名匹配杀进程，绝不触碰 explorer / sihost 等系统进程。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/d1-launch.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/d1-launch.ps1 -Shot 02-step1
#   powershell -ExecutionPolicy Bypass -File scripts/d1-launch.ps1 -Stop

param(
  [string]$Shot = '01-launch',
  [switch]$Stop,
  [string]$Root = (Join-Path $PSScriptRoot '..')
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path $Root).Path
$out = Join-Path $Root 'artifacts\phase6\d1'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$pidFile = Join-Path $out 'pid.txt'

if ($Stop) {
  if (-not (Test-Path $pidFile)) { throw '没有 pid.txt，拒绝停止（不能凭名字杀进程）' }
  $targetPid = [int](Get-Content $pidFile -Raw).Trim()
  $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
  if (-not $proc) { Write-Output "ALREADY-EXITED pid=$targetPid"; exit 0 }
  # 只允许停自己启动的那个 exe
  if ($proc.ProcessName -ne 'student-workbench') {
    throw "PID $targetPid 不是 student-workbench（实际 $($proc.ProcessName)），拒绝停止"
  }
  Stop-Process -Id $targetPid -Force
  Write-Output "STOPPED pid=$targetPid"
  exit 0
}

# 1) 数据目录：有备份才允许移动
$appdata = Join-Path $env:APPDATA 'com.team.studentworkbench'
$moved = Join-Path $Root 'artifacts\phase6\backup\appdata-original'
if (Test-Path $appdata) {
  $backup = Join-Path $Root 'artifacts\phase6\backup\appdata-20261122\sw.db'
  if (-not (Test-Path $backup)) { throw '缺少数据备份 artifacts\phase6\backup\appdata-20261122\sw.db，拒绝移动真实数据' }
  if (Test-Path $moved) { throw "移动目标已存在：$moved（请先确认上一轮是否未恢复）" }
  Move-Item $appdata $moved
  Write-Output "MOVED-APPDATA -> $moved"
} else {
  Write-Output 'APPDATA-ABSENT (可能已是隔离状态)'
}

$localData = Join-Path $env:LOCALAPPDATA 'com.team.studentworkbench'
$movedLocal = Join-Path $Root 'artifacts\phase6\backup\localappdata-original'
if (Test-Path $localData) {
  if (Test-Path $movedLocal) {
    Write-Output 'LOCAL-ALREADY-MOVED'
  } else {
    Move-Item $localData $movedLocal
    Write-Output "MOVED-LOCAL -> $movedLocal"
  }
} else {
  Write-Output 'LOCAL-ABSENT'
}

# 2) 启动（记录 PID）
$exe = Join-Path $Root 'release-out\student-workbench.exe'
if (-not (Test-Path $exe)) { throw "未找到 release exe：$exe" }
$p = Start-Process -FilePath $exe -PassThru
$p.Id | Set-Content $pidFile
Write-Output "PID=$($p.Id)"

Start-Sleep -Seconds 10
$proc = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
if (-not $proc) { throw "应用启动后退出（PID=$($p.Id)），请查看 %TEMP%\onepage-crash.log" }
Write-Output "RUNNING title=$($proc.MainWindowTitle)"

# 3) 心跳自检（前端已加载 + DB 就绪）
$heartbeat = Join-Path $Root 'scripts\check-db-heartbeat.py'
if (Test-Path $heartbeat) {
  & python $heartbeat 2>&1 | ForEach-Object { Write-Output "HEARTBEAT $_" }
}

# 4) 全屏截图
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$graphics = [System.Drawing.Graphics]::FromImage($bmp)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$shotPath = Join-Path $out ($Shot + '.png')
$bmp.Save($shotPath, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bmp.Dispose()
Write-Output "SHOT=$shotPath"