# verify-ocr-runtime.ps1 — OCR 运行时完整性校验
# 判定：app-skeleton/src-tauri/runtime-manifest.json 中每个文件存在且 SHA256 匹配。
# 退出码：0 = 全部匹配；1 = 有缺失或不匹配（明细见输出）。
# 用法：
#   开发机：powershell -ExecutionPolicy Bypass -File scripts/verify-ocr-runtime.ps1
#   安装后：powershell -ExecutionPolicy Bypass -File scripts/verify-ocr-runtime.ps1 -Root "<安装目录>"
# -Root 模式下按 NSIS 安装布局映射：
#   binaries/*.dll                        → <Root>/*.dll
#   binaries/tesseract-x86_64-*.exe       → <Root>/tesseract.exe（externalBin 去三联后缀）
#   resources/tessdata/**                 → <Root>/tessdata/**
param([string]$Root)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$manifestPath = Join-Path $repoRoot 'app-skeleton\src-tauri\runtime-manifest.json'

if (-not (Test-Path $manifestPath)) {
    Write-Host "FAIL manifest not found: $manifestPath"
    exit 1
}

$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
if ($Root) {
    $baseDir = $Root
} else {
    $baseDir = Join-Path $repoRoot 'app-skeleton\src-tauri'
}

function Resolve-InstallPath($rel) {
    # 仅 -Root 模式做布局映射；开发机模式原样
    if (-not $Root) { return ($rel -replace '/', '\') }
    $r = $rel -replace '/', '\'
    if ($r -like 'resources\tessdata\*') { return ('tessdata\' + $r.Substring('resources\tessdata\'.Length)) }
    if ($r -like 'binaries\tesseract-*.exe') { return 'tesseract.exe' }
    if ($r -like 'binaries\*.dll') { return $r.Substring('binaries\'.Length) }
    return $r
}

$missing = 0
$mismatched = 0
$ok = 0

foreach ($f in $manifest.files) {
    $full = Join-Path $baseDir (Resolve-InstallPath $f.path)
    if (-not (Test-Path $full)) {
        Write-Host "MISSING  $($f.path)"
        $missing++
        continue
    }
    $actual = (Get-FileHash $full -Algorithm SHA256).Hash.ToLower()
    if ($actual -ne $f.sha256) {
        Write-Host "MISMATCH $($f.path)  expected=$($f.sha256)  actual=$actual"
        $mismatched++
        continue
    }
    $ok++
}

$total = $manifest.files.Count
Write-Host ""
Write-Host "OCR runtime verification"
Write-Host "  manifest generated_at : $($manifest.generated_at)"
Write-Host "  files                 : $total"
Write-Host "  ok                    : $ok"
Write-Host "  missing               : $missing"
Write-Host "  mismatched            : $mismatched"

if ($missing -eq 0 -and $mismatched -eq 0) {
    Write-Host "RESULT: PASS ($ok/$total files verified)"
    exit 0
} else {
    Write-Host "RESULT: FAIL ($($missing + $mismatched)/$total files bad)"
    exit 1
}
