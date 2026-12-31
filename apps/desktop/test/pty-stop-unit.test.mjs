// Stopping a worktree's terminals before it is removed (DTD-1792), with stand-ins for the terminal processes:
// an empty worktree id touches no terminal, only the named worktree's terminals are stopped, a shell that exits
// by itself is waited for, and a terminal process that never exits makes the stop fail within its bound and
// stays listed instead of hanging. Also which agent a command Flowie types is for.
// VI: Dừng terminal của worktree trước khi xoá (DTD-1792), với bản giả của tiến trình terminal: id worktree rỗng không đụng
// VI: tới terminal nào, chỉ terminal của worktree được nêu bị dừng, shell tự thoát thì được chờ, và tiến trình terminal
// VI: không bao giờ thoát làm việc dừng thất bại trong giới hạn của nó và vẫn được liệt kê thay vì treo. Và lệnh Flowie gõ là cho agent nào.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let Ptys;

before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-pty-stop-')));
   const electron = join(folder, 'electron.mjs');
   await writeFile(electron, "export const utilityProcess = { fork: () => globalThis.forked() };\n");
   const file = join(folder, 'pty.mjs');
   await build({
      entryPoints: ['src/ai/pty.ts'],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: file,
      logLevel: 'silent',
      alias: { electron },
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const __dirname = import.meta.dirname;" },
   });
   // Short bounds, so the never-exiting terminal fails quickly. VI: Giới hạn ngắn, để terminal không chịu thoát thất bại nhanh.
   process.env.FLOWIE_TERMINAL_STOP_MS = '150';
   ({ Ptys } = await import(pathToFileURL(file).href));
});
after(() => rm(folder, { recursive: true, force: true }));

// A terminal process: `{ end: true }` ends its shell and it exits when `exits.end`; `kill` makes it exit when
// `exits.kill`. Everything it is asked is recorded. VI: Tiến trình terminal giả: `{ end: true }` kết thúc shell và nó
// VI: thoát khi `exits.end`; `kill` làm nó thoát khi `exits.kill`. Mọi yêu cầu đều được ghi lại.
class Terminal extends EventEmitter {
   constructor(exits) {
      super();
      this.exits = exits;
      this.asked = [];
   }
   postMessage(message) {
      this.asked.push(message?.end ? 'end' : typeof message === 'number' ? message : 'message');
      if (message?.end && this.exits.end) setTimeout(() => this.emit('exit', 0), 10);
   }
   kill() {
      this.asked.push('kill');
      if (this.exits.kill) setTimeout(() => this.emit('exit', 0), 10);
      return !!this.exits.kill;
   }
}

function terminals(entries) {
   const ptys = new Ptys(() => {}, () => {});
   for (const [id, worktreeId, process] of entries) {
      ptys.all.set(id, { id, worktreeId, paneKey: id, process, replay: [], size: 0, alive: true, sent: 0, acked: 0 });
   }
   return ptys;
}

test('an empty worktree id stops no terminal; a worktree id stops only its own, waiting for the shell to exit', async () => {
   const a = new Terminal({ end: true });
   const b = new Terminal({ end: true });
   const ptys = terminals([['pa', 'r::/a', a], ['pb', 'r::/b', b]]);
   await assert.rejects(ptys.killWorktree(''), /no such worktree/);
   await assert.rejects(ptys.killWorktree(undefined), /no such worktree/);
   assert.deepEqual([a.asked, b.asked], [[], []]);
   await ptys.killWorktree('r::/a');
   assert.deepEqual(a.asked, ['end']);
   assert.deepEqual(b.asked, []);
   assert.deepEqual(ptys.running().map(({ id }) => id), ['pb']);
});

// Codex is told to ask the person only where Flowie opens it (daemon.ts), so each command must come with the right agent.
// VI: Codex chỉ được yêu cầu hỏi người dùng khi chính Flowie mở nó (daemon.ts), nên mỗi lệnh phải đi cùng đúng agent.
test('a command Flowie types is known by the agent it opens, and one the person runs by none', async (t) => {
   const history = join(folder, 'history');
   await mkdir(history);
   const id = '01a2cbaf-6eb2-7bb0-9bc2-f0f7aa61ee84';
   await writeFile(join(history, `${id}.json`), JSON.stringify({ ptyId: id, worktreeId: 'w', paneKey: 'p', agent: 'codex', sessionId: 'the-session', replay: 'before', savedAt: 1 }));
   const typed = [];
   globalThis.forked = () => new Terminal({});
   t.after(() => delete globalThis.forked);
   const watch = { resume: (agent, session) => `${agent} resume ${session}`, prepare: (command, agent) => (typed.push([command, agent]), command) };
   const ptys = new Ptys(() => {}, () => {}, () => true, () => ({}), watch, history);
   const open = (more) => ptys.spawn({ worktreeId: 'w', paneKey: 'p', cwd: folder, cols: 80, rows: 24, ...more });
   await open({ command: 'codex', agent: 'codex' });
   await open({ command: 'codex' });
   // The tab was opened for Claude Code; Codex ran in it last. VI: Tab được mở cho Claude Code; Codex là agent chạy sau cùng trong đó.
   await open({ ptyId: id, agent: 'claude' });
   assert.deepEqual(typed, [['codex', 'codex'], ['codex', undefined], ['codex resume the-session', 'codex']]);
});

