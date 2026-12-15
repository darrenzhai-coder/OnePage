# d1-diag.ps1 —— WebView2 启动失败诊断（受控实验）
#
# 每个实验只做一件事：用指定浏览器参数启动 release exe，观察 10 秒内是否存活，
# 并输出本次新增的 crash log 行。始终只操作自己 Start-Process 拿到的 PID。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/d1-diag.ps1 -BrowserArgs "--disable-gpu" -Shot diag-nogpu
#   powershell -ExecutionPolicy Bypass -File scripts/d1-diag.ps1 -Shot diag-default -KeepAlive

param(
  [string]$BrowserArgs = '',
  [string]$Shot = 'diag',
  [switch]$KeepAlive,
  [switch]$Clean,
  [switch]$CleanAll,
  [switch]$SanitizeEnv,
  [string]$UserDataFolder = '',
  [int]$WaitSeconds = 10,
  [string]$Root = (Join-Path $PSScriptRoot '..')
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path $Root).Path
$out = Join-Path $Root 'artifacts\phase6\d1'
New-Item -ItemType Directory -Path $out -Force | Out-Null

# -Clean：删除应用自己的 WebView2 缓存（PRIVACY.md 声明该目录可安全删除）。
# 用于区分「残留锁导致启动失败」与「GPU/渲染导致启动失败」。
if ($CleanAll) {
  # 删除整个应用缓存目录（PRIVACY.md 声明 WebView 缓存可安全删除；数据库在 %APPDATA%，不在此）
  $cacheRoot = Join-Path $env:LOCALAPPDATA 'com.team.studentworkbench'
  if (Test-Path $cacheRoot) {
    Remove-Item $cacheRoot -Recurse -Force
    Write-Output "CLEANED-ALL $cacheRoot"
  } else {
    Write-Output 'CLEAN-ALL-NOT-NEEDED'
  }
  Start-Sleep -Seconds 2
} elseif ($Clean) {
  $eb = Join-Path $env:LOCALAPPDATA 'com.team.studentworkbench\EBWebView'
  if (Test-Path $eb) {
    Remove-Item $eb -Recurse -Force
    Write-Output "CLEANED $eb"
  } else {
    Write-Output 'CLEAN-NOT-NEEDED'
  }
  Start-Sleep -Seconds 2
}

$log = Join-Path $env:TEMP 'onepage-crash.log'
$before = 0
if (Test-Path $log) { $before = @(Get-Content $log).Count }

if ($BrowserArgs) {
  $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $BrowserArgs
  Write-Output "BROWSER_ARGS=$BrowserArgs"
} else {
  Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS -ErrorAction SilentlyContinue
  Write-Output 'BROWSER_ARGS=(default)'
}

# 可选：指定独立的 WebView2 用户数据目录，避开上一次崩溃留下的坏状态。
# 只影响本次进程（环境变量随进程继承），不写注册表、不改系统设置。
if ($UserDataFolder) {
  $udf = Join-Path $Root $UserDataFolder
  New-Item -ItemType Directory -Path $udf -Force | Out-Null
  $env:WEBVIEW2_USER_DATA_FOLDER = $udf
  Write-Output "USER_DATA_FOLDER=$udf"
} else {
  Remove-Item Env:WEBVIEW2_USER_DATA_FOLDER -ErrorAction SilentlyContinue
}

# 清除从 IDE / Electron 继承来的 Chromium 环境变量。
# 这些变量会让子进程的 WebView2 尝试连接 IDE 自己的 Crashpad 管道，
# 管道不存在或协议不匹配时表现为 WebView2 error HRESULT(0x8000FFFF)「灾难性故障」。
# 用户从开始菜单/资源管理器双击启动时不存在这些变量，所以这是「本 agent 环境」的特有干扰。
if ($SanitizeEnv) {
  $inherited = @(
    'CHROME_CRASHPAD_PIPE_NAME',
    'ELECTRON_RUN_AS_NODE',
    'VSCODE_CRASH_REPORTER_PROCESS_TYPE',
    'VSCODE_IPC_HOOK',
    'VSCODE_PID',
    'VSCODE_CWD',
    'VSCODE_ESM_ENTRYPOINT',
    'VSCODE_NLS_CONFIG',
    'VSCODE_HANDLES_UNCAUGHT_ERRORS',
    'VSCODE_CODE_CACHE_PATH'
  )
  foreach ($n in $inherited) {
    [Environment]::SetEnvironmentVariable($n, $null, 'Process')
  }
  Write-Output "SANITIZED-ENV=$($inherited.Count)"
}

$exe = Join-Path $Root 'release-out\student-workbench.exe'
$p = Start-Process -FilePath $exe -PassThru
$p.Id | Set-Content (Join-Path $out 'pid.txt')
Write-Output "PID=$($p.Id)"
Start-Sleep -Seconds $WaitSeconds

$proc = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
$after = 0
if (Test-Path $log) { $after = @(Get-Content $log).Count }

if ($proc) {
  Write-Output "RESULT=ALIVE title=$($proc.MainWindowTitle)"
  # 等窗口标题出现（最多再等 5 秒）
  for ($i = 0; $i -lt 10 -and -not $proc.MainWindowTitle; $i++) {
    Start-Sleep -Milliseconds 500
    $proc.Refresh()
  }
  Write-Output "TITLE=$($proc.MainWindowTitle)"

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

  if (-not $KeepAlive) {
    # 只停本次实验中由本脚本启动的 PID
    Stop-Process -Id $p.Id -Force
    Write-Output "STOPPED pid=$($p.Id)"
  }
} else {
  Write-Output 'RESULT=EXITED'
  if ($after -gt $before) {
    Write-Output '--- new crash log ---'
    Get-Content $log | Select-Object -Skip $before | ForEach-Object { Write-Output $_ }
  } else {
    Write-Output 'NO-NEW-CRASH-LOG'
  }
}