// The permission card, shown in place of the message box while the agent waits: what it wants to
// do, then Allow, Allow for this session or Deny, or words telling it what to do instead. A plan gets
// Approve plan / Keep planning; a question from the agent gets its options.
// VI: Thẻ xin quyền, hiện thay ô nhập khi agent đang chờ: agent muốn làm gì, rồi Allow, Allow for
// VI: this session hoặc Deny, hoặc lời bảo agent làm khác đi. Kế hoạch có Approve plan / Keep planning;
// VI: câu hỏi từ agent có các lựa chọn của nó.
import { Camera, Globe, ListChecks, Lock, MessageCircleQuestion, MousePointer2, ShieldQuestion, Workflow } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { FLOW_TOOL } from '../../ai/flow';
import { BROWSER_TOOL, hostOf } from '../../ai/local-page';
import { isShell } from '../../ai/shell-tool';
import type { ChatAnswer, ChatRecord } from '../../ai/types';
import { showProblem, useSay } from '../store';
import { api } from '../api';
import { reasonOf } from '../CodeView';
import { addGitProject, gitProjects } from '../flows';
import { PickProject } from '../PickProject';
import { Button, cn, Light } from '../ui';
import { Markdown } from './Markdown';
import { describeTool, ToolDetail } from './tools';

type Approval = Extract<ChatRecord, { kind: 'approval' }>;
type Question = {
   question: string;
   header?: string;
   multiSelect?: boolean;
   options?: { label: string; description?: string }[];
   // Codex marks a question whose answer is a secret. VI: Codex đánh dấu câu hỏi có đáp án là bí mật.
   secret?: boolean;
};

const EDITS = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Patch'];
// What a request asks, in one line, as its card is headed. VI: Yêu cầu hỏi gì, trong một dòng, đúng như tiêu đề thẻ của nó.
export function askWords({ toolName, input, title }: Approval, root?: string): { vi: string; en: string } {
   const { target } = describeTool(toolName, input, root);
   if (toolName === 'ExitPlanMode') return { vi: 'Duyệt kế hoạch?', en: 'Ready to start?' };
   if (isShell(toolName)) return { vi: 'Chạy lệnh này?', en: 'Run a command?' };
   if (EDITS.includes(toolName)) return { vi: `Sửa ${target}?`, en: `Edit ${target}?` };
   if (toolName === FLOW_TOOL) return { vi: `Chạy quy trình cho ${input.task}?`, en: `Run the flow for ${input.task}?` };
   const said = toolName === 'AskUserQuestion' ? (input.questions as Question[] | undefined)?.[0]?.question : title;
   return said ? { vi: said, en: said } : { vi: `Dùng ${toolName}?`, en: `Use ${toolName}?` };
}

