// B1 · 全局热键封装
//
// 契约 ipc-commands.md 里是 register_shortcut / unregister_shortcut（jcy.md 写的
// register_global_shortcut 是笔误，以契约为准）。
// 现状：Rust 侧还没实现这两条命令，所以这里必须做到「失败也要给人话」——
// 热键被别的程序占用、桌面端还没实现、浏览器环境，三种情况要能分辨，用户才知道该干什么。

export const DEFAULT_ACCELERATOR = 'CommandOrControl+Shift+N';

/** 备选组合：主键冲突时给用户挑，避免「只能改代码」。 */
export const ACCELERATOR_CANDIDATES = [
  DEFAULT_ACCELERATOR,
  'CommandOrControl+Alt+N',
  'CommandOrControl+Shift+Space',
  'Alt+Shift+N',
  'F9',
];

const MODIFIER_ALIASES: Record<string, string> = {
  ctrl: 'CommandOrControl',
  control: 'CommandOrControl',
  cmdorctrl: 'CommandOrControl',
  commandorcontrol: 'CommandOrControl',
  cmd: 'CommandOrControl',
  command: 'CommandOrControl',
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super',
  win: 'Super',
};

const MODIFIER_ORDER = ['CommandOrControl', 'Alt', 'Shift', 'Super'];

/**
 * 把用户输入的组合键规范化成 Tauri 认的写法：
 * `ctrl + shift + n` → `CommandOrControl+Shift+N`
 * 不合法（缺修饰键、缺主键、不认识的修饰键）返回 null。
 */
export function normalizeAccelerator(raw: string): string | null {
  const parts = raw
    .split('+')
    .map((p) => p.trim())
    .filter((p) => p !== '');
  if (parts.length < 2) return null;

  const modifiers = new Set<string>();
  let key: string | null = null;

  for (const part of parts) {
    const lower = part.toLowerCase();
    const alias = MODIFIER_ALIASES[lower];
    if (alias) {
      modifiers.add(alias);
      continue;
    }
    // 主键只允许一个
    if (key !== null) return null;
    if (/^[a-z]$/i.test(part)) key = part.toUpperCase();
    else if (/^[0-9]$/.test(part)) key = part;
    else if (/^f([1-9]|1[0-2])$/i.test(part)) key = part.toUpperCase();
    else if (lower === 'space') key = 'Space';
    else if (lower === 'enter') key = 'Enter';
    else if (lower === 'tab') key = 'Tab';
    else return null;
  }

  if (key === null || modifiers.size === 0) return null;

  const ordered = MODIFIER_ORDER.filter((m) => modifiers.has(m));
  return [...ordered, key].join('+');
}

/** 给人看的写法：CommandOrControl+Shift+N → Ctrl+Shift+N */
export function humanizeAccelerator(accelerator: string): string {
  return accelerator
    .replace(/CommandOrControl/g, 'Ctrl')
    .replace(/Super/g, 'Win')
    .replace(/\+/g, ' + ');
}

/** 把 Tauri / 插件返回的错误翻成用户能照做的话。 */
export function describeShortcutError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (text.includes('SHORTCUT_CONFLICT')) {
    return '这个组合键已被其它程序占用，换一个试试';
  }
  if (/not found|not implemented|unknown command/i.test(text)) {
    return '桌面端还没接通全局热键（等 zfk 实现 register_shortcut），当前只能用页面内的录入框';
  }
  if (/permission|denied|scope/i.test(text)) {
    return '没有注册热键的权限，需要在 capabilities 里授权 global-shortcut';
  }
  return `热键注册失败：${text}`;
}

export interface ShortcutResult {
  ok: boolean;
  accelerator: string;
  message: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const STORAGE_KEY = 'jcy.quick-capture.accelerator';

export function loadAccelerator(): string {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ACCELERATOR;
    return normalizeAccelerator(raw) ?? DEFAULT_ACCELERATOR;
  } catch {
    return DEFAULT_ACCELERATOR;
  }
}

export function saveAccelerator(accelerator: string): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, accelerator);
  } catch {
    /* 存不下不影响本次会话 */
  }
}

async function invokeShortcut(command: string, accelerator: string): Promise<ShortcutResult> {
  const normalized = normalizeAccelerator(accelerator);
  if (normalized === null) {
    return { ok: false, accelerator, message: '组合键不合法：至少要有一个修饰键（Ctrl/Alt/Shift）加一个主键' };
  }

  if (!isTauriRuntime()) {
    return {
      ok: false,
      accelerator: normalized,
      message: '浏览器环境注册不了系统级热键；请在桌面端运行',
    };
  }

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke<boolean>(command, { accelerator: normalized });
    return { ok: true, accelerator: normalized, message: `已注册 ${humanizeAccelerator(normalized)}` };
  } catch (err) {
    return { ok: false, accelerator: normalized, message: describeShortcutError(err) };
  }
}

export function registerShortcut(accelerator: string): Promise<ShortcutResult> {
  return invokeShortcut('register_shortcut', accelerator);
}

export function unregisterShortcut(accelerator: string): Promise<ShortcutResult> {
  return invokeShortcut('unregister_shortcut', accelerator);
}
