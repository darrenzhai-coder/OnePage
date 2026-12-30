// 首启向导（B1）：5 步内造出用户的第一份数据，并交代 AI 在哪。
//
// 与旧实现的区别：旧版是 5 张介绍幻灯片，讲完把用户丢在空工作台。
// 现在每一步都在回答同一个问题——「这一步之后，他的图上有东西了吗？」
//   0 封面（一句话 + 开始 / 跳过）
//   1 学期（3 个字段，2 个有默认值，结课日期自动算）
//   2 课表（手动 / 导入 CSV / 去摄入页识别；0 条时降级到手动，不报红错）
//   3 第一批任务（按课表生成模板，默认勾 2 条，可自己写一条）
//   4 AI 助手（纯说明页，不写库：一句话 → 草稿 → 确认入库；需自备 Key）
// 每步可跳过、跳过后不再自动弹（设置→关于 可重开）；Esc 先确认；进度写 settings 可断点恢复。
//
// 示例任务的「清除」靠 settings.onboarding.demoTaskIds 记录的 id（不是 tasks.is_demo 列），
// 原因见 onboarding-model.ts 顶部注释与 EVIDENCE E37。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';
import { newId } from '@/lib/db';
import { notifyTaskChanged } from '@/lib/db/events';
import { repoPort } from '@/app/repo-port';
import { getSetting, setSetting, toast } from '@/app/shell-api';
import { trackUsage } from '@/app/usage-tracker';
import { parseCourseCsv } from '@/lib/import/parsers';
import {
  listLiveSemesterIds,
  persistActiveSemester,
  persistCourse,
  persistSemester,
  getLastLiveDbError,
} from '@/modules/semester/live-semester-store';
import {
  DEMO_TASK_IDS_KEY,
  ONBOARDING_PROGRESS_KEY,
  buildTaskTemplates,
  defaultSemester,
  mergeDemoIds,
  parseDemoIds,
  parseProgress,
  recomputeEndDate,
  serializeProgress,
  type DemoCourseInput,
  type SemesterDraft,
  type TaskTemplate,
} from './onboarding-model';
import { commitOnboarding } from './onboarding-commit';
import styles from './OnboardingWizard.module.css';

