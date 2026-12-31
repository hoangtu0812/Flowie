// The branch of a chat (DTD-2402), in the real app: its label and menu, moving with files that are not committed, the way back, the right
// column that follows or is kept, two agents in one worktree, and a worktree that is gone. Every git command from the column must act on the
// worktree it was pressed for, however fast the person goes from chat to chat.
// VI: Nhánh của chat (DTD-2402), trong app thật: nhãn và menu, chuyển cùng file chưa commit, đường quay lại, cột phải đi theo hoặc được ghim,
// VI: hai agent trong một worktree, và worktree không còn. Mọi lệnh git từ cột phải tác động đúng worktree lúc bấm, dù người dùng chuyển qua lại
// VI: giữa các chat nhanh thế nào.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { branchMenu, branchRow, contentSize, openBranches, openRight, readJson, tabRows, until } from './wait.mjs';

const [ONE, TWO, THREE] = ['one', 'two', 'three'].map((_name, index) => `50000000-0000-4000-8000-00000002402${index}`);
let work, bin, side;
const pane = () => work.pane;
// Asked again and again while the app works, so it takes no lock: else a `git status` here makes the app's own command fail now and then.
// VI: Được hỏi liên tục khi app đang làm việc nên không giữ khoá: nếu giữ, `git status` ở đây thỉnh thoảng làm lệnh của chính app bị từ chối.
const at = (folder) => (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-C', folder, ...args], { encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).trim();
const git = (...args) => at(work.repository)(...args);
const inSide = (...args) => at(side)(...args);
const sideId = () => `repo::${side.replaceAll('\\', '/')}`;
const chat = (id) => pane().locator(`[data-chat="${id}"]:visible`);
const tag = (id) => chat(id).locator('[data-branch-tag]');
const go = async (name) => {
   await tabRows(pane(), 'agent-session', name).first().getByRole('button').first().click();
};
const say = async (id, words) => {
   await chat(id).locator('[data-chat-input]').fill(words);
   await pane().keyboard.press('Enter');
};
const journal = (id) => readJson(join(work.profile, 'ai-chats', `${id}.json`));
const menu = () => pane().locator('[data-branch-menu]');
const pick = async (id, branch) => {
   await tag(id).click();
   await menu().getByRole('button', { name: new RegExp(`^${branch}\\b`) }).click();
};
const dialog = () => pane().getByRole('dialog').filter({ hasText: /^Move “/ });
const right = () => pane().locator('[data-right-sidebar]');
const where = () => right().locator('[data-where]').first();
const onBranch = (id, branch) => until(`the label ${branch}`, async () => (await tag(id).getAttribute('data-branch-tag')) === branch);
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane().waitForTimeout(500);
   await work.shot(`move-${name}`);
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-chat-move-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [[ONE, 'One'], [TWO, 'Two'], [THREE, 'Three']].map(([chatId, customLabel]) => ({ contentType: 'agent-session', launchAgent: 'claude', chatId, label: customLabel, customLabel })),
      make: async (repository, git) => {
         await writeFile(join(repository, 'a.txt'), 'first\n');
         await writeFile(join(repository, 'b.txt'), 'first\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         for (const name of ['side', 'spare']) git('worktree', 'add', '-q', '-b', name, join(repository, '..', name));
      },
      // Made by this app, so it is one of the person's own. VI: Do app này tạo, nên là của chính người dùng.
      seed: async (profile, worktreeId) => {
         const file = join(profile, 'ai-workspace.json');
         const state = JSON.parse(await readFile(file, 'utf8'));
         const made = ['side', 'spare'].map((name) => [worktreeId.replace(/checkout$/, name), { flowieCreatedAt: 1 }]);
         await writeFile(file, JSON.stringify({ ...state, worktreeMeta: Object.fromEntries(made) }));
      },
   });
   side = join(work.folder, 'side');
   pane().setDefaultTimeout(20_000);
   await contentSize(work.app, pane(), 1500, 900);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a chat with nothing left behind moves at once, its tab goes along, and undo brings it back', async () => {
   await go('One');
   await say(ONE, 'hello');
   await until('the first answer', async () => (await chat(ONE).getByText(/Echo: hello/).count()) === 1);
   await onBranch(ONE, 'main');
   await tag(ONE).click();
   assert.match(await menu().innerText(), /The main folder[^]*Move this chat to[^]*here now[^]*side[^]*A new branch/);
   await shot('menu');
   // The same press closes it. VI: Bấm lại thì đóng.
   await tag(ONE).click();
   await menu().waitFor({ state: 'detached' });
   await pick(ONE, 'side');
   await onBranch(ONE, 'side');
   assert.equal(await dialog().count(), 0);
   await chat(ONE).locator('[data-note="moved"]', { hasText: 'main → side' }).waitFor();
   await until('the journal', async () => (await journal(ONE)).worktreeId === sideId());
   const notice = pane().locator('[data-moved-notice]');
   assert.match(await notice.innerText(), /“One” now works on side/);
   await shot('moved');
   await notice.getByRole('button', { name: 'Undo' }).click();
   await onBranch(ONE, 'main');
   await until('no notice', async () => !(await notice.count()));
});

