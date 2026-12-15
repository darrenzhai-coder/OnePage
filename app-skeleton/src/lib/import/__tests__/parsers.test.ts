// F8 导入解析验收：课程 CSV / 任务 CSV / .ics
import { describe, expect, it } from 'vitest';
import {
  normalizeDate,
  parseCourseCsv,
  parseCsv,
  parseIcs,
  parseOddEven,
  parseTaskCsv,
  parseWeekday,
} from '../parsers';

describe('CSV 基础解析', () => {
  it('支持引号、逗号、双引号转义与 CRLF', () => {
    const table = parseCsv('\uFEFF标题,备注\r\n"A,B","说 ""好"""\r\n');
    expect(table.headers).toEqual(['标题', '备注']);
    expect(table.rows[0].cells).toEqual(['A,B', '说 "好"']);
  });
});

describe('课程表 CSV', () => {
  it('中文表头 + 周一/1 两种星期写法 + 单双周', () => {
    const csv = [
      '课程名,教师,地点,星期,开始节,结束节,单双周,学分',
      '高等数学,张老师,A101,周一,1,2,全周,4',
      '大学英语,李老师,B202,3,3,4,单周,2',
    ].join('\n');
    const { courses, issues } = parseCourseCsv(csv);
    expect(issues).toEqual([]);
    expect(courses).toHaveLength(2);
    expect(courses[0]).toMatchObject({
      name: '高等数学',
      weekday: 1,
      startSection: 1,
      endSection: 2,
      oddEven: 'all',
      credits: 4,
    });
    expect(courses[1]).toMatchObject({ weekday: 3, oddEven: 'odd' });
  });

  it('缺少必需列直接报错；坏行不阻断好行', () => {
    expect(parseCourseCsv('课程名,星期\n高数,1').issues[0].message).toContain('缺少必需列');
    const mixed = ['课程名,星期,开始节,结束节', '高数,周一,1,2', ',周二,3,4', '物理,周八,5,6'].join('\n');
    const { courses, issues } = parseCourseCsv(mixed);
    expect(courses).toHaveLength(1);
    expect(issues).toHaveLength(2);
    expect(issues[0].line).toBe(3);
  });

  it('星期/单双周解析', () => {
    expect(parseWeekday('周二')).toBe(2);
    expect(parseWeekday('星期天')).toBe(7);
    expect(parseWeekday('7')).toBe(7);
    expect(parseWeekday('周八')).toBeNull();
    expect(parseOddEven('双周')).toBe('even');
    expect(parseOddEven('')).toBe('all');
  });
});

describe('任务 CSV', () => {
  it('完整字段映射（含方向/投资/权重）', () => {
    const csv = [
      '标题,类型,形态,截止日期,开始日期,结束日期,计划时长,优先级,标签,方向,投资属性,投入权重',
      '数据结构实验二,课程作业,截止型,2026/10/24,2026-10-20,,180,高,"实验, 硬课",保研,投资型,1.5',
      '英语单词复习,自习,时间块型,2026-10-22,2026-10-22,2026-10-22,30,低,日常,个人,消耗型,0.8',
    ].join('\n');
    const { tasks, issues } = parseTaskCsv(csv);
    expect(issues).toEqual([]);
    expect(tasks[0]).toMatchObject({
      title: '数据结构实验二',
      form: 'deadline',
      dueDate: '2026-10-24',
      startDate: '2026-10-20',
      planMinutes: 180,
      priority: 'high',
      direction: 'baoyan',
      investment: 'investment',
      weight: 1.5,
    });
    expect(tasks[0].tags).toEqual(['实验', '硬课']);
    expect(tasks[1]).toMatchObject({ form: 'time-block', endDate: '2026-10-22' });
    expect(issues).toHaveLength(0);
  });

  it('时间块型缺结束日期 / 截止型缺截止日期会报行号', () => {
    const csv = ['标题,形态,截止日期', '只有截止,截止型,2026-10-24', '缺结束,时间块型,2026-10-24'].join('\n');
    const { tasks, issues } = parseTaskCsv(csv);
    expect(tasks).toHaveLength(1);
    expect(issues).toHaveLength(1);
    expect(issues[0].line).toBe(3);
  });

  it('日期归一化', () => {
    expect(normalizeDate('2026/10/9')).toBe('2026-10-09');
    expect(normalizeDate('2026年10月20日')).toBe('2026-10-20');
    expect(normalizeDate('bad')).toBeUndefined();
  });
});

describe('.ics 日历', () => {
  it('解析 SUMMARY/DTSTART/DESCRIPTION/LOCATION，跳过取消事件', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:1',
      'SUMMARY:数据结构考试',
      'DTSTART;TZID=Asia/Shanghai:20261028T090000',
      'DESCRIPTION:带计算器',
      'LOCATION:教三 301',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:2',
      'SUMMARY:已取消事件',
      'DTSTART:20261030',
      'STATUS:CANCELLED',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const { events, issues } = parseIcs(ics);
    expect(issues).toEqual([]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      title: '数据结构考试',
      date: '2026-10-28',
      description: '带计算器',
      location: '教三 301',
    });
  });

  it('缺少 SUMMARY 的事件记问题', () => {
    const ics = ['BEGIN:VEVENT', 'DTSTART:20261030', 'END:VEVENT'].join('\n');
    const { events, issues } = parseIcs(ics);
    expect(events).toHaveLength(0);
    expect(issues).toHaveLength(1);
  });
});
