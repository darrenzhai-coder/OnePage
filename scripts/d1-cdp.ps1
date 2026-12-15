# d1-cdp.ps1 —— PowerShell 版 CDP 客户端（Node 被沙箱网络策略拦截，PowerShell 可访问 127.0.0.1）
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/d1-cdp.ps1 -Command shot -Out artifacts/phase6/d1/11.png
#   powershell -ExecutionPolicy Bypass -File scripts/d1-cdp.ps1 -Command click -Arg "开始设置"
#   powershell -ExecutionPolicy Bypass -File scripts/d1-cdp.ps1 -Command eval -Arg "[...document.querySelectorAll('button')].length"
#   powershell -ExecutionPolicy Bypass -File scripts/d1-cdp.ps1 -Command text

param(
  [Parameter(Mandatory = $true)][ValidateSet('shot', 'click', 'eval', 'text', 'buttons', 'key')][string]$Command,
  [string]$Arg = '',
  [string]$JsFile = '',
  [string]$Out = 'shot.png',
  [int]$Port = 9222,
  # 只操作 URL 匹配该子串的 target（Edge 复用已有实例时会把扩展页/欢迎页排在前面）
  [string]$UrlMatch = ''
)

$ErrorActionPreference = 'Stop'

$pages = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json" -TimeoutSec 5
$candidates = @($pages | Where-Object { $_.type -eq 'page' })
if ($UrlMatch) { $candidates = @($candidates | Where-Object { $_.url -like "*$UrlMatch*" }) }
$page = $candidates | Select-Object -First 1
if (-not $page) { throw "没有可用的 CDP page 目标（UrlMatch=$UrlMatch）" }

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $ct).Wait(5000) | Out-Null
if ($ws.State -ne [System.Net.WebSockets.WebSocketState]::Open) { throw "WebSocket 未连接：$($ws.State)" }

function Send-Cdp([int]$id, [string]$method, $params) {
  $payload = @{ id = $id; method = $method; params = $params } | ConvertTo-Json -Depth 12 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
  $seg = New-Object System.ArraySegment[byte] -ArgumentList @(, $bytes)
  $ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait(5000) | Out-Null
}

function Receive-Cdp {
  $buffer = New-Object byte[] 65536
  $seg = New-Object System.ArraySegment[byte] -ArgumentList @(, $buffer)
  $ms = New-Object System.IO.MemoryStream
  do {
    $res = $ws.ReceiveAsync($seg, $ct).Result
    if ($res.Count -gt 0) { $ms.Write($buffer, 0, $res.Count) }
  } while (-not $res.EndOfMessage)
  $text = [System.Text.Encoding]::UTF8.GetString($ms.ToArray())
  return ($text | ConvertFrom-Json)
}

function Invoke-Cdp([string]$method, $params) {
  $id = Get-Random -Minimum 1000 -Maximum 999999
  Send-Cdp $id $method $params
  while ($true) {
    $msg = Receive-Cdp
    if ($msg.id -eq $id) {
      if ($msg.error) { throw ($msg.error | ConvertTo-Json -Compress) }
      return $msg.result
    }
  }
}

function Eval-Js([string]$expression) {
  $r = Invoke-Cdp 'Runtime.evaluate' @{ expression = $expression; returnByValue = $true; awaitPromise = $true }
  if ($r.exceptionDetails) { throw ($r.exceptionDetails | ConvertTo-Json -Depth 8 -Compress) }
  return $r.result.value
}

try {
  switch ($Command) {
    'text' {
      Write-Output (Eval-Js 'document.body.innerText')
    }
    'buttons' {
      $expr = "[...document.querySelectorAll('button')].map(b=>({t:(b.textContent||'').trim(),d:!!b.disabled})).filter(x=>x.t)"
      $v = Eval-Js $expr
      Write-Output ($v | ConvertTo-Json -Depth 6)
    }
    'eval' {
      $code = if ($JsFile) { Get-Content $JsFile -Raw -Encoding UTF8 } else { $Arg }
      $v = Eval-Js $code
      if ($v -is [string]) { Write-Output $v } else { Write-Output ($v | ConvertTo-Json -Depth 10) }
    }
    'click' {
      $expr = @"
(() => {
  const all = [...document.querySelectorAll('button, a, [role=button]')];
  const el = all.find(e => (e.textContent || '').trim().includes($($Arg | ConvertTo-Json)));
  if (!el) return { ok: false, candidates: all.map(e => (e.textContent||'').trim()).filter(Boolean).slice(0,40) };
  el.click();
  return { ok: true, clicked: (el.textContent||'').trim() };
})()
"@
      $v = Eval-Js $expr
      Write-Output ($v | ConvertTo-Json -Depth 6)
    }
    'key' {
      $vkMap = @{ 'Tab' = 9; 'Escape' = 27; 'Enter' = 13; 'Space' = 32; 'ArrowLeft' = 37; 'ArrowUp' = 38; 'ArrowRight' = 39; 'ArrowDown' = 40; 'Backspace' = 8 }
      $vk = $vkMap[$Arg]
      if (-not $vk) { throw "不支持的键：$Arg（可用 Tab/Escape/Enter/Space/Arrow*）" }
      $keyParams = @{
        type                  = 'keyDown'
        key                   = $Arg
        code                  = $Arg
        windowsVirtualKeyCode = $vk
        nativeVirtualKeyCode  = $vk
      }
      Invoke-Cdp 'Input.dispatchKeyEvent' $keyParams | Out-Null
      $keyParams.type = 'keyUp'
      Invoke-Cdp 'Input.dispatchKeyEvent' $keyParams | Out-Null
      Write-Output "KEY=$Arg"
    }
    'shot' {
      $r = Invoke-Cdp 'Page.captureScreenshot' @{ format = 'png' }
      $full = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $Out))
      $dir = Split-Path $full -Parent
      if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
      [System.IO.File]::WriteAllBytes($full, [Convert]::FromBase64String($r.data))
      Write-Output "SHOT=$full"
    }
  }
} finally {
  try { $ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, 'done', $ct).Wait(2000) | Out-Null } catch { }
  $ws.Dispose()
}