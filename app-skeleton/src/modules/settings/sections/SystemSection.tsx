// 系统集成设置（C2 UI）：通知开关分类、开机自启、全局快捷键、托盘说明
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { isEnabled as isAutostartEnabled } from '@tauri-apps/plugin-autostart';
import {
  getSetting,
  invalidateScheduleSnapshot,
  listTaskTypes,
  setSetting,
  setTaskTypeCoefficient,
  toast,
} from '@/app/shell-api';
import type { TaskType } from '@contracts/types';
import {
  DEFAULT_FIXED_BLOCKS,
  DEFAULT_WORK_WINDOW,
  FIXED_BLOCKS_SETTING_KEY,
  WORK_WINDOW_SETTING_KEY,
  clockToMinutes,
  parseFixedBlocks,
  parseWorkWindow,
  serializeFixedBlocks,
  serializeWorkWindow,
} from '@/lib/schedule/free-time';
import type { ClockInterval, FixedBlock } from '@/lib/schedule/free-time';
import styles from '../SettingsPage.module.css';

const KEY_NOTIFY_ENABLED = 'notification.enabled';
const KEY_NOTIFY_TASK = 'notification.category.task';
const KEY_NOTIFY_BRIEF = 'notification.category.briefing';
const KEY_NOTIFY_POMODORO = 'notification.category.pomodoro';
const KEY_DND_START = 'notification.dnd.start';
const KEY_DND_END = 'notification.dnd.end';
const KEY_SHORTCUT = 'shortcut.quickCapture';
const KEY_CLOSE_BEHAVIOR = 'system.closeBehavior';

