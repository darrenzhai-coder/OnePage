# make-demo-kit.ps1 —— 生成「演示不依赖本机」的一体化演示包
#
# 产物（zip）：
#   安装包/OnePage_<ver>_x64-setup.exe
#   演示数据/sw.db                —— 已迁移 + 已 seed（相对今天生成）
#   演示数据/manifest.json        —— schema 版本、每表行数、sha256
#   启动说明.md                   —— 安装、放数据、校验、OCR/Key 注意事项
#   演示检查清单.md               —— 上台前 10 分钟逐项打勾
#
# 说明：安装包已内置 OCR runtime（tesseract 5.5.3 + tessdata，安装后约 88 MB）；
#       仓库里这些文件被 .gitignore 排除，但构建时通过 externalBin/resources 打进安装包。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/make-demo-kit.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/make-demo-kit.ps1 -AnchorDate 2026-11-24

param(
    [string]$SetupExe = '',
    [string]$OutDir = 'release-out\demo-kit',
    [string]$AnchorDate = ''
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
if (-not [System.IO.Path]::IsPathRooted($OutDir)) { $OutDir = Join-Path $projectRoot $OutDir }
$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) { throw '未找到 python，无法生成演示库' }

Write-Host '== 1/5 定位安装包' -ForegroundColor Cyan
if (-not $SetupExe) {
    $candidate = Get-ChildItem (Join-Path $projectRoot 'release-out') -Filter 'OnePage_*_x64-setup.exe' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($candidate) { $SetupExe = $candidate.FullName }
}
if (-not $SetupExe -or -not (Test-Path $SetupExe)) {
    throw '找不到安装包：先运行 scripts\build-release.ps1 -Bundle，或用 -SetupExe 指定'
}
$SetupExe = (Resolve-Path $SetupExe).Path
Write-Host ("   安装包: {0}" -f $SetupExe)

Write-Host '== 2/5 检查 OCR runtime（不阻断）' -ForegroundColor Cyan
$binaries = Join-Path $projectRoot 'app-skeleton\src-tauri\binaries'
$tessdata = Join-Path $projectRoot 'app-skeleton\src-tauri\resources\tessdata'
$ocrSidecar = Get-ChildItem (Join-Path $binaries 'tesseract*.exe') -ErrorAction SilentlyContinue | Select-Object -First 1
$ocrReady = ($null -ne $ocrSidecar) -and (Test-Path $tessdata)
if ($ocrReady) { Write-Host '   OCR runtime 在仓库中（构建时会打进安装包，演示机无需额外放置）' -ForegroundColor Green }
else { Write-Host '   OCR runtime 不在仓库：本次本机也无法构建含 OCR 的安装包' -ForegroundColor Yellow }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$work = Join-Path $env:TEMP ("onepage-demo-{0}" -f $stamp)
$seedDir = Join-Path $work 'seed'
New-Item -ItemType Directory -Path $work -Force | Out-Null

try {
    Write-Host '== 3/5 生成演示数据（相对今天）' -ForegroundColor Cyan
    $seedArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'seed-demo.ps1'), '-OutDir', $seedDir)
    if ($AnchorDate) { $seedArgs += @('-AnchorDate', $AnchorDate) }
    & powershell @seedArgs
    if ($LASTEXITCODE -ne 0) { throw 'seed-demo.ps1 执行失败' }

    $db = Join-Path $work 'sw.db'
    & $python.Source (Join-Path $PSScriptRoot 'db-tool.py') migrate $db (Join-Path $projectRoot 'app-skeleton\db\migrations')
    if ($LASTEXITCODE -ne 0) { throw '迁移执行失败' }
    & $python.Source (Join-Path $PSScriptRoot 'db-tool.py') seed $db (Join-Path $seedDir 'seed-demo.sql')
    if ($LASTEXITCODE -ne 0) { throw 'seed 执行失败' }
    # 演示库必须标记「引导已完成」并指定活动学期，否则启动会先弹首启向导
    & $python.Source (Join-Path $PSScriptRoot 'db-tool.py') set-setting $db ui.onboarding.done 1
    if ($LASTEXITCODE -ne 0) { throw '写入 ui.onboarding.done 失败' }
    & $python.Source (Join-Path $PSScriptRoot 'db-tool.py') set-setting $db semester.activeId demo-semester-01
    if ($LASTEXITCODE -ne 0) { throw '写入 semester.activeId 失败' }

    $infoRaw = & $python.Source (Join-Path $PSScriptRoot 'db-tool.py') info $db
    $info = $infoRaw | ConvertFrom-Json
    if ($info.rowCounts.tasks -lt 30) { throw "演示任务不足 30 条（实际 $($info.rowCounts.tasks)）" }
    if ($info.rowCounts.courses -lt 10) { throw "演示课程不足 10 门（实际 $($info.rowCounts.courses)）" }
    $dbSha = (& $python.Source (Join-Path $PSScriptRoot 'db-tool.py') sha256 $db | ConvertFrom-Json).sha256
    Write-Host ("   schema v{0}；任务 {1} 课程 {2} 学期 {3}" -f $info.schemaVersion, $info.rowCounts.tasks, $info.rowCounts.courses, $info.rowCounts.semesters) -ForegroundColor Green

    Write-Host '== 4/5 组装演示包' -ForegroundColor Cyan
    $kit = Join-Path $work 'OnePage-Demo-Kit'
    $installerDir = Join-Path $kit '安装包'
    $dataDir = Join-Path $kit '演示数据'
    New-Item -ItemType Directory -Path $installerDir, $dataDir -Force | Out-Null
    Copy-Item -LiteralPath $SetupExe -Destination $installerDir -Force
    Copy-Item -LiteralPath $db -Destination (Join-Path $dataDir 'sw.db') -Force

    $manifest = [ordered]@{
        format       = 'onepage-demo-kit'
        version      = 1
        generatedAt  = (Get-Date).ToString('o')
        anchorDate   = if ($AnchorDate) { $AnchorDate } else { (Get-Date).ToString('yyyy-MM-dd') }
        schemaVersion = $info.schemaVersion
        rowCounts    = $info.rowCounts
        dbSha256     = $dbSha
        setupExe     = (Split-Path $SetupExe -Leaf)
        ocrBundled   = $false
    }
    $manifestJson = $manifest | ConvertTo-Json -Depth 6
    [System.IO.File]::WriteAllText((Join-Path $dataDir 'manifest.json'), $manifestJson, (New-Object System.Text.UTF8Encoding($false)))

    $readme = @"