// An app updated while agents or terminals run keeps the daemon of the version before, which knows no `chat.move*`. The calls are renamed on
// their way out, so it is the daemon itself that answers it does not know them.
// VI: App cập nhật khi agent hoặc terminal đang chạy thì giữ daemon của bản trước, vốn không có `chat.move*`. Lời gọi được đổi tên trên đường
// VI: gửi đi, nên chính daemon trả lời là nó không biết.
const olderDaemon = (older) =>
   work.app.evaluate((_electron, older) => {
      const { Socket } = process.getBuiltinModule('net');
      if (!older) return void delete Socket.prototype.write;
      const { write } = Socket.prototype;
      Socket.prototype.write = function (data, ...rest) {
         return write.call(this, typeof data === 'string' ? data.replace('"method":"chat.move', '"method":"none.move') : data, ...rest);
      };
   }, older);

test('with the session daemon of the version before, the menu says why no chat can move, and nothing is made or moved', async () => {
   const why = /^Flowie cannot move a chat to another branch yet: agents or terminals of the previous version still run\. Quit Flowie once they have ended/;
   const before = git('for-each-ref', '--format=%(refname) %(objectname)');
   const problem = pane().locator('[data-problem]');
   const side = () => menu().getByRole('button', { name: /^side\b/ });
   const own = () => menu().getByRole('button', { name: 'Move', exact: true });
   try {
      await olderDaemon(true);
      await tag(ONE).click();
      await menu().getByRole('status').filter({ hasText: why }).waitFor();
      assert.deepEqual([await side().isDisabled(), await own().isDisabled()], [true, true]);
      assert.equal(await menu().getByRole('button', { name: 'New terminal here' }).isEnabled(), true);
      await shot('older-daemon');
      await tag(ONE).click();
      // Pressed in a menu that could still move when it opened: no branch is made for a move that cannot be. VI: Bấm trong menu mà lúc mở còn chuyển được: không tạo nhánh cho lần chuyển không làm được.
      for (const press of [side, own]) {
         await olderDaemon(false);
         await tag(ONE).click();
         await until('a choice', () => press().isEnabled());
         await olderDaemon(true);
         await press().click();
         await problem.filter({ hasText: why }).waitFor();
         assert.equal(await dialog().count(), 0);
         await problem.getByRole('button', { name: 'Close' }).click();
         await problem.waitFor({ state: 'detached' });
      }
      assert.equal(git('for-each-ref', '--format=%(refname) %(objectname)'), before);
      assert.equal(await tag(ONE).getAttribute('data-branch-tag'), 'main');
      await say(ONE, 'still here');
      await chat(ONE).getByText(/Echo: still here/).first().waitFor();
   } finally {
      await olderDaemon(false);
   }
});

test('files not committed: leave out what does not fit, then bring the rest', async () => {
   await writeFile(join(work.repository, 'a.txt'), 'mine\n');
   await writeFile(join(work.repository, 'b.txt'), 'mine too\n');
   await writeFile(join(side, 'b.txt'), 'theirs\n');
   await pick(ONE, 'side');
   await dialog().getByRole('radio', { name: /^Leave them all on main/ }).waitFor();
   // Flowie does not know whose they are, so nothing is chosen for the person. VI: Flowie không biết của ai nên không chọn sẵn gì.
   assert.equal(await dialog().getByRole('radio', { name: /^Leave them all/ }).getAttribute('aria-checked'), 'true');
   await dialog().getByRole('radio', { name: /^Bring the chosen files/ }).click();
   const move = dialog().getByRole('button', { name: 'Move', exact: true });
   assert.equal(await move.isDisabled(), true, 'nothing chosen yet');
   for (const file of ['a.txt', 'b.txt']) await dialog().getByRole('checkbox', { name: new RegExp(`^${file}`) }).click();
   await shot('dialog');
   await move.click();
   await dialog().getByRole('alert').waitFor();
   assert.match(await dialog().getByRole('alert').innerText(), /nothing has changed[^]*b\.txt/);
   assert.deepEqual([git('status', '--porcelain'), inSide('status', '--porcelain')], ['M a.txt\n M b.txt', 'M b.txt']);
   await shot('misfit');
   await dialog().getByRole('button', { name: 'Leave that file here' }).click();
   await move.click();
   await onBranch(ONE, 'side');
   assert.deepEqual([git('status', '--porcelain'), inSide('status', '--porcelain')], ['M b.txt', 'M a.txt\n M b.txt']);
   assert.equal(await readFile(join(side, 'b.txt'), 'utf8'), 'theirs\n');
   await chat(ONE).locator('[data-note="moved"]', { hasText: 'brought 1 file' }).waitFor();
});

