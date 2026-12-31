// What each open tab is doing, in one line, for the list of the "Tabs at the side" layout (DTD-2158). Every part reads what the app
// already keeps, so a line changes as soon as its agent, command or count does. Only Git is asked: the desk in sight as often as
// its terminals' bars ask, the others once a minute and when something there ends.
// VI: Mỗi tab đang mở đang làm gì, gói trong một dòng, cho danh sách của bố cục "Tab bên cạnh" (DTD-2158). Mỗi phần đọc thứ app đã có
// VI: sẵn, nên dòng đổi ngay khi agent, lệnh hay con số của nó đổi. Chỉ Git là phải hỏi: bàn đang xem thì hỏi dày như thanh của các
// VI: terminal, bàn khác thì mỗi phút một lần và khi có gì ở đó vừa xong.
import type { ComponentType } from 'react';
import { DESK, type ChatRecord, type Tab, type TabContent } from '../ai/types';
import { NO_PAGE, useBrowser } from './browser';
import { doing } from './chat/ChatPane';
import { runningStep } from './chat/activity';
import { describeTool } from './chat/tools';
import { useFolders, useShells } from './commands';
import { STALE, useHead, worktreeOf } from './git-status';
import { runsAt, useFlows, useRoom } from './flows';
import { needsYou } from './inbox';
import { plain } from './palette-match';
import { usePeople } from './people';
import { checksSummary } from './RightPanels';
import { landing } from './desk-of';
import { detailIn, linkOf, placeOf, useApp, useChats, useSay, worktreeById, type ChatView } from './store';
import { shownTasks } from './task-view';
import { prefsOf, useTasks } from './tasks';
import { useSessions } from './UsageBar';
import { useWorkers } from './workers';

type Say = ReturnType<typeof useSay>;
const nameOf = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
const OTHER_DESKS = 60_000;

// What a chat asks the person for. VI: Chat đang hỏi người dùng điều gì.
function asks(records: ChatRecord[], say: Say, root?: string) {
   const approval = records.findLast((record): record is Extract<ChatRecord, { kind: 'approval' }> => record.kind === 'approval' && record.state === 'pending');
   if (!approval) return say({ vi: 'Chờ bạn trả lời', en: 'Waits for your answer' });
   if (approval.toolName === 'ExitPlanMode') return say({ vi: 'Chờ bạn duyệt kế hoạch', en: 'Wants you to look at its plan' });
   if (approval.toolName === 'AskUserQuestion') {
      const [first] = (approval.input.questions as { question?: string }[] | undefined) ?? [];
      return first?.question ? say({ vi: `Hỏi bạn: ${first.question}`, en: `Asks: ${first.question}` }) : say({ vi: 'Chờ bạn trả lời', en: 'Waits for your answer' });
   }
   const { verb, target } = describeTool(approval.toolName, approval.input, root);
   if (verb === 'Ran') return say({ vi: `Chờ bạn cho phép ${target}`, en: `Wants to run ${target}` });
   if (verb === 'Edited' || verb === 'Wrote') return say({ vi: `Chờ bạn cho phép sửa ${target}`, en: `Wants to edit ${target}` });
   const what = approval.title || `${verb} ${target}`.trim();
   return say({ vi: `Chờ bạn cho phép: ${what}`, en: `Wants your OK: ${what}` });
}
function works({ state, records }: ChatView, say: Say, root?: string) {
   if (state.status !== 'working' && state.status !== 'starting' && state.background?.length) return say({ vi: `Chạy nền: ${state.background[0].description}`, en: `In background: ${state.background[0].description}` });
   const step = runningStep(records);
   return [say(doing(records)), step && describeTool(step.name, step.input ?? {}, root).target].filter(Boolean).join(' ');
}

