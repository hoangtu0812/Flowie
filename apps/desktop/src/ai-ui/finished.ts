// The chats that finished a while ago (list-filter.ts), worked out once for the list, the shelf and the Dock, which leave them out alike.
// VI: Các chat đã xong từ lâu (list-filter.ts), tính một lần cho danh sách, khay và thanh Dock, để cả ba cùng cất chúng đi như nhau.
import { create } from 'zustand';
import { api } from './api';
import { isFinished } from './list-filter';
import { useApp, useChats } from './store';
import { leaves } from './tiles';
import { nestedTabs } from './worker-tree';
import { useWorkers } from './workers';

// `rests`: when the chats this window knows nothing of came to rest, by their files. VI: `rests`: các chat mà cửa sổ này chưa biết gì đã nghỉ từ lúc nào, theo file của chúng.
export const useFinished = create<{ ids: Set<string>; rests: Record<string, number | undefined> }>(() => ({ ids: new Set(), rests: {} }));
const asked = new Set<string>();

function find() {
   const { tabsByWorktree, tiles, agentStatus, ptyIdByTabId, corner, loaded } = useApp.getState();
   if (!loaded) return;
   const tabs = Object.values(tabsByWorktree).flat();
   const { rests, ids } = useFinished.getState();
   const chats = useChats.getState();
   for (const id of asked) if (chats[id]) asked.delete(id);
   // One of which only the agent's state is known, as after this window opened again, may still wait for something: its file says so.
   // VI: Chat mới chỉ biết trạng thái agent, như sau khi mở lại cửa sổ này, vẫn có thể đang chờ gì đó: file của nó cho biết.
   const unknown = tabs.flatMap(({ chatId }) => (chatId && !chats[chatId] && !asked.has(chatId) ? [chatId] : []));
   if (unknown.length) {
      for (const id of unknown) asked.add(id);
      void api.chat.rests(unknown).then((found) => {
         useFinished.setState((state) => ({ rests: { ...state.rests, ...Object.fromEntries(unknown.map((id) => [id, found[id]])) } }));
         find();
      }, () => {});
   }
   const shown = new Set([...Object.values(tiles).flatMap(({ root }) => leaves(root)), corner?.id]);
   const { under, nested } = nestedTabs(tabs, useWorkers.getState().workers, ptyIdByTabId);
   const now = Date.now();
   const found = tabs.filter((tab) =>
      (chats[tab.chatId ?? ''] || rests[tab.chatId ?? '']) && isFinished(tab, {
         status: agentStatus[`${tab.id}:main`],
         rest: rests[tab.chatId ?? ''],
         shown: shown.has(tab.id) || nested.has(tab.id),
         chat: chats[tab.chatId ?? '']?.state,
         leads: under.has(tab.id),
         now,
      })
   ).map(({ id }) => id);
   if (found.length !== ids.size || found.some((id) => !ids.has(id))) useFinished.setState({ ids: new Set(found) });
}

export function followFinished() {
   let soon: ReturnType<typeof setTimeout> | undefined;
   // An agent's state changes with every step it takes; nothing here has to follow each. VI: Trạng thái agent đổi theo từng bước; ở đây không cần theo sát từng lần.
   const later = () => {
      soon ??= setTimeout(() => {
         soon = undefined;
         find();
      }, 500);
   };
   useApp.subscribe((state, before) => {
      if (state.tabsByWorktree !== before.tabsByWorktree || state.tiles !== before.tiles || state.loaded !== before.loaded || state.corner !== before.corner) find();
      else if (state.agentStatus !== before.agentStatus) later();
   });
   useWorkers.subscribe((state, before) => state.workers !== before.workers && later());
   setInterval(find, 60_000);
}