const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export default function SystemSection() {
  const [notifyEnabled, setNotifyEnabled] = useState(true);
  const [notifyTask, setNotifyTask] = useState(true);
  const [notifyBrief, setNotifyBrief] = useState(true);
  const [notifyPomodoro, setNotifyPomodoro] = useState(true);
  // 免打扰时段（规格书行 950）：空串 = 未启用；此时段内 Rust 后台通知线程跳过弹窗
  const [dndStart, setDndStart] = useState('');
  const [dndEnd, setDndEnd] = useState('');
  const [autostart, setAutostart] = useState(false);
  const [shortcut, setShortcut] = useState('Ctrl+Shift+N');
  const [closeBehavior, setCloseBehavior] = useState<'tray' | 'exit'>('tray');
  const [busy, setBusy] = useState(false);
  // F10：固定生活块（默认睡眠 00:00–07:00），F19.2 空闲时段会先扣除它们
  const [fixedBlocks, setFixedBlocks] = useState<FixedBlock[]>(DEFAULT_FIXED_BLOCKS);
  const [blocksDirty, setBlocksDirty] = useState(false);
  // F19.2：未导入课表时的降级工作时段（默认 08:00–22:00）
  const [workWindow, setWorkWindow] = useState<ClockInterval>(DEFAULT_WORK_WINDOW);
  // F19.1：类型系数 t（考试 1.3 / 作业 1.1 / 生活 0.8，可改）
  const [taskTypes, setTaskTypes] = useState<TaskType[]>([]);
  const [coefficients, setCoefficients] = useState<Record<string, number>>({});

  useEffect(() => {
    (async () => {
      setNotifyEnabled((await getSetting(KEY_NOTIFY_ENABLED)) !== '0');
      setNotifyTask((await getSetting(KEY_NOTIFY_TASK)) !== '0');
      setNotifyBrief((await getSetting(KEY_NOTIFY_BRIEF)) !== '0');
      setNotifyPomodoro((await getSetting(KEY_NOTIFY_POMODORO)) !== '0');
      setDndStart((await getSetting(KEY_DND_START)) ?? '');
      setDndEnd((await getSetting(KEY_DND_END)) ?? '');
      const savedShortcut = await getSetting(KEY_SHORTCUT);
      if (savedShortcut) setShortcut(savedShortcut);
      const savedClose = await getSetting(KEY_CLOSE_BEHAVIOR);
      if (savedClose === 'exit') setCloseBehavior('exit');
      setFixedBlocks(parseFixedBlocks(await getSetting(FIXED_BLOCKS_SETTING_KEY)));
      setWorkWindow(parseWorkWindow(await getSetting(WORK_WINDOW_SETTING_KEY)));
      const types = await listTaskTypes().catch(() => [] as TaskType[]);
      setTaskTypes(types);
      setCoefficients(Object.fromEntries(types.map((t) => [t.id, t.typeCoefficient ?? 1])));
      try {
        setAutostart(await isAutostartEnabled());
      } catch {
        // 自启状态读取失败时保持默认
      }
    })();
  }, []);

  const persistToggle = async (key: string, value: boolean, apply: (v: boolean) => void) => {
    apply(value);
    await setSetting(key, value ? '1' : '0');
  };

  /* -------------------- 免打扰时段（DND） -------------------- */
  const saveDnd = async (): Promise<void> => {
    if (!CLOCK_RE.test(dndStart) || !CLOCK_RE.test(dndEnd)) {
      toast('免打扰时段需为 HH:MM（如 22:00 / 07:00）', 'warn');
      return;
    }
    if (dndStart === dndEnd) {
      toast('开始与结束不能相同；不需要时可点「关闭免打扰」', 'warn');
      return;
    }
    await setSetting(KEY_DND_START, dndStart);
    await setSetting(KEY_DND_END, dndEnd);
    toast(`免打扰已开启：${dndStart}–${dndEnd}（跨零点按夜间处理）`, 'ok');
  };

  const clearDnd = async (): Promise<void> => {
    setDndStart('');
    setDndEnd('');
    await setSetting(KEY_DND_START, '');
    await setSetting(KEY_DND_END, '');
    toast('已关闭免打扰时段', 'ok');
  };

  const onAutostartChange = async (enabled: boolean) => {
    setBusy(true);
    try {
      await invoke('set_autostart', { enabled });
      setAutostart(enabled);
      toast(enabled ? '已开启开机自启' : '已关闭开机自启', 'ok');
    } catch (e) {
      toast(`开机自启设置失败：${String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onRegisterShortcut = async () => {
    setBusy(true);
    try {
      await invoke('register_shortcut', { accelerator: shortcut });
      await setSetting(KEY_SHORTCUT, shortcut);
      toast(`全局热键已注册：${shortcut}`, 'ok');
    } catch (e) {
      toast(`热键注册失败：${String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onUnregisterShortcut = async () => {
    setBusy(true);
    try {
      await invoke('unregister_shortcut', { accelerator: shortcut });
      toast('已取消全局热键', 'ok');
    } catch (e) {
      toast(`热键取消失败：${String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onCloseBehaviorChange = async (value: 'tray' | 'exit') => {
    setCloseBehavior(value);
    await setSetting(KEY_CLOSE_BEHAVIOR, value);
    try {
      await invoke('set_close_behavior', { behavior: value });
      toast(value === 'tray' ? '关闭窗口将最小化到托盘' : '关闭窗口将直接退出', 'ok');
    } catch (e) {
      toast(`关闭行为设置失败：${String(e)}`, 'error');
    }
  };

  /* -------------------- F19.1 任务类型系数 -------------------- */
  const saveCoefficient = async (type: TaskType): Promise<void> => {
    const value = coefficients[type.id] ?? 1;
    if (!(value >= 0.5 && value <= 2)) {
      toast('类型系数需在 0.5–2.0 之间', 'warn');
      return;
    }
    try {
      await setTaskTypeCoefficient(type.id, value);
      setTaskTypes((prev) => prev.map((t) => (t.id === type.id ? { ...t, typeCoefficient: value } : t)));
      toast(`「${type.name}」类型系数已改为 ${value}`, 'ok');
    } catch (e) {
      toast(`保存失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  /* -------------------- F10 固定生活块 -------------------- */
  const updateBlock = (id: string, patch: Partial<FixedBlock>): void => {
    setFixedBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
    setBlocksDirty(true);
  };

  const blockDays = (block: FixedBlock): string => {
    if (!block.weekdays) return 'daily';
    const workdays = block.weekdays.length === 5 && block.weekdays.every((d) => d >= 1 && d <= 5);
    const weekend = block.weekdays.length === 2 && block.weekdays.includes(0) && block.weekdays.includes(6);
    if (workdays) return 'workdays';
    if (weekend) return 'weekend';
    return 'daily';
  };

  const changeBlockDays = (block: FixedBlock, value: string): void => {
    if (value === 'daily') updateBlock(block.id, { weekdays: undefined });
    else if (value === 'workdays') updateBlock(block.id, { weekdays: [1, 2, 3, 4, 5] });
    else if (value === 'weekend') updateBlock(block.id, { weekdays: [0, 6] });
  };

  const addBlock = (): void => {
    setFixedBlocks((prev) => [
      ...prev,
      { id: `fixed-${Date.now()}`, title: '新的固定块', start: '12:00', end: '13:00' },
    ]);
    setBlocksDirty(true);
  };

  const removeBlock = (id: string): void => {
    setFixedBlocks((prev) => prev.filter((b) => b.id !== id));
    setBlocksDirty(true);
  };

  const saveBlocks = async (): Promise<void> => {
    const s = clockToMinutes(workWindow.start);
    const e = clockToMinutes(workWindow.end);
    if (s === null || e === null || e <= s) {
      toast('工作时段需满足「开始早于结束」', 'warn');
      return;
    }
    await setSetting(FIXED_BLOCKS_SETTING_KEY, serializeFixedBlocks(fixedBlocks));
    await setSetting(WORK_WINDOW_SETTING_KEY, serializeWorkWindow(workWindow));
    invalidateScheduleSnapshot();
    setBlocksDirty(false);
    toast('固定生活块与工作时段已保存，空闲时段与紧迫度会按新设置计算', 'ok');
  };

  const changeWorkWindow = (patch: Partial<ClockInterval>): void => {
    setWorkWindow((prev) => ({ ...prev, ...patch }));
    setBlocksDirty(true);
  };

  const resetBlocks = (): void => {
    setFixedBlocks(DEFAULT_FIXED_BLOCKS.map((b) => ({ ...b })));
    setWorkWindow({ ...DEFAULT_WORK_WINDOW });
    setBlocksDirty(true);
  };

  return (
    <section>
      <h3>通知</h3>
      <div className={styles.row}>
        <label>
          <input
            type="checkbox"
            checked={notifyEnabled}
            onChange={(e) => persistToggle(KEY_NOTIFY_ENABLED, e.target.checked, setNotifyEnabled)}
          />
          启用系统通知
        </label>
      </div>
      <div className={styles.row}>
        <label>
          <input
            type="checkbox"
            disabled={!notifyEnabled}
            checked={notifyTask}
            onChange={(e) => persistToggle(KEY_NOTIFY_TASK, e.target.checked, setNotifyTask)}
          />
          任务到期提醒
        </label>
        <label>
          <input
            type="checkbox"
            disabled={!notifyEnabled}
            checked={notifyBrief}
            onChange={(e) => persistToggle(KEY_NOTIFY_BRIEF, e.target.checked, setNotifyBrief)}
          />
          每日简报
        </label>
        <label>
          <input
            type="checkbox"
            disabled={!notifyEnabled}
            checked={notifyPomodoro}
            onChange={(e) => persistToggle(KEY_NOTIFY_POMODORO, e.target.checked, setNotifyPomodoro)}
          />
          番茄钟结束
        </label>
      </div>
      <div className={styles.row}>
        <span style={{ minWidth: 96 }}>免打扰时段</span>
        <input
          className={styles.input}
          type="time"
          style={{ maxWidth: 110 }}
          value={dndStart}
          onChange={(e) => setDndStart(e.target.value)}
          aria-label="免打扰开始"
        />
        <span>—</span>
        <input
          className={styles.input}
          type="time"
          style={{ maxWidth: 110 }}
          value={dndEnd}
          onChange={(e) => setDndEnd(e.target.value)}
          aria-label="免打扰结束"
        />
        <button className={styles.btn} disabled={!dndStart || !dndEnd} onClick={() => void saveDnd()}>
          保存
        </button>
        <button className={styles.btn} disabled={!dndStart && !dndEnd} onClick={() => void clearDnd()}>
          关闭免打扰
        </button>
      </div>
      <p className={styles.muted}>
        免打扰时段内不弹系统通知（如 22:00–07:00，支持跨零点）；留空表示不启用。
      </p>

      <hr className={styles.divider} />
      <h3>开机自启</h3>
      <div className={styles.row}>
        <label>
          <input
            type="checkbox"
            disabled={busy}
            checked={autostart}
            onChange={(e) => onAutostartChange(e.target.checked)}
          />
          开机时自动启动（默认关闭）
        </label>
      </div>

      <hr className={styles.divider} />
      <h3>全局快捷键</h3>
      <div className={styles.row}>
        <span>快速录入热键：</span>
        <input
          className={styles.input}
          value={shortcut}
          onChange={(e) => setShortcut(e.target.value)}
          placeholder="如 Ctrl+Shift+N"
        />
        <button className={styles.btn} disabled={busy} onClick={onRegisterShortcut}>
          注册
        </button>
        <button className={styles.btn} disabled={busy} onClick={onUnregisterShortcut}>
          取消
        </button>
      </div>
      <p className={styles.muted}>热键在任意窗口唤起快速录入（B1 模块接入后生效）。</p>

      <hr className={styles.divider} />
      <h3>任务类型系数（紧迫度 t）</h3>
      <p className={styles.muted}>
        紧迫度 U = min(1, c) × w × t。类型系数越大，同一截止压力下越靠前（默认 1.0，可在 0.5–2.0 调整）。
      </p>
      {taskTypes.length === 0 && <p className={styles.muted}>暂无任务类型。</p>}
      {taskTypes.map((type) => (
        <div className={styles.row} key={type.id}>
          <span style={{ minWidth: 120 }}>{type.name}</span>
          <input
            className={styles.input}
            type="number"
            min={0.5}
            max={2}
            step={0.1}
            style={{ maxWidth: 90 }}
            value={coefficients[type.id] ?? 1}
            onChange={(e) =>
              setCoefficients((prev) => ({
                ...prev,
                [type.id]: e.target.value === '' ? 1 : Number(e.target.value),
              }))
            }
            aria-label={`${type.name} 类型系数`}
          />
          <button className={styles.btn} onClick={() => void saveCoefficient(type)}>
            保存
          </button>
        </div>
      ))}

      <hr className={styles.divider} />
      <h3>固定生活块</h3>
      <p className={styles.muted}>
        空闲时段 = 学期日历扣除课程、时间块任务与这些固定块。默认睡眠 00:00–07:00；
        未导入课表时按下面的工作时段估算，并提示「导入课表后更准确」。
      </p>
      <div className={styles.row}>
        <span style={{ minWidth: 120 }}>工作时段（无课表时）</span>
        <input
          className={styles.input}
          type="time"
          style={{ maxWidth: 110 }}
          value={workWindow.start}
          onChange={(e) => changeWorkWindow({ start: e.target.value })}
          aria-label="工作时段开始"
        />
        <span>—</span>
        <input
          className={styles.input}
          type="time"
          style={{ maxWidth: 110 }}
          value={workWindow.end}
          onChange={(e) => changeWorkWindow({ end: e.target.value })}
          aria-label="工作时段结束"
        />
        <span className={styles.muted}>默认 {DEFAULT_WORK_WINDOW.start}–{DEFAULT_WORK_WINDOW.end}</span>
      </div>
      {fixedBlocks.length === 0 && <p className={styles.muted}>已清空固定块（空闲时段不再扣除睡眠等）。</p>}
      {fixedBlocks.map((block) => (
        <div className={styles.row} key={block.id}>
          <input
            className={styles.input}
            style={{ maxWidth: 140 }}
            value={block.title}
            onChange={(e) => updateBlock(block.id, { title: e.target.value })}
            aria-label="固定块名称"
          />
          <input
            className={styles.input}
            type="time"
            style={{ maxWidth: 110 }}
            value={block.start}
            onChange={(e) => updateBlock(block.id, { start: e.target.value })}
            aria-label="开始时刻"
          />
          <span>—</span>
          <input
            className={styles.input}
            type="time"
            style={{ maxWidth: 110 }}
            value={block.end}
            onChange={(e) => updateBlock(block.id, { end: e.target.value })}
            aria-label="结束时刻"
          />
          <select
            className={styles.input}
            value={blockDays(block)}
            onChange={(e) => changeBlockDays(block, e.target.value)}
            aria-label="重复日"
          >
            <option value="daily">每天</option>
            <option value="workdays">工作日</option>
            <option value="weekend">周末</option>
          </select>
          <button className={styles.btn} onClick={() => removeBlock(block.id)}>
            删除
          </button>
        </div>
      ))}
      <div className={styles.row}>
        <button className={styles.btn} onClick={addBlock}>
          添加固定块
        </button>
        <button className={styles.btn} onClick={resetBlocks}>
          恢复默认设置
        </button>
        <button className={styles.btn} disabled={!blocksDirty} onClick={() => void saveBlocks()}>
          {blocksDirty ? '保存设置' : '已保存'}
        </button>
      </div>

      <hr className={styles.divider} />
      <h3>托盘</h3>
      <div className={styles.row}>
        <span>关闭按钮行为：</span>
        <label>
          <input
            type="radio"
            name="closeBehavior"
            checked={closeBehavior === 'tray'}
            onChange={() => onCloseBehaviorChange('tray')}
          />
          最小化到托盘（默认）
        </label>
        <label>
          <input
            type="radio"
            name="closeBehavior"
            checked={closeBehavior === 'exit'}
            onChange={() => onCloseBehaviorChange('exit')}
          />
          直接退出
        </label>
      </div>
      <p className={styles.muted}>托盘菜单：打开主界面 / 暂停提醒 / 退出。（由外壳 Rust 侧提供）</p>
    </section>
  );
}
