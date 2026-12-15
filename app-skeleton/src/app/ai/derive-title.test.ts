// deriveTaskTitle 的规则单测：客套句跳过、列表项优先、句子截断、兜底。
import { describe, expect, it } from 'vitest';
import { deriveTaskTitle } from './derive-title.ts';

describe('deriveTaskTitle', () => {
  it('跳过客套首行，取第一个列表项', () => {
    const text = '好的，我帮你整理了今天的三件事：\n- 复习高等数学第 3 章\n- 写实验报告\n- 背单词';
    expect(deriveTaskTitle(text)).toBe('复习高等数学第 3 章');
  });

  it('支持有序列表与中文顿号前缀', () => {
    expect(deriveTaskTitle('1、提交物理实验报告\n2、预习下一章')).toBe('提交物理实验报告');
    expect(deriveTaskTitle('1. 提交物理实验报告')).toBe('提交物理实验报告');
  });

  it('剥离 Markdown 加粗与行内代码', () => {
    expect(deriveTaskTitle('- **明天 18:00 前**交课程设计')).toBe('明天 18:00 前交课程设计');
    expect(deriveTaskTitle('- 运行 `npm test` 并修复失败')).toBe('运行 npm test 并修复失败');
  });

  it('无列表项时取第一个非客套行的首个句子', () => {
    const text = '根据你的安排，今晚建议先写数学作业。写完后再背 30 个单词。';
    expect(deriveTaskTitle(text)).toBe('今晚建议先写数学作业');
  });

  it('客套句以冒号收尾时即使较长也跳过', () => {
    const text = '没问题，下面是我为你整理的本周学习计划与建议：\n周一完成英语阅读';
    expect(deriveTaskTitle(text)).toBe('周一完成英语阅读');
  });

  it('忽略代码块及其内容与分隔线', () => {
    const text = '```\n一些代码\n```\n---\n记得周五前交作业';
    expect(deriveTaskTitle(text)).toBe('记得周五前交作业');
  });

  it('去掉末尾标点并截断到 40 字', () => {
    const long = `- ${'很长的任务描述'.repeat(8)}。`;
    const result = deriveTaskTitle(long);
    expect(result.length).toBeLessThanOrEqual(41); // 40 字 + 省略号
    expect(result.endsWith('…')).toBe(true);
  });

  it('空内容与纯客套内容都走兜底', () => {
    expect(deriveTaskTitle('')).toBe('AI 建议任务');
    expect(deriveTaskTitle('\n\n  \n')).toBe('AI 建议任务');
  });

  it('标题行（#）也会被剥前缀后作为候选', () => {
    expect(deriveTaskTitle('## 本周复习计划\n具体按课表执行即可')).toBe('本周复习计划');
  });
});
