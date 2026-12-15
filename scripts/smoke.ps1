#Requires -Version 5.1
<#
.SYNOPSIS
    v1.0a 冒烟脚本：启动应用 → 检查数据目录 / SQLite / 窗口 / 日志 → 关闭 → 输出 PASS/FAIL 汇总。

.DESCRIPTION
    对应任务书 D2 第 2 条：scripts/smoke.ps1 启动应用、检查数据目录、SQLite 打开、窗口出现、日志无致命错误。
    只做「只读」检查，不写数据库、不改用户数据；退出码 0 = 全部通过，1 = 有失败项。

.PARAMETER AppPath
    已安装/便携版 exe 的完整路径。省略时必须加 -Dev。

.PARAMETER DataDir
    数据目录；省略时按 tauri.conf.json 的 identifier 探测 %APPDATA%\<identifier>。

.PARAMETER LogPath
    日志文件；省略时在数据目录的 logs 子目录里取最新的 .log。

.PARAMETER TimeoutSeconds
    等待窗口出现的秒数，默认 60。

.PARAMETER Dev
    开发模式：不启动 exe，改为检查工程与 pnpm build（类型检查 + 前端构建）。

.PARAMETER DryRun
    只跑静态检查（系统版本 / WebView2 / 数据目录 / SQLite 文件头），不启动应用。

.PARAMETER KeepRunning
    检查完不关闭应用（调试用）。

.PARAMETER ReportPath
    额外输出一份 Markdown 报告（便于贴进集成检查表）。

.EXAMPLE
    pwsh -NoProfile -File scripts/smoke.ps1 -AppPath "C:\Program Files\任务工作台\任务工作台.exe"

.EXAMPLE
    pwsh -NoProfile -File scripts/smoke.ps1 -DryRun

.EXAMPLE
    pwsh -NoProfile -File scripts/smoke.ps1 -Dev
