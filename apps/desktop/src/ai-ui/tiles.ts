// How Developer mode lays out a worktree's tabs (DTD-2021): a split tree whose leaves are the ids of the tabs shown, or
// `empty:…` for a tile with nothing in it yet. Only arithmetic is here, so it is tested without the app.
// VI: Developer mode xếp các tab của một worktree thế nào (DTD-2021): cây chia khung có lá là id của tab đang hiện, hoặc
// VI: `empty:…` cho ô chưa có gì. Ở đây chỉ có phép tính, nên test được mà không cần mở app.
import type { LayoutNode } from '../ai/types';

export type Direction = 'horizontal' | 'vertical';
export type Rect = { left: number; top: number; width: number; height: number };
export type Tiles = { root: LayoutNode; active: string; zoom?: boolean };
export const MOST_TILES = 6;
export const GAP = 8;

const leaf = (id: string): LayoutNode => ({ type: 'leaf', id });
export const isEmpty = (id: string) => id.startsWith('empty:');
export const leaves = (node: LayoutNode): string[] => (node.type === 'leaf' ? [node.id] : [...leaves(node.first), ...leaves(node.second)]);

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

// `path` names a split by its turns from the root: 0 for first, 1 for second. VI: `path` chỉ một chỗ chia theo các lượt rẽ từ gốc: 0 là first, 1 là second.
export function withRatio(node: LayoutNode, path: string, ratio: number, at = ''): LayoutNode {
   if (node.type === 'leaf') return node;
   if (at === path) return { ...node, ratio: Math.min(0.85, Math.max(0.15, ratio)) };
   return { ...node, first: withRatio(node.first, path, ratio, `${at}0`), second: withRatio(node.second, path, ratio, `${at}1`) };
}

// Where each tile and each seam between tiles goes. VI: Vị trí của từng ô và từng đường ranh giữa các ô.
export type Seam = { path: string; direction: Direction; around: Rect; at: Rect };
export function placed(node: LayoutNode, box: Rect, path = ''): { tiles: Map<string, Rect>; seams: Seam[] } {
   if (node.type === 'leaf') return { tiles: new Map([[node.id, box]]), seams: [] };
   const row = node.direction === 'horizontal';
   const room = (row ? box.width : box.height) - GAP;
   const size = Math.round(room * (node.ratio ?? 0.5));
   const first = placed(node.first, row ? { ...box, width: size } : { ...box, height: size }, `${path}0`);
   const second = placed(
      node.second,
      row ? { ...box, left: box.left + size + GAP, width: room - size } : { ...box, top: box.top + size + GAP, height: room - size },
      `${path}1`
   );
   const at = row ? { ...box, left: box.left + size, width: GAP } : { ...box, top: box.top + size, height: GAP };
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
   const { width, height } = rects.get(largest)!;
   return { root: splitLeaf(tiles.root, largest, width >= height ? 'horizontal' : 'vertical', id), active: id };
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
