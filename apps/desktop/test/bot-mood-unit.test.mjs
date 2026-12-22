// What a bot's picture shows, from the state the chat already has, without the app (DTD-1733): resting,
// thinking, working, waiting for the person, done and failed; and which of them move.
// VI: Ảnh bot cho thấy gì, từ trạng thái chat đã có, không cần app (DTD-1733): nghỉ, suy nghĩ, làm việc, chờ người dùng,
// VI: xong và lỗi; và trạng thái nào chuyển động.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let mood;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-mood-unit-'));
   const file = join(folder, 'bot-mood.mjs');
   await build({ entryPoints: ['src/ai-ui/bot-mood.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
   mood = await import(pathToFileURL(file).href);
});
after(() => rm(folder, { recursive: true, force: true }));

const tool = { kind: 'tool', id: 't', name: 'Bash', input: {}, done: false };
const thought = (done) => ({ kind: 'thinking', id: 'h', text: 'hm', done });
const ended = (fields = {}) => ({ kind: 'turn', id: 'e', ms: 1000, isError: false, ...fields });

test('a running turn is thinking, working or waiting for the person', () => {
   const live = { live: true, newest: true };
   assert.equal(mood.turnMood({ work: [] }, { ...live, status: 'starting' }), 'thinking');
   assert.equal(mood.turnMood({ work: [thought(false)] }, { ...live, status: 'working' }), 'thinking');
   assert.equal(mood.turnMood({ work: [thought(true)] }, { ...live, status: 'working' }), 'working');
   assert.equal(mood.turnMood({ work: [tool] }, { ...live, status: 'working' }), 'working');
   assert.equal(mood.turnMood({ work: [tool] }, { ...live, status: 'waiting' }), 'waiting');
   assert.equal(mood.turnMood({ work: [tool] }, { ...live, status: 'working', approvalPending: true }), 'waiting');
});

test('a finished turn is done on the newest turn, resting on an older one, and failed wherever it failed', () => {
   const rest = { live: false, status: 'idle' };
   assert.equal(mood.turnMood({ work: [tool], end: ended() }, { ...rest, newest: true }), 'done');
   assert.equal(mood.turnMood({ work: [tool], end: ended() }, { ...rest, newest: false }), 'idle');
   const failed = ended({ isError: true, error: 'boom' });
   assert.equal(mood.turnMood({ work: [], end: failed }, { ...rest, newest: true }), 'failed');
   assert.equal(mood.turnMood({ work: [], end: failed }, { ...rest, newest: false }), 'failed');
   // Stop by the person is not a failure. VI: Người dùng bấm Stop không phải lỗi.
   const stopped = ended({ isError: true, error: 'Interrupted by the user.' });
   assert.equal(mood.turnMood({ work: [], end: stopped }, { ...rest, newest: true }), 'done');
   // A chat that failed before the turn could end, and a turn with no end at all. VI: Chat lỗi trước khi lượt kết thúc, và lượt không có phần kết.
   assert.equal(mood.turnMood({ work: [tool] }, { live: false, newest: true, status: 'failed' }), 'failed');
   assert.equal(mood.turnMood({ work: [tool] }, { live: false, newest: true, status: 'idle' }), 'idle');
});

test('a bot in the sidebar waits for its owner first, then works, else rests', () => {
   assert.equal(mood.botMood({ needsYou: 1, waiting: 0, working: 2 }), 'waiting');
   assert.equal(mood.botMood({ needsYou: 0, waiting: 1, working: 0 }), 'waiting');
   assert.equal(mood.botMood({ needsYou: 0, waiting: 0, working: 1 }), 'working');
   assert.equal(mood.botMood({ needsYou: 0, waiting: 0, working: 0 }), 'idle');
});

test('only a running turn moves for as long as it runs; done and failed move once, on the newest turn; a rest never moves', () => {
   for (const one of ['thinking', 'working', 'waiting']) {
      assert.equal(mood.motionOf(one, true, true), 'live');
      assert.equal(mood.motionOf(one, false, false), undefined);
   }
   assert.equal(mood.motionOf('done', false, true), 'once');
   assert.equal(mood.motionOf('failed', false, true), 'once');
   assert.equal(mood.motionOf('failed', false, false), undefined);
   assert.equal(mood.motionOf('idle', false, true), undefined);
   assert.equal(mood.motionOf('idle', true, true), undefined);
   assert.deepEqual(Object.keys(mood.MOOD_WORDS).sort(), [...mood.BOT_MOODS].sort());
});

test('the mood of a whole chat is that of its newest turn', () => {
   const user = { kind: 'user', id: 'u', text: 'hi', at: 0 };
   const quiet = { kind: 'text', id: 'q', text: '[quiet]' };
   const card = { kind: 'approval', id: 'a', toolName: 'Bash', input: {}, state: 'pending' };
   assert.equal(mood.chatMood([]), 'idle');
   assert.equal(mood.chatMood([user, tool, ended(), user], { status: 'working' }), 'thinking');
   // The turn ended, but what it started still runs. VI: Lượt đã hết, nhưng việc nó mở vẫn chạy.
   const behind = { status: 'idle', background: [{ id: 'b', description: 'tests' }] };
   assert.equal(mood.chatMood([user, tool, ended()], behind), 'working');
   assert.equal(mood.chatMood([user, tool, ended()], { status: 'idle', background: [] }), 'done');
   assert.equal(mood.chatMood([user, tool, ended({ isError: true, error: 'x' })], behind), 'failed');
   assert.equal(mood.chatMood([user, tool], { status: 'working' }), 'working');
   assert.equal(mood.chatMood([user, quiet], { status: 'working' }), 'thinking');
   assert.equal(mood.chatMood([user, tool, card], { status: 'working' }), 'waiting');
   assert.equal(mood.chatMood([user, tool, ended()], { status: 'idle' }), 'done');
   assert.equal(mood.chatMood([user, ended({ isError: true, error: 'boom' })], { status: 'idle' }), 'failed');
   // A chat read from its journal has no status. VI: Chat đọc từ journal thì không có status.
   assert.equal(mood.chatMood([user, tool, ended()]), 'done');
   assert.equal(mood.chatMood([user, ended(), { kind: 'notice', id: 'n', text: 'x', tone: 'error' }], { status: 'failed' }), 'failed');
});
