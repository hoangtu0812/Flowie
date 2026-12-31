// What of this computer can go to a colleague (DTD-2422): part of an agent's chat, a diff, a file, what a command printed. Each opens the review
// (ShareDialog.tsx), and only the button there sends. Nothing outside this window can open or press it: agents and the `flowie` command have no
// way to Chat (people.ts).
// VI: Những gì của máy này gửi được cho đồng nghiệp (DTD-2422): đoạn chat của agent, diff, tệp, kết quả một lệnh. Mỗi thứ mở bước xem lại
// VI: (ShareDialog.tsx), và chỉ nút ở đó mới gửi. Không gì ngoài cửa sổ này mở hay bấm được nó: agent và lệnh `flowie` không có đường nào tới Chat
// VI: (people.ts).
import { create } from 'zustand';
import type { Words } from '../ai/secrets';
import { isQuiet } from '../ai/turn';
import { DESK, type Tab } from '../ai/types';
import { api } from './api';
import { isCommand } from './chat/activity';
import { describeTool } from './chat/tools';
import { codeWords } from './command-words';
import { terminalCommands, type Command } from './commands';
import { usePeople } from './people';
import { agentWord, say, showFailure, showProblem, useApp, useChats, worktreeById } from './store';
import { tabTitle } from './Tile';

export type ShareKind = 'agent' | 'diff' | 'file' | 'terminal';
export const KINDS: Record<ShareKind, Words> = {
   agent: { vi: 'Đoạn chat agent', en: 'Part of an agent chat' },
   diff: { vi: 'Diff', en: 'Diff' },
   file: { vi: 'Tệp trong dự án', en: 'File of the project' },
   terminal: { vi: 'Kết quả terminal', en: 'Terminal output' },
};
// `file`: the name when this part goes alone. `read`: its words, asked for once it is chosen. VI: `file`: tên tệp khi chỉ gửi phần này. `read`: nội dung, chỉ xin khi được chọn.
export type SharePart = { key: string; who?: string; label: string; mono?: boolean; note?: string; file?: string; read: () => string | Promise<string> };
// `ending` says to the other Desktop what it is. VI: `ending` cho Desktop bên kia biết đó là gì.
export type Share = { kind: ShareKind; name: string; ending: string; head: string; parts: SharePart[]; pick: string[]; home: string; to?: string };
export const useShare = create<{ now?: Share; sent?: string }>(() => ({}));
export const useCanShare = () => usePeople(({ state }) => state.stage === 'open');

export function placeName(worktreeId: string) {
   const worktree = worktreeById(worktreeId);
   const project = useApp.getState().listings.find(({ repo }) => repo.id === worktree?.repoId)?.repo.displayName;
   return [project, worktree?.branch].filter(Boolean).join(' · ');
}
const open = (share: Omit<Share, 'home'>) => void api.app.about().then(({ home }) => useShare.setState({ now: { ...share, home } }), showProblem);
type To = { to?: string };

// The newest parts of a chat that can be chosen from; a chat can hold thousands. VI: Các phần mới nhất của chat được đưa ra để chọn; một chat có thể có hàng nghìn phần.
const MOST_PARTS = 200;
// `turn`: the end of the turn whose answer is meant, else the newest answer. VI: `turn`: chỗ kết thúc của lượt có câu trả lời cần gửi, không thì câu trả lời mới nhất.
export function shareChat(tab: Tab, { turn, to }: To & { turn?: string } = {}) {
   const chat = useChats.getState()[tab.chatId!];
   if (!chat) return;
   const root = worktreeById(tab.worktreeId)?.path;
   const me = usePeople.getState().state.me?.name ?? say({ vi: 'Tôi', en: 'Me' });
   let agent = chat.records.find((record) => record.kind === 'switch')?.from ?? chat.state.agent;
   let parts: (SharePart & { answer?: boolean })[] = [];
   let answer: string[] = [];
   for (const record of chat.records) {
      if (record.kind === 'switch') agent = record.to;
      else if (record.kind === 'user' && record.text) {
         answer = [];
         parts.push({ key: `user ${record.id}`, who: say({ vi: 'Bạn', en: 'You' }), label: record.text, read: () => `${me}: ${record.text}` });
      } else if (record.kind === 'text' && !record.parent && record.text && !isQuiet(record.text)) {
         const who = agentWord(agent);
         answer.push(`text ${record.id}`);
         parts.push({ key: `text ${record.id}`, who, label: record.text, read: () => `${who}: ${record.text}` });
      } else if (record.kind === 'tool' && !record.parent && record.done) {
         const { verb, target, added, removed } = describeTool(record.name, record.input, root, record.result, record.patch);
         const ran = isCommand(record.name);
         const counts = [added && `+${added}`, removed && `−${removed}`].filter(Boolean).join(' ');
         parts.push({
            key: `tool ${record.id}`, who: ran ? 'Ran' : verb, label: target, mono: true, note: ran && record.result ? say({ vi: 'có kết quả lệnh', en: 'with its output' }) : counts,
            read: () => (ran ? `$ ${target}\n${record.result ?? ''}`.trimEnd() : `[${verb}] ${target} ${counts}`.trimEnd()),
         });
      }
      if (record.kind === 'turn' && record.id === turn) break;
   }
   parts = parts.slice(-MOST_PARTS);
   // Its last answer only: what came before in the turn is there to be chosen. VI: Chỉ câu trả lời cuối: phần trước đó trong lượt vẫn có để chọn.
   const pick = answer.length ? answer.slice(-1) : parts.slice(-1).map(({ key }) => key);
   const name = tabTitle(tab);
   open({ kind: 'agent', name, ending: '.chat.txt', head: [name, agentWord(agent), placeName(tab.worktreeId)].filter(Boolean).join(' · '), parts, pick, to });
}

