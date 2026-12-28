// How a worktree's tabs are laid out (DTD-2021): a split tree whose leaves are the ids of the tabs shown, or
// `empty:…` for a tile with nothing in it yet. Only arithmetic is here, so it is tested without the app.
// VI: Các tab của một worktree được xếp thế nào (DTD-2021): cây chia khung có lá là id của tab đang hiện, hoặc
// VI: `empty:…` cho ô chưa có gì. Ở đây chỉ có phép tính, nên test được mà không cần mở app.
export type LayoutNode =
   | { type: 'leaf'; id: string }
   | { type: 'split'; direction: Direction; first: LayoutNode; second: LayoutNode; ratio?: number };
export type Direction = 'horizontal' | 'vertical';
export type Rect = { left: number; top: number; width: number; height: number };
export type Tiles = { root: LayoutNode; active: string; zoom?: boolean };
export const MOST_TILES = 6;
// The looks of the window (Layouts.tsx) and the room each leaves between two tiles, in pixels. VI: Các kiểu của cửa sổ (Layouts.tsx) và khoảng hở giữa hai ô ở mỗi kiểu, tính bằng pixel.
export const GAPS = { loose: 8, joined: 1, side: 8, dock: 8 };
export type Layout = keyof typeof GAPS;

// The least width of a tile among three or more abreast. VI: Bề rộng tối thiểu của một ô khi có từ ba ô nằm ngang.
export const TILE = 320;
// A wide tile lower than this is not cut into one above the other. VI: Ô rộng mà thấp hơn mức này thì không cắt thành ô trên ô dưới.
const LOW = 360;

const leaf = (id: string): LayoutNode => ({ type: 'leaf', id });
export const isEmpty = (id: string) => id.startsWith('empty:');
// How many tiles stand side by side in the widest row. VI: Hàng rộng nhất có mấy ô đứng cạnh nhau.
export const across = (node: LayoutNode): number =>
   node.type === 'leaf' ? 1 : node.direction === 'horizontal' ? across(node.first) + across(node.second) : Math.max(across(node.first), across(node.second));
export const leaves = (node: LayoutNode): string[] => (node.type === 'leaf' ? [node.id] : [...leaves(node.first), ...leaves(node.second)]);

// A tree read from disk, without the parts that cannot be read: a neighbour takes their room. VI: Cây đọc từ đĩa, bỏ các phần không đọc được: phần bên cạnh chiếm chỗ của chúng.
export function readTree(saved: unknown): LayoutNode | undefined {
   const node = (saved ?? {}) as Partial<Extract<LayoutNode, { type: 'split' }>> & { id?: unknown };
   if (node.type !== 'split') return typeof node.id === 'string' ? leaf(node.id) : undefined;
   const [first, second] = [readTree(node.first), readTree(node.second)];
   const ratio = typeof node.ratio === 'number' && node.ratio > 0 && node.ratio < 1 ? node.ratio : 0.5;
   return first && second ? { type: 'split', direction: node.direction === 'vertical' ? 'vertical' : 'horizontal', first, second, ratio } : (first ?? second);
}

// The tree with leaf `id` replaced. VI: Cây với lá `id` được thay.
export function replaceLeaf(node: LayoutNode, id: string, by: LayoutNode): LayoutNode {
   if (node.type === 'leaf') return node.id === id ? by : node;
   return { ...node, first: replaceLeaf(node.first, id, by), second: replaceLeaf(node.second, id, by) };
}

export const splitLeaf = (node: LayoutNode, id: string, direction: Direction, added: string) =>
   replaceLeaf(node, id, { type: 'split', direction, first: leaf(id), second: leaf(added), ratio: 0.5 });

// The tree without leaf `id`, whose neighbour takes the room; undefined when nothing is left.
// VI: Cây không còn lá `id`, ô bên cạnh chiếm chỗ; undefined khi không còn gì.
export function dropLeaf(node: LayoutNode, id: string): LayoutNode | undefined {
   if (node.type === 'leaf') return node.id === id ? undefined : node;
   const first = dropLeaf(node.first, id);
   const second = dropLeaf(node.second, id);
   return first && second ? { ...node, first, second } : (first ?? second);
}

