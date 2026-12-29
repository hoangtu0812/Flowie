// The words for what a flow can be set to, and for how two flows differ (DTD-2282). The drawing board and the phone (DTD-2284) both say them,
// so this knows no window: the caller brings the names of the agents.
// VI: Lời cho những gì đặt được trong một quy trình, và cho chỗ khác nhau của hai quy trình (DTD-2282). Bảng vẽ và điện thoại (DTD-2284) cùng dùng,
// VI: nên file này không biết tới cửa sổ nào: nơi gọi đưa vào tên các agent.
import type { Tier } from '../ai/accounts';
import { find, holds, KINDS, nameOf, type Flow, type FlowLink, type FlowStep, type StepAccess, type StepKind, type Words } from '../ai/flow';
import type { Field } from '../ai/flow-edit';

export const HINTS: Record<StepKind, Words> = {
   in: { vi: 'Đọc task, chia việc, viết đề bài', en: 'Reads the task, shares out the work, writes the briefs' },
   ba: { vi: 'Làm rõ yêu cầu trước khi code', en: 'Makes the request clear before any code' },
   code: { vi: 'Viết code và test trong worktree riêng', en: 'Writes code and tests in a worktree of its own' },
   rc: { vi: 'Đọc thay đổi, trả lại nếu chưa đạt', en: 'Reads the change, sends it back when not good enough' },
   rs: { vi: 'Phân quyền, lộ dữ liệu, khoá bí mật', en: 'Access checks, exposed data, secrets' },
   test: { vi: 'Test tự động và thử màn hình', en: 'Automatic tests and a look at the screens' },
   doc: { vi: 'Tài liệu, ghi chú phát hành', en: 'Documents, release notes' },
   cmd: { vi: 'Build, chờ CI, script của dự án', en: 'A build, waiting for CI, a script of the project' },
   gate: { vi: 'Quy trình dừng lại chờ bạn bấm', en: 'The flow stops until you press' },
   dep: { vi: 'Luôn cần bạn duyệt trước khi chạy', en: 'Always needs your approval before it starts' },
   own: { vi: 'Bạn đặt tên, chọn icon, viết hướng dẫn', en: 'You name it, choose its icon, write the instructions' },
};
// The name of each choice, then what it means. VI: Tên của mỗi lựa chọn, rồi ý nghĩa của nó.
export const LINK_WORDS: Record<FlowLink['kind'], [Words, Words]> = {
   ok: [{ vi: 'Khi xong', en: 'When done' }, { vi: 'Bước trước xong và đạt thì đi tiếp', en: 'Goes on when the step before is done and good' }],
   fail: [{ vi: 'Khi chưa đạt', en: 'When not good enough' }, { vi: 'Trả việc lại để sửa, có giới hạn số vòng', en: 'Sends the work back, a limited number of rounds' }],
   if: [{ vi: 'Theo điều kiện', en: 'On a condition' }, { vi: 'Trưởng nhóm xét điều kiện bạn viết', en: 'The lead judges the condition you write' }],
};
export const ACCESS_WORDS: Record<StepAccess, [Words, Words]> = {
   read: [{ vi: 'Chỉ đọc', en: 'Read only' }, { vi: 'Đọc mã, không sửa được gì', en: 'Reads the code, changes nothing' }],
   ask: [{ vi: 'Hỏi trước', en: 'Ask first' }, { vi: 'Hỏi trước khi sửa file và chạy lệnh', en: 'Asks before it changes files or runs commands' }],
   edit: [{ vi: 'Tự sửa file', en: 'Edit files' }, { vi: 'Tự sửa file trong worktree, lệnh khác vẫn hỏi', en: 'Changes files in the worktree, asks for commands' }],
   auto: [{ vi: 'Tự động', en: 'Automatic' }, { vi: 'Tự duyệt lệnh an toàn, chặn hoặc hỏi lệnh rủi ro', en: 'Allows safe commands, blocks or asks about risky ones' }],
   full: [{ vi: 'Toàn quyền', en: 'Full access' }, { vi: 'Không bao giờ hỏi. Chỉ dùng với task bạn tin', en: 'Never asks. Only for tasks you trust' }],
};
export const TIER_WORDS: Record<Tier, Words> = {
   cheap: { vi: 'Nhanh, rẻ', en: 'Quick, cheap' }, good: { vi: 'Việc hằng ngày', en: 'Everyday work' },
   strong: { vi: 'Việc khó', en: 'Hard work' }, strongest: { vi: 'Mạnh nhất, tốn nhất', en: 'Strongest, costs most' },
};
export const FIELD_NAMES: Record<Field, Words> = {
   kind: { vi: 'Loại', en: 'Kind' }, name: { vi: 'Tên', en: 'Name' }, icon: { vi: 'Icon', en: 'Icon' }, agent: { vi: 'Agent', en: 'Agent' }, model: { vi: 'Model', en: 'Model' }, tier: { vi: 'Bậc model', en: 'Model tier' },
   effort: { vi: 'Mức suy nghĩ', en: 'Thinking' }, access: { vi: 'Quyền', en: 'Access' }, when: { vi: 'Khi nào chạy', en: 'When it runs' }, join: { vi: 'Nhiều nhánh vào', en: 'Several branches in' },
   hold: { vi: 'Chờ bạn duyệt', en: 'Waits for you' }, what: { vi: 'Hướng dẫn', en: 'Instructions' },
};
export const FAIL_WORDS = (rounds = 3): Words => ({ vi: `Chưa đạt · tối đa ${rounds} vòng`, en: `Not good enough · ${rounds} rounds at most` });

/* ---- how two flows differ ---- */
type Named = (agent: string) => string;
export function valueOf(step: FlowStep, field: Field, lang: keyof Words, named: Named): string {
   const either = (on: boolean, yes: Words, no: Words) => (on ? yes : no)[lang];
   if (field === 'agent') return step.agent ? named(step.agent) : '–';
   if (field === 'access') return ACCESS_WORDS[step.access][0][lang];
   if (field === 'tier') return step.tier ? TIER_WORDS[step.tier][lang] : '–';
   if (field === 'kind') return KINDS[step.kind].name[lang];
   if (field === 'when') return either(step.when === 'lead', { vi: 'Khi cần', en: 'When needed' }, { vi: 'Luôn chạy', en: 'Always' });
   if (field === 'join') return either(step.join === 'any', { vi: 'Nhánh đầu tiên xong', en: 'The first branch' }, { vi: 'Đợi mọi nhánh', en: 'All branches' });
   if (field === 'hold') return either(!!step.hold, { vi: 'Có', en: 'Yes' }, { vi: 'Không', en: 'No' });
   return String(step[field] ?? '') || '–';
}
export function lineOf(flow: Flow, id: string, lang: keyof Words) {
   const link = flow.links.find((one) => one.id === id)!;
   const how = link.kind === 'fail' ? FAIL_WORDS(link.rounds) : link.kind === 'if' ? { vi: `Nếu ${link.text}`, en: `If ${link.text}` } : LINK_WORDS.ok[0];
   return `${nameOf(find(flow, link.a)!)[lang]} → ${nameOf(find(flow, link.b)!)[lang]}: ${how[lang]}`;
}
export const runsOn = (flow: Flow, step: FlowStep, lang: keyof Words, named: Named) =>
   [step.agent && named(step.agent), step.agent && step.tier && TIER_WORDS[step.tier][lang], step.agent && ACCESS_WORDS[step.access][0][lang], step.when === 'lead' && valueOf(step, 'when', lang, named), holds(flow, step) && { vi: 'chờ bạn duyệt', en: 'waits for you' }[lang]].filter(Boolean).join(' · ');
