// The tiles of a desk on a tablet (DTD-2144), as numbers: where each one and each bar between them lies, which are seen, and what is kept of
// them. Nothing here draws, so Node checks it (scripts/check-board.mjs).
// VI: Các ô của một bàn trên máy tính bảng (DTD-2144), dưới dạng con số: mỗi ô và mỗi vạch chia nằm ở đâu, ô nào đang thấy, và giữ lại gì về
// VI: chúng. Ở đây không vẽ gì, nên Node kiểm được (scripts/check-board.mjs).
import type { Route, Tab } from './store';

export type Box = { left: number; top: number; width: number; height: number };
// How much of the width and of the height the first column and the first row take. VI: Cột đầu và hàng đầu chiếm bao nhiêu phần bề rộng và chiều cao.
export type Split = { x: number; y: number };
export type Pane = { id: number; stack: Route[] };
// `panes` in the order of their places, `at` the one that is chosen. `desk` is the desk whose tiles these are (places.ts).
// VI: `panes` theo thứ tự chỗ đứng, `at` là ô đang chọn. `desk` là bàn chứa các ô này (places.ts).
export type Board = { desk?: string; panes: Pane[]; at: number; split: Split; zoom: boolean };
// What is kept on the device: the tabs by their id on the computer. VI: Phần được giữ trên thiết bị: các tab theo id của chúng trên máy tính.
export type Kept = { tabs: (string | null)[]; at: number; split: Split; used: number };

export const MOST_TILES = 4;
export const GAP = 8;
export const EVEN: Split = { x: 0.5, y: 0.5 };
const LEAST = 0.25;
const MOST_KEPT = 30;

// A phone on its side is wide enough but too low; a tablet keeps about 550 beside its system bars.
// VI: Điện thoại nằm ngang đủ rộng nhưng quá thấp; máy tính bảng vẫn còn chừng 550 sau khi trừ các thanh hệ thống.
export const isTablet = ({ width, height }: { width: number; height: number }) => width >= 600 && height >= 540;
// A phone on its side, the smallest being 640 wide. Half of a folding phone's upright screen is less, and has no room for all of it in one row.
// VI: Điện thoại nằm ngang, máy nhỏ nhất rộng 640. Nửa màn hình dựng dọc của điện thoại gập hẹp hơn thế, không đủ chỗ xếp mọi thứ trên một hàng.
export const isSide = ({ width, height }: { width: number; height: number }) => width >= 640 && width > height && height < 540;
// The inner screen of a phone that folds, on its side, is about 780 to 970 wide and less high; a tablet upright may be as wide, and keeps its drawer.
// VI: Màn trong của điện thoại gập, khi nằm ngang, rộng chừng 780 tới 970 và thấp hơn thế; máy tính bảng dựng dọc có thể rộng bằng, và vẫn dùng ngăn kéo.
const isBook = ({ width, height }: { width: number; height: number }) => width >= 780 && width < 1000 && width > height;
// A tile less wide than this has no room for the keys of a terminal. VI: Ô hẹp hơn chừng này thì không đủ chỗ cho hàng phím của terminal.
export const LEAST_TILE = 270;
// Around the tiles, on each side. VI: Khoảng trống hai bên các ô.
export const PAD = 8;
// Whether the first screen stands beside the tiles. The room of a PM has its jobs at the left and a job's thread at the right, so it takes the whole
// width (DTD-2431). VI: Màn đầu tiên có đứng cạnh các ô không. Phòng PM có danh sách việc bên trái và luồng việc bên phải, nên dùng hết bề rộng (DTD-2431).
// On that inner screen it makes way for a page with a list of its own, and for three tiles or
// more, of which two lie side by side, when it would leave those too narrow.
// VI: Ở màn trong đó, nó nhường chỗ cho trang có danh sách riêng, và khi chia từ ba ô, có hai ô nằm cạnh
// VI: nhau, mà nó sẽ làm hai ô đó quá hẹp.
export const hasBeside = (size: { width: number; height: number }, stack: Route[], tiles: number) =>
   isTablet(size) && stack.at(-1)?.name !== 'room' && (isBook(size) ? listIn(stack) < 0 && (tiles < 3 || (size.width - listWidth(size) - 2 * PAD - GAP) / 2 >= LEAST_TILE) : size.width >= 840);
// How wide it is there: a little less where the tiles have little room. VI: Chiều rộng của nó ở đó: hẹp hơn một chút khi các ô có ít chỗ.
export const listWidth = (size: { width: number; height: number }) => (isBook(size) ? 340 : 360);

type Room = { width: number; height: number };
const upright = ({ width, height }: Room) => height > width;
const parts = (all: number, share: number) => {
   const first = Math.round((all - GAP) * share);
   return [first, all - GAP - first];
};