export async function shareDiff(worktreeId: string, { path, staged = false, to }: To & { path?: string; staged?: boolean } = {}) {
   const status = await api.git.status(worktreeId).catch(showProblem);
   if (!status) return;
   const parts = [...status.staged.map((change) => ({ change, staged: true })), ...status.unstaged.map((change) => ({ change, staged: false }))].map(({ change, staged }): SharePart => ({
      key: `${staged} ${change.path}`, label: change.path, mono: true, file: change.path.split('/').at(-1),
      note: [change.added && `+${change.added}`, change.removed && `−${change.removed}`, staged && 'staged'].filter(Boolean).join(' '),
      read: () => api.git.diff(worktreeId, change.path, staged).then(({ text }) => text.trimEnd()),
   }));
   const one = `${staged} ${path}`;
   if (!parts.length) return showFailure({ vi: 'Chưa có thay đổi nào chưa commit để gửi.', en: 'There is no uncommitted change to send.' });
   const place = placeName(worktreeId);
   // Many files are for the person to choose from. VI: Nhiều tệp thì để người dùng tự chọn.
   open({ kind: 'diff', name: worktreeById(worktreeId)?.branch || 'diff', ending: '.diff', head: place, parts, pick: path ? parts.filter(({ key }) => key === one).map(({ key }) => key) : parts.length > 30 ? [] : parts.map(({ key }) => key), to });
}
export function shareText({ kind, name, head, text, to }: To & { kind: 'diff' | 'terminal'; name: string; head: string; text: string }) {
   open({ kind, name, ending: kind === 'diff' ? '.diff' : '.log', head, parts: [{ key: 'all', label: name, read: () => text }], pick: ['all'], to });
}

export async function shareFile(worktreeId: string, path: string, { to }: To = {}) {
   const file = await api.files.open(worktreeId, path).catch(showProblem);
   if (!file) return;
   if (file.kind !== 'text') return showFailure({ vi: 'Ở đây chỉ gửi được tệp chữ. Tệp khác thì dùng nút Đính kèm trong Chat.', en: 'Only text files go this way. Use Attach in Chat for this one.' });
   const name = path.split('/').at(-1)!;
   open({ kind: 'file', name, ending: '', head: '', parts: [{ key: 'all', label: name, read: () => file.text }], pick: ['all'], to });
}

// What is selected in the terminal, else a command with what it printed: the one given, or the last. VI: Phần đang bôi chọn trong terminal, không thì một lệnh kèm kết quả: lệnh được nêu, hoặc lệnh cuối.
export function shareOutput(tab: Tab, { command, to }: To & { command?: Command } = {}) {
   const commands = terminalCommands.get(tab.id);
   const selected = command ? undefined : commands?.selected()?.trimEnd();
   const ran = command ?? commands?.last();
   if (!commands || (!selected && !ran)) return showFailure({ vi: 'Chưa có lệnh nào chạy xong trong terminal này. Bôi chọn phần muốn gửi rồi thử lại.', en: 'No command has finished in this terminal. Select what to send, then try again.' });
   const name = selected ? tabTitle(tab) : ran!.text;
   shareText({ kind: 'terminal', name, head: placeName(tab.worktreeId), text: selected || [`$ ${ran!.text}`, commands.output(ran!), ran!.code ? `(exit ${codeWords(ran!.code)})` : ''].filter(Boolean).join('\n'), to });
}

// Chats and terminals open now that have something to send. VI: Các chat và terminal đang mở có thứ để gửi.
export const chatsToShare = () => tabsNow().filter(({ chatId }) => chatId && !useChats.getState()[chatId]?.partial && useChats.getState()[chatId]?.records.some(({ kind }) => kind === 'text'));
export const terminalsToShare = () => tabsNow().filter(({ id, contentType }) => contentType === 'terminal' && terminalCommands.get(id)?.last());
const tabsNow = () => Object.values(useApp.getState().tabsByWorktree).flat();
export const inProject = (worktreeId: string) => worktreeId !== DESK;
