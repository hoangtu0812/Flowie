// Dragging a task (DTD-2132): with the pointer, from any view, onto a chat's tile or a session's line in the list to give it to that
// session, and on its own board onto another column to change its status (DTD-2273). What a drop would do is said while it is held.
// VI: Kéo task (DTD-2132): bằng con trỏ, từ mọi kiểu xem, vào ô chat hoặc dòng của phiên trong danh sách để giao cho phiên đó, và ngay
// VI: trên board của nó sang cột khác để đổi trạng thái (DTD-2273). Thả ra thì điều gì xảy ra được nói rõ trong lúc đang kéo.
import { useRef, type PointerEvent as Press } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import type { FlowieTask, Tab } from '../ai/types';
import { giveTask } from './flows';
import { useApp, useSay } from './store';
import { handTask, takesTasks, warningsFor, type HandedTask } from './task-hands';
import { useTabTitle } from './Tile';

type Box = { left: number; top: number; width: number; height: number };
type Over = { tab: Tab; box: Box } | { status: string; move: () => void; box: Box };
type Drag = { task: HandedTask; x: number; y: number; over?: Over };
// What dropping on the column of that name does; undefined when the task cannot go there. VI: Thả vào cột có tên đó thì làm gì; undefined khi task không vào được cột đó.
export type ToColumn = (task: FlowieTask, status: string) => (() => void) | undefined;
const useDrag = create<{ drag?: Drag }>(() => ({}));
const FAR = 5;
// How near an edge of the board scrolls it, and how fast. VI: Gần mép board bao nhiêu thì cuộn, và cuộn nhanh cỡ nào.
const EDGE = 36;
const STEP = 14;

function sessionAt(x: number, y: number): Over | undefined {
   const place = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tab-row], [data-tile]');
   const id = place?.dataset.tabRow ?? place?.dataset.tile;
   const tab = id && Object.values(useApp.getState().tabsByWorktree).flat().find((one) => one.id === id);
   if (!tab || !(takesTasks(tab) || tab.contentType === 'flow')) return undefined;
   const { left, top, width, height } = place!.getBoundingClientRect();
   return { tab, box: { left, top, width, height } };
}

function columnAt(x: number, y: number, board: Element, task: FlowieTask, toColumn: ToColumn): Over | undefined {
   const column = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-column]');
   const status = column && board.contains(column) && column.dataset.column;
   const move = status && toColumn(task, status);
   if (!move) return undefined;
   const { left, top, width, height } = column.getBoundingClientRect();
   return { status, move, box: { left, top, width, height } };
}

export function startTaskDrag(event: Press, task: FlowieTask, toColumn?: ToColumn) {
   if (event.button || event.pointerType === 'touch') return;
   const [fromX, fromY] = [event.clientX, event.clientY];
   const stop = new AbortController();
   const { signal } = stop;
   const dragging = () => !!useDrag.getState().drag;
   let moved = false;
   const board = toColumn && event.currentTarget.closest('[data-board]');
   const hold = (x: number, y: number) => useDrag.setState({ drag: { task, x, y, over: (board && columnAt(x, y, board, task, toColumn)) || sessionAt(x, y) } });
   // A column out of sight is reached by holding the task at the board's edge. VI: Giữ task ở mép board thì tới được cột đang khuất.
   const scroll = setInterval(() => {
      const { drag } = useDrag.getState();
      if (!board || !drag) return;
      const { left, right, top, bottom } = board.getBoundingClientRect();
      if (drag.y < top || drag.y > bottom || drag.x < left || drag.x > right) return;
      const from = board.scrollLeft;
      board.scrollLeft += drag.x < left + EDGE ? -STEP : drag.x > right - EDGE ? STEP : 0;
      if (board.scrollLeft !== from) hold(drag.x, drag.y);
   }, 16);
   signal.addEventListener('abort', () => clearInterval(scroll));
   // The end of a drag is no press on the card. VI: Thả tay sau khi kéo không phải là bấm vào thẻ.
   const swallow = (click: Event) => moved && (click.stopPropagation(), click.preventDefault());
   addEventListener('click', swallow, true);
   const end = (give?: Drag) => {
      stop.abort();
      setTimeout(() => removeEventListener('click', swallow, true));
      document.body.classList.remove('moving');
      useDrag.setState({ drag: undefined });
      if (!give?.over) return;
      if (!('tab' in give.over)) give.over.move();
      else if (give.over.tab.contentType === 'flow') giveTask({ place: give.over.tab.worktreeId, task: give.task });
      else void handTask(give.task, give.over.tab);
   };
   addEventListener('pointermove', ({ clientX: x, clientY: y }) => {
      if (!moved && Math.hypot(x - fromX, y - fromY) < FAR) return;
      moved = true;
      document.body.classList.add('moving');
      hold(x, y);
   }, { signal });
   addEventListener('pointerup', () => end(useDrag.getState().drag), { signal });
   for (const name of ['pointercancel', 'blur'] as const) addEventListener(name, () => end(), { signal });
   addEventListener('keydown', (key) => {
      if (key.key !== 'Escape' || !dragging()) return;
      key.stopPropagation();
      key.preventDefault();
      // The button is still down, so the click it ends in is swallowed too. VI: Nút chuột vẫn đang giữ, nên cú click khi nhả ra cũng bị bỏ.
      stop.abort();
      document.body.classList.remove('moving');
      useDrag.setState({ drag: undefined });
      addEventListener('pointerup', () => setTimeout(() => removeEventListener('click', swallow, true)), { once: true });
   }, { signal, capture: true });
}

