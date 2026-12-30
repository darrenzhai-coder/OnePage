using namespace System.Windows.Automation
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

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function Start-OnePage {
    $script:process = Start-Process -FilePath $app.FullName -WorkingDirectory $dest -PassThru
    for ($i = 0; $i -lt 120; $i++) {
        $process.Refresh()
        if ($process.HasExited) { throw "OnePage exited with $($process.ExitCode)" }
        if ($process.MainWindowHandle -ne 0) {
            $script:window = [AutomationElement]::FromHandle($process.MainWindowHandle)
            Write-Host "Opened $($process.MainWindowTitle)"
            return
        }
        Start-Sleep -Milliseconds 250
    }
    throw 'No main window'
}

function Find-Control([string]$name, [ControlType]$type) {
    $condition = [Condition]::TrueCondition
    if ($type) { $condition = [PropertyCondition]::new([AutomationElement]::ControlTypeProperty, $type) }
    for ($i = 0; $i -lt 45; $i++) {
        $items = $window.FindAll([TreeScope]::Descendants, $condition)
        foreach ($item in $items) {
            if ($item.Current.Name -match $name) { return $item }
        }
        Start-Sleep -Milliseconds 250
    }
    throw "Control not found: $name"
}

function Invoke-Button([string]$name) {
    $button = Find-Control $name ([ControlType]::Button)
    Write-Host "Click $($button.Current.Name)"
    $pattern = $null
    if ($button.TryGetCurrentPattern([InvokePattern]::Pattern, [ref]$pattern)) {
        $pattern.Invoke()
    } else {
        # The Help button exposes aria-expanded via the ExpandCollapse pattern.
        $button.GetCurrentPattern([ExpandCollapsePattern]::Pattern).Expand()
    }
    Start-Sleep -Milliseconds 400
}

function Set-Field([string]$name, [string]$text) {
    $edit = Find-Control $name ([ControlType]::Edit)
    $edit.GetCurrentPattern([ValuePattern]::Pattern).SetValue($text)
    Start-Sleep -Milliseconds 400
}

try {
    Start-OnePage
    Invoke-Button '开始设置'
    Set-Field '学期名称' '测试学期'
    Invoke-Button '就这样'
    Set-Field '课名|高等数学' '测试课程'
    Invoke-Button '^加入$'
    Invoke-Button '就这样'
    $null = Find-Control '测试课程作业'
    if ($env:TEST_FREE_TASK -eq 'yes') { Set-Field '自己写一条' '整理测试笔记' }
    Invoke-Button '就这样'
    Invoke-Button '完成，进入工作台'
    $message = (Find-Control '已放进|初始化失败').Current.Name
    Write-Host "First launch: $message"
    if ($message -match '初始化失败') {
        node "$PSScriptRoot/installed-app.cjs" --diagnose
        Start-Sleep -Seconds 4
        Write-Host 'Retry once on disposable profile'
        Invoke-Button '完成，进入工作台'
        Start-Sleep -Seconds 1
        node "$PSScriptRoot/installed-app.cjs" --diagnose
        throw $message
    }
    Start-Sleep -Seconds 1
    # The close button hides to tray. Stop only the process started by this test.
    $process.Kill()
    $process.WaitForExit()
    Start-OnePage
    Invoke-Button '^帮助$'
    $null = Find-Control '查看新手引导'
    node "$PSScriptRoot/installed-app.cjs"
    if ($LASTEXITCODE) { throw 'Data verification failed' }
} catch {
    if ($window -and !$process.HasExited) {
        $window.FindAll([TreeScope]::Descendants, [Condition]::TrueCondition) |
            Select-Object -Last 62 | ForEach-Object { Write-Host "$($_.Current.ControlType.ProgrammaticName) $($_.Current.Name)" }
    }
    throw
} finally {
    if ($process -and !$process.HasExited) { $process.Kill() }
}