test('the right column follows the chat in front, or stays where it is kept', async () => {
   await openRight(pane());
   await go('One');
   await until('at side', async () => (await where().getAttribute('data-where')) === sideId());
   await go('Two');
   await until('at main', async () => (await where().getAttribute('data-where')) === work.worktreeId);
   assert.match(await right().locator('[data-column-where]').innerText(), /main\s+Follows\s+Two/);
   await right().getByRole('button', { name: 'Keep this branch' }).click();
   await go('One');
   await until('the chat in front', async () => (await pane().locator('[data-tile][data-front]:visible').locator(`[data-chat="${ONE}"]`).count()) === 1);
   assert.equal(await where().getAttribute('data-where'), work.worktreeId);
   await shot('kept');
   await right().getByRole('button', { name: 'Unpin, follow the tile in front' }).click();
   await until('at side again', async () => (await where().getAttribute('data-where')) === sideId());
});

test('commit, discard, push and delete act on the worktree they were pressed for while the person goes from chat to chat', async () => {
   pane().on('dialog', (question) => void question.accept());
   const remote = join(work.folder, 'remote.git');
   execFileSync('git', ['init', '-q', '--bare', remote]);
   git('remote', 'add', 'origin', remote);
   const message = right().locator('textarea');
   const button = (name) => right().getByRole('button', { name });
   const settled = (id, file) => until(`the column with ${file}`, async () => (await where().getAttribute('data-where')) === id && (await right().getByText(file, { exact: true }).count()) === 1);
   // A commit of `side`, with the chat of `main` in front before it is over. VI: Commit ở `side`, chat của `main` lên trước khi nó xong.
   await settled(sideId(), 'a.txt');
   await message.fill('On side');
   await button('Commit all to side').click();
   await go('Two');
   await go('One');
   await go('Two');
   await until('the commit', async () => inSide('log', '-1', '--format=%s') === 'On side');
   assert.equal(git('log', '-1', '--format=%s'), 'first');
   assert.equal(git('status', '--porcelain'), 'M b.txt');
   // Discard in `main`, with the other in front. VI: Bỏ thay đổi ở `main`, chat kia lên trước.
   await writeFile(join(side, 'b.txt'), 'kept\n');
   await settled(work.worktreeId, 'b.txt');
   await right().getByText('b.txt', { exact: true }).hover();
   await right().getByRole('button', { name: /^Changes/ }).hover();
   await button('Discard all').click();
   await go('One');
   await until('discarded', async () => {
      if (await pane().locator('[data-problem]').count()) assert.fail(await pane().locator('[data-problem]').innerText());
      return git('status', '--porcelain') === '';
   });
   assert.equal(await readFile(join(side, 'b.txt'), 'utf8'), 'kept\n');
   // Push from `side`. VI: Đẩy từ `side`.
   await settled(sideId(), 'b.txt');
   await button('Publish branch side').click();
   await go('Two');
   const pushed = () => execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], { cwd: remote, encoding: 'utf8' }).trim();
   await until('the push', async () => !!pushed());
   assert.equal(pushed(), 'side');
   // The one deleted is the one chosen, whatever chat is in front. VI: Worktree bị xoá là cái đã chọn, dù chat nào đang ở trước.
   await go('One');
   await openBranches(pane(), 'Checkout');
   await branchMenu(pane(), 'spare');
   await pane().getByRole('button', { name: 'Delete worktree…' }).click();
   await pane().getByRole('dialog').filter({ hasText: 'Delete worktree?' }).getByRole('button', { name: 'Delete', exact: true }).click();
   await until('spare is gone', () => !existsSync(join(work.folder, 'spare')));
   await until('it left the list', async () => (await branchRow(pane(), 'spare').count()) === 0);
   await pane().getByRole('button', { name: 'Done' }).click();
   assert.equal(git('worktree', 'list').split('\n').length, 2);
   assert.equal(await readFile(join(side, 'b.txt'), 'utf8'), 'kept\n');
   inSide('checkout', '--', 'b.txt');
});

