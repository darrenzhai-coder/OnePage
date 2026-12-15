// 轻量 Markdown 渲染（AI 气泡专用，零依赖）
// 支持：## 标题、**加粗**、*斜体*、`行内代码`、```代码块```、- / 1. 列表、[链接](url)、段落换行
// 不追求完整 CommonMark，只覆盖 LLM 常见输出，保证观感即可。

import { Fragment, type ReactNode } from 'react';
import styles from './Markdown.module.css';

function renderInline(text: string, keyBase: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // 顺序：行内代码 | 链接 | 加粗 | 斜体
  const re = /(`[^`]+`)|(\[[^\]]*\]\([^)]*\))|(\*\*[^*]+\*\*)|(\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyBase}-${k++}`;
    if (token.startsWith('`')) {
      nodes.push(<code key={key} className={styles.code}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('[')) {
      const label = token.slice(1, token.indexOf(']'));
      const url = token.slice(token.indexOf('(') + 1, -1);
      nodes.push(
        <a key={key} className={styles.link} href={url} target="_blank" rel="noreferrer">
          {label}
        </a>,
      );
    } else if (token.startsWith('**')) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = m.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export default function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  // 先按代码围栏切大块
  const parts = text.split(/```/);
  parts.forEach((part, pi) => {
    if (pi % 2 === 1) {
      // 代码块：首行若是语言名则去掉
      const lines = part.replace(/^\n+|\n+$/g, '').split('\n');
      if (lines.length > 1 && /^[\w-]+$/.test(lines[0])) lines.shift();
      blocks.push(
        <pre key={`pre-${pi}`} className={styles.pre}>
          <code>{lines.join('\n')}</code>
        </pre>,
      );
      return;
    }
    const lines = part.split('\n');
    let list: { ordered: boolean; items: string[] } | null = null;
    const flushList = (key: string): void => {
      if (!list) return;
      const items = list.items.map((it, i) => <li key={i}>{renderInline(it, `${key}-${i}`)}</li>);
      blocks.push(
        list.ordered ? (
          <ol key={key} className={styles.list}>{items}</ol>
        ) : (
          <ul key={key} className={styles.list}>{items}</ul>
        ),
      );
      list = null;
    };
    lines.forEach((raw, li) => {
      const line = raw.trimEnd();
      const key = `p-${pi}-${li}`;
      const ul = /^\s*[-*•]\s+/.exec(line);
      const ol = /^\s*\d+[.、]\s+/.exec(line);
      if (ul || ol) {
        const ordered = Boolean(ol);
        const content = line.slice((ul ?? ol)![0].length);
        if (!list || list.ordered !== ordered) {
          flushList(`${key}-f`);
          list = { ordered, items: [] };
        }
        list.items.push(content);
        return;
      }
      flushList(`${key}-f`);
      if (!line.trim()) return;
      const h = /^(#{1,4})\s+(.*)$/.exec(line);
      if (h) {
        blocks.push(
          <div key={key} className={styles.heading} data-level={h[1].length}>
            {renderInline(h[2], key)}
          </div>,
        );
        return;
      }
      blocks.push(<p key={key} className={styles.para}>{renderInline(line, key)}</p>);
    });
    flushList(`end-${pi}`);
  });
  return (
    <div className={styles.md}>
      {blocks.map((b, i) => (
        <Fragment key={i}>{b}</Fragment>
      ))}
    </div>
  );
}
