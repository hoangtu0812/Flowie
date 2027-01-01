// What the room of a desk's team says (DTD-2329), from the log of its runs and the runs as they are now. Nothing here is guessed: a
// message is an entry of the log, and what a bot is doing is the state of its step.
// VI: Phòng của đội ở một bàn nói gì (DTD-2329), lấy từ nhật ký các lần chạy và từ trạng thái hiện tại của chúng. Ở đây không đoán gì cả: mỗi
// VI: tin nhắn là một mục của nhật ký, và bot đang làm gì là trạng thái của bước nó giữ.
// The app on the phone is built with a copy of this file (apps/mobile/scripts/build-engines.mjs). VI: App điện thoại được dựng kèm một bản chép của file này (apps/mobile/scripts/build-engines.mjs).
import { KINDS, type StepKind, type Words } from '../ai/flow';
import type { Changed, FlowEntry } from '../ai/flow-log';
import type { Ask, RunView } from '../ai/flow-runs';

export type Step = RunView['steps'][number];
export type Member = Pick<Step, 'id' | 'kind' | 'name' | 'agent'>;

// In the room a step is a bot of the team. One that goes by the usual name of its kind has the team's name for it; a name the person gave stays.
// VI: Trong phòng, mỗi bước là một bot của đội. Bước mang tên mặc định thì có tên theo đội; tên người dùng tự đặt thì giữ nguyên.
const TEAM: Partial<Record<StepKind, Words>> = {
   in: { vi: 'PM', en: 'PM' }, ba: { vi: 'BA', en: 'BA' }, rc: { vi: 'Tester', en: 'Tester' }, rs: { vi: 'Bảo mật', en: 'Security' }, dep: { vi: 'DevOps', en: 'DevOps' },
};
export function teamName({ kind, name }: Pick<Member, 'kind' | 'name'>): Words {
   const coder = (one: string) => one.replace(/^Code(?=$| \d+$)/, 'Coder');
   if (kind === 'code') return { vi: coder(name.vi), en: coder(name.en) };
   const { vi, en } = KINDS[kind].name;
   return TEAM[kind] && name.vi === vi && name.en === en ? TEAM[kind] : name;
}
// A flow need not have a step for the lead, and the team always has one: the chat that leads the run.
// VI: Quy trình không nhất thiết có bước cho trưởng nhóm, còn đội thì luôn có: chính là chat dẫn lần chạy.
const LEAD = { id: '@lead', kind: 'in' as const, name: KINDS.in.name };
export const withLead = (steps: Member[], agent?: Member['agent']): Member[] => (steps.some(({ kind }) => kind === 'in') ? steps.map((one) => (one.kind === 'in' ? { ...one, agent } : one)) : [{ ...LEAD, agent }, ...steps]);
export function ledRun(run: RunView): RunView {
   const own: Step = { ...LEAD, icon: KINDS.in.icon, access: 'ask', what: '', state: 'done', chatId: run.lead, worktreeId: run.worktreeId };
   return { ...run, steps: withLead(run.steps, run.agent).map((one) => (one.id === LEAD.id ? { ...own, ...one } : (one as Step))) };
}
export const teamOf = <T extends Member>(steps: T[]) => steps.filter(({ kind }) => kind !== 'gate');

// The rows and columns of bots.svg. VI: Các hàng và cột của bots.svg.
const ROWS: Partial<Record<StepKind, number>> = { in: 0, ba: 1, rc: 4, rs: 5, dep: 6 };
const POSES = ['sleep', 'wait', 'work', 'talk', 'ask', 'back', 'done', 'bad'] as const;
export type Pose = (typeof POSES)[number];
export function cellOf(steps: Member[], id: string, pose: Pose): [column: number, row: number] {
   const step = steps.find((one) => one.id === id);
   const row = step?.kind === 'code' ? (steps.find(({ kind }) => kind === 'code') === step ? 2 : 3) : ((step && ROWS[step.kind]) ?? 7);
   return [POSES.indexOf(pose), row];
}
export const pictureAt = (steps: Member[], id: string, pose: Pose) => cellOf(steps, id, pose).map((at) => `${((at / 7) * 100).toFixed(3)}%`).join(' ');

