// Every open tab of a worktree, drawn once and kept (DTD-2021). A pane lives in a box of its own, and the layout, tab groups in
// Workspace or tiles in Developer mode, only says where that box goes (`PaneSlot`). So changing the mode, splitting or
// replacing moves a pane without drawing it again: its terminal, scroll place and half-typed words stay.
// VI: Mọi tab đang mở của một worktree, chỉ vẽ một lần rồi giữ lại (DTD-2021). Mỗi pane nằm trong một hộp riêng, còn bố cục, nhóm
// VI: tab ở Workspace hay ô ở Developer mode, chỉ nói hộp đó đặt ở đâu (`PaneSlot`). Nên đổi chế độ, chia hay thay ô chỉ dời
// VI: pane mà không vẽ lại: terminal, chỗ đang cuộn và chữ đang gõ dở vẫn còn.
import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Tab } from '../ai/types';
import { BoardView } from './BoardView';
import { BotPage } from './BotPage';
import { BrowserView } from './BrowserView';
import { ChatPane } from './chat/ChatPane';
import { focusTile } from './developer';
import { DiffView } from './DiffView';
import { FileView } from './FileView';
import { GitView } from './GitView';
import { KeepRest } from './KeepRest';
import { ProcessesView } from './ProcessesView';
import { ChecksView } from './RightPanels';
import { RoomPage } from './RoomPage';
import { quoteInChat, useApp } from './store';
import { TerminalPane } from './TerminalPane';
import { InTile } from './Tile';
import { leaves } from './tiles';

const homes = new Map<string, HTMLDivElement>();
function homeOf(id: string) {
   let home = homes.get(id);
   if (!home) {
      home = document.createElement('div');
      home.className = 'contents';
      homes.set(id, home);
      parking().append(home);
   }
   return home;
}
// Where a pane waits while no layout shows it. VI: Nơi pane chờ khi không bố cục nào hiện nó.
let lot: HTMLElement | undefined;
function parking() {
   if (!lot) {
      lot = document.createElement('div');
      lot.hidden = true;
      document.body.append(lot);
   }
   return lot;
}
// moveBefore keeps focus and running animations, which taking an element out would lose.
// VI: moveBefore giữ focus và hiệu ứng đang chạy, những thứ sẽ mất nếu gỡ phần tử ra.
const put = (home: HTMLElement, place: HTMLElement & { moveBefore?: (node: Node, before: null) => void }) =>
   home.isConnected && place.isConnected && place.moveBefore ? place.moveBefore(home, null) : place.append(home);

// A still copy of a pane, for the overview. A page in a browser tab would load again and a very long chat costs too much, so
// those have none.
// VI: Bản sao tĩnh của một pane, cho màn toàn cảnh. Trang trong tab trình duyệt sẽ bị tải lại và chat rất dài thì quá tốn, nên các
// VI: pane đó không có bản sao.
const MOST_PARTS = 5000;
export function pictureOf(id: string) {
   const home = homes.get(id);
   if (!home || home.getElementsByTagName('*').length > MOST_PARTS) return undefined;
   const copy = home.cloneNode(true) as HTMLElement;
   copy.querySelectorAll('webview, iframe, video, audio').forEach((one) => one.remove());
   // A pane out of sight is hidden by its own style, and two radio buttons of one name cannot both be chosen.
   // VI: Pane đang khuất bị ẩn bằng style của chính nó, và hai nút radio cùng tên không thể cùng được chọn.
   copy.querySelectorAll<HTMLElement>('[style*="visibility"]').forEach((one) => (one.style.visibility = ''));
   copy.querySelectorAll('input[name]').forEach((one) => one.removeAttribute('name'));
   const drawn = copy.querySelectorAll('canvas');
   home.querySelectorAll('canvas').forEach((one, index) => one.width && one.height && drawn[index]?.getContext('2d')?.drawImage(one, 0, 0));
   return copy;
}

const scrolled = new WeakMap<HTMLElement, [Element, number, number][]>();

