#Requires -Version 5.1
<#
.SYNOPSIS
    生成 v1.0a 演示数据：10 门课、6 个任务类型、30 个任务、2 周本地计数（对应任务书 D2 第 6 条）。

.DESCRIPTION
    产出两份可直接交付/复用的文件（默认写到 fixtures\generated\）：
      - seed-demo.json：结构化演示数据（可被 mock 数据源或导入工具读取）；
      - seed-demo.sql ：幂等 INSERT OR REPLACE 脚本（id 统一 demo- 前缀，可反复执行）。

    默认只生成文件，不动数据库。加 -Apply -DbPath <sw.db> 且系统里有 sqlite3.exe 时才会写库；
    没有 sqlite3.exe 时给出替代做法（交给 hhy 的 pnpm seed，或在应用内用全量 JSON 导入）。
    SQL 只出现在这个开发期脚本里，应用代码仍然只走 repository。

.PARAMETER AnchorDate
    锚点日期（默认今天）。所有日期都相对「锚点所在周的周一」生成，任何一天跑都能得到同一形态的演示数据。

.PARAMETER OutDir
    输出目录，默认 fixtures\generated（相对工程根目录）。

.PARAMETER Apply
    生成后立即写入数据库（需要 sqlite3.exe 与 -DbPath）。

.PARAMETER DbPath
    SQLite 数据库文件路径（通常是数据目录下的 sw.db）。

