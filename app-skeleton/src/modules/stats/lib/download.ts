// CSV 下载：优先走浏览器/WebView 的 Blob 下载；失败时由页面降级为「复制文本」。
// 说明：v1.0a 契约没有「保存文件」IPC 命令，因此这里不依赖任何新依赖；
// 打包后若 WebView2 拦截 Blob 下载，页面会给出可复制的原始文本（见 DEV_NOTES 待办）。

export interface DownloadResult {
  ok: boolean;
  reason?: string;
}

export function downloadTextFile(
  filename: string,
  text: string,
  mime = 'text/csv;charset=utf-8',
): DownloadResult {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
