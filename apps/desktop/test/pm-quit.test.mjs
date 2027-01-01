// What becomes of a job of the PM when its window goes (DTD-2473), in the real app with played agents: with the window only closed it goes on to its next
// step; after "Quit, keep them running" it ends the step it is at and stops there until Flowie is open again, and the quit dialog says so.
// VI: Việc của PM ra sao khi cửa sổ mất (DTD-2473), trong app thật với agent đóng giả: chỉ đóng cửa sổ thì nó sang bước sau; sau "Thoát, phiên vẫn chạy" nó làm
// VI: nốt bước đang chạy rồi dừng ở đó tới khi Flowie mở lại, và hộp thoát nói đúng như vậy.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, daemonInfo, until } from './wait.mjs';

let work, bin, wish, hold;
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const room = async () => (await call('pm.rooms')).find(({ pm }) => pm.chatId);
const stepsOf = async (title) => Object.fromEntries((await room()).jobs.find(({ task }) => task.title === title)?.steps.map(({ id, state }) => [id, state]) ?? []);
const gone = (pid) => {
   try {
      return !process.kill(pid, 0);
   } catch {
      return true;
   }
};
// Its first bot is at work and is held there. VI: Bot đầu tiên của nó đang làm và được giữ ở đó.
const begin = async (title) => {
   await writeFile(hold, '');
   await writeFile(wish, `flowie plan propose --task "${title}" --goal "${title}" --do "Do it" --flow "Đường ngắn" --brief "c1: Write" --brief "rc: Read" --brief "dep: Open the pull request"`);
   await call('pm.send', work.worktreeId, `làm ${title}`, []);
   const { id, rev, hash } = await until('its plan', async () => (await room()).plans.find(({ task }) => task.title === title), 60_000);
   await writeFile(wish, '');
   await call('pm.agree', work.worktreeId, { id, rev, hash }, 'alone');
   await until('its first step', async () => (await stepsOf(title)).c1 === 'run', 60_000);
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-quit-'));
   [wish, hold] = ['wish', 'hold'].map((name) => join(bin, name));
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_FLOW_HOLD: hold, FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   await call('pm.open', work.worktreeId);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('with the window closed a job goes on to its next step', async () => {
   await begin('One');
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
   await until('the window is away', () => work.app.evaluate(({ BaseWindow }) => !BaseWindow.getAllWindows().some((window) => window.isVisible())));
   await rm(hold);
   await until('its review is over', async () => (await stepsOf('One')).rc === 'done', 60_000);
});

test('the quit dialog says that a job stops after its step, and it does, until Flowie is open again', async () => {
   await begin('Two');
   await work.app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = (asked) => ((globalThis.quitAsked = asked), 2)));
   await work.app.evaluate(({ app }) => void setTimeout(() => app.quit()));
   const { detail } = await until('the dialog', () => work.app.evaluate(() => globalThis.quitAsked));
   assert.match(detail, /finish the step they are at, then the job stops, and the computer may go to sleep/);
   assert.match(detail, /bot làm nốt bước đang chạy rồi việc dừng lại, và máy có thể ngủ/);
   const { pid } = await daemonInfo(work.profile);
   await work.reopen(async () => {
      await rm(hold);
      // With the step over and no window, nothing is left to run. VI: Bước đã xong và không có cửa sổ thì không còn gì để chạy.
      await until('the daemon ends', () => gone(pid), 60_000);
   });
   assert.equal((await until('the job is read again', async () => (await stepsOf('Two')).c1 && stepsOf('Two'))).c1, 'done', 'the bot ended its step');
   await until('the job goes on', async () => (await stepsOf('Two')).rc === 'done', 60_000);
});