// The same tree with every leaf renamed; one without a name goes. VI: Cùng cây đó với mọi lá đổi tên; lá không có tên thì bỏ.
export function renameLeaves(node: LayoutNode, nameOf: (id: string) => string | undefined): LayoutNode | undefined {
   if (node.type === 'leaf') {
      const id = nameOf(node.id);
      return id ? leaf(id) : undefined;
   }
   const first = renameLeaves(node.first, nameOf);
   const second = renameLeaves(node.second, nameOf);
   return first && second ? { ...node, first, second } : (first ?? second);
}

// `path` names a split by its turns from the root: 0 for first, 1 for second. VI: `path` chỉ một chỗ chia theo các lượt rẽ từ gốc: 0 là first, 1 là second.
export function withRatio(node: LayoutNode, path: string, ratio: number, at = ''): LayoutNode {
   if (node.type === 'leaf') return node;
   if (at === path) return { ...node, ratio: Math.min(0.85, Math.max(0.15, ratio)) };
   return { ...node, first: withRatio(node.first, path, ratio, `${at}0`), second: withRatio(node.second, path, ratio, `${at}1`) };
}

// Puts tile `id` where it was dropped on tile `to`: the middle changes the two over, an edge puts it on that side of `to`.
// VI: Đặt ô `id` vào chỗ được thả trên ô `to`: giữa ô thì đổi chỗ hai ô, cạnh nào thì nằm ở phía đó của `to`.
export type Side = 'middle' | 'left' | 'right' | 'top' | 'bottom';
export function moveLeaf(tiles: Tiles, id: string, to: string, side: Side): Tiles {
   const ids = leaves(tiles.root);
   if (id === to || !ids.includes(id) || !ids.includes(to)) return tiles;
   if (side === 'middle') {
      const swap = (node: LayoutNode): LayoutNode =>
         node.type === 'leaf' ? (node.id === id ? leaf(to) : node.id === to ? leaf(id) : node) : { ...node, first: swap(node.first), second: swap(node.second) };
      return { ...tiles, root: swap(tiles.root), active: id };
   }
   const [first, second] = side === 'left' || side === 'top' ? [id, to] : [to, id];
   const pair: LayoutNode = { type: 'split', direction: side === 'left' || side === 'right' ? 'horizontal' : 'vertical', first: leaf(first), second: leaf(second), ratio: 0.5 };
   return { ...tiles, root: replaceLeaf(dropLeaf(tiles.root, id)!, to, pair), active: id };
}

// Where a point falls on a tile, and the part of it a tile dropped there would take: the outer quarter of each side is that side.
// VI: Một điểm rơi vào đâu trên ô, và phần mà ô thả ở đó sẽ chiếm: một phần tư ngoài cùng của mỗi phía là phía đó.
export function dropAt({ left, top, width, height }: Rect, x: number, y: number): { side: Side; part: Rect } {
   const [across, down] = [(x - left) / width, (y - top) / height];
   const near = Math.min(across, 1 - across, down, 1 - down);
   const [halfWidth, halfHeight] = [width / 2, height / 2];
   if (near > 0.25) return { side: 'middle', part: { left, top, width, height } };
   if (near === across) return { side: 'left', part: { left, top, width: halfWidth, height } };
   if (near === 1 - across) return { side: 'right', part: { left: left + halfWidth, top, width: halfWidth, height } };
   if (near === down) return { side: 'top', part: { left, top, width, height: halfHeight } };
   return { side: 'bottom', part: { left, top: top + halfHeight, width, height: halfHeight } };
}

