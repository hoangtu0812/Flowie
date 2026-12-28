// Dragging a task onto a session (DTD-2132): with the pointer, from any view, onto a chat's tile or a session's line in the list.
// VI: Kéo task vào một phiên (DTD-2132): bằng con trỏ, từ mọi kiểu xem, vào ô chat hoặc dòng của phiên trong danh sách.
import { useRef, type PointerEvent as Press } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import type { Tab } from '../ai/types';
import { giveTask } from './flows';
import { useApp, useSay } from './store';
import { handTask, takesTasks, warningsFor, type HandedTask } from './task-hands';
import { useTabTitle } from './Tile';

type Drag = { task: HandedTask; x: number; y: number; over?: { tab: Tab; box: { left: number; top: number; width: number; height: number } } };
const useDrag = create<{ drag?: Drag }>(() => ({}));
const FAR = 5;

function sessionAt(x: number, y: number): Drag['over'] {
   const place = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tab-row], [data-tile]');
   const id = place?.dataset.tabRow ?? place?.dataset.tile;
   const tab = id && Object.values(useApp.getState().tabsByWorktree).flat().find((one) => one.id === id);
   if (!tab || !(takesTasks(tab) || tab.contentType === 'flow')) return undefined;
   const { left, top, width, height } = place!.getBoundingClientRect();
   return { tab, box: { left, top, width, height } };
}

export function startTaskDrag(event: Press, task: HandedTask) {
   if (event.button || event.pointerType === 'touch') return;
   const [fromX, fromY] = [event.clientX, event.clientY];
   const stop = new AbortController();
   const { signal } = stop;
   const dragging = () => !!useDrag.getState().drag;
   let moved = false;
   // The end of a drag is no press on the card. VI: Thả tay sau khi kéo không phải là bấm vào thẻ.
   const swallow = (click: Event) => moved && (click.stopPropagation(), click.preventDefault());
   addEventListener('click', swallow, true);
   const end = (give?: Drag) => {
      stop.abort();
      setTimeout(() => removeEventListener('click', swallow, true));
      document.body.classList.remove('moving');
      useDrag.setState({ drag: undefined });
      if (give?.over?.tab.contentType === 'flow') giveTask({ place: give.over.tab.worktreeId, task: give.task });
      else if (give?.over) void handTask(give.task, give.over.tab);
   };
   addEventListener('pointermove', ({ clientX: x, clientY: y }) => {
      if (!moved && Math.hypot(x - fromX, y - fromY) < FAR) return;
      moved = true;
      document.body.classList.add('moving');
      useDrag.setState({ drag: { task, x, y, over: sessionAt(x, y) } });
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
         {drag.over && <Target task={drag.task} over={drag.over} />}
         <div className="absolute w-[210px] rounded-[10px] border border-border bg-card px-2.5 py-2 text-foreground opacity-95 shadow-floating" style={{ left: drag.x + 12, top: drag.y + 8 }}>
            <span className="text-xs text-muted-foreground">{drag.task.identifier}</span>
            <span className="line-clamp-2">{drag.task.title}</span>
         </div>
      </div>,
      document.body
   );
}

function Target({ task, over: { tab, box } }: { task: HandedTask; over: NonNullable<Drag['over']> }) {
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
