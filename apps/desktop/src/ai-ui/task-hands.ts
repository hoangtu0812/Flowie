// Giving a Flowie task to an agent's session, and which session has which task (DTD-2132). The app only fills the message box: the
// person reads it and presses Enter.
// VI: Giao một task Flowie cho phiên của agent, và phiên nào đang giữ task nào (DTD-2132). App chỉ điền ô nhập: người dùng đọc lại
// VI: rồi nhấn Enter.
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { DESK, type AgentId, type ChatTask, type FlowieTask, type Tab } from '../ai/types';
import { api } from './api';
import { goTo } from './Desks';
import { addToBox, agentWord, boxes, linkOf, patchTab, say, showFailure, showProblem, useApp, useChats, worktreeById } from './store';
import { pasteInto } from './TerminalPane';

type Words = { vi: string; en: string };
export type HandedTask = Pick<FlowieTask, 'identifier' | 'title' | 'projectId'>;
// The task in each chat's message box, not sent yet. VI: Task đang nằm trong ô nhập của từng chat, chưa gửi.
export const usePicked = create<Record<string, (HandedTask & { warnings: Words[] }) | undefined>>(() => ({}));

export type Holder = { tab: Tab; agent: AgentId; task: ChatTask };
const useKnown = create<Record<string, ChatTask[]>>(() => ({}));
const ACTIVE: ChatTask['state'][] = ['working', 'asks', 'queued'];
const rank = ({ state }: ChatTask) => (ACTIVE.indexOf(state) + 4) % 4;

function holdersOf(tabs: Tab[], tasks: (ChatTask[] | undefined)[]) {
   const holders = new Map<string, Holder>();
   tabs.forEach((tab, index) => {
      for (const task of tasks[index] ?? []) {
         const known = holders.get(task.id)?.task;
         if (known && (rank(known) - rank(task) || (task.at ?? 0) - (known.at ?? 0)) <= 0) continue;
         holders.set(task.id, { tab, agent: (tab.chatId ? useChats.getState()[tab.chatId]?.state.agent : useApp.getState().agentStatus[`${tab.id}:main`]?.agent) ?? tab.launchAgent ?? 'claude', task });
      }
   });
   return holders;
}
// Every chat, and the terminals whose agent has a task. VI: Mọi chat, và các terminal có agent đang giữ task.
const holding = (tabsByWorktree: Record<string, Tab[]>) => Object.values(tabsByWorktree).flat().filter(({ chatId, task }) => chatId || task);
const tasksOf = ({ chatId, task }: Tab) => {
   if (!chatId) return task && [task];
   const chat = useChats.getState()[chatId];
   return chat ? chat.state.tasks : useKnown.getState()[chatId];
};

// The sessions that may have a task. Chats not opened since the app started are asked about once. VI: Các phiên có thể đang giữ task. Chat chưa
// VI: mở từ lúc app khởi động thì được hỏi một lần.
function useSessions() {
   const tabs = useApp(useShallow((state) => holding(state.tabsByWorktree)));
   const known = useKnown();
   const unread = useChats((chats) => tabs.flatMap(({ chatId }) => (!chatId || chats[chatId] || known[chatId] ? [] : [chatId])).join());
   useEffect(() => {
      if (!unread) return;
      const ids = unread.split(',');
      // An older daemon that still runs does not know the question; its chats then show no task. VI: Daemon cũ còn chạy không biết câu hỏi này; khi đó chat của nó không hiện task nào.
      void api.chat.tasks(ids).catch(() => ({}) as Record<string, ChatTask[]>).then((found) => useKnown.setState(Object.fromEntries(ids.map((id) => [id, found[id] ?? []]))));
   }, [unread]);
   return { tabs, known };
}

// Every task some open session has, with that session: the one at work on it first, otherwise the latest.
// VI: Mọi task mà một phiên đang mở có, kèm phiên đó: phiên đang làm nó đứng trước, không thì phiên mới nhất.
export function useHolders() {
   const { tabs, known } = useSessions();
   const live = useChats(useShallow((chats) => tabs.map(({ chatId }) => (chatId ? chats[chatId]?.state : undefined))));
   return useMemo(() => holdersOf(tabs, tabs.map(tasksOf)), [tabs, live, known]);
}

// The numbers of the tasks each tab has, the latest last. Compared as words, so a chat that only goes on draws nothing again.
// VI: Mã các task mà mỗi tab đang có, task mới nhất đứng cuối. So dưới dạng chữ, nên chat chỉ đang chạy tiếp thì không vẽ lại gì.
export function useTabTasks(): Record<string, string[]> {
   const { tabs } = useSessions();
   const read = () => JSON.stringify(Object.fromEntries(tabs.flatMap((tab) => {
      const tasks = tasksOf(tab);
      return tasks?.length ? [[tab.id, tasks.map(({ id }) => id)]] : [];
   })));
   const found = useChats(read);
   return useMemo(() => JSON.parse(found) as Record<string, string[]>, [found]);
}

