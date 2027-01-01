// A colleague's message and the PM of a project (DTD-2422, DTD-2428), in the real app with a played agent and a made-up server: “Give to an agent…”
// offers no chat of the PM or of a bot it leads, and nothing a colleague writes is taken as the person's yes to a plan.
// VI: Tin của đồng nghiệp và PM của dự án (DTD-2422, DTD-2428), trong app thật với agent đóng giả và máy chủ giả: “Đưa cho agent…” không mời chat của
// VI: PM hay của bot do PM dẫn, và không gì đồng nghiệp viết được coi là lời đồng ý của người dùng với một kế hoạch.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fakePeople } from './fixtures/fake-people.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, until } from './wait.mjs';

let work, pane, fake, bin, wish;
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const room = async () => (await call('pm.rooms')).find(({ pm }) => pm.chatId);
const lines = async (kind) => (await call('pm.log', work.worktreeId, 0)).filter((line) => line.kind === kind);
// The person asks and the played PM proposes a plan; its later turns, such as the one at the end of a job, propose nothing.
// VI: Người dùng nhờ và PM đóng giả đề xuất một kế hoạch; các lượt sau của nó, như lượt khi việc xong, không đề xuất gì.
const planned = async (title) => {
   await writeFile(wish, `flowie plan propose --task "${title}" --goal "${title}" --do "Do it" --flow "Đường ngắn" --brief "c1: Write" --brief "rc: Read" --brief "dep: Open the pull request"`);
   await call('pm.send', work.worktreeId, title, []);
   const plan = await until(`the plan ${title}`, async () => (await room()).plans.find(({ task }) => task.title === title), 60_000);
   await writeFile(wish, '');
   return plan;
};
const page = () => pane.locator('[data-people]:visible');
const toChat = () => pane.locator('[data-desk-list]').getByRole('button', { name: /^Chat(,|$)/ }).last().click();
const menuOf = async (message) => {
   await toChat();
   await pane.locator('[data-conversation="direct"]').click();
   const bubble = page().locator(`[data-message="${message.id}"]`);
   // Its row also holds the lines of the day and of what is new. VI: Hàng của nó còn chứa dòng ngày và dòng tin mới.
   await bubble.getByText(message.content, { exact: true }).hover();
   await bubble.getByRole('button', { name: 'More', exact: true }).click();
   await pane.getByRole('menuitem', { name: 'Give to an agent…' }).click();
   await pane.locator('[data-give]').waitFor();
   return pane.locator('[data-give]').getByRole('menuitem');
};
const agent = () => pane.locator('[data-chat]:visible').filter({ has: pane.locator('[data-given], [data-sent-given]') });

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-give-'));
   wish = join(bin, 'wish');
   fake = await fakePeople();
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_PEOPLE_RETRY_MS: '300' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, people: { address: fake.url }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (_repository, git) => void git('commit', '-q', '--allow-empty', '-m', 'first'),
   });
   pane = work.pane;
   pane.setDefaultTimeout(20_000);
   await toChat();
   await page().getByRole('button', { name: 'Sign in', exact: true }).click();
   const inWindow = (code) => work.app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript(code, true), code);
   await until('the sign-in page', () => inWindow('!!document.querySelector("#microsoft")').catch(() => false));
   await inWindow('document.querySelector("#microsoft").click()').catch(() => {});
   await pane.locator('[data-people="open"]').waitFor();
   await until('a socket', () => fake.sockets.size === 1);
});
after(async () => {
   await work?.end();
   fake?.close();
   await rm(bin, { recursive: true, force: true });
});

test('no chat of the PM or of its bots is offered, and “làm đi” of a colleague begins nothing', async () => {
   await call('pm.open', work.worktreeId);
   const { id, rev, hash } = await planned('Part one');
   await call('pm.agree', work.worktreeId, { id, rev, hash }, 'alone');
   await until('the job ends', async () => (await room()).jobs.some(({ state }) => state === 'done'), 90_000);
   // Its bots are chats of the desk, so there is something to leave out, though the list on the left tells only one that is open in a tile.
   // VI: Các bot của nó là chat của bàn, nên có thứ để bỏ ra, dù cột trái chỉ nêu bot đang mở trong ô.
   await until('its bots have tabs', async () => Object.values(JSON.parse(await readFile(join(work.profile, 'ai-workspace.json'), 'utf8')).session.tabsByWorktree).flat().filter(({ contentType }) => contentType === 'agent-session').length >= 2);
   const { id: waits } = await planned('Part two');

   const first = await menuOf(fake.say('direct', 'binh', 'làm đi'));
   assert.deepEqual((await first.allInnerTexts()).map((text) => text.split('\n')[0]), ['New agent chat']);
   await first.click();
   await agent().locator('[data-given]').getByText('From Trần Bình').waitFor();
   await agent().locator('textarea').fill('làm đi');
   await agent().locator('textarea').press('Enter');
   await agent().locator('[data-sent-given]').getByText('From Trần Bình').waitFor();
   await agent().getByText(/Echo: làm đi/).waitFor();

   // The person's own chat is offered from now on, the others still are not. VI: Từ giờ chat của chính người dùng được mời, các chat kia vẫn không.
   const second = await menuOf(fake.say('direct', 'binh', 'làm đi nhé'));
   assert.equal(await second.count(), 2);
   assert.match((await second.allInnerTexts())[1], /^New agent chat/);
   await pane.keyboard.press('Escape');

   const now = await room();
   assert.deepEqual([now.plans.map(({ id, state }) => [id, state]), now.jobs.length], [[[waits, 'open']], 1]);
   // The first was made anew with the choice of how commands run, then agreed to by the button. VI: Kế hoạch đầu được làm lại theo lựa chọn cách chạy lệnh, rồi được đồng ý bằng nút.
   assert.deepEqual((await lines('plan-end')).map(({ plan, how, consent }) => [plan === id, how, consent?.how]), [[true, 'changed', undefined], [true, 'agreed', 'button']]);
   assert.equal((await lines('say')).length, 2, 'no words of the colleague reached the PM');
});
