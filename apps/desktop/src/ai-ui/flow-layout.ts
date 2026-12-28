// Where each step of a flow stands (DTD-2281): from left to right when there is room, otherwise from top to bottom, and the lines
// between the steps. Any graph: a step stands after everything it waits for, and a long line goes round the steps between.
// VI: Chỗ của từng bước trong quy trình (DTD-2281): từ trái sang phải khi đủ rộng, không thì từ trên xuống, và dây nối giữa các bước. Đúng
// VI: với mọi sơ đồ: bước đứng sau mọi thứ nó chờ, và dây dài đi vòng qua các bước nằm giữa.
import { columns } from '../ai/flow';
import type { RunView } from '../ai/flow-runs';

type Box = { x: number; y: number; w: number; h: number };
type Shape = { steps: Pick<RunView['steps'][number], 'id' | 'kind' | 'state'>[]; links: RunView['links'] };
export type Back = { id: string; d: string; tip: string; x: number; y: number; active: boolean; round: number; rounds: number };

const [HIGH, GATE, SIDE_BY_SIDE] = [58, 58, 860];

export function layOut(shape: Shape, width: number) {
   const cols = columns(shape);
   const gates = new Set(shape.steps.filter(({ kind }) => kind === 'gate').map(({ id }) => id));
   const allGates = (column: string[]) => column.every((id) => gates.has(id));
   const at = new Map(cols.flatMap((column, index) => column.map((id) => [id, index] as const)));
   const long = shape.links.filter(({ a, b, kind }) => kind !== 'fail' && at.get(b)! - at.get(a)! > 1);
   const groups = grouped(shape, at);
   const most = Math.max(...cols.map(({ length }) => length));
   const tall = (count: number) => count * HIGH + (count - 1) * 18;
   const box: Record<string, Box> = {};
   const flat = width >= SIDE_BY_SIDE;
   if (flat) {
      const narrow = cols.filter(allGates).length;
      const gap = Math.min(46, Math.max(20, (width - 900) / 14 + 22));
      const wide = Math.min(212, Math.max(130, (width - 36 - narrow * GATE - (cols.length - 1) * gap) / Math.max(1, cols.length - narrow)));
      const all = (cols.length - narrow) * wide + narrow * GATE + (cols.length - 1) * gap;
      const room = Math.max(width, all + 36);
      const top = 34 + 20 * Math.max(0, groups.length - 1);
      const middle = top + tall(most) / 2;
      let x = (room - all) / 2;
      for (const column of cols) {
         const w = allGates(column) ? GATE : wide;
         column.forEach((id, index) => (box[id] = { x, y: middle - tall(column.length) / 2 + index * (HIGH + 18), w, h: HIGH }));
         x += w + gap;
      }
      const foot = top + tall(most) + (long.length ? 14 : 0);
      return { box, width: room, height: foot + 34, flat, lines: lines(shape, box, true, long, foot - 4), backs: groups.map((one, index) => backFlat(one, box, index)) };
   }
   const [left, right] = [long.length ? 26 : 16, 46];
   let y = 14;
   for (const column of cols) {
      const h = allGates(column) ? 40 : HIGH;
      const w = (width - left - right - (column.length - 1) * 10) / column.length;
      column.forEach((id, index) => (box[id] = { x: left + index * (w + 10), y, w, h }));
      y += h + 22;
   }
   return { box, width, height: y - 8, flat, lines: lines(shape, box, false, long, 10), backs: groups.map((one) => backDown(one, box, width)) };
}

// The lines that send work back between the same two columns are drawn as one: the one in use, or else the first.
// VI: Các dây trả việc giữa cùng hai cột được vẽ thành một: dây đang dùng, không thì dây đầu tiên.
function grouped({ steps, links }: Shape, at: Map<string, number>) {
   const found = new Map<string, RunView['links'][number]>();
   for (const link of links) {
      if (link.kind !== 'fail') continue;
      const key = `${at.get(link.a)} ${at.get(link.b)}`;
      const known = found.get(key);
      if (!known || (!known.active && link.active) || (known.active === link.active && (link.round ?? 1) > (known.round ?? 1))) found.set(key, link);
   }
   return [...found.values()].filter(({ a, b }) => steps.some(({ id }) => id === a) && steps.some(({ id }) => id === b));
}

