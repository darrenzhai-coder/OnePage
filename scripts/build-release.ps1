#requires -Version 5
# OnePage release build guard (BUG-013 build-time defense, position 1).
# Only supported release build entry: force tauri CLI (runs vite build + embeds dist assets into exe).
# Root cause (binary-verified): bare `cargo build --release` exe embeds 0/N frontend assets,
# falls back to build.devUrl (localhost:1420) at runtime -> white screen without dev server.
# This guard blocks bare-build leakage and verifies the product embeds current dist asset fingerprints.
#
# R3: the formal product MUST ship with withGlobalTauri=false. When -WithTestHooks is set,
# this script temporarily flips it to true, builds a SEPARATE product named
# student-workbench-testhooks.exe, prints its sha256, then restores the config file.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1 -WithTestHooks
param([switch]$PassThru, [switch]$WithTestHooks, [switch]$Bundle)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$appDir = Join-Path $root 'app-skeleton'
$distAssets = Join-Path $appDir 'dist\assets'
$confPath = Join-Path $appDir 'src-tauri\tauri.conf.json'
$releaseDir = Join-Path $appDir 'src-tauri\target\release'
# 交付物统一落 release-out/：tauri 每次构建都覆盖 target/release/student-workbench.exe，
# 若 testhooks 直接在 target 内改名，会把正式产物吞掉（本轮实测发生一次）。
$outDir = Join-Path $root 'release-out'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$exeName = if ($WithTestHooks) { 'student-workbench-testhooks.exe' } else { 'student-workbench.exe' }
$exe = Join-Path $outDir $exeName
$rawConfig = [System.IO.File]::ReadAllText($confPath)

function Test-Product($exePath) {
    if (-not (Test-Path $exePath)) { throw "product missing: $exePath" }
    $bytes = [System.IO.File]::ReadAllBytes($exePath)
    $text = [System.Text.Encoding]::ASCII.GetString($bytes)
    $assetNames = Get-ChildItem $distAssets -File | ForEach-Object { $_.Name }
    if (-not $assetNames) { throw "dist/assets empty: vite build produced no assets, build chain broken" }
    $missing = @()
    foreach ($name in $assetNames) {
        $stem = $name -replace '\.[^.]+$', ''
        if ($text.IndexOf($stem) -lt 0) { $missing += $name }
    }
    if ($missing.Count -gt 0) {
        throw ("BUILD_UNSAFE: product misses {0}/{1} current dist assets (e.g. {2}). Suspected bare cargo build; rejected." -f $missing.Count, $assetNames.Count, $missing[0])
    }
    Write-Host ("[build-guard] embed check passed: {0}/{1} dist assets located in product" -f ($assetNames.Count - $missing.Count), $assetNames.Count) -ForegroundColor Green
    $size = $bytes.Length
    $hash = (Get-FileHash $exePath -Algorithm SHA256).Hash
    return @{ Path = $exePath; Size = $size; Sha256 = $hash }
}

Write-Host "[build-guard] OnePage release build guard" -ForegroundColor Cyan
if ($WithTestHooks) {
    Write-Host "[build-guard] TESTHOOKS build: withGlobalTauri=true (temporary), output $exeName" -ForegroundColor Yellow
    [System.IO.File]::WriteAllText($confPath, ($rawConfig -replace '"withGlobalTauri"\s*:\s*(true|false)', '"withGlobalTauri": true'))
} else {
    if ($rawConfig -match '"withGlobalTauri"\s*:\s*true') {
        throw "withGlobalTauri must be false for the formal product (R3). Use -WithTestHooks for test builds."
    }
    Write-Host "[build-guard] formal build: withGlobalTauri=false" -ForegroundColor Green
}

Push-Location $appDir
try {
    if ($Bundle) {
        & ".\node_modules\.bin\tauri.cmd" build
    } else {
        & ".\node_modules\.bin\tauri.cmd" build --no-bundle
    }
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed, exit=$LASTEXITCODE" }
    if ($WithTestHooks) {
        if (Test-Path $exe) { Remove-Item $exe -Force }
        Move-Item (Join-Path $releaseDir 'student-workbench.exe') $exe
    } else {
        Copy-Item (Join-Path $releaseDir 'student-workbench.exe') $exe -Force
    }
} finally {
    Pop-Location
    # Always restore the config file, even when the build fails.
    [System.IO.File]::WriteAllText($confPath, $rawConfig)
}

$info = Test-Product $exe
# The marker is written by build.rs on every release-profile compile (tauri CLI included),
# so it can only be cleared after the embed finger-print check proves the product is sound.
Remove-Item (Join-Path $releaseDir 'BUILD_UNSAFE') -ErrorAction SilentlyContinue
Write-Host "[build-guard] exe: $($info.Path)"
Write-Host "[build-guard] size: $($info.Size) bytes"
Write-Host "[build-guard] sha256: $($info.Sha256)"

$bundleInfo = $null
if ($Bundle -and -not $WithTestHooks) {
    $nsisDir = Join-Path $releaseDir 'bundle\nsis'
    $setup = Get-ChildItem $nsisDir -Filter '*.exe' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $setup) { throw "bundle requested but no NSIS installer found in $nsisDir" }
    Copy-Item $setup.FullName (Join-Path $outDir $setup.Name) -Force
    $bundleInfo = @{
        Path   = (Join-Path $outDir $setup.Name)
        Size   = $setup.Length
        Sha256 = (Get-FileHash $setup.FullName -Algorithm SHA256).Hash
    }
    Write-Host "[build-guard] installer: $($bundleInfo.Path)"
    Write-Host "[build-guard] installer size: $($bundleInfo.Size) bytes"
    Write-Host "[build-guard] installer sha256: $($bundleInfo.Sha256)"
}
if ($PassThru) {
    if ($bundleInfo) { return @{ Exe = $info; Installer = $bundleInfo } }
    return $info
}
