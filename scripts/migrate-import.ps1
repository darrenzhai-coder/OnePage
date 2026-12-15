# migrate-import.ps1 —— 在目标机器上恢复「换机迁移包」
#
# 做的事（顺序固定）：
#   1. 应用必须在关闭状态（否则拒绝，避免覆盖正在使用的库）
#   2. 解压迁移包 → 校验 manifest 里的 dbSha256
#   3. 把目标机器现有数据目录整体复制到 <DataDir>.pre-migrate-<stamp>（不删除）
#   4. 放置新的 sw.db，并删掉旧的 -wal / -shm（新库是 checkpoint 后的单文件）
#   5. 用 db-tool.py verify 比对 sha256 与每表行数
#
# 失败路径：任一步失败都保留备份并报错；不会出现「旧库没了、新库也没进去」。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/migrate-import.ps1 -ZipPath .\OnePage-Migration-20261123-190000.zip
#   powershell -ExecutionPolicy Bypass -File scripts/migrate-import.ps1 -ZipPath ... -DataDir D:\OnePageData

param(
    [Parameter(Mandatory = $true)][string]$ZipPath,
    [string]$DataDir = (Join-Path $env:APPDATA 'com.team.studentworkbench')
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$ZipPath = (Resolve-Path $ZipPath).Path

$running = Get-Process -Name student-workbench -ErrorAction SilentlyContinue
if ($running) { throw '应用正在运行：请先退出应用再导入迁移包' }

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) { throw '未找到 python，无法执行 db-tool.py' }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$work = Join-Path $env:TEMP ("onepage-import-{0}" -f $stamp)
New-Item -ItemType Directory -Path $work -Force | Out-Null

try {
    Write-Host '== 1/5 解压并校验' -ForegroundColor Cyan
    Expand-Archive -LiteralPath $ZipPath -DestinationPath $work -Force
    $manifestPath = Join-Path $work 'manifest.json'
    $newDb = Join-Path $work 'sw.db'
    if (-not (Test-Path $manifestPath)) { throw '迁移包缺少 manifest.json' }
    if (-not (Test-Path $newDb)) { throw '迁移包缺少 sw.db' }

    $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $verify = & $python.Source (Join-Path $PSScriptRoot 'db-tool.py') verify $newDb $manifestPath
    if ($LASTEXITCODE -ne 0) {
        Write-Host $verify
        throw '迁移包自校验失败（sha256 或行数不一致），已中止'
    }
    Write-Host ('    schema v{0}；sha256 与行数校验通过' -f $manifest.schemaVersion) -ForegroundColor Green

    Write-Host '== 2/5 备份目标机器现有数据目录' -ForegroundColor Cyan
    if (Test-Path $DataDir) {
        $pre = $DataDir + '.pre-migrate-' + $stamp
        Copy-Item -LiteralPath $DataDir -Destination $pre -Recurse -Force
        Write-Host ("   已备份到: {0}" -f $pre)
    } else {
        New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
        Write-Host '   目标机器没有旧数据，直接新建'
    }

    Write-Host '== 3/5 放置新库' -ForegroundColor Cyan
    foreach ($suffix in @('-wal', '-shm')) {
        $side = $DataDir + '\sw.db' + $suffix
        if (Test-Path $side) { Remove-Item -LiteralPath $side -Force }
    }
    Copy-Item -LiteralPath $newDb -Destination (Join-Path $DataDir 'sw.db') -Force

    Write-Host '== 4/5 校验落盘结果' -ForegroundColor Cyan
    $final = & $python.Source (Join-Path $PSScriptRoot 'db-tool.py') verify (Join-Path $DataDir 'sw.db') $manifestPath
    if ($LASTEXITCODE -ne 0) {
        Write-Host $final
        throw '落盘后校验失败：请用上面备份的 .pre-migrate-* 目录恢复'
    }

    Write-Host '== 5/5 完成' -ForegroundColor Cyan
    Write-Host ('   数据目录: {0}' -f $DataDir) -ForegroundColor Green
    Write-Host '   下一步：启动应用，检查任务数/课表/统计是否与源机器一致。'
    Write-Host '   注意：AI API Key 不在迁移包里，需在设置里重新填写。'
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}