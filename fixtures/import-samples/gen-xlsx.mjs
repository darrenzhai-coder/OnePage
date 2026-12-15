// gen-xlsx.mjs —— 用项目内的 xlsx 生成课程表 Excel 样本（D2 #68）
// 运行：在 app-skeleton 目录下 `node ../fixtures/import-samples/gen-xlsx.mjs`
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 从 app-skeleton 目录解析依赖（脚本本身在 fixtures 下，向上找不到 node_modules）
const require = createRequire(`${process.cwd().replace(/\\/g, '/')}/package.json`);
const XLSX = require('xlsx');

const here = path.dirname(fileURLToPath(import.meta.url));
const rows = [
  ['课程名', '星期', '开始节', '结束节', '教师', '地点', '单双周', '学分'],
  ['线性代数', '周二', 1, 2, '赵老师', '教二-105', '全周', 4],
  ['大学物理', '周四', 5, 6, '钱老师', '理科楼-301', '全周', 3],
  ['程序设计', '周五', 7, 8, '孙老师', '机房-402', '双周', 2],
];

const ws = XLSX.utils.aoa_to_sheet(rows);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, '课程表');
const out = path.join(here, 'courses.xlsx');
XLSX.writeFile(wb, out);
console.log(`WROTE ${out}`);