const STEP_COUNT = 5;
const COURSE_COLORS = ['#4b5563', '#047857', '#1d4ed8', '#b45309', '#be123c', '#7c3aed'];
const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function todayLocal(): string {
  const d = new Date();
  const p = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---- 每一步的视觉：回答「我填的这个东西，最后长成什么样」----

const GRID_ROWS = 5;
const GRID_COLS = 7;
const GRID_CELLS = GRID_ROWS * GRID_COLS;
const WEEKDAY_CHARS = ['一', '二', '三', '四', '五', '六', '日'];
/** 甘特预览窗口：今天起 9 周（63 天），条的位置/宽度按真实日期换算，只是示意比例 */
const GANTT_HORIZON_DAYS = 63;

/** 两个本地 ISO 日期相差的整天数（不做时区换算） */
function isoDayDiff(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const a = new Date(fy, fm - 1, fd).getTime();
  const b = new Date(ty, tm - 1, td).getTime();
  return Math.round((b - a) / 86_400_000);
}

function StepVisual({
  step,
  today,
  semester,
  courses,
  picked,
}: {
  step: number;
  today: string;
  semester: SemesterDraft;
  courses: readonly DemoCourseInput[];
  picked: readonly TaskTemplate[];
}): JSX.Element {
  // Step 0：这是一个产品 —— logo 弹入 + 持续浮动（动画全在 CSS）
  if (step === 0) {
    return <img className={styles.logoImg} src="/logo.png" alt="" draggable={false} />;
  }

  // Step 1：一学期 = 一段连续时间 —— 周刻度条 + 今天红点
  if (step === 1) {
    const weeks = Math.max(1, semester.totalWeeks);
    const span = Math.max(1, weeks * 7 - 1);
    const ratio = Math.min(1, Math.max(0, isoDayDiff(semester.startDate, today) / span));
    return (
      <div className={styles.weekTrack} aria-hidden>
        <div className={styles.weekLabels}>
          <span>第 1 周</span>
          <span>第 {weeks} 周</span>
        </div>
        <div className={styles.weekScale}>
          {Array.from({ length: weeks }, (_, i) => (
            // 刻度逐条「画」出来：18ms × 17 = 306ms，加 300ms 时长 ≤ 620ms
            <span key={i} className={styles.weekTick} style={{ animationDelay: `${i * 18}ms` }} />
          ))}
        </div>
        <span className={styles.weekToday} style={{ left: `${ratio * 100}%` }} />
      </div>
    );
  }

  // Step 2：课表 = 一张格子 —— 7 列 × 5 行，已加课程逐格点亮，扫描框常驻右下。
  // 手动 / 导入 CSV / 去摄入页三条路径共用这一个视觉区，切路径不抽节点、不跳布局。
  if (step === 2) {
    // 节次压进 5 行示意：1-2 节→第 1 行 … 9-12 节落第 5 行
    const lit = new Map<number, number>();
    for (const c of courses) {
      const col = Math.min(GRID_COLS - 1, Math.max(0, c.weekday - 1));
      const r1 = Math.min(
        GRID_ROWS - 1,
        Math.max(0, Math.floor((Math.min(c.startSection, c.endSection) - 1) / 2)),
      );
      const r2 = Math.min(
        GRID_ROWS - 1,
        Math.max(0, Math.floor((Math.max(c.startSection, c.endSection) - 1) / 2)),
      );
      for (let r = r1; r <= r2; r++) {
        const idx = r * GRID_COLS + col;
        if (!lit.has(idx)) {
          // 点亮排在网格铺完之后：基准 180ms + 10 × 30ms = 480ms，加 240ms 时长 ≤ 720ms
          lit.set(idx, Math.min(lit.size, 10));
        }
      }
    }
    return (
      <div className={styles.timetableWrap} aria-hidden>
        <div className={styles.timetableHead}>
          {WEEKDAY_CHARS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className={styles.timetableGrid}>
          {Array.from({ length: GRID_CELLS }, (_, idx) => {
            const order = lit.get(idx);
            // 未点亮：按格子序号 8ms 递增铺开整张网格；点亮：在网格铺完后逐个点亮
            return (
              <span
                key={idx}
                className={`${styles.timetableCell} ${order === undefined ? '' : styles.cellLit}`}
                style={{
                  animationDelay:
                    order === undefined ? `${idx * 8}ms` : `${180 + order * 30}ms`,
                }}
              />
            );
          })}
          <span className={styles.scanFrame}>
            <span className={`${styles.corner} ${styles.cTl}`} />
            <span className={`${styles.corner} ${styles.cTr}`} />
            <span className={`${styles.corner} ${styles.cBl}`} />
            <span className={`${styles.corner} ${styles.cBr}`} />
            <span className={styles.scanLine} />
          </span>
        </div>
      </div>
    );
  }

  // Step 4：AI 一句话建任务 —— 原句 → 草稿卡（静态示意，不联网、不需要 Key）
  if (step === 4) {
    return (
      <div className={styles.aiDemo} aria-hidden>
        <span className={styles.aiPill}>
          <Sparkles size={12} className={styles.aiSpark} />
          <span className={styles.aiPillText}>明天下午三点交高数作业</span>
        </span>
        <span className={styles.aiArrow}>
          <ArrowRight size={13} />
        </span>
        <span className={styles.aiDraft}>
          <span className={styles.aiDraftTitle}>交高数作业</span>
          <span className={styles.aiDraftMeta}>截止型 · 明天 15:00</span>
        </span>
        <span className={styles.aiDraftOk}>确认后入库</span>
      </div>
    );
  }

  // Step 3：任务 = 图上的条 —— 勾几条画几条；偏移/宽度按真实日期换算，不写死模板
  return (
    <div className={styles.ganttDemo} aria-hidden>
      {picked.length === 0 && (
        <span className={styles.hintLine}>勾选左边的任务，这里会画出它在图上的样子</span>
      )}
      {picked.map((t, i) => {
        const start = Math.max(0, isoDayDiff(today, t.startDate ?? t.dueDate ?? today));
        const end = Math.max(start, isoDayDiff(today, t.dueDate ?? t.endDate ?? today));
        const leftPct = Math.min(90, (start / GANTT_HORIZON_DAYS) * 100);
        const widthPct = Math.max(
          12,
          Math.min(96 - leftPct, ((end - start + 1) / GANTT_HORIZON_DAYS) * 100),
        );
        return (
          <span className={styles.barPreview} key={t.key} style={{ animationDelay: `${i * 80}ms` }}>
            <span className={styles.barLabel}>{Array.from(t.title).slice(0, 6).join('')}</span>
            <span className={styles.barTrack}>
              <span
                className={styles.ganttBar}
                style={{
                  marginLeft: `${leftPct}%`,
                  width: `${widthPct}%`,
                  animationDelay: `${0.15 + i * 0.15}s`,
                }}
              />
            </span>
          </span>
        );
      })}
      {/* 今日线对齐条轨道起点：ganttDemo 左 padding 14 + 标签 64 + 间距 8 = 86px */}
      <span className={styles.ganttToday} style={{ left: 86 }} />
    </div>
  );
}

export default function OnboardingWizard({
  onFinish,
}: {
  /** ids = 本次向导建出来的任务 id（用于落点高亮）；skipped = 用户一步没走 */
  onFinish: (result: { taskIds: string[]; semesterId?: string }) => void;
}): JSX.Element {
  const today = useMemo(() => todayLocal(), []);
  const [step, setStep] = useState(0);
  // 方向只决定视觉区从哪边滑入（前进右进 / 后退左进），表单绝不套入场动画
  const [dir, setDir] = useState<1 | -1>(1);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [askLeave, setAskLeave] = useState(false);

  const [semester, setSemester] = useState<SemesterDraft>(() => defaultSemester(today));
  const [editingSemester, setEditingSemester] = useState(false);
  const [courses, setCourses] = useState<DemoCourseInput[]>([]);
  const [courseError, setCourseError] = useState<string | null>(null);
  const [draft, setDraft] = useState<DemoCourseInput>({
    name: '',
    weekday: 1,
    startSection: 1,
    endSection: 2,
  });
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [freeText, setFreeText] = useState('');
  const [freeDueDate, setFreeDueDate] = useState(today);
  const [restored, setRestored] = useState(false);

  // ---- 断点恢复（只恢复步数与学期草稿；课程与勾选在到达对应步时重建）----
  useEffect(() => {
    let cancelled = false;
    void getSetting(ONBOARDING_PROGRESS_KEY)
      .then((raw) => {
        if (cancelled) return;
        const p = parseProgress(raw);
        if (p && !p.done && p.step > 0 && p.step < STEP_COUNT) {
          setStep(p.step);
          // 学期与课程草稿必须一起恢复：只恢复步数会让完成时 courses=0，
          // 违反 #33「全新库走完向导后 courses>=1」（实测断点恢复后丢失）。
          if (p.semester) setSemester(p.semester);
          if (p.courses) setCourses(p.courses);
          setRestored(true);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- 进度落盘 ----
  useEffect(() => {
    if (!restored && step === 0) return;
    void setSetting(
      ONBOARDING_PROGRESS_KEY,
      serializeProgress({ step, done: false, courses, semester }),
    ).catch(() => undefined);
  }, [step, restored, courses, semester]);

  // ---- 进入某一步上报 view ----
  useEffect(() => {
    trackUsage(`onboarding.step.${step}.view`);
  }, [step]);

  // ---- 到达任务步时按课表生成模板（不能是死数据）----
  // 第 5 步（AI 说明）不重算：否则会把用户在任务步改过的勾选重置回默认值。
  // 用「今天 + 课表」签名做护栏，断点恢复到第 5 步时签名仍为空，会正常生成一次。
  const templateSigRef = useRef('');
  useEffect(() => {
    if (step < 3) return;
    const sig = `${today}|${courses
      .map((c) => `${c.name}/${c.weekday}/${c.startSection}-${c.endSection}`)
      .join(',')}`;
    if (templateSigRef.current === sig) return;
    templateSigRef.current = sig;
    const t = buildTaskTemplates({ today, courses });
    setTemplates(t);
    setChecked(Object.fromEntries(t.map((x) => [x.key, x.checkedByDefault])));
  }, [step, courses, today]);

  const leave = useCallback(
    (result: { taskIds: string[]; semesterId?: string }) => {
      setLeaving(true);
      void setSetting(ONBOARDING_PROGRESS_KEY, serializeProgress({ step, done: true })).catch(
        () => undefined,
      );
      window.setTimeout(() => onFinish(result), 240);
    },
    [onFinish, step],
  );

  const skipAll = useCallback(() => {
    trackUsage('onboarding.step.0.skip');
    leave({ taskIds: [] });
  }, [leave]);

  // ---- 写库（只在最后一步点「完成」时执行，避免半途留下脏数据）----
  const commitAll = useCallback(async () => {
    setBusy(true);
    try {
      const picked = templates.filter((t) => checked[t.key]);
      const result = await commitOnboarding(
        {
          newId: () => newId(),
          listSemesterIds: () => listLiveSemesterIds(),
          persistSemester,
          persistActiveSemester,
          persistCourse,
          createTask: (input) =>
            repoPort
              .createTask({
                title: input.title,
                form: input.form,
                dueDate: input.dueDate,
                startDate: input.startDate,
                endDate: input.endDate,
                repeatRule: input.repeatRule,
                planMinutes: input.planMinutes,
                semesterId: input.semesterId,
                // 迁移 004 已保证 default-type 存在。用空串会被 repoPort 兜底成
                // 「未分类」，而甘特按类型泳道渲染，向导刚建的任务在主页上会看不见。
                typeId: 'default-type',
                weight: 1,
                skillTags: [],
                crossSemester: false,
                priority: 'medium',
                subtasks: [],
                tags: input.isCustom ? [] : ['示例'],
              })
              .then((t) => ({ id: t.id })),
          getSetting: (k) => getSetting(k).catch(() => null),
          setSetting: (k, v) => setSetting(k, v),
        },
        {
          semester,
          courses,
          tasks: picked.map((t) => ({
            title: t.title,
            form: t.form,
            dueDate: t.dueDate,
            startDate: t.startDate,
            endDate: t.endDate,
            repeatRule: t.repeatRule,
            planMinutes: t.planMinutes,
          })),
          freeText,
            freeDueDate: freeDueDate || today,
        },
      );
      trackUsage('onboarding.step.3.complete');
      trackUsage('onboarding.finish');
      // 向导写库后必须广播任务变更：甘特/任务/统计可能已经挂载并加载过数据，
      // 只切页面不会让它们重新读库（实测首屏甘特仍是 0 条，切页后才出现）。
      notifyTaskChanged();
      leave({ taskIds: result.taskIds, semesterId: result.semesterId });
    } catch (e) {
      // 数据层未就绪时附上真实原因（DB_LOAD_FAILED 等），不再只有一句「未就绪」
      let message = e instanceof Error ? e.message : String(e);
      if (message.includes('数据层未就绪')) {
        const detail = getLastLiveDbError();
        if (detail) message = message.replace('（数据层未就绪）', `：${detail}`);
        message += '。可重试；若仍失败请重启应用';
      }
      toast(`初始化失败：${message}`, 'error');
      setBusy(false);
    }
  }, [semester, courses, templates, checked, freeText, freeDueDate, today, leave]);

  // ---- 键盘：Enter 前进 / Esc 先确认 ----
  const primaryRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (askLeave) {
        if (e.key === 'Escape') setAskLeave(false);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAskLeave(true);
        return;
      }
      if (e.key === 'Enter' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement)) {
        e.preventDefault();
        primaryRef.current?.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [askLeave]);

  const goNext = useCallback(() => {
    trackUsage(`onboarding.step.${step}.complete`);
    if (step >= STEP_COUNT - 1) {
      void commitAll();
      return;
    }
    setDir(1);
    setStep((s) => s + 1);
  }, [step, commitAll]);

  // 进度点跳步：只翻页，不触发 complete 埋点、也不写库（写库只在最后一步）
  const goTo = useCallback(
    (i: number) => {
      if (i === step) return;
      setDir(i > step ? 1 : -1);
      setStep(i);
    },
    [step],
  );

  const goBack = useCallback(() => {
    if (step === 0) return;
    setDir(-1);
    setStep((s) => Math.max(0, s - 1));
  }, [step]);

  const skipStep = useCallback(() => {
    trackUsage(`onboarding.step.${step}.skip`);
    if (step >= STEP_COUNT - 1) {
      void commitAll();
      return;
    }
    setDir(1);
    setStep((s) => s + 1);
  }, [step, commitAll]);

  const addCourse = useCallback(() => {
    const name = draft.name.trim();
    if (!name) {
      setCourseError('课名不能为空');
      return;
    }
    setCourses((list) => [
      ...list,
      {
        name,
        weekday: draft.weekday,
        startSection: Math.min(draft.startSection, draft.endSection),
        endSection: Math.max(draft.startSection, draft.endSection),
      },
    ]);
    setDraft({ name: '', weekday: draft.weekday, startSection: 1, endSection: 2 });
    setCourseError(null);
  }, [draft]);

  const importCsv = useCallback(async () => {
    setCourseError(null);
    try {
      const path = await openDialog({
        filters: [{ name: '课程表 CSV', extensions: ['csv'] }],
        multiple: false,
      });
      if (!path) return;
      const text = await readTextFile(path as string);
      const parsed = parseCourseCsv(text);
      if (parsed.courses.length === 0) {
        // 设计文档：解析不到就降级到手动，不弹红错
        setCourseError('这个文件里没认出课程名。先手动加一门？也可以回去换一个文件再试。');
        return;
      }
      setCourses((list) => [
        ...list,
        ...parsed.courses.map((c) => ({
          name: c.name,
          weekday: c.weekday,
          startSection: c.startSection,
          endSection: c.endSection,
        })),
      ]);
      if (parsed.issues.length > 0) {
        setCourseError(
          `导入 ${parsed.courses.length} 门，另有 ${parsed.issues.length} 行没读懂（已跳过）：${parsed.issues
            .slice(0, 2)
            .map((i) => `第 ${i.line} 行 ${i.message}`)
            .join('；')}`,
        );
      }
    } catch (e) {
      setCourseError(`导入失败：${e instanceof Error ? e.message : String(e)}——可以先手动加一门。`);
    }
  }, []);

  const gotoIngest = useCallback(() => {
    toast('先到「智能摄入」识别课表，回来再继续这一步', 'info');
    window.dispatchEvent(new CustomEvent('onepage:open-page', { detail: 'ingest' }));
    leave({ taskIds: [] });
  }, [leave]);

  // P1：模态焦点管理——打开聚焦主操作；Tab 在当前层内循环（确认层打开时仅限确认层，
  // 背景不再可 Tab 到达）；卸载后焦点还给打开前的元素
  const overlayRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const root = overlayRef.current;
    if (!root) return;
    const scopeOf = (): HTMLElement =>
      root.querySelector<HTMLElement>(`.${styles.confirmBackdrop}`) ?? root;
    const focusables = (): HTMLElement[] =>
      Array.from(
        scopeOf().querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      );
    (root.querySelector<HTMLElement>('[data-testid="onboarding-next"]') ?? focusables()[0])?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const scope = scopeOf();
      const outside = !active || !scope.contains(active);
      if (e.shiftKey && (outside || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (outside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      prev?.focus();
    };
  }, []);

  useEffect(() => {
    if (askLeave) {
      overlayRef.current?.querySelector<HTMLElement>('[data-testid="esc-no"]')?.focus();
    }
  }, [askLeave]);

  const s = semester;
  const isLast = step === STEP_COUNT - 1;
  const canNext = step < STEP_COUNT;
  const pickedTasks = templates.filter((t) => checked[t.key]);
  const headAnim = dir === 1 ? styles.enterRight : styles.enterLeft;

  return (
    <div
      ref={overlayRef}
      className={`${styles.overlay} ${leaving ? styles.overlayLeaving : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="第一次设置"
    >
      <span className={`${styles.blob} ${styles.blobA}`} aria-hidden />
      <span className={`${styles.blob} ${styles.blobB}`} aria-hidden />
      <span className={`${styles.blob} ${styles.blobC}`} aria-hidden />

      <div
        className={`${styles.card} ${step === 0 ? '' : styles.wideCard}`}
        data-compact={step === 2 && courses.length > 4 ? true : undefined}
      >
        <div className={styles.stepMeta}>
          第 {step + 1} / {STEP_COUNT} 步
          {restored && step > 0 && <span className={styles.resumeTag}>· 接着上次继续</span>}
        </div>
        <button
          type="button"
          className={styles.skip}
          onClick={step === 0 ? skipAll : skipStep}
          data-testid={`onboarding-skip-${step}`}
        >
          {step === 0 ? '跳过，先自己看看' : '这步跳过'}
        </button>

        {step === 0 && (
          <div className={styles.stepBody}>
            <div key={`head-${step}`} className={headAnim}>
              <div className={styles.visual}>
                <StepVisual
                  step={step}
                  today={today}
                  semester={semester}
                  courses={courses}
                  picked={pickedTasks}
                />
              </div>
              <p className={styles.kicker}>寸页流年 · OnePage</p>
              <h1 className={styles.title}>
                <span>把你的课表、作业、考试</span>
                <span>放到一张图上</span>
              </h1>
            </div>
            <p className={styles.desc}>数据只存在这台电脑，不联网、不需要注册。</p>
            <p className={styles.hintLine}>接下来 4 步，大约 2 分钟。每一步都可以跳过。</p>
          </div>
        )}

        {step === 1 && (
          <div className={styles.stepBody}>
            <div key={`head-${step}`} className={headAnim}>
              <div className={styles.visual}>
                <StepVisual
                  step={step}
                  today={today}
                  semester={semester}
                  courses={courses}
                  picked={pickedTasks}
                />
              </div>
              <h2 className={styles.h2}>先确认一下学期</h2>
            </div>
            <p className={styles.desc}>
              已经按今天帮你填好了，看着对就直接下一步。
            </p>
            <div className={styles.fieldRow}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>学期名称</span>
                <input
                  className={styles.input}
                  value={s.name}
                  onChange={(e) => setSemester({ ...s, name: e.target.value })}
                  data-testid="semester-name"
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>开学日期</span>
                <input
                  className={styles.input}
                  type="date"
                  value={s.startDate}
                  onChange={(e) =>
                    setSemester({
                      ...s,
                      startDate: e.target.value,
                      endDate: recomputeEndDate(e.target.value, s.totalWeeks),
                    })
                  }
                  data-testid="semester-start"
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>共几周</span>
                <input
                  className={styles.input}
                  type="number"
                  min={1}
                  max={30}
                  value={s.totalWeeks}
                  onChange={(e) =>
                    setSemester({
                      ...s,
                      totalWeeks: Number(e.target.value) || 1,
                      endDate: recomputeEndDate(s.startDate, Number(e.target.value) || 1),
                    })
                  }
                  data-testid="semester-weeks"
                />
              </label>
            </div>
            <p className={styles.hintLine}>
              结课日期自动算：<strong>{s.endDate}</strong>
              {!editingSemester && <span>（不用你填）</span>}
            </p>
          </div>
        )}

        {step === 2 && (
          <div className={styles.stepBody}>
            <div key={`head-${step}`} className={headAnim}>
              <div className={styles.visual}>
                <StepVisual
                  step={step}
                  today={today}
                  semester={semester}
                  courses={courses}
                  picked={pickedTasks}
                />
              </div>
              <h2 className={styles.h2}>你的课表怎么进来？</h2>
            </div>
            <div className={styles.choices}>
              <button type="button" className={styles.choice} onClick={gotoIngest} data-testid="course-ocr">
                <strong>截图识别</strong>
                <span>教务系统截图，自动认课名</span>
              </button>
              <button type="button" className={styles.choice} onClick={() => void importCsv()} data-testid="course-import">
                <strong>导入文件</strong>
                <span>课程表 CSV（Excel 请到 设置 → 数据）</span>
              </button>
              <button
                type="button"
                className={`${styles.choice} ${styles.choiceOn}`}
                onClick={() => {
                  const el = document.querySelector<HTMLInputElement>('[data-testid="course-name"]');
                  el?.focus();
                }}
                data-testid="course-manual"
              >
                <strong>手动加一门</strong>
                <span>课名 + 星期几 + 第几节</span>
              </button>
            </div>

            <div className={styles.manualRow}>
              <input
                className={styles.input}
                placeholder="课名，例如 高等数学"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCourse();
                  }
                }}
                data-testid="course-name"
              />
              <select
                className={styles.input}
                value={draft.weekday}
                onChange={(e) => setDraft({ ...draft, weekday: Number(e.target.value) })}
                aria-label="星期几"
                data-testid="course-weekday"
              >
                {WEEKDAYS.map((w, i) => (
                  <option key={w} value={i + 1}>
                    {w}
                  </option>
                ))}
              </select>
              <select
                className={styles.input}
                value={draft.startSection}
                onChange={(e) => setDraft({ ...draft, startSection: Number(e.target.value) })}
                aria-label="第几节开始"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    第 {n} 节
                  </option>
                ))}
              </select>
              <button type="button" className={styles.ghostBtn} onClick={addCourse} data-testid="course-add">
                加入
              </button>
            </div>

            {courseError && (
              <p className={styles.warn} data-testid="course-error">
                {courseError}
              </p>
            )}

            {courses.length > 0 && (
              <ul className={styles.list} data-testid="course-list">
                {courses.map((c, i) => (
                  <li key={`${c.name}-${i}`} className={styles.listRow}>
                    <span className={styles.listName}>{c.name}</span>
                    <span className={styles.listMeta}>
                      周{c.weekday} · 第 {c.startSection}-{c.endSection} 节
                    </span>
                    <button
                      type="button"
                      className={styles.removeBtn}
                      onClick={() => setCourses((l) => l.filter((_, k) => k !== i))}
                      aria-label={`移除 ${c.name}`}
                    >
                      移除
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <p className={styles.hintLine}>
              {courses.length > 0
                ? `已加 ${courses.length} 门。下一步会按这些课生成任务。`
                : '一门都不想加也行——直接下一步，之后随时能加。'}
            </p>
          </div>
        )}

        {step === 3 && (
          <div className={styles.stepBody}>
            <div key={`head-${step}`} className={headAnim}>
              <div className={styles.visual}>
                <StepVisual
                  step={step}
                  today={today}
                  semester={semester}
                  courses={courses}
                  picked={pickedTasks}
                />
              </div>
              <h2 className={styles.h2}>挑几个先放进去</h2>
            </div>
            <p className={styles.desc}>随时可改可删。默认勾了两条，省得进去还是一片空白。</p>
            <ul className={styles.list}>
              {templates.map((t) => (
                <li key={t.key} className={styles.templateRow}>
                  <label className={styles.checkLabel}>
                    <input
                      type="checkbox"
                      checked={Boolean(checked[t.key])}
                      onChange={(e) => setChecked({ ...checked, [t.key]: e.target.checked })}
                      data-testid={`template-${t.key}`}
                    />
                    <span className={styles.listName}>{t.title}</span>
                  </label>
                  <span className={styles.listMeta}>
                    {t.form === 'deadline' ? '有截止日' : t.form === 'time-block' ? '固定时间' : '长期'}
                    {t.dueDate ? ` · ${t.dueDate}` : ''}
                  </span>
                </li>
              ))}
            </ul>
            <div className={styles.manualRow}>
              <input
                className={styles.input}
                placeholder="或者自己写一条，例如「交高数作业」"
                maxLength={200}
                value={freeText}
                onChange={(e) => setFreeText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    goNext();
                  }
                }}
                data-testid="free-task"
              />
              <label className={styles.dueField}>
                截止日期
                <input
                  className={styles.input}
                  type="date"
                  value={freeDueDate}
                  onChange={(e) => setFreeDueDate(e.target.value)}
                  onBlur={() => { if (!freeDueDate) setFreeDueDate(today); }}
                  data-testid="free-task-due"
                />
              </label>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className={styles.stepBody}>
            <div key={`head-${step}`} className={headAnim}>
              <div className={styles.visual}>
                <StepVisual
                  step={step}
                  today={today}
                  semester={semester}
                  courses={courses}
                  picked={pickedTasks}
                />
              </div>
              <h2 className={styles.h2}>还有一件事：一句话就能建任务</h2>
            </div>
            <p className={styles.desc}>
              想加任务时不必去填表单。在「AI 助手」里写一句「明天下午三点交高数作业」，
              它会先给出一张草稿卡，你点确认才真的写进这张图。
            </p>
            <ul className={styles.aiPoints}>
              <li>草稿先给你看，不确认不入库</li>
              <li>要你自己的 API Key（设置 → AI 配置）；没配就置灰，其它功能照常用</li>
              <li>用 AI 时只发这句话和今天的日期，已有任务内容不会上传</li>
            </ul>
          </div>
        )}

        <footer className={styles.foot}>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={goBack}
            disabled={step === 0 || busy}
          >
            <ArrowLeft size={15} /> 上一步
          </button>

          <div className={styles.dots} role="tablist" aria-label="引导进度">
            {Array.from({ length: STEP_COUNT }, (_, i) => (
              <button
                key={i}
                type="button"
                className={`${styles.dot} ${i === step ? styles.dotActive : ''}`}
                onClick={() => goTo(i)}
                aria-label={`第 ${i + 1} 步`}
                aria-current={i === step}
              />
            ))}
          </div>

          <button
            ref={primaryRef}
            type="button"
            className={styles.primaryBtn}
            onClick={goNext}
            disabled={busy || !canNext}
            data-testid="onboarding-next"
          >
            {busy ? '正在写入…' : isLast ? '完成，进入工作台' : step === 0 ? '开始设置（约 90 秒）' : '就这样，下一步'}
            {!isLast && !busy && <ArrowRight size={15} />}
          </button>
        </footer>
      </div>

      {askLeave && (
        <div className={styles.confirmBackdrop} role="dialog" aria-modal="true" aria-label="确认跳过">
          <div className={styles.confirmCard}>
            <h3 className={styles.h2}>要跳过设置吗？</h3>
            <p className={styles.desc}>跳过后不会再自动弹出来；想重开可以去「设置 → 关于」。</p>
            <div className={styles.confirmActions}>
              <button type="button" className={styles.ghostBtn} onClick={() => setAskLeave(false)} data-testid="esc-no">
                继续设置
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => {
                  setAskLeave(false);
                  leave({ taskIds: [] });
                }}
                data-testid="esc-yes"
              >
                跳过并离开
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
