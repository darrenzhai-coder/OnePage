#Requires -Version 5.1
<#
.SYNOPSIS
    v1.0a 打包脚本：类型检查 + 前端构建 + Tauri 打包（NSIS 安装包）+ zip 便携版 + SHA256 校验。

.DESCRIPTION
    对应任务书 D2 第 4 条（与 zfk 配合配置 NSIS、图标、版本号，产出安装包与便携版）。
    前置：已 pnpm install；Rust 工具链与 VS Build Tools 就绪；src-tauri/icons 已放真实图标。
    无代码签名证书，产物会触发 SmartScreen「未知发布者」，说明见 docs/用户手册.md。

    产物目录（默认 dist\）：
      任务工作台_<version>_x64-setup.exe      NSIS 安装包（来自 tauri build）
      任务工作台_<version>_x64-portable.zip   zip 便携版（exe + 使用说明）
      SHA256SUMS.txt                          校验和（发给整合者核对）

.PARAMETER Version
    版本号；省略时取 tauri.conf.json 的 version，再退回 package.json。

.PARAMETER OutDir
    产物目录，默认 dist（相对工程根）。

.PARAMETER SkipBuild
    跳过构建，只做「收集已有产物 + 便携版 + 校验和」（用于重打包）。

.PARAMETER PortableOnly
    只打便携版，不跑 tauri build（没有 NSIS 时也能交付）。

.PARAMETER DryRun
    只做预检并打印将要执行的命令，不构建不写文件。

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -DryRun

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Version 1.0.0
#>
[CmdletBinding()]
param(
    [string]$Version,
    [string]$OutDir = 'dist',
    [switch]$SkipBuild,
    [switch]$PortableOnly,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:projectRoot = Split-Path -Parent $PSScriptRoot
$script:tauriConfigPath = Join-Path $script:projectRoot 'src-tauri\tauri.conf.json'
$script:packageJsonPath = Join-Path $script:projectRoot 'package.json'

function Write-Step {
    param([string]$Message)
    Write-Host ''
    Write-Host ("== {0}" -f $Message) -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host ("   OK  {0}" -f $Message) -ForegroundColor Green
}

function Write-Warn {
    param([string]$Message)
    Write-Host ("  WARN {0}" -f $Message) -ForegroundColor Yellow
}

function Get-JsonFile {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    return (Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json)
}

function Get-ProductName {
    param($Config)
    if ($null -ne $Config) {
        $productProp = $Config.PSObject.Properties['productName']
        if ($null -ne $productProp -and $productProp.Value) { return [string]$productProp.Value }
    }
    return '任务工作台'
}

function Get-ConfigVersion {
    param($Config)
    if ($null -ne $Config) {
        $versionProp = $Config.PSObject.Properties['version']
        if ($null -ne $versionProp -and $versionProp.Value) { return [string]$versionProp.Value }
    }
    return $null
}

function Get-PackageVersion {
    param($Package)
    if ($null -ne $Package) {
        $versionProp = $Package.PSObject.Properties['version']
        if ($null -ne $versionProp -and $versionProp.Value) { return [string]$versionProp.Value }
    }
    return '0.0.0'
}

function Invoke-CommandChecked {
    param([string]$Command, [string[]]$Arguments, [string]$WorkDir)
    Push-Location $WorkDir
    try {
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) { throw "命令失败（退出码 $LASTEXITCODE）：$Command $($Arguments -join ' ')" }
    }
    finally {
        Pop-Location
    }
}

Write-Host ''
Write-Host '=== 大学生任务工作台 v1.0a 打包 ===' -ForegroundColor Cyan
Write-Host ("工程目录: {0}" -f $script:projectRoot)

# ---------------- 1. 预检 ----------------
Write-Step '1/6 预检'

$config = Get-JsonFile $script:tauriConfigPath
$package = Get-JsonFile $script:packageJsonPath
if ($null -eq $package) { throw "找不到 package.json：$($script:packageJsonPath)" }

