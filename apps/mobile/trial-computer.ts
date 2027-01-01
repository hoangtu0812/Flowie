// For trials only, never in the app: a made-up computer with the room of a PM, answered inside the app.
// VI: Chỉ để chạy thử, không bao giờ nằm trong app: một máy tính bịa có phòng PM, trả lời ngay trong app.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { back, getState, links, navigate, refresh, setSettings } from './src/store';
import { MERGE } from './src/flow.generated';
const b = (vi: string, en: string) => ({ vi, en });
const DESK = 'shop::C:/mau/shop', WT = 'shop::C:/mau/wt', T = Date.now(), ago = (min: number) => T - min * 60_000;
const NAMES: Record<string, { vi: string; en: string }> = { code: b('Code', 'Code'), rc: b('Review', 'Review'), dep: b('Deploy', 'Deploy') };
const team = (['code', 'rc', 'dep'] as const).map((id) => ({ id, kind: id, name: NAMES[id], icon: '', what: '', agent: id === 'rc' ? 'codex' : 'claude', access: id === 'rc' ? 'read' : 'auto', jobs: [] }));
const steps = (code: string, rc: string, merge: string, dep?: string) => [
   { id: 's0', role: 'code', kind: 'code', name: NAMES.code, state: code }, { id: 's1', role: 'rc', kind: 'rc', name: NAMES.rc, state: rc },
   { id: MERGE, role: '', kind: 'gate', name: b('Bấm Gộp', 'Merge'), state: merge }, ...(dep ? [{ id: 's3', role: 'dep', kind: 'dep', name: NAMES.dep, state: dep }] : []),
];
const STOP = { id: 'stop', label: b('Dừng quy trình', 'Stop the flow') };
const url = (n: number) => `https://example.com/pull/${n}`;
const mergeAsk = (id: string) => ({ id, at: ago(3), step: MERGE, why: 'gate', commit: 'a1b2c3d4e5f6', merge: { into: 'main' }, title: b('Gộp vào main?', 'Merge into main?'), text: b('Commit a1b2c3d.', 'Commit a1b2c3d.'), facts: [{ ok: true, words: b('Review đạt', 'Review passed') }, { ok: false, words: b('Quy trình này không có review bảo mật', 'This flow has no security review') }], options: [{ id: 'back', label: b('Trả lại Code', 'Back to Code') }, STOP] });
const all = (): Record<string, any> => ({
   run: { id: 'run', task: { identifier: 'KV-131', title: 'Khách huỷ được đơn trước khi giao' }, state: 'run', round: 2, rounds: 3, startedAt: ago(70), branch: 'kv-131-cancel-order', goal: 'Khách tự huỷ được đơn khi kho chưa giao.', steps: steps('run', 'idle', 'idle'), now: { step: 's0', role: 'code', words: b('Đang sửa src/orders/cancel.ts', 'Edits src/orders/cancel.ts'), since: ago(12) }, asks: [] },
   stuck: { id: 'stuck', task: { identifier: 'KV-140', title: 'Phí giao hàng theo vùng' }, state: 'broken', startedAt: ago(200), branch: 'kv-140-fee', goal: 'Phí giao hàng tính theo vùng của khách.', steps: steps('done', 'done', 'ask'), pull: { number: 212, url: url(212), state: 'open' }, asks: [{ id: 'q-stuck', at: ago(21), step: MERGE, why: 'stuck', facts: [], title: b('Pull request #212 vẫn chưa được gộp. Bạn xem giúp?', 'Pull request #212 is still not merged. Can you look?'), text: b('Lệnh gộp đã được nhận nhưng pull request vẫn mở. Mở nó để xem còn thiếu gì.', 'The order to merge was taken, but the pull request is still open. Open it to see what is missing.'), options: [{ id: 'again', label: b('Hiện lại thẻ gộp', 'Show the merge card again') }, STOP] }] },
   merge: { id: 'merge', task: { identifier: 'KV-152', title: 'Đổi chữ nút đặt hàng' }, state: 'ask', startedAt: ago(30), branch: 'kv-152-button', goal: 'Nút đặt hàng ghi "Đặt ngay".', steps: steps('done', 'done', 'ask'), asks: [mergeAsk('q-merge')] },
   deploy: { id: 'deploy', task: { identifier: 'KV-147', title: 'Trang đơn hàng mở nhanh hơn khi có trên 200 đơn' }, state: 'ask', startedAt: ago(300), branch: 'kv-147-slow-orders', goal: 'Trang đơn hàng mở dưới một giây với 200 đơn.', steps: steps('done', 'done', 'done', 'ask'), pull: { number: 209, url: url(209), state: 'merged' }, asks: [{ id: 'q-deploy', at: ago(5), step: 's3', why: 'start', deploy: true, commit: 'b7c8d9e0f1a2', title: b('Cho deploy KV-147?', 'Deploy KV-147?'), text: b('', ''), facts: [{ ok: true, words: b('Bài thử đạt', 'Tests passed') }], options: [{ id: 'yes', main: true, label: b('Cho deploy', 'Deploy') }, STOP] }] },
   bot: { id: 'bot', task: { identifier: 'KV-150', title: 'Xuất báo cáo tuần ra Excel' }, state: 'run', startedAt: ago(25), branch: 'kv-150-export', steps: steps('run', 'idle', 'idle'), now: { step: 's0', role: 'code', words: b('Chạy bài thử', 'Runs the tests'), since: ago(4) }, asks: [] },
   choose: { id: 'choose', task: { identifier: 'KV-160', title: 'Nhắc khách đơn chưa trả tiền' }, state: 'ask', startedAt: ago(15), branch: 'kv-160-remind', steps: steps('ask', 'idle', 'idle').map((one, at) => (at ? one : { ...one, card: 'c1', question: 'Nhắc sau bao lâu?' })), now: { step: 's0', role: 'code', words: b('hỏi bạn', 'asks you'), since: ago(2) }, asks: [] },
   done: { id: 'done', task: { identifier: 'KV-120', title: 'Tìm đơn theo số điện thoại' }, state: 'done', round: 2, startedAt: ago(190), endedAt: ago(65), branch: 'kv-120-find', goal: 'Tìm được đơn bằng số điện thoại của khách.', steps: steps('done', 'done', 'done', 'done'), pull: { number: 205, url: url(205), state: 'merged' }, asks: [] },
   plain: { id: 'plain', task: { identifier: 'KV-121', title: 'Sửa lỗi chữ ở trang giỏ hàng' }, state: 'done', startedAt: ago(64), endedAt: ago(52), goal: 'Trang giỏ hàng hết lỗi chữ.', steps: steps('done', 'done', 'done'), pull: { number: 206, url: url(206), state: 'merged' }, asks: [] },
   given: { id: 'given', task: { identifier: 'KV-118', title: 'Thử cổng thanh toán mới' }, state: 'stopped', startedAt: ago(400), endedAt: ago(60), goal: 'Thử cổng mới.', steps: steps('stop', 'idle', 'idle'), asks: [] },
});
let jobs: any[] = [], lines: any[] = [], needs: any[] = [], plans: any[] = [], old = false, newer = false;
const PLAN = { id: 'p1', rev: 2, hash: 'h2', at: ago(6), task: { identifier: 'KV-170', title: 'Lọc đơn theo ngày' }, goal: 'Khách lọc được đơn theo khoảng ngày.', todo: ['Thêm ô chọn khoảng ngày ở trang đơn hàng', 'Nhớ khoảng ngày đã chọn'], mind: ['Múi giờ của khách có thể khác máy chủ'], flow: 'Đủ bước',
   files: ['src/orders/list.tsx', 'src/orders/query.ts', 'test/orders-filter.test.ts'], before: { goal: 'Khách lọc được đơn theo ngày.', todo: ['Thêm ô chọn một ngày ở trang đơn hàng', 'Nhớ khoảng ngày đã chọn', 'Đổi thứ tự cột'], mind: [] },
   steps: [{ id: 'a', kind: 'code', name: NAMES.code, agent: 'claude', access: 'auto', brief: 'Thêm bộ lọc và bài thử' }, { id: 'b', kind: 'rc', name: NAMES.rc, agent: 'codex', access: 'read', brief: '', skip: true, why: 'chỉ đổi giao diện, không đụng dữ liệu' }] };
