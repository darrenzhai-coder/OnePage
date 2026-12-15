#Requires -Version 5.1
<#
.SYNOPSIS
    生成性能测试用的大批量任务数据（默认 1000 条 / 跨 90 天），供 E2E-19 性能抽样使用。

.DESCRIPTION
    与 seed-demo.ps1 的区别：seed-demo 是"能看懂、能演示"的 30 条数据（10 课/2 周）；
    本脚本是"量大、形态全"的压测数据（1000 条/3 个月），用于：
      - 甘特图滚动/缩放性能（hhy）
      - 统计页聚合性能（szh：1000 条下的完成率/时长分布/逾期列表）
      - 搜索、备份体积、首次加载耗时

    产出：
      perf-data.json  结构化数据（typeTypes + tasks + counters）
      perf-data.sql   幂等 INSERT（id 前缀 perf-）
    默认只生成文件，不写库；-Apply -DbPath 需要 sqlite3.exe。

.PARAMETER Count
    任务条数，默认 1000（上限 50000，防手滑）。

.PARAMETER Days
    时间跨度天数，默认 90（以锚点日期为中心）。

.PARAMETER OutDir
    输出目录，默认 fixtures\perf（相对工程根）。

.PARAMETER Apply / DbPath
    生成后直接写库（需要 sqlite3.exe 与已存在的 sw.db）。

