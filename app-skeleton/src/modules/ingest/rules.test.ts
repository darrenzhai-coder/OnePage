import { describe, expect, it } from 'vitest';
import {
  candidateToTaskInput,
  cnNumber,
  computeConfidence,
  extractCandidates,
  extractFromBlock,
  findCourse,
  findDate,
  findTime,
  hitKeywords,
  LOW_CONFIDENCE,
  splitBlocks,
} from './rules';
import type { ExtractContext } from './rules';

// 固定时钟：2026-10-20 是周二 → 本周五 10-23，下周三 10-28
const NOW = new Date(2026, 9, 20, 9, 0, 0);
const CTX: ExtractContext = { importDate: '2026-10-20', courses: ['高等数学', '大学物理'], now: NOW };

describe('splitBlocks · 多条目切分', () => {
  it('按行切', () => {
    expect(splitBlocks('交实验报告\n复习高数')).toEqual(['交实验报告', '复习高数']);
  });

  it('按编号切，且去掉编号前缀', () => {
    expect(splitBlocks('1. 交作业\n2. 复习第三章')).toEqual(['交作业', '复习第三章']);
    expect(splitBlocks('一、交作业\n二、复习')).toEqual(['交作业', '复习']);
  });

  it('一行里塞多个编号也要拆开', () => {
    expect(splitBlocks('1. 交作业 2. 复习第三章')).toEqual(['交作业', '复习第三章']);
  });

  it('项目符号与空行', () => {
    expect(splitBlocks('- 买打印纸\n\n• 交材料\n   \n')).toEqual(['买打印纸', '交材料']);
  });
});

describe('findDate · 中文日期', () => {
  it('X月Y日 / X月Y号', () => {
    expect(findDate('10月8日交', NOW)?.date.getDate()).toBe(8);
    expect(findDate('10月8号交', NOW)?.date.getMonth()).toBe(9);
  });

  it('中文数字月份（十一月二日）', () => {
    const hit = findDate('十一月二日截止', NOW);
    expect(hit?.date.getMonth()).toBe(10);
    expect(hit?.date.getDate()).toBe(2);
  });

  it('M/D 简写', () => {
    expect(findDate('12/1 展示', NOW)?.date.getMonth()).toBe(11);
  });

  it('相对词', () => {
    expect(findDate('明天交', NOW)?.date.getDate()).toBe(21);
    expect(findDate('后天交', NOW)?.date.getDate()).toBe(22);
    expect(findDate('今晚交', NOW)?.date.getDate()).toBe(20);
  });

  it('周几（不带前缀取最近的，已过则顺延）', () => {
    expect(findDate('周五交', NOW)?.date.getDate()).toBe(23);
    expect(findDate('下周三交', NOW)?.date.getDate()).toBe(28);
  });

  it('没有日期返回 null', () => {
    expect(findDate('把这章看一下', NOW)).toBeNull();
  });

  it('cnNumber 解析', () => {
    expect(cnNumber('十')).toBe(10);
    expect(cnNumber('十一')).toBe(11);
    expect(cnNumber('二十三')).toBe(23);
    expect(cnNumber('八')).toBe(8);
  });
});

describe('findTime · 时间', () => {
  it('24 小时制', () => {
    expect(findTime('15:30 开始')?.time).toBe('15:30');
  });

  it('中文时段与半点', () => {
    expect(findTime('下午三点半')?.time).toBe('15:30');
    expect(findTime('晚上8点')?.time).toBe('20:00');
  });

  it('「2小时」不能被当成时间', () => {
    expect(findTime('复习2小时')).toBeNull();
  });
});

describe('findCourse · 课程识别', () => {
  it('方括号包裹', () => {
    expect(findCourse('【通信原理】实验三', [])).toBe('通信原理');
    expect(findCourse('《大学物理》作业', [])).toBe('大学物理');
  });

  it('命中已知课程名', () => {
    expect(findCourse('高等数学 习题3.2', ['高等数学', '大学物理'])).toBe('高等数学');
  });

  it('长课程名优先，避免被短名截胡', () => {
    expect(findCourse('大学物理实验', ['大学物', '大学物理'])).toBe('大学物理');
  });

  it('认不出就返回 undefined，不瞎猜', () => {
    expect(findCourse('周五前交材料', [])).toBeUndefined();
  });

  it('缩写暂时识别不了（已知限制，宁可漏也不误判课程）', () => {
    // 「高数」不在课程表里，自述式也要求带「课」字，所以这里必须返回 undefined。
    // 误判课程会连带去重出错（同课程+同截止会被当成重复），所以不做模糊匹配。
    expect(findCourse('高数作业', ['高等数学'])).toBeUndefined();
  });
});

