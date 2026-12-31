// A chat goes on in another worktree (DTD-2402): the same session in the new folder, told once where it is now; a turn that runs is
// waited for; and an app that ends halfway leaves neither the chat nor a file in between.
// VI: Chat làm tiếp ở worktree khác (DTD-2402): cùng phiên đó trong thư mục mới, được báo một lần rằng nay nó ở đâu; lượt đang chạy thì được
// VI: chờ; và app tắt giữa chừng không để chat hay file nào lơ lửng.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url));
const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'flowie-chat-move-')));
const bundled = join(APP, 'node_modules', '.flowie-test', `chat-move-${process.pid}.cjs`);
const [claudeLog, codexLog, lost] = ['claude.log', 'codex.log', 'lost'].map((name) => join(folder, name));
let Chats, ChatMoves, newPlace, writtenBy, restsOf;
const open = [];

before(async () => {
   Object.assign(process.env, {
      FLOWIE_CLAUDE_PATH: join(APP, 'test', 'fixtures', 'fake-claude.mjs'),
      FLOWIE_CODEX_PATH: join(APP, 'test', 'fixtures', 'fake-codex.mjs'),
      FAKE_CLAUDE_LOG: claudeLog,
      FAKE_CODEX_LOG: codexLog,
      FAKE_CLAUDE_LOST: lost,
   });
   const electron = join(folder, 'electron.cjs');
   writeFileSync(electron, "exports.app = { getVersion: () => '0.0.0-test' };");
   await build({
      stdin: { contents: "export { Chats } from './chat'; export { ChatMoves, newPlace, writtenBy } from './chat-move'; export { restsOf } from './chat-rest';", resolveDir: join(APP, 'src', 'ai'), loader: 'ts' },
      bundle: true,
      format: 'cjs',
      platform: 'node',
      outfile: bundled,
      alias: { electron },
      external: ['@anthropic-ai/claude-agent-sdk'],
      logLevel: 'silent',
   });
   process.env.FLOWIE_MOVE_AGAIN_MS = '1500';
   process.env.FLOWIE_WORKER_WAKE_MS = '1500';
   ({ Chats, ChatMoves, newPlace, writtenBy, restsOf } = createRequire(import.meta.url)(bundled));
});
after(async () => {
   for (const chats of open) for (const id of chats.openIds()) chats.close(id);
   rmSync(bundled, { force: true });
   await new Promise((resolve) => setTimeout(resolve, 500));
   rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

let made = 0;
const root = (id) => id.slice(id.indexOf('::') + 2);
// A repository with the worktrees `main` and `side`, and the chats of an app that has it. VI: Repository có worktree `main` và `side`, cùng các chat của app dùng nó.
function app(holds = () => undefined) {
   const home = join(folder, `home-${++made}`);
   const [one, two] = ['one', 'two'].map((name) => join(home, name));
   mkdirSync(one, { recursive: true });
   const git = (...args) => execFileSync('git', ['-C', one, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
   git('init', '-q', '-b', 'main');
   for (const [key, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', key, value);
   writeFileSync(join(one, 'a.txt'), 'first\n');
   git('add', '-A');
   git('commit', '-q', '-m', 'first');
   git('worktree', 'add', '-q', '-b', 'side', two);
   const start = () => {
      const chats = new Chats(join(home, 'chats'), () => {}, async (id) => root(id));
      open.push(chats);
      const moves = new ChatMoves(join(home, 'moves'), { chats, folderOf: root, placeFor: async (id) => root(id), holds, moved: () => {}, placed: () => {} });
      return { chats, moves };
   };
   const change = () => (writeFileSync(join(one, 'a.txt'), 'changed\n'), writeFileSync(join(one, 'new.txt'), 'new\n'));
   const both = () => [one, two].map((at) => ['a.txt', 'new.txt'].map((file) => (existsSync(join(at, file)) ? readFileSync(join(at, file), 'utf8') : '')).join('|'));
   return { home, git, one, two, main: `r::${one}`, side: `r::${two}`, start, change, both, ...start() };
}
const rests = (chats, id) => until('the turn is over', async () => ['idle', 'failed'].includes(chats.stateOf(id)?.status) && !chats.stateOf(id).moving);
// `work through a list` stops to ask for a file: its turn ends only once this allows it, so a slow computer has asked for the move by then.
// VI: `work through a list` dừng lại để xin ghi một file: lượt chỉ kết thúc khi hàm này cho phép, nên máy chậm cũng đã kịp yêu cầu chuyển.
const allow = async (chats, id) => {
   const asked = () => chats.recordsOf(id).find(({ kind, state }) => kind === 'approval' && state === 'pending');
   await until('it asks', async () => asked());
   chats.answer(id, asked().id, { decision: 'allow' });
};
const said = (chats, id) => chats.recordsOf(id).filter(({ kind }) => kind === 'text').map(({ text }) => text);
const linesOf = (file, start) => readFileSync(file, 'utf8').split('\n').filter((line) => line.startsWith(start));

for (const agent of ['claude', 'codex']) {
   test(`${agent} goes on with its session in the other worktree and is told once`, async () => {
      const { chats, moves, main, side, one, two, change, both } = app();
      const id = crypto.randomUUID();
      chats.open(id, main, agent);
      await chats.message(id, 'hello');
      await rests(chats, id);
      const session = JSON.parse(readFileSync(join(chats.folder, `${id}.json`), 'utf8')).sessionId;
      change();
      assert.deepEqual(await moves.move(id, { to: side, keep: 'take', files: ['a.txt', 'new.txt'] }), {});
      assert.deepEqual(both(), ['first\n|', 'changed\n|new\n']);
      assert.equal(chats.stateOf(id).worktreeId, side);
      const note = chats.recordsOf(id).at(-1);
      assert.deepEqual([note.kind, note.event, note.text, note.moved.count], ['note', 'moved', 'main → side', 2]);
      for (const words of ['second', 'third']) {
         await chats.message(id, words);
         await rests(chats, id);
      }
      if (agent === 'claude') {
         const [, second, third] = said(chats, id);
         assert.match(second, new RegExp(`Echo: \\[Flowie: this chat now works in another worktree of the same repository\\.[^]*\\(branch side\\)[^]*second[^]*resumed ${session}`));
         assert.ok(second.includes(two) && second.includes(`The earlier folder ${one} belongs to other work`));
         assert.match(third, /Echo: third/);
         assert.equal(linesOf(claudeLog, 'cwd ').at(-1), `cwd ${two.replaceAll('\\', '/')}`);
      } else {
         const resumed = readFileSync(codexLog, 'utf8').split('\n').filter((line) => line.includes('thread/resume')).at(-1);
         assert.ok(resumed.includes(JSON.stringify(two).slice(1, -1)) && resumed.includes(session), resumed);
      }
      // Going back is told too: the agent last worked over there. VI: Quay về cũng được báo: agent vừa làm ở bên kia.
      await moves.move(id, { to: main, keep: 'leave', files: [] });
      assert.match(chats.toldOf(id).owes, /belongs to other work/);
      assert.deepEqual(both(), ['first\n|', 'changed\n|new\n']);
   });
}

// Every agent is a program of Windows, opened in the folder by this very name. VI: Agent nào cũng là chương trình của Windows, được mở ở thư mục theo đúng tên này.
test('inside WSL both folders are named as the agent knows them', () => {
   const [one, two] = ['one', 'two'].map((name) => `//wsl.localhost/Ubuntu/home/me/${name}`);
   const words = newPlace(two, 'side', [one], true);
   assert.ok(words.includes(`Working folder: ${two} (branch side)`) && words.includes(`The earlier folder ${one} belongs to other work`), words);
});

test('the words are kept until the agent takes a message, also when the app closes before', async () => {
   const { chats, moves, main, side, start } = app();
   const id = crypto.randomUUID();
   chats.open(id, main, 'claude');
   // Nothing was said yet: there is nothing to tell. VI: Chưa nói gì thì không có gì phải báo.
   await moves.move(id, { to: side, keep: 'leave', files: [] });
   assert.equal(chats.toldOf(id).owes, undefined);
   await chats.message(id, 'hello');
   await rests(chats, id);
   await moves.move(id, { to: main, keep: 'leave', files: [] });
   chats.close(id);
   const later = start();
   await later.moves.recover();
   assert.equal(later.chats.open(id, side, 'claude').worktreeId, main);
   assert.match(later.chats.toldOf(id).owes, /^\[Flowie: this chat now works/);
   // Back before anything was said there: the agent never knew. VI: Quay lại trước khi nói gì ở đó: agent chưa từng biết.
   await later.moves.move(id, { to: side, keep: 'leave', files: [] });
   assert.equal(later.chats.toldOf(id).owes, undefined);
});

test('a move waits for the turn, goes before the queue, and is still there after a restart', async () => {
   const { chats, moves, main, side, start } = app();
   const id = crypto.randomUUID();
   chats.open(id, main, 'claude');
   const first = chats.message(id, 'work through a list');
   assert.deepEqual(await moves.move(id, { to: side, keep: 'leave', files: [] }), { waits: true });
   await chats.message(id, 'where are you');
   assert.equal(chats.stateOf(id).worktreeId, main);
   await allow(chats, id);
   await first;
   await until('both turns', async () => said(chats, id).length === 2);
   await rests(chats, id);
   assert.deepEqual(chats.recordsOf(id).filter(({ kind }) => kind === 'user' || kind === 'note').map(({ text }) => text), ['work through a list', 'main → side', 'where are you']);
   assert.equal(chats.stateOf(id).next, undefined);
   // The app ends while a move waits. VI: App tắt khi lần chuyển còn chờ.
   chats.planMove(id, { to: main, keep: 'leave', files: [] });
   chats.close(id);
   const later = start();
   later.chats.open(id, side, 'claude');
   await until('it went', async () => later.chats.stateOf(id).worktreeId === main && !later.chats.stateOf(id).moving);
});

// The list reads only the start and the end of the journal (chat-rest.ts), so it depends on the order `Chats` writes the fields in: this goes
// by journals `Chats` itself wrote, each too long to be read whole.
// VI: Danh sách chỉ đọc đầu và cuối journal (chat-rest.ts), nên phụ thuộc thứ tự mà `Chats` ghi các trường: bài này dùng journal do chính `Chats`
// VI: ghi ra, cái nào cũng dài hơn phần được đọc.
test('a journal as it is written says whether the chat is at rest', async () => {
   const { chats, main, side } = app();
   const id = crypto.randomUUID();
   const file = join(chats.folder, `${id}.json`);
   const atRest = async () => {
      assert.ok(readFileSync(file).length > 128 * 1024, 'the middle is not read');
      return Object.keys(await restsOf([{ id, file }])).length === 1;
   };
   chats.open(id, main, 'claude');
   await chats.configure(id, { permissionMode: 'acceptEdits' });
   await chats.message(id, `hello ${'long '.repeat(40_000)}`);
   await rests(chats, id);
   chats.planMove(id);
   assert.equal(await atRest(), true);
   chats.planMove(id, { to: side, keep: 'leave', files: [] });
   assert.equal(await atRest(), false, 'it waits to change its branch');
   chats.planMove(id);
   assert.equal(await atRest(), true);
   const slow = chats.message(id, 'work through a list');
   await until('a turn runs', () => chats.stateOf(id).turnStartedAt);
   await chats.message(id, 'and then this');
   chats.planMove(id);
   assert.equal(await atRest(), false, 'a turn runs and a message waits');
   await slow;
   await until('both are done', async () => chats.stateOf(id).status === 'idle' && !chats.stateOf(id).queued.length && !chats.stateOf(id).turnStartedAt);
   chats.planMove(id);
   assert.equal(await atRest(), true);
});

test('what the chat writes while its move waits goes along; what someone else writes stays and is named', async () => {
   for (const keep of ['take', 'commit']) {
      const { chats, moves, main, side, one, two, git, change } = app();
      const id = crypto.randomUUID();
      chats.open(id, main, 'claude');
      change();
      const first = chats.message(id, 'work through a list');
      // `new.txt` was seen and left out. VI: `new.txt` đã được xem và bị bỏ chọn.
      assert.deepEqual(await moves.move(id, { to: side, keep, files: ['a.txt'], message: 'Mine' }), { waits: true });
      writeFileSync(join(one, 'whose.txt'), 'someone\n');
      await allow(chats, id);
      await first;
      await until('it went', async () => chats.stateOf(id).worktreeId === side && !chats.stateOf(id).moving);
      assert.equal(git('status', '--porcelain'), '?? new.txt\n?? whose.txt\n');
      if (keep === 'take') assert.deepEqual(['a.txt', 'note.md'].map((file) => readFileSync(join(two, file), 'utf8')), ['changed\n', 'noted']);
      else assert.deepEqual(git('show', '--name-only', '--format=%s').trim().split(/\n+/), ['Mine', 'a.txt', 'note.md']);
      const words = chats.recordsOf(id).filter(({ kind }) => kind === 'notice').map(({ text }) => text).join();
      assert.match(words, /stay in the old worktree: whose\.txt$/);
   }
});

const noticesOf = (chats, id) => chats.recordsOf(id).filter(({ kind }) => kind === 'notice').map(({ text }) => text).join('\n');
const went = (chats, id, to) => until('it went', async () => chats.stateOf(id).worktreeId === to && !chats.stateOf(id).moving);

test('where no file was shown, what the chat writes before it goes is taken along, but not when it was told to leave all, nor to another repository', async () => {
   for (const way of ['nothing shown', 'leave all', 'another repository']) {
      const { chats, moves, main, two, git, change } = app();
      const id = crypto.randomUUID();
      const to = `${way === 'another repository' ? 'other' : 'r'}::${two}`;
      chats.open(id, main, 'claude');
      if (way === 'leave all') change();
      const seen = (await moves.look(id)).files.map(({ path }) => path);
      const first = chats.message(id, 'work through a list');
      assert.deepEqual(await moves.move(id, { to, keep: 'leave', files: [], seen }), { waits: true });
      await allow(chats, id);
      await first;
      await went(chats, id, to);
      const taken = way === 'nothing shown';
      assert.equal(existsSync(join(two, 'note.md')), taken, way);
      assert.equal(git('status', '--porcelain', 'note.md'), taken ? '' : '?? note.md\n', way);
      assert.equal(/stay in the old worktree: note\.md$/.test(noticesOf(chats, id)), !taken, way);
   }
});

test('a move waits for work the agent left running, which is not ended without a word', async () => {
   const { chats, moves, main, side } = app();
   const id = crypto.randomUUID();
   chats.open(id, main, 'claude');
   let running;
   const place = chats.place.bind(chats);
   chats.place = (...args) => ((running = chats.stateOf(id).background?.length), place(...args));
   const first = chats.message(id, 'frames of a subagent later');
   assert.deepEqual(await moves.move(id, { to: side, keep: 'leave', files: [] }), { waits: true });
   await first;
   await went(chats, id, side);
   assert.equal(running, 0, 'the work had ended by itself');
   // With no turn, only that work. VI: Không có lượt nào, chỉ còn việc đó.
   const state = chats.stateOf(id);
   const begin = () => (state.background = [{ id: 'server', description: 'a server' }]);
   begin();
   const { busy, behind } = await moves.look(id);
   assert.deepEqual([busy, behind], [true, true]);
   await assert.rejects(moves.undo(id), /The agent is working/);
   assert.deepEqual(await moves.move(id, { to: main, keep: 'leave', files: [] }), { waits: true });
   await chats.message(id, 'where are you');
   assert.deepEqual([state.worktreeId, state.queued.length, state.background.length], [side, 1, 1]);
   // Called off, what waited goes on here. VI: Thôi chuyển thì tin đang chờ được làm tiếp ở đây.
   moves.cancel(id);
   await until('the answer', async () => said(chats, id).length === 2);
   await rests(chats, id);
   assert.equal(state.worktreeId, side);
   begin();
   assert.deepEqual(await moves.move(id, { to: main, keep: 'leave', files: [] }, true), {});
   assert.deepEqual([state.worktreeId, state.background], [main, undefined]);
});

test('a branch made for a move gets what the turn still commits, and is left alone when it or the old folder went elsewhere', async () => {
   const ways = {
      commit: { turn: ({ git }) => git('commit', '-q', '--allow-empty', '-m', 'second') },
      amend: { turn: ({ git }) => git('commit', '-q', '--amend', '--allow-empty', '-m', 'first, again') },
      switch: { turn: ({ git }) => (git('switch', '-q', '-c', 'elsewhere'), git('commit', '-q', '--allow-empty', '-m', 'second')), why: /the old folder went from main to elsewhere meanwhile/ },
      'own commit': { turn: ({ git, two }) => (git('commit', '-q', '--allow-empty', '-m', 'second'), git('-C', two, 'commit', '-q', '--allow-empty', '-m', 'mine')), why: /there is other work on it/ },
      'another chat': { turn: ({ git, chats, side }) => (git('commit', '-q', '--allow-empty', '-m', 'second'), chats.open(crypto.randomUUID(), side, 'claude')), why: /another chat is open there/ },
      'a file in the way': { turn: ({ git, one, two }) => (writeFileSync(join(one, 'b.txt'), 'b\n'), git('add', 'b.txt'), git('commit', '-q', '-m', 'second'), writeFileSync(join(two, 'b.txt'), 'mine\n')), why: /git could not bring it there/ },
   };
   for (const [way, { turn, why }] of Object.entries(ways)) {
      const at = app();
      const { chats, moves, main, side, two, git } = at;
      const id = crypto.randomUUID();
      const made = { branch: 'side', at: git('rev-parse', 'main').trim(), from: 'main' };
      chats.open(id, main, 'claude');
      const first = chats.message(id, 'work through a list');
      assert.deepEqual(await moves.move(id, { to: side, keep: 'leave', files: [], seen: [], made }), { waits: true });
      turn(at);
      const before = git('rev-parse', 'side');
      await allow(chats, id);
      await first;
      await went(chats, id, side);
      assert.equal(git('rev-parse', 'side'), why ? before : git('rev-parse', 'HEAD'), way);
      if (why) assert.match(noticesOf(chats, id), why, way);
      else assert.equal(noticesOf(chats, id), '', way);
      assert.equal(readFileSync(join(two, 'note.md'), 'utf8'), 'noted', way);
      if (way === 'a file in the way') assert.equal(readFileSync(join(two, 'b.txt'), 'utf8'), 'mine\n');
   }
});

test('a second try after a file did not fit still brings what was committed, before it and after', async () => {
   const at = app();
   const { chats, main, side, two, git, change, both } = at;
   const id = crypto.randomUUID();
   const made = { branch: 'side', at: git('rev-parse', 'main').trim(), from: 'main' };
   chats.open(id, main, 'claude');
   change();
   writeFileSync(join(two, 'new.txt'), 'mine\n');
   const first = chats.message(id, 'work through a list');
   await at.moves.move(id, { to: side, keep: 'take', files: ['a.txt', 'new.txt'], made });
   git('commit', '-q', '--allow-empty', '-m', 'second');
   await allow(chats, id);
   await first;
   await until('it was tried', async () => chats.stateOf(id).stuck);
   const { stuck } = chats.stateOf(id);
   assert.deepEqual([stuck.files, stuck.made], [[{ path: 'new.txt', why: 'taken' }], { ...made, at: git('rev-parse', 'main').trim() }]);
   chats.close(id);
   // The app is started again: the chat still says so, and is not among those that are done. VI: Mở lại app: chat vẫn báo điều đó và không nằm trong số đã xong.
   const { chats: later, moves } = at.start();
   later.open(id, main, 'claude');
   assert.deepEqual(later.stateOf(id).stuck, stuck);
   assert.deepEqual(await restsOf([{ id, file: join(at.home, 'chats', `${id}.json`) }]), {});
   git('commit', '-q', '--allow-empty', '-m', 'third');
   rmSync(join(two, 'new.txt'));
   assert.deepEqual(await moves.move(id, { to: side, keep: 'take', files: ['a.txt', 'new.txt'], made: stuck.made }), {});
   assert.equal(git('log', '--format=%s', 'side').trim(), 'third\nsecond\nfirst');
   assert.deepEqual([both(), noticesOf(later, id), later.stateOf(id).stuck], [['first\n|', 'changed\n|new\n'], '', undefined]);
});

test('an undo that puts the files back but cannot save the chat is finished before the chat goes on', async () => {
   const { chats, moves, main, side, change, both } = app();
   const id = crypto.randomUUID();
   chats.open(id, main, 'claude');
   change();
   await moves.move(id, { to: side, keep: 'take', files: ['a.txt', 'new.txt'] });
   const place = chats.place.bind(chats);
   chats.place = () => {
      chats.place = place;
      throw new Error('the disk is full');
   };
   await assert.rejects(moves.undo(id), /the disk is full/);
   assert.ok(chats.stateOf(id).stuck.held, 'its files are at one side and the chat at the other');
   await chats.message(id, 'where are you');
   assert.deepEqual([chats.stateOf(id).queued.length, said(chats, id)], [1, []]);
   await moves.retry(id);
   assert.deepEqual([chats.stateOf(id).worktreeId, chats.stateOf(id).stuck, both()], [main, undefined, ['changed\n|new\n', 'first\n|']]);
});

test('a move that cannot be put back yet is said in the chat, which sends nothing until it is done', async () => {
   for (const itself of [false, true]) {
      const { home, one, main, side, git, change, both, start } = app();
      const id = crypto.randomUUID();
      change();
      await new Promise((done) => execFile(process.execPath, [join(APP, 'test', 'fixtures', 'move-dies.cjs'), bundled, home, id, main, side, 'move', 'before'], done));
      assert.deepEqual(both(), ['first\n|', 'changed\n|new\n']);
      // Another git holds the index. VI: Một git khác đang giữ index.
      const lock = join(one, '.git', 'index.lock');
      writeFileSync(lock, '');
      const { chats, moves } = start();
      const recovered = moves.recover();
      chats.open(id, main, 'claude');
      await chats.message(id, 'where are you');
      await recovered;
      const state = () => chats.stateOf(id);
      assert.ok(state().stuck.held && moves.movingIn(main) && moves.movingIn(side));
      assert.match(state().stuck.said, /^[^\n]*đang thử lại[^\n]*\n[^\n]*index\.lock[^\n]*keeps trying[^\n]*$/);
      assert.deepEqual([state().queued.length, said(chats, id)], [1, []]);
      assert.equal(chats.recordsOf(id).filter(({ kind, text }) => kind === 'notice' && text === state().stuck.said).length, 1);
      // Nothing lets a message through before the files are back. VI: Không cách nào để tin lọt qua trước khi file về lại.
      for (const to of [side, main]) await assert.rejects(moves.move(id, { to, keep: 'leave', files: [] }), /keeps trying/);
      moves.cancel(id);
      await chats.message(id, 'second');
      await chats.unqueue(id, state().queued[0].id, true);
      assert.ok(state().stuck.held);
      assert.deepEqual([state().status, state().queued.map(({ text }) => text), said(chats, id)], ['idle', ['where are you', 'second'], []]);
      if (!itself) await assert.rejects(moves.retry(id), /index\.lock/);
      rmSync(lock);
      if (itself) await until('it was tried again', async () => !state().stuck);
      else await moves.retry(id);
      // It may have been trying by itself at that moment. VI: Có thể đúng lúc đó nó đang tự thử lại.
      await until('nothing on its way', async () => !moves.movingIn(main));
      assert.deepEqual([state().stuck, state().worktreeId, both(), moves.movingIn(main)], [undefined, main, ['changed\n|new\n', 'first\n|'], false]);
      assert.equal(git('status', '--porcelain'), ' M a.txt\n?? new.txt\n');
      // What was typed meanwhile is still there to send, and does not go by itself: the chat is not where the person meant it to be.
      // VI: Tin gõ trong lúc đó vẫn còn để gửi, và không tự đi: chat không ở nơi người dùng định.
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.deepEqual([state().queued.length, said(chats, id)], [2, []]);
      await chats.unqueue(id, state().queued[0].id, true);
      await until('both answers', async () => said(chats, id).length === 2);
   }
});

test('a file that does not fit stops the move: nothing changes and what waits stays waiting', async () => {
   const { chats, moves, main, side, two, change, both } = app();
   const id = crypto.randomUUID();
   chats.open(id, main, 'claude');
   change();
   writeFileSync(join(two, 'new.txt'), 'mine\n');
   const misfits = [{ path: 'new.txt', why: 'taken' }];
   assert.deepEqual(await moves.move(id, { to: side, keep: 'take', files: ['a.txt', 'new.txt'] }), { misfits });
   assert.deepEqual([chats.stateOf(id).worktreeId, both()], [main, ['changed\n|new\n', 'first\n|mine\n']]);
   const first = chats.message(id, 'work through a list');
   assert.deepEqual(await moves.move(id, { to: side, keep: 'take', files: ['a.txt', 'new.txt'] }), { waits: true });
   await chats.message(id, 'for the other branch');
   await allow(chats, id);
   await first;
   await until('it was tried', async () => chats.stateOf(id).stuck);
   await rests(chats, id);
   assert.deepEqual(chats.stateOf(id).stuck, { to: side, files: misfits });
   assert.deepEqual([chats.stateOf(id).worktreeId, chats.stateOf(id).queued.map(({ text }) => text)], [main, ['for the other branch']]);
   assert.deepEqual(both(), ['changed\n|new\n', 'first\n|mine\n']);
});

test('undo brings the chat and its files back; so does undoing a commit', async () => {
   const { chats, moves, main, side, git, change, both } = app();
   const id = crypto.randomUUID();
   chats.open(id, main, 'claude');
   change();
   await moves.move(id, { to: side, keep: 'take', files: ['a.txt', 'new.txt'] });
   await moves.undo(id);
   assert.deepEqual([chats.stateOf(id).worktreeId, both()], [main, ['changed\n|new\n', 'first\n|']]);
   await assert.rejects(moves.undo(id), /nothing to undo/);
   await moves.move(id, { to: side, keep: 'commit', files: ['a.txt'], message: 'My chat' });
   assert.equal(git('log', '--format=%s', 'main').trim(), 'My chat\nfirst');
   assert.deepEqual(both(), ['changed\n|new\n', 'first\n|']);
   await moves.undo(id);
   assert.equal(git('log', '--format=%s', 'main').trim(), 'first');
   assert.deepEqual([chats.stateOf(id).worktreeId, both()], [main, ['changed\n|new\n', 'first\n|']]);
});

test('an app killed halfway leaves the chat and its files together, on one side', async () => {
   const bundle = bundled;
   for (const [way, when, where] of [['move', 'before', 'main'], ['move', 'after', 'side'], ['undo', 'before', 'main'], ['undo', 'after', 'main']]) {
      const { home, two, main, side, change, both, start } = app();
      const id = crypto.randomUUID();
      change();
      const code = await new Promise((done) => execFile(process.execPath, [join(APP, 'test', 'fixtures', 'move-dies.cjs'), bundle, home, id, main, side, way, when], (error, _, words) => done(error?.code === 9 ? 9 : words)));
      assert.equal(code, 9);
      // Killed inside one write, its temporary file is there; the other name is the person's. VI: Bị tắt giữa một lần ghi thì còn file tạm; tên kia là của người dùng.
      const [half, own] = [`a.txt.${crypto.randomUUID()}.tmp`, 'a.txt.tmp'].map((file) => join(two, file));
      for (const file of [half, own]) writeFileSync(file, 'half');
      const { chats, moves } = start();
      await moves.recover();
      if (way !== 'move' || when !== 'after') assert.deepEqual([half, own].map(existsSync), [false, true], `${way} ${when}`);
      const at = chats.open(id, main, 'claude');
      const name = `${way} ${when}`;
      assert.equal(at.worktreeId, where === 'main' ? main : side, name);
      assert.deepEqual(both(), where === 'main' ? ['changed\n|new\n', 'first\n|'] : ['first\n|', 'changed\n|new\n'], name);
      if (way === 'move') assert.equal(at.records.some(({ kind, text }) => kind === 'notice' && /did not finish/.test(text)), when === 'before', name);
   }
});

test('from a worktree that is gone a chat still moves, and a session that is lost is said out loud', async () => {
   const { chats, moves, main, side, two, git } = app();
   const id = crypto.randomUUID();
   chats.open(id, side, 'claude');
   await chats.message(id, 'remember the word plum');
   await rests(chats, id);
   chats.close(id);
   chats.open(id, side, 'claude');
   // Windows deletes the folder once the agent that ended has let go of it. VI: Windows xoá được thư mục khi agent vừa kết thúc đã nhả nó ra.
   await until('the old folder is gone', async () => {
      try {
         rmSync(two, { recursive: true, force: true });
         return true;
      } catch {
         return false;
      }
   });
   git('worktree', 'prune');
   assert.deepEqual((await moves.look(id)).files, []);
   await assert.rejects(moves.move(id, { to: main, keep: 'take', files: ['a.txt'] }), /old folder is gone/);
   await moves.move(id, { to: main, keep: 'leave', files: [] });
   writeFileSync(lost, '');
   try {
      await chats.message(id, 'second');
      await until('it is said', async () => chats.recordsOf(id).some(({ kind, text }) => kind === 'notice' && /could not open its earlier session/.test(text)));
      await rests(chats, id);
   } finally {
      rmSync(lost);
   }
   await new Promise((resolve) => setTimeout(resolve, 500));
   await chats.message(id, 'third');
   await until('the answer', async () => said(chats, id).length === 2);
   // Read once it is whole: it comes in pieces. VI: Đọc khi đã đủ: câu trả lời tới từng đoạn.
   await rests(chats, id);
   assert.match(said(chats, id).at(-1), /Echo: \[Flowie: this chat now works[^]*remember the word plum[^]*third[^]*\| new /);
});

test('a chat that is held stays, and says why', async () => {
   const no = Object.assign(new Error('workers'), { vi: 'có worker', en: 'workers' });
   const { chats, moves, main, side } = app(() => no);
   const id = crypto.randomUUID();
   chats.open(id, main, 'claude');
   assert.deepEqual((await moves.look(id)).no, { vi: 'có worker', en: 'workers' });
   await assert.rejects(moves.move(id, { to: side, keep: 'leave', files: [] }), /workers/);
   assert.equal(chats.stateOf(id).worktreeId, main);
});

test('the list says which chats wrote a file, wherever they came from', async () => {
   const { chats, moves, main, side, one, change } = app();
   const [id, other] = [crypto.randomUUID(), crypto.randomUUID()];
   chats.open(id, main, 'claude');
   chats.open(other, main, 'codex');
   change();
   const tool = (name, input) => ({ kind: 'tool', id: crypto.randomUUID(), name, input, done: true });
   chats.recordsOf(id).push(tool('Edit', { file_path: join(one, 'a.txt') }), tool('Write', { file_path: join(folder, 'elsewhere.txt') }));
   chats.recordsOf(other).push(tool('Patch', { changes: [{ path: join(one, 'a.txt') }] }), tool('Bash', { command: 'touch new.txt' }));
   const { files, busy } = await moves.look(id);
   assert.equal(busy, false);
   assert.deepEqual(files.map(({ path, status, mine, others }) => [path, status, mine, others]), [['a.txt', 'M', true, [other]], ['new.txt', '?', false, []]]);
   await moves.move(id, { to: side, keep: 'take', files: ['a.txt'] });
   assert.deepEqual([...writtenBy(chats.recordsOf(id), root(side), side)], ['a.txt']);
});
