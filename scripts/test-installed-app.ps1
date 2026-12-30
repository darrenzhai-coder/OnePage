# For disposable Windows runners only. Never install over a user's copy.
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'A fresh GitHub-hosted runner is required'
}
$dest = Join-Path $env:RUNNER_TEMP 'OnePageInstalled'
if ((Test-Path $dest) -or (Test-Path "$env:APPDATA\com.team.studentworkbench") -or
    (Test-Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OnePage')) {
    throw 'Expected a clean OnePage profile and install directory'
}

$setup = Start-Process -FilePath $Installer -ArgumentList "/S /D=$dest" -WindowStyle Hidden -PassThru
if (-not $setup.WaitForExit(120000)) { throw 'NSIS installation timed out' }
if ($setup.ExitCode -ne 0) { throw "NSIS exited with $($setup.ExitCode)" }
$app = Get-Item -LiteralPath "$dest\student-workbench.exe"
Write-Host "Installed $($app.Name) $($app.VersionInfo.FileVersion) with NSIS"
& "$PSScriptRoot/verify-ocr-runtime.ps1" -Root $dest
if ($LASTEXITCODE) { throw 'Installed OCR files do not match the manifest' }
$langs = & "$dest\tesseract.exe" --tessdata-dir "$dest\tessdata" --list-langs
$langs | Write-Host
if ($LASTEXITCODE -or $langs -notcontains 'eng' -or $langs -notcontains 'chi_sim') {
    throw 'Installed Tesseract could not load the language list'
}

# Use only the WebView2 runtime shipped with Windows. No separate browser download.
$test = Join-Path $env:RUNNER_TEMP 'onepage-ui'
npm install --prefix $test --ignore-scripts --no-audit --no-fund playwright-core@1.56.1
if ($LASTEXITCODE) { throw 'Playwright setup failed' }
Copy-Item "$PSScriptRoot/installed-app.cjs" $test
node "$test/installed-app.cjs" $app.FullName
exit $LASTEXITCODE