function Agent({ tab }: { tab: Tab }) {
   const say = useSay();
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const root = useApp(() => worktreeById(tab.worktreeId)?.path);
   const waits = !!status && needsYou(status);
   // Words, not an object: a new one each time would draw for ever. VI: Trả về chữ chứ không phải object: mỗi lần một object mới sẽ vẽ lại mãi.
   const chat = useChats((chats) => {
      const one = tab.chatId ? chats[tab.chatId] : undefined;
      return one && (waits ? asks(one.records, say, root) : status?.state === 'working' ? works(one, say, root) : undefined);
   });
   if (chat) return chat;
   if (waits) return status.detail ? say({ vi: `Chờ bạn: ${status.detail}`, en: `Waits for you: ${status.detail}` }) : say({ vi: 'Chờ bạn trả lời', en: 'Waits for your answer' });
   if (status?.state === 'working') return status.detail || say({ vi: 'Đang làm', en: 'Working' });
   if (status?.state === 'failed') return detailIn(say, status.detail) || say({ vi: 'Lượt vừa rồi bị lỗi', en: 'The last turn failed' });
   return status?.state === 'done' ? say({ vi: 'Xong lượt', en: 'Turn done' }) : say({ vi: 'Sẵn sàng', en: 'Ready' });
}

const useDeskHead = (worktreeId: string | undefined, news: unknown) => {
   const here = useApp((state) => !!worktreeId && landing(state, worktreeId) === placeOf(state));
   return useHead(worktreeId, true, news, here ? STALE : OTHER_DESKS);
};

function Shell({ tab }: { tab: Tab }) {
   const say = useSay();
   const folder = useFolders((folders) => folders[tab.id]);
   const shell = useShells((shells) => shells[tab.id]);
   const listings = useApp((state) => state.listings);
   const worktree = folder ? worktreeOf(folder, listings) : worktreeById(tab.worktreeId);
   const git = useDeskHead(worktree?.id, shell);
   const path = folder ?? worktree?.path;
   return [path ? nameOf(path) : 'Terminal', git?.changed && `±${git.changed}`, git?.ahead && `↑${git.ahead}`, git?.behind && `↓${git.behind}`].filter(Boolean).join(' · ') || say({ vi: 'Sẵn sàng', en: 'Ready' });
}

function Git({ tab }: { tab: Tab }) {
   const say = useSay();
   const git = useDeskHead(tab.worktreeId, undefined);
   if (!git) return worktreeById(tab.worktreeId)?.branch ?? '';
   const { ahead, behind, changed } = git;
   return [
      ahead && say({ vi: `${ahead} commit chưa push`, en: `${ahead} ${ahead === 1 ? 'commit' : 'commits'} to push` }),
      behind && say({ vi: `${behind} commit chưa pull`, en: `${behind} to pull` }),
      changed && say({ vi: `${changed} file đã đổi`, en: `${changed} ${changed === 1 ? 'file' : 'files'} changed` }),
   ].filter(Boolean).join(' · ') || say({ vi: 'Không có gì mới', en: 'Nothing new' });
}

// The same tasks as in the tile, without what is typed in its search box. VI: Đúng các task trong ô, không tính chữ đang gõ ở ô tìm.
function Tasks({ tab }: { tab: Tab }) {
   const say = useSay();
   const connection = useApp((state) => state.settings?.flowie);
   const listings = useApp((state) => state.listings);
   const { boards, kept } = useTasks();
   const own = tab.worktreeId === DESK ? undefined : listings.find(({ worktrees }) => worktrees.some(({ id }) => id === tab.worktreeId))?.repo;
   const links = (own ? [own] : tab.worktreeId === DESK ? listings.map(({ repo }) => repo) : []).flatMap((repo) => linkOf(repo, connection) ?? []);
   const link = links.find(({ projectId }) => projectId === kept.project) ?? links[0];
   const board = link && boards[link.projectId];
   if (!link) return say({ vi: 'Chưa liên kết dự án', en: 'No project linked' });
   if (!board?.readAt) return say({ vi: 'Mở để đọc task', en: 'Open to read the tasks' });
   const open = shownTasks(board.tasks, { ...prefsOf(kept, link.projectId, own?.id), done: false }, '', connection?.person?.id, plain).length;
   return say({ vi: `${open} task chưa xong`, en: `${open} open ${open === 1 ? 'task' : 'tasks'}` });
}