test('a chat at work moves when its turn ends, and can be told not to', async () => {
   await go('Two');
   await say(TWO, 'write the notes and go on');
   await chat(TWO).getByRole('button', { name: /^Allow/ }).first().waitFor();
   await pick(TWO, 'side');
   assert.equal(await dialog().getByRole('radio', { name: /^Move when this turn ends/ }).getAttribute('aria-checked'), 'true');
   await dialog().getByRole('button', { name: 'Move when done' }).click();
   await until('it says where to', async () => /→ side/.test(await tag(TWO).innerText()));
   await shot('waits');
   // With all that in its bar a narrow tile still says where to, and can be closed. VI: Thanh có đủ thứ đó mà ô hẹp vẫn nói sẽ đi đâu và vẫn đóng được.
   const tile = pane().locator('[data-tile][data-front]').filter({ has: chat(TWO) });
   const cramped = [];
   for (const width of [320, 361, 399, 401, 459, 461, 599, 601, 640]) {
      await tile.evaluate((node, width) => {
         node.dataset.was ??= node.style.width;
         node.style.width = `${width}px`;
      }, width);
      await until(`the buttons at ${width} px`, async () => {
         await tile.hover({ position: { x: 60, y: 23 } });
         return tile.evaluate((node) => node.matches('[data-pointed]'));
      });
      cramped.push(...(await tile.evaluate((node, width) => {
         const { right } = node.getBoundingClientRect();
         const close = [...node.querySelectorAll('[data-tile-buttons] button')].at(-1).getBoundingClientRect();
         const words = [...node.querySelectorAll('[data-branch-tag] .truncate')].at(-1);
         return [close.right > right && `${width}: close is outside`, words.scrollWidth > words.clientWidth && `${width}: ${words.innerText} is cut`].filter(Boolean);
      }, width)));
   }
   await tile.evaluate((node) => (node.style.width = node.dataset.was));
   assert.deepEqual(cramped, []);
   await tag(TWO).click();
   await menu().getByRole('button', { name: 'Do not move to side' }).click();
   await until('it stays', async () => !/→/.test(await tag(TWO).innerText()));
});

test('two agents at work in one worktree are told, and one goes to a branch of its own', async () => {
   // The column would lie over the chat. VI: Cột phải sẽ nằm đè lên chat.
   await right().getByRole('button', { name: /^Hide right sidebar/ }).click();
   await go('Three');
   await say(THREE, 'write the notes and go on');
   await chat(THREE).getByRole('button', { name: /^Allow/ }).first().waitFor();
   const strip = chat(THREE).locator('[data-chat-strip]');
   await strip.getByText(/is also at work on main/).waitFor();
   await shot('beside');
   // Both have changed one file: each is told, also the one that wrote first. VI: Cả hai đã sửa chung một file: bên nào cũng được báo, kể cả bên ghi trước.
   for (const id of [THREE, TWO]) {
      await chat(id).getByRole('button', { name: /^Allow$/ }).click();
      await chat(id).getByText('Done writing.').waitFor();
   }
   for (const id of [THREE, TWO]) await chat(id).locator('[data-chat-strip]').getByText('Both agents changed notes.md.').waitFor();
   await shot('both');
   await strip.getByRole('button', { name: 'Move this chat to its own branch' }).click();
   await dialog().getByRole('radio', { name: /^Stop this turn and move now/ }).click();
   await dialog().getByRole('button', { name: 'Move', exact: true }).click();
   await until('on a branch of its own', async () => !['main', 'side'].includes(await tag(THREE).getAttribute('data-branch-tag')));
   const branch = await tag(THREE).getAttribute('data-branch-tag');
   assert.ok(git('branch', '--format=%(refname:short)').split(/\r?\n/).includes(branch), branch);
   assert.equal(git('branch', '--show-current'), 'main');
   await strip.waitFor({ state: 'detached' });
});

