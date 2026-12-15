# scripts/check-env.ps1 —— 开发环境检查（Windows 11 / Tauri 2）
# 用法：powershell -ExecutionPolicy Bypass -File scripts/check-env.ps1
$ErrorActionPreference = "Continue"
$script:fail = 0

function Check($name, $ok, $detail) {
  if ($ok) { Write-Host ("[PASS] " + $name + "  " + $detail) -ForegroundColor Green }
  else { Write-Host ("[FAIL] " + $name + "  " + $detail) -ForegroundColor Red; $script:fail++ }
}

$os = Get-CimInstance Win32_OperatingSystem
Check "Windows 11" ($os.Caption -match "Windows 11") $os.Caption
Check "x64 架构" ($env:PROCESSOR_ARCHITECTURE -eq "AMD64") $env:PROCESSOR_ARCHITECTURE

$node = Get-Command node -ErrorAction SilentlyContinue
Check "Node.js" ($null -ne $node) ($(if ($node) { node -v } else { "未安装" }))
if ($node) {
  $major = [int]((node -v).TrimStart("v").Split(".")[0])
  Check "Node 版本 >= 18" ($major -ge 18) ("当前 " + (node -v))
}

$pnpm = Get-Command pnpm -ErrorAction SilentlyContinue
Check "pnpm" ($null -ne $pnpm) ($(if ($pnpm) { pnpm -v } else { "未安装" }))

$rustc = Get-Command rustc -ErrorAction SilentlyContinue
Check "Rust rustc" ($null -ne $rustc) ($(if ($rustc) { rustc -V } else { "未安装" }))
$cargo = Get-Command cargo -ErrorAction SilentlyContinue
Check "Cargo" ($null -ne $cargo) ($(if ($cargo) { cargo -V } else { "未安装" }))

$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vs = $false
if (Test-Path $vswhere) {
  $out = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
  $vs = [bool]$out
}
Check "MSVC C++ 构建工具" $vs "需要 VS Build Tools 2022（勾选 C++ 桌面开发）"

$cv = Get-ItemProperty "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue
Check "WebView2 运行时" ($null -ne $cv) ($(if ($cv) { $cv.pv } else { "未检测到（Win11 通常自带）" }))

$drive = (Get-Item $PSScriptRoot).PSDrive
$free = [math]::Round((Get-PSDrive $drive.Name).Free / 1GB, 1)
Check "磁盘剩余 >= 5GB" ($free -ge 5) ($free.ToString() + " GB 可用")

Check "骨架工程存在" (Test-Path (Join-Path $PSScriptRoot "../app-skeleton/package.json")) "app-skeleton/package.json"
Check "契约目录存在" (Test-Path (Join-Path $PSScriptRoot "../contracts/types.ts")) "contracts/types.ts"

Write-Host ""
if ($script:fail -eq 0) { Write-Host "环境检查通过" -ForegroundColor Green; exit 0 }
else { Write-Host ("环境检查未通过： " + $script:fail + " 项失败，请按 FAIL 项安装后重试") -ForegroundColor Red; exit 1 }