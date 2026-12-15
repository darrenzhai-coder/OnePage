// AI 上下文组装（F5.1 / F5.4：默认只发送任务结构化信息与课表，逐项可配置）
// 发送范围存 settings，键：ai.context.tasks / ai.context.courses，默认都开启。

import { getSetting, setSetting } from '../shell-api';
import { repoPort } from '../repo-port';
import { activeSemester, coursesOf } from '../../modules/semester/semester-store';
import { loadLiveState } from '../../modules/semester/live-semester-store';

export interface AiContextFlags {
  tasks: boolean;
  courses: boolean;
}

const KEY_TASKS = 'ai.context.tasks';
const KEY_COURSES = 'ai.context.courses';
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export async function loadContextFlags(): Promise<AiContextFlags> {
  const [tasks, courses] = await Promise.all([
    getSetting(KEY_TASKS).catch(() => null),
    getSetting(KEY_COURSES).catch(() => null),
  ]);
  return { tasks: tasks !== '0', courses: courses !== '0' };
}

export async function saveContextFlag(name: keyof AiContextFlags, value: boolean): Promise<void> {
  await setSetting(name === 'tasks' ? KEY_TASKS : KEY_COURSES, value ? '1' : '0');
}

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dayDiff(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`).getTime();
  const b = new Date(`${to}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

/** 组装可发送的上下文文本；不含笔记全文、附件与状态数据（F5.4 默认口径） */
export async function buildAiContext(flags: AiContextFlags): Promise<string> {
  const now = new Date();
  const today = localDate(now);
  const parts: string[] = [`今天是 ${today}（星期${WEEKDAYS[now.getDay()]}）。`];

  if (flags.tasks) {
    try {
      const all = await repoPort.getTasks();
      const active = all.filter((t) => t.status !== 'done' && !t.settled);
      const focus = active
        .filter((t) => {
          const d = t.dueDate ?? t.startDate;
          if (!d) return false;
          const diff = dayDiff(today, d);
          return diff <= 7;
        })
        .sort((a, b) => (a.dueDate ?? a.startDate ?? '').localeCompare(b.dueDate ?? b.startDate ?? ''))
        .slice(0, 20);
      if (focus.length > 0) {
        const lines = focus.map((t) => {
          const due = t.dueDate ?? t.startDate ?? '未定';
          const diff = dayDiff(today, due);
          const when = diff < 0 ? `逾期 ${-diff} 天` : diff === 0 ? '今天' : `${diff} 天后`;
          return `- ${t.title}（${due}，${when}，状态：${t.status}，进度 ${t.progress}%）`;
        });
        parts.push(`用户当前任务（仅标题与日期）：\n${lines.join('\n')}`);
      } else {
        parts.push('用户今天与未来 7 天没有待办任务。');
      }
    } catch {
      /* 数据层不可用时跳过任务上下文 */
    }
  }

  if (flags.courses) {
    try {
      const snap = await loadLiveState();
      const semester = activeSemester(snap.state);
      const courses = coursesOf(snap.state);
      if (courses.length > 0) {
        const lines = courses.map(
          (c) =>
            `- ${c.name}（周${c.weekday} 第${c.startSection}-${c.endSection} 节${
              c.location ? `，${c.location}` : ''
            }）`,
        );
        parts.push(`本学期课表（${semester.name}）：\n${lines.join('\n')}`);
      }
    } catch {
      /* 课表不可读时跳过 */
    }
  }

  return parts.join('\n\n');
}
