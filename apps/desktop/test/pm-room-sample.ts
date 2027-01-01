// Rooms of a PM (ai/flow-plan.ts) with made-up tasks, one for each state a screen has to show, so the screen can be written and tested
// before the daemon answers `pm.rooms`. Nothing in the app imports this file; every name and number in it is invented.
// VI: Các phòng PM (ai/flow-plan.ts) với task bịa, mỗi phòng một trạng thái mà màn hình phải hiện, để viết và thử màn hình trước khi daemon trả
// VI: lời `pm.rooms`. Không file nào của app nạp file này; mọi tên và số trong đây đều là bịa.
import { KINDS, nameOf, type StepKind, type Words } from '../src/ai/flow';
import type { Ask, StepState } from '../src/ai/flow-runs';
import type { Job, Plan, PlanStep, PmRoom, Role, RoomLine } from '../src/ai/flow-plan';

// The cards tell how long ago, so the sample is as old as it says. VI: Thẻ ghi đã bao lâu, nên dữ liệu mẫu cũ đúng bằng mức nó nói.
const NOW = Date.now();
const ago = (minutes: number) => NOW - minutes * 60_000;
const w = (vi: string, en: string): Words => ({ vi, en });
const role = (id: string, kind: StepKind, more: Partial<Role> = {}): Role => ({ id, kind, name: nameOf({ kind, name: '' }), icon: KINDS[kind].icon, what: KINDS[kind].what.vi, agent: KINDS[kind].agent, access: KINDS[kind].access, jobs: [], ...more });
const team = [role('ba', 'ba'), role('code', 'code'), role('code-2', 'code', { name: w('Code 2', 'Code 2'), agent: 'codex' }), role('rc', 'rc'), role('test', 'test'), role('dep', 'dep')];

const SHORT: [string, StepKind][] = [['c1', 'code'], ['rc', 'rc'], ['g1', 'gate'], ['dep', 'dep']];
const steps = (...states: StepState[]): Job['steps'] => SHORT.map(([id, kind], at) => ({ id, role: kind, kind, name: nameOf({ kind, name: '' }), state: states[at] ?? 'idle' }));
const job = (id: string, title: string, more: Partial<Job>): Job => ({ id: `job-${id}`, task: { identifier: `KV-${id}`, title }, state: 'run', flow: 'Đường ngắn', steps: steps('run'), asks: [], startedAt: ago(30), ...more });
const doing = (step: string, by: string, vi: string, en: string, minutes: number): Job['now'] => ({ step, role: by, words: w(vi, en), since: ago(minutes) });

