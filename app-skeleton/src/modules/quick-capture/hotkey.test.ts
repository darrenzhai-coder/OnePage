import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCELERATOR,
  describeShortcutError,
  humanizeAccelerator,
  loadAccelerator,
  normalizeAccelerator,
  registerShortcut,
  saveAccelerator,
} from './hotkey';

describe('normalizeAccelerator', () => {
  it('统一修饰键写法并排序', () => {
    expect(normalizeAccelerator('ctrl+shift+n')).toBe('CommandOrControl+Shift+N');
    expect(normalizeAccelerator('shift + control + N')).toBe('CommandOrControl+Shift+N');
    expect(normalizeAccelerator('alt+ctrl+m')).toBe('CommandOrControl+Alt+M');
  });

  it('支持 F 键、数字、空格', () => {
    expect(normalizeAccelerator('F9')).toBeNull(); // 缺修饰键
    expect(normalizeAccelerator('ctrl+F9')).toBe('CommandOrControl+F9');
    expect(normalizeAccelerator('ctrl+1')).toBe('CommandOrControl+1');
    expect(normalizeAccelerator('ctrl+space')).toBe('CommandOrControl+Space');
  });

  it('缺修饰键 / 缺主键 / 两个主键 都不合法', () => {
    expect(normalizeAccelerator('n')).toBeNull();
    expect(normalizeAccelerator('ctrl+shift')).toBeNull();
    expect(normalizeAccelerator('ctrl+n+m')).toBeNull();
    expect(normalizeAccelerator('ctrl+')).toBeNull();
    expect(normalizeAccelerator('')).toBeNull();
  });

  it('不认识的键返回 null 而不是瞎猜', () => {
    expect(normalizeAccelerator('ctrl+音量加')).toBeNull();
    expect(normalizeAccelerator('hyper+n')).toBeNull();
  });
});

describe('humanizeAccelerator', () => {
  it('转成用户看得懂的写法', () => {
    expect(humanizeAccelerator('CommandOrControl+Shift+N')).toBe('Ctrl + Shift + N');
    expect(humanizeAccelerator('Super+space')).toBe('Win + space');
  });
});

describe('describeShortcutError', () => {
  it('被占用给可操作建议', () => {
    expect(describeShortcutError(new Error('SHORTCUT_CONFLICT: Ctrl+Shift+N'))).toBe(
      '这个组合键已被其它程序占用，换一个试试',
    );
  });

  it('命令未实现时说清楚在等谁', () => {
    expect(describeShortcutError(new Error('Command register_shortcut not found'))).toContain(
      '等 zfk',
    );
  });

  it('权限问题指向 capabilities', () => {
    expect(describeShortcutError(new Error('permission denied'))).toContain('capabilities');
  });

  it('其它错误保留原文，方便对照错误码', () => {
    expect(describeShortcutError(new Error('boom'))).toBe('热键注册失败：boom');
  });
});

describe('注册（非 Tauri 环境）', () => {
  it('浏览器里返回可读提示而不是抛异常', async () => {
    const result = await registerShortcut(DEFAULT_ACCELERATOR);
    expect(result.ok).toBe(false);
    expect(result.accelerator).toBe('CommandOrControl+Shift+N');
    expect(result.message).toContain('桌面端');
  });

  it('非法组合键直接拒绝，不去调命令', async () => {
    const result = await registerShortcut('n');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('不合法');
  });
});

describe('偏好持久化', () => {
  it('存了非法值时退回默认值', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const store: Record<string, string> = { 'jcy.quick-capture.accelerator': '乱写' };
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => {
          store[k] = v;
        },
        removeItem: (k: string) => {
          delete store[k];
        },
      },
      configurable: true,
      writable: true,
    });
    try {
      expect(loadAccelerator()).toBe(DEFAULT_ACCELERATOR);
      saveAccelerator('CommandOrControl+Alt+N');
      expect(loadAccelerator()).toBe('CommandOrControl+Alt+N');
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, 'localStorage');
    }
  });
});
