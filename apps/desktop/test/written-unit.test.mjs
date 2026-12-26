// The words on a worker's card, read without the app (DTD-2125): marks get their look, and nothing else is changed.
// VI: Lời trên thẻ của worker, đọc không cần app (DTD-2125): ký hiệu thành định dạng, còn lại không gì bị đổi.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const folder = await mkdtemp(join(tmpdir(), 'flowie-written-'));
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));
await build({ entryPoints: ['src/ai/written.ts'], bundle: true, format: 'esm', outfile: join(folder, 'out.mjs'), logLevel: 'silent' });
const { written } = await import(pathToFileURL(join(folder, 'out.mjs')).href);

test('lines, stars, tags and indented code stay as they were written', () => {
   for (const text of [
      'a.ts: new\nb.ts: gone\nc.ts: same',
      'a*b*c and 2**3**4, src/*.ts, test/*.mjs, **/*.ts and **/*.js',
      'use <Dialog open> not <b>this</b>',
      'Now:\n    if (x) {\n        y();\n    }\n\n- one\n   - two',
      '```\nnever closed',
      '#12 is merged, # ',
      '',
   ]) assert.deepEqual(written(text), text ? [text] : [], text);
});

test('headings, blocks, code and bold get their look', () => {
   assert.deepEqual(written('### Done `x`\nsee `a*b*c` and **all `y`**.'), [
      { as: 'bold', parts: ['Done ', { as: 'code', text: 'x' }] },
      '\nsee ',
      { as: 'code', text: 'a*b*c' },
      ' and ',
      { as: 'bold', parts: ['all ', { as: 'code', text: 'y' }] },
      '.',
   ]);
   assert.deepEqual(written('Run:\n```sh\n# all\n  npm t\n```\nthen **go**'), ['Run:\n', { as: 'block', text: '# all\n  npm t' }, 'then ', { as: 'bold', parts: ['go'] }]);
   assert.deepEqual(written('```\n```'), [{ as: 'block', text: '' }]);
});
