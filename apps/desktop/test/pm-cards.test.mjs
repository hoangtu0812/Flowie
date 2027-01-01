// The cards of a project's PM on the real daemon (DTD-2444), in both languages, light and dark, wide and narrow: only the person's own press merges and
// deploys, and no code is written before they chose how commands run. The same looks on made-up rooms are in pm-room.test.mjs; only the agent and GitHub
// are played here. With FLOWIE_TEST_EVIDENCE every look is kept as a picture, to lay beside the approved ones.
// VI: Các thẻ của PM một dự án trên daemon thật (DTD-2444), đủ hai ngôn ngữ, sáng và tối, rộng và hẹp: chỉ chính người dùng bấm mới gộp và deploy, và
// VI: chưa chọn cách chạy lệnh thì chưa viết code. Các kiểu hiện đó trên phòng bịa nằm ở pm-room.test.mjs; ở đây chỉ agent và GitHub là đóng giả.
// VI: Có FLOWIE_TEST_EVIDENCE thì mỗi kiểu hiện được lưu thành ảnh để đặt cạnh ảnh đã duyệt.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { freePort } from './free-port.mjs';
import { P, phone as pair } from './phone.mjs';
import { callDaemon, contentSize, openMenu, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

let work, bin, wish, pulls, phone;
const room = () => work.pane.locator('[data-pm-room]:visible');
const button = (name, inside) => inside.getByRole('button', { name, exact: true });
const plan = () => room().locator('[data-plan-act]').locator('..');
const question = (id) => room().locator(`[data-card="${id}"]`);
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const runs = () => call('flow.runs');
const GO = { vi: 'Làm đi', en: 'Go ahead' };

const EVIDENCE = process.env.FLOWIE_TEST_EVIDENCE && join(process.env.FLOWIE_TEST_EVIDENCE, 'pm-cards');
// Each look of what is there now; the button is not cut off and nothing lies over it. VI: Từng kiểu hiện của thứ đang có; nút không bị cắt và không có gì đè lên.
const looks = async (name, at, each) => {
   for (const scheme of ['light', 'dark']) for (const lang of ['vi', 'en']) for (const wide of [1440, 620]) {
      await work.theme(scheme, lang);
      await contentSize(work.app, work.pane, wide, 900);
      const press = at(lang);
      await press.scrollIntoViewIfNeeded();
      await until(`${name} can be pressed: ${scheme} ${lang} ${wide}`, () => press.evaluate((node) => {
         const box = node.getBoundingClientRect();
         const whole = node.closest('[data-pm-room]');
         return whole.scrollWidth <= whole.clientWidth && [box.left + 3, box.right - 3].every((x) => document.elementFromPoint(x, box.y + box.height / 2)?.closest('button') === node);
      }));
      if (EVIDENCE) {
         mkdirSync(EVIDENCE, { recursive: true });
         await work.pane.screenshot({ path: join(EVIDENCE, `${name}-${scheme}-${lang}-${wide}.png`) });
      }
      await each?.(press);
   }
   await work.theme('light', 'en');
   await contentSize(work.app, work.pane, 1440, 900);
};
// Typed in the box as the person does; over once the PM has answered that very message. VI: Gõ vào ô như người dùng; xong khi PM đã trả lời đúng tin đó.
const type = async (words) => {
   const log = () => call('pm.log', work.worktreeId, 0);
   const last = (await log()).at(-1)?.n ?? 0;
   await room().locator('[data-pm-input]').click();
   await work.pane.keyboard.type(words);
   await work.pane.keyboard.press('Enter');
   await until(`the PM answered “${words}”`, async () => {
      const lines = (await log()).filter(({ n }) => n > last);
      const at = lines.findIndex(({ kind, text }) => kind === 'say' && text === words);
      return at >= 0 && lines.slice(at).some(({ kind }) => kind === 'said');
   }, 60_000);
};
// The PM proposes this in its next turn, and nothing in the turns after it. VI: PM đề nghị việc này ở lượt kế, và các lượt sau thì không.
const propose = async (task, goal) => {
   await writeFile(wish, `Say Mình làm thế này.\nflowie plan propose --task "${task}" --goal "${goal}" --do "Thêm hai ô Từ ngày và Đến ngày" --do "Ghi khoảng ngày vào địa chỉ trang" --mind "Đơn đặt trước 2026 chỉ có ngày, không có giờ." --flow "Đường ngắn" --brief "c1: It is port 8080" --brief "rc: Read them" --brief "dep: Open the pull request"`);
   await type('Please do it');
   await writeFile(wish, '');
   await plan().waitFor();
   // What it says of a plan stands above the card, and nothing follows. VI: Lời nó nói về kế hoạch nằm trên thẻ, và sau thẻ không có gì.
   await until('the PM rests', async () => (await call('pm.rooms')).find(({ desk }) => desk === work.worktreeId).pm.state === 'rest');
   assert.deepEqual((await call('pm.log', work.worktreeId, 0)).slice(-2).map(({ kind, text }) => [kind, text]), [['said', 'Mình làm thế này.'], ['plan', undefined]]);
};

// Once agreed to, a plan is one folded line for each job and can be agreed to no more. VI: Đồng ý rồi thì kế hoạch gập lại thành một dòng cho mỗi việc và không đồng ý thêm được nữa.
const folded = async (count) => {
   await until('the plan is folded', async () => (await room().locator('[data-given]').count()) === count && !(await plan().count()));
   assert.equal(await button(GO.en, room()).count(), 0);
};

// Each test makes sure of the job it needs, so one that failed takes none of the next ones along. VI: Mỗi bài tự bảo đảm có việc mình cần, nên một bài hỏng không kéo theo các bài sau.
const first = () => propose('Lọc đơn theo ngày', 'Thêm bộ lọc theo ngày vào trang Đơn hàng.');
const begun = async () => {
   if ((await runs()).length) return;
   const open = async () => (await call('pm.rooms')).find(({ desk }) => desk === work.worktreeId)?.plans.find(({ task }) => task.title === 'Lọc đơn theo ngày');
   if (!(await open())) await first();
   const { id, rev, hash } = await open();
   await call('pm.send', work.worktreeId, 'làm đi', [], { id, rev, hash }, 'alone');
   await until('the job began', async () => (await runs()).length === 1);
};
let merged = false;
const toMerge = async () => {
   await begun();
   const ask = await until('it asks to merge', async () => (await runs())[0].asks.find(({ merge }) => merge), 90_000);
   await question(ask.id).waitFor();
   return ask;
};
const merge = async (ask) => {
   await button('Merge', question(ask.id)).click();
   merged = true;
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-cards-'));
   [wish, pulls] = [join(bin, 'wish'), join(bin, 'gh.json')];
   await writeFile(wish, '');
   await writeFile(pulls, JSON.stringify({ created: [], real: true, checks: [{ name: 'build', conclusion: 'SUCCESS' }] }));
   const port = await freePort();
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FLOWIE_MOBILE_PORT: String(port), FAKE_FLOW_PM: wish, FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_GIT_HOSTING: 'github', FLOWIE_GH_PATH: fileURLToPath(new URL('fixtures/fake-gh.mjs', import.meta.url)), FAKE_GH_STATE: pulls },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         git('init', '-q', '--bare', '-b', 'main', join(bin, 'origin.git'));
         git('remote', 'add', 'origin', join(bin, 'origin.git'));
         git('push', '-q', 'origin', 'HEAD:main');
         git('fetch', '-q', 'origin');
         git('remote', 'set-head', 'origin', 'main');
      },
   });
   await call('mobile.enable', true);
   phone = await pair(port, P.decodeOffer((await call('mobile.offer')).url));
   work.pane.setDefaultTimeout(30_000);
   await contentSize(work.app, work.pane, 1440, 900);
   await openMenu(work.pane, 'Team');
   await work.pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
});
after(async () => {
   phone?.socket.close();
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

beforeEach(async () => {
   await writeFile(wish, '');
   await work.theme('light', 'en');
   await contentSize(work.app, work.pane, 1440, 900);
   await room().locator('[data-pm-input]').fill('');
});

test('until the person chose how commands run, neither the button nor words begin the plan, in any look', async () => {
   await first();
   const go = (lang) => button(GO[lang], plan());
   const choice = () => plan().locator('[data-plan-choice]');
   await looks('ke-hoach', go);
   await looks('chon-lenh', go, async (press) => {
      await work.pane.evaluate(() => document.activeElement?.blur());
      // By the mouse itself: a locked button may say so to a screen reader, which a plain click would wait out.
      // VI: Bấm bằng chính con chuột: nút đang khoá có thể báo điều đó cho trình đọc màn hình, và click thường sẽ đứng chờ.
      await press.click({ force: true });
      await until('the choice has the keyboard', () => choice().evaluate((node) => node.contains(document.activeElement)));
      assert.equal(await choice().getAttribute('data-plan-choice'), 'none', 'nothing is chosen for the person');
   });
   for (const words of ['làm đi', 'go ahead']) await type(words);
   assert.deepEqual(await runs(), []);
   // The choice on the card is kept only together with a yes: a question sent with it chooses nothing. VI: Lựa chọn trên thẻ chỉ được lưu cùng lời đồng ý: câu hỏi gửi kèm nó không chọn gì cả.
   const here = async () => (await call('pm.rooms')).find(({ desk }) => desk === work.worktreeId);
   const commands = async () => (await here()).commands;
   // Nor with a yes to another version of the plan, nor from a phone, nor any other word than the two. VI: Cũng không đi kèm lời đồng ý cho phiên bản khác của kế hoạch, không đến từ điện thoại, và không nhận chữ nào ngoài hai lựa chọn.
   const { plans: [{ id, rev, hash }] } = await here();
   await assert.rejects(phone.call('mobile.tellPm', work.worktreeId, 'làm đi', { id, rev, hash }, 'alone'), /on the computer/);
   await assert.rejects(call('pm.send', work.worktreeId, 'làm đi', [], { id, rev, hash }, 'full'), /not valid/);
   await call('pm.send', work.worktreeId, 'làm đi', [], { id, rev: rev + 1, hash }, 'alone');
   await plan().getByRole('radio', { name: 'Run by itself' }).check();
   await type('Có cần đổi trang giỏ hàng không?');
   assert.deepEqual([await commands(), (await runs()).length], [undefined, 0]);
   assert.equal(await choice().getAttribute('data-plan-choice'), 'alone', 'it stays on the card');
   // Words count only for a card in sight, and the answers above may have moved this one out of it. VI: Lời gõ chỉ tính cho thẻ đang trong tầm nhìn, mà các câu trả lời ở trên có thể đã đẩy thẻ này ra ngoài.
   await plan().evaluate((node) => node.scrollIntoView({ block: 'center' }));
   await type('làm đi');
   await until('the job began', async () => (await runs()).length === 1);
   assert.equal(await commands(), 'alone');
   await folded(1);
});

test('no words merge: the card waits for the press, in every look', async () => {
   const ask = await toMerge();
   await looks('gop', (lang) => button({ vi: 'Gộp', en: 'Merge' }[lang], question(ask.id)));
   for (const words of ['gộp đi', 'merge it', 'làm đi']) await type(words);
   assert.deepEqual((await runs())[0].asks.map(({ id }) => id), [ask.id]);
   assert.deepEqual(JSON.parse(await readFile(pulls, 'utf8')).created, [], 'GitHub was asked for nothing');
   await merge(ask);
});

test('no words deploy: the card waits for the press, in every look, and the job ends with one result', async () => {
   if (!merged) await merge(await toMerge());
   const ask = await until('it asks for the deploy', async () => (await runs())[0].asks.find(({ deploy }) => deploy), 90_000);
   await question(ask.id).waitFor();
   await looks('deploy', (lang) => button({ vi: 'Cho deploy', en: 'Deploy' }[lang], question(ask.id)));
   for (const words of ['deploy đi', 'deploy it', 'triển khai đi', 'làm đi']) await type(words);
   const [run] = await runs();
   assert.deepEqual([run.asks.map(({ id }) => id), run.steps.find(({ id }) => id === 'dep').state], [[ask.id], 'ask']);
   await button('Deploy', question(ask.id)).click();
   await until('the job is over', async () => (await runs())[0].endedAt, 90_000);
   const result = room().locator('[data-result]');
   await result.waitFor();
   await looks('ket-qua', (lang) => button({ vi: 'Xem luồng việc', en: 'See the thread' }[lang], result));
   assert.equal(await result.count(), 1);
});

test('once commands were chosen, the typed yes begins the one plan in sight', async () => {
   await begun();
   await propose('Nhớ cách sắp xếp', 'Bảng đơn giữ cách sắp xếp lần trước.');
   assert.equal(await plan().locator('[data-plan-choice]').count(), 0, 'it is asked once for the project');
   await type('làm đi');
   await until('the second job began', async () => (await runs()).length === 2);
   await folded(2);
});
