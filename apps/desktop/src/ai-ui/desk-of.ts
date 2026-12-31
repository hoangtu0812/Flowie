// The desk a tab shows at, which can be another than the desk of the worktree it works in (DTD-2195): a worker shows beside the chat
// that gave it work. `tab.worktreeId` and the keys of `tabsByWorktree` are where a tab works and never change for this; `shownOn` holds
// only the tabs shown elsewhere, and those the person sent to a desk of their own. `tiles` and `activeTabByWorktree` go by desk.
// VI: Bàn mà một tab đang hiện, có thể khác bàn của worktree mà nó làm việc (DTD-2195): worker hiện cạnh chat đã giao việc cho nó.
// VI: `tab.worktreeId` và khoá của `tabsByWorktree` là nơi tab làm việc và không bao giờ đổi vì chuyện này; `shownOn` chỉ giữ các tab hiện
// VI: ở nơi khác, và các tab người dùng đã đưa về bàn riêng. `tiles` và `activeTabByWorktree` tính theo bàn.
// `deskOfRepo` names the one desk all worktrees of a repository share, by the repository's id; one that is not in it has a desk for each
// worktree. So a desk's id may be told from a place to work only through `deskFor`, never by comparing it with `tab.worktreeId`.
// VI: `deskOfRepo` cho biết bàn duy nhất mà mọi worktree của một repository dùng chung, theo id của repository; repository không có trong đó thì
// VI: mỗi worktree một bàn. Vì vậy muốn biết bàn của một nơi làm việc thì phải qua `deskFor`, không so thẳng với `tab.worktreeId`.
import { DESK, type Tab } from '../ai/types';
import { isEmpty, without, type Tiles } from './tiles';

type Shared = { deskOfRepo: Record<string, string> };
type Tabs = Shared & { tabsByWorktree: Record<string, Tab[]>; shownOn: Record<string, string> };
type Desks = Tabs & { activeWorktreeId: string | null; tiles: Record<string, Tiles>; activeTabByWorktree: Record<string, string | null> };

// The desk of a worktree, whether or not git still lists it: its id starts with that of its repository.
// VI: Bàn của một worktree, dù git còn liệt kê nó hay không: mã của nó bắt đầu bằng mã repository.
export const deskFor = ({ deskOfRepo }: Shared, worktreeId: string) => deskOfRepo[worktreeId.split('::')[0]!] ?? worktreeId;

export const deskOf = (state: Pick<Tabs, 'shownOn' | 'deskOfRepo'>, { id, worktreeId }: Pick<Tab, 'id' | 'worktreeId'>) => state.shownOn[id] ?? deskFor(state, worktreeId);

export const isAway = (state: Pick<Tabs, 'shownOn' | 'deskOfRepo'>, tab: Tab | undefined) => !!tab && deskOf(state, tab) !== deskFor(state, tab.worktreeId);

// The tabs of every desk; exactly `tabsByWorktree` while each shows at a desk with its worktree's id. Kept for as long as what it is made from, so whoever
// draws from it is not drawn again without a change.
// VI: Các tab của từng bàn; đúng là `tabsByWorktree` khi mọi tab đều hiện ở bàn trùng mã worktree của nó. Được giữ cùng thứ tạo ra nó, để nơi vẽ từ đây không
// VI: phải vẽ lại khi không có gì đổi.
const made = new WeakMap<object, WeakMap<object, { deskOfRepo: object; desks: Record<string, Tab[]> }>>();
export function tabsByDesk(state: Tabs): Record<string, Tab[]> {
   const { tabsByWorktree, shownOn, deskOfRepo } = state;
   const of = made.get(tabsByWorktree) ?? new WeakMap<object, { deskOfRepo: object; desks: Record<string, Tab[]> }>();
   made.set(tabsByWorktree, of);
   const known = of.get(shownOn);
   let desks = known?.deskOfRepo === deskOfRepo ? known.desks : undefined;
   if (!desks) {
      const away = Object.values(tabsByWorktree).flat().filter((tab) => deskOf(state, tab) !== tab.worktreeId);
      desks = away.length ? Object.fromEntries(Object.entries(tabsByWorktree).map(([id, tabs]) => [id, tabs.some((tab) => away.includes(tab)) ? tabs.filter((tab) => !away.includes(tab)) : tabs])) : tabsByWorktree;
      for (const tab of away) desks[deskOf(state, tab)] = [...(desks[deskOf(state, tab)] ?? []), tab];
      of.set(shownOn, { deskOfRepo, desks });
   }
   return desks;
}

