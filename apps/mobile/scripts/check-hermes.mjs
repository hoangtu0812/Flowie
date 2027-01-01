// The app's own engine (Hermes) lacks some functions that Node and TypeScript know, so a call passes every other check and closes the app on a
// phone. Looked at in the code this app runs, with what it copies from Desktop; the two scripts of web pages run in a browser. Add to `LACKS` what
// a newer Hermes still has not. VI: Bộ chạy của app (Hermes) thiếu vài hàm mà Node và TypeScript có, nên lời gọi qua được mọi bài kiểm khác rồi làm
// VI: app sập trên điện thoại. Bài này xem mã app chạy, kể cả phần chép từ Desktop; hai script của trang web thì chạy trong trình duyệt. Thêm vào
// VI: `LACKS` những gì Hermes mới hơn vẫn chưa có.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const LACKS = /\.toSorted\(|Array\.fromAsync|Intl\.Segmenter/;
const src = new URL('../src/', import.meta.url);
const files = readdirSync(src, { recursive: true }).filter((name) => /\.tsx?$/.test(name) && !/(terminal|diagram)-engine\.generated\.ts$/.test(name));
assert.ok(files.some((name) => name.endsWith('pm-items.generated.ts')), 'run build-engines.mjs first');
assert.deepEqual(files.flatMap((name) => readFileSync(new URL(name.replaceAll('\\', '/'), src), 'utf8').split('\n').flatMap((line, at) => (LACKS.test(line) ? [`${name}:${at + 1}`] : []))), [], 'Hermes has none of these');
console.log('ok check-hermes');
