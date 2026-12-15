// 质量门禁（静态检查）：统计模块不得越界 —— 不写 SQL、不直接开库、不引 any、不用未申报依赖、不放死颜色。
// 这是给整合者用的自测项，任何人把统计模块改坏都会在这里红。
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const MODULE_DIR = join(process.cwd(), 'src', 'modules', 'stats');

function walk(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

const FILES = walk(MODULE_DIR);
const CODE_FILES = FILES.filter((file) => file.endsWith('.ts') || file.endsWith('.tsx'));
const TSX_FILES = FILES.filter((file) => file.endsWith('.tsx'));
const read = (file: string): string => readFileSync(file, 'utf8');
const rel = (file: string): string => relative(process.cwd(), file);

describe('模块结构', () => {
  it('存在入口 index.tsx 与 README', () => {
    const names = FILES.map((file) => rel(file));
    expect(names).toContain(join('src', 'modules', 'stats', 'index.tsx'));
    expect(names).toContain(join('src', 'modules', 'stats', 'README.md'));
  });

  it('入口默认导出模块定义（契约要求）', () => {
    const source = read(join(MODULE_DIR, 'index.tsx'));
    expect(source).toMatch(/export default/);
  });
});

describe('数据访问边界（禁止越权）', () => {
  it('不出现裸 SQL 语句（SQL 只在 hhy 的 src/lib/db）', () => {
    const sqlPattern = /\b(SELECT\s+[\w*]|INSERT\s+INTO|DELETE\s+FROM|CREATE\s+TABLE|DROP\s+TABLE|UPDATE\s+\w+\s+SET)\b/i;
    const offenders = CODE_FILES.filter((file) => sqlPattern.test(read(file))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('不直接使用 tauri-plugin-sql / 打开数据库文件', () => {
    const offenders = CODE_FILES.filter((file) => {
      const source = read(file);
      return (
        source.includes('@tauri-apps/plugin-sql') ||
        source.includes('Database.load') ||
        source.includes('.db\'') ||
        source.includes('sqlite:')
      );
    }).map(rel);
    expect(offenders).toEqual([]);
  });

  it('不越界 import 他人模块（只允许自己目录、src/shared、src/lib/db）', () => {
    const srcRoot = join(process.cwd(), 'src');
    const sharedDir = join(srcRoot, 'shared');
    const dbDir = join(srcRoot, 'lib', 'db');

    const offenders: string[] = [];
    for (const file of CODE_FILES) {
      const source = read(file);
      const specifiers = [
        ...[...source.matchAll(/^\s*(?:import|export)[^;]*from\s+'([^']+)';/gm)].map(
          (match) => match[1] ?? '',
        ),
        ...[...source.matchAll(/import\(\s*'([^']+)'\s*\)/g)].map((match) => match[1] ?? ''),
      ];
      for (const specifier of specifiers) {
        if (specifier === 'react' || specifier.startsWith('node:')) continue;
        if (specifier.startsWith('@contracts/') || specifier.startsWith('@tauri-apps/')) continue;
        if (!specifier.startsWith('.')) {
          offenders.push(`${rel(file)} → ${specifier}（未申报依赖）`);
          continue;
        }
        const target = resolve(dirname(file), specifier);
        const insideModule = target.startsWith(MODULE_DIR);
        const insideShared = target.startsWith(sharedDir);
        const insideDb = target.startsWith(dbDir);
        if (!insideModule && !insideShared && !insideDb) {
          offenders.push(`${rel(file)} → ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('TypeScript 规范', () => {
  it('禁用 any（用 unknown + 校验替代）', () => {
    const anyPattern = /(:\s*any\b)|(\bas\s+any\b)|(<any>)/;
    const offenders = CODE_FILES.filter((file) => anyPattern.test(read(file))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('不引入未申报的第三方依赖', () => {
    const allowed = new Set([
      'react',
      'react-dom',
      'vitest',
      'node:fs',
      'node:path',
      'node:os',
      'node:url',
      '@contracts/types',
    ]);
    const offenders: string[] = [];
    for (const file of CODE_FILES) {
      const source = read(file);
      const specifiers = [
        ...[...source.matchAll(/^\s*(?:import|export)[^;]*from\s+'([^']+)';/gm)].map(
          (match) => match[1] ?? '',
        ),
        ...[...source.matchAll(/import\(\s*'([^']+)'\s*\)/g)].map((match) => match[1] ?? ''),
      ];
      for (const specifier of specifiers) {
        if (specifier.startsWith('.') || specifier.startsWith('@tauri-apps/')) continue;
        if (allowed.has(specifier)) continue;
        offenders.push(`${rel(file)} → ${specifier}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('样式规范（只用 CSS 变量）', () => {
  it('tsx 里不写死颜色', () => {
    const hexPattern = /#[0-9a-fA-F]{3,8}\b/;
    const offenders = TSX_FILES.filter((file) => hexPattern.test(read(file))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('CSS 里不出现 rgb()/白色/黑色字面量', () => {
    const cssFiles = FILES.filter((file) => file.endsWith('.css'));
    const offenders = cssFiles
      .filter((file) => /#[0-9a-fA-F]{3,8}\b|rgb\(|#fff\b|#000\b/.test(read(file)))
      .map(rel);
    expect(offenders).toEqual([]);
  });
});
