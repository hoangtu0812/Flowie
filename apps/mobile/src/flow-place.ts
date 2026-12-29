// Where the steps of a flow that is being set up stand on a phone (DTD-2284), and the lines between them: one under another, those that may run at
// the same time side by side, in the order they have on the computer's board. Only what is drawn here: the places on that board stay as they are.
// Free of React Native, so scripts/check-flow-setup.mjs tests it in Node.
// VI: Chỗ đứng trên điện thoại của các bước trong quy trình đang thiết lập (DTD-2284), và dây nối giữa chúng: xếp dọc, các bước chạy được cùng lúc thì nằm
// VI: cạnh nhau, theo đúng thứ tự trên bảng vẽ của máy tính. Đây chỉ là hình vẽ ở điện thoại: chỗ đứng trên bảng vẽ kia giữ nguyên. Không phụ thuộc React
// VI: Native, để scripts/check-flow-setup.mjs kiểm thử được bằng Node.
import type { Board, Placed } from './flow-edit.generated.ts';
import { columns, find, from, type FlowLink } from './flow.generated.ts';

export type Box = { x: number; y: number; w: number; h: number };
export type Rope = { id: string; kind: FlowLink['kind']; d: string; tip: string; x: number; y: number };
const [STEP, GATE, SPACE, LEFT, LANE, WIDEST, BESIDE] = [58, 46, 44, 14, 44, 236, 10];

export function placeBoard(board: Board, width: number) {
   const box: Record<string, Box> = {};
   const row = new Map<string, number>();
   const room = width - LEFT - LANE;
   let y = 14;
   columns(board).forEach((ids, index) => {
      const steps = ids.map((id) => find(board, id) as Placed).sort((one, other) => one.y - other.y);
      const wide = steps.length === 1 ? Math.min(WIDEST, room) : (room - BESIDE * (steps.length - 1)) / steps.length;
      const tall = steps.every(({ kind }) => kind === 'gate') ? GATE : STEP;
      const start = LEFT + (room - wide * steps.length - BESIDE * (steps.length - 1)) / 2;
      steps.forEach(({ id }, at) => {
         box[id] = { x: start + at * (wide + BESIDE), y, w: wide, h: tall };
         row.set(id, index);
      });
      y += tall + SPACE;
   });
   let backs = 0;
   const taken: { x: number; y: number }[] = [];
   const ropes = board.links.map((link): Rope => {
      const [a, b] = [box[link.a]!, box[link.b]!];
      const drawn = link.kind === 'fail' ? goesBack(a, b, width - 36 + (backs++ % 4) * 9, Object.values(box)) : goesOn(a, b, row.get(link.b)! - row.get(link.a)! > 1);
      const rope = { id: link.id, kind: link.kind, ...drawn, x: Math.min(drawn.x, width - 22) };
      // No mark stands on another. VI: Không dấu nào nằm đè lên dấu khác.
      while (taken.some((one) => Math.abs(one.x - rope.x) < 40 && Math.abs(one.y - rope.y) < 26)) rope.y += 27;
      taken.push(rope);
      return rope;
   });
   // The last steps have a plus under them. VI: Các bước cuối có dấu cộng ở phía dưới.
   const ends = board.steps.filter(({ id }) => !from(board, id).length).map(({ id }) => ({ id, x: box[id]!.x + box[id]!.w / 2, y: box[id]!.y + box[id]!.h + 20 }));
   return { box, ropes, ends, height: y - SPACE + 40 };
}

// A long line goes round the left of the steps between. VI: Dây dài đi vòng bên trái các bước nằm giữa.
function goesOn(a: Box, b: Box, long: boolean) {
   const [y, v] = [a.y + a.h, b.y - 2];
   const middle = (y + v) / 2;
   if (long) {
      const [s, t] = [a.x + 16, b.x + 16];
      const [p, q] = [Math.max(-8, s - 60), Math.max(-8, t - 60)];
      return { d: `M${s} ${y}C${p} ${y + 60} ${q} ${v - 60} ${t} ${v}`, tip: `M${t - 7} ${v - 5}L${t} ${v}L${t + 1} ${v - 8}`, x: (s + t + 3 * (p + q)) / 8, y: middle };
   }
   const [x, u] = [a.x + a.w / 2, b.x + b.w / 2];
   return { d: `M${x} ${y}C${x} ${middle} ${u} ${middle} ${u} ${v}`, tip: `M${u - 4.5} ${v - 7}L${u} ${v}L${u + 4.5} ${v - 7}`, x: (x + u) / 2, y: middle };
}
// Up along the right edge. A step with another one on its right is left from below and reached from above, so the line does not run behind that one.
// VI: Đi lên dọc mép phải. Bước có bước khác ở bên phải thì dây ra từ phía dưới và vào từ phía trên, để không chạy sau bước kia.
function goesBack(a: Box, b: Box, edge: number, all: Box[]) {
   const crowded = (one: Box) => all.some(({ x, y }) => y === one.y && x > one.x);
   const [under, over] = [crowded(a), crowded(b)];
   const [out, back] = [a.x + a.w - 14, b.x + b.w - 14];
   const [y, v] = [under ? a.y + a.h + 11 : a.y + a.h / 2, over ? b.y - 13 : b.y + b.h / 2];
   const side = b.x + b.w + 2;
   return {
      d: `${under ? `M${out} ${a.y + a.h}V${y}` : `M${a.x + a.w} ${y}`}H${edge - 8}Q${edge} ${y} ${edge} ${y - 8}V${v + 8}Q${edge} ${v} ${edge - 8} ${v}H${over ? `${back + 6}Q${back} ${v} ${back} ${v + 6}V${b.y - 2}` : side}`,
      tip: over ? `M${back - 4} ${b.y - 7}L${back} ${b.y - 2}L${back + 4} ${b.y - 7}` : `M${side + 7} ${v - 4.5}L${side} ${v}L${side + 7} ${v + 4.5}`,
      x: edge - 6,
      y: (y + v) / 2,
   };
}

// What a step that is held stands over: a line it may go into, or a step to stand beside or to be joined to. VI: Bước đang được giữ nằm trên cái gì: một dây có thể
// VI: chen vào, hoặc một bước để đứng cạnh hay để nối tới.
export type Target = { on: string } | { by: string };
const NEAR = 24;
export function targetAt(board: Board, { box, ropes }: ReturnType<typeof placeBoard>, own: string, x: number, y: number): Target | undefined {
   const link = ropes.find((one) => {
      const { a, b } = board.links.find(({ id }) => id === one.id)!;
      return one.kind !== 'fail' && a !== own && b !== own && Math.abs(one.x - x) < NEAR && Math.abs(one.y - y) < NEAR;
   });
   if (link) return { on: link.id };
   const by = Object.entries(box).find(([id, one]) => id !== own && x > one.x && x < one.x + one.w && y > one.y && y < one.y + one.h)?.[0];
   return by ? { by } : undefined;
}