.PARAMETER DryRun
    只打印将要生成的统计，不写文件。

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/gen-perf-data.ps1 -DryRun

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/gen-perf-data.ps1 -Count 1000 -Days 90
#>
[CmdletBinding()]
param(
    [int]$Count = 1000,
    [int]$Days = 90,
    [string]$AnchorDate,
    [string]$OutDir = 'fixtures\perf',
    [switch]$Apply,
    [string]$DbPath,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:projectRoot = Split-Path -Parent $PSScriptRoot
$invariant = [System.Globalization.CultureInfo]::InvariantCulture

if ($Count -lt 1 -or $Count -gt 50000) { throw "Count 需在 1~50000 之间，当前 $Count" }
if ($Days -lt 7 -or $Days -gt 3650) { throw "Days 需在 7~3650 之间，当前 $Days" }

function ConvertTo-IsoDate { param([datetime]$Date) return $Date.ToString('yyyy-MM-dd', $invariant) }
function ConvertFrom-IsoDate { param([string]$Date) return [datetime]::ParseExact($Date, 'yyyy-MM-dd', $invariant) }
function Add-Days { param([string]$Date, [int]$Offset) return ConvertTo-IsoDate ((ConvertFrom-IsoDate $Date).AddDays($Offset)) }
function Get-WeekStart {
    param([string]$Date)
    $day = ConvertFrom-IsoDate $Date
    return ConvertTo-IsoDate $day.AddDays(-((([int]$day.DayOfWeek + 6) % 7)))
}
function SqlText {
    param($Value)
    if ($null -eq $Value) { return 'NULL' }
    return "'" + ([string]$Value).Replace("'", "''") + "'"
}
function SqlNumber {
    param($Value)
    if ($null -eq $Value) { return 'NULL' }
    return ([string]::Format($invariant, '{0}', $Value))
}

$today = ConvertTo-IsoDate ([datetime]::Today)
if ($AnchorDate) {
    if ($AnchorDate -notmatch '^\d{4}-\d{2}-\d{2}$') { throw "AnchorDate 必须是 YYYY-MM-DD：$AnchorDate" }
    $today = $AnchorDate
}

$types = @(
    @{ id = 'type-course';   name = '课程作业';     color = '#4b5563'; coefficient = 1.0 }
    @{ id = 'type-exam';     name = '考试复习';     color = '#dc2626'; coefficient = 1.2 }
    @{ id = 'type-project';  name = '项目 / 竞赛';  color = '#2563eb'; coefficient = 1.1 }
    @{ id = 'type-reading';  name = '阅读 / 语言';  color = '#16a34a'; coefficient = 1.0 }
    @{ id = 'type-club';     name = '社团 / 活动';  color = '#d97706'; coefficient = 0.9 }
    @{ id = 'type-personal'; name = '个人事务';     color = '#7c3aed'; coefficient = 0.8 }
)
$directions = @('baoyan', 'kaoyan', 'employment', 'abroad', 'exploration', 'personal')
$weekStart = Get-WeekStart $today
$semesterId = 'perf-semester'

# 用固定种子保证可复现（.NET Random 同种子同序列）
$random = New-Object System.Random 20250307
$tasks = New-Object System.Collections.Generic.List[object]

for ($index = 1; $index -le $Count; $index++) {
    $type = $types[$index % $types.Length]
    $dueOffset = -[int][Math]::Floor($Days / 2) + ($index % $Days)
    $dueDate = Add-Days $weekStart $dueOffset
    $isPast = (ConvertFrom-IsoDate $dueDate) -lt (ConvertFrom-IsoDate $today)

    # 状态分布：过去 70% 完成、10% 逾期未完成、20% 进行中；未来全部未开始
    $roll = $random.Next(100)
    if ($isPast) {
        if ($roll -lt 70) { $status = 'done' } elseif ($roll -lt 80) { $status = 'in-progress' } else { $status = 'not-started' }
    }
    else {
        if ($roll -lt 10) { $status = 'in-progress' } else { $status = 'not-started' }
    }

    # 计划时长：85% 有值（30~600 分钟，取 15 的倍数）；15% 留空以覆盖"估算"路径
    $planMinutes = $null
    if ($random.Next(100) -lt 85) { $planMinutes = ($random.Next(2, 41) * 15) }

    # 方向：80% 标注，20% 留空以覆盖"未标注"路径
    $direction = $null
    if ($random.Next(100) -lt 80) { $direction = $directions[$random.Next($directions.Length)] }

    $weight = 1.0
    $weightRoll = $random.Next(5)
    if ($weightRoll -eq 1) { $weight = 0.5 } elseif ($weightRoll -eq 4) { $weight = 1.5 }

    $createdDate = Add-Days $dueDate (-($random.Next(3, 30)))

    $tasks.Add([pscustomobject]@{
        id             = ('perf-{0:d5}' -f $index)
        title          = ('压测任务 {0:d4} · {1}' -f $index, $type.name)
        form           = 'deadline'
        dueDate        = $dueDate
        planMinutes    = $planMinutes
        durationSource = $(if ($null -eq $planMinutes) { $null } else { 'manual' })
        typeId         = $type.id
        direction      = $direction
        investment     = $null
        weight         = [double]$weight
        status         = $status
        priority       = $(if ($status -ne 'done' -and $isPast) { 'high' } else { 'medium' })
        progress       = $(if ($status -eq 'done') { 100 } elseif ($status -eq 'in-progress') { 40 } else { 0 })
        createdAt      = $createdDate + 'T09:00:00'
        updatedAt      = $createdDate + 'T09:30:00'
        semesterId     = $semesterId
    })
}

$counters = New-Object System.Collections.Generic.List[object]
for ($offset = 29; $offset -ge 0; $offset--) {
    $date = Add-Days $today (-$offset)
    $counters.Add([pscustomobject]@{
        date      = $date
        sessionId = "perf-$date"
        featureId = 'task'
        eventType = 'create'
        count     = $random.Next(1, 20)
    })
}

$doneCount = @($tasks | Where-Object { $_.status -eq 'done' }).Count
$overdueCount = @($tasks | Where-Object {
        $null -ne $_.dueDate -and $_.status -ne 'done' -and (ConvertFrom-IsoDate $_.dueDate) -lt (ConvertFrom-IsoDate $today)
    }).Count
$withMinutes = @($tasks | Where-Object { $null -ne $_.planMinutes }).Count
$withDirection = @($tasks | Where-Object { $null -ne $_.direction }).Count
$spanStart = ($tasks | ForEach-Object { $_.dueDate } | Sort-Object | Select-Object -First 1)
$spanEnd = ($tasks | ForEach-Object { $_.dueDate } | Sort-Object | Select-Object -Last 1)

Write-Host ''
Write-Host '=== 性能压测数据生成 ===' -ForegroundColor Cyan
Write-Host ("锚点: {0}；跨度: {1} 天（{2} ~ {3}）" -f $today, $Days, $spanStart, $spanEnd)
Write-Host ("任务: {0} 条（完成 {1} / 当前逾期 {2}）" -f $tasks.Count, $doneCount, $overdueCount)
Write-Host ("计划时长已填: {0} 条（{1:p0}）；方向已标注: {2} 条（{3:p0}）" -f $withMinutes, ($withMinutes / [double]$Count), $withDirection, ($withDirection / [double]$Count))
Write-Host ("类型: {0} 个；本地计数: {1} 行（30 天）" -f $types.Count, $counters.Count)

$data = [pscustomobject]@{
    generator = 'scripts/gen-perf-data.ps1'
    version   = '1.0a.1'
    generatedAt = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
    anchorDate = $today
    count      = $Count
    days       = $Days
    taskTypes  = ($types | ForEach-Object { [pscustomobject]@{ id = $_.id; name = $_.name; color = $_.color; typeCoefficient = $_.coefficient } })
    tasks      = $tasks
    counters   = $counters
}

if ($DryRun) {
    Write-Host ''
    Write-Host '[DryRun] 未写入任何文件。' -ForegroundColor Yellow
    exit 0
}

$json = $data | ConvertTo-Json -Depth 8
$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('-- 性能压测数据（由 scripts/gen-perf-data.ps1 生成，勿手改）')
[void]$sb.AppendLine('-- 幂等：id 前缀 perf-；清理：DELETE FROM tasks WHERE id LIKE ''perf-%'';')
[void]$sb.AppendLine('BEGIN TRANSACTION;')
[void]$sb.AppendLine(('INSERT OR REPLACE INTO semesters (id, name, academic_year, sem_index, start_date, end_date, total_weeks, status) VALUES ({0}, {1}, {2}, {3}, {4}, {5}, {6}, {7});' -f `
            (SqlText $semesterId), (SqlText '压测学期'), (SqlText '2024-2025'), '2', `
            (SqlText (Add-Days $weekStart -56)), (SqlText (Add-Days $weekStart 55)), '16', (SqlText 'active')))
foreach ($type in $types) {
    [void]$sb.AppendLine(('INSERT OR REPLACE INTO task_types (id, name, color, direction, investment, type_coefficient) VALUES ({0}, {1}, {2}, {3}, {4}, {5});' -f `
                (SqlText $type.id), (SqlText $type.name), (SqlText $type.color), 'NULL', 'NULL', (SqlNumber $type.coefficient)))
}
foreach ($task in $tasks) {
    [void]$sb.AppendLine(('INSERT OR REPLACE INTO tasks (id, title, form, due_date, plan_minutes, duration_source, type_id, direction, investment, weight, status, priority, progress, created_at, updated_at, semester_id) VALUES ({0}, {1}, {2}, {3}, {4}, {5}, {6}, {7}, {8}, {9}, {10}, {11}, {12}, {13}, {14}, {15});' -f `
                (SqlText $task.id), (SqlText $task.title), (SqlText $task.form), (SqlText $task.dueDate), `
                (SqlNumber $task.planMinutes), (SqlText $task.durationSource), (SqlText $task.typeId), `
                (SqlText $task.direction), (SqlText $task.investment), (SqlNumber $task.weight), `
                (SqlText $task.status), (SqlText $task.priority), (SqlNumber $task.progress), `
                (SqlText $task.createdAt), (SqlText $task.updatedAt), (SqlText $task.semesterId)))
}
foreach ($counter in $counters) {
    [void]$sb.AppendLine(('INSERT OR REPLACE INTO local_counters (date, session_id, feature_id, event_type, count) VALUES ({0}, {1}, {2}, {3}, {4});' -f `
                (SqlText $counter.date), (SqlText $counter.sessionId), (SqlText $counter.featureId), `
                (SqlText $counter.eventType), (SqlNumber $counter.count)))
}
[void]$sb.AppendLine('COMMIT;')

if (-not [System.IO.Path]::IsPathRooted($OutDir)) { $OutDir = Join-Path $script:projectRoot $OutDir }
if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }

