import { describe, it, expect } from 'vitest';
import { filterCustomCss, scopeCssForPreview, MAX_CUSTOM_CSS_BYTES } from './css-filter';

describe('filterCustomCss（契约 css-tokens.md 安全过滤）', () => {
  it('放行合法的变量与选择器覆盖', () => {
    const css = `:root { --app-primary: #2563eb; }
.sidebar { background: var(--app-surface); border-radius: var(--app-radius-md); }`;
    expect(filterCustomCss(css).ok).toBe(true);
  });

  it('拒绝 @import', () => {
    expect(filterCustomCss('@import url(evil.css);').ok).toBe(false);
    expect(filterCustomCss('@IMPORT "x.css";').ok).toBe(false);
  });

  it('拒绝 url(http/https) 与协议相对 url', () => {
    expect(filterCustomCss('a{background:url(http://evil.com/x.png)}').ok).toBe(false);
    expect(filterCustomCss("a{background: url( 'https://evil.com/x.png' )}").ok).toBe(false);
    expect(filterCustomCss('a{background:url(//evil.com/x.png)}').ok).toBe(false);
  });

  it('拒绝 expression / javascript: / behavior / -moz-binding', () => {
    expect(filterCustomCss('a{width:expression(alert(1))}').ok).toBe(false);
    expect(filterCustomCss('a{background:javascript:alert(1)}').ok).toBe(false);
    expect(filterCustomCss('a{behavior:url(x.htc)}').ok).toBe(false);
    expect(filterCustomCss('a{-moz-binding:url(x.xml)}').ok).toBe(false);
  });

  it('拒绝 </style> 逃逸与 < 注入', () => {
    expect(filterCustomCss('a{}</style><script>alert(1)</script>').ok).toBe(false);
  });

  it('拒绝超过 200KB 与空内容', () => {
    expect(filterCustomCss('a{ color: red }' + ' '.repeat(MAX_CUSTOM_CSS_BYTES)).ok).toBe(false);
    expect(filterCustomCss('   ').ok).toBe(false);
  });

  it('放行 data: 图片（本地内联资源）', () => {
    expect(filterCustomCss('a{background:url(data:image/png;base64,iVBOR)}').ok).toBe(true);
  });
});

describe('scopeCssForPreview（预览只在设置页内生效）', () => {
  it(':root 变量映射到作用域类', () => {
    const out = scopeCssForPreview(':root{--app-primary:#000;}');
    expect(out).toContain('.css-preview-scope{--app-primary:#000;}');
  });

  it('普通选择器加作用域前缀，多选择器分别处理', () => {
    const out = scopeCssForPreview('.a, .b > .c{color:red}');
    expect(out).toContain('.css-preview-scope .a, .css-preview-scope .b > .c{color:red}');
  });

  it('@media 内部规则同样加前缀', () => {
    const out = scopeCssForPreview('@media (max-width:600px){.a{color:red}}');
    expect(out).toContain('@media (max-width:600px){.css-preview-scope .a{color:red}}');
  });

  it('@keyframes 原样放行', () => {
    const out = scopeCssForPreview('@keyframes spin{from{opacity:0}}');
    expect(out).toContain('@keyframes spin{from{opacity:0}}');
  });
});
