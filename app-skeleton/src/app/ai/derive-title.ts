// 从 AI 回答中提取「任务名」（P0 交互修复）。
// 背景：AI 抽屉「存为任务」曾经把回答的第一个非空行当标题，
// 结果常是「好的，我帮你整理了今天的三件事：」这类客套句。
// 规则（按顺序，命中即返回）：
//   1. 第一个 Markdown 列表项（- / * / 1. / 1、等），剥前缀后取实质内容；
//   2. 第一个非客套行的首个句子（按 。！？； 切）；
//   3. 兜底 'AI 建议任务'。

/** 客套 / 承接句开头：这类行本身不含任务名，只是引出下文 */
const POLITE_PREFIX =
  /^(好的|好嘞|好|当然|没问题|可以的|以下是|下面是|我来|让我|帮你|已为你|根据你的|根据)/;

/** Markdown 列表项前缀：-  *  •  1.  1、  1)  1） */
const LIST_ITEM = /^(?:[-*•]|\d{1,2}[.、)）])\s*(.+)$/;

/** 剥离 Markdown 行内标记，保留纯文本 */
function stripMd(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#+\s*/, '')
    .trim();
}

function isNoise(line: string): boolean {
  const plain = stripMd(line);
  if (!POLITE_PREFIX.test(plain)) return false;
  // 客套句特征：短，或以冒号收尾引出下文
  return plain.length <= 30 || /[:：]$/.test(plain);
}

/** 首个句子仍带客套从句（「根据你的安排，…」）时，剥到第一个逗号之后 */
function stripLeadingPoliteClause(s: string): string {
  if (!POLITE_PREFIX.test(s)) return s;
  const idx = s.search(/[，,]/);
  return idx >= 0 ? s.slice(idx + 1).trim() : s;
}

function truncate(s: string): string {
  const stripped = s.replace(/[。！？；，、：:,.!?\s]+$/, '');
  return stripped.length > 40 ? `${stripped.slice(0, 40)}…` : stripped;
}

export function deriveTaskTitle(content: string): string {
  const lines: string[] = [];
  let inCodeBlock = false;
  for (const raw of content.split('\n')) {
    const l = raw.trim();
    if (/^```/.test(l)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    // 丢弃代码块内容、空行、Markdown 分隔线
    if (inCodeBlock || l === '' || /^(-{3,}|\*{3,}|_{3,})$/.test(l)) continue;
    lines.push(l);
  }

  // 1) 第一个有实质内容的列表项
  for (const line of lines) {
    const m = line.match(LIST_ITEM);
    if (!m) continue;
    const candidate = stripMd(m[1]);
    if (candidate && !isNoise(candidate)) return truncate(candidate);
  }

  // 2) 第一个非客套行的首个句子（剥掉残留客套从句）
  for (const line of lines) {
    if (isNoise(line)) continue;
    const sentence = stripMd(line).split(/[。！？；!?;]/)[0]?.trim() ?? '';
    const candidate = stripLeadingPoliteClause(sentence);
    if (candidate) return truncate(candidate);
  }

  return 'AI 建议任务';
}
