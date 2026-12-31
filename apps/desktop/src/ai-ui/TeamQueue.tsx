// The tasks that wait for their turn at a desk (DTD-2329), why they do not go on by themselves, and the way to let them. It stands
// wherever a task can be given: in the room of the team and in the dialog, so nothing waits unseen while the Team tile is closed.
// VI: Các task đang chờ tới lượt ở một bàn (DTD-2329), vì sao chúng không tự đi tiếp, và cách cho chúng đi tiếp. Nó nằm ở mọi nơi giao được
// VI: task: trong phòng của đội và trong hộp thoại, để không task nào chờ mà không ai thấy khi ô Đội đang đóng.
import { X } from 'lucide-react';
import { useState } from 'react';
import type { RoomView } from '../ai/flow-rooms';
import { api } from './api';
import { act, runsAt, useFlows, useRoom } from './flows';
import { useSay } from './store';
import { Button, cn, IconButton } from './ui';

// Whether a task given now begins at once; else it waits. VI: Task giao lúc này có bắt đầu ngay không; không thì nó phải chờ.
export function useTurn(desk: string) {
   const { most, queue } = useRoom(desk);
   const runs = useFlows((state) => state.runs);
   const atWork = runsAt(runs, desk).filter(({ endedAt, broken }) => !endedAt && !broken).length;
   return { room: atWork < most, now: atWork < most && !queue.length };
}

const HELD: Record<NonNullable<RoomView['held']>, { vi: string; en: string }> = {
   stopped: { vi: 'Một task vừa bị dừng, nên hàng chờ đang đợi bạn.', en: 'A task was stopped, so the queue waits for you.' },
   broken: { vi: 'Một task đang dừng vì lỗi, nên hàng chờ đang đợi bạn.', en: 'A task stopped by an error, so the queue waits for you.' },
   problem: { vi: 'Task đầu hàng chưa mở được, nên hàng chờ đang đợi bạn.', en: 'The first task could not be started, so the queue waits for you.' },
};
// The reason the queue is held and the button that lets it go on; nothing while it goes on by itself.
// VI: Lý do hàng chờ đang bị giữ và nút cho nó đi tiếp; không hiện gì khi nó tự đi tiếp.
export function Held({ desk, className }: { desk: string; className?: string }) {
   const say = useSay();
   const { held, queue, heldAt } = useRoom(desk);
   const { room } = useTurn(desk);
   const [busy, setBusy] = useState(false);
   if (!held || !queue.length) return null;
   const next = () => {
      setBusy(true);
      void act(Promise.all(heldAt.map((at) => api.flows.next(at)))).finally(() => setBusy(false));
   };
   return (
      <div data-queue-held={held} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5', className)}>
         <span role="status" className="min-w-0 flex-[1_1_180px] text-agent-question">{say(HELD[held])}{!room && ` ${say({ vi: 'Bấm được khi một task đang chạy xong.', en: 'You can press this once a task at work is over.' })}`}</span>
         <Button disabled={busy || !room} onClick={next}>{say({ vi: 'Chạy task kế', en: 'Run the next one' })}</Button>
      </div>
   );
}

export function QueueList({ desk }: { desk: string }) {
   const say = useSay();
   const { queue, held } = useRoom(desk);
   return (
      <>
         {queue.map(({ id, desk: at, task, problem, starting }, index) => {
            const words = problem ? say(problem) : starting ? say({ vi: 'đang mở', en: 'starting' }) : index || held ? say({ vi: `thứ ${index + 1}`, en: `number ${index + 1}` }) : say({ vi: 'tự chạy khi có chỗ', en: 'starts when there is room' });
            return (
               <div key={id} data-queued={id} className="-mx-2 flex items-center gap-2.5 rounded-[10px] px-2 py-1.5">
                  <span aria-hidden className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-foreground/6 text-[12.5px] text-muted-foreground tabular-nums">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                     <span className="block truncate" title={task.title}>{task.title}</span>
                     <small className={cn('block text-[11.5px] leading-[1.35] text-muted-foreground', problem && 'text-destructive')}>{[task.identifier, words].filter(Boolean).join(' · ')}</small>
                  </span>
                  <IconButton label={say({ vi: `Bỏ ${task.identifier ?? task.title} khỏi hàng chờ`, en: `Take ${task.identifier ?? task.title} out of the queue` })} className="size-6" disabled={starting} onClick={() => void act(api.flows.unqueue(at, id))}><X /></IconButton>
               </div>
            );
         })}
      </>
   );
}
