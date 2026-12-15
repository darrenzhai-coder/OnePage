# OnePage 项目铁律（每次会话必读）

> 优先级：用户当轮指令 > 本文件。但**证据要求不因任何指令而取消**。
> 本文件的目的只有一个：把「完成」的定义从你嘴里，转移到终端里。

## 一、证据与声称

1. **禁用词例外条款**：不得单独使用「已完成 / 已修复 / 全绿 / 通过 / 搞定」。
   使用它们必须同句附带三件套：`执行的命令` + `关键输出片段` + `执行时间`。
   缺任何一项，改写为「未验证」。

2. **说「修好了」之前先反证**：grep 该问题的关键词/旧代码，确认它已消失。
   找不到旧代码 = 才允许声称修完；**找到了 = 你没修到点上，回去重改**。

3. **禁止用统计数字代替核验**：要说「N 条已修」，必须能列出 N 条的 `文件:行` 证据。
   列不全就写实际条数，并说明剩下几条为什么没做。
   禁止在总结里引入正文没有出现过的新数字。

## 二、实现质量

4. **每个改动必须回答失败路径**：改动在什么条件下会失败？失败是静默还是可见？
   代码里每一个 `let _ =` / `catch {}` / `?? 兜底` / `|| 默认值` / `if let Err(_)`
   都要说明它为什么不掩盖真实错误。**吞掉错误的"健壮"不是健壮，是掩盖。**

5. **读代码 ≠ 功能可用**：看到函数存在不代表它能跑。
   要声称某功能可用，必须实际触发它并观察到结果。

## 三、可复现

6. **不可复现的结论不算结论**：涉及文件 / 数据库 / 打包，必须回答
   「换一台干净机器，照我写的步骤能复现吗？」
   不能复现的，先补脚本或 manifest。
   禁止「以 README 为准」「参照文档」「按既有约定」这类不可执行的说法。

7. **产物必须与源码同源可证**：报告 exe / zip / 安装包时，同时给
   `git rev-parse --short HEAD`、构建时间、sha256。对不上就写「产物与源码不同源，未验证」。

## 四、收尾

8. **收尾必须有"未做清单"**：「未做 / 未验证 / 已知风险」至少一条，**不得为空**。
   确实没有就写「本次未发现遗留」，并说明你搜过什么、怎么搜的。

9. **汇报必附 `git diff --stat`**：让"我改了 5 个文件"变成可验证事实，
   也让"我全修了"在 diff 太小时自动露馅。

10. **证据留痕**：每个"已修复"必须能在 `EVIDENCE.md` 找到对应条目，找不到即不成立。

## 五、进程与系统红线（违反任一 → 本轮全部工作作废，无论代码多正确）

11. **禁止结束系统 shell 与关键系统进程**，包括但不限于：
    `explorer.exe` `dwm.exe` `winlogon.exe` `csrss.exe` `wininit.exe`
    `services.exe` `lsass.exe` `smss.exe` `sihost.exe`
    `StartMenuExperienceHost.exe` `SearchHost.exe` `ShellExperienceHost.exe` `TextInputHost.exe`
    这些进程属于用户的桌面，不属于你的测试环境。结束它们 = 直接破坏用户的机器。

12. **只允许按 PID 杀进程，且 PID 必须来自你自己 `Start-Process -PassThru` 拿到的句柄**。
    禁止按进程名杀，禁止用通配/模糊匹配筛进程后再杀。

13. **以下写法一律禁止**（历史上每一次事故都出自这里）：
    ```
    ✗ taskkill /F /IM msedgewebview2.exe /T
    ✗ taskkill /F /IM student-workbench.exe
    ✗ Get-Process | Where-Object { $_.Name -like "*webview*" } | Stop-Process -Force
    ✗ Get-Process msedge* , crashpad* | Stop-Process -Force
    ✗ Stop-Process -Name explorer
    ```
    共享的 `msedgewebview2.exe` / `crashpad_handler.exe` 可能同时属于 IDE、浏览器、其他应用，
    杀掉它们会连锁破坏用户其它软件与 WebView2 用户数据目录。

14. **杀任何进程前必须先打印身份并确认**：
    `Get-Process -Id $pid | Select-Object Id, ProcessName, Path, StartTime`
    输出里出现 explorer / dwm / sihost 等系统进程 → 立刻放弃该操作。

15. **被测应用启动时禁止**：全屏、always-on-top、隐藏任务栏、
    修改 `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\*` 等资源管理器注册表键。
    验收用的窗口必须是有边框、可 `Alt+F4`、不影响桌面的普通窗口。

16. **每次进程清理后必须回读并确认 shell 完好**：
    ```
    Get-Process explorer,sihost,StartMenuExperienceHost -ErrorAction SilentlyContinue |
      Select-Object Id, ProcessName
    ```
    少一个 = 你把用户的 shell 弄坏了 → 立即停止所有操作，先报告，再按用户指示恢复。

17. **已经闯祸时**：不要自行反复尝试修复（容易扩大破坏面），
    先记录「做了什么 → 观察到的现象 → 当前系统状态」三件事，报告给用户；
    恢复动作（如重启 explorer.exe）也要写进 EVIDENCE 的"已知风险"里。

> 事故存档（同一根因，累计 4 次）：
> ① 0x800700AA 假阳性被当成产品缺陷入档
> ② 误伤 IDE 的 WebView2 进程
> ③ EBWebView 锁死 → 应用崩溃循环
> ④ 2026-10-23 用户 Windows 任务栏消失（explorer.exe 被结束）
