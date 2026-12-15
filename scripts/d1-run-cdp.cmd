@echo off
rem d1-run-cdp.cmd —— 由 explorer.exe 启动（在 agent 的 job 之外），
rem 设置 WebView2 远程调试端口后启动应用。
rem 不要由 agent 的 Start-Process 直接启动 exe：那种方式下 WebView2 会报 0x8000FFFF。
setlocal
set "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222"
start "" "%~dp0..\release-out\student-workbench.exe"
exit /b 0