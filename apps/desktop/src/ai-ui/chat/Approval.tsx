// Orca's permission card, shown in place of the message box while the agent waits: what it wants to
// do, then Allow, Allow for this session or Deny, or words telling it what to do instead. A plan gets
// Approve plan / Keep planning; a question from the agent gets its options.
// VI: Thẻ xin quyền của Orca, hiện thay ô nhập khi agent đang chờ: agent muốn làm gì, rồi Allow, Allow for
// VI: this session hoặc Deny, hoặc lời bảo agent làm khác đi. Kế hoạch có Approve plan / Keep planning;
// VI: câu hỏi từ agent có các lựa chọn của nó.
import { ListChecks, MessageCircleQuestion, ShieldQuestion } from 'lucide-react';
import { useState } from 'react';
import type { ChatAnswer, ChatRecord } from '../../ai/types';
import { showProblem, useSay } from '../store';
import { api } from '../api';
import { Button, cn } from '../ui';
import { Markdown } from './Markdown';
import { describeTool, ToolDetail } from './tools';

type Approval = Extract<ChatRecord, { kind: 'approval' }>;
type Question = {
   question: string;
   header?: string;
   multiSelect?: boolean;
   options: { label: string; description?: string }[];
};

export function ApprovalCard({
   chatId,
   approval,
   root,
   agentName = 'Claude',
}: {
   chatId: string;
   approval: Approval;
   root?: string;
   agentName?: string;
}) {
   const say = useSay();
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [picked, setPicked] = useState<Record<string, string[]>>({});
   const answer = async (decision: ChatAnswer['decision'], extra: Partial<ChatAnswer> = {}) => {
      setBusy(true);
      try {
         await api.chat.answer(chatId, approval.id, {
            decision,
            message: note || undefined,
            ...extra,
         });
      } catch (cause) {
         showProblem(cause);
         setBusy(false);
      }
   };
   const { toolName, input } = approval;
   const frame =
      'mx-auto mb-3 flex w-[calc(100%-44px)] max-w-[var(--chat-width)] flex-col gap-2.5 rounded-xl border border-agent-question/50 bg-agent-question/6 px-3.5 py-3';

   if (toolName === 'ExitPlanMode') {
      return (
         <div className={frame} data-approval={approval.id}>
            <div className="flex items-center gap-2 font-semibold">
               <ListChecks className="size-4 text-agent-question" />
               {say({ vi: 'Duyệt kế hoạch?', en: 'Ready to start?' })}
            </div>
            <div className="max-h-72 overflow-auto rounded-lg border border-border bg-background px-3 py-2 text-[13.5px]">
               <Markdown text={String(input.plan ?? '')} />
            </div>
            <div className="flex flex-wrap gap-2">
               <Button primary disabled={busy} onClick={() => void answer('allow')}>
                  Approve plan
               </Button>
               <Button disabled={busy} onClick={() => void answer('deny')}>
                  Keep planning
               </Button>
            </div>
            <NoteBox
               note={note}
               setNote={setNote}
               onSend={() => void answer('deny')}
               busy={busy}
               agentName={agentName}
            />
         </div>
      );
   }

   if (toolName === 'AskUserQuestion' && Array.isArray(input.questions)) {
      const questions = input.questions as Question[];
      const complete = questions.every(({ question }) => picked[question]?.length);
      return (
         <div className={frame} data-approval={approval.id}>
            {questions.map(({ question, header, multiSelect, options }) => (
               <div key={question} className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2 font-semibold">
                     <MessageCircleQuestion className="size-4 text-agent-question" />
                     {header && <span className="text-muted-foreground">{header}</span>}
                     <span>{question}</span>
                  </div>
                  <div className="flex flex-col gap-1">
                     {options.map(({ label, description }) => {
                        const chosen = picked[question]?.includes(label);
                        return (
                           <button
                              key={label}
                              type="button"
                              onClick={() =>
                                 setPicked((before) => {
                                    const current = before[question] ?? [];
                                    const next = multiSelect
                                       ? chosen
                                          ? current.filter((one) => one !== label)
                                          : [...current, label]
                                       : [label];
                                    return { ...before, [question]: next };
                                 })
                              }
                              className={cn(
                                 'rounded-lg border px-3 py-1.5 text-left text-[13px]',
                                 chosen
                                    ? 'border-foreground/40 bg-pill-active'
                                    : 'border-border hover:bg-foreground/5'
                              )}
                           >
                              <div className="font-medium">{label}</div>
                              {description && (
                                 <div className="text-xs text-muted-foreground">{description}</div>
                              )}
                           </button>
                        );
                     })}
                  </div>
               </div>
            ))}
            <div className="flex gap-2">
               <Button
                  primary
                  disabled={busy || !complete}
                  onClick={() =>
                     void answer('allow', {
                        answers: Object.fromEntries(
                           Object.entries(picked).map(([question, labels]) => [
                              question,
                              labels.join(', '),
                           ])
                        ),
                     })
                  }
               >
                  {say({ vi: 'Trả lời', en: 'Answer' })}
               </Button>
               <Button disabled={busy} onClick={() => void answer('deny')}>
                  {say({ vi: 'Bỏ qua', en: 'Skip' })}
               </Button>
            </div>
         </div>
      );
   }

   const { verb, target } = describeTool(toolName, input, root);
   const title =
      toolName === 'Bash'
         ? say({ vi: 'Chạy lệnh này?', en: 'Run a command?' })
         : ['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Patch'].includes(toolName)
           ? say({ vi: `Sửa ${target}?`, en: `Edit ${target}?` })
           : approval.title || say({ vi: `Dùng ${toolName}?`, en: `Use ${toolName}?` });
   return (
      <div className={frame} data-approval={approval.id}>
         <div className="flex items-center gap-2 font-semibold">
            <ShieldQuestion className="size-4 text-agent-question" />
            <span className="min-w-0 truncate">{title}</span>
         </div>
         {approval.description && approval.description !== verb && (
            <div className="text-[13px] text-muted-foreground">{approval.description}</div>
         )}
         <ToolDetail name={toolName} input={input} root={root} />
         <div className="flex flex-wrap gap-2">
            <Button primary disabled={busy} onClick={() => void answer('allow')}>
               Allow
            </Button>
            <Button disabled={busy} onClick={() => void answer('allow-session')}>
               Allow for this session
            </Button>
            <Button disabled={busy} onClick={() => void answer('deny')}>
               Deny
            </Button>
         </div>
         <NoteBox
            note={note}
            setNote={setNote}
            onSend={() => void answer('deny')}
            busy={busy}
            agentName={agentName}
         />
      </div>
   );
}

// Words sent with a denial tell the agent what to do instead. VI: Lời gửi kèm khi từ chối bảo agent làm gì thay.
function NoteBox({
   note,
   setNote,
   onSend,
   busy,
   agentName,
}: {
   note: string;
   setNote: (note: string) => void;
   onSend: () => void;
   busy: boolean;
   agentName: string;
}) {
   const say = useSay();
   return (
      <input
         value={note}
         disabled={busy}
         onChange={(event) => setNote(event.target.value)}
         onKeyDown={(event) => {
            if (event.key === 'Enter' && note.trim()) {
               event.preventDefault();
               onSend();
            }
         }}
         placeholder={say({
            vi: `Hoặc bảo ${agentName} làm khác đi… (Enter để gửi)`,
            en: `Or tell ${agentName} what to do instead… (Enter to send)`,
         })}
         className="h-8 rounded-md border border-border bg-background px-2.5 text-[13px] outline-none focus:border-ring"
      />
   );
}
