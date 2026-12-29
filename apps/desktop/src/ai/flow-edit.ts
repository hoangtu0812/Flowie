// What the drawing board does to a flow (DTD-2282): places, new steps and lines, what is worth a second look, how two flows differ,
// and a trial along the lines. Plain data in and out, so the board stays thin and these rules are tested without a window.
// VI: Những gì bảng vẽ làm với một quy trình (DTD-2282): vị trí, bước và dây mới, điều nên xem lại, hai quy trình khác nhau ở đâu, và
// VI: chạy thử theo dây. Chỉ nhận và trả dữ liệu thuần, nên bảng vẽ gọn và các quy tắc này được test không cần cửa sổ.
import { after, before, checkFlow, columns, find, from, holds, into, KINDS, line, nameOf, step, type Flow, type FlowLink, type FlowStep, type StepKind, type Words } from './flow';

export const [WIDE, HIGH, GATE, GAP] = [168, 60, 100, 44];
export type Placed = FlowStep & { x: number; y: number };
export type Board = Omit<Flow, 'steps'> & { steps: Placed[] };
export const wideOf = ({ kind }: Pick<FlowStep, 'kind'>) => (kind === 'gate' ? GATE : WIDE);
const at = (board: Board, id: string) => find(board, id) as Placed;

// Puts every step in columns from left to right, each beside the steps it follows. VI: Xếp mọi bước thành cột từ trái sang phải, mỗi bước nằm ngang với các bước đứng trước nó.
export function arrange(flow: Flow): Board {
   const board = flow as Board;
   let x = 0;
   const middle = new Map<string, number>();
   for (const ids of columns(board)) {
      const mean = (id: string) => {
         const known = into(board, id).flatMap(({ a }) => middle.get(a) ?? []);
         return known.length ? known.reduce((sum, one) => sum + one, 0) / known.length : 0;
      };
      const column = ids.map((id) => ({ one: at(board, id), mean: mean(id) })).sort((a, b) => a.mean - b.mean);
      const wide = Math.max(...column.map(({ one }) => wideOf(one)));
      column.forEach(({ one }, index) => {
         one.x = x + (wide - wideOf(one)) / 2;
         one.y = Math.round((index - (column.length - 1) / 2) * (HIGH + 34));
         middle.set(one.id, one.y);
      });
      x += wide + GAP;
   }
   return board;
}
export const onBoard = (flow: Flow): Board => (flow.steps.every(({ x, y }) => x !== undefined && y !== undefined) ? (flow as Board) : arrange(flow));

/* ---- changes: each takes a copy the caller made and changes it ---- */
const freshId = (board: Board, kind: StepKind) => {
   let count = 1;
   while (find(board, `${kind}${count}`)) count += 1;
   return `${kind}${count}`;
};
// A name no other step has; empty while the usual name of its kind is still free. VI: Tên chưa bước nào dùng; để trống khi tên thường dùng của loại đó còn trống.
export function freeName(board: Board, base: string, usual: string, lang: keyof Words) {
   const used = new Set(board.steps.map((one) => nameOf(one)[lang]));
   if (!used.has(base)) return base === usual ? '' : base;
   let count = 2;
   while (used.has(`${base} ${count}`)) count += 1;
   return `${base} ${count}`;
}
const freePlace = (board: Board, x: number, y: number) => {
   while (board.steps.some((one) => Math.abs(one.x - x) < WIDE + 6 && Math.abs(one.y - y) < HIGH + 10)) y += HIGH + 24;
   return { x, y };
};
// Puts a step in the middle of a line; what comes after moves on when there is no room. VI: Đặt một bước vào giữa một dây; phần phía sau lùi ra khi không đủ chỗ.
function between(board: Board, one: Placed, link: FlowLink) {
   const [a, b] = [at(board, link.a), at(board, link.b)];
   const short = a.x + wideOf(a) + GAP * 2 + wideOf(one) - b.x;
   if (short > 0) for (const id of [b.id, ...after(board, b.id)]) at(board, id).x += short;
   Object.assign(one, { x: a.x + wideOf(a) + GAP, y: Math.round((a.y + b.y) / 2) });
   board.steps.push(one);
   board.links = board.links.filter((other) => other !== link);
   board.links.push({ ...line(a.id, one.id, link.kind), ...(link.text && { text: link.text }) }, line(one.id, b.id));
}
export const grid = (value: number) => Math.round(value / 10) * 10;