export function ApprovalCard({
   chatId,
   approval,
   root,
   agentName = 'Claude',
   floating,
   bot,
}: {
   chatId: string;
   approval: Approval;
   root?: string;
   agentName?: string;
   // In the corner card, which has its own frame (ReplyCard.tsx). VI: Trong thẻ ở góc, vốn có khung riêng (ReplyCard.tsx).
   floating?: boolean;
   // A bot of a job asks to run a command, in the room of its PM: its name, and why it asks (PmRoom.tsx). VI: Bot của một việc xin chạy lệnh, trong phòng của PM: tên nó, và lý do nó xin (PmRoom.tsx).
   bot?: { name: string; why: ReactNode };
}) {
   const say = useSay();
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [picked, setPicked] = useState<Record<string, string[]>>({});
   // The "Other" row: whether it is chosen and the words typed in it, kept when another answer is chosen.
   // VI: Mục "Khác": đang được chọn hay không và chữ đã gõ trong đó, được giữ khi chọn đáp án khác.
   const [other, setOther] = useState<Record<string, boolean>>({});
   const [typed, setTyped] = useState<Record<string, string>>({});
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
   const [adding, setAdding] = useState(false);
   const [problem, setProblem] = useState<unknown>();
   // To choose the project is to say yes: the run begins there at once. VI: Chọn dự án là đồng ý: lần chạy bắt đầu ngay ở đó.
   const add = async () => {
      if (adding) return;
      setAdding(true);
      setProblem(undefined);
      try {
         const place = await addGitProject();
         if (place) await answer('allow', { place });
      } catch (cause) {
         setProblem(cause);
      } finally {
         setAdding(false);
      }
   };
   const { toolName, input } = approval;
   const frame = floating
      ? 'flex flex-col gap-2.5'
      : 'mx-auto mb-3 flex w-[calc(100%-28px)] max-w-[var(--chat-width)] flex-col gap-2.5 rounded-xl border border-agent-question/50 bg-agent-question/9 px-3.5 py-3';

   if (toolName === 'ExitPlanMode') {
      return (
         <div className={frame} data-approval={approval.id} data-ask={!floating || undefined}>
            {!floating && <Light />}
            <div className="flex items-center gap-2 font-semibold">
               <ListChecks className="size-4 text-agent-question" />
               {say(askWords(approval))}
            </div>
            <div className="max-h-72 overflow-auto rounded-lg border border-border bg-background px-3 py-2 text-[13px]">
               <Markdown text={String(input.plan ?? '')} />
            </div>
            <div className="flex flex-wrap gap-2">
               <Button primary disabled={busy} onClick={() => void answer('allow')}>
                  {say({ vi: 'Duyệt kế hoạch', en: 'Approve plan' })}
               </Button>
               <Button disabled={busy} onClick={() => void answer('deny')}>
                  {say({ vi: 'Lập kế hoạch tiếp', en: 'Keep planning' })}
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
      // A question without options is only the typed box. A typed answer that is blank counts for nothing;
      // a secret one is sent as typed, any other is trimmed.
      // VI: Câu không có lựa chọn chỉ có ô nhập. Câu tự gõ chỉ có khoảng trắng thì chưa tính; câu bí mật được
      // VI: gửi đúng như đã gõ, các câu khác được cắt khoảng trắng hai đầu.
      const given = ({ question, options, secret }: Question) => {
         const text = typed[question] ?? '';
         return [
            ...(picked[question] ?? []),
            ...((other[question] || !options?.length) && text.trim()
               ? [secret ? text : text.trim()]
               : []),
         ];
      };
      const complete = questions.every((one) => given(one).length);
      const sendAnswers = () =>
         void answer('allow', {
            answers: Object.fromEntries(
               questions.map((one) => [one.question, given(one).join(', ')])
            ),
         });
      return (
         <div className={frame} data-approval={approval.id} data-ask={!floating || undefined}>
            {!floating && <Light />}
            {questions.map((one) => {
               const { question, header, multiSelect, options = [], secret } = one;
               const choose = (label: string) =>
                  setPicked((before) => {
                     const current = before[question] ?? [];
                     const next = !multiSelect
                        ? [label]
                        : current.includes(label)
                          ? current.filter((each) => each !== label)
                          : [...current, label];
                     return { ...before, [question]: next };
                  });
               const choice = (
                  label: string,
                  chosen: boolean | undefined,
                  onPick: () => void,
                  description?: string
               ) => (
                  <button
                     key={label}
                     type="button"
                     aria-pressed={!!chosen}
                     onClick={onPick}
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
               return (
                  <div key={question} className="flex flex-col gap-1.5">
                     <div className="flex items-center gap-2 font-semibold">
                        <MessageCircleQuestion className="size-4 text-agent-question" />
                        {header && <span className="text-muted-foreground">{header}</span>}
                        <span>{question}</span>
                     </div>
                     <div className="flex flex-col gap-1">
                        {options.map(({ label, description }) =>
                           choice(
                              label,
                              picked[question]?.includes(label),
                              () => {
                                 choose(label);
                                 if (!multiSelect)
                                    setOther((before) => ({ ...before, [question]: false }));
                              },
                              description
                           )
                        )}
                        {options.length > 0 &&
                           choice(say({ vi: 'Khác', en: 'Other' }), other[question], () => {
                              // Replaces the chosen answer of a one-answer question, joins the others otherwise.
                              // VI: Thay đáp án đang chọn của câu một đáp án, còn lại thì cộng thêm.
                              setOther((before) => ({
                                 ...before,
                                 [question]: multiSelect ? !before[question] : true,
                              }));
                              if (!multiSelect)
                                 setPicked((before) => ({ ...before, [question]: [] }));
                           })}
                        {(other[question] || !options.length) && (
                           <input
                              // Opens with the cursor in it when "Other" was just chosen. VI: Mở ra là con trỏ nằm sẵn trong ô khi vừa chọn "Khác".
                              autoFocus={!!other[question]}
                              type={secret ? 'password' : 'text'}
                              autoComplete="off"
                              aria-label={question}
                              value={typed[question] ?? ''}
                              disabled={busy}
                              onChange={(event) =>
                                 setTyped((before) => ({
                                    ...before,
                                    [question]: event.target.value,
                                 }))
                              }
                              onKeyDown={(event) => {
                                 // Enter that ends an input-method composition (Vietnamese Telex) is not a send.
                                 // VI: Enter chốt chữ của bộ gõ (Telex tiếng Việt) không phải là gửi.
                                 if (
                                    event.key === 'Enter' &&
                                    !event.nativeEvent.isComposing &&
                                    complete &&
                                    !busy
                                 ) {
                                    event.preventDefault();
                                    sendAnswers();
                                 }
                              }}
                              placeholder={say({
                                 vi: 'Nhập câu trả lời của bạn…',
                                 en: 'Type your answer…',
                              })}
                              className="h-8 rounded-md border border-border bg-background px-2.5 text-[13px] outline-none focus:border-ring"
                           />
                        )}
                     </div>
                  </div>
               );
            })}
            <div className="flex gap-2">
               <Button primary disabled={busy || !complete} onClick={sendAnswers}>
                  {say({ vi: 'Trả lời', en: 'Answer' })}
               </Button>
               <Button disabled={busy} onClick={() => void answer('deny')}>
                  {say({ vi: 'Bỏ qua', en: 'Skip' })}
               </Button>
            </div>
         </div>
      );
   }

   // An agent asks to use a page in the browser tab (DTD-2016). VI: Agent xin dùng một trang trong tab trình duyệt (DTD-2016).
   if (toolName === BROWSER_TOOL) {
      const points = [
         { icon: <Camera />, text: say({ vi: 'Đọc nội dung và chụp màn hình trang', en: 'Read the page and take screenshots of it' }) },
         { icon: <MousePointer2 />, text: say({ vi: 'Bấm và gõ trong trang', en: 'Click and type in the page' }) },
         { icon: <Lock />, text: say({ vi: 'Chỉ trang trên máy này, không đọc cookie hay mật khẩu đã lưu', en: 'Only pages on this computer; no cookies or saved passwords' }) },
      ];
      return (
         <div className={frame} data-approval={approval.id} data-ask={!floating || undefined}>
            {!floating && <Light />}
            <div className="flex items-center gap-2 font-semibold">
               <Globe className="size-4 shrink-0 text-agent-question" />
               <span className="min-w-0 truncate">
                  {say({ vi: `${agentName} muốn dùng trang ${hostOf(String(input.origin))}`, en: `${agentName} wants to use the page ${hostOf(String(input.origin))}` })}
               </span>
            </div>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px] text-muted-foreground">
               {points.map(({ icon, text }) => (
                  <li key={text} className="flex items-center gap-2 [&_svg]:size-3.5 [&_svg]:shrink-0">
                     {icon}
                     {text}
                  </li>
               ))}
            </ul>
            <div className="flex flex-wrap gap-2">
               <Button primary disabled={busy} onClick={() => void answer('allow')}>
                  {say({ vi: 'Cho phép trong chat này', en: 'Allow in this chat' })}
               </Button>
               <Button disabled={busy} onClick={() => void answer('deny')}>
                  {say({ vi: 'Từ chối', en: 'Deny' })}
               </Button>
            </div>
         </div>
      );
   }

   // An agent asks to start a run the person's words did not plainly ask for (DTD-2326). VI: Agent xin bắt đầu một lần chạy mà lời người dùng chưa yêu cầu rõ (DTD-2326).
   if (toolName === FLOW_TOOL) {
      // Asked from a chat that is in no Git project (DTD-2357). VI: Hỏi từ một chat không nằm trong dự án Git nào (DTD-2357).
      const picks = !input.desk;
      const projects = picks ? gitProjects() : [];
      const rows = [
         [say({ vi: 'Task', en: 'Task' }), [input.task, input.title].filter(Boolean).join(': ')],
         [say({ vi: 'Quy trình', en: 'Flow' }), String(input.flow ?? say({ vi: 'Mặc định của dự án', en: 'The default of the project' }))],
         ...(picks ? [] : [[say({ vi: 'Nơi chạy', en: 'Where' }), String(input.desk)]]),
      ];
      return (
         <div className={frame} data-approval={approval.id} data-ask={!floating || undefined}>
            {!floating && <Light />}
            <div className="flex items-center gap-2 font-semibold">
               <Workflow className="size-4 shrink-0 text-agent-question" />
               <span className="min-w-0 truncate">{say(askWords(approval))}</span>
            </div>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
               {rows.map(([name, value]) => (
                  <Fragment key={name}>
                     <dt className="text-muted-foreground">{name}</dt>
                     <dd className="m-0 min-w-0 break-words">{value}</dd>
                  </Fragment>
               ))}
            </dl>
            {/^[A-Z][A-Z0-9]{1,9}-\d{1,6}$/.test(String(input.task)) && !input.title && (
               <div className="text-[13px] text-muted-foreground">{say({ vi: 'Flowie không đọc được tên task này. Hãy kiểm tra mã trước khi chạy.', en: 'Flowie could not read the title of this task. Check its number before you run it.' })}</div>
            )}
            <div className="text-[13px] text-muted-foreground">
               {picks
                  ? say({ vi: `Quy trình chạy trong một dự án Git, mà chat này không thuộc dự án nào. Chọn dự án thì chạy ngay: ${agentName} dẫn trong một chat mới ở đó, với quyền của chat này.`, en: `A flow runs in a Git project, and this chat is in none. Choose one and it runs at once: ${agentName} leads it in a new chat there, with the access of this chat.` })
                  : say({ vi: `${agentName} sẽ dẫn lần chạy trong chat này, với quyền của chat.`, en: `${agentName} will lead the run in this chat, with the access of the chat.` })}
            </div>
            {picks && <PickProject projects={projects} adding={adding} disabled={busy} onPick={(place) => void answer('allow', { place })} onAdd={() => void add()} />}
            {!!problem && <p role="alert" className="m-0 text-[13px] text-destructive">{reasonOf(problem)}</p>}
            <div className="flex flex-wrap gap-2">
               {!picks && (
                  <Button primary disabled={busy} onClick={() => void answer('allow')}>
                     {say({ vi: 'Chạy', en: 'Run' })}
                  </Button>
               )}
               <Button disabled={busy} onClick={() => void answer('deny')}>
                  {say({ vi: 'Không chạy', en: 'Do not run' })}
               </Button>
            </div>
         </div>
      );
   }

   if (bot) {
      const until = { same: { vi: `Cho lệnh này suốt phiên của ${bot.name}`, en: `This command for ${bot.name}’s whole session` }, like: { vi: `Cho các lệnh tương tự suốt phiên của ${bot.name}`, en: `Commands like it for ${bot.name}’s whole session` }, any: { vi: `Cho mọi lệnh suốt phiên của ${bot.name}`, en: `Every command for ${bot.name}’s whole session` } };
      return (
         <div className={frame} data-approval={approval.id}>
            <h3 className="m-0 text-[15px] leading-[1.45] font-semibold">{say({ vi: `Cho ${bot.name} chạy lệnh này?`, en: `Let ${bot.name} run this command?` })}</h3>
            <ToolDetail name={toolName} input={input} root={root} />
            {bot.why}
            <div className="flex flex-wrap gap-2">
               <Button primary disabled={busy} onClick={() => void answer('allow')}>{say({ vi: 'Cho chạy', en: 'Run it' })}</Button>
               {approval.lasts && <Button disabled={busy} onClick={() => void answer('allow-session')}>{say(until[approval.lasts])}</Button>}
               <Button disabled={busy} onClick={() => void answer('deny')}>{say({ vi: 'Không', en: 'No' })}</Button>
            </div>
         </div>
      );
   }

   const { verb, target } = describeTool(toolName, input, root);
   const title = floating
      ? say(askWords(approval, root))
      : isShell(toolName)
        ? say({ vi: `${agentName} muốn chạy một lệnh`, en: `${agentName} wants to run a command` })
        : EDITS.includes(toolName)
          ? say({ vi: `${agentName} muốn sửa ${target}`, en: `${agentName} wants to edit ${target}` })
          : approval.title || say({ vi: `Dùng ${toolName}?`, en: `Use ${toolName}?` });
   return (
      <div className={frame} data-approval={approval.id} data-ask={!floating || undefined}>
         {!floating && <Light />}
         <div className="flex items-center gap-2 font-semibold">
            {floating && <ShieldQuestion className="size-4 text-agent-question" />}
            <span className="min-w-0 truncate">{title}</span>
         </div>
         {approval.description && approval.description !== verb && (
            <div className="text-[13px] text-muted-foreground">{approval.description}</div>
         )}
         <ToolDetail name={toolName} input={input} root={root} />
         <div className="flex flex-wrap gap-2">
            <Button primary disabled={busy} onClick={() => void answer('allow')}>
               {say({ vi: 'Cho phép', en: 'Allow' })}
            </Button>
            <Button disabled={busy} onClick={() => void answer('allow-session')}>
               {say({ vi: 'Cho phép cả phiên này', en: 'Allow for this session' })}
            </Button>
            <Button disabled={busy} onClick={() => void answer('deny')}>
               {say({ vi: 'Từ chối', en: 'Deny' })}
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