.PARAMETER DryRun
    只统计并打印将要生成的内容，不写任何文件。

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/seed-demo.ps1 -DryRun

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/seed-demo.ps1

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/seed-demo.ps1 -Apply -DbPath "$env:APPDATA\com.team.studentworkbench\sw.db"
#>
[CmdletBinding()]
param(
    [string]$AnchorDate,
    [string]$OutDir = 'fixtures\generated',
    [switch]$Apply,
    [string]$DbPath,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:projectRoot = Split-Path -Parent $PSScriptRoot
$invariant = [System.Globalization.CultureInfo]::InvariantCulture

function ConvertTo-IsoDate {
    param([datetime]$Date)
    return $Date.ToString('yyyy-MM-dd', $invariant)
}

function ConvertFrom-IsoDate {
    param([string]$Date)
    return [datetime]::ParseExact($Date, 'yyyy-MM-dd', $invariant)
}

function Add-Days {
    param([string]$Date, [int]$Days)
    return ConvertTo-IsoDate ((ConvertFrom-IsoDate $Date).AddDays($Days))
}

function Get-WeekStart {
    param([string]$Date)
    $day = ConvertFrom-IsoDate $Date
    $offset = (([int]$day.DayOfWeek + 6) % 7)
    return ConvertTo-IsoDate $day.AddDays(-$offset)
}

function ConvertTo-SqlText {
    param([string]$Value)
    if ($null -eq $Value) { return 'NULL' }
    return "'" + $Value.Replace("'", "''") + "'"
}

function ConvertTo-SqlNumber {
    param($Value)
    if ($null -eq $Value) { return 'NULL' }
    return ([string]::Format($invariant, '{0}', $Value))
}

# ---------------- 1. 学期与课程（10 门） ----------------
function New-Courses {
    param([string]$WeekStart, [string]$SemesterId)
    $semStart = Add-Days $WeekStart -56
    $semEnd = Add-Days $WeekStart 55
    $defs = @(
        @{ id = 'demo-course-01'; name = '高等数学 A(2)'; teacher = '李老师'; location = '教三-201'; weekday = 1; start = 1; end = 2; oddEven = 'all'; color = '#4b5563'; credits = 5.0; direction = 'kaoyan'; investment = 'investment' },
        @{ id = 'demo-course-02'; name = '线性代数'; teacher = '王老师'; location = '教三-305'; weekday = 1; start = 3; end = 4; oddEven = 'all'; color = '#dc2626'; credits = 3.0; direction = 'kaoyan'; investment = 'investment' },
        @{ id = 'demo-course-03'; name = '数据结构'; teacher = '张老师'; location = '计-402'; weekday = 2; start = 1; end = 2; oddEven = 'all'; color = '#2563eb'; credits = 4.0; direction = 'employment'; investment = 'investment' },
        @{ id = 'demo-course-04'; name = '计算机组成原理'; teacher = '刘老师'; location = '计-305'; weekday = 2; start = 3; end = 4; oddEven = 'odd'; color = '#7c3aed'; credits = 4.0; direction = 'employment'; investment = 'investment' },
        @{ id = 'demo-course-05'; name = '概率论与数理统计'; teacher = '陈老师'; location = '教二-108'; weekday = 3; start = 1; end = 2; oddEven = 'all'; color = '#d97706'; credits = 3.0; direction = 'kaoyan'; investment = 'investment' },
        @{ id = 'demo-course-06'; name = '大学物理(下)'; teacher = '赵老师'; location = '理-101'; weekday = 3; start = 5; end = 6; oddEven = 'even'; color = '#16a34a'; credits = 4.0; direction = $null; investment = 'consumption' },
        @{ id = 'demo-course-07'; name = '学术英语'; teacher = 'Smith'; location = '外-303'; weekday = 4; start = 1; end = 2; oddEven = 'all'; color = '#0891b2'; credits = 2.0; direction = 'abroad'; investment = 'investment' },
        @{ id = 'demo-course-08'; name = '操作系统'; teacher = '孙老师'; location = '计-401'; weekday = 4; start = 3; end = 4; oddEven = 'all'; color = '#be123c'; credits = 4.0; direction = 'employment'; investment = 'investment' },
        @{ id = 'demo-course-09'; name = '马克思主义基本原理'; teacher = '周老师'; location = '文-202'; weekday = 5; start = 1; end = 2; oddEven = 'all'; color = '#65a30d'; credits = 3.0; direction = $null; investment = 'consumption' },
        @{ id = 'demo-course-10'; name = '创新创业实践'; teacher = '吴老师'; location = '创客空间'; weekday = 5; start = 5; end = 6; oddEven = 'all'; color = '#9333ea'; credits = 1.0; direction = 'exploration'; investment = 'exploration' }
    )
    $rows = New-Object System.Collections.Generic.List[object]
    foreach ($item in $defs) {
        $rows.Add([pscustomobject]@{
            id          = $item.id
            semesterId  = $SemesterId
            name        = $item.name
            teacher     = $item.teacher
            location    = $item.location
            weekday     = [int]$item.weekday
            startSection = [int]$item.start
            endSection  = [int]$item.end
            oddEven     = [string]$item.oddEven
            color       = [string]$item.color
            credits     = [double]$item.credits
            courseStatus = 'taking'
            defaultDirection = $item.direction
            defaultInvestment = $item.investment
        })
    }
    $weekStartDate = ConvertFrom-IsoDate $WeekStart
    $isFirstSemester = $weekStartDate.Month -ge 7
    $academicStartYear = if ($isFirstSemester) { $weekStartDate.Year } else { $weekStartDate.Year - 1 }
    $academicYear = '{0}-{1}' -f $academicStartYear, ($academicStartYear + 1)
    $semesterLabel = if ($isFirstSemester) { '第一学期' } else { '第二学期' }
    return [pscustomobject]@{
        semester = [pscustomobject]@{
            id          = $SemesterId
            name        = ('{0} 学年 {1}' -f $academicYear, $semesterLabel)
            academicYear = $academicYear
            index       = $(if ($isFirstSemester) { 1 } else { 2 })
            startDate   = $semStart
            endDate     = $semEnd
            totalWeeks  = 16
            status      = 'active'
        }
        courses = $rows
    }
}

# ---------------- 2. 任务类型与 30 个任务 ----------------
function New-TaskTypes {
    return @(
        [pscustomobject]@{ id = 'type-course'; name = '课程作业'; color = '#4b5563'; direction = $null; investment = 'investment'; typeCoefficient = 1.0 }
        [pscustomobject]@{ id = 'type-exam'; name = '考试复习'; color = '#dc2626'; direction = 'kaoyan'; investment = 'investment'; typeCoefficient = 1.2 }
        [pscustomobject]@{ id = 'type-project'; name = '项目 / 竞赛'; color = '#2563eb'; direction = 'employment'; investment = 'investment'; typeCoefficient = 1.1 }
        [pscustomobject]@{ id = 'type-reading'; name = '阅读 / 语言'; color = '#16a34a'; direction = $null; investment = 'exploration'; typeCoefficient = 1.0 }
        [pscustomobject]@{ id = 'type-club'; name = '社团 / 活动'; color = '#d97706'; direction = $null; investment = 'consumption'; typeCoefficient = 0.9 }
        [pscustomobject]@{ id = 'type-personal'; name = '个人事务'; color = '#7c3aed'; direction = 'personal'; investment = 'consumption'; typeCoefficient = 0.8 }
    )
}

function New-Tasks {
    param([string]$WeekStart, [string]$SemesterId)
    # 与 src/modules/stats/data/demo.ts 保持一致：30 个任务，偏移相对周一，保证任何一天跑都同形。
    $defs = @(
        @{ id = 'demo-01'; title = '线性代数作业 第 3 章'; type = 'type-course'; due = 0; status = 'done'; plan = 90; direction = 'kaoyan'; weight = 1.0; created = -12 },
        @{ id = 'demo-02'; title = '六级听力精听 2 篇'; type = 'type-reading'; due = 1; status = 'done'; plan = 45; direction = 'abroad'; weight = 1.0; created = -10 },
        @{ id = 'demo-03'; title = '数据结构实验报告'; type = 'type-project'; due = 1; status = 'in-progress'; plan = 180; direction = 'employment'; weight = 1.5; created = -14 },
        @{ id = 'demo-04'; title = '概率论小测复习'; type = 'type-exam'; due = 2; status = 'done'; plan = 120; direction = 'kaoyan'; weight = 1.0; created = -9 },
        @{ id = 'demo-05'; title = '计算机网络作业 4'; type = 'type-course'; due = 3; status = 'done'; plan = 60; direction = 'employment'; weight = 1.0; created = 0 },
        @{ id = 'demo-06'; title = '社团活动策划案'; type = 'type-club'; due = 3; status = 'in-progress'; plan = 90; direction = $null; weight = 1.0; created = 1 },
        @{ id = 'demo-07'; title = '科研文献综述初稿'; type = 'type-reading'; due = 4; status = 'done'; plan = $null; direction = 'baoyan'; weight = 2.0; created = 2 },
        @{ id = 'demo-08'; title = '操作系统 lab2'; type = 'type-project'; due = 4; status = 'not-started'; plan = 240; direction = 'employment'; weight = 1.5; created = 2 },
        @{ id = 'demo-09'; title = '毛概课程论文'; type = 'type-course'; due = 5; status = 'not-started'; plan = 300; direction = $null; weight = 1.0; created = 3 },
        @{ id = 'demo-10'; title = '每日单词打卡'; type = 'type-reading'; due = 5; status = 'done'; plan = 30; direction = 'abroad'; weight = 1.0; created = -3 },
        @{ id = 'demo-11'; title = '保研经验分享会准备'; type = 'type-club'; due = 6; status = 'not-started'; plan = $null; direction = 'baoyan'; weight = 1.0; created = -3 },
        @{ id = 'demo-12'; title = '个人周复盘'; type = 'type-personal'; due = 6; status = 'done'; plan = 30; direction = 'personal'; weight = 1.0; created = -1 },
        @{ id = 'demo-13'; title = '高数期中错题整理'; type = 'type-exam'; due = -7; status = 'done'; plan = 150; direction = 'kaoyan'; weight = 1.0; created = -15 },
        @{ id = 'demo-14'; title = '数据库课设选题'; type = 'type-project'; due = -6; status = 'done'; plan = 120; direction = 'employment'; weight = 1.0; created = -18 },
        @{ id = 'demo-15'; title = '英语作文批改'; type = 'type-reading'; due = -6; status = 'not-started'; plan = 45; direction = 'abroad'; weight = 1.0; created = -13 },
        @{ id = 'demo-16'; title = '社团招新海报'; type = 'type-club'; due = -5; status = 'done'; plan = 60; direction = $null; weight = 1.0; created = -12 },
        @{ id = 'demo-17'; title = 'Python 爬虫练习'; type = 'type-project'; due = -4; status = 'not-started'; plan = $null; direction = 'employment'; weight = 1.0; created = -11 },
        @{ id = 'demo-18'; title = '形势与政策笔记'; type = 'type-course'; due = -3; status = 'done'; plan = 40; direction = $null; weight = 1.0; created = -10 },
        @{ id = 'demo-19'; title = '保研目标院校调研'; type = 'type-reading'; due = -2; status = 'in-progress'; plan = 120; direction = 'baoyan'; weight = 1.0; created = -9 },
        @{ id = 'demo-20'; title = '线性代数复习'; type = 'type-exam'; due = -2; status = 'done'; plan = 90; direction = 'kaoyan'; weight = 1.0; created = -9 },
        @{ id = 'demo-21'; title = '个人财务记账'; type = 'type-personal'; due = -1; status = 'not-started'; plan = 20; direction = 'personal'; weight = 1.0; created = -8 },
        @{ id = 'demo-22'; title = '实验室组会汇报'; type = 'type-project'; due = -1; status = 'done'; plan = 60; direction = 'baoyan'; weight = 1.0; created = -8 },
        @{ id = 'demo-23'; title = '大学物理实验预习'; type = 'type-course'; due = 7; status = 'not-started'; plan = 60; direction = 'kaoyan'; weight = 1.0; created = 1 },
        @{ id = 'demo-24'; title = '六级真题一套'; type = 'type-reading'; due = 8; status = 'not-started'; plan = 90; direction = 'abroad'; weight = 1.0; created = 1 },
        @{ id = 'demo-25'; title = '互联网+比赛材料'; type = 'type-project'; due = 9; status = 'not-started'; plan = 300; direction = 'employment'; weight = 1.5; created = 2 },
        @{ id = 'demo-26'; title = '考研政治背诵'; type = 'type-exam'; due = 10; status = 'not-started'; plan = 120; direction = 'kaoyan'; weight = 1.0; created = 3 },
        @{ id = 'demo-27'; title = '社团换届会议'; type = 'type-club'; due = 12; status = 'not-started'; plan = $null; direction = $null; weight = 1.0; created = 3 },
        @{ id = 'demo-28'; title = '每日 30 分钟阅读'; type = 'type-reading'; due = $null; status = 'in-progress'; plan = 30; direction = 'exploration'; weight = 1.0; created = -20 },
        @{ id = 'demo-29'; title = '长期英语听力训练'; type = 'type-reading'; due = $null; status = 'in-progress'; plan = $null; direction = 'abroad'; weight = 1.0; created = -25 },
        @{ id = 'demo-30'; title = '毕设方向预研'; type = 'type-project'; due = $null; status = 'not-started'; plan = 600; direction = 'baoyan'; weight = 2.0; created = -30 }
    )

    $rows = New-Object System.Collections.Generic.List[object]
    foreach ($item in $defs) {
        $dueDate = $null
        if ($null -ne $item.due) { $dueDate = Add-Days $WeekStart ([int]$item.due) }
        $form = 'deadline'
        if ($null -eq $dueDate) { $form = 'long-term' }
        $priority = 'medium'
        if ($item.status -ne 'done' -and $null -ne $dueDate -and ([int]$item.due -lt 3)) { $priority = 'high' }
        $durationSource = 'manual'
        if ($null -eq $item.plan) { $durationSource = $null }
        $rows.Add([pscustomobject]@{
            id             = $item.id
            title          = $item.title
            form           = $form
            dueDate        = $dueDate
            planMinutes    = $item.plan
            durationSource = $durationSource
            typeId         = $item.type
            direction      = $item.direction
            investment     = $null
            weight         = [double]$item.weight
            status         = $item.status
            priority       = $priority
            progress       = $(if ($item.status -eq 'done') { 100 } elseif ($item.status -eq 'in-progress') { 40 } else { 0 })
            createdAt      = (Add-Days $WeekStart ([int]$item.created)) + 'T09:00:00'
            updatedAt      = (Add-Days $WeekStart ([int]$item.created)) + 'T09:30:00'
            semesterId     = $SemesterId
        })
    }
    return $rows
}

# ---------------- 3. 本地计数（2 周，14 天） ----------------
function New-Counters {
    param([string]$WeekStart)
    $features = @(
        @{ featureId = 'app'; eventType = 'launch'; base = 2 }
        @{ featureId = 'stats'; eventType = 'open'; base = 1 }
        @{ featureId = 'gantt'; eventType = 'open'; base = 3 }
        @{ featureId = 'quick-capture'; eventType = 'open'; base = 2 }
        @{ featureId = 'task'; eventType = 'create'; base = 3 }
        @{ featureId = 'task'; eventType = 'complete'; base = 2 }
    )
    $rows = New-Object System.Collections.Generic.List[object]
    for ($offset = 13; $offset -ge 0; $offset--) {
        $date = Add-Days $WeekStart (-14 + $offset)
        $index = 0
        foreach ($feature in $features) {
            $count = [Math]::Max(0, [int]$feature.base - (($offset + $index) % 3))
            if ($count -gt 0) {
                $rows.Add([pscustomobject]@{
                    date      = $date
                    sessionId = "demo-$date"
                    featureId = [string]$feature.featureId
                    eventType = [string]$feature.eventType
                    count     = $count
                })
            }
            $index++
        }
    }
    return $rows
}

# ---------------- 4. 生成 SQL ----------------
function New-SqlScript {
    param($Data)
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine('-- 演示数据（由 scripts/seed-demo.ps1 生成，请勿手改）')
    [void]$sb.AppendLine('-- 幂等：id 均为 demo- 前缀，可反复执行；应用内「清空演示数据」可整体删除。')
    [void]$sb.AppendLine('BEGIN TRANSACTION;')

    $semester = $Data.semester
    [void]$sb.AppendLine(('INSERT OR REPLACE INTO semesters (id, name, academic_year, sem_index, start_date, end_date, total_weeks, status) VALUES ({0}, {1}, {2}, {3}, {4}, {5}, {6}, {7});' -f `
                (ConvertTo-SqlText $semester.id), (ConvertTo-SqlText $semester.name), (ConvertTo-SqlText $semester.academicYear), `
                (ConvertTo-SqlNumber $semester.index), (ConvertTo-SqlText $semester.startDate), (ConvertTo-SqlText $semester.endDate), `
                (ConvertTo-SqlNumber $semester.totalWeeks), (ConvertTo-SqlText $semester.status)))

    foreach ($type in $Data.taskTypes) {
        [void]$sb.AppendLine(('INSERT OR REPLACE INTO task_types (id, name, color, direction, investment, type_coefficient) VALUES ({0}, {1}, {2}, {3}, {4}, {5});' -f `
                    (ConvertTo-SqlText $type.id), (ConvertTo-SqlText $type.name), (ConvertTo-SqlText $type.color), `
                    (ConvertTo-SqlText $type.direction), (ConvertTo-SqlText $type.investment), (ConvertTo-SqlNumber $type.typeCoefficient)))
    }

    foreach ($course in $Data.courses) {
        [void]$sb.AppendLine(('INSERT OR REPLACE INTO courses (id, semester_id, name, teacher, location, weekday, start_section, end_section, odd_even, color, credits, course_status, default_direction, default_investment) VALUES ({0}, {1}, {2}, {3}, {4}, {5}, {6}, {7}, {8}, {9}, {10}, {11}, {12}, {13});' -f `
                    (ConvertTo-SqlText $course.id), (ConvertTo-SqlText $course.semesterId), (ConvertTo-SqlText $course.name), `
                    (ConvertTo-SqlText $course.teacher), (ConvertTo-SqlText $course.location), (ConvertTo-SqlNumber $course.weekday), `
                    (ConvertTo-SqlNumber $course.startSection), (ConvertTo-SqlNumber $course.endSection), (ConvertTo-SqlText $course.oddEven), `
                    (ConvertTo-SqlText $course.color), (ConvertTo-SqlNumber $course.credits), (ConvertTo-SqlText $course.courseStatus), `
                    (ConvertTo-SqlText $course.defaultDirection), (ConvertTo-SqlText $course.defaultInvestment)))
    }

    foreach ($task in $Data.tasks) {
        [void]$sb.AppendLine(('INSERT OR REPLACE INTO tasks (id, title, form, due_date, plan_minutes, duration_source, type_id, direction, investment, weight, status, priority, progress, created_at, updated_at, semester_id) VALUES ({0}, {1}, {2}, {3}, {4}, {5}, {6}, {7}, {8}, {9}, {10}, {11}, {12}, {13}, {14}, {15});' -f `
                    (ConvertTo-SqlText $task.id), (ConvertTo-SqlText $task.title), (ConvertTo-SqlText $task.form), `
                    (ConvertTo-SqlText $task.dueDate), (ConvertTo-SqlNumber $task.planMinutes), (ConvertTo-SqlText $task.durationSource), `
                    (ConvertTo-SqlText $task.typeId), (ConvertTo-SqlText $task.direction), (ConvertTo-SqlText $task.investment), `
                    (ConvertTo-SqlNumber $task.weight), (ConvertTo-SqlText $task.status), (ConvertTo-SqlText $task.priority), `
                    (ConvertTo-SqlNumber $task.progress), (ConvertTo-SqlText $task.createdAt), (ConvertTo-SqlText $task.updatedAt), `
                    (ConvertTo-SqlText $task.semesterId)))
    }

    foreach ($counter in $Data.counters) {
        [void]$sb.AppendLine(('INSERT OR REPLACE INTO local_counters (date, session_id, feature_id, event_type, count) VALUES ({0}, {1}, {2}, {3}, {4});' -f `
                    (ConvertTo-SqlText $counter.date), (ConvertTo-SqlText $counter.sessionId), (ConvertTo-SqlText $counter.featureId), `
                    (ConvertTo-SqlText $counter.eventType), (ConvertTo-SqlNumber $counter.count)))
    }

    [void]$sb.AppendLine('COMMIT;')
    return $sb.ToString()
}

