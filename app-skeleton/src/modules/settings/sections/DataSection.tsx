// 数据设置：存储路径、手动备份/恢复（C2 命令）、F8 导入、F10 全量 JSON 导入导出
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog, save as saveDialog, ask } from '@tauri-apps/plugin-dialog';
import { readTextFile, readFile, writeTextFile } from '@tauri-apps/plugin-fs';
import type { AppDirs } from '@contracts/types';
import { importCourses, importIcs, importTaskCsv, toast, setSetting, getSetting } from '@/app/shell-api';
import { parseCourseCsv, parseCourseXlsx, parseIcs, parseTaskCsv } from '@/lib/import/parsers';
import { getExecutor, getRepos, getSchemaVersion } from '@/lib/db';
import { compareRowCounts, downloadBackup, exportAll, importAll, serializeBackup, validateBackup } from '@/lib/db/backup';
import { DEMO_TASK_IDS_KEY, parseDemoIds } from '@/app/onboarding/onboarding-model';
import styles from '../SettingsPage.module.css';

// P1：CSV 模板下载——表头 + 一行示例（带 BOM，Excel 打开中文不乱码）；
// 星期写法「周一」与数字均可（src/lib/import/parsers.ts），示例用已验证的「周一」
function downloadTemplate(kind: 'course' | 'task'): void {
  const lines =
    kind === 'course'
      ? ['课程名,教师,地点,星期,开始节,结束节', '高等数学,张老师,教一-305,周一,1,2']
      : ['标题,截止日期,计划时长,备注', '复习高等数学第三章,2026-12-20,90,图书馆'];
  const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = kind === 'course' ? '课表模板.csv' : '任务模板.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export default function DataSection() {
  const [dirs, setDirs] = useState<AppDirs | null>(null);
  const [busy, setBusy] = useState(false);
  const [counterLines, setCounterLines] = useState<string[] | null>(null);
  // P3-2：db_restore 只写标记不重启，成功后置 true → 出现「立即重启」按钮。
  const [restorePending, setRestorePending] = useState(false);
  // B1：向导建的示例任务 id 存在 settings（不加 tasks.is_demo 列，原因见 onboarding-model.ts）
  const [demoCount, setDemoCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getSetting(DEMO_TASK_IDS_KEY)
      .then((raw) => {
        if (!cancelled) setDemoCount(parseDemoIds(raw).length);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    invoke<AppDirs>('app_dirs')
      .then(setDirs)
      .catch((e) => toast(`读取存储路径失败：${String(e)}`, 'error'));
  }, []);

  const onBackup = async () => {
    setBusy(true);
    try {
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const path = await saveDialog({
        defaultPath: `${dirs?.backupDir ?? ''}\\sw-backup-${stamp}.db`,
        filters: [{ name: 'SQLite 数据库', extensions: ['db'] }],
      });
      if (!path) return;
      await invoke('db_backup', { path });
      await setSetting('backup.lastAt', new Date().toISOString());
      toast('备份完成', 'ok');
    } catch (e) {
      toast(`备份失败：${String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onRestore = async () => {
    setBusy(true);
    try {
      const path = await openDialog({
        filters: [{ name: 'SQLite 数据库', extensions: ['db'] }],
        multiple: false,
      });
      if (!path) return;
      const yes = await ask(
        '恢复将用所选备份覆盖当前全部数据（当前库会先自动备份到「文档/StudentWorkbenchBackup」），完成后需点「立即重启」生效。确定继续？',
        { title: '恢复备份', kind: 'warning' },
      );
      if (!yes) return;
      await invoke('db_restore', { path: path as string });
      setRestorePending(true);
      toast('恢复已就绪：点「立即重启」后生效', 'ok');
    } catch (e) {
      toast(`恢复失败：${String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  /* -------------------- B1 示例数据 -------------------- */
  const onClearDemo = async () => {
    setBusy(true);
    try {
      const ids = parseDemoIds(await getSetting(DEMO_TASK_IDS_KEY));
      if (ids.length === 0) {
        toast('没有记录到示例数据', 'info');
        setDemoCount(0);
        return;
      }
      const repos = await getRepos();
      let cleared = 0;
      for (const id of ids) {
        try {
          await repos.tasks.softDelete(id);
          cleared += 1;
        } catch {
          // 单条失败（已删/不存在）不阻断其余；失败条数会体现为 cleared < ids.length
        }
      }
      await setSetting(DEMO_TASK_IDS_KEY, '[]');
      setDemoCount(0);
      toast(
        cleared === ids.length
          ? `已清除 ${cleared} 条示例任务（可在回收站恢复）`
          : `已清除 ${cleared}/${ids.length} 条示例任务，其余可能已被手动删除`,
        cleared === ids.length ? 'ok' : 'warn',
      );
    } catch (e) {
      toast(`清除示例数据失败：${String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  /* -------------------- F8 导入 -------------------- */
  // 统一「选文件」入口：原生对话框；CSV / Excel / 任务 / ICS 四条链路共用。
  const pickFilePath = async (filters: { name: string; extensions: string[] }[]): Promise<string | null> => {
    const path = await openDialog({ filters, multiple: false });
    return (path as string | null) ?? null;
  };

  const readPickedFile = async (filters: { name: string; extensions: string[] }[]): Promise<string | null> => {
    const path = await pickFilePath(filters);
    if (!path) return null;
    return readTextFile(path);
  };

  const showIssues = (issues: { line: number; message: string }[]): void => {
    if (issues.length === 0) return;
    const head = issues.slice(0, 3).map((i) => (i.line > 0 ? `第 ${i.line} 行：${i.message}` : i.message));
    const more = issues.length > 3 ? `；另有 ${issues.length - 3} 条问题` : '';
    toast(`${head.join('；')}${more}`, 'warn');
  };

  const onImportCourses = async (): Promise<void> => {
    setBusy(true);
    try {
      const text = await readPickedFile([{ name: '课程表 CSV', extensions: ['csv'] }]);
      if (text === null) return;
      const { courses, issues } = parseCourseCsv(text);
      const report = await importCourses(courses, issues);
      toast(report.message, report.created > 0 ? 'ok' : 'warn');
      showIssues(report.issues);
    } catch (e) {
      toast(`课程表导入失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onImportTasks = async (): Promise<void> => {
    setBusy(true);
    try {
      const text = await readPickedFile([{ name: '任务 CSV', extensions: ['csv'] }]);
      if (text === null) return;
      const { tasks, issues } = parseTaskCsv(text);
      const report = await importTaskCsv(tasks, issues);
      toast(report.message, report.created > 0 ? 'ok' : 'warn');
      showIssues(report.issues);
    } catch (e) {
      toast(`任务导入失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onImportIcs = async (): Promise<void> => {
    setBusy(true);
    try {
      const text = await readPickedFile([{ name: 'iCalendar', extensions: ['ics'] }]);
      if (text === null) return;
      const { events, issues } = parseIcs(text);
      const report = await importIcs(events, issues);
      toast(report.message, report.created > 0 ? 'ok' : 'warn');
      showIssues(report.issues);
    } catch (e) {
      toast(`日历导入失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onImportCourseXlsx = async (): Promise<void> => {
    setBusy(true);
    try {
      const path = await pickFilePath([{ name: '课程表 Excel', extensions: ['xlsx'] }]);
      if (!path) return;
      const bytes = await readFile(path);
      const { courses, issues } = await parseCourseXlsx(bytes);
      const report = await importCourses(courses, issues);
      toast(report.message, report.created > 0 ? 'ok' : 'warn');
      showIssues(report.issues);
    } catch (e) {
      toast(`Excel 导入失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  /* -------------------- F10 全量 JSON 导入导出 -------------------- */

  const onExportJson = async (): Promise<void> => {
    setBusy(true);
    try {
      const exec = await getExecutor();
      const payload = await exportAll(exec);
      downloadBackup(payload);
      const excluded = payload.excludedKeys?.length
        ? `；已排除敏感键 ${payload.excludedKeys.length} 个`
        : '';
      toast(`已导出 JSON 备份（schema v${payload.schemaVersion}）${excluded}`, 'ok');
    } catch (e) {
      toast(`导出失败：${e instanceof Error ? e.message : String(e)}（仅桌面环境可用）`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onImportJson = async (): Promise<void> => {
    setBusy(true);
    try {
      const path = await pickFilePath([{ name: '全量备份 JSON', extensions: ['json'] }]);
      if (!path) return;
      const text = await readTextFile(path);
      const parsed: unknown = JSON.parse(text);
      validateBackup(parsed);
      const current = await getSchemaVersion();
      if (parsed.schemaVersion > current) {
        toast(`备份来自更新版本（schema v${parsed.schemaVersion} > 当前 v${current}），已中止`, 'error');
        return;
      }

      const exec = await getExecutor();
      // replace 模式会清空业务表：导入前必须先把当前数据落一份到应用数据目录。
      // 写不成功就中止，避免「导错文件把现有数据清空且无处回滚」。
      const dirs = await invoke<AppDirs>('app_dirs');
      const pre = await exportAll(exec);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const prePath = `${dirs.dataDir}\\pre-import-${stamp}.json`;
      await writeTextFile(prePath, serializeBackup(pre));

      const counts = await importAll(exec, parsed);
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      const diff = compareRowCounts(parsed, counts);
      if (diff === null) {
        toast(`导入完成：共写入 ${total} 行（该备份未记录行数，未逐表校验）；导入前数据见 ${prePath}`, 'ok');
      } else if (diff.length === 0) {
        toast(`导入完成：共写入 ${total} 行，与备份记录逐表一致；导入前数据见 ${prePath}`, 'ok');
      } else {
        const detail = diff.map((d) => `${d.table} 期望 ${d.expected} 实写 ${d.actual}`).join('；');
        toast(`导入完成但行数不一致：${detail}。导入前数据已保存到 ${prePath}，可回滚`, 'error');
      }
    } catch (e) {
      toast(`导入失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  /* -------------------- F16.5 本地使用计数（只读） -------------------- */

  const onLoadCounters = async (): Promise<void> => {
    setBusy(true);
    try {
      const repos = await getRepos();
      const today = new Date().toISOString().slice(0, 10);
      const rows = await repos.counters.listByDate(today);
      const agg = new Map<string, number>();
      for (const r of rows) {
        const key = `${r.featureId} / ${r.eventType}`;
        agg.set(key, (agg.get(key) ?? 0) + r.count);
      }
      const lines = [...agg.entries()].map(([k, n]) => `${k}：${n} 次`);
      setCounterLines(lines);
      if (lines.length === 0) toast('今日暂无使用计数', 'warn');
    } catch (e) {
      toast(`读取计数失败：${e instanceof Error ? e.message : String(e)}（仅桌面环境可用）`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3>存储路径</h3>
      {dirs ? (
        <div className={styles.pathList}>
          <div>数据目录：{dirs.dataDir}</div>
          <div>备份目录：{dirs.backupDir}</div>
          <div>资源目录：{dirs.resourceDir}</div>
          <div>临时目录：{dirs.tempDir}</div>
        </div>
      ) : (
        <p className={styles.muted}>读取中…</p>
      )}

      <hr className={styles.divider} />
      <h3>备份与恢复</h3>
      <div className={styles.row}>
        <button className={styles.btn} disabled={busy || restorePending} onClick={onBackup}>
          手动备份…
        </button>
        <button className={styles.btn} disabled={busy || restorePending} onClick={onRestore}>
          从备份恢复…
        </button>
      </div>
      <p className={styles.muted}>
        自动备份：每日首次启动写入「文档/StudentWorkbenchBackup/auto-YYYY-MM-DD.db」，保留最近 7 份；
        自动备份失败会记入崩溃日志，不影响应用使用。
      </p>

      {restorePending && (
        <div className={styles.row} role="alert" data-testid="restore-pending">
          <strong>恢复已就绪</strong>
          <span className={styles.muted}>
            重启后加载所选备份；重启前对数据的改动会丢失。
          </span>
          <button
            className={styles.btn}
            data-testid="restart-now"
            onClick={() => {
              // 进程会立即退出并重启，invoke 不会 resolve
              void invoke('app_restart').catch(() => {});
            }}
          >
            立即重启
          </button>
        </div>
      )}

      <hr className={styles.divider} />
      <h3>导入课表与任务</h3>
      <p className={styles.muted}>
        下载模板，照着示例填即可：课表至少填「课程名、星期、开始节、结束节」，任务至少填「标题」。
        .ics 日历事件会导入为截止型任务。
      </p>
      <div className={styles.row}>
        <button className={styles.btn} onClick={() => downloadTemplate('course')}>
          下载课表模板
        </button>
        <button className={styles.btn} onClick={() => downloadTemplate('task')}>
          下载任务模板
        </button>
      </div>
      <div className={styles.row}>
        <button className={styles.btn} disabled={busy || restorePending} onClick={() => void onImportCourses()}>
          导入课程表 CSV…
        </button>
        <button className={styles.btn} disabled={busy || restorePending} onClick={() => void onImportCourseXlsx()}>
          导入课程表 Excel…
        </button>
        <button className={styles.btn} disabled={busy || restorePending} onClick={() => void onImportTasks()}>
          导入任务 CSV…
        </button>
        <button className={styles.btn} disabled={busy || restorePending} onClick={() => void onImportIcs()}>
          导入 .ics 日历…
        </button>
      </div>
      <p className={styles.muted}>
        Excel(.xlsx) 读取第一个工作表，列名要求与 CSV 相同。
      </p>

      <hr className={styles.divider} />
      <h3>全量导入导出（JSON）</h3>
      <p className={styles.muted}>
        导出全部业务数据为 JSON 文件（不含 API Key 等敏感信息）。
        注意：导入会替换现有全部数据，建议先手动备份。
      </p>
      <div className={styles.row}>
        <button className={styles.btn} disabled={busy || restorePending} onClick={() => void onExportJson()}>
          导出全量 JSON…
        </button>
        <button className={styles.btn} disabled={busy || restorePending} onClick={() => void onImportJson()}>
          从 JSON 导入…
        </button>
      </div>

      <hr className={styles.divider} />
      <h3>本地使用计数</h3>
      <p className={styles.muted}>
        关键功能的使用次数只保存在本机，用于使用统计，不会外发。
      </p>
      <div className={styles.row}>
        <button className={styles.btn} disabled={busy || restorePending} onClick={() => void onLoadCounters()}>
          查看今日计数
        </button>
      </div>
      {counterLines && counterLines.length > 0 && (
        <div className={styles.pathList}>
          {counterLines.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      )}

      <hr className={styles.divider} />
      <h3>示例数据</h3>
      <p className={styles.muted}>
        第一次设置时勾选生成的任务会记在这里。清除只删这些任务（进回收站），课程、学期和之后自己建的任务不受影响。
        当前记录：<strong data-testid="demo-count">{demoCount}</strong> 条。
      </p>
      <div className={styles.row}>
        <button
          className={styles.btn}
          disabled={busy || restorePending || demoCount === 0}
          onClick={() => void onClearDemo()}
          data-testid="clear-demo"
        >
          清除示例数据
        </button>
      </div>
    </section>
  );
}