function Paper({ tab: { path = '' } }: { tab: Tab }) {
   const say = useSay();
   return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : say({ vi: 'Thư mục gốc', en: 'Top folder' });
}

function Checks({ tab }: { tab: Tab }) {
   const say = useSay();
   const view = useApp((state) => state.pullRequests[tab.worktreeId]);
   const { state, text } = checksSummary(view);
   const count = text.split(' ')[0];
   const words = { failure: { vi: `${count} mục lỗi`, en: text }, pending: { vi: `${count} mục đang chạy`, en: text }, success: { vi: `${count} mục đạt`, en: text }, none: { vi: 'Chưa có lần chạy', en: 'No runs' } };
   return [view?.pr && `#${view.pr.number}`, say(words[state])].filter(Boolean).join(' · ');
}

function Processes() {
   const say = useSay();
   const sessions = useSessions();
   return say({ vi: `${sessions} phiên đang chạy`, en: `${sessions} ${sessions === 1 ? 'session' : 'sessions'} running` });
}

function Workers() {
   const say = useSay();
   const open = useWorkers(({ workers }) => workers.filter(({ status }) => status !== 'ended' && status !== 'destroyed').length);
   return say({ vi: `${open} worker đang mở`, en: `${open} ${open === 1 ? 'worker' : 'workers'} open` });
}

function Flow({ tab }: { tab: Tab }) {
   const say = useSay();
   const runs = runsAt(useFlows((state) => state.runs), tab.worktreeId).filter(({ endedAt }) => !endedAt);
   const waits = runs.filter(({ state }) => state === 'ask').length;
   const { queue, held } = useRoom(tab.worktreeId);
   if (!waits && held) return say({ vi: `Hàng chờ đợi bạn: ${queue.length} task`, en: `The queue waits for you: ${queue.length} ${queue.length === 1 ? 'task' : 'tasks'}` });
   return waits ? say({ vi: `${waits} cần bạn`, en: `${waits} need${waits === 1 ? 's' : ''} you` }) : say({ vi: `${runs.length} task đang chạy`, en: `${runs.length} ${runs.length === 1 ? 'task' : 'tasks'} running` });
}

function Browser({ tab }: { tab: Tab }) {
   const url = useBrowser(({ pages }) => (pages[tab.id] ?? NO_PAGE).url) || tab.path || '';
   return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function People({ tab }: { tab: Tab }) {
   const say = useSay();
   const unread = usePeople(({ conversations }) => conversations?.find(({ id }) => id === tab.path)?.unread);
   return unread ? say({ vi: `${unread} tin chưa đọc`, en: `${unread} unread` }) : say({ vi: 'Chat với đồng nghiệp', en: 'Chat with people' });
}

const KINDS: Record<TabContent, ComponentType<{ tab: Tab }>> = {
   'agent-session': Agent, terminal: Shell, git: Git, tasks: Tasks, file: Paper, diff: Paper, checks: Checks, processes: Processes, workers: Workers, flow: Flow, browser: Browser, people: People,
};
// A terminal an agent was started in, or has reported from, is that agent's. VI: Terminal mà agent được mở trong đó, hoặc đã báo từ đó, là của agent.
export function Doing({ tab }: { tab: Tab }) {
   const agent = useApp((state) => !!tab.launchAgent || !!state.agentStatus[`${tab.id}:main`]);
   const Kind = tab.contentType === 'terminal' && agent ? Agent : KINDS[tab.contentType];
   return Kind ? <Kind tab={tab} /> : null;
}
