import { describe, expect, it } from 'vitest';

import { parseFailureText } from './parse-failure';

describe('T-34 解析失败的可读提示', () => {
  it('普通异常不暴露 Error 前缀与原始堆栈', () => {
    const text = parseFailureText(new Error('boom\n    at parse (rules.ts:12:3)'));
    expect(text.startsWith('解析失败：')).toBe(true);
    expect(text).not.toContain('Error:');
    expect(text).toContain('一行一条');
  });

  it('OCR 失败给出专门的下一步（换图或改粘贴）', () => {
    const text = parseFailureText(new Error('OCR_FAILED: tesseract not found'));
    expect(text).toContain('图片文字识别失败');
    expect(text).toContain('粘贴文本');
  });

  it('非 Error 值也能生成可读文案', () => {
    expect(parseFailureText('raw string')).toContain('解析失败：raw string');
  });
});