#>
[CmdletBinding()]
param(
    [string]$AppPath,
    [string]$DataDir,
    [string]$LogPath,
    [int]$TimeoutSeconds = 60,
    [switch]$Dev,
    [switch]$DryRun,
    [switch]$KeepRunning,
    [string]$ReportPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:results = New-Object System.Collections.Generic.List[object]
$script:projectRoot = Split-Path -Parent $PSScriptRoot
$script:appProcess = $null
$script:appExe = $null
$script:fatalPattern = 'panicked|FATAL|fatal error|thread .* panicked|WEBVIEW2.*failed'

function Add-Result {
    param(
        [string]$Step,
        [ValidateSet('PASS', 'FAIL', 'SKIP', 'WARN')][string]$Status,
        [string]$Detail
    )
    $color = switch ($Status) {
        'PASS' { 'Green' }
        'FAIL' { 'Red' }
        'WARN' { 'Yellow' }
        default { 'DarkGray' }
    }
    Write-Host ("[{0}] {1}{2}" -f $Status, $Step, $(if ($Detail) { " — $Detail" } else { '' })) -ForegroundColor $color
    $script:results.Add([pscustomobject]@{ Step = $Step; Status = $Status; Detail = $Detail })
}

function Invoke-Step {
    param([string]$Step, [scriptblock]$Action)
    try {
        $detail = & $Action
        Add-Result -Step $Step -Status 'PASS' -Detail ([string]$detail)
        return $true
    }
    catch {
        Add-Result -Step $Step -Status 'FAIL' -Detail $_.Exception.Message
        return $false
    }
}

function Get-TauriConfig {
    $configPath = Join-Path $script:projectRoot 'src-tauri\tauri.conf.json'
    if (-not (Test-Path -LiteralPath $configPath)) { return $null }
    try {
        return (Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json)
    }
    catch {
        return $null
    }
}

function Get-Identifier {
    $config = Get-TauriConfig
    if ($null -ne $config) {
        $prop = $config.PSObject.Properties['identifier']
        if ($null -ne $prop -and $prop.Value) { return [string]$prop.Value }
    }
    return 'com.sw.app'
}

function Resolve-DataDir {
    if ($DataDir) { return [System.IO.Path]::GetFullPath($DataDir) }
    $identifier = Get-Identifier
    $candidates = @(
        (Join-Path $env:APPDATA $identifier),
        (Join-Path $env:LOCALAPPDATA $identifier),
        (Join-Path $env:APPDATA 'sw-app')
    )
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    return $candidates[0]
}

function Find-DatabaseFile {
    param([string]$Directory)
    if (-not (Test-Path -LiteralPath $Directory)) { return $null }
    $files = Get-ChildItem -LiteralPath $Directory -Filter '*.db' -File -Recurse -ErrorAction SilentlyContinue
    if ($null -eq $files) { return $null }
    $best = $files | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($null -eq $best) { return $null }
    return $best.FullName
}

function Find-LogFile {
    param([string]$Directory)
    if ($LogPath) { return $LogPath }
    if (-not (Test-Path -LiteralPath $Directory)) { return $null }
    $logs = Get-ChildItem -LiteralPath $Directory -Filter '*.log' -File -Recurse -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending
    $first = $logs | Select-Object -First 1
    if ($null -eq $first) { return $null }
    return $first.FullName
}

Write-Host ''
Write-Host '=== 大学生任务工作台 v1.0a 冒烟检查 ===' -ForegroundColor Cyan
Write-Host ("工程目录: {0}" -f $script:projectRoot)
Write-Host ("模式: {0}" -f $(if ($DryRun) { 'DryRun（只做静态检查）' } elseif ($Dev) { 'Dev（pnpm build）' } else { '安装包启动' }))
Write-Host ''

# ---------- 1. 系统与运行环境 ----------
Invoke-Step '操作系统为 Windows 11 (build >= 22000)' {
    if ([System.Environment]::OSVersion.Platform -ne [System.PlatformID]::Win32NT) {
        throw '非 Windows 系统，v1.0a 仅支持 Windows 11'
    }
    $build = [Environment]::OSVersion.Version.Build
    if ($build -lt 22000) { throw "当前 Windows build = $build，低于 Win11 的 22000" }
    "build = $build"
} | Out-Null

Invoke-Step 'WebView2 Runtime 已安装' {
    $clientId = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    $paths = @(
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$clientId",
        "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$clientId",
        "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$clientId"
    )
    foreach ($path in $paths) {
        if (Test-Path -LiteralPath $path) {
            $version = (Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue).pv
            return "已安装，版本 $version"
        }
    }
    $fallback = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\EdgeWebView\Application'
    if (Test-Path -LiteralPath $fallback) { return "已安装（$fallback）" }
    throw '未找到 WebView2 Runtime（Win11 通常自带；缺失时请安装 Evergreen Runtime）'
} | Out-Null

# ---------- 2. 应用与数据目录 ----------
$resolvedDataDir = Resolve-DataDir
$appExe = $null

if ($DryRun -or $Dev) {
    Add-Result '应用可执行文件' 'SKIP' 'DryRun/Dev 模式不检查已安装 exe'
}
else {
    Invoke-Step '应用可执行文件存在' {
        if (-not $AppPath) { throw '缺少 -AppPath（或用 -DryRun / -Dev）' }
        $full = [System.IO.Path]::GetFullPath($AppPath)
        if (-not (Test-Path -LiteralPath $full)) { throw "找不到文件 $full" }
        $script:appExe = $full
        $sizeMb = [math]::Round((Get-Item -LiteralPath $full).Length / 1MB, 1)
        "$full（$sizeMb MB）"
    } | Out-Null
}

Add-Result '数据目录' $(if (Test-Path -LiteralPath $resolvedDataDir) { 'PASS' } else { 'WARN' }) $resolvedDataDir

$dbFile = Find-DatabaseFile -Directory $resolvedDataDir
if ($null -eq $dbFile) {
    Add-Result 'SQLite 数据库文件' 'WARN' "数据目录下暂无 .db（首次启动后生成）：$resolvedDataDir"
}
else {
    Invoke-Step "SQLite 文件头校验（$([System.IO.Path]::GetFileName($dbFile))）" {
        $stream = [System.IO.File]::OpenRead($dbFile)
        try {
            $buffer = New-Object byte[] 16
            $read = $stream.Read($buffer, 0, 16)
        }
        finally {
            $stream.Dispose()
        }
        $header = [System.Text.Encoding]::ASCII.GetString($buffer, 0, $read)
        if (-not $header.StartsWith('SQLite format 3')) { throw "文件头非法：$header" }
        $sizeKb = [math]::Round((Get-Item -LiteralPath $dbFile).Length / 1KB, 1)
        "SQLite format 3，$sizeKb KB"
    } | Out-Null
}

# ---------- 3. 启动 / 构建 ----------
if ($DryRun) {
    Add-Result '应用启动与窗口' 'SKIP' 'DryRun：不启动应用'
}
elseif ($Dev) {
    Invoke-Step 'pnpm build（tsc --noEmit + vite build）' {
        Push-Location $script:projectRoot
        try {
            $output = & pnpm build 2>&1
            if ($LASTEXITCODE -ne 0) { throw ("pnpm build 失败：" + (($output | Select-Object -Last 5) -join ' | ')) }
            '构建通过'
        }
        finally { Pop-Location }
    } | Out-Null
    Add-Result '应用启动与窗口' 'SKIP' 'Dev 模式请手动 pnpm tauri dev 并目视确认窗口（见集成检查表）'
}
else {
    Invoke-Step '应用启动并出现窗口' {
        $process = Start-Process -FilePath $script:appExe -PassThru
        $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
        $handle = [IntPtr]::Zero
        while ((Get-Date) -lt $deadline) {
            Start-Sleep -Milliseconds 500
            $process.Refresh()
            if ($process.HasExited) { throw "应用启动后退出，退出码 $($process.ExitCode)" }
            if ($process.MainWindowHandle -ne [IntPtr]::Zero) { $handle = $process.MainWindowHandle; break }
        }
        if ($handle -eq [IntPtr]::Zero) {
            Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
            throw "等待 $TimeoutSeconds 秒仍未出现窗口（可能白屏或启动失败）"
        }
        $script:appProcess = $process
        "窗口句柄已就绪，PID = $($process.Id)"
    } | Out-Null
}

# ---------- 4. 日志 ----------
$logFile = Find-LogFile -Directory $resolvedDataDir
if ($null -eq $logFile) {
    Add-Result '日志检查' 'WARN' '未找到日志文件（未启用日志或首次启动），跳过致命错误检查'
}
else {
    Invoke-Step "日志无致命错误（$([System.IO.Path]::GetFileName($logFile))）" {
        $tail = Get-Content -LiteralPath $logFile -Tail 400 -ErrorAction Stop
        $hits = @($tail | Where-Object { $_ -match $script:fatalPattern })
        if ($hits.Count -gt 0) { throw ("发现 $($hits.Count) 条致命日志，例如：" + $hits[0]) }
        "扫描最近 $($tail.Count) 行，无致命错误"
    } | Out-Null
}

# ---------- 5. 关闭应用 ----------
if ($null -ne $script:appProcess -and -not $KeepRunning) {
    Invoke-Step '应用可正常关闭' {
        $process = $script:appProcess
        $process.CloseMainWindow() | Out-Null
        if (-not $process.WaitForExit(10000)) {
            Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
            throw '10 秒内未正常退出，已强制结束（记录为缺陷）'
        }
        "退出码 $($process.ExitCode)"
    } | Out-Null
}

# ---------- 6. 汇总 ----------
$failed = @($script:results | Where-Object { $_.Status -eq 'FAIL' })
$warned = @($script:results | Where-Object { $_.Status -eq 'WARN' })
$passed = @($script:results | Where-Object { $_.Status -eq 'PASS' })

Write-Host ''
Write-Host ("结果: PASS {0} / WARN {1} / FAIL {2}" -f $passed.Count, $warned.Count, $failed.Count) -ForegroundColor $(if ($failed.Count -gt 0) { 'Red' } else { 'Green' })

if ($ReportPath) {
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add('# 冒烟报告')
    $lines.Add('')
    $lines.Add(("- 时间：{0}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')))
    $lines.Add(("- 模式：{0}" -f $(if ($DryRun) { 'DryRun' } elseif ($Dev) { 'Dev' } else { '安装包' })))
    $lines.Add(("- 数据目录：{0}" -f $resolvedDataDir))
    $lines.Add('')
    $lines.Add('| 步骤 | 结果 | 详情 |')
    $lines.Add('|---|---|---|')
    foreach ($item in $script:results) {
        $detail = ($item.Detail -replace '\|', '&#124;')
        $lines.Add(("| {0} | {1} | {2} |" -f $item.Step, $item.Status, $detail))
    }
    $reportFull = [System.IO.Path]::GetFullPath($ReportPath)
    $reportDir = Split-Path -Parent $reportFull
    if ($reportDir -and -not (Test-Path -LiteralPath $reportDir)) { New-Item -ItemType Directory -Path $reportDir -Force | Out-Null }
    Set-Content -LiteralPath $reportFull -Value ($lines -join [Environment]::NewLine) -Encoding UTF8
    Write-Host ("报告已写入: {0}" -f $reportFull)
}

if ($failed.Count -gt 0) {
    Write-Host '冒烟失败：保留完整报错与截图，发到群里并注明 Windows 版本与命令。' -ForegroundColor Red
    exit 1
}
Write-Host '冒烟通过。' -ForegroundColor Green
exit 0
