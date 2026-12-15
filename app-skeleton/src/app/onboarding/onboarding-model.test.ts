import { describe, expect, it } from 'vitest';
import {
  addDays,
  buildTaskTemplates,
  defaultSemester,
  mergeDemoIds,
  mondayOf,
  nextWeekday,
  parseDemoIds,
  parseProgress,
  recomputeEndDate,
  serializeProgress,
} from './onboarding-model';

// 首启向导的纯逻辑：默认值推算 + 模板生成 + 进度/示例 id 的编解码。
// 这些是「90 秒建出第一份数据」的可测部分；UI 行为另见 EVIDENCE E37。
describe('默认学期推算（能预填就不问）', () => {
  it('秋季：9 月 → 学年跨年，index=1，起始取当周周一', () => {
    const s = defaultSemester('2026-09-16'); // 周三
    expect(s.academicYear).toBe('2026-2027');
    expect(s.index).toBe(1);
    expect(s.startDate).toBe('2026-09-14'); // 周一
    expect(s.totalWeeks).toBe(18);
    expect(s.endDate).toBe(addDays('2026-09-14', 18 * 7 - 1));
  });

  it('春季：3 月 → 学年回退一年，index=2', () => {
    const s = defaultSemester('2027-03-03');
    expect(s.academicYear).toBe('2026-2027');
    expect(s.index).toBe(2);
  });

  it('结课日期 = 起始 + 周数×7 − 1，改周数会重算', () => {
    expect(recomputeEndDate('2026-09-14', 18)).toBe(addDays('2026-09-14', 125));
    expect(recomputeEndDate('2026-09-14', 16)).toBe(addDays('2026-09-14', 111));
  });

  it('mondayOf：周日应回到上一个周一，周一返回自身', () => {
    expect(mondayOf('2026-09-13')).toBe('2026-09-07'); // 周日
    expect(mondayOf('2026-09-14')).toBe('2026-09-14'); // 周一
  });
});

describe('任务模板（不能是死数据）', () => {
  it('有课表时：模板挂到真实课程名上，且默认勾 2 条', () => {
    const t = buildTaskTemplates({
      today: '2026-09-16',
      courses: [{ name: '高等数学', weekday: 4, startSection: 1, endSection: 2 }],
    });
    expect(t[0].title).toContain('高等数学');
    expect(t[0].form).toBe('deadline');
    expect(t[0].courseName).toBe('高等数学');
    expect(t.filter((x) => x.checkedByDefault)).toHaveLength(2);
    // 时间块型模板应带上节次
    const block = t.find((x) => x.key === 'course-block');
    expect(block?.form).toBe('time-block');
    expect(block?.title).toContain('第 1-2 节');
  });

  it('没有课表时：给通用两条，仍然默认勾 2 条（不能 0 条）', () => {
    const t = buildTaskTemplates({ today: '2026-09-16', courses: [] });
    expect(t.filter((x) => x.checkedByDefault)).toHaveLength(2);
    expect(t.some((x) => x.form === 'long-term')).toBe(true);
  });

  it('每种形态都带齐校验要求的字段（时间块要起止日、长期要重复规则）', () => {
    const today = '2026-09-16';
    const t = buildTaskTemplates({
      today,
      courses: [{ name: '高等数学', weekday: 4, startSection: 1, endSection: 2 }],
    });
    for (const x of t) {
      if (x.form === 'deadline') {
        expect(x.dueDate, `${x.key} 截止型必须有 dueDate`).toBeTruthy();
      } else if (x.form === 'time-block') {
        // lib/db/validate.ts：时间块型必填 startDate + endDate
        expect(x.startDate, `${x.key} 时间块必须有 startDate`).toBeTruthy();
        expect(x.endDate, `${x.key} 时间块必须有 endDate`).toBeTruthy();
      } else {
        // 长期型：必填 开始 + 截止，且 repeatRule / crossSemester 至少一项
        expect(x.startDate, `${x.key} 长期型必须有 startDate`).toBeTruthy();
        expect(x.dueDate, `${x.key} 长期型必须有 dueDate`).toBeTruthy();
        expect(x.repeatRule, `${x.key} 长期型必须有 repeatRule`).toBeTruthy();
      }
    }
  });

  it('模板里的截止日必须落在未来（不能生成已过期的示例）', () => {
    const today = '2026-09-16';
    const t = buildTaskTemplates({
      today,
      courses: [{ name: '大学物理', weekday: 2, startSection: 3, endSection: 4 }],
    });
    for (const x of t) {
      if (x.dueDate) expect(x.dueDate > today).toBe(true);
    }
  });

  it('nextWeekday：同一天要跳到下周，不能返回今天', () => {
    expect(nextWeekday('2026-09-16', 3)).toBe('2026-09-23'); // 周三→下周三
    expect(nextWeekday('2026-09-16', 5)).toBe('2026-09-18'); // 周三→本周五
  });
});

describe('进度与示例 id（断点恢复 / 清除示例数据）', () => {
  it('进度能往返，坏数据返回 null', () => {
    const p = { step: 2, done: false };
    expect(parseProgress(serializeProgress(p))).toEqual(p);
    expect(parseProgress('not json')).toBeNull();
    expect(parseProgress('{"step":-1}')).toBeNull();
    expect(parseProgress(null)).toBeNull();
  });

  it('示例 id 列表：坏 JSON 当作空，不抛错', () => {
    expect(parseDemoIds('["a","b"]')).toEqual(['a', 'b']);
    expect(parseDemoIds('oops')).toEqual([]);
    expect(parseDemoIds('{"a":1}')).toEqual([]);
    expect(parseDemoIds('[1,2]')).toEqual([]);
  });

  it('merge 去重，保留既有顺序', () => {
    expect(mergeDemoIds(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
  });
});