// Where each tile lies. Three on their side are a large one beside two; upright, one over two.
// VI: Mỗi ô nằm ở đâu. Ba ô khi nằm ngang là một ô lớn cạnh hai ô; khi dựng dọc là một ô trên hai ô.
export function boxesOf(count: number, room: Room, { x, y }: Split): Box[] {
   const [w1, w2] = parts(room.width, x);
   const [h1, h2] = parts(room.height, y);
   const [left, top] = [w1 + GAP, h1 + GAP];
   const { width, height } = room;
   if (count <= 1) return [{ left: 0, top: 0, width, height }];
   if (count === 2) {
      return upright(room)
         ? [{ left: 0, top: 0, width, height: h1 }, { left: 0, top, width, height: h2 }]
         : [{ left: 0, top: 0, width: w1, height }, { left, top: 0, width: w2, height }];
   }
   const last = [{ left: 0, top, width: w1, height: h2 }, { left, top, width: w2, height: h2 }];
   if (count === 3) return upright(room) ? [{ left: 0, top: 0, width, height: h1 }, ...last] : [{ left: 0, top: 0, width: w1, height }, { left, top: 0, width: w2, height: h1 }, last[1]];
   return [{ left: 0, top: 0, width: w1, height: h1 }, { left, top: 0, width: w2, height: h1 }, ...last];
}

// The bars between them: `x` moves sideways and `y` up and down. VI: Các vạch chia giữa chúng: `x` dời ngang và `y` dời dọc.
export function barsOf(count: number, room: Room, split: Split): { way: 'x' | 'y'; box: Box }[] {
   if (count < 2) return [];
   const [left] = parts(room.width, split.x);
   const [top] = parts(room.height, split.y);
   const tall = upright(room);
   const x = { way: 'x' as const, box: { left, top: 0, width: GAP, height: room.height } };
   const y = { way: 'y' as const, box: { left: 0, top, width: room.width, height: GAP } };
   if (count === 2) return [tall ? y : x];
   if (count === 4) return [x, y];
   if (tall) return [y, { way: 'x', box: { ...x.box, top: top + GAP, height: room.height - top - GAP } }];
   return [x, { way: 'y', box: { ...y.box, left: left + GAP, width: room.width - left - GAP } }];
}

const within = (share: number) => Math.min(1 - LEAST, Math.max(LEAST, share));
export const splitBy = (split: Split, way: 'x' | 'y', by: number, room: Room): Split => ({ ...split, [way]: within(split[way] + by / ((way === 'x' ? room.width : room.height) - GAP)) });

// Makes one tile larger or smaller (`by` is a share, below 0 for smaller). A tile that has the whole of one way changes in the other.
// VI: Cho một ô to hơn hoặc nhỏ hơn (`by` là một phần, âm là nhỏ hơn). Ô đã chiếm trọn một chiều thì đổi theo chiều kia.
export function sized(count: number, at: number, room: Room, split: Split, by: number): Split {
   const box = boxesOf(count, room, split)[at];
   if (!box || count < 2) return split;
   const x = box.width < room.width ? within(split.x + (box.left ? -by : by)) : split.x;
   const y = box.height < room.height ? within(split.y + (box.top ? -by : by)) : split.y;
   return { x, y };
}

// Which tile is under a point, counted from the corner of the first one. VI: Ô nào nằm dưới một điểm, tính từ góc của ô đầu.
export const tileAt = (boxes: Box[], x: number, y: number) => {
   const at = boxes.findIndex(({ left, top, width, height }) => x >= left && x < left + width && y >= top && y < top + height);
   return at < 0 ? undefined : at;
};

// While the person types in a tile, it takes what is left of its column over the keyboard (`covered` dp of the room); the others of that
// column are out of sight for as long. VI: Khi người dùng gõ trong một ô, nó lấy phần còn lại của cột phía trên bàn phím (che mất `covered` dp);
// VI: các ô khác của cột đó tạm khuất.
export function overKeyboard(boxes: Box[], at: number, room: Room, covered: number): { box: Box; hidden: number[] } {
   const { left, width } = boxes[at];
   const box = { left, width, top: 0, height: Math.max(120, room.height - covered) };
   return { box, hidden: boxes.flatMap((one, index) => (index !== at && one.left < left + width && one.left + one.width > left && one.top < box.height ? [index] : [])) };
}

// Pages that are no tile of a desk take all the room of the tiles; so does Git when it was opened over something else.
// VI: Các trang không phải ô của bàn thì dùng hết chỗ của các ô; Git cũng vậy khi được mở từ trên một thứ khác.
const PAGES = new Set<Route['name']>(['project', 'new', 'sessions', 'read', 'usage', 'automations', 'tasks', 'task', 'flow', 'room', 'files', 'commit', 'run', 'log', 'settings', 'look', 'notices', 'people', 'talk', 'people-info', 'people-find', 'people-new', 'people-task', 'pair']);
const isPage = (route: Route, index: number) => PAGES.has(route.name) || (route.name === 'changes' && index > 1);
export const fills = (stack: Route[]) => stack.some(isPage);
// The stack without them, for a tile that is left. VI: Chồng trang bỏ các trang đó, cho ô mà người dùng rời đi.
export const settled = (stack: Route[]) => {
   const at = stack.findIndex((route, index) => index > 0 && isPage(route, index));
   return at < 0 ? stack : stack.slice(0, at);
};