test('a screen that comes back lets a terminal go on that waited for the screen before, and reading twice adds nothing', async () => {
   const flood = new Terminal({});
   const ptys = terminals([['pf', 'r::/f', flood]]);
   const pty = ptys.all.get('pf');
   Object.assign(pty, { replay: [{ text: 'words', cols: 80, rows: 24 }], sent: 250_000, acked: 20_000 });
   const { replay, sent, reattached } = await ptys.spawn({ ptyId: 'pf', worktreeId: 'r::/f' });
   assert.deepEqual([replay, sent, reattached], ['words', 250_000, true]);
   assert.deepEqual(flood.asked, [230_000]);
   // The screen before had some of it on the way still. VI: Màn hình trước vẫn còn một phần đang trên đường.
   ptys.read('pf', 5_000);
   await ptys.spawn({ ptyId: 'pf', worktreeId: 'r::/f' });
   assert.deepEqual([flood.asked, pty.sent - pty.acked], [[230_000], 0]);
});

test('the wait for a shell to exit leaves no timer behind', async () => {
   const timers = () => process.getActiveResourcesInfo().filter((one) => one === 'Timeout').length;
   const before = timers();
   await terminals([['pt', 'r::/t', new Terminal({ end: true })]]).killWorktree('r::/t');
   assert.equal(timers(), before);
});

test('a terminal that never exits makes the stop fail within its bound and stays listed, never hanging', async () => {
   const stuck = new Terminal({});
   const ptys = terminals([['ps', 'r::/s', stuck]]);
   const started = Date.now();
   await assert.rejects(ptys.killWorktree('r::/s'), /did not stop/);
   assert.ok(Date.now() - started < 2000, 'the stop waited too long');
   assert.deepEqual(stuck.asked, ['end', 'kill']);
   assert.equal(stuck.listenerCount('exit'), 0);
   assert.deepEqual(ptys.running('r::/s').map(({ id }) => id), ['ps']);
   // A shell that ignores the request but whose process goes when stopped is fine.
   // VI: Shell bỏ qua yêu cầu nhưng tiến trình của nó mất khi bị dừng thì vẫn ổn.
   const late = new Terminal({ kill: true });
   const other = terminals([['pl', 'r::/l', late]]);
   await other.killWorktree('r::/l');
   assert.deepEqual(late.asked, ['end', 'kill']);
   assert.deepEqual(other.running(), []);
});

test('a saved terminal can be read when its folder is gone, each time, and no shell starts there', async () => {
   const [ptyId, history] = ['60000000-0000-4000-8000-000000002400', join(folder, 'state', 'terminals')];
   await mkdir(history, { recursive: true });
   await writeFile(join(history, `${ptyId}.json`), JSON.stringify({ ptyId, worktreeId: 'r::/gone', paneKey: 'p', replay: 'what it said', savedAt: Date.now() }));
   const ptys = new Ptys(() => {}, () => {}, () => true, () => ({}), {}, history);
   const open = (more) => ptys.spawn({ ptyId, worktreeId: 'r::/gone', paneKey: 'p', cwd: join(folder, 'gone'), cols: 80, rows: 24, ...more });
   for (let turn = 0; turn < 2; turn++) {
      const { id, replay, reattached } = await open();
      assert.deepEqual([id, replay.startsWith('what it said'), /cannot be found/.test(replay), reattached], [ptyId, true, true, false]);
   }
   assert.deepEqual(ptys.running(), []);
   await assert.rejects(open({ worktreeId: 'r::/other' }), /cannot be found/);
   await assert.rejects(open({ ptyId: undefined }), /cannot be found/);
   await assert.rejects(open({ cwd: folder }), ({ message }) => !/cannot be found/.test(message), 'with its folder there a shell is asked for');
});
