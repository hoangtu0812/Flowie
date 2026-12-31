// "Run the flow for …" written in a chat that is in no Git project (DTD-2357): a card in the chat asks which project, refuses a folder no
// flow can run in, and the project chosen or added there is where a new chat like this one leads the run.
// VI: Viết "chạy quy trình cho …" trong một chat không nằm trong dự án Git nào (DTD-2357): thẻ trong chat hỏi dự án, từ chối thư mục mà quy trình
// VI: không chạy được, và dự án được chọn hay thêm ở đó là nơi một chat mới giống chat này dẫn lần chạy.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { freePort } from './free-port.mjs';
import { P, phone as pair } from './phone.mjs';
import { callDaemon, tabRows, until } from './wait.mjs';

let work, bin, hold, log, wish, phone;
const [inFolder, onDesk] = [randomUUID(), randomUUID()];
const chat = (id) => work.pane.locator(`[data-chat="${id}"]`);
const card = (id) => chat(id).locator('[data-approval]');
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const runs = () => call('flow.runs');
const repos = async () => JSON.parse(await readFile(join(work.profile, 'ai-workspace.json'), 'utf8')).repos;
const ran = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line.startsWith('ran ')).map((line) => JSON.parse(line.slice(4)));
let done = 0;
const write = async (id, words, command) => {
   await writeFile(wish, command);
   await chat(id).locator('[data-chat-input]').fill(words);
   await chat(id).locator('[data-chat-input]').press('Enter');
   done += 1;
};
const answered = async () => (await until('the command came back', async () => ((await ran()).length >= done ? ran() : undefined))).at(-1);
// What the system's own folder window answers next; undefined is Cancel. VI: Cửa sổ chọn thư mục của hệ thống sẽ trả lời gì; undefined là bấm Huỷ.
const folderWindow = (path) => work.app.evaluate(({ dialog }, path) => void (dialog.showOpenDialog = async () => ({ canceled: !path, filePaths: path ? [path] : [] })), path);
const shots = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'vi'], ['dark', 'vi'], ['light', 'en'], ['dark', 'en']]) {
      await work.theme(scheme, lang);
      await work.pane.waitForTimeout(600);
      await work.shot(`flow-place-${name}-${scheme}-${lang}`);
   }
   await work.theme('light');
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-flow-place-'));
   [hold, log, wish] = ['hold', 'claude.log', 'wish'].map((name) => join(bin, name));
   await writeFile(hold, '');
   const port = await freePort();
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_HOLD: hold, FAKE_FLOW_LOG: join(bin, 'lead.log'), FAKE_FLOW_ASK: wish, FAKE_CLAUDE_LOG: log, FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_MOBILE_PORT: String(port) },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
      // One chat in a plain folder, one on the shared desk; the repository is on the disk and not in the app.
      // VI: Một chat trong thư mục thường, một chat ở bàn chung; repository nằm trên đĩa mà chưa có trong app.
      seed: async (profile) => {
         const notes = join(profile, '..', 'notes');
         await mkdir(notes);
         const path = notes.replaceAll('\\', '/');
         const place = `notes::${path}`;
         const tab = (id, worktreeId, chatId, label) => ({ id, worktreeId, contentType: 'agent-session', chatId, launchAgent: 'claude', label, customLabel: null, createdAt: 1 });
         const file = join(profile, 'ai-workspace.json');
         const state = JSON.parse(await readFile(file, 'utf8'));
         state.repos = [{ id: 'notes', path, displayName: 'notes', badgeColor: '#3b82f6', addedAt: 1, kind: 'folder' }];
         state.session = { activeWorktreeId: place, tabsByWorktree: { [place]: [tab('t1', place, inFolder, 'Notes')], desk: [tab('t2', 'desk', onDesk, 'Desk chat')] }, activeTabByWorktree: { [place]: 't1', desk: 't2' } };
         await writeFile(file, JSON.stringify(state));
      },
   });
   work.pane.setDefaultTimeout(20_000);
   await call('mobile.enable', true);
   phone = await pair(port, P.decodeOffer((await call('mobile.offer')).url));
});
after(async () => {
   phone?.socket.close();
   await rm(hold, { force: true }).catch(() => {});
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('the card asks for the project, refuses a plain folder, and the one added there runs at once under a new chat', async () => {
   await chat(inFolder).locator('[data-chat-input]').waitFor();
   await until('the chat is open', () => call('chat.configure', inFolder, { permissionMode: 'acceptEdits' }).then(() => true, () => false));
   await write(inFolder, 'chạy quy trình cho việc sửa lỗi làm tròn thuế', 'flowie run start --task "sửa lỗi làm tròn thuế"');
   await card(inFolder).getByText('this chat is in none').waitFor();
   assert.deepEqual(await card(inFolder).locator('dt').allInnerTexts(), ['Task', 'Flow']);
   assert.equal(await card(inFolder).getByRole('button', { name: 'Run', exact: true }).count(), 0, 'there is nothing to say yes to without a project');
   const add = card(inFolder).getByRole('button', { name: 'Add a project from this computer…' });
   await folderWindow();
   await add.click();
   await until('the choice over', () => add.isEnabled());
   const plain = join(work.folder, 'plain-papers');
   await mkdir(plain);
   await folderWindow(plain);
   await add.click();
   await card(inFolder).getByRole('alert').getByText('plain-papers is not a Git project').waitFor();
   await shots('refused');
   assert.deepEqual([await runs(), (await repos()).length], [[], 1]);
   await folderWindow(work.repository);
   await add.click();
   const { failed, content } = await answered();
   assert.ok(!failed && /in the project the user chose\. A new chat there leads it, not this one/.test(content), content);
   const [run, ...others] = await runs();
   const added = (await repos()).find(({ displayName }) => displayName === 'checkout');
   assert.deepEqual([others, run.task], [[], { title: 'sửa lỗi làm tròn thuế' }]);
   assert.notEqual(run.lead, inFolder);
   assert.ok(run.worktreeId.startsWith(`${added.id}::`) && run.worktreeId !== `${added.id}::${added.path}`, `in a worktree of its own: ${run.worktreeId}`);
   assert.ok(run.desk.startsWith('notes::'), run.desk);
   // The new chat may do what this one may, and no more. VI: Chat mới được làm đúng những gì chat này được làm, không hơn.
   const mode = await until('the new chat is saved', () => readFile(join(work.profile, 'ai-chats', `${run.lead}.json`), 'utf8').then((text) => JSON.parse(text).permissionMode, () => undefined));
   assert.equal(mode, 'acceptEdits');
   const room = work.pane.locator('[data-flow]:visible');
   await room.getByRole('button', { name: 'Stop sửa lỗi làm tròn thuế' }).waitFor();
   await shots('room');
});

test('from the shared desk the projects of the app are offered; no is no, and a press on one begins the run there', async () => {
   await work.pane.locator('[data-desk-tab]').click();
   if (!(await chat(onDesk).isVisible())) await tabRows(work.pane, 'agent-session').getByText('Desk chat').first().click();
   await write(onDesk, 'chạy quy trình cho việc sắp xếp đơn hàng', 'flowie run start --task "sắp xếp đơn hàng"');
   await card(onDesk).getByRole('button', { name: 'checkout' }).waitFor();
   await shots('choose');
   await card(onDesk).getByRole('button', { name: 'Do not run' }).click();
   assert.match((await answered()).content, /The user does not want this run/);
   assert.equal((await runs()).length, 1);
   await write(onDesk, 'chạy quy trình cho việc sắp xếp đơn hàng', 'flowie run start --task "sắp xếp đơn hàng"');
   await card(onDesk).getByRole('button', { name: 'checkout' }).click();
   const { failed, content } = await answered();
   assert.ok(!failed && /in the project the user chose/.test(content), content);
   const run = (await runs()).find(({ task }) => task.title === 'sắp xếp đơn hàng');
   assert.deepEqual([run.desk, run.worktreeId.split('::')[0]], ['desk', (await repos()).find(({ displayName }) => displayName === 'checkout').id]);
});

test('a phone gets the Git projects with the card, and the one it taps is where the run begins', async () => {
   const ask = async (what) => {
      await writeFile(wish, `flowie run start --task "${what}"`);
      await phone.call('chat.message', onDesk, `chạy quy trình cho việc ${what}`);
      done += 1;
      return until('the phone is asked', async () => (await phone.call('mobile.home', undefined, { desks: true })).needs.find(({ chatId, tool }) => chatId === onDesk && tool === 'FlowieRun'));
   };
   const need = await ask('thêm mã giảm giá');
   assert.equal(need.choose, true);
   const { records } = await phone.call('chat.open', onDesk, 'desk', 'claude');
   const { input } = records.find(({ id }) => id === need.approvalId);
   const checkout = (await repos()).find(({ displayName }) => displayName === 'checkout');
   // The plain folder "notes" is no place for a flow. VI: Thư mục thường "notes" không phải chỗ chạy quy trình.
   assert.deepEqual(input.projects.map(({ id, name }) => [id.split('::')[0], name]), [[checkout.id, 'checkout']]);
   const before = (await runs()).length;
   await phone.call('chat.answer', onDesk, need.approvalId, { decision: 'allow', place: `notes::${work.folder}` });
   assert.match((await answered()).content, /no project was chosen/);
   assert.equal((await runs()).length, before);
   const again = await ask('thêm mã giảm giá');
   await phone.call('chat.answer', onDesk, again.approvalId, { decision: 'allow', place: input.projects[0].id });
   const { failed, content } = await answered();
   assert.ok(!failed && /in the project the user chose/.test(content), content);
   const all = [...(await runs()).map(({ task }) => task.title), ...(await call('flow.rooms')).flatMap(({ queue }) => queue.map(({ task }) => task.title))];
   assert.ok(all.includes('thêm mã giảm giá'), all.join());
});
