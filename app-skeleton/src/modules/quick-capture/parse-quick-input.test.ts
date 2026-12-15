import { describe, expect, it } from 'vitest';
import { buildTaskInput, parseCnNumber, parseQuickInput } from './parse-quick-input';

// 固定时钟：2026-10-20 是周二 → 本周一 10-19，本周五 10-23。
const NOW = new Date(2026, 9, 20, 9, 0, 0);

describe('parseCnNumber', () => {
  it('解析阿拉伯与中文数字', () => {
    expect(parseCnNumber('3')).toBe(3);
    expect(parseCnNumber('十')).toBe(10);
    expect(parseCnNumber('十一')).toBe(11);
    expect(parseCnNumber('二十三')).toBe(23);
    expect(parseCnNumber('三十一')).toBe(31);
    expect(parseCnNumber('两')).toBe(2);
    expect(parseCnNumber('九')).toBe(9);
  });

  it('无法解析时返回 null 而不是 NaN', () => {
    expect(parseCnNumber('')).toBeNull();
    expect(parseCnNumber('abc')).toBeNull();
  });
});

describe('parseQuickInput · 日期', () => {
  it('相对词：明天', () => {
    const d = parseQuickInput('交高数作业 明天', NOW);
    expect(d.title).toBe('交高数作业');
    expect(d.dueDate).toBe('2026-10-21');
  });

  it('相对词：今天 / 后天', () => {
    expect(parseQuickInput('复盘 今天', NOW).dueDate).toBe('2026-10-20');
    expect(parseQuickInput('交材料 后天', NOW).dueDate).toBe('2026-10-22');
  });

  it('X月Y日（含中文数字）', () => {
    expect(parseQuickInput('10月8日 交报告', NOW).dueDate).toBe('2026-10-08');
    expect(parseQuickInput('十月八号 交报告', NOW).dueDate).toBe('2026-10-08');
  });

  it('M/D 与 M-D 简写', () => {
    expect(parseQuickInput('11/2 体测', NOW).dueDate).toBe('2026-11-02');
    expect(parseQuickInput('11-2 体测', NOW).dueDate).toBe('2026-11-02');
  });

  it('过去的月日自动算到明年', () => {
    // 3 月 1 日比「今天 − 半年」还早，说明说的是明年
    expect(parseQuickInput('3月1日 注册', NOW).dueDate).toBe('2027-03-01');
  });

  it('周几不带前缀时取最近的一个', () => {
    // 周二说「周五」= 本周五
    expect(parseQuickInput('交实验报告 周五', NOW).dueDate).toBe('2026-10-23');
    // 周二说「周一」= 本周一已过，顺延到下周
    expect(parseQuickInput('组会 周一', NOW).dueDate).toBe('2026-10-26');
  });

  it('下周X 精确落在下周', () => {
    expect(parseQuickInput('下周一 体检', NOW).dueDate).toBe('2026-10-26');
    expect(parseQuickInput('下周三 答辩', NOW).dueDate).toBe('2026-10-28');
  });

  it('周几 + 前 把「前」一起吃掉', () => {
    const d = parseQuickInput('周五前交实验报告', NOW);
    expect(d.dueDate).toBe('2026-10-23');
    expect(d.title).toBe('交实验报告');
  });

  it('ISO 日期', () => {
    expect(parseQuickInput('2026-11-11 交论文', NOW).dueDate).toBe('2026-11-11');
  });
});

describe('parseQuickInput · 时间', () => {
  it('24 小时制', () => {
    const d = parseQuickInput('15:30 开组会', NOW);
    expect(d.dueTime).toBe('15:30');
    expect(d.title).toBe('开组会');
  });

  it('中文时段与半点', () => {
    expect(parseQuickInput('下午三点半 面试', NOW).dueTime).toBe('15:30');
    expect(parseQuickInput('晚上8点 聚餐', NOW).dueTime).toBe('20:00');
    expect(parseQuickInput('凌晨12点 抢票', NOW).dueTime).toBe('00:00');
    expect(parseQuickInput('中午12点 班会', NOW).dueTime).toBe('12:00');
  });

  it('「2小时」不能被当成时间', () => {
    const d = parseQuickInput('复习2小时', NOW);
    expect(d.dueTime).toBeUndefined();
    expect(d.title).toBe('复习2小时');
  });

  it('日期与时间同时出现', () => {
    const d = parseQuickInput('明天 10:00 交作业', NOW);
    expect(d.dueDate).toBe('2026-10-21');
    expect(d.dueTime).toBe('10:00');
    expect(d.title).toBe('交作业');
  });
});

describe('parseQuickInput · 标题清洗', () => {
  it('剥离寒暄前缀', () => {
    expect(parseQuickInput('记得交作业', NOW).title).toBe('交作业');
    expect(parseQuickInput('提醒我买打印纸', NOW).title).toBe('买打印纸');
  });

  it('剥离截止标记', () => {
    const d = parseQuickInput('截止 10/8 交报告', NOW);
    expect(d.title).toBe('交报告');
    expect(d.dueDate).toBe('2026-10-08');
    expect(d.signals).toContain('截止词');
  });

  it('只有日期没有标题时 title 为空（交给 UI 拦截）', () => {
    expect(parseQuickInput('明天', NOW).title).toBe('');
  });

  it('纯标题不带日期', () => {
    const d = parseQuickInput('写周报', NOW);
    expect(d.title).toBe('写周报');
    expect(d.dueDate).toBeUndefined();
  });
});

describe('buildTaskInput', () => {
  it('把 TaskInput 的 9 个必填字段一次填满', () => {
    const draft = parseQuickInput('明天 交作业', NOW);
    const input = buildTaskInput(draft, NOW);
    expect(input.title).toBe('交作业');
    expect(input.form).toBe('deadline');
    expect(input.dueDate).toBe('2026-10-21');
    expect(input.typeId).toBe('type-other');
    expect(input.priority).toBe('medium');
    expect(input.weight).toBe(1);
    expect(input.skillTags).toEqual([]);
    expect(input.subtasks).toEqual([]);
    expect(input.tags).toEqual([]);
    expect(input.crossSemester).toBe(false);
    expect(input.status).toBe('not-started');
    // 截止型不写 startDate：甘特左端由「截止 − 计划时长」推出（规格 F2.1）
    expect(input.startDate).toBeUndefined();
  });

  it('解析信号写进 notes，方便事后核对', () => {
    const input = buildTaskInput(parseQuickInput('周五前交报告', NOW), NOW);
    expect(input.notes).toContain('2026-10-23');
  });
});