test('after a restart the tabs are where their chats are, and one whose worktree is gone goes on in another', async () => {
   // Moved while no window was open: the saved tab still names the old place. VI: Chuyển lúc không cửa sổ nào mở: tab đã lưu vẫn ghi chỗ cũ.
   await work.reopen(async () => {
      const file = join(work.profile, 'ai-workspace.json');
      const state = await readJson(file);
      const { tabsByWorktree } = state.session;
      const mine = tabsByWorktree[sideId()].filter(({ chatId }) => chatId === ONE);
      tabsByWorktree[sideId()] = tabsByWorktree[sideId()].filter(({ chatId }) => chatId !== ONE);
      tabsByWorktree[work.worktreeId].push(...mine.map((tab) => ({ ...tab, worktreeId: work.worktreeId })));
      await writeFile(file, JSON.stringify(state));
   });
   pane().setDefaultTimeout(20_000);
   await go('One');
   await onBranch(ONE, 'side');
   await chat(ONE).getByText(/Echo: hello/).first().waitFor();
   // Its folder goes, outside Flowie. VI: Thư mục của nó mất, từ bên ngoài Flowie.
   await work.reopen(async () => {
      git('worktree', 'remove', '--force', side);
      assert.equal(existsSync(side), false);
   });
   pane().setDefaultTimeout(20_000);
   await go('One');
   const strip = chat(ONE).locator('[data-chat-strip]');
   await strip.getByText('The worktree of this chat is gone.').waitFor();
   await chat(ONE).getByText(/Echo: hello/).first().waitFor();
   await openRight(pane());
   await right().getByText('This worktree is gone').waitFor();
   await shot('gone');
   await strip.getByRole('button', { name: 'Bring the branch back' }).waitFor();
   await strip.getByRole('button', { name: 'Go on in main' }).click();
   await onBranch(ONE, 'main');
   await say(ONE, 'again');
   await until('it goes on', async () => (await chat(ONE).getByText(/Echo: .*again[^]*resumed/).count()) >= 1);
});

test('a terminal stays in its folder: a branch pressed in its menu opens a new terminal there, and so does the right column where it is kept', async () => {
   const terminals = () => pane().locator('[data-tile][data-tab-kind="terminal"]:visible');
   const labels = () => terminals().locator('[data-branch-tag]').evaluateAll((all) => all.map((one) => one.dataset.branchTag).sort());
   await right().getByRole('button', { name: /^Hide right sidebar/ }).click();
   await tag(ONE).click();
   await menu().getByRole('button', { name: 'New terminal here' }).click();
   await until('a terminal on main', async () => (await labels()).join() === 'main');
   // Beside three chats the tile is too narrow for the label. VI: Cạnh ba chat thì ô quá hẹp nên không có nhãn.
   const first = await terminals().elementHandle();
   const width = await first.evaluate((node) => node.style.width);
   await first.evaluate((node) => (node.style.width = '520px'));
   await terminals().locator('[data-branch-tag]').click();
   await menu().getByText('A terminal stays in the folder it began in. Open a new one on').waitFor();
   await shot('terminal-menu');
   await menu().getByRole('button', { name: /^three\b/ }).click();
   await first.evaluate((node, width) => (node.style.width = width), width);
   await until('a second one on three', async () => (await labels()).join() === 'main,three');
   await until('its folder', async () => /[\\/]three$/.test((await pane().locator('[data-tile][data-front]:visible [data-head-folder]').getAttribute('title')) ?? ''));
   await openRight(pane());
   assert.equal(await where().innerText(), 'three');
   await shot('terminal-new');
   // Kept at a branch, the column opens a terminal there, whatever tile is in front. VI: Cột đang ghim ở một nhánh thì mở terminal ở nhánh đó, dù ô nào đang ở trước.
   await right().getByRole('button', { name: 'Keep this branch' }).click();
   await go('One');
   await until('the chat in front', async () => (await pane().locator('[data-tile][data-front]:visible').locator(`[data-chat="${ONE}"]`).count()) === 1);
   await right().getByRole('button', { name: 'New terminal on three' }).click();
   await until('one more on three', async () => (await tabRows(pane(), 'terminal').count()) === 3 && /[\\/]three$/.test((await pane().locator('[data-tile][data-front]:visible [data-head-folder]').getAttribute('title').catch(() => '')) ?? ''));
});

test('a new branch asked for during a turn has what the turn still committed', async () => {
   await go('Two');
   await onBranch(TWO, 'main');
   await say(TWO, 'write the notes');
   await chat(TWO).getByRole('button', { name: /^Allow/ }).first().waitFor();
   await tag(TWO).click();
   await menu().getByRole('textbox', { name: 'Name of the new branch' }).fill('grown');
   await menu().getByRole('button', { name: 'Move', exact: true }).click();
   await dialog().getByRole('button', { name: 'Move when done' }).click();
   await until('it says where to', async () => /→ grown/.test(await tag(TWO).innerText()));
   git('commit', '-q', '--allow-empty', '-m', 'During the turn');
   await chat(TWO).getByRole('button', { name: /^Allow$/ }).click();
   await onBranch(TWO, 'grown');
   assert.equal(git('log', '-1', '--format=%s', 'grown'), 'During the turn');
});