function lines({ steps, links }: Shape, box: Record<string, Box>, flat: boolean, long: RunView['links'], lane: number) {
   const state = (id: string) => steps.find((one) => one.id === id)!.state;
   const sent = new Set(links.flatMap(({ active, to, b }) => (active ? [to ?? b] : [])));
   return links.filter(({ kind }) => kind !== 'fail').map((link) => {
      const [a, b] = [box[link.a]!, box[link.b]!];
      const [from, to] = [state(link.a), state(link.b)];
      const others = links.filter((one) => one.kind !== 'fail' && one.b === link.b);
      // Past a step left out the line goes on only when every step beside it was left out too. VI: Qua một bước bị bỏ thì dây chỉ nối tiếp khi mọi bước cạnh nó cũng bị bỏ.
      const live = to === 'run' && !sent.has(link.b) && (from === 'done' || (from === 'skip' && others.every((one) => state(one.a) === 'skip')));
      const look = live ? 'live' : from === 'skip' || to === 'skip' ? 'off' : from === 'done' && to !== 'idle' ? 'done' : '';
      const round = long.includes(link);
      let d: string;
      if (flat) {
         const [x, y, u, v] = [a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2];
         d = round ? `M${x} ${y}C${x + 16} ${y} ${x} ${lane} ${x + 18} ${lane}H${u - 18}C${u} ${lane} ${u - 16} ${v} ${u} ${v}` : `M${x} ${y}C${(x + u) / 2} ${y} ${(x + u) / 2} ${v} ${u} ${v}`;
      } else {
         const [x, y, u, v] = round ? [a.x, a.y + a.h / 2, b.x, b.y + b.h / 2] : [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y];
         d = round ? `M${x} ${y}H${lane + 8}Q${lane} ${y} ${lane} ${y + 8}V${v - 8}Q${lane} ${v} ${lane + 8} ${v}H${u}` : `M${x} ${y}C${x} ${(y + v) / 2} ${u} ${(y + v) / 2} ${u} ${v}`;
      }
      return { id: link.id, d, look, text: link.kind === 'if' ? link.text : undefined };
   });
}

const words = ({ id, active = false, round = 1, rounds = 3 }: RunView['links'][number]) => ({ id, active, round, rounds: Math.max(rounds, round) });

// Over the steps, or under them when it joins two that stand low. VI: Đi phía trên các bước, hoặc phía dưới khi nối hai bước nằm thấp.
function backFlat(link: RunView['links'][number], box: Record<string, Box>, index: number): Back {
   const [from, to] = [box[link.a]!, box[link.to ?? link.b]!];
   const top = Math.min(...Object.values(box).map(({ y }) => y));
   const low = !!link.active && from.y > top + HIGH && to.y > top + HIGH;
   const [a, b] = [from.x + from.w / 2, to.x + to.w / 2];
   const [f, t] = low ? [from.y + from.h, to.y + to.h] : [from.y, to.y];
   const y = low ? Math.max(f, t) + 22 : top - 22 - index * 20;
   return {
      ...words(link),
      d: `M${a} ${f}C${a} ${y} ${a} ${y} ${a - 18} ${y}H${b + 18}C${b} ${y} ${b} ${y} ${b} ${t}`,
      tip: `M${b - 5} ${t + (low ? 7 : -7)}L${b} ${t}L${b + 5} ${t + (low ? 7 : -7)}`,
      x: (a + b) / 2,
      y,
   };
}
function backDown(link: RunView['links'][number], box: Record<string, Box>, width: number): Back {
   const [from, to] = [box[link.a]!, box[link.to ?? link.b]!];
   const [y, v, x, edge] = [from.y + from.h / 2, to.y + to.h / 2, width - 46, width - 18];
   return {
      ...words(link),
      d: `M${x} ${y}H${edge - 8}Q${edge} ${y} ${edge} ${y - 8}V${v + 8}Q${edge} ${v} ${edge - 8} ${v}H${x}`,
      tip: `M${x + 7} ${v - 5}L${x} ${v}L${x + 7} ${v + 5}`,
      x: edge - 8,
      y: (y + v) / 2,
   };
}
