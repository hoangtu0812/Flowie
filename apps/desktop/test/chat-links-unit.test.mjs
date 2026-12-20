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
      ['app.ts:4', 'app.ts', 4],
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

test('ordinary prose and code words are not file links', () => {
   for (const prose of [
      'Use console.log and JSON.parse, e.g. for Node.js or Next.js apps, i.e. ASP.NET too.',
      'a/b and and/or and either/or input/output TCP/IP 1/2 và/hoặc',
      'see example.com or www.google.com',
      'Mr. Smith said hi. The end.Next sentence.',
      'Serve on localhost:3000 or 127.0.0.1:8080 at 10:30, in 16:9, verse 12:5.',
   ]) {
      assert.deepEqual([...chatTextLinks(prose)].map(({ target }) => target), [], prose);
   }
   for (const code of [
      'os.path.join', 'JSON.parse', 'console.log', 'Node.js', 'src/ai', 'and/or',
      'localhost:3000', '127.0.0.1:8080', '10:30', '16:9', '12:5',
   ]) {
      assert.equal(chatFileOf(code), undefined, code);
   }
   for (const code of ['README.md', 'package.json', 'index.ts', 'deck.pptx', 'src/ai/chat-links.ts', './src/ai', 'app.ts:3']) {
      assert.ok(chatFileOf(code), code);
   }
});

test('a rooted path ends at its first file name, so following words stay outside it', () => {
   assert.deepEqual([...chatTextLinks('Saved C:\\out\\deck.pptx and updated docs/x.md')].map(({ target }) => target), [
      'C:\\out\\deck.pptx', 'docs/x.md',
   ]);
});

test('curly quotes bound a path and stay outside it', () => {
   assert.deepEqual([...chatTextLinks('Open ‘/tmp/x.txt’ or “/tmp/my file.pdf”.')].map(({ target }) => target), [
      '/tmp/x.txt', '/tmp/my file.pdf',
   ]);
});

test('file:/// hrefs become local paths and file://host stays refused', () => {
   const { chatHrefFile } = require('../dist/ai/chat-links.js');
   assert.equal(chatHrefFile('file:///C:/Users/me/a.md'), 'C:/Users/me/a.md');
   assert.equal(chatHrefFile('file:///tmp/a.pdf'), '/tmp/a.pdf');
   assert.equal(chatFileOf(chatHrefFile('file://server/share/a.pdf'), true), undefined);
});

test('the resolver reveals folders and keeps legacy Office formats away from the default app', async () => {
   const { mkdtemp, mkdir, realpath, writeFile, rm } = await import('node:fs/promises');
   const { tmpdir } = await import('node:os');
   const { join } = await import('node:path');
   const { inspectChatFile } = require('../dist/ai/chat-file.js');
   const root = await realpath(await mkdtemp(join(tmpdir(), 'chat-file-')));
   try {
      await mkdir(join(root, 'sub'));
      for (const name of ['a.docx', 'a.doc', 'a.xls', 'a.ppt', 'a.rtf', 'a.odt', 'notes.md', 'deck.pptx']) {
         await writeFile(join(root, name), 'x');
      }
      assert.deepEqual(await inspectChatFile(root, 'sub'), { full: join(root, 'sub'), tab: undefined, openWithDefault: false });
      assert.equal((await inspectChatFile(root, 'a.docx')).openWithDefault, true);
      for (const name of ['a.doc', 'a.xls', 'a.ppt', 'a.rtf', 'a.odt']) {
         assert.equal((await inspectChatFile(root, name)).openWithDefault, false, name);
      }
      assert.equal((await inspectChatFile(root, 'notes.md:2')).tab?.path, 'notes.md');
      assert.equal((await inspectChatFile(root, 'deck.pptx')).tab, undefined);
   } finally {
      await rm(root, { recursive: true, force: true });
   }
});
