// 自定义 CSS 安全过滤（CherryStudio 兼容，契约 contracts/css-tokens.md 第 2 条）
// 规则：整份拒绝，不局部剔除。命中任一危险模式即返回失败原因。

export interface CssFilterResult {
  ok: boolean;
  reason?: string;
}

export const MAX_CUSTOM_CSS_BYTES = 200 * 1024; // 200KB

interface BanRule {
  pattern: RegExp;
  label: string;
}

// 顺序即提示优先级；正则需容忍空白/注释穿插的常见绕过写法
const BAN_RULES: BanRule[] = [
  { pattern: /@import\b/i, label: '@import（禁止外部引入）' },
  { pattern: /url\s*\(\s*(['"]?)\s*https?:/i, label: 'url(http/https)（禁止外部资源）' },
  { pattern: /url\s*\(\s*(['"]?)\s*\/\//i, label: 'url(//)（禁止协议相对外部资源）' },
  { pattern: /expression\s*\(/i, label: 'expression()（禁止 IE 表达式）' },
  { pattern: /javascript\s*:/i, label: 'javascript: 伪协议' },
  { pattern: /behavior\s*:/i, label: 'behavior 属性' },
  { pattern: /-moz-binding/i, label: '-moz-binding' },
  { pattern: /<\/style/i, label: '</style>（禁止样式逃逸）' },
  { pattern: /</, label: '< 字符（防 HTML 注入）' },
];

export function filterCustomCss(css: string): CssFilterResult {
  if (typeof css !== 'string') return { ok: false, reason: '内容为空' };
  const bytes = new TextEncoder().encode(css).length;
  if (bytes > MAX_CUSTOM_CSS_BYTES) {
    return { ok: false, reason: `文件超过 200KB 限制（当前 ${(bytes / 1024).toFixed(1)}KB）` };
  }
  if (css.trim().length === 0) return { ok: false, reason: '内容为空' };
  for (const rule of BAN_RULES) {
    if (rule.pattern.test(css)) {
      return { ok: false, reason: `包含被禁止的内容：${rule.label}` };
    }
  }
  return { ok: true };
}

// 预览作用域改写：把选择器限制在 .css-preview-scope 内（契约：预览只在设置页内生效）。
// 简易实现：处理规则顶层选择器与 @media 嵌套；:root/html/body 映射为作用域类。
const PREVIEW_SCOPE = '.css-preview-scope';

function scopeSelector(selector: string): string {
  return selector
    .split(',')
    .map((part) => {
      const s = part.trim();
      if (!s) return s;
      if (/^(:root|html|body)\b/.test(s)) {
        // :root / html / body 的变量与属性落到作用域节点上
        return s.replace(/^(:root|html|body)/, PREVIEW_SCOPE);
      }
      return `${PREVIEW_SCOPE} ${s}`;
    })
    .join(', ');
}

export function scopeCssForPreview(css: string): string {
  // 非递归解析：按 } 切分顶层块，@media 内部再做一层同样处理
  const transformBlock = (block: string): string => {
    const braceIdx = block.indexOf('{');
    if (braceIdx === -1) return block;
    const prelude = block.slice(0, braceIdx).trim();
    const body = block.slice(braceIdx + 1);
    if (/^@(media|supports)\b/i.test(prelude)) {
      // @media/@supports：body 内是嵌套规则，递归处理到下一层选择器
      return `${prelude}{${scopeInner(body)}}`;
    }
    if (/^@(keyframes|font-face|page)\b/i.test(prelude)) {
      return `${prelude}{${body}}`; // 原样放行
    }
    return `${scopeSelector(prelude)}{${body}}`;
  }

  const scopeInner = (inner: string): string => {
    return inner
      .split('}')
      .map((chunk) => (chunk.trim() ? transformBlock(chunk) + '}' : chunk))
      .join('\n');
  };

  return scopeInner(css);
}
