import { readFileSync } from 'node:fs';

import { extractCourses } from '../app-skeleton/src/modules/ingest/course-extract.ts';

const words = JSON.parse(
  readFileSync('fixtures/ocr-samples/course-table-words.json', 'utf8'),
);
const drafts = extractCourses('', words);
console.log('count=', drafts.length);
for (const d of drafts) {
  console.log(`${d.location ?? '(无地点)'}  <=  ${d.name || '(空)'}`);
}