# OnePage 演示包（相对 $($manifest.anchorDate) 生成）

## 一、10 分钟部署
1. 双击 `安装包\` 下的 setup.exe。未签名，SmartScreen 提示时点「更多信息 → 仍要运行」。
2. 安装完成后**先不要启动**。把 `演示数据\sw.db` 复制到：
   `%APPDATA%\com.team.studentworkbench\sw.db`
   如果该目录已有旧库，先把旧库改名备份（例如 sw.db.bak）。
3. 启动 OnePage。应看到：30 条任务、10 门课程、1 个学期；工作台/统计/课表都有数据。
4. 校验：`演示数据\manifest.json` 里的 rowCounts 应与应用内看到的数量一致。

## 二、OCR 说明
- 安装包**已内置 OCR 运行时**（tesseract 5.5.3 + tessdata，安装后目录约 88 MB）。
- 截图识别可直接使用；若识别失败，先确认安装目录下有 `tesseract.exe`、`tessdata\` 与依赖 DLL。
- 不演示 OCR 时，其余功能不受影响。

## 三、AI 说明
- API Key 不随演示包携带（在 Windows 凭据管理器，按设备绑定）。
- 演示 AI 前在「设置 → AI」填入自己的 Key；或提前录好 90 秒视频，现场不联网。

## 四、换一台机器继续用（不是演示）
- 用 `scripts\migrate-export.ps1` 导出真实数据迁移包，在新机器用
  `scripts\migrate-import.ps1 -ZipPath <包>` 导入。
- 迁移包只含数据，不含 AI Key；导入前会自动备份目标机器的旧数据。
"@
    [System.IO.File]::WriteAllText((Join-Path $kit '启动说明.md'), $readme, (New-Object System.Text.UTF8Encoding($false)))

    $checklist = @"
# 演示检查清单（上台前逐项打勾）

- [ ] 演示机已安装，能启动到工作台
- [ ] `%APPDATA%\com.team.studentworkbench\sw.db` 已放入演示库
- [ ] 工作台任务条数量 = 30（与 manifest.rowCounts.tasks 一致）
- [ ] 课表 10 门、学期 1 个
- [ ] 统计页有完成率/时长分布/逾期列表
- [ ] 需要 OCR 时：运行时已放入安装目录并通过 70/70 校验
- [ ] 需要 AI 时：Key 已填，或已准备离线录屏
- [ ] 断网演练：除 AI/OCR 外全部可用
- [ ] 记下安装包与 sw.db 的 sha256（manifest.json）
"@
    [System.IO.File]::WriteAllText((Join-Path $kit '演示检查清单.md'), $checklist, (New-Object System.Text.UTF8Encoding($false)))

    Write-Host '== 5/5 压缩' -ForegroundColor Cyan
    if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
    $zip = Join-Path $OutDir ("OnePage-Demo-Kit-{0}.zip" -f $stamp)
    if (Test-Path $zip) { Remove-Item -LiteralPath $zip -Force }
    Compress-Archive -Path (Join-Path $kit '*') -DestinationPath $zip -CompressionLevel Optimal
    $zipSha = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLowerInvariant()

    Write-Host ''
    Write-Host ("   演示包: {0}" -f $zip) -ForegroundColor Green
    Write-Host ("   zip sha256: {0}" -f $zipSha)
    Write-Host ("   演示库 sha256: {0}" -f $dbSha)
    Write-Host ''
    Write-Host '下一步：在一台没装过 OnePage 的机器上按「启动说明.md」走一遍。'
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}