// Joins two steps. A line that would close a ring becomes "not good enough, go back", which always has a limit of rounds. A step
// sends work back one way only, so a new line of that kind takes the place of the one before.
// VI: Nối hai bước. Dây khép thành vòng thì thành "chưa đạt thì quay lại", luôn có giới hạn số vòng. Mỗi bước chỉ trả việc về một
// VI: nơi, nên dây mới loại đó thay cho dây cũ.
export function join(board: Board, a: string, b: string): FlowLink | undefined {
   if (a === b || !find(board, a) || !find(board, b)) return undefined;
   const known = board.links.find((one) => one.a === a && one.b === b);
   if (known) return known;
   const back = after(board, b).has(a);
   if (back) board.links = board.links.filter((one) => one.a !== a || one.kind !== 'fail');
   const link = line(a, b, back ? 'fail' : 'ok');
   board.links.push(link);
   return link;
}
// Takes a step away and joins what stood before it to what stood after. VI: Bỏ một bước và nối phần trước với phần sau nó.
export function drop(board: Board, id: string) {
   const [early, late] = [into(board, id), from(board, id)];
   board.links = board.links.filter(({ a, b }) => a !== id && b !== id);
   board.steps = board.steps.filter((one) => one.id !== id);
   for (const { a, kind, text } of early) {
      for (const { b } of late) if (!board.links.some((one) => one.a === a && one.b === b)) board.links.push({ ...line(a, b, kind), ...(text && { text }) });
   }
}
// The nearest step that writes code before this one. VI: Bước viết code gần nhất nằm trước bước này.
function coder(board: Board, id: string) {
   const seen = new Set([id]);
   for (const one of seen) {
      for (const { a } of into(board, one)) {
         if (find(board, a)!.kind === 'code') return a;
         seen.add(a);
      }
   }
   return undefined;
}
// Where a new step goes: into the middle of a line, after a step, at a place, or at the end. VI: Chỗ của bước mới: giữa một dây, sau một bước, tại một vị trí, hoặc ở cuối.
export type Where = { on?: string; after?: string; x?: number; y?: number };
export function add(board: Board, kind: StepKind, lang: keyof Words, where: Where = {}): Placed {
   const usual = KINDS[kind].name[lang];
   const one = { ...step(kind, freshId(board, kind), lang, { name: freeName(board, usual, usual, lang) }), x: 0, y: 0 } as Placed;
   const link = where.on ? board.links.find(({ id }) => id === where.on) : undefined;
   if (link) between(board, one, link);
   else {
      const early = where.after ? at(board, where.after) : undefined;
      const last = early ?? board.steps.reduce<Placed | undefined>((most, other) => (!most || other.x > most.x ? other : most), undefined);
      Object.assign(one, freePlace(board, grid(where.x ?? (last ? last.x + wideOf(last) + GAP : -WIDE / 2)), grid(where.y ?? last?.y ?? -HIGH / 2)));
      board.steps.push(one);
      if (early) join(board, early.id, one.id);
   }
   returns(board, one);
   return one;
}
// A check sends work back to the code before it. VI: Bước kiểm tra trả việc về bước code nằm trước.
function returns(board: Board, { id, kind }: FlowStep) {
   const back = ['rc', 'rs', 'test'].includes(kind) && !board.links.some((link) => link.kind === 'fail' && link.a === id) && coder(board, id);
   if (back) join(board, id, back);
}
// Takes a step out and puts it elsewhere. The lines that send work back stay as long as they still lead back.
// VI: Lấy một bước ra và đặt vào chỗ khác. Các dây trả việc được giữ chừng nào chúng vẫn dẫn về phía trước.
function rehome(board: Board, id: string, put: (one: Placed) => void) {
   const one = at(board, id);
   const backs = board.links.filter((link) => link.kind === 'fail' && (link.a === id || link.b === id));
   drop(board, id);
   put(one);
   board.links.push(...backs);
   board.links = board.links.filter(({ a, b, kind }) => kind !== 'fail' || before(board, a).has(b));
   returns(board, one);
}
export function moveInto(board: Board, id: string, wire: string) {
   const link = board.links.find((one) => one.id === wire);
   if (link && link.kind !== 'fail' && link.a !== id && link.b !== id) rehome(board, id, (one) => between(board, one, link));
}
// Side by side with another step: after the same steps, and before the same. VI: Song song với một bước khác: sau cùng các bước trước, và trước cùng các bước sau.
export function beside(board: Board, id: string, other: string) {
   if (id === other || !find(board, other)) return;
   rehome(board, id, (one) => {
      const by = at(board, other);
      Object.assign(one, freePlace(board, by.x, by.y + HIGH + 24));
      board.steps.push(one);
      for (const link of [...into(board, other), ...from(board, other)]) {
         const [a, b] = link.b === other ? [link.a, id] : [id, link.b];
         board.links.push({ ...line(a, b, link.kind), ...(link.text && { text: link.text }) });
      }
   });
}
export function twin(board: Board, id: string, lang: keyof Words): Placed {
   const own = at(board, id);
   const one: Placed = { ...own, id: freshId(board, own.kind), name: freeName(board, nameOf(own)[lang], '', lang), ...freePlace(board, own.x, own.y + HIGH + 24) };
   board.steps.push(one);
   for (const link of [...board.links]) {
      if (link.a === id) board.links.push({ ...link, id: `${one.id}-${link.b}`, a: one.id });
      if (link.b === id && link.kind !== 'fail') board.links.push({ ...link, id: `${link.a}-${one.id}`, b: one.id });
   }
   return one;
}
// What a line can be: a forward one follows the work or a condition, one that goes back is always "not good enough".
// VI: Dây có thể thuộc loại nào: dây đi tới thì theo việc xong hoặc theo điều kiện, dây quay về luôn là "chưa đạt".
export const kindsOf = (board: Board, link: FlowLink): FlowLink['kind'][] => (link.kind === 'fail' || after({ ...board, links: board.links.filter((one) => one !== link) }, link.b).has(link.a) ? ['fail'] : ['ok', 'if']);