$productName = Get-ProductName $config
$configVersion = Get-ConfigVersion $config
$packageVersion = Get-PackageVersion $package
$resolvedVersion = $Version
if (-not $resolvedVersion) { $resolvedVersion = $configVersion }
if (-not $resolvedVersion) { $resolvedVersion = $packageVersion }
if ($Version -and $configVersion -and $Version -ne $configVersion) {
    Write-Warn "命令行版本 $Version 与 tauri.conf.json 版本 $configVersion 不一致（安装包版本以 tauri.conf.json 为准）"
}
if ($configVersion -and $packageVersion -and $configVersion -ne $packageVersion) {
    Write-Warn "tauri.conf.json ($configVersion) 与 package.json ($packageVersion) 版本不一致，请整合者统一"
}
Write-Ok ("产品名: {0}；版本: {1}" -f $productName, $resolvedVersion)

$pnpmCommand = Get-Command pnpm -ErrorAction SilentlyContinue
if ($null -eq $pnpmCommand) { throw '未找到 pnpm，请先按 scripts/check-env.ps1 配好环境' }
Write-Ok ("pnpm: {0}" -f $pnpmCommand.Source)

if (-not (Test-Path -LiteralPath (Join-Path $script:projectRoot 'node_modules'))) {
    if ($DryRun) { Write-Warn '缺少 node_modules（DryRun 继续；实际打包会失败，请先 pnpm install）' }
    else { throw '缺少 node_modules，请先执行 pnpm install' }
}
else {
    Write-Ok 'node_modules 存在'
}

$iconDir = Join-Path $script:projectRoot 'src-tauri\icons'
$iconCandidates = @('icon.ico', 'icon.png', 'icon.icns')
$foundIcons = @()
foreach ($candidate in $iconCandidates) {
    $path = Join-Path $iconDir $candidate
    if (Test-Path -LiteralPath $path) { $foundIcons += $candidate }
}
if ($foundIcons.Count -eq 0) {
    Write-Warn "src-tauri\icons 下没有 icon.ico/icon.png，tauri build 会失败或使用占位图标（见 src-tauri\icons\README.md）"
}
else {
    Write-Ok ("图标: {0}" -f ($foundIcons -join ', '))
}

$cargo = Get-Command cargo -ErrorAction SilentlyContinue
if ($null -eq $cargo) {
    Write-Warn '未找到 cargo：只能打便携版（-PortableOnly），无法生成 NSIS 安装包'
}
else {
    Write-Ok ("cargo: {0}" -f $cargo.Source)
}

$outFull = $OutDir
if (-not [System.IO.Path]::IsPathRooted($outFull)) { $outFull = Join-Path $script:projectRoot $outFull }

$nsisGlob = Join-Path $script:projectRoot 'src-tauri\target\release\bundle\nsis\*.exe'
$releaseExe = Join-Path $script:projectRoot ("src-tauri\target\release\{0}.exe" -f $productName)

if ($DryRun) {
    Write-Step 'DryRun：将执行下列命令'
    Write-Host '  pnpm build'
    if (-not $PortableOnly) { Write-Host '  pnpm tauri build' }
    Write-Host ("  收集 {0}" -f $nsisGlob)
    Write-Host ("  生成 {0}\{1}_{2}_x64-portable.zip" -f $outFull, $productName, $resolvedVersion)
    Write-Host ("  写出 {0}\SHA256SUMS.txt" -f $outFull)
    Write-Host ''
    Write-Host '预检完成（未构建、未写文件）。' -ForegroundColor Yellow
    exit 0
}

# ---------------- 2. 构建前端 ----------------
if ($SkipBuild) {
    Write-Step '2/6 跳过构建（-SkipBuild）'
}
else {
    Write-Step '2/6 前端构建（tsc --noEmit + vite build）'
    Invoke-CommandChecked -Command $pnpmCommand.Source -Arguments @('build') -WorkDir $script:projectRoot
    Write-Ok '前端构建完成'
}

# ---------------- 3. Tauri 打包 ----------------
if ($SkipBuild -or $PortableOnly) {
    Write-Step '3/6 跳过 tauri build'
}
else {
    if ($null -eq $cargo) { throw '没有 Rust 工具链，无法执行 pnpm tauri build（可改用 -PortableOnly）' }
    Write-Step '3/6 Tauri 打包（release + NSIS）'
    Invoke-CommandChecked -Command $pnpmCommand.Source -Arguments @('tauri', 'build') -WorkDir $script:projectRoot
    Write-Ok 'tauri build 完成'
}