export function PaneSlot({ id }: { id: string }) {
   const slot = useRef<HTMLDivElement>(null);
   useLayoutEffect(() => {
      const home = homeOf(id);
      put(home, slot.current!);
      for (const [element, top, left] of scrolled.get(home) ?? []) element.scrollTo({ top, left, behavior: 'instant' });
      return () => {
         if (homes.get(id) !== home) return;
         // Hiding a list forgets how far it was scrolled. VI: Ẩn danh sách làm mất vị trí đang cuộn.
         scrolled.set(home, [...home.querySelectorAll('*')].filter((one) => one.scrollTop || one.scrollLeft).map((one) => [one, one.scrollTop, one.scrollLeft]));
         put(home, parking());
      };
   }, [id]);
   return <div ref={slot} className="contents" />;
}

const Pane = memo(function Pane({ tab, visible, front, inTile }: { tab: Tab; visible: boolean; front: boolean; inTile: boolean }) {
   useEffect(
      () => () => {
         // A tab that moved to another desk is drawn there in the same element. VI: Tab đã dời sang bàn khác được vẽ ở đó trong cùng phần tử.
         if (Object.values(useApp.getState().tabsByWorktree).some((tabs) => tabs.some(({ id }) => id === tab.id))) return;
         homes.get(tab.id)?.remove();
         homes.delete(tab.id);
      },
      [tab.id]
   );
   const onQuote = (quote: string) => quoteInChat(tab.worktreeId, quote);
   // A press in a pane makes its group, or its tile, the one in front. VI: Bấm trong pane thì nhóm, hoặc ô, của nó thành cái ở trước.
   const press = () => {
      if (inTile) return focusTile(tab.worktreeId, tab.id);
      useApp.setState((state) =>
         state.activeGroupIdByWorktree[tab.worktreeId] === tab.groupId ? {} : { activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [tab.worktreeId]: tab.groupId } }
      );
   };
   return createPortal(
      <div className="contents" onPointerDownCapture={press}>
         <InTile.Provider value={inTile ? tab : undefined}>
            <KeepRest>
               {tab.contentType === 'terminal' ? (
                  <TerminalPane tab={tab} visible={visible} front={front} />
               ) : tab.contentType === 'agent-session' && tab.chatId ? (
                  <ChatPane tab={tab} visible={visible} front={front} />
               ) : tab.contentType === 'file' ? (
                  <FileView tab={tab} onQuote={onQuote} visible={visible} />
               ) : tab.contentType === 'git' ? (
                  <GitView tab={tab} visible={visible} />
               ) : tab.contentType === 'checks' ? (
                  <ChecksView tab={tab} visible={visible} />
               ) : tab.contentType === 'processes' ? (
                  <ProcessesView tab={tab} visible={visible} />
               ) : tab.contentType === 'board' ? (
                  <BoardView tab={tab} visible={visible} />
               ) : tab.contentType === 'browser' ? (
                  <BrowserView tab={tab} visible={visible} />
               ) : tab.contentType === 'diff' ? (
                  <DiffView tab={tab} onQuote={onQuote} visible={visible} />
               ) : !inTile && !visible ? null : tab.contentType === 'bot' ? (
                  // Out of sight in Workspace it is not drawn, since the bot's own page may be. VI: Khi khuất ở Workspace thì không vẽ, vì trang riêng của bot có thể đang hiện.
                  <BotPage tab={tab} visible={visible} />
               ) : tab.contentType === 'room' ? (
                  <RoomPage tab={tab} visible={visible} />
               ) : null}
            </KeepRest>
         </InTile.Provider>
      </div>,
      homeOf(tab.id)
   );
});

const NO_TABS: Tab[] = [];
export function Panes({ worktreeId, visible }: { worktreeId: string; visible: boolean }) {
   const tabs = useApp((state) => state.tabsByWorktree[worktreeId]) ?? NO_TABS;
   const groups = useApp((state) => state.groupsByWorktree[worktreeId]);
   const developer = useApp((state) => state.developer);
   const tiles = useApp((state) => (state.developer ? state.tiles[worktreeId] : undefined));
   const shown = new Set(!visible ? [] : developer ? (tiles ? (tiles.zoom ? [tiles.active] : leaves(tiles.root)) : []) : groups?.map(({ activeTabId }) => activeTabId));
   return tabs.map((tab) => <Pane key={tab.id} tab={tab} visible={shown.has(tab.id)} front={shown.has(tab.id) && (!developer || tiles?.active === tab.id)} inTile={developer} />);
}
