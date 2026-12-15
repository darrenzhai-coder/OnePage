# 环境检查使用说明

## 运行

在项目根目录打开 PowerShell：

    powershell -ExecutionPolicy Bypass -File scripts/check-env.ps1

或右键 check-env.ps1 → 使用 PowerShell 运行。

## 输出

- [PASS] 绿：该项通过；
- [FAIL] 红：按提示安装；全部通过后退出码为 0。

## 各项安装指引

| 项 | 安装方式 |
|---|---|
| Node.js 18+ | 官网 LTS（推荐 20 或 22） |
| pnpm | npm i -g pnpm |
| Rust | 安装 rustup，默认 stable-msvc；命令：rustup default stable-msvc |
| MSVC C++ 工具 | 安装 Visual Studio Build Tools 2022，勾选「使用 C++ 的桌面开发」 |
| WebView2 | Win11 自带；若缺失下载 Evergreen Runtime |

## 通过后

把运行结果截图发到群里，并执行：

    cd app-skeleton
    pnpm install
    pnpm tauri dev

首次 Rust 编译约 3~10 分钟；窗口出现后按 smoke.md 做冒烟。