# ---------------- 4. 收集产物 ----------------
Write-Step '4/6 收集产物'
if (-not (Test-Path -LiteralPath $outFull)) { New-Item -ItemType Directory -Path $outFull -Force | Out-Null }

$setupExe = $null
$nsisFiles = @(Get-ChildItem -Path $nsisGlob -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
if ($nsisFiles.Count -gt 0) {
    $setupSource = $nsisFiles[0].FullName
    $setupExe = Join-Path $outFull ("{0}_{1}_x64-setup.exe" -f $productName, $resolvedVersion)
    Copy-Item -LiteralPath $setupSource -Destination $setupExe -Force
    Write-Ok ("安装包: {0}" -f $setupExe)
}
else {
    Write-Warn "未找到 NSIS 产物（$nsisGlob），跳过安装包收集"
}

$portableExe = $null
if (Test-Path -LiteralPath $releaseExe) {
    $portableExe = $releaseExe
    Write-Ok ("便携版可执行文件: {0}" -f $releaseExe)
}
else {
    Write-Warn ("未找到 release exe（{0}），无法生成便携版" -f $releaseExe)
}

# ---------------- 5. 便携版 zip ----------------
Write-Step '5/6 便携版 zip'
$zipPath = $null
if ($null -ne $portableExe) {
    $portableDir = Join-Path $env:TEMP ("portable-{0}-{1}" -f $resolvedVersion, [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $portableDir -Force | Out-Null
    try {
        Copy-Item -LiteralPath $portableExe -Destination (Join-Path $portableDir ($productName + '.exe')) -Force
        $readme = @(
            ("{0} v{1} 便携版" -f $productName, $resolvedVersion)
            ''
            '1. 解压到任意目录（建议路径不含空格与中文以外字符，避免个别插件路径问题）；'
            '2. 双击 exe 直接运行，无需安装；'
            '3. 用户数据保存在 %APPDATA%\<应用标识>，与安装版共用；卸载安装版不影响数据；'
            '4. 本版本没有代码签名，Windows 可能提示「未知发布者」：点「更多信息 → 仍要运行」；'
            '5. 完整说明见交付包 docs/用户手册.md。'
        ) -join [Environment]::NewLine
        [System.IO.File]::WriteAllText((Join-Path $portableDir '使用说明.txt'), $readme, (New-Object System.Text.UTF8Encoding($true)))
        $zipPath = Join-Path $outFull ("{0}_{1}_x64-portable.zip" -f $productName, $resolvedVersion)
        if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
        Compress-Archive -Path (Join-Path $portableDir '*') -DestinationPath $zipPath -CompressionLevel Optimal
        Write-Ok ("便携版: {0}" -f $zipPath)
    }
    finally {
        Remove-Item -LiteralPath $portableDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
else {
    Write-Warn '没有 release exe，跳过便携版'
}

# ---------------- 6. 校验和 ----------------
Write-Step '6/6 校验和'
$artifacts = @(Get-ChildItem -Path $outFull -File -Filter '*_x64-*' -ErrorAction SilentlyContinue)
if ($artifacts.Count -eq 0) {
    Write-Warn '没有产物可校验'
}
else {
    $lines = New-Object System.Collections.Generic.List[string]
    foreach ($file in $artifacts) {
        $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        $sizeMb = [math]::Round($file.Length / 1MB, 2)
        $lines.Add(("{0}  {1}  ({2} MB)" -f $hash, $file.Name, $sizeMb))
        Write-Ok ("{0}  {1} MB" -f $file.Name, $sizeMb)
    }
    $sumsPath = Join-Path $outFull 'SHA256SUMS.txt'
    Set-Content -LiteralPath $sumsPath -Value ($lines -join [Environment]::NewLine) -Encoding UTF8
    Write-Ok ("校验和: {0}" -f $sumsPath)
}

Write-Host ''
Write-Host '打包结束。交付前检查：' -ForegroundColor Cyan
Write-Host '  - 在干净 Win11 上安装/卸载（见 docs/集成检查表.md C 节）'
Write-Host '  - 记录 SmartScreen 提示截图（无代码签名，属预期行为）'
Write-Host '  - 把产物与 SHA256SUMS.txt 一起发给整合者'
exit 0