$jsonPath = Join-Path $OutDir 'perf-data.json'
$sqlPath = Join-Path $OutDir 'perf-data.sql'
$encoding = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($jsonPath, $json, $encoding)
[System.IO.File]::WriteAllText($sqlPath, $sb.ToString(), $encoding)

$jsonMb = [math]::Round((Get-Item -LiteralPath $jsonPath).Length / 1MB, 2)
$sqlMb = [math]::Round((Get-Item -LiteralPath $sqlPath).Length / 1MB, 2)
Write-Host ''
Write-Host ("已生成: {0}（{1} MB）" -f $jsonPath, $jsonMb) -ForegroundColor Green
Write-Host ("已生成: {0}（{1} MB）" -f $sqlPath, $sqlMb) -ForegroundColor Green

# 回读校验
$check = Get-Content -LiteralPath $jsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($check.tasks.Count -ne $Count) { throw "回读校验失败：期望 $Count 条，实际 $($check.tasks.Count) 条" }
Write-Host '回读校验通过（条数一致）。'

if ($Apply) {
    if (-not $DbPath) { throw '-Apply 需要 -DbPath <sw.db>' }
    $dbFull = [System.IO.Path]::GetFullPath($DbPath)
    if (-not (Test-Path -LiteralPath $dbFull)) { throw "数据库不存在：$dbFull" }
    $sqlite = Get-Command sqlite3 -ErrorAction SilentlyContinue
    if ($null -eq $sqlite) {
        Write-Host '未找到 sqlite3.exe，未写库；请用 DB Browser 导入 perf-data.sql，或交给数据层的 seed。' -ForegroundColor Yellow
        exit 2
    }
    & $sqlite.Source $dbFull ".read `"$sqlPath`""
    if ($LASTEXITCODE -ne 0) { throw "sqlite3 执行失败（退出码 $LASTEXITCODE）" }
    $verify = & $sqlite.Source $dbFull "SELECT COUNT(*) FROM tasks WHERE id LIKE 'perf-%';"
    Write-Host ("写库完成，压测任务 {0} 条。" -f $verify) -ForegroundColor Green
}

Write-Host ''
Write-Host '用途：甘特滚动/缩放（hhy）、统计页 1000 条聚合（szh）、搜索与备份体积（zfk）。' -ForegroundColor Cyan
exit 0