// Where something just opened for a worktree shows: the desk in sight when it is that worktree's or shows a tab of it, otherwise the
// desk its tabs are at when none is at its own, otherwise its own.
// VI: Thứ vừa mở cho một worktree hiện ở đâu: bàn đang xem khi đó là bàn của worktree ấy hoặc đang có tab của nó, không thì bàn đang giữ các
// VI: tab của nó khi bàn của chính nó không còn tab nào, không thì bàn của chính nó.
export function landing(state: Tabs & Pick<Desks, 'activeWorktreeId'>, worktreeId: string) {
   const here = state.activeWorktreeId ?? DESK;
   const own = deskFor(state, worktreeId);
   const desks = (state.tabsByWorktree[worktreeId] ?? []).map((tab) => deskOf(state, tab));
   return here === own || desks.includes(here) ? here : desks.length && !desks.includes(own) ? desks.at(-1)! : own;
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
      if (own || desk !== deskFor(state, tab.worktreeId)) shownOn[tab.id] = desk;
      if (from === desk) continue;
      const now = tiles[from];
      const left = now && without(now, new Set((tabsByDesk({ ...state, shownOn: { ...shownOn } })[from] ?? []).map(({ id }) => id)));
      if (left) tiles[from] = left;
      else delete tiles[from];
      if (activeTabByWorktree[from] === tab.id) activeTabByWorktree[from] = left && !isEmpty(left.active) ? left.active : null;
   }
   return { shownOn, tiles, activeTabByWorktree };
}

// The change that has a tab work in another worktree and keeps it where it shows; its tile does not move. Only the tab: the chat's agent is
// moved by who asks for this.
// VI: Thay đổi để một tab làm việc ở worktree khác mà vẫn hiện ở chỗ cũ; ô của nó không dời. Chỉ đổi tab: agent của chat do nơi gọi hàm này
// VI: chuyển.
export function workedIn(state: Tabs, tabId: string, worktreeId: string): Pick<Tabs, 'tabsByWorktree' | 'shownOn'> {
   const { tabsByWorktree, shownOn } = state;
   const tab = Object.values(tabsByWorktree).flat().find(({ id }) => id === tabId);
   if (!tab || tab.worktreeId === worktreeId) return { tabsByWorktree, shownOn };
   const desk = deskOf(state, tab);
   return {
      tabsByWorktree: { ...tabsByWorktree, [tab.worktreeId]: tabsByWorktree[tab.worktreeId]!.filter((one) => one !== tab), [worktreeId]: [...(tabsByWorktree[worktreeId] ?? []), { ...tab, worktreeId }] },
      shownOn: shownOn[tabId] || desk === deskFor(state, worktreeId) ? shownOn : { ...shownOn, [tabId]: desk },
   };
}

// `shownOn` as read back, without the tabs and desks that are gone. VI: `shownOn` khi đọc lại, bỏ các tab và bàn không còn.
export const stillShown = ({ tabsByWorktree, shownOn }: Pick<Tabs, 'tabsByWorktree' | 'shownOn'>, isDesk: (id: string) => boolean) => {
   const open = new Set(Object.values(tabsByWorktree).flat().map(({ id }) => id));
   return Object.fromEntries(Object.entries(shownOn).filter(([id, desk]) => open.has(id) && isDesk(desk)));
};
