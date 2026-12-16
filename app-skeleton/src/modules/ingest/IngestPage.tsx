// B2 智能摄入 · 模块页面
//
// 两个入口对应规格 F17.1 的 v1.0 范围：
//   ① 粘贴文本 / 剪贴板文本 → 规则抽取（完全可用，不依赖任何外部权限）
//   ② 截图/图片 → OCR → 规则抽取（真 OCR 未就绪时自动回退到样本回放）
// 两者都走同一条「抽取 → 去重 → 确认面板 → 入库」的流水线。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IngestCandidate } from './rules';
import {
  ocrImage,
  ocrRegion,
  ocrSectionAxis,
  detectCourseBlocks,
  isTauriRuntime,
  listFixtures,
} from './ocr-client';
import { analyze, commit, statsText } from './pipeline';
import type { CandidateStats } from './dedupe';
import { ingestMockStore } from './mock-task-store';
import { isLive, taskStore } from './live-task-store';
import {
  liveCourseNames,
  loadLiveState,
  persistLocalState,
  persistSchedule,
} from '../semester/live-semester-store.ts';
import { normalizeSchedule } from '../semester/sections';
import type { ScheduleConfig, SectionSlot } from '../semester/sections';
import { defaultPeriods } from '../semester/period-schedule';
import { trackUsage } from '../../app/usage-tracker.ts';
import ConfirmPanel from './ConfirmPanel';
import CourseConfirmPanel from './CourseConfirmPanel';
import ScheduleEditor from './ScheduleEditor';
import {
  applyCourseNameCorrections,
  blockSpan,
  cellTextFromWords,
  cleanCourseName,
  isCourseNameLike,
  separateNameAndLocation,
  detectScheduleFromMarks,
  draftFromBlock,
  draftIssue,
  extractCourses,
  extractTimeMarks,
  findCourseCells,
  findGridCells,
  inferGrid,
  makeDraft,
  mergeDraftFields,
  mergeDrafts,
  normalizeCourseBlocks,
  orderDrafts,
  parseCourseCell,
} from './course-extract';
import type { CourseDraft, DetectedSchedule, OcrWordLike } from './course-extract';
import {
  detectDocumentKind,
  decodeDocumentText,
  extractCsvRows,
  extractDocx,
  extractPdfText,
  extractXlsx,
  looksLikeTimetableText,
  normalizeTimetableText,
  parseColumnarCourses,
  parsePdfCourseCards,
  parseTimetableRows,
  rebuildTableRows,
  renderPdfPagesToJpeg,
  type DocumentKind,
} from './document-import';
import { importCourses } from '../../app/import-service';
import { errorMessage, parseFailureText } from './parse-failure';
import styles from './ingest.module.css';

type SourceKind = 'text' | 'image';

/** 候选最终清理：合并后的名称再洗一次地点碎片，并过滤非课程名 */
function finalizeCourseDrafts(drafts: CourseDraft[]): CourseDraft[] {
  return drafts
    .map(separateNameAndLocation)
    .map((draft) => ({ ...draft, name: cleanCourseName(draft.name) }))
    .filter((draft) => isCourseNameLike(draft.name));
}

const EMPTY_STATS: CandidateStats = { total: 0, selected: 0, duplicates: 0, lowConfidence: 0 };

const DEMO_TEXT = `【通信原理】10月8日之前提交实验报告
1. 大学物理 复习第5章 下周三
2. 高等数学 习题3.2 10/9 交
【英语】10月10日 14:00 小组展示`;

const DEMO_COURSES = ['通信原理', '大学物理', '高等数学', '英语'];

/**
 * 逐格 OCR 的重试阶梯：默认分页模式识别不到课程名时，依次换 psm 6/11，
 * 再换二值化阈值 180/130（浅底、低对比截图上 150 可能把字也变白）。
 * 只要某一次能解析出 ≥2 字的课程名就返回，避免为正常格子多跑 OCR。
 */
const OCR_ATTEMPTS: Array<readonly [number | undefined, number | undefined]> = [
  [undefined, undefined],
  [6, undefined],
  [11, undefined],
  [undefined, 180],
  [6, 180],
  [6, 130],
];

/**
 * 课程格 OCR 文本质量分：中文越多越可信，乱码/长串英文噪声/过短扣分。
 * 用于在多档 OCR 候选里择优，避免接受「学2大物理1H)」这类乱序或残缺结果。
 */
function scoreCellText(text: string): number {
  const parsed = parseCourseCell(text);
  const cjk = (parsed.name.match(/[\u4e00-\u9fa5]/g) ?? []).length;
  if (cjk < 2) return -1;
  let score = cjk * 2;
  if (parsed.location) score += 6;
  const noise = (parsed.name.match(/[^\u4e00-\u9fa5A-Za-z0-9()（）]/g) ?? []).length;
  score -= noise * 3;
  const latinRuns = parsed.name.match(/[A-Za-z]{3,}/g) ?? [];
  score -= latinRuns.length * 3;
  if (cjk <= 3) score -= 4;
  return score;
}

/**
 * 单格候选综合分：文本质量为主，Tesseract 置信度作小幅加权（区分「都能读」时的相近结果）。
 */
function candidateScore(text: string, confidence: number): number {
  const conf = Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0;
  return scoreCellText(text) + conf * 3;
}

/**
 * 单格多档 OCR 后择优：默认 / psm6 / psm11 / 二值化阈值变体各跑一次，收集候选，
 * 选中文最连贯、噪声最少、置信度最高的那份。旧实现「第一次解析出 ≥2 字就返回」会把乱序结果当成功。
 */
