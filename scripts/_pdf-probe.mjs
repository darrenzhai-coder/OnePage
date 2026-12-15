import fs from 'node:fs';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
GlobalWorkerOptions.workerSrc = new URL('../app-skeleton/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).href;
const bytes = new Uint8Array(fs.readFileSync('artifacts/user-timetable.pdf'));
const doc = await getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true }).promise;
console.log('pages', doc.numPages);
for (let i = 1; i <= doc.numPages; i += 1) {
  const page = await doc.getPage(i);
  const content = await page.getTextContent();
  const text = content.items.map((it) => ('str' in it ? it.str : '')).join('|');
  console.log(`PAGE ${i} items=${content.items.length} textLen=${text.replace(/\s/g, '').length}`);
  console.log(text.slice(0, 1500));
}
await doc.destroy();
