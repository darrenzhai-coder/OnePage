# 用 Windows 自带 OCR 引擎（Windows.Media.Ocr）识别一张图，用于评估它能否替代/兜底 Tesseract。
# 用法：powershell -ExecutionPolicy Bypass -File scripts/ocr-winrt-probe.ps1 -Path <图片路径> [-Lang zh-Hans]
param(
  [Parameter(Mandatory = $true)][string]$Path,
  [string]$Lang = 'zh-Hans'
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}

[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime] | Out-Null

Write-Output '--- available OCR languages ---'
[Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object {
  Write-Output ('  ' + $_.LanguageTag + '  ' + $_.DisplayName)
}

$language = [Windows.Globalization.Language]::new($Lang)
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
if (-not $engine) {
  Write-Output ("[warn] {0} not available, fallback to user profile languages" -f $Lang)
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}
if (-not $engine) { throw 'NO_OCR_ENGINE' }

[Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapAlphaMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null

[Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataWriter, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null

try {
  # 不走 GetFileFromPathAsync：PowerShell 下 WinRT 的路径 API 会报「路径过长」，直接读字节写内存流
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
  $writer = [Windows.Storage.Streams.DataWriter]::new($stream)
  $writer.WriteBytes($bytes)
  Await ($writer.StoreAsync()) ([UInt32]) | Out-Null
  $writer.DetachStream() | Out-Null
  $stream.Seek(0)
  Write-Output ('[step] stream ok, bytes=' + $bytes.Length)
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  Write-Output '[step] decoder ok'
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  Write-Output '[step] bitmap ok'
  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
} catch {
  $e = $_.Exception
  while ($e) {
    Write-Output ('[error] ' + $e.GetType().FullName + ': ' + $e.Message)
    $e = $e.InnerException
  }
  throw 'OCR_FAILED'
}

Write-Output ("--- engine: {0} | lines: {1} ---" -f $engine.RecognizerLanguage.LanguageTag, $result.Lines.Count)
foreach ($line in $result.Lines) {
  $rect = $line.Words[0].BoundingRect
  Write-Output ("[{0,5:N0},{1,5:N0}] {2}" -f $rect.X, $rect.Y, $line.Text)
}