// What stops it from being saved, first, then what is worth a second look. VI: Điều khiến nó không lưu được đứng trước, rồi tới điều nên xem lại.
export function advice(flow: Flow): Words[] {
   if (!flow.steps.length) return [{ vi: 'Chưa có bước nào. Kéo một bước từ hàng trên xuống bảng vẽ, hoặc nhờ agent dựng.', en: 'There is no step yet. Drag one from the row above onto the board, or ask an agent to build it.' }];
   const found: Words[] = [];
   const checked = checkFlow(flow);
   if ('problem' in checked) found.push(checked.problem);
   const has = (kind: StepKind) => flow.steps.some((one) => one.kind === kind);
   for (const one of flow.steps) {
      const name = nameOf(one);
      if (flow.steps.length > 1 && !flow.links.some(({ a, b }) => a === one.id || b === one.id)) found.push({ vi: `“${name.vi}” chưa nối với bước nào.`, en: `“${name.en}” is joined to no step.` });
      if (['own', 'cmd'].includes(one.kind) && !one.what.trim()) found.push({ vi: `“${name.vi}” chưa có hướng dẫn.`, en: `“${name.en}” has no instructions.` });
   }
   if (has('code') && !has('rc')) found.push({ vi: 'Có bước code nhưng chưa có review code.', en: 'There is a code step but no code review.' });
   if (has('dep') && !has('rs')) found.push({ vi: 'Không có review bảo mật trước khi deploy.', en: 'There is no security review before the deploy.' });
   for (const { a, kind, text } of flow.links) {
      const name = find(flow, a) && nameOf(find(flow, a)!);
      if (kind === 'if' && !text?.trim() && name) found.push({ vi: `Dây từ “${name.vi}” chưa ghi điều kiện.`, en: `The line from “${name.en}” has no condition.` });
   }
   return found;
}

/* ---- two flows side by side ---- */
export const FIELDS = ['kind', 'name', 'icon', 'agent', 'model', 'tier', 'effort', 'access', 'when', 'join', 'hold', 'what'] as const;
export type Field = (typeof FIELDS)[number];
const usualOf = (one: FlowStep, field: Field) => (field === 'hold' ? !!one.hold : field === 'icon' ? (one.icon ?? KINDS[one.kind].icon) : (one[field] ?? ''));
export function compare(now: Flow, next: Flow) {
   const known = new Map(now.steps.map((one) => [one.id, one]));
   const kept = new Set(next.steps.map(({ id }) => id));
   const same = (one: FlowLink, other: FlowLink) => one.a === other.a && one.b === other.b && one.kind === other.kind && one.rounds === other.rounds && (one.text ?? '') === (other.text ?? '');
   const changed: Record<string, Field[]> = {};
   for (const one of next.steps) {
      const before = known.get(one.id);
      const fields = before ? FIELDS.filter((field) => usualOf(before, field) !== usualOf(one, field)) : [];
      if (fields.length) changed[one.id] = fields;
   }
   return {
      added: next.steps.filter(({ id }) => !known.has(id)).map(({ id }) => id),
      gone: now.steps.filter(({ id }) => !kept.has(id)).map(({ id }) => id),
      changed,
      newLinks: next.links.filter((one) => !now.links.some((other) => same(one, other))).map(({ id }) => id),
      goneLinks: now.links.filter((one) => !next.links.some((other) => same(one, other))).map(({ id }) => id),
   };
}

