// B3 学期与课表 · 模块页面
//
// 一个页面装下四件事：学期 / 作息表 / 课程 / 周课表 + 一键生成时间块。
// 拆成多个子页面对演示没好处（3 分钟演示要能一屏走完），所以用分区滚动布局。

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Course, Direction, InvestmentAttr, OddEven } from '@contracts/types';
import { buildSectionSlots, sectionsOverlap } from './sections';
import type { ScheduleConfig } from './sections';
import { currentWeek, WEEKDAY_LABELS } from './week-index';
import { generateAllTimeBlocks } from './generate-blocks';
import type { GenerateResult } from './generate-blocks';
import {
  activeSemester,
  coursesOf,
  examsOf,
  loadState,
  newId,
  removeExam,
  removeSemester,
  resetState,
  setActive,
  upsertExam,
  upsertSemester,
} from './semester-store';
import type { SemesterState } from './semester-store';
import {
  loadLiveState,
  persistActiveSemester,
  persistCourse,
  persistCourseRemove,
  persistExam,
  persistExamRemove,
  persistLocalState,
  persistSchedule,
  persistSemester,
  persistSemesterRemove,
} from './live-semester-store';
import { toast } from '../../app/shell-api.ts';
import { generateExamBlocks } from './exams';
import SemesterCrud from './SemesterCrud';
import ExamEditor from './ExamEditor';
import { mockTaskStore } from './mock-task-store';
import { isLive, taskStore } from './live-task-store';
import TimetableGrid from './TimetableGrid';
import type { ParityFilter } from './TimetableGrid';
import ScheduleEditor from '../ingest/ScheduleEditor';
import styles from './semester.module.css';

const PARITY_OPTIONS: { value: ParityFilter; label: string }[] = [
  { value: 'all', label: '全部周' },
  { value: 'odd', label: '单周' },
  { value: 'even', label: '双周' },
];

interface CourseForm {
  name: string;
  teacher: string;
  location: string;
  weekday: number;
  startSection: number;
  endSection: number;
  oddEven: OddEven;
  color: string;
  credits: number;
  /** 空串 = 不设置；设置后该课程生成的时间块任务会继承 */
  defaultDirection: Direction | '';
  defaultInvestment: InvestmentAttr | '';
}

const EMPTY_FORM: CourseForm = {
  name: '',
  teacher: '',
  location: '',
  weekday: 1,
  startSection: 1,
  endSection: 2,
  oddEven: 'all',
  color: '#4b5563',
  credits: 2,
  defaultDirection: '',
  defaultInvestment: '',
};

