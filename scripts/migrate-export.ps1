# migrate-export.ps1 —— 把当前用户数据导出成「换机迁移包」（zip）
#
# 与「应用内 JSON 导出」的区别：
#   - 这是**文件级**迁移：sw.db 单文件（先 checkpoint 合并 WAL）+ manifest（sha256/行数）；
#   - 适合整机迁移/演示机预置，不依赖应用 UI；
#   - 不会携带 AI Key（Key 在 Windows 凭据管理器，不随库迁移）。
#
# 安全：应用运行时拒绝执行（WAL 可能含未落盘数据）；只读取 DataDir，不删除任何文件。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/migrate-export.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/migrate-export.ps1 -OutDir release-out\migration

param(
    [string]$OutDir = 'release-out\migration',
    [string]$DataDir = (Join-Path $env:APPDATA 'com.team.studentworkbench'),
    [switch]$AllowRunning
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
if (-not [System.IO.Path]::IsPathRooted($OutDir)) { $OutDir = Join-Path $projectRoot $OutDir }

$db = Join-Path $DataDir 'sw.db'
if (-not (Test-Path $db)) { throw "找不到数据库：$db（先启动一次应用让迁移建库）" }

$running = Get-Process -Name student-workbench -ErrorAction SilentlyContinue
if ($running -and -not $AllowRunning) {
    throw '应用正在运行：请先退出应用再导出（运行中 WAL 可能含未落盘数据）'
}

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) { throw '未找到 python，无法执行 db-tool.py' }

Write-Host '== 1/4 checkpoint（合并 WAL）' -ForegroundColor Cyan
& $python.Source (Join-Path $PSScriptRoot 'db-tool.py') checkpoint $db
if ($LASTEXITCODE -ne 0) { throw 'checkpoint 失败' }

Write-Host '== 2/4 复制数据库并计算指纹' -ForegroundColor Cyan
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$work = Join-Path $env:TEMP ("onepage-migrate-{0}" -f $stamp)
New-Item -ItemType Directory -Path $work -Force | Out-Null
try {
    $copy = Join-Path $work 'sw.db'
    Copy-Item -LiteralPath $db -Destination $copy -Force
    $sha = (& $python.Source (Join-Path $PSScriptRoot 'db-tool.py') sha256 $copy | ConvertFrom-Json).sha256
    if (-not $sha) { throw '计算 sha256 失败' }

    $infoRaw = & $python.Source (Join-Path $PSScriptRoot 'db-tool.py') info $copy
    if ($LASTEXITCODE -ne 0) { throw '读取库信息失败' }
    $info = $infoRaw | ConvertFrom-Json

    $manifest = [ordered]@{
        format       = 'onepage-migration'
        version      = 1
        exportedAt   = (Get-Date).ToString('o')
        sourceMachine = $env:COMPUTERNAME
        sourceUser   = $env:USERNAME
        schemaVersion = $info.schemaVersion
        rowCounts    = $info.rowCounts
        dbSha256     = $sha
        dbBytes      = (Get-Item $copy).Length
    }
    $manifestPath = Join-Path $work 'manifest.json'
    $manifestJson = $manifest | ConvertTo-Json -Depth 6
    [System.IO.File]::WriteAllText($manifestPath, $manifestJson, (New-Object System.Text.UTF8Encoding($false)))

    Write-Host ('    schema v{0}；行数: tasks={1} courses={2} semesters={3}' -f `
            $info.schemaVersion, $info.rowCounts.tasks, $info.rowCounts.courses, $info.rowCounts.semesters)

    Write-Host '== 3/4 打包' -ForegroundColor Cyan
    if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
    $zip = Join-Path $OutDir ("OnePage-Migration-{0}.zip" -f $stamp)
    if (Test-Path $zip) { Remove-Item -LiteralPath $zip -Force }
    Compress-Archive -Path (Join-Path $work '*') -DestinationPath $zip -CompressionLevel Optimal
    $zipSha = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLowerInvariant()

    Write-Host '== 4/4 完成' -ForegroundColor Cyan
    Write-Host ("   迁移包: {0}" -f $zip) -ForegroundColor Green
    Write-Host ("   zip sha256: {0}" -f $zipSha)
    Write-Host ("   库 sha256 : {0}" -f $sha)
    Write-Host ''
    Write-Host '提示：AI API Key 在 Windows 凭据管理器，不随迁移包携带；到新机器需重填。'
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}