// Where each tile and each seam between tiles goes. VI: Vị trí của từng ô và từng đường ranh giữa các ô.
export type Seam = { path: string; direction: Direction; around: Rect; at: Rect };
export function placed(node: LayoutNode, box: Rect, gap = GAPS.loose, path = ''): { tiles: Map<string, Rect>; seams: Seam[] } {
   if (node.type === 'leaf') return { tiles: new Map([[node.id, box]]), seams: [] };
   const row = node.direction === 'horizontal';
   const room = (row ? box.width : box.height) - gap;
   const size = Math.round(room * (node.ratio ?? 0.5));
   const first = placed(node.first, row ? { ...box, width: size } : { ...box, height: size }, gap, `${path}0`);
   const second = placed(
      node.second,
      row ? { ...box, left: box.left + size + gap, width: room - size } : { ...box, top: box.top + size + gap, height: room - size },
      gap,
      `${path}1`
   );
   const at = row ? { ...box, left: box.left + size, width: gap } : { ...box, top: box.top + size, height: gap };
   return { tiles: new Map([...first.tiles, ...second.tiles]), seams: [{ path, direction: node.direction, around: box, at }, ...first.seams, ...second.seams] };
}

// An even grid: one row up to three tiles, two rows from four. VI: Lưới đều: một hàng tới ba ô, hai hàng từ bốn ô.
export function grid(ids: string[]): LayoutNode {
   const line = (nodes: LayoutNode[], direction: Direction): LayoutNode =>
      nodes.length === 1 ? nodes[0]! : { type: 'split', direction, ratio: 1 / nodes.length, first: nodes[0]!, second: line(nodes.slice(1), direction) };
   const row = (some: string[]) => line(some.map(leaf), 'horizontal');
   if (ids.length < 4) return row(ids);
   const half = Math.ceil(ids.length / 2);
   return line([row(ids.slice(0, half)), row(ids.slice(half))], 'vertical');
}

// The two rows of the approved mockup: what is worked on above, what runs below. VI: Hai hàng của mockup đã duyệt: thứ đang làm ở trên, thứ đang chạy ở dưới.
export function twoRows(top: string[], bottom: string[]): LayoutNode {
   if (!top.length || !bottom.length) return grid([...top, ...bottom]);
   return { type: 'split', direction: 'vertical', ratio: 0.512, first: grid(top), second: grid(bottom) };
}

// The tiles once closed tabs are gone; the focus moves to a neighbour of the tile that held it.
// VI: Các ô sau khi bỏ những tab đã đóng; focus chuyển sang ô cạnh ô từng giữ nó.
export function without(tiles: Tiles, open: Set<string>): Tiles | undefined {
   const before = leaves(tiles.root);
   let root: LayoutNode | undefined = tiles.root;
   for (const id of before) if (!isEmpty(id) && !open.has(id) && root) root = dropLeaf(root, id);
   if (!root) return undefined;
   const left = leaves(root);
   if (left.length === before.length) return tiles;
   if (left.includes(tiles.active)) return { ...tiles, root };
   const near = before.slice(0, before.indexOf(tiles.active)).findLast((id) => left.includes(id)) ?? left[0]!;
   return { root, active: near };
}

// Shows a tab: the tile that has it, else the tile asked for (`into`), the empty tile in front, the tile already showing a
// document when this is one, a new tile cut from the largest one while there is room, and otherwise the tile in front.
// VI: Hiện một tab: ô đang có nó, không thì ô được yêu cầu (`into`), ô trống đang chọn, ô đang hiện tài liệu khi tab này cũng
// VI: là tài liệu, một ô mới cắt từ ô lớn nhất khi còn chỗ, và cuối cùng là ô đang chọn.
export function show(tiles: Tiles, id: string, { into, isDocument, box }: { into?: string; isDocument: (id: string) => boolean; box: Rect }): Tiles {
   const ids = leaves(tiles.root);
   if (ids.includes(id)) return tiles.active === id ? tiles : { ...tiles, active: id };
   const at = ids.includes(tiles.active) ? tiles.active : ids[0]!;
   const target =
      into && ids.includes(into) ? into
         : isEmpty(at) ? at
            : isDocument(id) ? ids.find((one) => one !== at && isDocument(one))
               : undefined;
   const zoom = target === at && tiles.zoom;
   if (target || ids.length >= MOST_TILES) return { root: replaceLeaf(tiles.root, target ?? at, leaf(id)), active: id, ...(zoom && { zoom }) };
   const rects = placed(tiles.root, box).tiles;
   const area = (one: string) => rects.get(one)!.width * rects.get(one)!.height;
   // The front tile, unless another is clearly larger. VI: Ô ở trước, trừ khi có ô khác lớn hơn hẳn.
   const largest = ids.reduce((best, one) => (area(one) > area(best) * 1.1 ? one : best), at);
   return { root: cut(tiles.root, largest, id, box) ?? replaceLeaf(tiles.root, at, leaf(id)), active: id };
}