const deploy: Ask = {
   id: 'ask-1', at: ago(3), step: 'g1', why: 'gate', commit: '4f1c2aa0b7d94c1e8a35f0d2c6b7e8f901234567', deploy: true,
   title: w('Cho deploy KV-131?', 'Deploy KV-131?'),
   text: w('Commit 4f1c2aa. Chỉ bạn bấm được nút này; agent không tự duyệt được.', 'Commit 4f1c2aa. Only you can press this; no agent can approve it.'),
   facts: [{ ok: true, words: w('Review code: đạt ở 4f1c2aa', 'Code review: passed at 4f1c2aa') }, { ok: false, words: w('Có đổi cơ sở dữ liệu: db/orders.sql', 'The database changes: db/orders.sql') }],
   options: [{ id: 'yes', main: true, label: w('Cho deploy', 'Deploy') }, { id: 'pr', label: w('Chỉ mở pull request', 'Only open the pull request') }, { id: 'stop', label: w('Dừng quy trình', 'Stop the flow') }],
};
// Only `pm.merge` answers it with a yes. VI: Chỉ `pm.merge` trả lời đồng ý được.
export const merge: Ask = {
   id: 'ask-3', at: ago(2), step: 'merge', why: 'gate', commit: '9b2d7c1e04a65f38bb21c0d9e7a4f6512c3d8e90', merge: { into: 'main', plus: 212, minus: 18 },
   title: w('Gộp KV-140 vào main?', 'Merge KV-140 into main?'),
   text: w('Commit 9b2d7c1. Chỉ nút Gộp trong Flowie trên máy tính này gộp được.', 'Commit 9b2d7c1. Only the Merge button in Flowie on this computer merges it.'),
   facts: [{ ok: true, words: w('Review code: đạt ở 9b2d7c1', 'Code review: passed at 9b2d7c1') }, { ok: true, tech: true, words: w('7 file đổi từ lúc bắt đầu', '7 files changed since the start') }, { ok: true, tech: true, words: w('+212 −18 dòng', '+212 −18 lines') }, { ok: true, words: w('Không xung đột với main', 'No conflict with main') }],
   options: [{ id: 'back', label: w('Trả lại Code', 'Back to Code') }, { id: 'stop', label: w('Dừng quy trình', 'Stop the flow') }],
};
const limit: Ask = {
   id: 'ask-2', at: ago(8), step: 'c1', why: 'limit', title: w('Code hết lượt dùng. Ai làm tiếp?', 'Code is out of usage. Who goes on?'), text: w('Phần đã làm còn nguyên trong worktree.', 'What was done is still in the worktree.'), facts: [],
   options: [{ id: 'agent:codex', main: true, label: w('Codex làm tiếp', 'Codex goes on') }, { id: 'wait', label: w('Chờ tới 14:00', 'Wait until 14:00') }],
};
const rounds: Ask = {
   id: 'ask-3', at: ago(5), step: 'c1', why: 'rounds', title: w('Đã 3 vòng mà chưa đạt. Làm gì tiếp?', '3 rounds and still not good enough. What next?'), text: w('Review code vẫn chưa đạt.', 'Code review is still not satisfied.'), facts: [], said: 'Đơn đổi trả bị đếm hai lần (orders/total.ts:41).',
   options: [{ id: 'more', main: true, label: w('Cho Code thêm một vòng', 'One more round for Code') }, { id: 'me', label: w('Tôi tự xử lý', 'I will deal with it') }, { id: 'stop', label: w('Dừng quy trình', 'Stop the flow') }],
};

export const plan = (id: string, title: string, more: Partial<Plan> = {}): Plan => ({
   id: `plan-${id}`, rev: 1, hash: `hash-${id}-1`, at: ago(2), task: { identifier: `KV-${id}`, title }, goal: 'Thêm bộ lọc theo ngày vào trang Đơn hàng, giữ bộ lọc khi tải lại trang.', flow: 'Đường ngắn',
   todo: ['Thêm hai ô Từ ngày và Đến ngày trên bảng đơn', 'Ghi khoảng ngày vào địa chỉ trang để tải lại vẫn còn'],
   steps: SHORT.map(([step, kind]) => ({ id: step, kind, name: nameOf({ kind, name: '' }), agent: KINDS[kind].agent, access: KINDS[kind].access, ...(kind === 'rc' && { rounds: 3 }), brief: kind === 'gate' ? '' : 'Đọc trang Đơn hàng rồi làm theo phạm vi đã nêu.' })),
   files: ['src/orders/list.tsx', 'src/orders/filter.ts'], state: 'open', ...more,
});
const room = (more: Partial<PmRoom>): PmRoom => ({ desk: 'repo::C:/work/shop', source: { branch: 'main', commit: '9b2d7c1e04a65f38bb21c0d9e7a4f6512c3d8e90', at: ago(4), locked: 'yes' }, on: 'github', pm: { chatId: 'pm-chat', agent: 'claude', state: 'rest' }, most: 2, commands: 'ask', team, plans: [], jobs: [], ...more });

