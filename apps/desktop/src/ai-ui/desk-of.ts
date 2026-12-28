// The desk a tab shows at, which can be another than the desk of the worktree it works in (DTD-2195): a worker shows beside the chat
// that gave it work. `tab.worktreeId` and the keys of `tabsByWorktree` are where a tab works and never change for this; `shownOn` holds
// only the tabs shown elsewhere, and those the person sent to a desk of their own. `tiles` and `activeTabByWorktree` go by desk.
// VI: Bàn mà một tab đang hiện, có thể khác bàn của worktree mà nó làm việc (DTD-2195): worker hiện cạnh chat đã giao việc cho nó.
// VI: `tab.worktreeId` và khoá của `tabsByWorktree` là nơi tab làm việc và không bao giờ đổi vì chuyện này; `shownOn` chỉ giữ các tab hiện
// VI: ở nơi khác, và các tab người dùng đã đưa về bàn riêng. `tiles` và `activeTabByWorktree` tính theo bàn.
import { DESK, type Tab } from '../ai/types';
import { isEmpty, without, type Tiles } from './tiles';

type Tabs = { tabsByWorktree: Record<string, Tab[]>; shownOn: Record<string, string> };
type Desks = Tabs & { activeWorktreeId: string | null; tiles: Record<string, Tiles>; activeTabByWorktree: Record<string, string | null> };

export const deskOf = ({ shownOn }: Pick<Tabs, 'shownOn'>, { id, worktreeId }: Pick<Tab, 'id' | 'worktreeId'>) => shownOn[id] ?? worktreeId;

export const isAway = (state: Pick<Tabs, 'shownOn'>, tab: Tab | undefined) => !!tab && deskOf(state, tab) !== tab.worktreeId;

// The tabs of every desk; exactly `tabsByWorktree` while none shows elsewhere. Kept for as long as what it is made from, so whoever
// draws from it is not drawn again without a change.
// VI: Các tab của từng bàn; đúng là `tabsByWorktree` khi không tab nào hiện ở nơi khác. Được giữ cùng thứ tạo ra nó, để nơi vẽ từ đây không
// VI: phải vẽ lại khi không có gì đổi.
const made = new WeakMap<object, WeakMap<object, Record<string, Tab[]>>>();
export function tabsByDesk(state: Tabs): Record<string, Tab[]> {
   const { tabsByWorktree, shownOn } = state;
   const of = made.get(tabsByWorktree) ?? new WeakMap<object, Record<string, Tab[]>>();
   made.set(tabsByWorktree, of);
   let desks = of.get(shownOn);
   if (!desks) {
      const away = Object.values(tabsByWorktree).flat().filter((tab) => deskOf(state, tab) !== tab.worktreeId);
      desks = away.length ? Object.fromEntries(Object.entries(tabsByWorktree).map(([id, tabs]) => [id, tabs.some((tab) => away.includes(tab)) ? tabs.filter((tab) => !away.includes(tab)) : tabs])) : tabsByWorktree;
      for (const tab of away) desks[deskOf(state, tab)] = [...(desks[deskOf(state, tab)] ?? []), tab];
      of.set(shownOn, desks);
   }
   return desks;
}

// Where something just opened for a worktree shows: the desk in sight when it is that worktree's or shows a tab of it, otherwise the
// desk its tabs are at when none is at its own, otherwise its own.
// VI: Thứ vừa mở cho một worktree hiện ở đâu: bàn đang xem khi đó là bàn của worktree ấy hoặc đang có tab của nó, không thì bàn đang giữ các
// VI: tab của nó khi bàn của chính nó không còn tab nào, không thì bàn của chính nó.
export function landing(state: Pick<Desks, 'activeWorktreeId' | 'tabsByWorktree' | 'shownOn'>, worktreeId: string) {
   const here = state.activeWorktreeId ?? DESK;
   const desks = (state.tabsByWorktree[worktreeId] ?? []).map((tab) => deskOf(state, tab));
   return here === worktreeId || desks.includes(here) ? here : desks.length && !desks.includes(worktreeId) ? desks.at(-1)! : worktreeId;
}

// The change that shows these tabs at a desk; the tiles they leave close up. `own` keeps a tab at the desk of its worktree also when
// what gave it work is asked to show it.
// VI: Thay đổi để hiện các tab này ở một bàn; các ô mà chúng rời đi khép lại. `own` giữ tab ở bàn của worktree nó cả khi nơi đã giao việc được
// VI: yêu cầu hiện nó.
export function shownAt(state: Desks, tabs: Tab[], desk: string, own = false): Pick<Desks, 'shownOn' | 'tiles' | 'activeTabByWorktree'> {
   const [shownOn, tiles, activeTabByWorktree] = [{ ...state.shownOn }, { ...state.tiles }, { ...state.activeTabByWorktree }];
   for (const tab of tabs) {
      const from = deskOf(state, tab);
      // Put last again: the order tells which came here most recently. VI: Đặt lại ở cuối: thứ tự cho biết tab nào tới đây gần nhất.
      delete shownOn[tab.id];
      if (own || desk !== tab.worktreeId) shownOn[tab.id] = desk;
      if (from === desk) continue;
      const now = tiles[from];
      const left = now && without(now, new Set((tabsByDesk({ ...state, shownOn: { ...shownOn } })[from] ?? []).map(({ id }) => id)));
      if (left) tiles[from] = left;
      else delete tiles[from];
      if (activeTabByWorktree[from] === tab.id) activeTabByWorktree[from] = left && !isEmpty(left.active) ? left.active : null;
   }
   return { shownOn, tiles, activeTabByWorktree };
}

// `shownOn` as read back, without the tabs and desks that are gone. VI: `shownOn` khi đọc lại, bỏ các tab và bàn không còn.
export const stillShown = ({ tabsByWorktree, shownOn }: Tabs, isDesk: (id: string) => boolean) => {
   const open = new Set(Object.values(tabsByWorktree).flat().map(({ id }) => id));
   return Object.fromEntries(Object.entries(shownOn).filter(([id, desk]) => open.has(id) && isDesk(desk)));
};
