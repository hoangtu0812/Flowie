// The agent's to-do list, pinned above the message box (DTD-1820): open while it works, one line when it asks for a
// permission or has finished everything; the title folds and unfolds it.
// VI: Danh sách việc của agent, ghim trên ô nhập (DTD-1820): mở khi agent đang làm, một dòng khi nó xin quyền hoặc đã làm
// VI: xong hết; bấm tiêu đề để gấp hay mở.
import { Check, ChevronDown, ChevronUp, CircleCheck, ListChecks } from 'lucide-react';
import { useState } from 'react';
import { useSay } from '../store';
import { cn } from '../ui';
import type { Step } from './activity';

const Spinner = () => (
   <span className="size-[10px] shrink-0 animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
);

export function Plan({ steps, working, asking }: { steps: Step[]; working: boolean; asking: boolean }) {
   const say = useSay();
   const finished = steps.every(({ status }) => status === 'done');
   // What the person folded or unfolded holds until the list finishes or a permission is asked.
   // VI: Việc người dùng gấp hay mở được giữ tới khi danh sách xong hoặc có yêu cầu quyền.
   const phase = finished ? 'finished' : asking ? 'asking' : 'open';
   const [picked, setPicked] = useState<{ phase: string; open: boolean }>();
   const open = picked?.phase === phase ? picked.open : phase === 'open';
   const now = steps.find(({ status }) => status === 'now') ?? steps.find(({ status }) => status === 'todo');
   const word: Record<Step['status'], string> = {
      done: say({ vi: 'Đã xong', en: 'Done' }),
      now: say({ vi: 'Đang làm', en: 'In progress' }),
      todo: say({ vi: 'Chưa làm', en: 'To do' }),
   };
   return (
      <div className="mx-auto w-[calc(100%-44px)] max-w-[var(--chat-width)] pb-1.5" data-plan={phase}>
         <div className="rounded-xl border border-border bg-card text-[13px]">
            <button
               type="button"
               aria-expanded={open}
               onClick={() => setPicked({ phase, open: !open })}
               className="flex min-h-[34px] w-full min-w-0 items-center gap-2 rounded-xl px-3 py-1.5 text-left hover:bg-foreground/4"
            >
               {finished ? (
                  <CircleCheck className="size-[15px] shrink-0 text-agent-done" />
               ) : working ? (
                  <Spinner />
               ) : (
                  <ListChecks className="size-[15px] shrink-0 text-muted-foreground" />
               )}
               <span className="shrink-0 font-medium">
                  {finished ? say({ vi: 'Đã xong kế hoạch', en: 'Plan finished' }) : say({ vi: 'Kế hoạch', en: 'Plan' })}
               </span>
               {!open && !finished && <span className="min-w-0 truncate text-muted-foreground">{now?.text}</span>}
               <span className="ml-auto shrink-0 text-muted-foreground tabular-nums" data-plan-count>
                  {steps.filter(({ status }) => status === 'done').length}/{steps.length}
               </span>
               {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronUp className="size-3.5 shrink-0" />}
            </button>
            {open && (
               <ol className="flex max-h-44 flex-col gap-1 overflow-auto px-3 pb-2">
                  {steps.map(({ text, status }, index) => (
                     <li key={index} data-step={status} className={cn('flex items-start gap-2', status === 'now' ? 'font-medium' : 'text-muted-foreground')}>
                        <span role="img" aria-label={word[status]} className="flex h-5 w-[15px] shrink-0 items-center justify-center">
                           {status === 'done' ? (
                              <Check className="size-3.5 text-agent-done" />
                           ) : status === 'now' && working ? (
                              <Spinner />
                           ) : (
                              <span className={cn('size-[9px] rounded-full border-[1.5px]', status === 'now' ? 'border-agent-working' : 'border-muted-foreground/70')} />
                           )}
                        </span>
                        <span className="min-w-0 leading-5 break-words select-text">{text}</span>
                     </li>
                  ))}
               </ol>
            )}
         </div>
      </div>
   );
}
