// B2 · 样本集自测：字段级准确率
//
// 这是 jcy.md B2 第 6 条要求的东西：「样本集 team 自制 10–20 张，写自测脚本记录字段级准确率
// （标题/截止/课程），目标 ≥60%」。
//
// 说明（要写进 SELF_TEST.md）：
// - 当前样本是我按「真实通知/课表的形态」手写的文本（不是截图的 OCR 结果），
//   规则与样本同源，所以这里的准确率会偏高；接入真 OCR 后必须用真实截图重跑一次。
// - 计分口径：只对 expected.json 里显式声明的字段计分，缺项不计入分母（避免为没写的字段刷分）。

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractCandidates } from './rules';
import type { IngestCandidate } from './rules';

const FIXTURE_DIR = new URL('../../../fixtures/ocr-samples/', import.meta.url);
const NOW = new Date(2026, 9, 20, 9, 0, 0);

interface Check {
  index: number;
  title?: string;
  dueDate?: string;
  courseName?: string;
}
interface Sample {
  count: number;
  check: Check[];
}
type Expected = Record<string, Sample | string | string[]>;

function readText(name: string): string {
  return readFileSync(fileURLToPath(new URL(name, FIXTURE_DIR)), 'utf8');
}

function readExpected(): Expected {
  return JSON.parse(readFileSync(fileURLToPath(new URL('expected.json', FIXTURE_DIR)), 'utf8')) as Expected;
}

describe('样本集 · 字段级准确率', () => {
  it('逐字段比对并统计准确率', () => {
    const expected = readExpected();
    const courses = (expected['_课程表'] as string[]) ?? [];

    let fieldTotal = 0;
    let fieldHit = 0;
    const lines: string[] = [];

    for (const [name, spec] of Object.entries(expected)) {
      if (name.startsWith('_')) continue;
      const sample = spec as Sample;
      const candidates: IngestCandidate[] = extractCandidates(readText(name), {
        importDate: '2026-10-20',
        courses,
        now: NOW,
      });

      let sampleHit = 0;
      let sampleTotal = 0;
      const misses: string[] = [];

      for (const check of sample.check) {
        const candidate = candidates[check.index];
        for (const field of ['title', 'dueDate', 'courseName'] as const) {
          const want = check[field];
          if (want === undefined) continue;
          sampleTotal += 1;
          const got = candidate ? candidate[field] : undefined;
          if (got === want) sampleHit += 1;
          else misses.push(`#${check.index}.${field} 期望「${want}」实得「${String(got)}」`);
        }
      }

      fieldTotal += sampleTotal;
      fieldHit += sampleHit;
      const countOk = candidates.length === sample.count;
      lines.push(
        `${name}  条数 ${candidates.length}/${sample.count}${countOk ? '' : ' ✗'}` +
          `  字段 ${sampleHit}/${sampleTotal}` +
          (misses.length > 0 ? `\n    ${misses.join('\n    ')}` : ''),
      );

      expect(candidates.length, `${name} 的条目数不对`).toBe(sample.count);
    }

    const accuracy = fieldTotal === 0 ? 0 : fieldHit / fieldTotal;
    // 留一份可粘贴到 SELF_TEST.md 的记录
    console.log(
      `\n[字段级准确率] 样本 ${Object.keys(expected).filter((k) => !k.startsWith('_')).length} 个 · ` +
        `命中 ${fieldHit}/${fieldTotal} = ${(accuracy * 100).toFixed(1)}%\n` +
        lines.join('\n'),
    );

    expect(accuracy, '字段级准确率低于 60% 的验收线').toBeGreaterThanOrEqual(0.6);
  });
});