# ---------------- 5. 主流程 ----------------
$today = ConvertTo-IsoDate ([datetime]::Today)
if ($AnchorDate) {
    if ($AnchorDate -notmatch '^\d{4}-\d{2}-\d{2}$') { throw "AnchorDate 必须是 YYYY-MM-DD：$AnchorDate" }
    $today = $AnchorDate
}
$weekStart = Get-WeekStart $today
$semesterId = 'demo-semester-01'

$coursesData = New-Courses -WeekStart $weekStart -SemesterId $semesterId
$data = [pscustomobject]@{
    seedVersion = '1.0a.1'
    generatedAt = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
    anchorDate  = $today
    weekStart   = $weekStart
    semester    = $coursesData.semester
    courses     = $coursesData.courses
    taskTypes   = New-TaskTypes
    tasks       = New-Tasks -WeekStart $weekStart -SemesterId $semesterId
    counters    = New-Counters -WeekStart $weekStart
}

$courseCount = $data.courses.Count
$typeCount = $data.taskTypes.Count
$taskCount = $data.tasks.Count
$counterCount = $data.counters.Count
$doneCount = @($data.tasks | Where-Object { $_.status -eq 'done' }).Count
$overdueCount = @($data.tasks | Where-Object {
        $null -ne $_.dueDate -and $_.status -ne 'done' -and ([datetime]::ParseExact($_.dueDate, 'yyyy-MM-dd', $invariant)) -lt (ConvertFrom-IsoDate $today)
    }).Count

