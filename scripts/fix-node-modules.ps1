# fix-node-modules.ps1 —— 从 pnpm 虚拟仓库（.pnpm）重建顶层 junction
#
# 背景：项目从 D:\... 迁到 C:\... 时，git 把 node_modules 里的符号链接当成普通文本文件
# 提交/带了过来（core.symlinks=false 时的典型症状），于是每个顶层依赖都变成
# "一行指向旧绝对路径的文本"，tsc / vite / vitest 全部报 MODULE_NOT_FOUND。
# pnpm install 在本机交互式挂起，所以用这个脚本从已有的 .pnpm 仓库直接重建 junction。
#
# 用法（仓库根目录）：
#   powershell -ExecutionPolicy Bypass -File scripts/fix-node-modules.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/fix-node-modules.ps1 -DryRun
#
# 注意：只重建 package.json 里声明的直接依赖；传递依赖由 .pnpm 内部的 junction 解析。

param(
  [string]$Root = (Join-Path $PSScriptRoot '..\app-skeleton'),
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path $Root).Path
$nm = Join-Path $Root 'node_modules'
$store = Join-Path $nm '.pnpm'

if (-not (Test-Path $store)) { throw "未找到 pnpm 虚拟仓库: $store" }
$pkgJson = Get-Content (Join-Path $Root 'package.json') -Raw | ConvertFrom-Json

$names = @()
$names += $pkgJson.dependencies.PSObject.Properties.Name
$names += $pkgJson.devDependencies.PSObject.Properties.Name
if ($names.Count -eq 0) { throw 'package.json 里没有 dependencies / devDependencies' }

function Get-BestDir([string]$escaped) {
  # 目录名可能是 `<name>@<ver>` 或 `<name>@<ver>_<peer>@<ver>`（peer 后缀），两者都要匹配
  $dirs = Get-ChildItem -Path $store -Directory |
    Where-Object { $_.Name -like "$escaped@*" }
  if (-not $dirs) { return $null }
  # 版本段解析失败（如预发布）统一按 0.0.0 排，避免 Sort-Object 抛错
  return $dirs | Sort-Object {
    $v = $_.Name.Substring($escaped.Length + 1)
    $v = ($v -split '_')[0]
    try { [version]$v } catch { [version]'0.0.0' }
  } | Select-Object -Last 1
}

$ok = 0
$miss = New-Object System.Collections.Generic.List[string]

foreach ($name in $names) {
  $escaped = $name -replace '/', '+'
  $dir = Get-BestDir $escaped
  if (-not $dir) { $miss.Add("$name (在 .pnpm 找不到包目录)"); continue }

  $target = Join-Path $dir.FullName ("node_modules\" + ($name -replace '/', '\'))
  if (-not (Test-Path $target)) { $miss.Add("$name (目标路径不存在: $target)"); continue }

  $link = Join-Path $nm ($name -replace '/', '\')
  $parent = Split-Path $link -Parent
  if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }

  # 已是正确 junction 时跳过：绝不能对 junction 用 Remove-Item -Recurse，
  # 旧版 PowerShell 会跟随链接把 .pnpm 里的包本体一起删掉。
  if (Test-Path $link) {
    $existing = Get-Item $link -Force
    if ($existing.LinkType -eq 'Junction') {
      Write-Output "SKIP  $name (已是 junction: $($existing.Target))"
      $ok++
      continue
    }
    Remove-Item $link -Force
  }

  if ($DryRun) {
    Write-Output "WOULD $name -> $($dir.Name)"
  } else {
    New-Item -ItemType Junction -Path $link -Target $target | Out-Null
    Write-Output "OK    $name -> $($dir.Name)"
  }
  $ok++
}

Write-Output '----'
Write-Output "linked=$ok missing=$($miss.Count)"
foreach ($m in $miss) { Write-Output "MISS  $m" }
if ($miss.Count -gt 0) { exit 1 }