/* ---- the trial ---- */
// Walks the lines without an agent. Each "not good enough" line is used once, so the way back shows too. VI: Đi theo dây mà không gọi agent. Mỗi dây "chưa đạt" được dùng một lần để thấy cả đường quay lại.
export type Trial = { state: Record<string, 'run' | 'ask' | 'done' | 'skip'>; taken: Record<string, true>; sent: Record<string, true>; allowed: Record<string, true>; back?: string; end?: true };
const begin = (flow: Flow, trial: Trial, one: FlowStep) => void (trial.state[one.id] = one.kind === 'gate' || (holds(flow, one) && !trial.allowed[one.id]) ? 'ask' : 'run');
export function tryOut(flow: Flow): Trial {
   const trial: Trial = { state: {}, taken: {}, sent: {}, allowed: {} };
   for (const one of flow.steps) if (!into(flow, one.id).length && (flow.steps.length === 1 || flow.links.some(({ a }) => a === one.id))) begin(flow, trial, one);
   return trial;
}
function finish(flow: Flow, trial: Trial, id: string) {
   const back = flow.links.find((one) => one.a === id && one.kind === 'fail' && !trial.sent[one.id]);
   trial.state[id] = 'done';
   if (back) {
      trial.sent[back.id] = true;
      trial.back = back.id;
      for (const one of [back.b, ...after(flow, back.b)]) {
         delete trial.state[one];
         delete trial.allowed[one];
         for (const link of from(flow, one)) delete trial.taken[link.id];
      }
      begin(flow, trial, find(flow, back.b)!);
      return true;
   }
   for (const { id: link, b } of from(flow, id)) {
      trial.taken[link] = true;
      const [ways, next] = [into(flow, b), find(flow, b)!];
      const open = ({ id: one }: FlowLink) => !!trial.taken[one];
      if (!trial.state[b] && (next.join === 'any' ? ways.some(open) : ways.every(open))) begin(flow, trial, next);
   }
   return false;
}
export function tick(flow: Flow, before: Trial): Trial {
   const trial = structuredClone(before);
   delete trial.back;
   for (const { id } of flow.steps.filter((one) => before.state[one.id] === 'run')) if (trial.state[id] === 'run' && finish(flow, trial, id)) break;
   if (!Object.values(trial.state).some((state) => state === 'run' || state === 'ask')) {
      trial.end = true;
      for (const { id } of flow.steps) trial.state[id] ??= 'skip';
   }
   return trial;
}
export function allow(flow: Flow, before: Trial): Trial {
   const trial = structuredClone(before);
   const one = flow.steps.find(({ id }) => trial.state[id] === 'ask');
   if (!one) return trial;
   delete trial.back;
   trial.allowed[one.id] = true;
   if (one.kind === 'gate') finish(flow, trial, one.id);
   else begin(flow, trial, one);
   return trial;
}

/* ---- the lines on the board ---- */
export type Curve = { d: string; tip: string; x: number; y: number };
// Forward from the right side to the left side of the next; back, or to one that stands before it, over the steps or under them.
// VI: Đi tới thì từ mép phải sang mép trái của bước sau; quay về, hoặc tới bước đứng trước nó, thì vòng phía trên hoặc phía dưới các bước.
export function curve(board: Board, link: FlowLink): Curve {
   const [a, b] = [at(board, link.a), at(board, link.b)];
   const [x, y, u, v] = [a.x + wideOf(a), a.y + HIGH / 2, b.x, b.y + HIGH / 2];
   if (u > x + 10 && link.kind !== 'fail') {
      const bow = Math.max(20, (u - x) / 2);
      return { d: `M${x} ${y}C${x + bow} ${y} ${u - bow} ${v} ${u - 1} ${v}`, tip: `M${u - 7} ${v - 4.5}L${u - 1} ${v}L${u - 7} ${v + 4.5}`, x: (x + u) / 2, y: (y + v) / 2 };
   }
   const aside = a.x > b.x ? 14 : -14;
   const [q, r] = [a.x + wideOf(a) / 2 - aside, b.x + wideOf(b) / 2 + aside];
   const [left, right] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
   const between = board.steps.filter((one) => one === a || (one.x > left && one.x < right));
   const low = board.steps.length > 3 && a.y > Math.min(...board.steps.map((one) => one.y)) + 20 && b.y >= a.y - 100 && a.y >= Math.max(...between.map((one) => one.y)) - 1;
   const lift = 24 + Math.min(130, Math.abs(q - r) * 0.16);
   const [start, end, bow, tip] = low ? [a.y + HIGH, b.y + HIGH + 2, Math.max(a.y, b.y) + HIGH + lift, 6] : [a.y, b.y - 2, Math.min(a.y, b.y) - lift, -6];
   return { d: `M${q} ${start}C${q} ${bow} ${r} ${bow} ${r} ${end}`, tip: `M${r - 4.5} ${end + tip}L${r} ${end}L${r + 4.5} ${end + tip}`, x: (q + r) / 2, y: (start + 6 * bow + end) / 8 };
}
