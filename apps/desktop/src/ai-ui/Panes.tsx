// Every open tab of a worktree, drawn once and kept (DTD-2021). A pane lives in a box of its own, and its tile
// only says where that box goes (`PaneSlot`). So splitting, moving or replacing a tile moves a pane without drawing it again: its
// terminal, scroll place and half-typed words stay.
// VI: Mọi tab đang mở của một worktree, chỉ vẽ một lần rồi giữ lại (DTD-2021). Mỗi pane nằm trong một hộp riêng, còn ô của
// VI: nó chỉ nói hộp đó đặt ở đâu (`PaneSlot`). Nên chia, chuyển hay thay ô chỉ dời pane mà không vẽ lại: terminal, chỗ đang cuộn và
// VI: chữ đang gõ dở vẫn còn.
import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Tab } from '../ai/types';
import { BrowserView } from './BrowserView';
import { ChatPane } from './chat/ChatPane';
import { focusTile } from './tile-actions';
import { DiffView } from './DiffView';
import { FileView } from './FileView';
import { GitView } from './GitView';
import { KeepRest } from './KeepRest';
import { PeopleTile } from './PeoplePage';
import { ProcessesView } from './ProcessesView';
import { useFlows } from './flows';
import { FlowView } from './FlowView';
import { WorkersView } from './WorkersView';
import { TasksView } from './TasksView';
import { ChecksView } from './RightPanels';
import { deskOf } from './desk-of';
import { cornered, inSight, quoteInChat, useApp } from './store';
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
// Where a pane waits while no tile shows it. VI: Nơi pane chờ khi không ô nào hiện nó.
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
export const pictureOf = (id: string) => copyOf(homes.get(id));
export function copyOf(home?: HTMLElement) {
   if (!home || home.getElementsByTagName('*').length > MOST_PARTS) return undefined;
   const copy = home.cloneNode(true) as HTMLElement;
   copy.querySelectorAll('webview, iframe, video, audio').forEach((one) => one.remove());
   // A pane out of sight is hidden by its own style, and two radio buttons of one name cannot both be chosen.
   // VI: Pane đang khuất bị ẩn bằng style của chính nó, và hai nút radio cùng tên không thể cùng được chọn.
   copy.querySelectorAll<HTMLElement>('[style*="visibility"]').forEach((one) => (one.style.visibility = ''));
   copy.querySelectorAll('input[name]').forEach((one) => one.removeAttribute('name'));
   // Whoever looks for the chat or the pane must find the real one. VI: Ai tìm chat hay pane thì phải ra cái thật.
   for (const name of ['data-chat', 'data-pane']) copy.querySelectorAll(`[${name}]`).forEach((one) => one.setAttribute(name, ''));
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

const Pane = memo(function Pane({ tab, visible, front }: { tab: Tab; visible: boolean; front: boolean }) {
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
   return createPortal(
      // A press in a pane brings its tile to the front. VI: Bấm trong pane thì ô của nó lên phía trước.
      <div className="contents" onPointerDownCapture={() => {
         const state = useApp.getState();
         // In the column of a Team tile it is that tile that comes to the front. VI: Nằm trong cột của ô Đội thì chính ô đó lên phía trước.
         const host = Object.values(state.tabsByWorktree).flat().find(({ id }) => useFlows.getState().guests[id] === tab.id) ?? tab;
         if (cornered(state)?.id !== tab.id) focusTile(deskOf(state, host), host.id);
      }}>
         <InTile.Provider value={tab}>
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
               ) : tab.contentType === 'workers' ? (
                  <WorkersView tab={tab} visible={visible} />
               ) : tab.contentType === 'flow' ? (
                  <FlowView tab={tab} visible={visible} />
               ) : tab.contentType === 'tasks' ? (
                  <TasksView tab={tab} visible={visible} />
               ) : tab.contentType === 'people' ? (
                  <PeopleTile tab={tab} visible={visible} />
               ) : tab.contentType === 'browser' ? (
                  <BrowserView tab={tab} visible={visible} />
               ) : tab.contentType === 'diff' ? (
                  <DiffView tab={tab} onQuote={onQuote} visible={visible} />
               ) : null}
            </KeepRest>
         </InTile.Provider>
      </div>,
      homeOf(tab.id)
   );
});

const NO_TABS: Tab[] = [];
// By the worktree the tabs work in, so a tab shown at another desk is not drawn again; `desk` is the desk in sight, if any.
// VI: Theo worktree mà các tab làm việc, nên tab hiện sang bàn khác không bị vẽ lại; `desk` là bàn đang thấy, nếu có.
export function Panes({ worktreeId, desk }: { worktreeId: string; desk?: string }) {
   const tabs = useApp((state) => state.tabsByWorktree[worktreeId]) ?? NO_TABS;
   const tiles = useApp((state) => (desk ? state.tiles[desk] : undefined));
   const shown = new Set(!tiles ? [] : tiles.zoom ? [tiles.active] : leaves(tiles.root));
   const corner = useApp((state) => cornered(state)?.id);
   const cornerFront = useApp((state) => !!state.corner?.front);
   // The chat or terminal of a bot, in the column of a Team tile in sight on any desk. VI: Chat hay terminal của một bot, trong cột của một ô Đội đang thấy ở bàn bất kỳ.
   const guests = useFlows((state) => state.guests);
   const hosts = useApp((state) => (state.view === 'workspace' && desk ? Object.keys(guests).filter((id) => inSight(state, id)).join('\n') : '')).split('\n');
   const guest = (id: string) => hosts.some((host) => host && guests[host] === id);
   return tabs.map((tab) => <Pane key={tab.id} tab={tab} visible={shown.has(tab.id) || tab.id === corner || guest(tab.id)} front={tab.id === corner ? cornerFront : shown.has(tab.id) && tiles?.active === tab.id} />);
}