export type Tone = '' | 'run' | 'ask' | 'ok' | 'bad';
export type Now = { words: Words; tone: Tone; pose: Pose };
const list = (names: string[], and: string) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${and} ${names.at(-1)}`);
// How a room calls its bots: the team's names, or in the PM's room those the flow gives them. VI: Phòng gọi các bot thế nào: tên theo đội, hoặc trong phòng PM là tên mà quy trình đặt.
export type Naming = (one: Pick<Member, 'kind' | 'name'>) => Words;
export const flowName: Naming = (one) => (one.kind === 'in' ? teamName(one) : one.name);
export const namesOf = (steps: Member[], name: Naming = teamName): Words => ({ vi: list(steps.map((one) => name(one).vi), 'và'), en: list(steps.map((one) => name(one).en), 'and') });
export const busyIn = ({ steps }: RunView) => steps.filter(({ kind, state }) => kind !== 'in' && kind !== 'gate' && state === 'run');
export const roundsOf = ({ links }: Pick<RunView, 'links'>) => Math.max(0, ...links.map(({ kind, rounds }) => (kind === 'fail' && rounds) || 0));
const DECIDE: Record<Ask['why'], Words> = {
   gate: { vi: 'chờ bạn duyệt', en: 'waits for your approval' }, start: { vi: 'chờ bạn duyệt', en: 'waits for your approval' },
   rounds: { vi: 'chờ bạn chọn làm tiếp hay dừng', en: 'waits for you to go on or stop' }, limit: { vi: 'chờ bạn chọn ai làm tiếp', en: 'waits for you to choose who goes on' },
   stuck: { vi: 'chờ bạn chọn làm tiếp hay dừng', en: 'waits for you to go on or stop' },
};
const now = (vi: string, en: string, tone: Tone, pose: Pose): Now => ({ words: { vi, en }, tone, pose });
const low = (words: Words): Words => ({ vi: words.vi.charAt(0).toLowerCase() + words.vi.slice(1), en: words.en.charAt(0).toLowerCase() + words.en.slice(1) });

export const ASLEEP = now('ngủ', 'asleep', '', 'sleep');
// What a bot is doing. VI: Một bot đang làm gì.
export function nowOf(run: RunView, step: Step): Now {
   const [ask] = run.asks;
   const deploys = !!ask?.deploy;
   if (step.kind === 'in') {
      if (run.endedAt) return run.state === 'done' ? now('xong việc', 'finished', '', 'done') : now('đã dừng', 'stopped', '', 'sleep');
      if (run.broken) return now('chờ bạn cho chạy lại', 'waits for you to run it again', 'ask', 'ask');
      if (deploys) return now('đã giao xong việc', 'all work given out', '', 'wait');
      if (ask) return { words: DECIDE[ask.why], tone: 'ask', pose: 'ask' };
      const { vi, en } = namesOf(busyIn(run));
      return vi ? now(`chờ ${vi} báo lại`, `waits for ${en}`, '', 'wait') : now('đang điều phối', 'leading', 'run', 'work');
   }
   if (step.state === 'ask' || (deploys && step.kind === 'dep' && step.state === 'idle')) return step.kind === 'dep' ? now('chờ bạn duyệt deploy', 'waits for you to approve the deploy', 'ask', 'ask') : now('cần bạn', 'needs you', 'ask', 'ask');
   if (step.state === 'run') return now('đang làm', 'working', 'run', 'work');
   if (step.state === 'limit') return { ...now('hết hạn mức', 'out of usage', 'ask', 'back'), ...(step.note && { words: low(step.note) }) };
   if (step.state === 'fail') return run.broken ? now('dừng vì lỗi', 'stopped by an error', 'bad', 'bad') : now('chưa đạt, đã trả lại', 'not good enough, sent back', 'bad', 'bad');
   // It rests once a later step began. VI: Nó nghỉ khi một bước sau đã bắt đầu.
   if (step.state === 'done') return now('xong', 'done', 'ok', run.steps.some(({ startedAt = 0 }) => startedAt > (step.endedAt ?? 0)) ? 'sleep' : 'done');
   if (step.state === 'skip') return now('không cần cho task này', 'not needed here', '', 'sleep');
   if (run.endedAt) return ASLEEP;
   if (step.note) return { words: low(step.note), tone: '', pose: 'wait' };
   return run.round > 1 && KINDS[step.kind].access === 'read' ? now('chờ kiểm lại', 'waits to check again', '', 'wait') : now('ngủ, chưa tới lượt', 'asleep, not its turn yet', '', 'sleep');
}

// Where a task stands or how it ended, for the line over it and the list of tasks. VI: Một task đang ở đâu hoặc đã kết thúc thế nào, cho vạch phía trên nó và danh sách task.
export function standing(run: Pick<RunView, 'state'> & Partial<Pick<RunView, 'broken' | 'round' | 'links' | 'asks'>>, log: FlowEntry[] = []): { words: Words; tone: Tone } {
   if (run.state === 'stopped') return { words: { vi: 'bạn đã dừng', en: 'stopped by you' }, tone: '' };
   if (run.state === 'done') {
      const allowed = log.findLast((one) => one.kind === 'answer' && log.some((other) => other.kind === 'ask' && other.ask.id === one.ask && other.ask.deploy));
      if (allowed?.kind !== 'answer') return { words: { vi: 'đã xong', en: 'done' }, tone: 'ok' };
      return { words: allowed.option === 'pr' ? { vi: 'đã xong, không deploy', en: 'done, not deployed' } : { vi: 'đã deploy', en: 'deployed' }, tone: 'ok' };
   }
   if (run.broken) return { words: { vi: 'dừng vì lỗi', en: 'stopped by an error' }, tone: 'bad' };
   if (run.asks?.length) return { words: { vi: 'cần bạn', en: 'needs you' }, tone: 'ask' };
   const most = run.links ? roundsOf({ links: run.links }) : 0;
   return { words: most ? { vi: `đang chạy, vòng ${run.round}/${most}`, en: `running, round ${run.round}/${most}` } : { vi: 'đang chạy', en: 'running' }, tone: 'run' };
}

// `to` without a name is the person. `took`: the brief started the bot, so it has it. `text` is what an agent or the person wrote, or words of Flowie.
// VI: `to` không có tên nào là người dùng. `took`: đề bài đã mở bot đó, nên nó đã nhận. `text` là lời agent hay người dùng viết, hoặc chữ của Flowie.
export type Talk = { key: string; n: number; at: number } & (
   | { kind: 'line'; icon: 'give' | 'skip' | 'again' | 'back' | 'gone' | 'done' | 'stopped'; words: Words; tone?: 'ok' }
   | { kind: 'bot'; from: string; to: string[]; text: string | Words; tag?: Words; took?: true; commit?: string; changed?: Changed; link?: string }
   | { kind: 'me'; to?: string; text: string | Words; quote?: { from: string; words: Words }; phone?: string; unsent?: true }
);
export function membersIn(log: FlowEntry[]): Member[] {
   const start = log.find((one) => one.kind === 'start');
   return withLead(start?.steps ?? [], start?.agent);
}
// A link an agent wrote. It says nothing of the pull request but where it is. VI: Link do agent viết. Nó không nói gì về pull request ngoài chỗ của nó.
export const pullLink = (text = '') => /https:\/\/[^\s<>()[\]"'`]+\/(?:pull|pullrequest|merge_requests)\/\d+/i.exec(text)?.[0];

