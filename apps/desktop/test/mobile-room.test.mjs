// The room of a PM on a paired phone (DTD-2431), in the real app with its daemon and a played agent: a phone that asks gets the rooms and one from
// before them does not, it writes and agrees, and the bot at work for the PM gets no other access from it.
// VI: Phòng PM trên điện thoại đã ghép (DTD-2431), trong app thật cùng daemon và agent đóng giả: điện thoại có hỏi thì nhận các phòng, điện thoại bản
// VI: trước thì không, nó nhắn và đồng ý được, còn bot đang làm cho PM thì không nhận thêm quyền nào từ nó.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { freePort } from './free-port.mjs';
import { P, phone as pair } from './phone.mjs';
import { callDaemon, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

let work, bin, wish, hold, phone;
const daemon = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const home = (more) => phone.call('mobile.home', undefined, { desks: true, flows: true, rooms: true, ...more });
const room = async () => (await home()).rooms[0];

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-phone-room-'));
   [wish, hold] = ['wish', 'hold'].map((name) => join(bin, name));
   await Promise.all([writeFile(wish, ''), writeFile(hold, '')]);
   const port = await freePort();
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_FLOW_HOLD: hold, FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_MOBILE_PORT: String(port) },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   await daemon('mobile.enable', true);
   phone = await pair(port, P.decodeOffer((await daemon('mobile.offer')).url));
});
after(async () => {
   phone?.socket.close();
   await rm(hold, { force: true });
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a phone writes to the PM, agrees to its plan once the computer chose, and changes nothing the computer keeps', async () => {
   assert.equal((await home({ rooms: undefined })).rooms, undefined, 'a phone from before the rooms gets what it had');
   const { desk, pm } = await room();
   assert.equal(pm.state, 'new', 'looking makes no chat');

   await writeFile(wish, 'flowie plan propose --task "Write the notes" --goal "Notes for readers" --do "Do it" --flow "Đường ngắn" --brief "c1: Write them" --brief "rc: Read them" --brief "dep: Open the pull request"');
   await phone.call('mobile.tellPm', desk, 'viết giúp mình phần ghi chú');
   const plan = await until('the plan reaches the phone', async () => (await room()).plans[0], 60_000);
   const shown = { id: plan.id, rev: plan.rev, hash: plan.hash };
   assert.deepEqual([plan.choose, plan.steps[0].brief], [true, 'Write them']);
   assert.ok(phone.events.some(({ channel }) => channel === 'flow:changed'));
   await until('the PM rests', async () => (await room()).pm.state === 'rest', 60_000);
   await writeFile(wish, '');
   await assert.rejects(phone.call('mobile.agreePlan', desk, shown, 'alone'), /on the computer/);
   for (const method of ['pm.commands', 'pm.team', 'pm.merge', 'pm.agree']) await assert.rejects(phone.call(method, desk, 'alone'), /Not allowed/);

   await daemon('pm.commands', desk, 'alone');
   // The choice made the plan anew, so the card from before is no longer the one. VI: Lựa chọn làm kế hoạch được tính lại, nên thẻ cũ không còn đúng nữa.
   await assert.rejects(phone.call('mobile.agreePlan', desk, shown), /just changed/);
   const { plans: [now] } = await room();
   assert.equal(now.choose, undefined);
   await phone.call('mobile.tellPm', desk, 'làm đi', { id: now.id, rev: now.rev, hash: now.hash });
   const job = await until('its first bot works', async () => (await room()).jobs.find(({ now }) => now), 90_000);
   const lines = await phone.call('mobile.room', desk, 0);
   assert.deepEqual(lines.filter(({ kind }) => kind === 'say').map(({ text, by }) => [text, by]), [['viết giúp mình phần ghi chú', 'phone: Test phone'], ['làm đi', 'phone: Test phone']]);
   assert.equal(lines.find(({ how }) => how === 'agreed').consent.by, 'phone: Test phone');
   assert.deepEqual(await phone.call('mobile.room', desk, lines.at(-1).n), (await phone.call('mobile.room', desk, 0)).filter(({ n }) => n > lines.at(-1).n));

   // A step the flow leaves out is written between the two. VI: Bước mà quy trình bỏ qua được ghi ở giữa hai dòng này.
   const talk = await until('what the bot was asked reaches the phone', async () => {
      const lines = await phone.call('mobile.job', desk, job.id, 0);
      return lines.some(({ kind }) => kind === 'brief') && lines;
   }, 30_000);
   assert.equal(talk[0].kind, 'start');
   assert.match(talk.find(({ kind }) => kind === 'brief').text, /Write them/);
   assert.ok(!JSON.stringify(talk).replaceAll('\\\\', '/').includes(work.folder.replaceAll('\\', '/')), 'no folder of this computer');
   await assert.rejects(phone.call('mobile.job', desk, 'not-a-job', 0), /no such job|Không có việc/);

   const run = (await home()).flows.runs.find(({ id }) => id === job.id);
   const { chatId } = await until('the bot has its chat', async () => (await home()).flows.runs.find(({ id }) => id === run.id).steps.find(({ state, chatId }) => state === 'run' && chatId), 30_000);
   await assert.rejects(phone.call('chat.configure', chatId, { permissionMode: 'bypassPermissions' }), /only on the computer/);
   await assert.rejects(phone.call('chat.configure', (await daemon('pm.open', desk)).chatId, { agent: 'codex' }), /of the PM are changed only on the computer/);
   assert.equal((await room()).pm.agent, 'claude');
   await assert.rejects(phone.call('chat.answer', chatId, 'x', { decision: 'allow-session' }), /one command at a time/);
   await assert.rejects(phone.call('mobile.mergePr', run.worktreeId), /button on the computer/);
   assert.ok(!(await home()).running.some(({ chatId: id }) => id !== chatId), 'the PM is no chat beside its room');

   await phone.call('mobile.pauseJob', desk, job.id);
   assert.equal((await room()).jobs.find(({ id }) => id === job.id).state, 'paused');
   await phone.call('mobile.resumeJob', desk, job.id);
   await until('the job goes on', async () => (await room()).jobs.find(({ id }) => id === job.id).state === 'run', 60_000);
});
