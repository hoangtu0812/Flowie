// Cancel in "Clean up merged worktrees" (DTD-2319), in the real app: it stops at once whatever git is waiting for, an idle
// chat stays open while nothing but reading was done, no worktree is left reserved, and a file being saved is still saved.
// VI: Huỷ trong "Dọn các worktree đã merge" (DTD-2319), trong app thật: dừng ngay dù git đang chờ gì, chat rảnh vẫn mở khi mới
// VI: chỉ đọc, không worktree nào kẹt ở trạng thái đang giữ chỗ, và file đang lưu vẫn được lưu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, until } from './wait.mjs';

const CHAT = '50000000-0000-4000-8000-000000002319';
const NAMES = ['done-one', 'done-two'];
const meta = {};
let work, pane, bin, folders, hold;
const daemon = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const idOf = (name) => `repo::${folders[name].replaceAll('\\', '/')}`;
const agents = async () => JSON.stringify((await daemon('sessions.processes')).roots);
const dialog = () => pane.getByRole('dialog').filter({ hasText: 'Clean up merged worktrees?' });
const step = (text) => pane.locator('[data-clean-step]').getByText(text).waitFor();
const allThere = () => assert.deepEqual(NAMES.filter((name) => existsSync(join(folders[name], 'notes.md'))), NAMES);

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-cleanup-stop-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: (repository, git) => {
         const home = dirname(repository);
         const origin = join(home, 'origin.git');
         hold = join(home, 'hold');
         folders = Object.fromEntries(NAMES.map((name) => [name, join(home, name)]));
         for (const name of ['notes.md', 'other.md']) writeFileSync(join(repository, name), 'before\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
         git('remote', 'add', 'origin', origin);
         git('push', '-q', '-u', 'origin', 'main');
         for (const name of NAMES) {
            const inside = (...args) => git('-C', folders[name], ...args);
            git('worktree', 'add', '-q', '-b', name, folders[name], 'origin/main');
            inside('commit', '-q', '--allow-empty', '-m', name);
            git('merge', '-q', '--no-ff', '-m', `Merge ${name}`, name);
            const flowieMark = `mark-${name}`;
            writeFileSync(join(inside('rev-parse', '--absolute-git-dir'), 'flowie-mark'), flowieMark);
            meta[idOf(name)] = { flowieCreatedAt: 1, createdAt: 1, flowieMark };
         }
         git('push', '-q', 'origin', 'main');
         // A fetch waits for as long as the file `hold` is there. VI: Fetch chờ chừng nào file `hold` còn đó.
         git('config', 'remote.origin.uploadpack', `while [ -e '${hold.replaceAll('\\', '/')}' ]; do sleep 0.2; done; git-upload-pack`);
      },
      seed: (profile) => {
         const file = join(profile, 'ai-workspace.json');
         const state = JSON.parse(readFileSync(file, 'utf8'));
         const worktreeId = idOf('done-one');
         const tabs = ['notes.md', 'other.md'].map((path) => ({ id: `tab-${path}`, worktreeId, contentType: 'file', path, label: path, customLabel: null, createdAt: 1 }));
         writeFileSync(file, JSON.stringify({
            ...state,
            worktreeMeta: meta,
            session: { activeWorktreeId: worktreeId, tabsByWorktree: { [worktreeId]: tabs }, activeTabByWorktree: { [worktreeId]: tabs[0].id } },
         }));
      },
   });
   ({ pane } = work);
   await work.app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      const handlers = view.ipc._invokeHandlers;
      const save = handlers.get('files:save');
      handlers.set('files:save', async (...args) => {
         await globalThis.saving;
         return save(...args);
      });
      const prune = handlers.get('worktrees:prune-merged');
      globalThis.prunes = 0;
      handlers.set('worktrees:prune-merged', (...args) => {
         globalThis.prunes += 1;
         return prune(...args);
      });
   });
});
after(async () => {
   if (hold) rmSync(hold, { force: true });
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

async function openDialog() {
   await pane.getByText('Checkout', { exact: true }).first().hover();
   await pane.getByRole('button', { name: 'Project actions' }).click();
   const clean = pane.getByRole('button', { name: /Clean up merged worktrees/ });
   await until('both worktrees offered', async () => /2/.test(await clean.textContent()));
   await clean.click();
   await dialog().waitFor();
}
const press = (name) => dialog().getByRole('button', { name, exact: true }).click();
const closed = () => dialog().waitFor({ state: 'detached', timeout: 10_000 });

test('while it only checks, Cancel closes the dialog at once and the idle chat stays open', async () => {
   await daemon('chat.open', CHAT, idOf('done-two'), 'claude', folders['done-two']);
   await daemon('chat.message', CHAT, 'hello');
   await until('the chat idle', async () => (await daemon('chat.open', CHAT, idOf('done-two'), 'claude', folders['done-two'])).status === 'idle');
   const before = await agents();
   assert.match(before, new RegExp(CHAT));

   await openDialog();
   writeFileSync(hold, '');
   await press('Delete 2 worktree(s)');
   await step('Checking 1/2…');
   await press('Cancel');
   await closed();
   assert.ok(existsSync(hold), 'git still waits');
   allThere();
   assert.equal(await agents(), before, 'the same agent runs on');
   rmSync(hold);
});

test('once a worktree is reserved, Cancel does not wait for git either, and the worktree takes a new chat', async () => {
   // Git waits again from the moment the first worktree is reserved. VI: Git lại chờ từ lúc worktree đầu được giữ chỗ.
   await work.app.evaluate(({ webContents }, hold) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      const send = view.send;
      view.send = function (channel, value, ...rest) {
         if (channel === 'app:worktrees-cleaning' && value.deleting) process.getBuiltinModule('node:fs').writeFileSync(hold, '');
         return send.call(this, channel, value, ...rest);
      };
   }, hold);
   await openDialog();
   await press('Delete 2 worktree(s)');
   await step('Deleting 1/2…');
   await press('Cancel');
   await closed();
   assert.ok(existsSync(hold), 'git still waits');
   allThere();
   for (const name of NAMES) await daemon('chat.open', randomUUID(), idOf(name), 'claude', folders[name]);
   rmSync(hold);
});

test('Cancel while a file is being saved: it is saved, the next one is not asked about, and nothing is cleaned up', async () => {
   const file = (path) => pane.locator(`[data-file="${path}"]`);
   for (const path of ['notes.md', 'other.md']) {
      await work.tab(path).click();
      await file(path).getByRole('button', { name: 'Edit', exact: true }).click();
      await file(path).getByRole('textbox').fill(`typed in ${path}\n`);
   }
   await openDialog();
   const before = await work.app.evaluate(() => {
      globalThis.saving = new Promise((done) => (globalThis.saved = done));
      return globalThis.prunes;
   });
   await press('Delete 2 worktree(s)');
   await pane.getByRole('dialog').filter({ hasText: 'Save changes to notes.md?' }).getByRole('button', { name: 'Save', exact: true }).click();
   await press('Cancel');
   await step('Stopping…');
   await work.app.evaluate(() => globalThis.saved());
   await closed();
   assert.equal(readFileSync(join(folders['done-one'], 'notes.md'), 'utf8'), 'typed in notes.md\n');
   assert.equal(await pane.getByRole('dialog').filter({ hasText: 'Save changes' }).count(), 0);
   assert.equal(await file('other.md').getByRole('textbox').inputValue(), 'typed in other.md\n');
   assert.equal(await work.app.evaluate(() => globalThis.prunes), before);
   allThere();
});