export function talksOf(log: FlowEntry[], name: Naming = teamName): Talk[] {
   const steps = membersIn(log);
   const lead = steps.find(({ kind }) => kind === 'in')?.id ?? '';
   const named = (id: string) => {
      const step = steps.find((one) => one.id === id);
      return step ? name(step) : { vi: id, en: id };
   };
   const all = (ids: string[]) => namesOf(steps.filter(({ id }) => ids.includes(id)), name);
   const asks = new Map<string, Ask>();
   const talks: Talk[] = [];
   // What the lead says as it hands work out repeats the work it gave, so it is left to the lead's own chat, unless it answers the person.
   // VI: Lời trưởng nhóm nói khi vừa giao việc chỉ lặp lại việc đã giao, nên nó nằm ở chat riêng của trưởng nhóm, trừ khi đó là câu trả lời người dùng.
   let gave = false;
   // A pull request has its card once. VI: Mỗi pull request chỉ có một thẻ.
   const linked = new Set<string>();
   const linkOf = (text?: string) => {
      const link = pullLink(text);
      if (!link || linked.has(link)) return undefined;
      linked.add(link);
      return link;
   };
   for (const one of log) {
      const base = { key: String(one.n), n: one.n, at: one.at };
      const line = (icon: Extract<Talk, { kind: 'line' }>['icon'], vi: string, en: string, tone?: 'ok') => talks.push({ ...base, kind: 'line', icon, words: { vi, en }, tone });
      switch (one.kind) {
         case 'start': {
            const what = one.task.identifier || one.task.title;
            line('give', `Bạn giao ${what} cho đội. Quy trình ${one.flow}.`, `You gave ${what} to the team. Flow: ${one.flow}.`);
            break;
         }
         case 'brief': {
            gave = true;
            // The same words to several bots, one after another, are one message. VI: Cùng một lời giao cho nhiều bot liên tiếp là một tin.
            const last = talks.at(-1);
            if (last?.kind === 'bot' && last.took && last.text === one.text) last.to.push(one.step);
            else talks.push({ ...base, kind: 'bot', from: lead, to: [one.step], text: one.text, took: true });
            break;
         }
         case 'report': {
            const { step, text, verdict, commit, changed } = one;
            const at = commit ? commit.slice(0, 7) : '';
            const plain: Words = verdict === 'fail' ? { vi: 'Chưa đạt.', en: 'Not good enough.' } : verdict === 'pass' ? { vi: `Đạt${at && ` ở commit ${at}`}.`, en: `Passed${at && ` at commit ${at}`}.` } : { vi: 'Xong.', en: 'Done.' };
            talks.push({ ...base, kind: 'bot', from: step, to: step === lead ? [] : [lead], text: text || plain, link: linkOf(text), ...(verdict === 'fail' && { tag: { vi: 'Chưa đạt', en: 'Not good enough' } }), ...(changed?.files.length && { commit: at, changed }) });
            break;
         }
         case 'broke':
         case 'limit':
            talks.push({ ...base, kind: 'bot', from: one.step, to: [lead], tag: one.kind === 'limit' ? { vi: 'Hết hạn mức', en: 'Out of usage' } : { vi: 'Dừng', en: 'Stopped' }, text: one.note ?? { vi: 'Phiên của bot dừng vì lỗi.', en: 'The session of this bot stopped by an error.' } });
            break;
         case 'skip':
         case 'redo':
         case 'again': {
            const { vi, en } = named(one.step);
            const more = (lang: keyof Words) => (one.note ? `: ${one.note[lang]}` : '.');
            if (one.kind === 'skip') line('skip', `Bỏ qua ${vi}${more('vi')}`, `${en} is passed over${more('en')}`);
            else if (one.kind === 'redo') line('again', `${vi} phải làm lại${more('vi')}`, `${en} has to do it again${more('en')}`);
            else line('again', `${vi} làm tiếp${more('vi')}`, `${en} goes on${more('en')}`);
            break;
         }
         case 'back': {
            const [from, to] = [all(one.from), all(one.to)];
            line('back', `${from.vi || 'Bạn'} trả lại cho ${to.vi} để sửa, vòng ${one.round}.`, `${from.en || 'You'} sent it back to ${to.en}, round ${one.round}.`);
            break;
         }
         case 'ask':
            asks.set(one.ask.id, one.ask);
            break;
         case 'answer': {
            const ask = asks.get(one.ask);
            const phone = one.by === 'desktop' ? undefined : one.by.replace(/^phone: /, '');
            const from = ask?.deploy ? (steps.find(({ kind }) => kind === 'dep')?.id ?? lead) : lead;
            talks.push({ ...base, kind: 'me', to: from, text: one.label ?? one.option, phone, ...(ask && { quote: { from, words: ask.title } }) });
            break;
         }
         case 'gone': {
            const { vi, en } = asks.get(one.ask)?.title ?? { vi: '', en: '' };
            line('gone', `Câu hỏi “${vi}” không còn, vì code đã đổi.`, `“${en}” is no longer asked, as the code changed.`);
            break;
         }
         case 'say':
            if (one.by && one.step) {
               talks.push({ ...base, kind: 'bot', from: lead, to: [one.step], text: one.text });
               break;
            }
            if (!one.step) gave = false;
            talks.push({ ...base, kind: 'me', to: one.step ?? lead, text: one.text });
            break;
         case 'unsent':
            if (one.by) talks.push({ ...base, kind: 'bot', from: lead, to: [one.step], text: one.text, tag: { vi: 'Chưa tới nơi', en: 'Never arrived' } });
            else talks.push({ ...base, kind: 'me', to: one.step, text: one.text, unsent: true });
            break;
         case 'said':
            if (one.step || !gave) talks.push({ ...base, kind: 'bot', from: one.step ?? lead, to: one.to && one.step ? [lead] : [], text: one.text, link: linkOf(one.text) });
            if (!one.step) gave = false;
            break;
         case 'end':
            if (one.how === 'done') line('done', 'Task đã xong.', 'The task is done.', 'ok');
            else line('stopped', 'Bạn đã dừng task này. Phần đã làm vẫn còn trong worktree.', 'You stopped this task. What was done is still in the worktree.');
      }
   }
   return talks;
}

