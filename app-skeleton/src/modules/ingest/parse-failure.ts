// T-34：把「解析失败」转成用户可读的说明，不暴露原始异常堆栈。
// 抽成纯函数模块，便于单测（不 import React / Tauri 插件）。

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function parseFailureText(err: unknown): string {
  const detail = errorMessage(err);
  if (detail.includes('OCR_FAILED') || detail.toLowerCase().includes('tesseract')) {
    return '图片文字识别失败：图片可能不清晰，或里面没有可识别的文字。建议换一张更清晰的截图重试；也可以改用「粘贴文本」手动输入。';
  }
  return `解析失败：${detail}。可以把内容整理成一行一条、带上日期后重试。`;
}