// The sessions a task can be given to: every chat, and the terminals an agent runs in. VI: Các phiên có thể nhận task: mọi chat, và các terminal có agent đang chạy.
export const takesTasks = (tab: Tab) => !!tab.chatId || (tab.contentType === 'terminal' && !!(tab.launchAgent || useApp.getState().agentStatus[`${tab.id}:main`]));

// What the person should know before this session gets this task. VI: Những điều người dùng nên biết trước khi phiên này nhận task này.
export function warningsFor(task: HandedTask, tab: Tab): Words[] {
   const { tabsByWorktree, listings } = useApp.getState();
   const found: Words[] = [];
   if (tab.worktreeId === DESK) found.push({ vi: 'Phiên ở bàn chung, không có mã nguồn của dự án.', en: 'This session is on the shared desk, without the project’s code.' });
   else {
      const repo = listings.find(({ repo }) => repo.id === worktreeById(tab.worktreeId)?.repoId)?.repo;
      if (repo && task.projectId && linkOf(repo)?.projectId !== task.projectId) found.push({ vi: `Phiên này thuộc dự án khác: ${repo.displayName}.`, en: `This session belongs to another project: ${repo.displayName}.` });
   }
   const tabs = holding(tabsByWorktree);
   const holder = holdersOf(tabs, tabs.map(tasksOf)).get(task.identifier);
   if (holder && holder.tab.id !== tab.id && rank(holder.task) < 3) found.push({ vi: 'Task đang do một phiên khác giữ.', en: 'Another session has this task.' });
   return found;
}

const wordsFor = (identifier: string) => say({ vi: `Thực hiện task ${identifier}`, en: `Do task ${identifier}` });

export function pickTask(task: HandedTask, tab: Tab) {
   const chatId = tab.chatId!;
   const agent = useChats.getState()[chatId]?.state.agent ?? tab.launchAgent ?? 'claude';
   usePicked.setState({ [chatId]: { identifier: task.identifier, title: task.title, projectId: task.projectId, warnings: warningsFor(task, tab) } });
   void api.flowie.reaches(agent, tab.worktreeId).then((reaches) => {
      const picked = usePicked.getState()[chatId];
      if (reaches !== false || picked?.identifier !== task.identifier) return;
      const missing = { vi: `Không thấy MCP của Flowie trong cài đặt của ${agentWord(agent)}: agent chỉ có bản tóm tắt task.`, en: `Flowie’s MCP server is not in the settings of ${agentWord(agent)}: it gets the task’s brief only.` };
      usePicked.setState({ [chatId]: { ...picked, warnings: [...picked.warnings, missing] } });
   }, () => {});
}

export const waitFor = async <T,>(what: () => T | undefined | false) => {
   for (let tries = 0; tries < 60; tries++) {
      const found = what();
      if (found) return found;
      await new Promise((done) => setTimeout(done, 50));
   }
   return undefined;
};

// Puts a task in a session's box and goes there. An agent in a terminal gets the words and the task's link typed, without Enter.
// VI: Đưa task vào ô nhập của một phiên rồi tới đó. Agent trong terminal thì được gõ sẵn câu giao và link của task, không có Enter.
export async function handTask(task: HandedTask, tab: Tab) {
   goTo(tab.worktreeId, tab);
   const words = wordsFor(task.identifier);
   if (!tab.chatId) {
      const { address, workspace } = useApp.getState().settings!.flowie!;
      const typed = await waitFor(() => pasteInto(useApp.getState().ptyIdByTabId[tab.id], `${words}: ${address}/${workspace.slug}/issue/${task.identifier}`));
      if (!typed) showFailure({ vi: 'Terminal này chưa sẵn sàng. Kéo task vào lại sau giây lát.', en: 'This terminal is not ready yet. Drag the task here again in a moment.' });
      return;
   }
   const before = usePicked.getState()[tab.chatId];
   pickTask(task, tab);
   addToBox(tab.chatId, words, undefined, before && wordsFor(before.identifier));
   (await waitFor(() => boxes.get(tab.chatId!)))?.('');
}

export function dropTask({ tab, agent, task }: Holder) {
   if (!tab.chatId) {
      patchTab(tab.worktreeId, tab.id, { task: undefined });
      const ptyId = useApp.getState().ptyIdByTabId[tab.id];
      return ptyId ? api.pty.dropTask(ptyId).catch(showProblem) : undefined;
   }
   const { chatId } = tab;
   return api.chat.dropTask(chatId, tab.worktreeId, agent, task.id).then(() => useKnown.setState({ [chatId]: (useKnown.getState()[chatId] ?? []).filter(({ id }) => id !== task.id) })).catch(showProblem);
}