export default function SemesterPage() {
  const [state, setState] = useState<SemesterState>(() => loadState());
  const [parity, setParity] = useState<ParityFilter>('all');
  const [form, setForm] = useState<CourseForm>(EMPTY_FORM);
  const [courseFormOpen, setCourseFormOpen] = useState(false);
  // 课程编辑：非 null 时表单进入「编辑模式」，保存走同一 id 的 upsert
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [confirmingEditDelete, setConfirmingEditDelete] = useState(false);
  const [warn, setWarn] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [taskCount, setTaskCount] = useState(0);
  const [examGenerating, setExamGenerating] = useState(false);
  // 删除课程的两步行内确认：第一次点击仅进入确认态，再点「确认删除」才真正移除
  const [confirmingCourseId, setConfirmingCourseId] = useState<string | null>(null);
  // 批量删除：勾选多门课一次性删除（已生成的时间块任务保留）
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);
  // 时间冲突挂起（T-22）：检测到冲突时不直接落库，等用户明确选「仍然保存」或「返回修改」
  const [pendingClash, setPendingClash] = useState<string | null>(null);

  const exams = useMemo(() => examsOf(state), [state]);
  const today = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const generateExams = useCallback(async () => {
    setExamGenerating(true);
    try {
      const r = await generateExamBlocks(exams, taskStore);
      setResult(`考试时间块：新增 ${r.created} 条，跳过 ${r.skipped} 条已存在`);
      setTaskCount(await taskStore.count());
    } catch (err) {
      setResult(`生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExamGenerating(false);
    }
  }, [exams]);

  // 双源统一（T-20/T-26）：Tauri 下学期/课程/考试/作息全部走 SQLite，
  // localStorage 仅在浏览器预览兜底；首次进入会把旧 localStorage 数据一次性迁入
  const [liveData, setLiveData] = useState(false);
  const reload = useCallback(async () => {
    const snap = await loadLiveState();
    setState(snap.state);
    setLiveData(snap.live);
    if (snap.migrated) {
      toast('已把浏览器里的课表/考试数据迁入数据库（原数据已留底）', 'ok');
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 从「智能摄入」自动识别作息并写库后，课表页要即时刷新（页面可能一直挂载着）
  useEffect(() => {
    const onScheduleUpdated = () => {
      void reload();
    };
    window.addEventListener('onepage:schedule-updated', onScheduleUpdated);
    return () => window.removeEventListener('onepage:schedule-updated', onScheduleUpdated);
  }, [reload]);

  const semester = activeSemester(state);
  const courses = useMemo(() => coursesOf(state), [state]);

  // 切换学期时清空批量选择，避免把上一学期的 id 带到本学期
  useEffect(() => {
    setSelectedCourseIds([]);
    setConfirmingBulkDelete(false);
  }, [semester.id]);
  const week = currentWeek(semester);
  const slots = useMemo(() => buildSectionSlots(state.schedule), [state.schedule]);

  // 非 live（浏览器预览）才整体回写 localStorage；live 由各动作的 persist* 直写库
  useEffect(() => {
    if (!liveData) persistLocalState(state);
  }, [state, liveData]);

  // 数据层接管状态：false = mock 兜底中（浏览器预览），才显示「重置演示数据」
  const [live, setLive] = useState(true);

  useEffect(() => {
    void taskStore.count().then(setTaskCount);
    void isLive().then(setLive);
  }, []);

  const updateSchedule = (patch: Partial<ScheduleConfig>) => {
    setState((prev) => {
      const nextSchedule: ScheduleConfig = { ...prev.schedule, ...patch };
      // 手动改统一作息参数时，丢弃截图识别的逐节时间，否则改了不生效
      if (
        patch.firstStartTime !== undefined ||
        patch.lessonMinutes !== undefined ||
        patch.breakMinutes !== undefined ||
        patch.sectionCount !== undefined
      ) {
        delete nextSchedule.sectionTimes;
        delete nextSchedule.periods;
        nextSchedule.manualOverride = true;
      }
      const next = { ...prev, schedule: nextSchedule };
      void persistSchedule(next.schedule).then(() => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('onepage:schedule-updated'));
        }
      });
      return next;
    });
  };

  const startEditCourse = (course: Course) => {
    setForm({
      name: course.name,
      teacher: course.teacher ?? '',
      location: course.location ?? '',
      weekday: course.weekday,
      startSection: course.startSection,
      endSection: course.endSection,
      oddEven: course.oddEven,
      color: course.color,
      credits: course.credits ?? 2,
      defaultDirection: course.defaultDirection ?? '',
      defaultInvestment: course.defaultInvestment ?? '',
    });
    setEditingCourseId(course.id);
    setCourseFormOpen(true);
    setConfirmingEditDelete(false);
    setWarn(null);
    setPendingClash(null);
  };

  const saveCourse = async () => {
    const lo = Math.min(form.startSection, form.endSection);
    const hi = Math.max(form.startSection, form.endSection);
    const course: Course = {
      id: editingCourseId ?? newId('course'),
      semesterId: semester.id,
      name: form.name.trim(),
      teacher: form.teacher.trim() || undefined,
      location: form.location.trim() || undefined,
      weekday: form.weekday,
      startSection: lo,
      endSection: hi,
      oddEven: form.oddEven,
      color: form.color,
      credits: form.credits,
      defaultDirection: form.defaultDirection || undefined,
      defaultInvestment: form.defaultInvestment || undefined,
      courseStatus: 'taking',
    };
    // P1：乐观更新必须等待数据层确认；失败还原列表并提示，杜绝「界面已存、实际未写」
    const previous = state;
    setState((prev) => ({
      ...prev,
      courses: editingCourseId
        ? prev.courses.map((c) => (c.id === editingCourseId ? course : c))
        : [...prev.courses, course],
    }));
    try {
      const ok = await persistCourse(course);
      if (!ok) throw new Error('数据层未确认写入（可能不可用）');
    } catch (e) {
      setState(previous);
      setWarn(`课程保存失败，已还原：${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    setEditingCourseId(null);
    setConfirmingEditDelete(false);
    setForm({ ...EMPTY_FORM, weekday: form.weekday });
    setPendingClash(null);
    setWarn(null);
  };

  const addCourse = () => {
    if (!form.name.trim()) {
      setWarn('课程名不能为空');
      return;
    }
    const lo = Math.min(form.startSection, form.endSection);
    const hi = Math.max(form.startSection, form.endSection);

    // 冲突处理（规格 F3 + T-22）：不静默保存，挂起等用户明确选择
    const clash = courses.find(
      (c) => c.weekday === form.weekday && (c.oddEven === 'all' || form.oddEven === 'all' || c.oddEven === form.oddEven) && sectionsOverlap(
        { startSection: lo, endSection: hi },
        { startSection: c.startSection, endSection: c.endSection },
      ),
    );
    if (clash) {
      setWarn(null);
      setPendingClash(
        `与已保存的「${clash.name}」在${WEEKDAY_LABELS[form.weekday - 1]} ${lo}–${hi} 节时间重叠`,
      );
      return;
    }
    saveCourse();
  };

  // 表单一旦改动，之前的冲突挂起即失效（信息已过时）
  useEffect(() => {
    setPendingClash(null);
  }, [form]);

  const removeCourse = async (id: string) => {
    // P1：删除同样等待数据层确认，失败还原（与 saveCourse 同一回滚模式）
    const previous = state;
    setState((prev) => ({ ...prev, courses: prev.courses.filter((c) => c.id !== id) }));
    // 已删除的课要从批量选中集合里同步移除，否则「全选」状态和计数会虚高
    setSelectedCourseIds((prev) => prev.filter((x) => x !== id));
    try {
      const ok = await persistCourseRemove(id);
      if (!ok) throw new Error('数据层未确认删除（可能不可用）');
    } catch (e) {
      setState(previous);
      setWarn(`课程删除失败，已还原：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const allSelected = courses.length > 0 && selectedCourseIds.length === courses.length;

  const toggleCourseSelected = (id: string): void => {
    setSelectedCourseIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = (): void => {
    setSelectedCourseIds(allSelected ? [] : courses.map((c) => c.id));
  };

  const bulkDelete = (): void => {
    const ids = [...selectedCourseIds];
    setSelectedCourseIds([]);
    setConfirmingBulkDelete(false);
    setConfirmingCourseId(null);
    for (const id of ids) removeCourse(id);
    // 正在编辑的课在删除清单里：退出编辑态，避免表单指向已删除的课程
    if (editingCourseId && ids.includes(editingCourseId)) {
      setEditingCourseId(null);
      setConfirmingEditDelete(false);
      setForm({ ...EMPTY_FORM });
    }
  };

  const generate = useCallback(async () => {
    setGenerating(true);
    setResult(null);
    try {
      const results: GenerateResult[] = await generateAllTimeBlocks(
        courses,
        semester,
        taskStore,
        state.schedule,
        { skipPast: true },
      );
      const created = results.reduce((sum, r) => sum + r.created, 0);
      const skipped = results.reduce((sum, r) => sum + r.skipped, 0);
      setResult(`本次新增 ${created} 条时间块，跳过 ${skipped} 条（已存在或已逾期）；已上完的课不会再生成待办`);
      setTaskCount(await taskStore.count());
    } catch (err) {
      setResult(`生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGenerating(false);
    }
  }, [courses, semester, state.schedule]);

  // 课表页的手动编辑器与截图识别共用同一份作息；手改后标记 manualOverride
  const saveScheduleFromEditor = useCallback(async (config: ScheduleConfig) => {
    const next = { ...config, manualOverride: true };
    setState((prev) => ({ ...prev, schedule: next }));
    const saved = await persistSchedule(next);
    if (!saved) {
      const snap = await loadLiveState();
      persistLocalState({ ...snap.state, schedule: next });
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('onepage:schedule-updated'));
    }
  }, []);

  return (
    <div className={styles.page}>
      <header className="ui-page-head">
        <h1 className="ui-page-title">学期与课表</h1>
        <p className="ui-page-sub">
          作息表决定「节次」换算成几点几分；课程按单双周展开成具体日期后，一键生成时间块任务。
        </p>
      </header>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h3>{semester.name}</h3>
          <span className={styles.badge}>
            {week === null ? '未开学 / 已结束' : `第 ${week} 周 · ${week % 2 === 1 ? '单周' : '双周'}`}
          </span>
        </div>
        <div className={styles.kv}>
          <span>学年 {semester.academicYear}</span>
          <span>
            {semester.startDate} → {semester.endDate}
          </span>
          <span>共 {semester.totalWeeks} 周</span>
          <span>课程 {courses.length} 门</span>
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h3>周课表</h3>
          <div className={styles.segmented}>
            {PARITY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={parity === opt.value ? styles.segActive : styles.seg}
                onClick={() => setParity(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <TimetableGrid courses={courses} schedule={state.schedule} parity={parity} />
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h3>作息表</h3>
        </div>
        <div className={styles.formRow}>
          <label className={styles.field}>
            <span>第 1 节开始</span>
            <input
              type="time"
              value={state.schedule.firstStartTime}
              onChange={(e) => updateSchedule({ firstStartTime: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>每节时长（分钟）</span>
            <input
              type="number"
              min={20}
              max={120}
              value={state.schedule.lessonMinutes}
              onChange={(e) => updateSchedule({ lessonMinutes: Number(e.target.value) })}
            />
          </label>
          <label className={styles.field}>
            <span>课间（分钟）</span>
            <input
              type="number"
              min={0}
              max={60}
              value={state.schedule.breakMinutes}
              onChange={(e) => updateSchedule({ breakMinutes: Number(e.target.value) })}
            />
          </label>
          <label className={styles.field}>
            <span>总节数</span>
            <input
              type="number"
              min={1}
              max={20}
              value={state.schedule.sectionCount}
              onChange={(e) => updateSchedule({ sectionCount: Number(e.target.value) })}
            />
          </label>
        </div>
        {state.schedule.sectionTimes && state.schedule.sectionTimes.length > 0 && (
          <p className={styles.hint}>
            当前使用截图识别的逐节时间（含午休/晚休）；修改上面的开始/时长/课间会切回统一作息。
          </p>
        )}
        <div className={styles.slotStrip}>
          {slots.map((s) => (
            <span key={s.section} className={styles.slot}>
              {s.section}·{s.start}-{s.end}
            </span>
          ))}
        </div>
      </section>

      {/* P2：逐节自定义收叠为可选高级项——默认只有统一作息（开始/时长/课间/总节数），
          消除两套编辑器并存的困惑；正在使用逐节时间（含午休）时默认展开 */}
      <details
        open={Boolean(state.schedule.sectionTimes && state.schedule.sectionTimes.length > 0)}
        style={{ margin: '0 0 12px', fontSize: 13 }}
      >
        <summary style={{ cursor: 'pointer', color: 'var(--app-text-muted)' }}>
          逐节自定义时间（可选，适合有午休/晚休的作息）
        </summary>
        <div style={{ marginTop: 10 }}>
          <ScheduleEditor schedule={state.schedule} onSave={saveScheduleFromEditor} />
        </div>
      </details>

      <SemesterCrud
        semesters={state.semesters}
        activeId={state.activeSemesterId}
        currentWeekOf={(s) => currentWeek(s)}
        onCreate={(s) => {
          setState((prev) => upsertSemester(prev, s));
          void persistSemester(s);
        }}
        onSelect={(id) => {
          setState((prev) => setActive(prev, id));
          // live 下切完学期要重拉该学期的课程/考试
          void persistActiveSemester(id).then((ok) => {
            if (ok) void reload();
          });
        }}
        onRemove={(id) => {
          setState((prev) => removeSemester(prev, id));
          void persistSemesterRemove(id).then((ok) => {
            if (ok) void reload();
          });
        }}
      />

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h3>课程</h3>
          <button
            type="button"
            className="ui-btn-ghost"
            aria-expanded={courseFormOpen}
            onClick={() => setCourseFormOpen((v) => !v)}
          >
            ＋ 新建课程
          </button>
        </div>

        {courseFormOpen && (
          <>
            <div className={styles.formGrid}>
            {/* P2：新建课程只需 课程名/星期/起止节 核心 4 项，其余收进「更多选项」 */}
            <label className={`${styles.field} ${styles.formGridWide}`}>
              <span>课程名</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="高等数学" />
            </label>
            <label className={styles.field}>
              <span>星期</span>
              <select value={form.weekday} onChange={(e) => setForm({ ...form, weekday: Number(e.target.value) })}>
                {WEEKDAY_LABELS.map((label, idx) => (
                  <option key={label} value={idx + 1}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>起始节</span>
              <input
                type="number"
                min={1}
                max={state.schedule.sectionCount}
                value={form.startSection}
                onChange={(e) => setForm({ ...form, startSection: Number(e.target.value) })}
              />
            </label>
            <label className={styles.field}>
              <span>结束节</span>
              <input
                type="number"
                min={1}
                max={state.schedule.sectionCount}
                value={form.endSection}
                onChange={(e) => setForm({ ...form, endSection: Number(e.target.value) })}
              />
            </label>
          </div>
          {/* P2：教师/地点/单双周/颜色/学分/默认方向与投资属性默认折叠；编辑课程时展开 */}
          <details open={Boolean(editingCourseId)} style={{ margin: '4px 0', fontSize: 13 }}>
            <summary style={{ cursor: 'pointer', color: 'var(--app-text-muted)' }}>
              更多选项（教师 / 地点 / 单双周 / 学分等）
            </summary>
            <div className={styles.formGrid} style={{ marginTop: 10 }}>
            <label className={styles.field}>
              <span>教师</span>
              <input value={form.teacher} onChange={(e) => setForm({ ...form, teacher: e.target.value })} placeholder="张老师" />
            </label>
            <label className={styles.field}>
              <span>地点</span>
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="教三-201" />
            </label>
            <label className={styles.field}>
              <span>单双周</span>
              <select value={form.oddEven} onChange={(e) => setForm({ ...form, oddEven: e.target.value as OddEven })}>
                <option value="all">每周</option>
                <option value="odd">单周</option>
                <option value="even">双周</option>
              </select>
            </label>
            <label className={styles.field}>
              <span>颜色</span>
              <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
            </label>
            <label className={styles.field}>
              <span>学分</span>
              <input
                type="number"
                min={0}
                max={20}
                step={0.5}
                value={form.credits}
                onChange={(e) => setForm({ ...form, credits: Number(e.target.value) })}
              />
            </label>
            <label className={styles.field}>
              <span>默认方向</span>
              <select
                value={form.defaultDirection}
                onChange={(e) => setForm({ ...form, defaultDirection: e.target.value as Direction | '' })}
              >
                <option value="">不设置</option>
                <option value="kaoyan">考研</option>
                <option value="baoyan">保研</option>
                <option value="employment">就业</option>
                <option value="abroad">出国</option>
                <option value="exploration">探索</option>
                <option value="personal">个人</option>
              </select>
            </label>
            <label className={styles.field}>
              <span>默认投资属性</span>
              <select
                value={form.defaultInvestment}
                onChange={(e) => setForm({ ...form, defaultInvestment: e.target.value as InvestmentAttr | '' })}
              >
                <option value="">不设置</option>
                <option value="investment">投资型</option>
                <option value="consumption">消耗型</option>
                <option value="exploration">探索型</option>
              </select>
            </label>
            </div>
          </details>
          <div className={styles.formActions}>
            <span className={styles.hint}>该课程生成的时间块任务会继承这两个设置</span>
            <button type="button" className="ui-btn-primary" onClick={addCourse}>
              {editingCourseId ? '保存修改' : '添加课程'}
            </button>
            {editingCourseId && (
              <>
                <button
                  type="button"
                  className="ui-btn-ghost"
                  onClick={() => {
                    setEditingCourseId(null);
                    setConfirmingEditDelete(false);
                    setForm({ ...EMPTY_FORM });
                    setWarn(null);
                    setPendingClash(null);
                  }}
                >
                  取消编辑
                </button>
                {confirmingEditDelete ? (
                  <>
                    <button
                      type="button"
                      className="ui-btn-ghost"
                      style={{ color: 'var(--app-danger)' }}
                      onClick={() => {
                        removeCourse(editingCourseId);
                        setEditingCourseId(null);
                        setConfirmingEditDelete(false);
                        setForm({ ...EMPTY_FORM });
                      }}
                    >
                      确认删除（时间块保留）
                    </button>
                    <button
                      type="button"
                      className="ui-btn-ghost"
                      onClick={() => setConfirmingEditDelete(false)}
                    >
                      取消删除
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="ui-btn-ghost"
                    style={{ color: 'var(--app-danger)' }}
                    onClick={() => setConfirmingEditDelete(true)}
                  >
                    删除这门课
                  </button>
                )}
              </>
            )}
          </div>
          </>
        )}

        {warn && <div className={styles.warn}>{warn}</div>}

        {pendingClash && (
          <div className={styles.warn} role="alertdialog" aria-label="课程时间冲突确认">
            <span>{pendingClash}。要仍然保存吗？</span>
            <span style={{ display: 'inline-flex', gap: 8, marginLeft: 12 }}>
              <button type="button" className="ui-btn-primary" onClick={saveCourse}>
                仍然保存
              </button>
              <button type="button" className="ui-btn-ghost" onClick={() => setPendingClash(null)}>
                返回修改
              </button>
            </span>
          </div>
        )}

        {confirmingBulkDelete && (
          <div className={styles.warn} role="alertdialog" aria-label="批量删除确认">
            <span>
              确认删除选中的 {selectedCourseIds.length} 门课程？已生成的时间块任务会保留。
            </span>
            <span style={{ display: 'inline-flex', gap: 8, marginLeft: 12 }}>
              <button type="button" className="ui-btn-primary" onClick={bulkDelete}>
                确认删除
              </button>
              <button type="button" className="ui-btn-ghost" onClick={() => setConfirmingBulkDelete(false)}>
                取消
              </button>
            </span>
          </div>
        )}

        <ul className={styles.courseList}>
          {courses.length > 0 && (
            <li className={styles.selectAllRow}>
              <label className={styles.selectAllLabel}>
                <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
                全选
              </label>
              {selectedCourseIds.length > 0 && (
                <button
                  type="button"
                  className={styles.linkBtn}
                  style={{ color: 'var(--app-danger)', gridColumn: '6 / -1', justifySelf: 'end' }}
                  onClick={() => setConfirmingBulkDelete(true)}
                >
                  删除选中（{selectedCourseIds.length}）
                </button>
              )}
            </li>
          )}
          {courses.map((c) => (
            <li key={c.id} className={styles.courseRow}>
              <input
                type="checkbox"
                checked={selectedCourseIds.includes(c.id)}
                onChange={() => toggleCourseSelected(c.id)}
                aria-label={`选择课程 ${c.name}`}
              />
              <span className={styles.swatch} style={{ background: c.color }} />
              <span className={styles.courseName} title={c.name}>
                {c.name}
              </span>
              <span
                className={styles.courseTeacher}
                title={c.teacher ? `教师：${c.teacher}` : '教师未填写'}
              >
                {c.teacher || '—'}
              </span>
              <span
                className={styles.courseInfo}
                title={`${WEEKDAY_LABELS[c.weekday - 1]} 第 ${c.startSection}–${c.endSection} 节 · ${
                  c.oddEven === 'all' ? '每周' : c.oddEven === 'odd' ? '单周' : '双周'
                }${c.location ? ` · ${c.location}` : ''}`}
              >
                {WEEKDAY_LABELS[c.weekday - 1]} 第 {c.startSection}–{c.endSection} 节 ·{' '}
                {c.oddEven === 'all' ? '每周' : c.oddEven === 'odd' ? '单周' : '双周'}
                {c.location ? ` · ${c.location}` : ''}
              </span>
              {confirmingCourseId === c.id ? (
                <span className={styles.courseRowConfirm}>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    style={{ color: 'var(--app-danger)' }}
                    title="已生成的时间块任务不受影响"
                    onClick={() => {
                      setConfirmingCourseId(null);
                      removeCourse(c.id);
                    }}
                  >
                    确认删除（时间块保留）
                  </button>
                  <button type="button" className={styles.linkBtn} onClick={() => setConfirmingCourseId(null)}>
                    取消
                  </button>
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={() => startEditCourse(c)}
                  >
                    编辑
                  </button>
                  <button type="button" className={styles.linkBtn} onClick={() => setConfirmingCourseId(c.id)}>
                    删除
                  </button>
                </>
              )}
            </li>
          ))}
          {courses.length === 0 && <li className={styles.hint}>还没有课程</li>}
        </ul>
      </section>

      <ExamEditor
        exams={exams}
        courses={courses}
        semesterId={semester.id}
        today={today}
        generating={examGenerating}
        onCreate={(exam) => {
          setState((prev) => upsertExam(prev, exam));
          void persistExam(exam);
        }}
        onRemove={(id) => {
          setState((prev) => removeExam(prev, id));
          void persistExamRemove(id);
        }}
        onGenerate={() => void generateExams()}
      />

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h3>课程 → 时间块任务</h3>
        </div>
        <div className={styles.formRow}>
          <button type="button" className="ui-btn-primary" onClick={() => void generate()} disabled={generating}>
            {generating ? '生成中…' : '一键生成时间块'}
          </button>
          {!live && (
            <button
              type="button"
              className="ui-btn-ghost"
              onClick={() => {
                setState(resetState());
                setParity('all');
                setWarn(null);
                setResult(null);
                void mockTaskStore.reset().then(() => setTaskCount(0));
              }}
            >
              重置演示数据
            </button>
          )}
        </div>
        {result && <div className={styles.result}>{result}</div>}
      </section>
    </div>
  );
}