// A tile cut in two along its longer side; nothing when the halves would be too low. VI: Cắt đôi một ô theo cạnh dài; không trả gì khi hai nửa sẽ quá thấp.
function cut(root: LayoutNode, target: string, id: string, box: Rect): LayoutNode | undefined {
   const { width, height } = placed(root, box).tiles.get(target)!;
   if (width < height) return splitLeaf(root, target, 'vertical', id);
   // Never more abreast than fit: tiles that need more room than there is would close the pinned list by themselves.
   // VI: Không bao giờ nhiều ô nằm ngang hơn chỗ cho phép: các ô cần nhiều chỗ hơn hiện có sẽ tự làm danh sách đang ghim đóng lại.
   const beside = splitLeaf(root, target, 'horizontal', id);
   if (across(beside) <= Math.max(across(root), 2, Math.floor(box.width / TILE))) return beside;
   return height < LOW ? undefined : splitLeaf(root, target, 'vertical', id);
}

// Shows what a worker does next to `lead`, the tab that gave it work. `guests`: the tabs here that work in other worktrees, the one
// that came last at the end. The room comes from `lead` or from a guest, whichever is larger. With no room left a guest gives its tile
// up, the one in front or else the last to come, and otherwise any tile but that of `lead`.
// VI: Hiện một worker cạnh `lead`, tab đã giao việc cho nó. `guests`: các tab ở đây làm việc trên worktree khác, tab tới sau cùng đứng cuối. Chỗ
// VI: được lấy từ `lead` hoặc từ một guest, tuỳ ô nào lớn hơn. Hết chỗ thì một guest nhường ô, là ô đang ở trước hoặc ô tới sau cùng, không có
// VI: guest thì ô nào cũng được trừ ô của `lead`.
export function showNear(tiles: Tiles, id: string, lead: string, guests: string[], box: Rect): Tiles {
   const ids = leaves(tiles.root);
   if (ids.includes(id) || isEmpty(tiles.active)) return show(tiles, id, { isDocument: () => false, box });
   const here = guests.filter((one) => ids.includes(one) && one !== lead);
   const rects = placed(tiles.root, box).tiles;
   const area = (one: string) => rects.get(one)!.width * rects.get(one)!.height;
   const larger = [...here.toReversed(), ...(ids.includes(lead) ? [lead] : [])].reduce<string | undefined>((best, one) => (best && area(one) <= area(best) * 1.1 ? best : one), undefined) ?? tiles.active;
   const root = ids.length < MOST_TILES ? cut(tiles.root, larger, id, box) : undefined;
   if (root) return { root, active: id };
   const others = ids.filter((one) => one !== lead);
   const gives = [here, others].map((some) => (some.includes(tiles.active) ? tiles.active : some.at(-1))).find(Boolean);
   return { root: gives ? replaceLeaf(tiles.root, gives, leaf(id)) : splitLeaf(tiles.root, lead, 'vertical', id), active: id };
}

// The tile next to `from` on one side, for the arrow keys. VI: Ô kế bên `from` ở một phía, cho các phím mũi tên.
export function beside(tiles: Map<string, Rect>, from: string, key: string): string | undefined {
   const here = tiles.get(from);
   if (!here) return;
   const middle = ({ left, top, width, height }: Rect) => [left + width / 2, top + height / 2] as const;
   const [x, y] = middle(here);
   const row = key === 'ArrowLeft' || key === 'ArrowRight';
   const sign = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
   let best: { id: string; far: number } | undefined;
   for (const [id, rect] of tiles) {
      const [otherX, otherY] = middle(rect);
      const along = (row ? otherX - x : otherY - y) * sign;
      const across = Math.abs(row ? otherY - y : otherX - x);
      if (id !== from && along > 1 && (!best || along + across * 2 < best.far)) best = { id, far: along + across * 2 };
   }
   return best?.id;
}