// The page in a stack that stands beside what was opened from it, when there is room. VI: Trang trong chồng sẽ đứng cạnh thứ được mở từ nó, khi đủ chỗ.
export const BESIDE_FROM = 760;
const LISTS = new Set<Route['name']>(['changes', 'files', 'sessions', 'tasks', 'people']);
// These were not opened from a list, whatever lies under them. VI: Các trang này không mở từ danh sách nào, dù bên dưới có gì.
const ALONE = new Set<Route['name']>(['new', 'settings', 'look', 'notices', 'usage', 'automations', 'pair']);
// A run of CI stands beside the Checks it was opened from, and a log beside its run. VI: Lượt chạy CI đứng cạnh trang Checks đã mở nó, và log đứng cạnh lượt của nó.
const OPENED = new Set<Route['name'] | undefined>(['run', 'log']);
export const listIn = (stack: Route[]) => (ALONE.has(stack[stack.length - 1].name) ? -1 : stack.findLastIndex(({ name }, index) => LISTS.has(name) || OPENED.has(stack[index + 1]?.name)));

// Pages of one column: on a tablet no wider than COLUMN, in the middle of their room. Lists, code and the tiles use all of it.
// VI: Các trang một cột: trên máy tính bảng không rộng quá COLUMN, nằm giữa phần của chúng. Danh sách, code và các ô dùng hết chỗ.
export const COLUMN = 700;
const COLUMNS = new Set<Route['name']>([...ALONE, 'read', 'task', 'flow', 'people-info', 'people-find', 'people-new', 'people-task']);
export const isColumn = ({ name }: Route) => COLUMNS.has(name);

// Whether two routes show the same thing, whatever they were opened with. VI: Hai route có cho xem cùng một thứ không, bất kể được mở kèm gì.
export const sameTab = (one: Route | undefined, other: Route) => {
   const plain = (route: Route) => JSON.stringify({ ...route, title: undefined, line: undefined, files: undefined, tab: undefined, ...(route.name === 'session' ? route.tabId && { worktreeId: undefined } : { chatId: undefined }) });
   return !!one && plain(one) === plain(other);
};
export const holds = (stack: Route[], tab: Tab) => stack.some((route) => sameTab(route, tab));
// The tabs to fill tiles with: none that a tile has, and each page once, for every Git tab of a worktree opens the same one.
// VI: Các tab để lấp vào ô: bỏ tab đã có ô hiện, và mỗi trang chỉ một lần, vì mọi tab Git của một worktree đều mở cùng một trang.
export const unshown = (tabs: Tab[], panes: Pick<Pane, 'stack'>[]) => tabs.filter((tab, index) => tabs.findIndex((one) => sameTab(one, tab)) === index && !panes.some(({ stack }) => holds(stack, tab)));

// What was saved, read with care; the desks used last are kept. VI: Phần đã lưu, đọc một cách cẩn thận; giữ các bàn dùng gần nhất.
export function keptFrom(given: unknown): Record<string, Kept> {
   const share = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? within(value) : 0.5);
   return Object.fromEntries(
      Object.entries((given ?? {}) as Record<string, Partial<Kept> | null>).flatMap(([key, one]) => {
         if (!Array.isArray(one?.tabs) || !one.tabs.length) return [];
         const tabs = one.tabs.slice(0, MOST_TILES).map((id) => (typeof id === 'string' ? id : null));
         return [[key, { tabs, at: Math.min(tabs.length - 1, Math.max(0, Math.trunc(Number(one.at)) || 0)), split: { x: share(one.split?.x), y: share(one.split?.y) }, used: Number(one.used) || 0 }]];
      })
   );
}
// How a desk was left, by the id of any of its worktrees: from before there was a desk for each project, each worktree had its own, and the one
// used last stands for all. VI: Bàn được để lại ra sao, theo id của bất kỳ worktree nào thuộc nó: trước khi mỗi dự án có một bàn thì mỗi worktree có
// VI: một bàn riêng, và bàn dùng gần nhất đại diện cho tất cả.
export const keptOf = (all: Record<string, Kept>, hostId: string, isOwn: (id: string) => boolean): Kept | undefined =>
   Object.entries(all).filter(([key]) => key.startsWith(`${hostId}:`) && isOwn(key.slice(hostId.length + 1))).sort(([, one], [, other]) => other.used - one.used)[0]?.[1];
export const newestKept = (all: Record<string, Kept>) => Object.fromEntries(Object.entries(all).sort(([, one], [, other]) => other.used - one.used).slice(0, MOST_KEPT));
