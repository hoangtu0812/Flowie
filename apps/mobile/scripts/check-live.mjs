// Checks src/live.ts and src/live-watch.ts: when the notice of agents at work comes, what it says and never says, when it ends, and that a person can
// turn it off or put it away. VI: Kiểm tra src/live.ts và src/live-watch.ts: thông báo agent đang làm hiện khi nào, nói gì và không bao giờ nói gì, dừng
// VI: khi nào, và người dùng tắt hay vuốt bỏ được.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { mock } from 'node:test';
import ts from 'typescript';

const at = (globalThis.standIn = { app: 'active', on: {}, native: {}, told: [], pulses: 0, watch: undefined, state: undefined });
const STAND_INS = {
   expo: `const at = globalThis.standIn; export const requireOptionalNativeModule = () => ({
      show: (open, text, see, off, channel, start) => at.told.push([open, text, start, see]), hide: () => at.told.push('hidden'), addListener: (event, heard) => void (at.native[event] = heard) });`,
   'react-native': 'const at = globalThis.standIn; export const AppState = { get currentState() { return at.app; }, addEventListener: (_, heard) => void (at.moved = heard) };',
   './store': `const at = globalThis.standIn; export const getState = () => at.state; export const subscribe = (watch) => void (at.watch = watch); export const hostName = ({ name }) => name;
      export const pulse = (skip) => { at.pulses++; at.skipped = skip('pc'); }; export const setSettings = (change) => { at.state = { ...at.state, settings: { ...at.state.settings, ...change } }; at.watch(); };`,
};
registerHooks({
   resolve: (name, context, next) =>
      STAND_INS[name] && !context.parentURL?.endsWith('places.ts')
         ? { url: `data:text/javascript,${encodeURIComponent(STAND_INS[name])}`, shortCircuit: true }
         : next(name.startsWith('.') && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
   load: (url, context, next) =>
      url.endsWith('.ts')
         ? { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } }).outputText }
         : next(url, context),
});
const { noticeOf, IDLE_MS, LOST_MS, WAIT_MS } = await import('../src/live.ts');

const SECRET = 'C:/clients/acme/plan.md';
const home = (statuses, { needs = 0, doing = {} } = {}) => ({
   automations: [], needs: Array.from({ length: needs }, () => ({ kind: 'approval', chatId: 'c0', tool: 'Bash', detail: SECRET })), doing,
   worktrees: [{ id: 'r::a', name: 'a', repo: 'acme-web', branch: 'KH-131-fire-the-old-supplier', tabs: statuses.map((status, index) => ({ id: `t${index}`, kind: 'chat', chatId: `c${index}`, label: 'Fire the old supplier', agent: index ? 'codex' : 'claude', status })) }],
});
const pc = (given, more) => ({ id: 'pc', name: 'PC', status: 'online', home: given, ...more });

// Nothing starts for a computer at rest, even with a request waiting: only work does. VI: Máy đang nghỉ thì không có gì bắt đầu, kể cả khi có yêu cầu chờ: chỉ công việc mới làm được.
let now = 1_000_000;
let past = { lostAt: {} };
const look = (...computers) => {
   const made = noticeOf(computers, past, now);
   past = made.past;
   return made.notice;
};
assert.equal(look(pc(home(['idle'], { needs: 1 }))), undefined);
assert.equal(look(pc(undefined)), undefined);

// How many work and wait, over all computers, and the newest of them. VI: Bao nhiêu agent đang làm và đang chờ, trên mọi máy tính, và agent mới nhất.
const busy = home(['working', 'working'], { needs: 1, doing: { c1: { tool: 'Bash', target: `type ${SECRET}` }, c0: { tool: 'Edit', target: SECRET } } });
assert.deepEqual(look(pc(busy, { started: { c0: 5, c1: 9 } }), { ...pc(home(['working'])), id: 'two' }), { asks: true, open: '3 agents at work, 1 needs you', text: 'Codex · acme-web · Running a command' });
assert.match(look(pc(busy, { started: { c0: 9, c1: 5 } })).text, /^Claude Code .* Editing files$/);
// Never a chat's name, a command, a path or a tool someone added. VI: Không bao giờ có tên chat, lệnh, đường dẫn hay tool tự thêm.
for (const tool of ['Bash', 'PowerShell', 'Edit', 'Write', 'Read', 'Grep', 'WebFetch', 'WebSearch', 'mcp__clients__find', undefined]) {
   const given = home(['working'], { needs: 1, doing: { c0: { tool, target: SECRET } } });
   // Also a chat no tab shows, in a worktree that has none open. VI: Cả chat không tab nào hiện, ở worktree không mở gì.
   const loose = { ...given, worktrees: [{ ...given.worktrees[0], tabs: [] }], running: [{ chatId: 'c0', worktreeId: 'r::C:/w/KH-131-fire-the-old-supplier', place: 'KH-131-fire-the-old-supplier', title: 'Fire the old supplier', agent: 'codex', status: 'working' }] };
   const words = JSON.stringify([look(pc(given)), look(pc(loose))]);
   assert.doesNotMatch(words, /clients|plan\.md|supplier|KH-131/i, words);
   assert.match(words, /acme-web.*acme-web/);
}

