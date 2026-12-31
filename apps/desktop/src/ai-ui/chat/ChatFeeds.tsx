// Every chat tab's state, worked out in one place whether or not its pane is on screen, so a worker's
// chat in another worktree still shows on its card, in "N workers running" and in Activity. Each report says
// what the agent is doing now (the step running and since when), and names the chat by its request or,
// for a worker, by the coordinator's task. A chat never opened here is followed from the daemon's events
// (store.ts listenToChats) without being opened, so nothing starts in its folder.
// VI: Trạng thái của mọi tab chat, tính ở một chỗ dù pane của nó có đang hiện hay không, để chat của worker ở worktree khác
// VI: vẫn hiện trên thẻ của nó, trong "N workers running" và trong Activity. Mỗi báo cáo cho biết agent đang làm gì (bước đang
// VI: chạy và từ lúc nào), và đặt tên chat theo yêu cầu, hoặc với worker thì theo task của coordinator. Chat chưa từng mở ở
// VI: đây được theo dõi qua sự kiện của daemon (listenToChats trong store.ts) mà không mở nó, nên không gì chạy trong thư mục của nó.
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { isQuiet, runsBehind } from '../../ai/turn';
import type { ChatRecord, Tab } from '../../ai/types';
import { ownRun, setAgentStatus, useApp, useChats, worktreeById } from '../store';
import { firstAsk, runningStep } from './activity';
import { chatTitle, statusOf } from './ChatPane';
import { followChat, tellMoved } from '../moves';
import { describeTool, DOING } from './tools';

export function ChatFeeds() {
   const tabs = useApp(useShallow((state) => Object.values(state.tabsByWorktree).flat().filter((tab) => tab.chatId)));
   return (
      <>
         {tabs.map((tab) => (
            <Feed key={tab.id} tab={tab} />
         ))}
      </>
   );
}

function Feed({ tab }: { tab: Tab }) {
   const chatId = tab.chatId!;
   const chat = useChats((chats) => chats[chatId]);
   const last = useRef('');
   // It moved here or from anywhere else: the tab goes along (moves.ts). Only a move seen as it happens is told.
   // VI: Chat đã chuyển, từ đây hay từ nơi khác: tab đi theo (moves.ts). Chỉ báo khi thấy nó chuyển ngay lúc đó.
   const at = chat && !chat.partial ? chat.state.worktreeId : undefined;
   const was = useRef<string>(undefined);
   useEffect(() => {
      if (!at) return;
      followChat(tab, at);
      if (was.current && was.current !== at) tellMoved(tab, at);
      was.current = at;
   }, [at, tab.worktreeId]);
   useEffect(() => {
      if (!chat) return;
      const { state, records } = chat;
      const root = worktreeById(tab.worktreeId)?.path;
      const approval = [...records].reverse().find((record) => record.kind === 'approval' && record.state === 'pending') as
         | Extract<ChatRecord, { kind: 'approval' }>
         | undefined;
      const end = [...records].reverse().find((record) => record.kind === 'turn') as Extract<ChatRecord, { kind: 'turn' }> | undefined;
      const status = statusOf(state, records, approval, end, root);
      const running = status.state === 'working' ? runningStep(records) : undefined;
      const step = running && describeTool(running.name, running.input, root);
      const detail = step ? `${DOING[step.verb] ?? step.verb} ${step.target}`.trim() : status.detail;
      const since = running?.startedAt;
      const asked = firstAsk(records);
      if (tab.automation && records.some(({ kind }) => kind === 'user')) ownRun(tab);
      // A run is known by its automation. VI: Một lần chạy được biết theo automation của nó.
      const title = (tab.automation && tab.customLabel) || (asked ? chatTitle(asked) : '');
      // Its last words were that there is nothing to tell, so it is no news. VI: Lời cuối của nó là không có gì để báo, nên không phải tin mới.
      const words = records.findLast((record) => record.kind === 'text' && !record.parent);
      const now = status.state === 'done' && words?.kind === 'text' && isQuiet(words.text) ? 'idle' : status.state;
      // Working counts from the turn's start; otherwise from when the last turn ended.
      // VI: Đang làm thì tính từ lúc lượt bắt đầu; không thì từ lúc lượt cuối kết thúc.
      const startedAt = status.state === 'working' ? ((runsBehind(state) ? end?.at : state.turnStartedAt) ?? Date.now()) : (end?.at ?? Date.now());
      const key = JSON.stringify([now, detail, since, title, state.agent, startedAt, tab.worktreeId]);
      if (key === last.current) return;
      last.current = key;
      setAgentStatus({
         paneKey: `${tab.id}:main`,
         tabId: tab.id,
         worktreeId: tab.worktreeId,
         agent: state.agent,
         state: now,
         title,
         detail,
         since,
         stateStartedAt: startedAt,
         updatedAt: Date.now(),
      });
   }, [chat, tab.customLabel, tab.worktreeId]);
   return null;
}
