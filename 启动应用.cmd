@echo off
rem 寸页流年 · OnePage 快速启动
rem 已在运行则直接退出；有编译产物则直接启动 exe + 前端可加载性自检；否则回退 tauri dev
setlocal enabledelayedexpansion
set "ROOT=%~dp0"
set "EXE_RELEASE=%ROOT%app-skeleton\src-tauri\target\release\student-workbench.exe"
set "EXE_DEBUG=%ROOT%app-skeleton\src-tauri\target\debug\student-workbench.exe"

tasklist /fi "imagename eq student-workbench.exe" | find /i "student-workbench.exe" >nul
if %errorlevel%==0 (
    echo [OnePage] 应用已在运行
    exit /b 0
)

rem 优先使用 release（内嵌前端，可独立运行）
if exist "%EXE_RELEASE%" (
    echo [OnePage] 启动 release: %EXE_RELEASE%
    start "" "%EXE_RELEASE%"
    call :wait_healthy
    exit /b 0
)

rem debug 产物在 tauri dev 模式下编译，需配合 vite dev server，不可独立启动
rem 因此无 release 时一律回退 tauri dev
echo [OnePage] 未找到 release 产物，使用 tauri dev 启动
cd /d "%ROOT%app-skeleton"
call pnpm.cmd tauri dev
exit /b 0

rem BUG-013 防线：release 产物启动后轮询「前端心跳」（app.lastBootAt，AppShell 挂载时写入
rem settings 表）——心跳出现 = 前端已加载 + DB 已就绪；超时 = 疑似坏产物（裸 cargo build 产出
rem 的 exe 前端指向 dev server，用户侧白屏）。判据：release 产物启动后 sw.db 必须被创建且
rem 心跳必须出现，否则视为坏产物。
:wait_healthy
where python >nul 2>&1
if not errorlevel 1 (
    set /a TRIES=0
    :wait_loop
    set /a TRIES+=1
    if !TRIES! gtr 20 goto wait_fail
    rem ping 等待约 3 秒（timeout 在重定向/无交互环境下报错失效）
    ping -n 4 127.0.0.1 >nul
    tasklist /fi "imagename eq student-workbench.exe" | find /i "student-workbench.exe" >nul
    if errorlevel 1 (
        echo [OnePage] 错误：应用进程已退出（启动崩溃），请查看 %%TEMP%%\onepage-crash.log
        exit /b 1
    )
    python "%ROOT%scripts\check-db-heartbeat.py" >nul 2>&1
    if errorlevel 1 goto wait_loop
    echo [OnePage] 自检通过：前端已加载，数据库就绪
    python "%ROOT%scripts\check-db-heartbeat.py"
    exit /b 0
)
echo [OnePage] 未检测到 python，跳过前端自检（应用已启动）
exit /b 0

:wait_fail
echo [OnePage] 警告：60 秒内未检测到前端心跳（app.lastBootAt）
echo   若窗口白屏：产物可能为裸 cargo build --release 产出（前端指向 dev server）。
echo   请用 pnpm tauri build --no-bundle 重新构建，或改用 pnpm tauri dev 启动。
exit /b 1