describe('hitKeywords', () => {
  it('命中学业关键词', () => {
    expect(hitKeywords('提交实验报告')).toEqual(expect.arrayContaining(['实验', '报告', '提交']));
    expect(hitKeywords('买打印纸')).toHaveLength(0);
  });
});

describe('extractFromBlock · 单条抽取', () => {
  it('完整一条：课程 + 日期 + 截止词 + 关键词', () => {
    const c = extractFromBlock('【通信原理】10月8日之前提交实验报告', CTX);
    expect(c.title).toBe('提交实验报告');
    expect(c.dueDate).toBe('2026-10-08');
    expect(c.courseName).toBe('通信原理');
    expect(c.form).toBe('deadline');
    expect(c.startDate).toBe('2026-10-20');
    expect(c.confidence).toBe(1);
    expect(c.selected).toBe(true);
  });

  it('带时刻的条目', () => {
    const c = extractFromBlock('【大学物理】10月9日 15:00 提交实验报告', CTX);
    expect(c.dueDate).toBe('2026-10-09');
    expect(c.dueTime).toBe('15:00');
    expect(c.title).toBe('提交实验报告');
  });

  it('时段 → 时间块型 + 计划时长', () => {
    const c = extractFromBlock('小组展示 12/1 10:00-12:00', CTX);
    expect(c.form).toBe('time-block');
    expect(c.planMinutes).toBe(120);
    expect(c.title).toBe('小组展示');
    expect(c.dueDate).toBe('2026-12-01');
  });

  it('没有日期时置信度掉到阈值以下', () => {
    const c = extractFromBlock('把这章看一下', CTX);
    expect(c.dueDate).toBeUndefined();
    expect(c.confidence).toBeLessThan(LOW_CONFIDENCE);
  });

  it('保留原文片段，供面板并排对照', () => {
    const block = '【通信原理】10月8日之前提交实验报告';
    expect(extractFromBlock(block, CTX).rawText).toBe(block);
  });
});

describe('extractCandidates · 整段', () => {
  it('一条群通知拆成多条候选', () => {
    const raw = [
      '【通信原理】10月8日之前提交实验报告',
      '1. 高等数学 习题3.2 10/9 交',
      '2. 大学物理 复习第5章 下周三',
    ].join('\n');
    const list = extractCandidates(raw, CTX);
    expect(list).toHaveLength(3);
    expect(list.map((c) => c.courseName)).toEqual(['通信原理', '高等数学', '大学物理']);
    expect(list.map((c) => c.dueDate)).toEqual(['2026-10-08', '2026-10-09', '2026-10-28']);
  });

  it('空文本返回空数组', () => {
    expect(extractCandidates('   \n\n ', CTX)).toHaveLength(0);
  });
});

describe('candidateToTaskInput', () => {
  it('写入来源标记与解析器版本（验收要求）', () => {
    const c = extractFromBlock('【通信原理】10月8日提交实验报告', CTX);
    const input = candidateToTaskInput(c, { parserVersion: 'rules-0.1.0', source: 'image' });
    expect(input.ingestSource).toBe('image');
    expect(input.parserVersion).toBe('rules-0.1.0');
    expect(input.tags).toContain('摄入');
    expect(input.tags).toContain('课程:通信原理');
    expect(input.notes).toContain('置信度');
  });

  it('必填字段全部兜住（契约缺 typeId 默认值）', () => {
    const c = extractFromBlock('随便写点东西', CTX);
    const input = candidateToTaskInput(c, { parserVersion: 'rules-0.1.0' });
    expect(input.typeId).toBe('type-other');
    expect(input.priority).toBe('medium');
    expect(input.weight).toBe(1);
    expect(input.crossSemester).toBe(false);
    expect(input.subtasks).toEqual([]);
  });
});

describe('computeConfidence · 可解释', () => {
  it('满分档与最低档', () => {
    expect(
      computeConfidence({ hasDate: true, hasDeadlineWord: true, hasCourse: true, keywordCount: 2, titleLength: 6 }),
    ).toBe(1);
    expect(
      computeConfidence({ hasDate: false, hasDeadlineWord: false, hasCourse: false, keywordCount: 0, titleLength: 2 }),
    ).toBe(0.3);
  });

  it('叠加不会超过 1', () => {
    const v = computeConfidence({ hasDate: true, hasDeadlineWord: true, hasCourse: true, keywordCount: 9, titleLength: 40 });
    expect(v).toBeLessThanOrEqual(1);
  });
});
