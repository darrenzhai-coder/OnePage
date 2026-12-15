# fix-pnpm-links.ps1 —— 修复 .pnpm 内部被 git 存成文本的依赖链接
#
# 背景：与 fix-node-modules.ps1 同一根因。项目迁移后，pnpm 虚拟仓库里的
# `.pnpm/<pkg>@<ver>/node_modules/<dep>` 也变成了「一行指向旧绝对路径的文本」。
# 顶层依赖修好后，vitest 等仍会报 Cannot find package '@vitest/utils'，
# 因为内部依赖还没还原。
#
# 做法：读取伪链接文件里记录的完整目标路径，截出 `.pnpm/<dir>/node_modules/<pkg>`，
# 在同机的 .pnpm 下重建 junction。只处理「依赖层」的文件：
#   .pnpm/<dir>/node_modules/<pkg>
#   .pnpm/<dir>/node_modules/@scope/<pkg>
# 包本体目录（真实目录）与包内文件一律不碰。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/fix-pnpm-links.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/fix-pnpm-links.ps1 -DryRun

param(
  [string]$Root = (Join-Path $PSScriptRoot '..\app-skeleton'),
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path $Root).Path
$store = Join-Path $Root 'node_modules\.pnpm'
if (-not (Test-Path $store)) { throw "未找到 pnpm 虚拟仓库: $store" }

$pattern = '\.pnpm[\\/]([^\\/]+)[\\/]node_modules[\\/](.+)$'
$fixed = 0
$skipped = 0
$failed = New-Object System.Collections.Generic.List[string]

function Repair-LinkFile([System.IO.FileInfo]$file) {
  $text = ''
  try { $text = (Get-Content $file.FullName -Raw -ErrorAction Stop).Trim() } catch {
    $script:failed.Add("$($file.FullName) (读取失败)")
    return
  }
  $m = [regex]::Match($text, $pattern)
  if (-not $m.Success) {
    $script:failed.Add("$($file.FullName) (无法解析目标: $text)")
    return
  }
  $storeDir = $m.Groups[1].Value
  $relPkg = $m.Groups[2].Value -replace '/', '\'
  $target = Join-Path (Join-Path $store $storeDir) ("node_modules\" + $relPkg)

  if (-not (Test-Path $target)) {
    $script:failed.Add("$($file.FullName) (目标不存在: $target)")
    return
  }

  if ($DryRun) {
    Write-Output "WOULD $($file.FullName) -> $target"
    $script:fixed++
    return
  }

  Remove-Item $file.FullName -Force
  New-Item -ItemType Junction -Path $file.FullName -Target $target | Out-Null
  $script:fixed++
}

# 遍历 .pnpm/<dir>/node_modules 的直接依赖层
Get-ChildItem -Path $store -Directory | ForEach-Object {
  $nmDir = Join-Path $_.FullName 'node_modules'
  if (-not (Test-Path $nmDir)) { return }

  foreach ($entry in (Get-ChildItem -Path $nmDir -Force)) {
    if (-not $entry.PSIsContainer) {
      Repair-LinkFile $entry
    } elseif ($entry.Name.StartsWith('@')) {
      # scope 目录（真实目录），其下一层才是依赖链接
      foreach ($child in (Get-ChildItem -Path $entry.FullName -Force)) {
        if (-not $child.PSIsContainer) {
          Repair-LinkFile $child
        } else {
          $script:skipped++
        }
      }
    } else {
      # 包本体目录，不动
      $script:skipped++
    }
  }
}

Write-Output '----'
Write-Output "fixed=$fixed skippedDirs=$skipped failed=$($failed.Count)"
foreach ($f in $failed) { Write-Output "FAIL  $f" }
if ($failed.Count -gt 0) { exit 1 }