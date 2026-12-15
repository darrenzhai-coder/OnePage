// B2 · OCR 适配层
//
// 现状：zfk 的 `ocr_image` 还是占位实现（直接返回 OCR_NOT_IMPLEMENTED）。
// 所以这一层做两件事：
//   1. 真命令可用时走真命令；
//   2. 真命令不可用时**自动回退到样本回放**——按文件名去 fixtures/ocr-samples 里找同名 .txt。
//
// 这样确认面板、去重、入库这条链路今天就能跑通并演示，
// 等 Tesseract sidecar 到位，只需要把回退分支删掉，其余代码一行不动。

export interface OcrWord {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OcrOutcome {
  text: string;
  confidence: number;
  engine: string;
  elapsedMs: number;
  /** 原图尺寸：用于过滤/拆分粘连的课程卡片（0 表示后端未提供） */
  imageWidth: number;
  imageHeight: number;
  /** 词级坐标：课表网格解析用；样本回放时为空数组 */
  words: OcrWord[];
  /** true 表示这是样本回放，不是真识别——UI 上要明确标出来，别让人以为 OCR 已经好了 */
  replay: boolean;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** 样本集：文件名 → OCR 文本。用 glob 打包，浏览器与 Tauri 都能读。 */
const fixtureModules = import.meta.glob('/fixtures/ocr-samples/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export interface FixtureEntry {
  /** 文件名，例如 sample-01-group-notice.txt */
  name: string;
  /** 去掉扩展名的 stem，用来和图片文件名匹配 */
  stem: string;
  text: string;
}

export function listFixtures(): FixtureEntry[] {
  return Object.entries(fixtureModules)
    .map(([path, text]) => {
      const name = path.split('/').pop() ?? path;
      return { name, stem: name.replace(/\.txt$/i, ''), text: String(text) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function baseNameNoExt(path: string): string {
  const fileName = path.replace(/\\/g, '/').split('/').pop() ?? path;
  return fileName.replace(/\.[^.]+$/, '');
}

/** 按图片文件名找同名样本；找不到就返回 null（调用方负责给出可读的提示）。 */
export function findFixture(imagePath: string): FixtureEntry | null {
  const stem = baseNameNoExt(imagePath);
  const fixtures = listFixtures();
  return fixtures.find((f) => f.stem === stem) ?? null;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * 识别一张图片。
 * - 有真 OCR：走 invoke('ocr_image')
 * - 未实现 / 未打包：回退样本回放，并在结果里标 replay=true
 */
export async function ocrImage(imagePath: string): Promise<OcrOutcome> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const raw = await invoke<{
        text: string;
        confidence: number;
        engine: string;
        elapsedMs: number;
        imageWidth?: number;
        imageHeight?: number;
        words: OcrWord[];
      }>('ocr_image', { imagePath });
      return {
        ...raw,
        imageWidth: raw.imageWidth ?? 0,
        imageHeight: raw.imageHeight ?? 0,
        replay: false,
      };
    } catch (err) {
      const text = message(err);
      // 占位实现会返回这个前缀；这时不该让整条链路失败，回退到样本
      if (!text.includes('OCR_NOT_IMPLEMENTED')) {
        throw new Error(`OCR 失败：${text}`);
      }
    }
  }

  const fixture = findFixture(imagePath);
  if (!fixture) {
    const names = listFixtures()
      .map((f) => f.name)
      .join('、');
    throw new Error(
      `真 OCR 尚未接通，样本回放也没找到「${baseNameNoExt(imagePath)}」。可用样本：${names || '（无）'}`,
    );
  }

  return {
    text: fixture.text,
    confidence: 0.9,
    engine: 'fixture-replay',
    elapsedMs: 0,
    imageWidth: 0,
    imageHeight: 0,
    words: [],
    replay: true,
  };
}

export interface SectionMark {
  section: number;
  top: number;
  height: number;
}

/**
 * 手机课表 App 左侧的节次数字轴（1..N）。系统 OCR 读不出这些小数字，
 * 后端用像素投影得到每一节的 y 位置；桌面教务系统截图没有该轴时返回空数组。
 */
export async function ocrSectionAxis(imagePath: string): Promise<SectionMark[]> {
  if (!isTauriRuntime()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<SectionMark[]>('ocr_section_axis', { imagePath });
}
/** 按 bbox 裁切后单独 OCR（课表逐格识别：单格文字干净，课程名不会跨格混在一起）
 *  psm 用于重试：某些课程格默认分页模式会把课程名识别成噪声，换 6/11 能识别出来。
 *  threshold 用于二值化重试：浅底/低对比截图上 150 可能把字也变白，130/180 能救回。 */
export interface OcrRegionOutcome {
  text: string;
  confidence: number;
  /** windows-ocr = 系统 OCR（首档命中即可用）；tesseract-5 = 兜底引擎 */
  engine: string;
}

export async function ocrRegion(
  imagePath: string,
  rect: { x: number; y: number; width: number; height: number },
  psm?: number,
  threshold?: number,
): Promise<OcrRegionOutcome> {
  if (!isTauriRuntime()) return { text: '', confidence: 0, engine: '' };
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<OcrRegionOutcome>('ocr_region', {
    imagePath,
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    psm: psm ?? null,
    threshold: threshold ?? null,
  });
}
/**
 * 找出截图里的彩色课程块（课表格子的底色块）。
 * 这是「不漏课」的关键：靠地点文字当锚点会整格漏掉，底色块是几何事实。
 * 非 Tauri 环境（浏览器预览）返回空数组，调用方回退到逐格/文本路径。
 */
export async function detectCourseBlocks(
  imagePath: string,
): Promise<Array<{ x: number; y: number; width: number; height: number }>> {
  if (!isTauriRuntime()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<Array<{ x: number; y: number; width: number; height: number }>>(
    'detect_course_blocks',
    { imagePath },
  );
}
