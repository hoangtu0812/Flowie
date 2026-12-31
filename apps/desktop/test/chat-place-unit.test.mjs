// Where a chat works, read from the start of its journal. VI: Chat đang làm việc ở đâu, đọc từ đầu journal của nó.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { placesOf } from '../dist/ai/chat-place.js';

test('the place of each chat, and nothing for a file that is missing, cut or no journal', async () => {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-place-'));
   const at = (id) => ({ id, file: join(folder, `${id}.json`) });
   const place = 'repo::C:/Nhà “riêng”/a "b"\\c';
   await writeFile(at('long').file, JSON.stringify({ chatId: 'long', worktreeId: place, records: ['x'.repeat(200_000)] }));
   await writeFile(at('cut').file, '{"chatId":"cut","worktreeId":"repo::C:/');
   await writeFile(at('other').file, '{"records":[{"chatId":"other","worktreeId":"no"}]}');
   assert.deepEqual(await placesOf(['long', 'cut', 'other', 'missing'].map(at)), { long: place });
   await rm(folder, { recursive: true, force: true });
});
