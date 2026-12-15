# d1-click.ps1 —— 用物理屏幕坐标点击一次，并截图
#
# 只用于 D1 向导验收。坐标来自全屏截图（物理像素），进程先声明 DPI aware，
# 避免在 125%/150% 缩放下点击位置偏移。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/d1-click.ps1 -X 1364 -Y 1126 -Shot 05-step1

param(
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y,
  [string]$Shot = 'click',
  [int]$WaitMs = 1500,
  [string]$Root = (Join-Path $PSScriptRoot '..')
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path $Root).Path
$out = Join-Path $Root 'artifacts\phase6\d1'
New-Item -ItemType Directory -Path $out -Force | Out-Null

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class Win32Click {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  public struct POINT { public int X; public int Y; }
}
'@
[Win32Click]::SetProcessDPIAware() | Out-Null
[Win32Click]::SetCursorPos($X, $Y) | Out-Null
Start-Sleep -Milliseconds 150
$p = New-Object Win32Click+POINT
[Win32Click]::GetCursorPos([ref]$p) | Out-Null
Write-Output "CURSOR=$($p.X),$($p.Y) TARGET=$X,$Y"

[Win32Click]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)  # left down
[Win32Click]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)  # left up
Start-Sleep -Milliseconds $WaitMs

$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$graphics = [System.Drawing.Graphics]::FromImage($bmp)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$shotPath = Join-Path $out ($Shot + '.png')
$bmp.Save($shotPath, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bmp.Dispose()
Write-Output "SHOT=$shotPath"