Write-Host ''
Write-Host '=== 演示数据生成（v1.0a） ===' -ForegroundColor Cyan
Write-Host ("锚点日期 : {0}（周一起 {1}）" -f $today, $weekStart)
Write-Host ("学期     : {0}（{1} ~ {2}）" -f $data.semester.name, $data.semester.startDate, $data.semester.endDate)
Write-Host ("课程     : {0} 门" -f $courseCount)
Write-Host ("任务类型 : {0} 个" -f $typeCount)
Write-Host ("任务     : {0} 个（已完成 {1}，当前逾期 {2}）" -f $taskCount, $doneCount, $overdueCount)
Write-Host ("本地计数 : {0} 行（覆盖 14 天）" -f $counterCount)

$json = $data | ConvertTo-Json -Depth 8
$sql = New-SqlScript -Data $data

if ($DryRun) {
    Write-Host ''
    Write-Host '[DryRun] 未写入任何文件。' -ForegroundColor Yellow
    exit 0
}

if (-not [System.IO.Path]::IsPathRooted($OutDir)) { $OutDir = Join-Path $script:projectRoot $OutDir }
if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }

$jsonPath = Join-Path $OutDir 'seed-demo.json'
$sqlPath = Join-Path $OutDir 'seed-demo.sql'
[System.IO.File]::WriteAllText($jsonPath, $json, (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText($sqlPath, $sql, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ''
Write-Host ("已生成: {0}" -f $jsonPath) -ForegroundColor Green
Write-Host ("已生成: {0}" -f $sqlPath) -ForegroundColor Green

# 自校验：回读 JSON，确认条数与写出一致
$check = Get-Content -LiteralPath $jsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($check.tasks.Count -ne $taskCount -or $check.courses.Count -ne $courseCount) {
    throw '回读校验失败：JSON 条数与生成结果不一致'
}
Write-Host '回读校验通过（JSON 条数一致）。'

if ($Apply) {
    if (-not $DbPath) { throw '-Apply 需要同时提供 -DbPath <sw.db>' }
    $dbFull = [System.IO.Path]::GetFullPath($DbPath)
    if (-not (Test-Path -LiteralPath $dbFull)) { throw "数据库不存在：$dbFull（先启动一次应用让迁移建库）" }
    $sqlite = Get-Command sqlite3 -ErrorAction SilentlyContinue
    if ($null -eq $sqlite) {
        Write-Host ''
        Write-Host '未找到 sqlite3.exe，未写库。可选做法：' -ForegroundColor Yellow
        Write-Host '  1) 交给 hhy 的 pnpm seed（推荐，SQL 由数据层统一执行）；'
        Write-Host '  2) 用 DB Browser for SQLite 打开数据库，导入 seed-demo.sql；'
        Write-Host ("  3) 应用内「设置 → 数据 → 全量导入」选择 {0}。" -f $jsonPath)
        exit 2
    }
    Write-Host ("执行 SQL 到 {0} ..." -f $dbFull)
    & $sqlite.Source $dbFull ".read `"$sqlPath`""
    if ($LASTEXITCODE -ne 0) { throw "sqlite3 执行失败（退出码 $LASTEXITCODE）" }
    $verify = & $sqlite.Source $dbFull "SELECT COUNT(*) FROM tasks WHERE id LIKE 'demo-%';"
    Write-Host ("写库完成，演示任务 {0} 条。" -f $verify) -ForegroundColor Green
}

Write-Host ''
Write-Host '下一步：启动应用 → 统计页应显示 30 个任务的完成率/时长分布/逾期列表。' -ForegroundColor Cyan
exit 0