const working = [
   job('140', 'Bảng phí giao hàng theo vùng', { now: doing('c1', 'code', 'Đang sửa file', 'Changing files', 12), branch: 'kv-140-fee' }),
   job('131', 'Khách huỷ được đơn trước khi giao', { steps: steps('done', 'run'), now: doing('rc', 'rc', 'Đang đọc lại phần huỷ đơn', 'Reading the cancelling again', 4), branch: 'kv-131-cancel' }),
   job('152', 'Lọc đơn theo ngày', { state: 'queue', place: 1, steps: steps('idle'), startedAt: undefined }),
];
const choose = (code: Partial<PlanStep>) => room({ commands: undefined, plans: [plan('152', 'Lọc đơn theo ngày')].map((one) => ({ ...one, steps: one.steps.map((step) => (step.kind === 'code' ? { ...step, ...code } : step)) })) });
export const ROOMS = {
   first: room({ pm: { agent: 'claude', state: 'new' } }),
   working: room({ jobs: working }),
   // The person has not chosen yet how commands run. VI: Người dùng chưa chọn cách chạy lệnh.
   choose: choose({ alone: 'auto' }),
   // The same with Codex, which then asks before a change of a file too, and with an agent that asks whatever is chosen.
   // VI: Cũng vậy với Codex, khi đó nó hỏi cả lúc sửa file, và với một agent luôn hỏi dù chọn cách nào.
   chooseCodex: choose({ agent: 'codex', access: 'ask', alone: 'edit' }),
   chooseAsks: choose({ agent: 'antigravity', asks: true }),
   // No task yet, and the small flow, which has no deploy. VI: Chưa có task, và quy trình nhỏ, vốn không có bước deploy.
   small: room({ flowie: 'Shop', plans: [plan('160', 'Đổi chữ trên nút Đặt hàng', { task: { title: 'Đổi chữ trên nút Đặt hàng' }, goal: 'Nút Đặt hàng ghi “Mua ngay”.', todo: ['Đổi chữ trên nút ở trang giỏ hàng'], flow: 'Việc nhỏ', newTask: 'Shop', files: ['src/cart/button.tsx'], steps: plan('160', '').steps.slice(0, 2).map((step) => (step.kind === 'rc' ? { ...step, name: { vi: 'Review nhanh', en: 'Quick review' } } : step)) })] }),
   // The second version of a plan: one line of work and the goal are new. VI: Bản thứ hai của một kế hoạch: một dòng việc và mục tiêu là mới.
   changed: room({ plans: [plan('152', 'Lọc đơn theo ngày', { rev: 2, hash: 'hash-152-2', goal: 'Thêm bộ lọc theo ngày đặt vào trang Đơn hàng.', mind: ['Đơn đặt trước 2026 chỉ có ngày, không có giờ.'], before: { goal: 'Thêm bộ lọc theo ngày vào trang Đơn hàng, giữ bộ lọc khi tải lại trang.', todo: ['Thêm hai ô Từ ngày và Đến ngày trên bảng đơn', 'Nhớ bộ lọc trên máy của người dùng'] } })] }),
   // Its bot has said nothing for a while, in the second round. VI: Bot của nó im lặng đã lâu, ở vòng hai.
   quiet: room({ jobs: [job('140', 'Bảng phí giao hàng theo vùng', { round: 2, now: { ...doing('c1', 'code', 'Đang sửa file', 'Changing files', 22)!, quiet: ago(9) } }), job('131', 'Khách huỷ được đơn trước khi giao', { steps: steps('done', 'run'), now: doing('rc', 'rc', 'Đang đọc lại phần huỷ đơn', 'Reading the cancelling again', 4) })] }),
   done: room({ jobs: [job('131', 'Khách huỷ được đơn trước khi giao', { state: 'done', goal: 'Khách tự huỷ đơn khi đơn chưa giao.', steps: steps('done', 'done', 'done', 'done'), round: 2, startedAt: ago(48), endedAt: ago(1), branch: 'kv-131-cancel', pull: { number: 12, url: 'https://github.com/acme/shop/pull/12', state: 'merged', into: 'main' } })] }),
   stale: room({ source: { branch: 'main', commit: '9b2d7c1e04a65f38bb21c0d9e7a4f6512c3d8e90', at: ago(190), why: 'offline', locked: 'unknown' } }),
   folder: room({ source: { branch: 'main', why: 'folder', behind: 14 }, plans: [plan('152', 'Lọc đơn theo ngày')] }),
   plan: room({ plans: [plan('152', 'Lọc đơn theo ngày')], jobs: working.slice(0, 1) }),
   twoPlans: room({ plans: [plan('152', 'Lọc đơn theo ngày'), plan('147', 'Trang đơn hàng mở chậm', { goal: 'Tải đơn theo trang, 50 đơn mỗi lần.' })] }),
   approve: room({ jobs: [job('131', 'Khách huỷ được đơn trước khi giao', { state: 'ask', steps: steps('done', 'done', 'ask'), asks: [deploy], branch: 'kv-131-cancel' }), working[0]!] }),
   trouble: room({ jobs: [job('140', 'Bảng phí giao hàng theo vùng', { state: 'ask', steps: steps('limit'), asks: [limit] }), job('147', 'Trang đơn hàng mở chậm', { state: 'ask', steps: steps('ask', 'fail'), asks: [rounds] })] }),
   pmLimit: room({ pm: { chatId: 'pm-chat', agent: 'claude', state: 'limit', resetsAt: NOW + 3_600_000, other: 'codex' }, jobs: working }),
   // It goes on by itself: nobody is asked. VI: Nó tự đi tiếp: không hỏi ai.
   alone: room({ jobs: [job('140', 'Bảng phí giao hàng theo vùng', { steps: steps('limit'), asks: [{ ...limit, id: 'ask-4', until: NOW + 3_600_000, title: w('Code hết lượt dùng, tự làm tiếp lúc 14:00', 'Code is out of usage and goes on by itself at 14:00'), options: [limit.options[0]!, { id: 'again', label: w('Thử lại ngay', 'Try again now') }, { id: 'stop', label: w('Dừng quy trình', 'Stop the flow') }] }] })] }),
   // The PM cannot run, so its bot asks the person. VI: PM không chạy được nên bot của nó hỏi người dùng.
   asksYou: room({ pm: { chatId: 'pm-chat', agent: 'claude', state: 'failed', signedOut: true }, jobs: [job('140', 'Bảng phí giao hàng theo vùng', { state: 'ask', steps: steps('ask').map((one, at) => (at ? one : { ...one, card: 'card-9', question: 'Phí giao ra đảo tính thế nào?' })) })] }),
   paused: room({ jobs: [job('152', 'Lọc đơn theo ngày', { now: doing('c1', 'code', 'Đang thêm bộ lọc', 'Adding the filter', 2) }), job('147', 'Trang đơn hàng mở chậm', { state: 'paused', paused: 'room' }), job('131', 'Khách huỷ được đơn trước khi giao', { state: 'paused', paused: 'person', steps: steps('done', 'idle') })] }),
   // Two jobs that meet, one that begins after another, and one led by its own chat as before the PM.
   // VI: Hai việc đụng nhau, một việc bắt đầu sau việc khác, và một việc do chat riêng dẫn như trước khi có PM.
   mixed: room({ most: 3, jobs: [{ ...working[0]!, overlaps: [{ job: 'job-131', task: working[1]!.task, files: ['src/orders/total.ts'] }] }, working[1]!, job('128', 'Đổi mẫu hoá đơn', { lead: 'old-lead', flow: 'Đầy đủ' }), job('155', 'Gửi mail khi huỷ đơn', { state: 'queue', place: 1, after: 'job-131', steps: steps('idle'), startedAt: undefined })] }),
} satisfies Record<string, PmRoom>;

export const JOURNAL: RoomLine[] = [
   { n: 1, at: ago(40), kind: 'say', text: 'KV-152 làm thế nào?' },
   { n: 2, at: ago(39), kind: 'said', text: 'Việc này chỉ chạm trang Đơn hàng. Kế hoạch ở thẻ dưới, bạn xem rồi nói “làm đi”.' },
   { n: 3, at: ago(39), kind: 'plan', plan: plan('152', 'Lọc đơn theo ngày') },
   { n: 4, at: ago(38), kind: 'say', text: 'làm đi' },
   { n: 5, at: ago(38), kind: 'plan-end', plan: 'plan-152', how: 'agreed', consent: { how: 'words', words: 'làm đi', by: 'desktop' } },
   { n: 6, at: ago(38), kind: 'job', job: 'job-152', task: { identifier: 'KV-152', title: 'Lọc đơn theo ngày' }, what: 'began' },
   { n: 7, at: ago(12), kind: 'note', job: 'job-152', words: w('Review bị ngắt, Flowie đã cho chạy lại.', 'The review was cut off, Flowie started it again.') },
   { n: 8, at: ago(3), kind: 'ask', job: 'job-131', ask: deploy },
];
