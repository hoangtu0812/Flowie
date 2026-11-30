/**
 * Geometry of the UI Map canvas: the arrows between screen cards and the tidy grid.
 * VI: Hình học của canvas UI Map: mũi tên giữa các thẻ màn hình và lưới xếp gọn.
 */

export type CardBox = { id: string; key: string; x: number; y: number; links: string[] };
export type Connection = { id: string; from: string; to: string; both: boolean; d: string };
export type Group = {
   prefix: string;
   ids: string[];
   x: number;
   y: number;
   width: number;
   height: number;
};

const GROUP_MIN = 3;
const pathOf = (key: string) => key.replace(/[#?].*$/, '');
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

/**
 * Screens of one page form a group: the canvas frames them together and leaves out the tab
 * switches between them, which would otherwise draw a line between every pair. A screen belongs
 * to its own path when other screens share that path with another query or hash (the tabs
 * /orders/[id]?tab=plan, /orders/[id]?tab=assets and /orders/[id] itself), otherwise to its parent
 * route (the tabs /orders/[id]/plan, /orders/[id]/assets, or a sub-page /orders/[id]/assign). A
 * group needs at least three screens.
 * VI: Các màn hình của một trang tạo thành nhóm: canvas đóng khung chúng chung và bỏ các đường
 * VI: chuyển tab giữa chúng, vốn sẽ vẽ một đường giữa mọi cặp. Màn hình thuộc chính đường dẫn của
 * VI: nó khi có màn hình khác cùng đường dẫn nhưng khác query hay hash (các tab
 * VI: /orders/[id]?tab=plan, /orders/[id]?tab=assets và chính /orders/[id]), ngược lại thuộc route
 * VI: cha (các tab /orders/[id]/plan, /orders/[id]/assets, hay trang con /orders/[id]/assign). Nhóm
 * VI: cần ít nhất ba màn hình.
 */
export function groupOf(cards: Pick<CardBox, 'id' | 'key'>[]): Map<string, string> {
   const paths = new Map<string, number>();
   for (const card of cards) paths.set(pathOf(card.key), (paths.get(pathOf(card.key)) ?? 0) + 1);
   const members = new Map<string, string[]>();
   for (const card of cards) {
      const path = pathOf(card.key);
      const page = (paths.get(path) ?? 0) > 1 ? path : parentOf(path);
      if (page) members.set(page, [...(members.get(page) ?? []), card.id]);
   }
   const group = new Map<string, string>();
   for (const [page, ids] of members)
      if (ids.length >= GROUP_MIN) for (const id of ids) group.set(id, page);
   return group;
}

/** The frame around each group's cards. VI: Khung bao quanh các thẻ của từng nhóm. */
export function groups(cards: CardBox[], width: number, height: number, padding = 20): Group[] {
   const group = groupOf(cards);
   const boxes = new Map<string, CardBox[]>();
   for (const card of cards) {
      const prefix = group.get(card.id);
      if (prefix) boxes.set(prefix, [...(boxes.get(prefix) ?? []), card]);
   }
   return [...boxes].map(([prefix, members]) => {
      const left = Math.min(...members.map((c) => c.x)) - padding;
      const top = Math.min(...members.map((c) => c.y)) - padding - 24;
      return {
         prefix,
         ids: members.map((c) => c.id),
         x: left,
         y: top,
         width: Math.max(...members.map((c) => c.x + width)) + padding - left,
         height: Math.max(...members.map((c) => c.y + height)) + padding - top,
      };
   });
}

/**
 * One connection per pair of linked screens, marked `both` when they link to each other, so tabs
 * that all link to one another draw one line per pair instead of two. Each line leaves from the
 * card sides that face each other: left/right when the cards sit side by side, top/bottom when
 * one is above the other.
 * VI: Mỗi cặp màn hình có liên kết chỉ một đường, đánh dấu `both` khi chúng link qua lại, để các
 * VI: tab link lẫn nhau vẽ một đường mỗi cặp thay vì hai. Mỗi đường đi ra từ cạnh hai thẻ nhìn
 * VI: vào nhau: trái/phải khi thẻ nằm cạnh nhau, trên/dưới khi thẻ này nằm trên thẻ kia.
 */
export function connections(cards: CardBox[], width: number, height: number): Connection[] {
   const byKey = new Map(cards.map((card) => [card.key, card]));
   const group = groupOf(cards);
   const pairs = new Map<string, { from: CardBox; to: CardBox; both: boolean }>();
   for (const from of cards)
      for (const key of from.links) {
         const to = byKey.get(key);
         if (!to || to.id === from.id) continue;
         if (group.get(to.id) && group.get(to.id) === group.get(from.id)) continue;
         // Several screens of one group linking to the same screen draw one line between them.
         // VI: Nhiều màn hình của một nhóm cùng link tới một màn hình thì chỉ vẽ một đường.
         const end = (card: CardBox) => group.get(card.id) ?? card.id;
         const reverse = pairs.get(`${end(to)}>${end(from)}`);
         if (reverse) reverse.both = true;
         else if (!pairs.has(`${end(from)}>${end(to)}`))
            pairs.set(`${end(from)}>${end(to)}`, { from, to, both: false });
      }
   return [...pairs.entries()].map(([id, { from, to, both }]) => {
      const dx = to.x + width / 2 - (from.x + width / 2);
      const dy = to.y + height / 2 - (from.y + height / 2);
      let d: string;
      if (Math.abs(dx) >= Math.abs(dy) * (width / height)) {
         const x1 = dx >= 0 ? from.x + width : from.x;
         const x2 = dx >= 0 ? to.x : to.x + width;
         const y1 = from.y + height / 2;
         const y2 = to.y + height / 2;
         const bend = Math.max(30, Math.abs(x2 - x1) / 2) * Math.sign(dx || 1);
         d = `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`;
      } else {
         const y1 = dy >= 0 ? from.y + height : from.y;
         const y2 = dy >= 0 ? to.y : to.y + height;
         const x1 = from.x + width / 2;
         const x2 = to.x + width / 2;
         const bend = Math.max(30, Math.abs(y2 - y1) / 2) * Math.sign(dy || 1);
         d = `M${x1},${y1} C${x1},${y1 + bend} ${x2},${y2 - bend} ${x2},${y2}`;
      }
      return { id, from: from.id, to: to.id, both, d };
   });
}

/**
 * Positions that put the cards in reading order (top to bottom, then left to right) on a grid
 * sized to the cards, with `columns` cards per row; each group starts a row of its own so its
 * frame never overlaps other cards.
 * VI: Vị trí xếp các thẻ theo thứ tự đọc (trên xuống, rồi trái sang) trên lưới vừa kích thước
 * VI: thẻ, `columns` thẻ mỗi hàng; mỗi nhóm bắt đầu một hàng riêng để khung của nó không đè lên
 * VI: thẻ khác.
 */
export function tidy(
   cards: Pick<CardBox, 'id' | 'key' | 'x' | 'y'>[],
   width: number,
   height: number,
   columns = 4
): Map<string, { x: number; y: number }> {
   const group = groupOf(cards);
   const rows = new Map<string, string[]>();
   for (const card of [...cards].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const bucket = group.get(card.id) ?? '';
      rows.set(bucket, [...(rows.get(bucket) ?? []), card.id]);
   }
   const positions = new Map<string, { x: number; y: number }>();
   let row = 0;
   for (const ids of rows.values()) {
      ids.forEach((id, index) =>
         positions.set(id, {
            x: (index % columns) * (width + 80),
            y: (row + Math.floor(index / columns)) * (height + 120),
         })
      );
      row += Math.ceil(ids.length / columns);
   }
   return positions;
}
