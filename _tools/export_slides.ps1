param(
  [string]$Src = "$PSScriptRoot\..\交付物\02-商业计划PPT-寸页流年OnePage.pptx",
  [string]$Tmp = "$PSScriptRoot\..\_qa\deck.pptx",
  [string]$OutDir = "$PSScriptRoot\..\_qa\slides"
)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Path (Split-Path $Tmp) -Force | Out-Null
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
Get-ChildItem $OutDir -Filter *.png -ErrorAction SilentlyContinue | Remove-Item -Force
Copy-Item -LiteralPath $Src -Destination $Tmp -Force
Write-Output ("src exists: " + (Test-Path -LiteralPath $Src) + " | tmp: " + (Test-Path -LiteralPath $Tmp))

$ppt = New-Object -ComObject PowerPoint.Application
try {
  $pres = $ppt.Presentations.Open($Tmp, [Microsoft.Office.Core.MsoTriState]::msoTrue, [Microsoft.Office.Core.MsoTriState]::msoFalse, [Microsoft.Office.Core.MsoTriState]::msoFalse)
  $pres.Export($OutDir, "PNG", 1600, 900)
  Write-Output ("slides: " + $pres.Slides.Count)
  $pres.Close()
} finally {
  $ppt.Quit()
}
Get-ChildItem $OutDir -Filter *.png | Select-Object Name, Length | Format-Table -AutoSize | Out-String -Width 120