async function ocrCellWithRetry(
  path: string,
  rect: { x: number; y: number; width: number; height: number },
): Promise<string> {
  const candidates: Array<{ text: string; confidence: number }> = [];
  for (const [psm, threshold] of OCR_ATTEMPTS) {
    try {
      const outcome = await ocrRegion(path, rect, psm, threshold);
      // 系统 OCR 识别质量稳定，首档即可返回，不必再跑 Tesseract 多档重试
      if (outcome.engine === 'windows-ocr' && outcome.text.trim()) return outcome.text;
      if (outcome.text.trim()) candidates.push(outcome);
    } catch {
      // 单次模式失败不阻断，继续下一档
    }
    // 前两档里已经有高质量结果就提前结束，避免每格都跑满 6 次拖慢导入
    if (
      candidates.length >= 2 &&
      Math.max(...candidates.map((c) => candidateScore(c.text, c.confidence))) >= 12
    ) {
      break;
    }
  }
  if (candidates.length === 0) return '';
  let best = candidates[0];
  let bestScore = candidateScore(best.text, best.confidence);
  for (const candidate of candidates) {
    const score = candidateScore(candidate.text, candidate.confidence);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best.text;
}

/** 补扫用的轻量 OCR：只跑默认 + psm6 两档，空格的失败也快，避免补扫把导入拖慢 */
async function ocrCellQuick(
  path: string,
  rect: { x: number; y: number; width: number; height: number },
): Promise<string> {
  let best = '';
  let bestScore = -1;
  for (const [psm, threshold] of OCR_ATTEMPTS.slice(0, 2)) {
    try {
      const outcome = await ocrRegion(path, rect, psm, threshold);
      if (outcome.engine === 'windows-ocr' && outcome.text.trim()) return outcome.text;
      const score = candidateScore(outcome.text, outcome.confidence);
      if (score > bestScore) {
        best = outcome.text;
        bestScore = score;
      }
    } catch {
      // 忽略单档失败
    }
  }
  return best;
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function invokeTauri<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

function baseName(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop() ?? path;
}

/** 多页/多表合并时按「课程名+星期+节次」去重，保留不同天/不同节的同名课。 */
function dedupeCourseDrafts(drafts: CourseDraft[]): CourseDraft[] {
  const seen = new Set<string>();
  return drafts.filter((draft) => {
    // 同名同节次但不同教学班/地点（如两个「音乐素养」503/501）必须保留为两门
    const key = `${draft.name.trim()}|${draft.weekday}|${draft.startSection}|${draft.endSection}|${draft.location ?? ''}|${draft.teacher ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// parseFailureText 已抽到 ./parse-failure（纯函数，便于单测）；这里 re-export 保持旧导入可用
export { parseFailureText };

export default function IngestPage() {
  const [tab, setTab] = useState<SourceKind>('text');
  const [rawText, setRawText] = useState('');
  const [candidates, setCandidates] = useState<IngestCandidate[]>([]);
  const [stats, setStats] = useState<CandidateStats>(EMPTY_STATS);
  const [source, setSource] = useState<SourceKind>('text');
  const [dedupeEnabled, setDedupeEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [replayNote, setReplayNote] = useState<string | null>(null);
  // P2：识别引擎/置信度/耗时等技术详情——悬浮在状态徽章上才显示，不占常驻文案
  const [ocrDetail, setOcrDetail] = useState<string | null>(null);
  const [courseDrafts, setCourseDrafts] = useState<CourseDraft[]>([]);
  // 截图里识别到作息时间后自动应用到设置，并保留旧值供「恢复原作息」
  const [scheduleNote, setScheduleNote] = useState<{
    previous: ScheduleConfig;
    applied: ScheduleConfig;
    evidence: string;
  } | null>(null);
  const [currentSchedule, setCurrentSchedule] = useState<ScheduleConfig | null>(null);
  const [pendingDetected, setPendingDetected] = useState<DetectedSchedule | null>(null);
  const [stored, setStored] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  // 课程名来源（双源统一 T-20/T-26）：live=当前学期 SQLite 课程，兜底 localStorage；都没有时用演示课程名
  const [courses, setCourses] = useState<string[]>(DEMO_COURSES);
  const fixtures = useMemo(() => listFixtures(), []);

  // 数据层接管状态：false = mock 兜底中（浏览器预览），才显示 mock 工具按钮
  const [live, setLive] = useState(true);

  const refreshCount = useCallback(async () => {
    setStored(await taskStore.count());
  }, []);

  /** 把作息写库；live 失败时重试一次，再退回 localStorage；并通知课表页刷新 */
  const persistScheduleConfig = useCallback(async (config: ScheduleConfig): Promise<boolean> => {
    let saved = await persistSchedule(config);
    if (!saved) saved = await persistSchedule(config);
    if (!saved) {
      try {
        const snap = await loadLiveState();
        persistLocalState({ ...snap.state, schedule: config });
      } catch {
        /* 保留当前页面状态 */
      }
    }
    setCurrentSchedule(config);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('onepage:schedule-updated'));
    }
    return saved;
  }, []);

  const handleSaveManual = useCallback(
    async (config: ScheduleConfig) => {
      const next = { ...config, manualOverride: true };
      const saved = await persistScheduleConfig(next);
      setPendingDetected(null);
      setScheduleNote(null);
      setNotice(
        saved
          ? '上课时间已保存：周课表左侧时间已更新；已生成的时间块任务不变。'
          : '上课时间已更新到当前页面，但写库失败；请稍后重试或重启应用。',
      );
    },
    [persistScheduleConfig],
  );

  const handleUseDetected = useCallback(async () => {
    const detected = pendingDetected;
    if (!detected) return;
    const previous = currentSchedule ?? (await loadLiveState()).state.schedule;
    const sectionTimes = detected.sectionTimes;
    const periods =
      sectionTimes && sectionTimes.length > 0
        ? defaultPeriods({ ...previous, sectionTimes, periods: undefined })
        : undefined;
    const next = normalizeSchedule({
      ...previous,
      firstStartTime: detected.firstStartTime,
      lessonMinutes: detected.lessonMinutes ?? previous.lessonMinutes,
      breakMinutes: detected.breakMinutes ?? previous.breakMinutes,
      sectionTimes,
      sectionCount: sectionTimes?.length ?? previous.sectionCount,
      periods,
      manualOverride: false,
    });
    await persistScheduleConfig(next);
    setPendingDetected(null);
    setScheduleNote({ previous, applied: next, evidence: detected.evidence });
    setNotice('已使用截图识别结果更新上课时间');
  }, [pendingDetected, currentSchedule, persistScheduleConfig]);

  /**
   * 从截图 OCR 词坐标提取 HH:MM 时间轴，换算成作息表并写入设置。
   * 若用户手动保存过作息，只记下识别结果作为候选，不覆盖手动设置。
   */
  const applyDetectedSchedule = useCallback(
    async (words: OcrWordLike[]) => {
      try {
        const detected = detectScheduleFromMarks(extractTimeMarks(words));
        if (!detected) return;
        const snap = await loadLiveState();
        const previous = snap.state.schedule;
        if (previous.manualOverride) {
          setPendingDetected(detected);
          setNotice(
            '识别到作息，但已保留你的手动设置；可在「上课时间（手动设置）」里点「使用识别结果」覆盖。',
          );
          return;
        }
        const useTimes =
          detected.sectionTimes && detected.sectionTimes.length >= previous.sectionCount;
        const sectionTimes = useTimes ? detected.sectionTimes : undefined;
        const periods = sectionTimes
          ? defaultPeriods({ ...previous, sectionTimes, periods: undefined })
          : undefined;
        const applied = normalizeSchedule({
          ...previous,
          firstStartTime: detected.firstStartTime,
          lessonMinutes: detected.lessonMinutes ?? previous.lessonMinutes,
          breakMinutes: detected.breakMinutes ?? previous.breakMinutes,
          sectionTimes,
          sectionCount: sectionTimes?.length ?? previous.sectionCount,
          periods,
          manualOverride: false,
        });
        const same =
          applied.firstStartTime === previous.firstStartTime &&
          applied.lessonMinutes === previous.lessonMinutes &&
          applied.breakMinutes === previous.breakMinutes &&
          JSON.stringify(applied.sectionTimes ?? null) ===
            JSON.stringify(previous.sectionTimes ?? null) &&
          JSON.stringify(applied.periods ?? null) === JSON.stringify(previous.periods ?? null);
        if (same) return;
        await persistScheduleConfig(applied);
        setPendingDetected(null);
        setScheduleNote({
          previous,
          applied,
          evidence: `${detected.evidence}${
            sectionTimes ? `，逐节时间 ${sectionTimes.length} 节` : ''
          }`,
        });
      } catch {
        // 作息识别/写入失败不影响课程导入
      }
    },
    [persistScheduleConfig],
  );

  const restoreSchedule = useCallback(async () => {
    if (!scheduleNote) return;
    try {
      await persistScheduleConfig(scheduleNote.previous);
      setNotice(
        `已恢复原作息：第 1 节 ${scheduleNote.previous.firstStartTime} 开始 · 每节 ${scheduleNote.previous.lessonMinutes} 分钟 · 课间 ${scheduleNote.previous.breakMinutes} 分钟`,
      );
    } catch {
      setNotice('恢复作息失败，可到「学期与课表」页手动修改');
    } finally {
      setScheduleNote(null);
    }
  }, [scheduleNote, persistScheduleConfig]);

  useEffect(() => {
    let cancelled = false;
    void liveCourseNames().then((names) => {
      if (!cancelled) setCourses(names ?? DEMO_COURSES);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 载入当前作息；课表页手动改作息或本页自动/手动保存后都能同步
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void loadLiveState().then((snap) => {
        if (!cancelled) setCurrentSchedule(snap.state.schedule);
      });
    };
    load();
    const onUpdated = () => load();
    if (typeof window !== 'undefined') {
      window.addEventListener('onepage:schedule-updated', onUpdated);
    }
    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('onepage:schedule-updated', onUpdated);
      }
    };
  }, []);

  useEffect(() => {
    void refreshCount();
    void isLive().then(setLive);
  }, [refreshCount]);

  const runAnalyze = useCallback(
    async (raw: string, kind: SourceKind) => {
      const result = await analyze(raw, taskStore, {
        importDate: today(),
        courses,
        dedupeEnabled,
      });
      setCandidates(result.candidates);
      setStats(result.stats);
      setSource(kind);
      setNotice(
        result.candidates.length === 0
          ? '没抽出任何条目：内容太短或没有任务信息，可以手动补几句再试'
          : `抽出 ${result.candidates.length} 条，请逐条确认后入库`,
      );
    },
    [courses, dedupeEnabled],
  );

  const handleAnalyzeText = useCallback(async () => {
    if (rawText.trim() === '') {
      setError('先把要导入的文字粘进来');
      return;
    }
    setBusy(true);
    setError(null);
    setReplayNote(null);
    try {
      const drafts = finalizeCourseDrafts(applyCourseNameCorrections(extractCourses(rawText), courses));
      if (drafts.length >= 2) {
        setCourseDrafts(drafts);
        setCandidates([]);
        setStats(EMPTY_STATS);
        setNotice(`识别到 ${drafts.length} 门课程：补全星期与节次后导入`);
        trackUsage('ingest.parse');
        return;
      }
      setCourseDrafts([]);
      await runAnalyze(rawText, 'text');
      trackUsage('ingest.parse');
    } catch (err) {
      setError(parseFailureText(err));
    } finally {
      setBusy(false);
    }
  }, [rawText, runAnalyze]);

  const recognizeImage = useCallback(
    async (path: string): Promise<{
      drafts: CourseDraft[];
      words: OcrWordLike[];
      unresolved: number;
      tableStructure: boolean;
      ocrText: string;
    }> => {
      const ocr = await ocrImage(path);
        // P2：默认只显示「识别完成，请核对」；引擎/置信度/耗时收进徽章悬浮详情
        if (ocr.replay) {
          setReplayNote(`演示模式：识别结果来自样本（${path.split(/[\\/]/).pop()}）`);
          setOcrDetail(null);
        } else {
          setReplayNote('识别完成，请核对');
          setOcrDetail(
            `识别引擎 ${ocr.engine} · 置信度 ${(ocr.confidence * 100).toFixed(0)}% · 耗时 ${ocr.elapsedMs}ms`,
          );
        }
        // ① 彩色课程块优先：按格子底色定位，不会因为「教研楼」等地点文字缺失而整格漏掉
        //    （周一「信号与系统」「习近平新时代…」就是因为地点锚点丢失/错列才漏的）
        // 先找彩色块：列/节次的推断可以借块的几何位置校准（Windows OCR 往往认不全表头）
        const rawBlocks = await detectCourseBlocks(path).catch(() => []);
        // 手机课表 App：相邻同色卡片会粘连成大块，按列宽/行高切开；同时取节次数字轴
        const blocks = normalizeCourseBlocks(rawBlocks, ocr.imageWidth, ocr.imageHeight);
        const sectionAxis = await ocrSectionAxis(path).catch(() => []);
        const grid = inferGrid(ocr.words, blocks, sectionAxis);
        if (blocks.length >= 3) {
          const blockDrafts: CourseDraft[] = [];
          let unresolved = 0;
          for (let i = 0; i < blocks.length; i += 1) {
            setNotice(`识别课程格… ${i + 1}/${blocks.length}`);
            try {
              const cellText = await ocrCellWithRetry(path, blocks[i]);
              let draft = draftFromBlock(blocks[i], cellText, grid);
              // 块 OCR 没出名字：先「扩边重认」（块边缘常把首/尾字切掉），再用全图词坐标兜底
              if (!draft || draft.name.trim().length < 2) {
                const pad = 10;
                const expandedText = await ocrCellWithRetry(path, {
                  x: Math.max(0, blocks[i].x - pad),
                  y: Math.max(0, blocks[i].y - pad),
                  width: blocks[i].width + pad * 2,
                  height: blocks[i].height + pad * 2,
                }).catch(() => '');
                const expandedDraft = expandedText
                  ? draftFromBlock(blocks[i], expandedText, grid)
                  : null;
                if (expandedDraft && expandedDraft.name.trim().length >= 2) draft = expandedDraft;
              }
              // 逐卡裁切会切掉边缘字（工程材料学II → 工程材料），全图词坐标通常更完整；
              // 两者合并：名称取更长、地点在房间号一致时取全图版本、教师取非空。
              const wordsText = cellTextFromWords(blocks[i], ocr.words);
              const wordsDraft = wordsText ? draftFromBlock(blocks[i], wordsText, grid) : null;
              draft = draft ? mergeDraftFields(draft, wordsDraft) : wordsDraft;
              if (draft && draft.name.trim().length >= 2) blockDrafts.push(draft);
              else unresolved += 1;
            } catch {
              // 单格失败不阻断其余格
            }
          }

          // 网格补扫：彩色块可能漏掉浅色/细窄格（如「人工智能导论」那类）。
          // 对所有没被任何块覆盖的网格单元再轻量 OCR 一次，只补空位，避免整门课丢失。
          const covered = blocks.map((block) => blockSpan(block, grid));
          const supplement = findGridCells(ocr.words, sectionAxis)
            .filter((cell) => {
              if (cell.weekday === null) return false;
              return !covered.some(
                (span) =>
                  span.weekday === cell.weekday &&
                  span.startSection !== null &&
                  span.endSection !== null &&
                  cell.startSection !== null &&
                  cell.endSection !== null &&
                  cell.startSection <= span.endSection &&
                  cell.endSection >= span.startSection,
              );
            })
            .slice(0, 12);
          for (let i = 0; i < supplement.length; i += 1) {
            setNotice(`补扫漏格… ${i + 1}/${supplement.length}`);
            try {
              const cell = supplement[i];
              const cellText = await ocrCellQuick(path, cell);
              const parsed = parseCourseCell(cellText);
              if (parsed.name.length >= 2 && /[\u4e00-\u9fa5]/.test(parsed.name)) {
                const draft = makeDraft(parsed.name, parsed.location, cellText);
                // 教师姓名同样进候选 / 待入库清单（旧版只有彩色块路径赋了 teacher，逐格与补扫都漏了）
                draft.teacher = parsed.teacher;
                draft.weekday = cell.weekday;
                draft.startSection = cell.startSection;
                draft.endSection = cell.endSection;
                blockDrafts.push(draft);
              }
            } catch {
              // 补扫失败不阻断其余格
            }
          }

          const merged = finalizeCourseDrafts(applyCourseNameCorrections(orderDrafts(mergeDrafts(blockDrafts)), courses));
          if (merged.length >= 2) {
            return { drafts: merged, words: ocr.words, unresolved, tableStructure: true, ocrText: ocr.text };
          }
        }

        // ② 逐格识别：每个课程格单独 OCR，课程名不会跨格混在一起
        const cells = findCourseCells(ocr.words, sectionAxis);
        if (cells.length >= 2) {
          const cellDrafts: CourseDraft[] = [];
          for (let i = 0; i < cells.length; i += 1) {
            setNotice(`逐格识别中… ${i + 1}/${cells.length}`);
            try {
              const cell = cells[i];
              const cellText = await ocrCellWithRetry(path, cell);
              const parsed = parseCourseCell(cellText);
              if (isCourseNameLike(parsed.name)) {
                const draft = makeDraft(parsed.name, parsed.location, cellText);
                // 教师姓名同样进候选 / 待入库清单（旧版只有彩色块路径赋了 teacher，逐格与补扫都漏了）
                draft.teacher = parsed.teacher;
                draft.weekday = cell.weekday;
                draft.startSection = cell.startSection;
                draft.endSection = cell.endSection;
                if (
                  draft.startSection !== null &&
                  draft.endSection !== null &&
                  draft.endSection < draft.startSection
                ) {
                  draft.endSection = draft.startSection;
                }
                cellDrafts.push(draft);
              }
            } catch {
              // 单格失败不阻断其余格
            }
          }

          // 网格补扫：只补「完全没有锚点的列」（如周一地点被识别成乱码、没有「楼」）
          const coveredCols = new Set(
            cellDrafts.map((d) => d.weekday).filter((v): v is number => v !== null),
          );
          const missingCells = findGridCells(ocr.words, sectionAxis).filter(
            (c) => c.weekday !== null && !coveredCols.has(c.weekday),
          );
          for (let i = 0; i < missingCells.length; i += 1) {
            setNotice(`网格补扫… ${i + 1}/${missingCells.length}`);
            try {
              const cell = missingCells[i];
              const cellText = await ocrCellWithRetry(path, cell);
              const parsed = parseCourseCell(cellText);
              if (parsed.name.length >= 2 && /[\u4e00-\u9fa5]/.test(parsed.name)) {
                const draft = makeDraft(parsed.name, parsed.location, cellText);
                // 教师姓名同样进候选 / 待入库清单（旧版只有彩色块路径赋了 teacher，逐格与补扫都漏了）
                draft.teacher = parsed.teacher;
                draft.weekday = cell.weekday;
                draft.startSection = cell.startSection;
                draft.endSection = cell.endSection;
                cellDrafts.push(draft);
              }
            } catch {
              // 补扫失败不阻断其余格
            }
          }

          const merged = finalizeCourseDrafts(applyCourseNameCorrections(orderDrafts(mergeDrafts(cellDrafts)), courses));
          if (merged.length >= 2) {
            return { drafts: merged, words: ocr.words, unresolved: 0, tableStructure: true, ocrText: ocr.text };
          }
        }
        const drafts = finalizeCourseDrafts(applyCourseNameCorrections(extractCourses(ocr.text), courses));
        if (drafts.length >= 2) {
          return { drafts, words: ocr.words, unresolved: 0, tableStructure: true, ocrText: ocr.text };
        }
        // 课表类截图（有节次轴/时间轴/彩色卡片）解析失败时，绝不能退化成任务导入：
        // 否则会把课程卡片文字当成任务标题，出现一屏「截止时间必填」的垃圾行。
        if (blocks.length >= 3 || sectionAxis.length >= 4 || grid.timeYs.length >= 4) {
          return { drafts: [], words: ocr.words, unresolved: 0, tableStructure: true, ocrText: ocr.text };
        }
        return { drafts: [], words: ocr.words, unresolved: 0, tableStructure: false, ocrText: ocr.text };
    },
    [courses],
  );

  const showCourseDrafts = useCallback(
    async (drafts: CourseDraft[], words: OcrWordLike[] | null, message: string) => {
      if (words) await applyDetectedSchedule(words);
      setCourseDrafts(drafts);
      setCandidates([]);
      setStats(EMPTY_STATS);
      setNotice(message);
    },
    [applyDetectedSchedule],
  );

  /** 文档表格里的时间列 → 作息设置；不足 8 节或用户手动设定过则不覆盖。 */
  const applySectionTimes = useCallback(
    async (sectionTimes: SectionSlot[], evidence: string) => {
      if (sectionTimes.length < 8) return;
      try {
        const snap = await loadLiveState();
        const previous = snap.state.schedule;
        if (previous.manualOverride) return;
        const periods = defaultPeriods({ ...previous, sectionTimes, periods: undefined });
        const applied = normalizeSchedule({
          ...previous,
          firstStartTime: sectionTimes[0].start,
          sectionTimes,
          sectionCount: sectionTimes.length,
          periods,
          manualOverride: false,
        });
        await persistScheduleConfig(applied);
        setScheduleNote({ previous, applied, evidence });
      } catch {
        // 作息回填失败不影响课程导入
      }
    },
    [persistScheduleConfig],
  );

  const handleImagePath = useCallback(
    async (path: string) => {
      setBusy(true);
      setError(null);
      try {
        const result = await recognizeImage(path);
        if (result.drafts.length >= 2) {
          await showCourseDrafts(
            result.drafts,
            result.words,
            `识别到 ${result.drafts.length} 门课程` +
              (result.unresolved > 0 ? `，另有 ${result.unresolved} 格未能识别，可手动修改或补录` : '') +
              '：补全星期与节次后导入',
          );
          return;
        }
        if (result.tableStructure) {
          setCourseDrafts([]);
          setCandidates([]);
          setStats(EMPTY_STATS);
          setError(
            '识别到课表结构，但没有解析出课程（可能是地点/时间轴格式不同）。已阻止误导入为任务；请换一张更完整的课表截图，或手动录入。',
          );
          return;
        }
        setCourseDrafts([]);
        await runAnalyze(result.ocrText, 'image');
      } catch (err) {
        setError(parseFailureText(err));
      } finally {
        setBusy(false);
      }
    },
    [recognizeImage, showCourseDrafts, runAnalyze],
  );

  /** 表格 → 课程草稿；true 表示已经给出结果（成功或明确报错） */
  const applyTableResults = useCallback(
    async (tables: string[][][], label: string): Promise<boolean> => {
      if (tables.length === 0) return false;
      const parsed = tables.map((rows) => parseTimetableRows(rows));
      const detected = parsed.some((result) => result.detectedTable);
      const rawDrafts = parsed.flatMap((result) => result.drafts);
      const sectionTimes = parsed.find((result) => result.sectionTimes.length > 0)?.sectionTimes ?? [];
      const drafts = dedupeCourseDrafts(
        finalizeCourseDrafts(applyCourseNameCorrections(orderDrafts(rawDrafts), courses)),
      );
      if (drafts.length >= 2) {
        if (sectionTimes.length >= 8) await applySectionTimes(sectionTimes, `${label}表格时间列`);
        await showCourseDrafts(drafts, null, `从${label}表格识别到 ${drafts.length} 门课程：请校对星期/节次后导入`);
        return true;
      }
      // 一行一门课的标准列（课程名/星期/开始节/结束节）
      if (tables.length === 1) {
        const columnar = dedupeCourseDrafts(
          finalizeCourseDrafts(applyCourseNameCorrections(parseColumnarCourses(tables[0]), courses)),
        );
        if (columnar.length >= 2) {
          await showCourseDrafts(columnar, null, `从${label}标准列识别到 ${columnar.length} 门课程：请校对后导入`);
          return true;
        }
      }
      if (detected) {
        setCourseDrafts([]);
        setCandidates([]);
        setStats(EMPTY_STATS);
        setError(
          `识别到${label}的课表表格（星期表头 + 节次轴），但没有解析出课程名。已阻止误导入为任务；请检查表格是否有「课程名 / 星期 / 节次」列，或改用截图导入。`,
        );
        return true;
      }
      return false;
    },
    [applySectionTimes, courses, showCourseDrafts],
  );

  /** 纯文本类文档：先当课表抽课程，失败再按任务通知解析 */
  const handleDocumentText = useCallback(
    async (text: string, label: string) => {
      if (!text.trim()) {
        setError(`${label}里没有可读文字（可能是扫描件，请改用图片导入）`);
        return;
      }
      const normalized = normalizeTimetableText(text);
      const drafts = finalizeCourseDrafts(applyCourseNameCorrections(extractCourses(normalized), courses));
      if (drafts.length >= 2) {
        await showCourseDrafts(drafts, null, `从${label}识别到 ${drafts.length} 门课程：请补全星期/节次后导入`);
        return;
      }
      if (looksLikeTimetableText(text)) {
        setCourseDrafts([]);
        setCandidates([]);
        setStats(EMPTY_STATS);
        setError(
          `识别到${label}像课表（有星期与节次），但没有解析出课程。已阻止误导入为任务；请检查文档排版，或改用截图框选导入。`,
        );
        return;
      }
      setCourseDrafts([]);
      await runAnalyze(text, 'text');
    },
    [courses, runAnalyze, showCourseDrafts],
  );

  const handleDocumentBytes = useCallback(
    async (kind: DocumentKind, data: ArrayBuffer, fileName: string) => {
      setBusy(true);
      setError(null);
      setReplayNote(null);
      try {
        const label = `「${baseName(fileName)}」`;
        if (kind === 'pdf') {
          let pdf: Awaited<ReturnType<typeof extractPdfText>> | null = null;
          try {
            pdf = await extractPdfText(data);
          } catch (err) {
            // 文字层读取失败不直接终止：仍尝试按页面图渲染 + OCR
            setReplayNote(`PDF 文字层读取失败，尝试渲染页面 OCR：${errorMessage(err)}`);
          }
          const perPage = pdf ? pdf.charCount / Math.max(1, pdf.pages.length) : 0;
          if (!pdf || pdf.charCount < 20 || perPage < 10) {
            if (pdf) setReplayNote(`PDF 没有文字层，按扫描件渲染后 OCR：${pdf.pages.length} 页`);
            // 扫描件：渲染成页面图后复用既有 OCR（彩色块 + 逐格识别）
            let pages: Awaited<ReturnType<typeof renderPdfPagesToJpeg>>;
            try {
              pages = await renderPdfPagesToJpeg(data, 2);
            } catch (err) {
              setCourseDrafts([]);
              setCandidates([]);
              setStats(EMPTY_STATS);
              setError(`PDF 渲染失败：${errorMessage(err)}。若文件已加密或损坏，请先用 PDF 阅读器另存一份再导入。`);
              return;
            }
            if (pages.length === 0) throw new Error('PDF 页数为 0');
            const collected: CourseDraft[] = [];
            let words: OcrWordLike[] = [];
            let unresolved = 0;
            let tableStructure = false;
            for (let i = 0; i < pages.length; i += 1) {
              setNotice(`扫描版 PDF：第 ${i + 1}/${pages.length} 页识别中…`);
              const temp = await invokeTauri<string>('save_temp_image', {
                data: Array.from(pages[i].bytes),
              });
              try {
                const result = await recognizeImage(temp);
                collected.push(...result.drafts);
                words = words.concat(result.words);
                unresolved += result.unresolved;
                if (result.tableStructure) tableStructure = true;
              } finally {
                void invokeTauri('remove_temp_image', { path: temp }).catch(() => {});
              }
            }
            const drafts = dedupeCourseDrafts(
              finalizeCourseDrafts(applyCourseNameCorrections(orderDrafts(collected), courses)),
            );
            if (drafts.length >= 2) {
              await showCourseDrafts(
                drafts,
                words,
                `扫描版 PDF 识别到 ${drafts.length} 门课程` +
                  (unresolved > 0 ? `，另有 ${unresolved} 格未能识别` : '') +
                  '：请校对后导入',
              );
              return;
            }
            setCourseDrafts([]);
            setCandidates([]);
            setStats(EMPTY_STATS);
            setError(
              tableStructure
                ? '扫描版 PDF 识别到课表结构，但没有解析出课程。已阻止误导入为任务；请换更清晰的 PDF，或把课表页截图后导入。'
                : '扫描版 PDF 没有识别出课表或课程。请确认文件是课表，或改用截图导入。',
            );
            return;
          }

          setReplayNote(`PDF 文字层解析：${pdf.pages.length} 页，${pdf.charCount} 字`);
          // 教务系统导出的 PDF 常是「卡片式」：文本项自带 (N-M节)/场地/教师，
          // 按星期表头 x 分列即可完整还原，优先于通用表格重建。
          const cardDrafts = dedupeCourseDrafts(
            finalizeCourseDrafts(
              applyCourseNameCorrections(
                orderDrafts(pdf.pages.flatMap((page) => parsePdfCourseCards(page.items))),
                courses,
              ),
            ),
          );
          if (cardDrafts.length >= 2) {
            await showCourseDrafts(
              cardDrafts,
              null,
              `从PDF${label}识别到 ${cardDrafts.length} 门课程：请核对星期/节次后导入`,
            );
            return;
          }
          const tables = pdf.pages
            .map((page) => rebuildTableRows(page.items))
            .filter((rows) => rows.some((row) => row.some((cell) => cell.trim() !== '')));
          if (await applyTableResults(tables, `PDF${label}`)) return;
          await handleDocumentText(pdf.pages.map((page) => page.text).join('\n\n'), `PDF${label}`);
          return;
        }

        if (kind === 'docx') {
          const content = await extractDocx(data);
          setReplayNote(`Word 解析：${content.tables.length} 张表格，${content.text.length} 字`);
          if (await applyTableResults(content.tables, `Word${label}`)) return;
          await handleDocumentText(content.text, `Word${label}`);
          return;
        }

        if (kind === 'xlsx') {
          const content = await extractXlsx(data);
          setReplayNote(`Excel 解析：${content.tables.length} 张工作表`);
          if (await applyTableResults(content.tables, `Excel${label}`)) return;
          await handleDocumentText(content.text, `Excel${label}`);
          return;
        }

        const text = decodeDocumentText(data);
        if (kind === 'csv') {
          const rows = extractCsvRows(text);
          setReplayNote(`CSV 解析：${rows.length} 行`);
          if (await applyTableResults([rows], `CSV${label}`)) return;
          await handleDocumentText(text, `CSV${label}`);
          return;
        }

        // txt / md
        await handleDocumentText(text, `文本${label}`);
      } catch (err) {
        setError(parseFailureText(err));
      } finally {
        setBusy(false);
      }
    },
    [applyTableResults, courses, handleDocumentText, recognizeImage, showCourseDrafts],
  );

  const pickFile = useCallback(async () => {
    if (isTauriRuntime()) {
      try {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const selected = await open({
          multiple: false,
          filters: [
            {
              name: '课表文件（PDF / Word / Excel / CSV / TXT / 图片）',
              extensions: ['pdf', 'docx', 'xlsx', 'xls', 'csv', 'txt', 'png', 'jpg', 'jpeg', 'webp', 'bmp'],
            },
            { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] },
            { name: 'PDF', extensions: ['pdf'] },
            { name: 'Word / Excel / CSV / 文本', extensions: ['docx', 'xlsx', 'xls', 'csv', 'txt'] },
          ],
        });
        if (typeof selected !== 'string') return;
        const kind = detectDocumentKind(selected);
        if (kind === 'image') {
          await handleImagePath(selected);
          return;
        }
        if (kind === 'unknown') {
          setError(`不支持的文件类型：${baseName(selected)}（支持 PDF / Word(.docx) / Excel / CSV / TXT / 图片）`);
          return;
        }
        const raw = await invokeTauri<ArrayBuffer | number[]>('read_document_bytes', { path: selected });
        const data = raw instanceof ArrayBuffer ? raw : new Uint8Array(raw).buffer;
        await handleDocumentBytes(kind, data, selected);
      } catch (err) {
        setError(`选择文件失败：${errorMessage(err)}（也可能是 dialog 权限未授权）`);
      }
      return;
    }
    fileRef.current?.click();
  }, [handleDocumentBytes, handleImagePath]);

  const handleBrowserFile = useCallback(
    async (file: File) => {
      const kind = detectDocumentKind(file.name);
      if (kind === 'image') {
        setError('浏览器预览无法 OCR 图片，请安装桌面版 OnePage 使用图片导入');
        return;
      }
      if (kind === 'unknown') {
        setError(`不支持的文件类型：${file.name}`);
        return;
      }
      try {
        const data = await file.arrayBuffer();
        await handleDocumentBytes(kind, data, file.name);
      } catch (err) {
        setError(parseFailureText(err));
      }
    },
    [handleDocumentBytes],
  );

  const handleCommit = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await commit(candidates, taskStore, { source });
      setNotice(`已写入 ${result.created.length} 条，跳过 ${result.skipped} 条`);
      setCandidates([]);
      setStats(EMPTY_STATS);
      setRawText('');
      await refreshCount();
    } catch (err) {
      setError(`入库失败：${errorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  }, [candidates, refreshCount, source]);

  const handleCancel = useCallback(() => {
    setCandidates([]);
    setStats(EMPTY_STATS);
    setError(null);
    setNotice('已取消，没有写入任何数据');
  }, []);

  const handleCancelCourses = useCallback(() => {
    setCourseDrafts([]);
    setError(null);
    setNotice('已取消，没有写入任何课程');
  }, []);

  const handleCommitCourses = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const selected = courseDrafts.filter((d) => d.selected && draftIssue(d) === null);
      if (selected.length === 0) return;
      const report = await importCourses(
        selected.map((d) => ({
          name: d.name.trim(),
          teacher: d.teacher?.trim() || undefined,
          location: d.location?.trim() || undefined,
          weekday: d.weekday as number,
          startSection: d.startSection as number,
          endSection: d.endSection as number,
          oddEven: d.oddEven,
        })),
        [],
      );
      setNotice(report.message);
      setCourseDrafts([]);
      await refreshCount();
    } catch (err) {
      setError(`课程导入失败：${errorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  }, [courseDrafts, refreshCount]);

  return (
    <div className={styles.page}>
      <header className="ui-page-head">
        <h1 className="ui-page-title">智能摄入</h1>
        <p className="ui-page-sub">
          粘一段通知，或导入课表（图片 / PDF / Word / Excel / CSV / TXT）→ 自动解析 → 逐条确认 → 入库。
          解析结果必须经你确认，取消不写任何数据。
        </p>
      </header>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <div className={styles.toolbar}>
            <div className={styles.tabs}>
              <button
                type="button"
                className={tab === 'text' ? styles.tabActive : styles.tab}
                onClick={() => setTab('text')}
              >
                粘贴文本
              </button>
              <button
                type="button"
                className={tab === 'image' ? styles.tabActive : styles.tab}
                onClick={() => setTab('image')}
              >
                文件导入（图片 / PDF / Word / Excel）
              </button>
            </div>
            <label className={styles.hint}>
              <input
                type="checkbox"
                checked={dedupeEnabled}
                onChange={(e) => setDedupeEnabled(e.target.checked)}
              />{' '}
              开启去重
            </label>
          </div>
        </div>

        {tab === 'text' ? (
          <>
            <textarea
              className={styles.textarea}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="把群通知 / 作业要求粘进来，一行一条最准"
            />
            <div className={styles.row}>
              <button
                type="button"
                className="ui-btn-primary"
                onClick={() => void handleAnalyzeText()}
                disabled={busy}
              >
                {busy ? '解析中…' : '解析并生成候选'}
              </button>
              <button
                type="button"
                className="ui-btn-ghost"
                onClick={() => setRawText(DEMO_TEXT)}
                disabled={busy}
              >
                填入示例文本
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.row}>
              <button type="button" className="ui-btn-primary" onClick={() => void pickFile()} disabled={busy}>
                {busy ? '解析中…' : '选择文件'}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,.bmp,image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleBrowserFile(file);
                  e.target.value = '';
                }}
              />
            </div>
            <div className={styles.row}>
              <span className={styles.hint}>
                支持 PDF（含扫描版，自动转页面 OCR）、Word(.docx)、Excel(.xlsx/.xls)、CSV、TXT 与课表截图。
                老式 .doc / .xls 请先另存为新格式。
              </span>
            </div>
          </>
        )}

        {replayNote && (
          <div className={styles.row}>
            <span
              className={`${styles.badge} ${styles.badgeReplay}`}
              title={ocrDetail ?? undefined}
            >
              {replayNote}
            </span>
          </div>
        )}
        {error && <div className={styles.error}>{error}</div>}
        {notice && candidates.length === 0 && !error && <div className={styles.success}>{notice}</div>}
        {scheduleNote && (
          <div className={styles.success}>
            已按截图更新作息：第 1 节 {scheduleNote.applied.firstStartTime} 开始 · 每节{' '}
            {scheduleNote.applied.lessonMinutes} 分钟 · 课间 {scheduleNote.applied.breakMinutes}{' '}
            分钟
            {scheduleNote.applied.sectionTimes && scheduleNote.applied.sectionTimes.length > 0
              ? `；逐节时间已回填 ${scheduleNote.applied.sectionTimes.length} 节`
              : ''}
            （{scheduleNote.evidence}）。已生成的时间块任务未改动。
            <button
              type="button"
              className="ui-btn-ghost"
              style={{ marginLeft: 8, padding: '2px 8px' }}
              onClick={() => void restoreSchedule()}
            >
              恢复原作息
            </button>
          </div>
        )}
      </section>

      <ScheduleEditor
        schedule={currentSchedule}
        pendingDetected={pendingDetected}
        onSave={handleSaveManual}
        onUseDetected={() => void handleUseDetected()}
        busy={busy}
      />

      {courseDrafts.length > 0 && (
        <CourseConfirmPanel
          drafts={courseDrafts}
          busy={busy}
          onToggle={(id, selected) =>
            setCourseDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, selected } : d)))
          }
          onChange={(id, patch) =>
            setCourseDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)))
          }
          onRemove={(id) => setCourseDrafts((prev) => prev.filter((d) => d.id !== id))}
          onAdd={() => setCourseDrafts((prev) => [...prev, makeDraft('', '', '')])}
          onCommit={() => void handleCommitCourses()}
          onCancel={handleCancelCourses}
        />
      )}

      {candidates.length > 0 && courseDrafts.length === 0 && (
        <ConfirmPanel
          candidates={candidates}
          stats={stats}
          busy={busy}
          onToggle={(id, selected) =>
            setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, selected } : c)))
          }
          onToggleAll={(selected) => setCandidates((prev) => prev.map((c) => ({ ...c, selected })))}
          onChange={(id, patch) =>
            setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)))
          }
          onRemove={(id) => {
            const next = candidates.filter((c) => c.id !== id);
            setCandidates(next);
            setStats({
              total: next.length,
              selected: next.filter((c) => c.selected).length,
              duplicates: next.filter((c) => c.duplicateOf !== undefined).length,
              lowConfidence: next.filter((c) => c.confidence < 0.6).length,
            });
          }}
          onCommit={() => void handleCommit()}
          onCancel={handleCancel}
        />
      )}

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h3>入库状态</h3>
          <span className={styles.hint}>{live ? '数据保存在本机' : '当前为演示数据'}</span>
        </div>
        <div className={styles.row}>
          <span className={styles.hint}>已入库 {stored} 条{statsText(stats) !== '' ? ` · ${statsText(stats)}` : ''}</span>
          {!live && (
            <button
              type="button"
              className="ui-btn-ghost"
              onClick={() => void ingestMockStore.reset().then(refreshCount)}
            >
              清空 mock 数据
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
