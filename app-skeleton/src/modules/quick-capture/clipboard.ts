// B1 · 剪贴板读取适配层
//
// 为什么不做成 Rust 命令：契约 ipc-commands.md 里没有 read_clipboard_text，
// 而 clipboard-manager 插件已在 skeleton 的 capabilities 里授权，前端可直接读。
// 按契约第 4 条「可用插件替代的不加 Rust 命令」，这里走插件，不新增命令。

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * 读剪贴板文本。
 * Tauri 里走官方插件（需要 zfk 在 capabilities 里给对应窗口 `clipboard-manager:allow-read-text`），
 * 浏览器里退回 navigator.clipboard —— 这样开发期不装 Rust 也能自测这条链路。
 */
export async function readClipboardText(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const { readText } = await import('@tauri-apps/plugin-clipboard-manager');
      return (await readText()) ?? '';
    } catch (err) {
      throw new Error(`剪贴板读取失败（桌面端）：${message(err)}`);
    }
  }

  try {
    return (await navigator.clipboard.readText()) ?? '';
  } catch {
    throw new Error('浏览器未授权读取剪贴板：可点输入框后手动 Ctrl+V 粘贴');
  }
}
