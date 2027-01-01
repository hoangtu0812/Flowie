// What the bots of a PM's jobs wait on in their own chats, laid into its rooms: for the room itself and for its line in the list, so both
// count alike. VI: Những gì bot trong các việc của PM đang chờ ở chat riêng của chúng, gắn vào phòng: cho chính phòng và cho dòng của nó trong
// VI: danh sách, để hai nơi đếm giống nhau.
import { useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { RunView } from '../ai/flow-runs';
import type { PmRoom } from '../ai/flow-plan';
import { isShell } from '../ai/shell-tool';
import { askWords } from './chat/Approval';
import { useFlows } from './flows';
import { withBots, type BotAsk, type RoomNow } from './pm-room';
import { pendingIn } from './ReplyCard';
import { openChat, useChats, worktreeById } from './store';

const NO_RUNS: RunView[] = [];
// A chat that waits and was not read here is read, which starts nothing. VI: Chat đang chờ mà chưa đọc ở đây thì được đọc, việc đó không khởi động gì.
export function useBots(rooms: PmRoom[]): RoomNow[] {
   const runs = useFlows((state) => (rooms.length ? state.runs : NO_RUNS));
   const bots = useMemo(() => rooms.flatMap(({ jobs }) => jobs).flatMap(({ id }) => (runs.find((run) => run.id === id)?.steps ?? []).flatMap(({ id: step, state, agent, chatId, worktreeId }) => ((state === 'run' || state === 'ask') && chatId && worktreeId && agent ? [{ job: id, step, state, agent, chatId, worktreeId }] : []))), [rooms, runs]);
   const pending = useChats(useShallow((chats) => bots.map(({ chatId }) => chats[chatId] && pendingIn(chats[chatId]))));
   const unread = useChats((chats) => bots.filter(({ chatId, state }) => {
      const chat = chats[chatId];
      return chat ? chat.partial && chat.state.status === 'waiting' && !pendingIn(chat) : state === 'ask';
   }).map(({ chatId }) => chatId).join(' '));
   useEffect(() => {
      for (const { chatId, worktreeId, agent } of bots) if (unread.split(' ').includes(chatId)) void openChat(chatId, worktreeId, agent).catch(() => {});
   }, [unread]);
   return useMemo(() => {
      const asks = bots.flatMap(({ job, step, chatId, agent, worktreeId }, index): BotAsk[] => {
         const approval = pending[index];
         if (!approval) return [];
         const root = worktreeById(worktreeId)?.path;
         const words = askWords(approval, root);
         const command = isShell(approval.toolName) && String(approval.input.command ?? '').trim().split('\n')[0];
         return [{ job, step, chatId, agent, root, approval, words: command ? { vi: `xin chạy lệnh: ${command}`, en: `asks to run: ${command}` } : { vi: `hỏi: ${words.vi}`, en: `asks: ${words.en}` } }];
      });
      return rooms.map((room) => withBots(room, asks));
   }, [rooms, bots, pending]);
}
