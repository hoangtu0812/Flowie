// Checks that a change to any file this app takes from Desktop or the themes starts its workflow: one that is not listed there can break the
// app's install without a check to say so. VI: Kiểm rằng thay đổi ở mọi file app này lấy từ Desktop hay các theme đều khởi động workflow của
// VI: nó: file không có trong danh sách có thể làm hỏng việc cài app mà không bài kiểm nào báo.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const here = new URL('./', import.meta.url);
const sources = readdirSync(here).filter((name) => name === 'build-engines.mjs' || name.startsWith('check-')).map((name) => readFileSync(new URL(name, here), 'utf8'));
const taken = sources.flatMap((text) => [
   ...[...text.matchAll(/^copied\('([^']+)'/gm)].map(([, file]) => `apps/desktop/src/${file}`),
   ...[...text.matchAll(/'\.\.\/\.\.\/(desktop\/[^']+\.\w+)'/g)].map(([, file]) => `apps/${file}`),
   ...[...text.matchAll(/'\.\.\/\.\.\/\.\.\/(packages\/[^']+)'/g)].map(([, file]) => file),
]);
assert.ok(taken.length >= 8, 'the files are no longer found in the scripts');
const workflow = readFileSync(new URL('../../../.github/workflows/mobile-manifest.yml', here), 'utf8');
assert.deepEqual(taken.filter((file) => !workflow.includes(`- '${file}'`)), [], 'Add these to the paths of mobile-manifest.yml');
console.log('ok check-shared');