// Three minutes after the last agent stopped; longer for a request, but not for ever; new work begins the count again.
// VI: Ba phút sau khi agent cuối dừng; lâu hơn nếu còn yêu cầu, nhưng không mãi mãi; có việc mới thì đếm lại từ đầu.
now += IDLE_MS - 1;
assert.equal(look(pc(home(['done']))).open, 'No agent at work');
now += 1;
assert.equal(look(pc(home(['done']))), undefined);
assert.equal(look(pc(home(['waiting'], { needs: 1 }))).open, '1 needs you');
assert.equal(look(pc(home(['waiting'], { needs: 2 }))).open, '2 need you');
// A short drop does not end the notice while only a request waits. VI: Rớt mạng thoáng qua không làm mất thông báo khi chỉ còn một yêu cầu đang chờ.
{
   const asked = home(['waiting'], { needs: 1 });
   const first = noticeOf([pc(home(['working']))], { lostAt: {} }, 0).past;
   const drop = noticeOf([{ ...pc(asked), status: 'offline' }], first, 10 * 60_000);
   assert.equal(drop.notice?.open, 'Computer not reached');
   assert.equal(noticeOf([pc(asked)], drop.past, 11 * 60_000).notice?.open, '1 needs you');
   assert.equal(noticeOf([{ ...pc(asked), status: 'offline' }], drop.past, 10 * 60_000 + LOST_MS).notice, undefined);
}
now += WAIT_MS - IDLE_MS;
assert.equal(look(pc(home(['waiting'], { needs: 1 }))), undefined);
assert.equal(look(pc(home(['working']))).open, '1 agent at work');

// A computer out of reach is tried for ten minutes, however its state goes back and forth, and only if an agent was at work there.
// VI: Máy tính không tới được thì thử trong mười phút, dù trạng thái đổi qua lại thế nào, và chỉ khi ở đó có agent đang làm.
for (const status of ['offline', 'connecting', 'offline']) {
   assert.deepEqual(look(pc(busy, { status })), { asks: false, open: 'Computer not reached', text: 'Trying PC again' });
   now += LOST_MS / 3;
}
assert.equal(look(pc(busy, { status: 'connecting' })), undefined);
assert.ok(look(pc(busy)));
assert.equal(look(pc(home(['idle']), { status: 'offline' })).open, 'No agent at work');
now += IDLE_MS;
assert.equal(look(pc(home(['idle']), { status: 'offline' })), undefined);
// The one that is reached is told of, and one that took this phone off its list ends at once. VI: Máy tới được thì được nói tới, còn máy đã gỡ điện thoại này thì dừng ngay.
assert.equal(look(pc(busy, { status: 'offline' }), { ...pc(home(['working'])), id: 'two' }).open, '1 agent at work');
assert.ok(look(pc(busy)));
assert.equal(look(pc(busy, { status: 'refused' })), undefined);

// ---- With the service. VI: ---- Cùng với dịch vụ.
mock.timers.enable({ apis: ['Date'], now });
const settings = { notify: { live: true } };
const put = (change) => {
   at.state = { ...at.state, ...change };
   at.watch?.();
   return at.told.splice(0);
};
at.state = { hosts: [{ id: 'pc', name: 'PC' }], status: { pc: 'online' }, homes: { pc: home(['idle']) }, started: {}, settings };
const { startLive } = await import('../src/live-watch.ts');
startLive();
assert.deepEqual(at.told, []);
const working = home(['working']);
assert.deepEqual(put({ homes: { pc: working } }), [['1 agent at work', 'Claude Code · acme-web · Working', true, '']]);
assert.deepEqual(put({ toast: 'x' }), []);
// Away it only updates, and each tick looks after the connections and answers the service. VI: Khi ở nền thì chỉ cập nhật, và mỗi nhịp vừa trông kết nối vừa trả lời dịch vụ.
const move = (to) => {
   at.app = to;
   at.moved(to);
   return at.told.splice(0);
};
assert.equal(move('background')[0][2], false);
at.native.onTick();
assert.deepEqual([at.pulses, at.skipped, at.told.splice(0).length], [1, false, 1]);
mock.timers.tick(IDLE_MS);
assert.deepEqual(put({ homes: { pc: home(['done']) } }), ['hidden']);
assert.deepEqual(put({ homes: { pc: home(['done']) } }), []);
// The button to what needs the person, only when something does. VI: Nút tới việc cần người dùng, chỉ khi có việc.
assert.equal(put({ homes: { pc: home(['working'], { needs: 1 }) } })[0][3], 'See what needs you');
// A computer away for long is left alone. VI: Máy tính vắng mặt lâu thì được để yên.
put({ status: { pc: 'offline' } });
mock.timers.tick(LOST_MS - 1);
at.native.onTick();
assert.equal(at.skipped, false);
mock.timers.tick(1);
at.native.onTick();
assert.equal(at.skipped, true);
put({ status: { pc: 'online' } });
at.native.onTick();
assert.equal(at.skipped, false);
at.told.length = 0;
// Put away, it stays away until the app is opened. VI: Đã vuốt bỏ thì không hiện lại tới khi mở app.
assert.equal(put({ homes: { pc: working } }).length, 1);
at.native.onAway();
assert.deepEqual([at.told.splice(0), put({ homes: { pc: home(['working', 'working']) } })], [['hidden'], []]);
assert.equal(move('active')[0][0], '2 agents at work');
const pulses = at.pulses;
at.native.onTick();
assert.equal(at.pulses, pulses);
at.told.length = 0;
// Turned off on the notice, it is off in Settings, until it is turned on there. VI: Tắt trên thông báo thì cũng tắt trong Cài đặt, tới khi được bật lại ở đó.
at.native.onOff();
assert.deepEqual([at.state.settings.notify.live, at.told.splice(0)], [false, ['hidden']]);
assert.deepEqual([move('background'), move('active')], [[], []]);
assert.equal(put({ settings })[0][0], '2 agents at work');
// The last computer forgotten. VI: Máy tính cuối cùng bị quên.
assert.deepEqual(put({ hosts: [], homes: {} }), ['hidden']);
console.log('ok: live');