// What moves with the pointer, and the light around the session that would get the task. VI: Thứ đi theo con trỏ, và viền sáng quanh phiên sẽ nhận task.
export function TaskDrag() {
   const drag = useDrag((state) => state.drag);
   if (!drag) return null;
   return createPortal(
      <div data-task-drag className="pointer-events-none fixed inset-0 z-[90] text-[13px]">
         {drag.over && ('tab' in drag.over ? <Target task={drag.task} over={drag.over} /> : <Column task={drag.task} over={drag.over} />)}
         <div className="absolute w-[210px] rounded-[10px] border border-border bg-card px-2.5 py-2 text-foreground opacity-95 shadow-floating" style={{ left: drag.x + 12, top: drag.y + 8 }}>
            <span className="text-xs text-muted-foreground">{drag.task.identifier}</span>
            <span className="line-clamp-2">{drag.task.title}</span>
         </div>
      </div>,
      document.body
   );
}

// Not the look of a session's light: a drop here changes the task and gives it to nobody. VI: Không giống viền sáng của phiên: thả ở đây là đổi task, không giao cho ai.
function Column({ task, over: { status, box } }: { task: HandedTask; over: Extract<Over, { status: string }> }) {
   const say = useSay();
   return (
      <>
         <div data-status-target={status} className="absolute rounded-[10px] bg-foreground/6 outline-2 outline-ring outline-dashed" style={box} />
         <div role="status" className="absolute rounded-[10px] bg-foreground px-3 py-2 font-medium text-background shadow-floating" style={{ left: box.left + 8, top: box.top + 34, maxWidth: Math.max(box.width - 16, 150) }}>{say({ vi: `Chuyển ${task.identifier} sang ${status}`, en: `Move ${task.identifier} to ${status}` })}</div>
      </>
   );
}

function Target({ task, over: { tab, box } }: { task: HandedTask; over: Extract<Over, { tab: Tab }> }) {
   const say = useSay();
   const title = useTabTitle(tab);
   // Worked out once for each session passed over. VI: Tính một lần cho mỗi phiên mà con trỏ đi qua.
   const known = useRef<{ id: string; words: ReturnType<typeof warningsFor> }>(undefined);
   if (known.current?.id !== tab.id) known.current = { id: tab.id, words: tab.contentType === 'flow' ? [] : warningsFor(task, tab) };
   const tall = box.height > 120;
   return (
      <>
         <div data-task-target={tab.id} className="absolute rounded-[12px] outline-2 -outline-offset-2 outline-hot" style={box} />
         <div role="status" className="absolute max-w-[340px] rounded-[10px] bg-hot px-3 py-2 font-medium text-white shadow-floating" style={tall ? { left: box.left + 12, bottom: innerHeight - box.top - box.height + 86 } : { left: box.left + box.width + 8, top: box.top }}>
            {tab.contentType === 'flow' ? say({ vi: `Giao ${task.identifier} cho quy trình…`, en: `Give ${task.identifier} to a flow…` }) : say({ vi: `Giao ${task.identifier} cho phiên ${title}`, en: `Give ${task.identifier} to ${title}` })}
            {known.current.words.map((one) => <span key={one.en} className="block text-xs font-normal">{say(one)}</span>)}
         </div>
      </>
   );
}
