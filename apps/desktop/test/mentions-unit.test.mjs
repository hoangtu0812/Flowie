// `@bot` in a bot's chat, without the app (DTD-1873): search without accents, and which picked bots the text still names.
// VI: `@bot` trong chat của bot, không cần app (DTD-1873): tìm không cần dấu, và những bot đã chọn mà chữ còn nhắc.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let mentions;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-mentions-unit-'));
   const file = join(folder, 'mentions.mjs');
   await build({ entryPoints: ['src/ai-ui/chat/mentions.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
   mentions = await import(pathToFileURL(file).href);
});
after(() => rm(folder, { recursive: true, force: true }));

const bot = (id, name) => ({ id, name });
const ids = (text, picked) => mentions.stillNamed(text, picked).map(({ id }) => id);

test('names are found without accents or case', () => {
   assert.equal(mentions.plain('Soát PR'), 'soat pr');
   assert.equal(mentions.plain('Điều phối'), 'dieu phoi');
});

test('the longest picked name wins, and only a whole name after a space counts', () => {
   const [short, long] = [bot('1', 'Soát'), bot('2', 'Soát PR')];
   assert.deepEqual(ids('Hỏi @Soát PR xem', [short, long]), ['2']);
   assert.deepEqual(ids('@Soát PR và @Soát, nhé', [short, long]), ['1', '2']);
   assert.deepEqual(ids('mail a@Soát PR', [long]), []);
   assert.deepEqual(ids('@Soát PRs', [long]), []);
   assert.deepEqual(ids('@Soát PR/notes.md', [long]), [], 'a path that starts like the name is a file');
   assert.deepEqual(ids('Hỏi @Soát P', [long]), []);
   assert.deepEqual(mentions.splitMentions('Hỏi @Soát PR xem', [long]), [{ text: 'Hỏi ' }, { text: '@Soát PR', name: 'Soát PR' }, { text: ' xem' }]);
});

test('two bots with one name: as many stay as the text names, the later picks first', () => {
   const [one, two] = [bot('1', 'Ben'), bot('2', 'Ben')];
   assert.deepEqual(ids('@Ben hi', [one, two]), ['2']);
   assert.deepEqual(ids('@Ben and @Ben', [one, two]), ['1', '2']);
});