// The first words of a long message, without its marks; none when it is all there. VI: Phần đầu của một tin dài, bỏ ký hiệu định dạng; không có khi tin đã hiện đủ.
const MOST = 280;
const bare = (text: string) => text.replace(/^\s*(?:#{1,6}|>)\s+/gm, '').replace(/\*\*|__|`/g, '').trim();
export function shortOf(text: string): string | undefined {
   const whole = bare(text);
   const start = whole.split(/\n\s*\n/)[0]!;
   if (start === whole && start.length <= MOST) return whole === text.trim() ? undefined : /```|^\s*(?:[-*]|\d+\.|\|)\s/m.test(text) ? whole : undefined;
   return start.length <= MOST ? start : `${start.slice(0, MOST).replace(/\s+\S*$/, '')}…`;
}

// The files of a task over all its rounds, the lines of each added up. VI: Các file của một task qua mọi vòng, cộng dồn số dòng của từng file.
export function filesOf(log: FlowEntry[]) {
   const files = new Map<string, { path: string; plus: number; minus: number }>();
   let more = 0;
   for (const one of log) {
      if (one.kind !== 'report' || !one.changed) continue;
      more = Math.max(more, one.changed.more ?? 0);
      for (const { path, plus, minus } of one.changed.files) {
         const had = files.get(path);
         files.set(path, { path, plus: (had?.plus ?? 0) + plus, minus: (had?.minus ?? 0) + minus });
      }
   }
   return { files: [...files.values()], more };
}

// Whom a message is for: the bot named first with @, else the lead. The name itself is not sent when the message begins with it.
// VI: Tin nhắn gửi cho ai: bot được gọi tên bằng @ đầu tiên, không thì trưởng nhóm. Tên đứng đầu tin thì không gửi đi.
export function addressed(text: string, bots: { id: string; name: string }[]) {
   const words = text.toLowerCase();
   const found = bots
      .map((bot) => ({ ...bot, at: words.search(new RegExp(`(?<![\\p{L}\\d])@${bot.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\d])`, 'u')) }))
      .filter(({ at }) => at >= 0)
      .toSorted((one, other) => one.at - other.at)[0];
   if (!found) return { text: text.trim() };
   const rest = text.slice(0, found.at).trim() ? text.trim() : text.slice(found.at + found.name.length + 1).replace(/^[\s,:]+/, '').trim();
   return { id: found.id, text: rest };
}
