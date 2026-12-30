# Bootstrap the ignored OCR runtime in a clean Windows checkout (PowerShell 7).
# Extract data only. Never run the installer or reuse its OnePage executable.
param([string]$Installer)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$tauri = Join-Path $repo 'app-skeleton/src-tauri'
$manifest = Get-Content -Raw "$tauri/runtime-manifest.json" | ConvertFrom-Json
$stage = [System.IO.Directory]::CreateTempSubdirectory('onepage-ocr-').FullName

if (-not $Installer) {
    $Installer = Join-Path $stage 'OnePage.exe'
    $url = 'https://github.com/darrenzhai-coder/OnePage/releases/download/v27.0.3/OnePage_27.0.3_x64-setup.exe'
    curl.exe --fail --silent --show-error --location --retry 3 --max-time 180 --output $Installer $url
    if ($LASTEXITCODE -ne 0) { throw 'Failed to download OnePage v27.0.3 for the OCR runtime' }
}
$expected = 'c6dd8bf26283f91410b3fd1a5ec5863181c88ed4207dfcc8a110d11726f05be5'
if ((Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash -ne $expected) {
    throw 'Unexpected SHA-256 for OnePage v27.0.3'
}

& "$env:ProgramFiles\7-Zip\7z.exe" x -y "-o$stage" $Installer '*.dll' 'tesseract.exe' 'tessdata\*'
if ($LASTEXITCODE -ne 0) { throw 'Failed to extract OCR runtime' }

# Convert NSIS install paths back to Tauri source paths. Ignore unlisted files.
foreach ($file in $manifest.files) {
    $source = $file.path -replace '^(binaries|resources)/', '' -replace '^tesseract-.*\.exe$', 'tesseract.exe'
    $target = Join-Path $tauri $file.path
    [System.IO.Directory]::CreateDirectory((Split-Path -Parent $target)) | Out-Null
    [System.IO.File]::Copy((Join-Path $stage $source), $target)
}

& "$PSScriptRoot/verify-ocr-runtime.ps1"
exit $LASTEXITCODE
