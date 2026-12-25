// What is typed in one terminal and passed on to the others, without the app (DTD-2112).
// VI: Chữ gõ ở một terminal và được chuyển sang các terminal khác, không cần app (DTD-2112).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const folder = await mkdtemp(join(tmpdir(), 'flowie-together-'));
after(() => rm(folder, { recursive: true, force: true }));
await build({ entryPoints: ['src/ai-ui/together.ts'], bundle: true, format: 'esm', outfile: join(folder, 'out.mjs'), logLevel: 'silent' });
const { relayed } = await import(pathToFileURL(join(folder, 'out.mjs')).href);
const plain = { bracketedPasteMode: false, applicationCursorKeysMode: false };
const full = { bracketedPasteMode: true, applicationCursorKeysMode: true };

test('keys go on as they are, and arrows as the other program wants them', () => {
   for (const key of ['a', 'ế', '\r', '\x03', '\x7f', '\x1b', '\x1bb', '\x1b[3~', '\x1b[1;5C', '\x1bOP', '\t', 'xin chào']) assert.equal(relayed(key, plain), key, JSON.stringify(key));
   assert.equal(relayed('\x1b[A', full), '\x1bOA');
   assert.equal(relayed('\x1bOA', plain), '\x1b[A');
   assert.equal(relayed('\x1b[D\x1b[D', full), '\x1bOD\x1bOD');
});

test('what the terminal answers to its own program stays there', () => {
   for (const answer of ['\x1b[12;40R', '\x1b[?12;40R', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[I', '\x1b[O', '\x1b[<0;10;5M', '\x1b[<0;10;5m', '\x1b[M !!', '\x1b[0n', '\x1b[?2026;2$y', '\x1b[4;1$y', '\x1b[8;24;80t', '\x1b[?0u', '\x1b]11;rgb:0000/0000/0000\x1b\\', '\x1bP1$r0m\x1b\\']) {
      assert.equal(relayed(answer, plain), undefined, JSON.stringify(answer));
   }
});

test('pasted text is wrapped only for a program that knows how', () => {
   assert.equal(relayed('\x1b[200~one\rtwo\x1b[201~', plain), 'one\rtwo');
   assert.equal(relayed('\x1b[200~one\rtwo\x1b[201~', full), '\x1b[200~one\rtwo\x1b[201~');
   assert.equal(relayed('one\rtwo', full), '\x1b[200~one\rtwo\x1b[201~');
   assert.equal(relayed('one\r', full), 'one\r');
});