const FILES = [{ path: 'src/orders/list.tsx', status: 'M', added: 34, removed: 6 }, { path: 'src/orders/query.ts', status: 'M', added: 12, removed: 2 }, { path: 'test/orders-filter.test.ts', status: 'A', added: 48, removed: 0 }];
export const calls: unknown[][] = [];
const put = (line: object, at = Date.now()) => lines.push({ n: (lines.at(-1)?.n ?? 0) + 1, at, ...line });
function scene(names: string[]) {
   const from = all();
   plans = names.includes('plan') ? [PLAN] : [];
   jobs = names.filter((name) => from[name]).map((name) => from[name]); lines = []; calls.length = 0;
   put({ kind: 'say', text: 'Đội đang làm gì?' }, ago(90)); put({ kind: 'said', text: 'Mình đang theo các việc ở trên. Việc nào cần bạn thì mình đưa thẻ ngay dưới đây.' }, ago(89));
   for (const job of jobs) {
      if (job.endedAt) put({ kind: 'job', job: job.id, task: job.task, what: job.state }, job.endedAt);
      for (const ask of job.asks) put({ kind: 'ask', job: job.id, ask }, ask.at);
      if (job.id === 'choose') put({ kind: 'note', job: 'choose', words: b('Code hỏi: Nhắc sau bao lâu?', 'Code asks: How long after?'), choices: { card: 'c1', by: NAMES.code, text: 'Nhắc khách sau bao lâu kể từ lúc đặt?', options: ['Sau 1 giờ', 'Sau 1 ngày', 'Để mình quyết sau'] } }, ago(2));
   }
   if (plans.length) put({ kind: 'plan', plan: PLAN }, PLAN.at);
   needs = names.includes('bot') ? [{ kind: 'approval', chatId: 'bot-chat', worktreeId: WT, worktree: 'kv-150', agent: 'claude', approvalId: 'a1', tool: 'PowerShell', detail: 'pnpm test --filter export', ...(newer && { why: 'Chạy lại bài thử của phần xuất file sau khi sửa tên cột.' }), at: ago(1) }] : [];
}
const runs = () => jobs.filter(({ id }) => id === 'bot' || old).map((job) => ({ id: job.id, flow: { name: 'Đủ bước' }, task: job.task, worktreeId: old ? DESK : WT, lead: old ? 'c1' : '', state: 'run', round: 1, startedAt: job.startedAt, links: [], branch: job.branch, asks: job.asks, steps: job.steps.map((one: any) => ({ ...one, icon: '', access: 'auto', what: '', ...(one.role === 'code' && { chatId: 'bot-chat' }) })) }));
const home = () => ({
   host: 'Máy thử', desks: {}, sessions: 1, automations: [], images: true, changes: true, folders: true, running: [], results: [], needs, flows: { runs: runs(), deploy: true },
   projects: [{ id: DESK, name: 'Shop', repos: [{ id: 'shop', name: 'shop', main: DESK }], tabs: [], tiles: [] }],
   worktrees: [{ id: DESK, name: 'main', repo: 'Shop', branch: 'main', tabs: [{ id: 't', kind: 'chat', label: 'Chat thử', agent: 'claude', chatId: 'c1', status: 'idle' }], tiles: [] }],
   ...(!old && { rooms: [{ desk: DESK, pm: { agent: 'claude', model: 'claude-opus-5-6', state: 'rest' }, most: 3, team, plans, jobs: [...jobs], ...(newer && { changes: true, folder: { branch: 'main', behind: 3 } }) }] }),
});
const talk = () => [
   { n: 1, at: ago(70), kind: 'start', flow: 'F', task: { title: '' }, steps: [{ id: 's0', kind: 'code', name: NAMES.code, icon: '', agent: 'claude' }, { id: 's1', kind: 'rc', name: NAMES.rc, icon: '', agent: 'codex' }] },
   { n: 2, at: ago(69), kind: 'brief', step: 's0', round: 1, text: 'Làm đúng mục tiêu của việc. Không đụng phần thanh toán.' }, { n: 3, at: ago(50), kind: 'report', step: 's0', text: 'Xong phần chính, có bài thử.', commit: '1111111' },
   { n: 4, at: ago(49), kind: 'brief', step: 's1', round: 1, text: 'Đọc lại phần vừa làm.' }, { n: 5, at: ago(40), kind: 'report', step: 's1', verdict: 'fail', text: 'Thiếu trường hợp đơn đã giao.' },
];
const api: Record<string, (...args: any[]) => unknown> = {
   'mobile.home': home, 'mobile.room': (_desk, after) => lines.filter(({ n }) => n > after), 'mobile.job': (_desk, _job, after) => talk().filter(({ n }) => n > after), 'mobile.activity': () => ({ todo: [], earlier: [] }), 'mobile.sessions': () => [], 'mobile.usage': () => [],
   'mobile.jobChanges': () => ({ commit: 'a1b2c3d4e5f6', files: FILES, hidden: 1, more: 0 }),
   'mobile.jobDiff': (_desk, _job, _commit, path) => ({ text: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,3 +1,4 @@\n import { list } from './query';\n-export const label = 'Đặt hàng';\n+export const label = 'Đặt ngay';\n+export const range = days(30);\n`, colours: [] }),
   'mobile.answerFlow': (id, askId, option) => {
      const job = jobs.find((one) => one.id === id), ask = job.asks.find((one: any) => one.id === askId);
      job.asks = []; put({ kind: 'answer', job: id, ask: askId, label: ask.options.find((one: any) => one.id === option).label, by: 'phone: Galaxy' });
      if (option === 'stop') { Object.assign(job, { state: 'stopped', endedAt: Date.now() }); put({ kind: 'job', job: id, task: job.task, what: 'stopped' }); }
      else if (option === 'again') { const next = mergeAsk('q-again'); Object.assign(job, { state: 'ask', asks: [next] }); put({ kind: 'ask', job: id, ask: next }); }
      else job.state = 'run';
      return null;
   },
   'chat.answer': () => { needs = []; return null; }, 'mobile.tellPm': (_desk, text) => { put({ kind: 'say', text, by: 'phone: Galaxy' }); return null; },
};
const QUIET = /home|room$|job$|watch|activity|sessions|usage|theme|front|flows$/;
export async function act({ settings, names, route, before, fresh }: { settings?: object; names?: string[]; route?: object; before?: boolean; fresh?: boolean }) {
   if (settings) await (setSettings as any)(settings);
   if (!names) return;
   const state = getState() as any;
   if (!state.hosts.some(({ id }: any) => id === 'trial')) state.hosts.push({ id: 'trial', name: 'Máy thử', endpoints: [], desktopKey: '', secret: '', public: '', pairedAt: T });
   (links as Map<string, any>).set('trial', new Proxy({}, { get: (_all, name) => (name === 'call' ? async (method: string, args: unknown[]) => {
      if (!QUIET.test(method)) calls.push([method, ...args]);
      return structuredCopy(api[method]?.(...args) ?? null);
   } : () => undefined) }));
   while (getState().stack.length > 1) back();
   await new Promise((resolve) => setTimeout(resolve, 300));
   old = !!before; newer = !!fresh; scene(names);
   const now = getState() as any;
   now.status.trial = 'online'; now.homes.trial = home();
   for (const kept of [now.rooms, now.threads]) for (const key of Object.keys(kept)) delete kept[key];
   navigate({ hostId: 'trial', ...(route ?? { name: 'room', desk: DESK }) } as any);
   refresh('trial', 0);
}
const structuredCopy = (value: unknown) => JSON.parse(JSON.stringify(value));
