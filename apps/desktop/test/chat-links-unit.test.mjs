import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { chatFileOf, chatTextLinks, chatWebUrl } = require('../dist/ai/chat-links.js');

test('chat paths support drive, POSIX, home and relative references with line and column', () => {
   const cases = [
      ['C:\\Users\\Hoang Tu\\slides\\deck.pptx', 'C:\\Users\\Hoang Tu\\slides\\deck.pptx'],
      ['D:/repo/README.md:18:2', 'D:/repo/README.md', 18, 2],
      ['/tmp/notes', '/tmp/notes'],
      ['~/docs/paper.pdf', '~/docs/paper.pdf'],
      ['./some path/report.txt:12', './some path/report.txt', 12],
      ['src/main.ts:44:9', 'src/main.ts', 44, 9],
      ['..\\src\\notes.md', '..\\src\\notes.md'],
      ['SOUL.md', 'SOUL.md'],
      ['Makefile:4', 'Makefile', 4],
   ];
   for (const [input, path, line, column] of cases) {
      assert.deepEqual(chatFileOf(input), { path, line, column }, input);
   }
   for (const path of [
      '\\\\server\\share\\doc.pdf', '//server/share/doc.pdf', '\\\\?\\C:\\file.pdf', '\\\\.\\Device',
      'https://example.test/a.pdf', 'file:///tmp/a.pdf', 'mailto:test@example.test',
      'javascript:alert(1)', 'C:document.pdf', 'C:\\doc.pdf:stream', '/tmp/a:0',
      'notes.txt:99999999999999999999999', 'and ordinary text', '#fragment',
   ]) {
      assert.equal(chatFileOf(path), undefined, path);
   }
});

test('text scanning keeps punctuation outside paths and does not take pieces of network paths or schemes', () => {
   const prose = 'Open (src/page.ts:7), "relative folder/file.pdf", or C:\\Users\\Hoang Tu\\deck.pptx. ' +
      'See ~/paper.pdf, /tmp/notes and HTTPS://example.test/foo. Ignore file:///tmp/x.pdf and \\\\host\\x.pdf.';
   const targets = [...chatTextLinks(prose)];
   assert.deepEqual(targets.map(({ target }) => target), [
      'src/page.ts:7', 'relative folder/file.pdf', 'C:\\Users\\Hoang Tu\\deck.pptx',
      '~/paper.pdf', '/tmp/notes', 'HTTPS://example.test/foo',
   ]);
   for (const { start, target } of targets) assert.equal(prose.slice(start, start + target.length), target);
   for (const url of ['file:///tmp/a.pdf', 'ftp://example.test/a', 'https://', 'http://user@example.test/']) {
      assert.equal(chatWebUrl(url), undefined);
   }
   assert.equal(chatWebUrl('HTTP://example.test').href, 'http://example.test/');
});
