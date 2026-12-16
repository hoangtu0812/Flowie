// An agent-session tab, after Orca's native chat: the person's messages as bubbles; each turn of the
// agent as "Working for…" while it runs and "Worked for… ›" once done, folding its tools and thinking
// away and leaving its answer; queued messages; and the permission card or the message box at the foot.
// VI: Tab agent-session, theo chat native của Orca: tin nhắn của người dùng thành bong bóng; mỗi lượt của
// VI: agent hiện "Working for…" khi đang chạy và "Worked for… ›" khi xong, gấp tool và phần suy nghĩ lại,
// VI: chỉ để câu trả lời; tin nhắn đang đợi; và thẻ xin quyền hoặc ô nhập ở dưới cùng.
import {
   ArrowLeftRight,
   ArrowUpRight,
   Brain,
   ChevronDown,
   ChevronRight,
   ChevronUp,
   CircleAlert,
   Clock,
   MessageSquareShare,
   Minus,
   Plus,
   RotateCcw,
   Settings2,
   ShieldCheck,
   SquareTerminal,
   ShieldX,
   X,
   Sparkles,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentState, ChatRecord, ChatState, Tab } from '../../ai/types';
import { api } from '../api';
import {
   activateTab,
   AGENT_NAMES,
   CHAT_SIZE,
   CHAT_WIDTHS,
   clearPendingStartup,
   newTab,
   nameChatTab,
   openChat,
   selectWorktree,
   setAgentStatus,
   setChatView,
   showProblem,
   useApp,
   useChats,
   useSay,
   worktreeById,
} from '../store';
import { AgentLogo, Button, cn, IconButton, MenuItem, Popover } from '../ui';
import { ApprovalCard } from './Approval';
import { AttachmentChip } from './Attachment';
import { Composer } from './Composer';
import { Markdown } from './Markdown';
import { describeTool, ToolRow } from './tools';

type Turn = {
   user?: Extract<ChatRecord, { kind: 'user' }>;
   work: ChatRecord[];
   end?: Extract<ChatRecord, { kind: 'turn' }>;
};

// A chat's name from its first request, as Orca names conversations: the first line without Markdown
// marks or mentions, cut at a word near 40 characters.
// VI: Tên chat lấy từ yêu cầu đầu tiên, như Orca đặt tên hội thoại: dòng đầu bỏ dấu Markdown và @nhắc, cắt ở ranh
// VI: giới từ gần 40 ký tự.
export function chatTitle(text: string) {
   const line =
      text
         .split('\n')
         .map((one) => one.replace(/[#*_`>[\]]/g, '').replace(/@\S+/g, '').trim())
         .find(Boolean) ?? '';
   if (line.length <= 40) return line;
   const cut = line.slice(0, 40);
   const space = cut.lastIndexOf(' ');
   return `${(space > 20 ? cut.slice(0, space) : cut).replace(/[\s,.;:-]+$/, '')}…`;
}

// "4s", "1m 12s", as Orca writes how long a turn took. VI: "4s", "1m 12s", như Orca ghi thời gian một lượt.
export function took(ms: number) {
   const seconds = Math.max(0, Math.round(ms / 1000));
   return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

// Records grouped into turns: a message from the person, what the agent did, and how the turn ended.
// VI: Bản ghi gom thành lượt: tin nhắn của người dùng, những gì agent làm, và lượt kết thúc ra sao.
function turnsOf(records: ChatRecord[]) {
   const turns: Turn[] = [];
   let current: Turn | undefined;
   for (const record of records) {
      if (record.kind === 'user') {
         current = { user: record, work: [] };
         turns.push(current);
      } else if (record.kind === 'turn') {
         if (!current) turns.push((current = { work: [] }));
         current.end = record;
         current = undefined;
      } else {
         if (!current) turns.push((current = { work: [] }));
         if (record.kind !== 'approval' || record.state !== 'pending') current.work.push(record);
      }
   }
   return turns;
}

type Approval = Extract<ChatRecord, { kind: 'approval' }>;
type Ended = Extract<ChatRecord, { kind: 'turn' }>;

// The chat's state as an agent state, with one line for the Activity inbox: what is asked, how the
// last turn ended, or why it failed. A permission card waiting counts as blocked even when the turn
// itself has ended, as Codex's plan card does. A stopped turn is done, not failed.
// VI: Trạng thái chat dưới dạng trạng thái agent, kèm một dòng cho hộp Activity: đang hỏi gì, lượt cuối kết
// VI: thúc ra sao, hoặc vì sao lỗi. Thẻ xin quyền đang chờ tính là blocked kể cả khi lượt đã xong, như thẻ
// VI: kế hoạch của Codex. Lượt bị Stop là done, không phải failed.
function statusOf(
   state: ChatState,
   records: ChatRecord[],
   approval: Approval | undefined,
   end: Ended | undefined,
   root?: string
): { state: AgentState; detail?: string } {
   if (approval) {
      const { verb, target } = describeTool(approval.toolName, approval.input, root);
      const questions = approval.input.questions as { question?: string }[] | undefined;
      return {
         state: 'blocked',
         detail:
            approval.toolName === 'ExitPlanMode'
               ? 'Plan ready for review'
               : approval.toolName === 'AskUserQuestion'
                 ? questions?.[0]?.question
                 : approval.toolName === 'Bash'
                   ? `Run a command? ${target}`
                   : ['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Patch'].includes(
                          approval.toolName
                       )
                     ? `Edit ${target}?`
                     : approval.title || `${verb} ${target}`.trim(),
      };
   }
   if (state.status === 'working' || state.status === 'starting') return { state: 'working' };
   if (state.status === 'waiting') return { state: 'blocked' };
   const notice = records.findLast((record) => record.kind === 'notice' && record.tone === 'error');
   if (state.status === 'failed') {
      return {
         state: 'failed',
         detail: notice?.kind === 'notice' ? notice.text.split('\n')[0] : undefined,
      };
   }
   if (!end) return { state: 'idle' };
   if (end.isError && end.error && end.error !== 'Interrupted by the user.') {
      return { state: 'failed', detail: end.error.split('\n')[0] };
   }
   return { state: 'done', detail: `Done in ${took(end.ms)}` };
}

export function ChatPane({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const chatId = tab.chatId!;
   const chat = useChats((chats) => chats[chatId]);
   const pending = useApp((state) => state.pendingStartupByTabId[tab.id]);
   const root = useApp(() => worktreeById(tab.worktreeId)?.path);
   const [failed, setFailed] = useState('');
   const scroller = useRef<HTMLDivElement>(null);
   const stuck = useRef(true);

   useEffect(() => {
      openChat(chatId, tab.worktreeId, tab.launchAgent).catch((cause) => {
         setFailed(String((cause as Error).message ?? cause));
         showProblem(cause);
      });
   }, [chatId, tab.worktreeId]);

   // The first request from Create worktree or the launch card goes once the chat is open.
   // VI: Yêu cầu đầu tiên từ Create worktree hay launch card được gửi khi chat đã mở.
   useEffect(() => {
      if (!chat || !pending?.command) return;
      clearPendingStartup(tab.id);
      api.chat.send(chatId, pending.command).catch(showProblem);
   }, [!!chat, pending?.command]);

   const records = chat?.records;
   const state = chat?.state;
   const turns = records ? turnsOf(records) : [];
   const approval = records
      ?.slice()
      .reverse()
      .find((record) => record.kind === 'approval' && record.state === 'pending') as
      Extract<ChatRecord, { kind: 'approval' }> | undefined;
   const firstAsk = records?.find((record) => record.kind === 'user');
   const agent = state?.agent ?? tab.launchAgent ?? 'claude';
   const name = AGENT_NAMES[agent];

   useEffect(() => {
      if (state) nameChatTab(tab, state.agent);
   }, [state?.agent]);

   // The tab and the sidebar show this chat's state as any agent's. VI: Tab và sidebar hiện trạng thái chat.
   useEffect(() => {
      if (!state) return;
      const now = Date.now();
      setAgentStatus({
         paneKey: `${tab.id}:main`,
         tabId: tab.id,
         worktreeId: tab.worktreeId,
         agent,
         ...statusOf(state, records ?? [], approval, turns.at(-1)?.end, root),
         title: firstAsk?.kind === 'user' ? chatTitle(firstAsk.text) : '',
         stateStartedAt: state.turnStartedAt ?? now,
         updatedAt: now,
      });
   }, [state?.status, state?.agent, records?.length, approval?.id]);

   // Follows the newest words unless the person has scrolled up. VI: Theo chữ mới nhất trừ khi người dùng cuộn lên.
   useLayoutEffect(() => {
      const box = scroller.current;
      if (box && stuck.current) box.scrollTop = box.scrollHeight;
   }, [records, approval?.id]);

   // Ctrl+= / Ctrl+- / Ctrl+0 change the text size of the chat in view, as in Orca.
   // VI: Ctrl+= / Ctrl+- / Ctrl+0 đổi cỡ chữ của chat đang xem, như Orca.
   const view = useApp((app) => app.chatView);
   useEffect(() => {
      if (!visible) return;
      const keys = (event: KeyboardEvent) => {
         if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
         const step = event.key === '=' || event.key === '+' ? 1 : event.key === '-' ? -1 : event.key === '0' ? 0 : undefined;
         if (step === undefined) return;
         event.preventDefault();
         setChatView({ size: step ? useApp.getState().chatView.size + step : CHAT_SIZE.normal });
      };
      addEventListener('keydown', keys);
      return () => removeEventListener('keydown', keys);
   }, [visible]);

   // "Working for" counts up each second. VI: "Working for" đếm lên mỗi giây.
   const [, tick] = useState(0);
   const working =
      state?.status === 'working' || state?.status === 'starting' || state?.status === 'waiting';
   useEffect(() => {
      if (!working || !visible) return;
      const timer = setInterval(() => tick((count) => count + 1), 1000);
      return () => clearInterval(timer);
   }, [working, visible]);

   return (
      <div
         className="absolute inset-0 flex flex-col bg-background"
         style={{ visibility: visible ? 'visible' : 'hidden', ['--chat-width' as string]: CHAT_WIDTHS[view.width] }}
         data-chat={chatId}
      >
         {chat && state && <ChatToolbar chatId={chatId} state={state} tab={tab} />}
         <div
            ref={scroller}
            onScroll={(event) => {
               const box = event.currentTarget;
               stuck.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
            }}
            className="min-h-0 flex-1 overflow-auto px-[22px] pt-11 pb-2.5"
         >
            <div className="mx-auto flex max-w-[var(--chat-width)] flex-col gap-3.5 leading-[1.6]" style={{ fontSize: view.size }}>
               {!chat && !failed && <p className="text-muted-foreground">…</p>}
               {failed && <p className="text-destructive">{failed}</p>}
               {chat && !records?.length && (
                  <div className="mt-[18vh] flex flex-col items-center gap-2 text-center text-muted-foreground">
                     <span className="text-[15px] font-medium text-foreground">{name}</span>
                     {say({
                        vi: `Hỏi hay giao việc cho ${name} trong worktree này.`,
                        en: `Ask ${name} anything, or give it work in this worktree.`,
                     })}
                  </div>
               )}
               {turns.map((turn, index) => (
                  <TurnView
                     key={turn.user?.id ?? turn.work[0]?.id ?? index}
                     turn={turn}
                     live={index === turns.length - 1 && working}
                     startedAt={state?.turnStartedAt}
                     root={root}
                  />
               ))}
            </div>
         </div>
         {state && state.queued.some(({ quiet }) => !quiet) && (
            <div className="flex flex-col gap-1.5 pb-1.5">
               {state.queued
                  .filter(({ quiet }) => !quiet)
                  .map(({ id, text }) => (
                     <div
                        key={id}
                        className="mx-auto flex w-[calc(100%-44px)] max-w-[var(--chat-width)] items-center gap-2 rounded-lg border border-dashed border-border px-2.5 py-1.5 text-[13px]"
                     >
                        <Clock className="size-[14px] shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{text}</span>
                        <span className="rounded-full bg-foreground/8 px-2 text-2xs text-muted-foreground">
                           Queued
                        </span>
                        {!working && (
                           <Button
                              className="h-6"
                              onClick={() => api.chat.unqueue(chatId, id, true).catch(showProblem)}
                           >
                              {say({ vi: 'Gửi ngay', en: 'Send now' })}
                           </Button>
                        )}
                        <IconButton
                           label={say({ vi: 'Bỏ', en: 'Remove' })}
                           className="size-6"
                           onClick={() => api.chat.unqueue(chatId, id).catch(showProblem)}
                        >
                           <X />
                        </IconButton>
                     </div>
                  ))}
            </div>
         )}
         {chat &&
            state &&
            (approval ? (
               <ApprovalCard
                  key={approval.id}
                  chatId={chatId}
                  approval={approval}
                  root={root}
                  agentName={name}
               />
            ) : (
               <Composer chatId={chatId} state={state} tab={tab} />
            ))}
      </div>
   );
}

function TurnView({
   turn,
   live,
   startedAt,
   root,
}: {
   turn: Turn;
   live: boolean;
   startedAt?: number;
   root?: string;
}) {
   const [open, setOpen] = useState(false);
   const { user, work, end } = turn;
   // A finished turn keeps its last words out; what came before folds under "Worked for".
   // VI: Lượt đã xong để lời cuối ở ngoài; phần trước đó gấp vào "Worked for".
   const isAnswer = (record: ChatRecord) =>
      (record.kind === 'text' && !record.parent) || record.kind === 'notice';
   let answerFrom = work.length;
   if (end) while (answerFrom > 0 && isAnswer(work[answerFrom - 1])) answerFrom -= 1;
   // Orchestration cards never fold away: they say who started or answered whom.
   // VI: Thẻ điều phối không bao giờ bị gấp: chúng cho biết ai đã mở hay trả lời ai.
   const before = end ? work.slice(0, answerFrom) : [];
   const cards = before.filter((record) => record.kind === 'orchestration' || record.kind === 'bot');
   const folded = before.filter((record) => record.kind !== 'orchestration' && record.kind !== 'bot');
   const shown = end ? work.slice(answerFrom) : work;
   return (
      <>
         {user && (
            <div className="flex max-w-[80%] flex-col items-end gap-1.5 self-end">
               {!!user.attachments?.length && (
                  <div className="flex flex-wrap justify-end gap-1.5" data-sent-attachments>
                     {user.attachments.map((file) => (
                        <AttachmentChip key={file.path} file={file} />
                     ))}
                  </div>
               )}
               {!!user.text && (
                  <div className="rounded-[14px] bg-foreground/8 px-[13px] py-[7px] whitespace-pre-wrap select-text">
                     {user.text}
                  </div>
               )}
            </div>
         )}
         {!!cards.length && <Work records={cards} root={root} />}
         {end && !!folded.length && (
            <button
               type="button"
               onClick={() => setOpen(!open)}
               className="flex w-full items-center gap-1 border-b border-border pb-2 text-left text-[13.5px] text-muted-foreground"
            >
               Worked for {took(end.ms)}
               {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            </button>
         )}
         {open && <Work records={folded} root={root} />}
         <Work records={shown} root={root} />
         {end?.isError && end.error && (
            <div className="text-[13px] text-muted-foreground">{end.error}</div>
         )}
         {live && (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
               <span className="size-[10px] animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
               Working for {took(Date.now() - (startedAt ?? Date.now()))}
            </div>
         )}
      </>
   );
}

function Work({ records, root }: { records: ChatRecord[]; root?: string }) {
   return (
      <>
         {records.map((record) => (
            <Nested key={record.id} nested={'parent' in record && !!record.parent}>
               <Item record={record} root={root} />
            </Nested>
         ))}
      </>
   );
}

// What a subagent did sits indented under the agent that started it. VI: Việc của subagent thụt vào trong.
const Nested = ({ nested, children }: { nested: boolean; children: ReactNode }) =>
   nested ? <div className="border-l border-border pl-3">{children}</div> : <>{children}</>;

function Item({ record, root }: { record: ChatRecord; root?: string }) {
   const [open, setOpen] = useState(false);
   switch (record.kind) {
      case 'text':
         return <Markdown text={record.text} />;
      case 'thinking':
         return record.text ? (
            <div className="flex flex-col gap-1 text-[13.5px] text-muted-foreground">
               <button
                  type="button"
                  onClick={() => setOpen(!open)}
                  className="flex items-center gap-1.5"
               >
                  <Brain className="size-[15px]" />
                  Thinking
                  {open ? (
                     <ChevronDown className="size-3.5" />
                  ) : (
                     <ChevronRight className="size-3.5" />
                  )}
               </button>
               {open && <div className="pl-6 whitespace-pre-wrap italic">{record.text}</div>}
            </div>
         ) : null;
      case 'tool':
         return <ToolRow tool={record} root={root} />;
      case 'approval': {
         const { verb, target } = describeTool(record.toolName, record.input, root);
         const allowed = record.state === 'allowed';
         const Icon = allowed ? ShieldCheck : ShieldX;
         return (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
               <Icon
                  className={cn(
                     'size-[15px]',
                     allowed ? 'text-agent-done' : 'text-muted-foreground'
                  )}
               />
               {record.state === 'allowed'
                  ? 'Allowed'
                  : record.state === 'denied'
                    ? 'Denied'
                    : 'Not answered'}
               <span className="min-w-0 truncate">
                  {record.toolName === 'ExitPlanMode' ? 'the plan' : `${verb} ${target}`.trim()}
               </span>
               {record.answer && <span className="truncate italic">“{record.answer}”</span>}
            </div>
         );
      }
      case 'orchestration':
         return <OrchestrationCard record={record} />;
      case 'bot':
         return (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground" data-bot-note={record.event}>
               <Sparkles className="size-[15px]" />
               <span className="min-w-0 truncate">
                  {record.event === 'automation'
                     ? `Automation · ${record.text}`
                     : record.event === 'answer'
                       ? `You: ${record.text}`
                       : record.text}
               </span>
            </div>
         );
      case 'switch':
         return (
            <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
               <span className="h-px flex-1 bg-border" />
               <ArrowLeftRight className="size-3.5" />
               Switched from {AGENT_NAMES[record.from]} to {AGENT_NAMES[record.to]}
               <span className="h-px flex-1 bg-border" />
            </div>
         );
      case 'notice':
         return (
            <div
               className={cn(
                  'flex gap-2 rounded-lg border px-3 py-2 text-[13px] whitespace-pre-wrap',
                  record.tone === 'error'
                     ? 'border-destructive/40 bg-destructive/6 text-destructive'
                     : 'border-border text-muted-foreground'
               )}
            >
               <CircleAlert className="mt-0.5 size-4 shrink-0" />
               <span className="min-w-0 select-text">{record.text}</span>
            </div>
         );
      default:
         return null;
   }
}

// Orca's orchestration cards: "Started worker" (opens the worker), "Update from worker" (its words
// shown), "Task from coordinator" (the task, folded).
// VI: Thẻ điều phối của Orca: "Started worker" (mở worker), "Update from worker" (hiện lời của worker),
// VI: "Task from coordinator" (task, gấp lại).
function OrchestrationCard({ record }: { record: Extract<ChatRecord, { kind: 'orchestration' }> }) {
   const [open, setOpen] = useState(record.event === 'update');
   const label =
      record.event === 'started'
         ? 'Started worker'
         : record.event === 'update'
           ? 'Update from worker'
           : 'Task from coordinator';
   const title = record.event === 'task' ? record.text.split('\n')[0].slice(0, 80) : record.worker;
   const go = () => {
      if (!record.chatId) return;
      const tab = Object.values(useApp.getState().tabsByWorktree)
         .flat()
         .find(({ chatId }) => chatId === record.chatId);
      if (!tab) return;
      selectWorktree(tab.worktreeId);
      activateTab(tab.worktreeId, tab.groupId, tab.id);
   };
   return (
      <div
         data-orchestration={record.event}
         className="flex flex-col gap-1.5 rounded-[10px] border border-border px-3.5 py-2"
      >
         <div className="flex items-center gap-2 text-[13.5px]">
            <AgentLogo agent={record.agent} />
            <span className="text-muted-foreground">{label}</span>
            <b className="min-w-0 truncate font-semibold">{title}</b>
            {record.chatId && (
               <IconButton label={`Open ${record.worker}`} className="size-5" onClick={go}>
                  <ArrowUpRight />
               </IconButton>
            )}
            <span className="ml-auto shrink-0 text-[12.5px] text-muted-foreground">
               {new Date(record.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </span>
            <button
               type="button"
               aria-label={open ? 'Fold' : 'Unfold'}
               onClick={() => setOpen(!open)}
               className="text-muted-foreground"
            >
               {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </button>
         </div>
         {open && (
            <div className="text-[13.5px] whitespace-pre-wrap select-text">{record.text}</div>
         )}
      </div>
   );
}

// The chat's corner, after Orca's: Hand off to agent (the next message goes to another agent with the
// conversation so far), Continue in terminal, and the text size and width.
// VI: Góc của chat, theo Orca: Hand off to agent (tin nhắn kế tiếp tới agent khác, mang theo cuộc trò chuyện), Continue
// VI: in terminal, và cỡ chữ cùng độ rộng.
function ChatToolbar({ chatId, state, tab }: { chatId: string; state: ChatState; tab: Tab }) {
   const say = useSay();
   const installed = useApp((app) => app.agents);
   const view = useApp((app) => app.chatView);
   const [menu, setMenu] = useState<'hand' | 'view' | null>(null);
   const others = (['claude', 'codex', 'antigravity'] as const).filter(
      (one) => one !== (state.switchTo ?? state.agent) && installed.find(({ id }) => id === one)?.installed !== false
   );
   const fork = () =>
      api.chat
         .fork(chatId)
         .then(({ agent, command }) => newTab(tab.worktreeId, { agent, command, groupId: tab.groupId }))
         .catch(showProblem);
   const shortcut = (keys: string) => <span className="ml-auto pl-3 text-[11.5px] text-muted-foreground">{keys}</span>;
   return (
      <div className="absolute top-2 right-3 z-10 flex items-center gap-0.5" data-chat-toolbar>
         <span className="relative">
            <IconButton label="Hand off to agent" className="size-7" onClick={() => setMenu('hand')}>
               <MessageSquareShare />
            </IconButton>
            <Popover open={menu === 'hand'} onClose={() => setMenu(null)} className="top-8 right-0 w-56">
               <div className="px-2.5 pt-1.5 pb-1 text-[11.5px] text-muted-foreground">
                  {say({ vi: 'Tin nhắn kế tiếp tới agent khác, kèm cuộc trò chuyện', en: 'The next message goes to another agent, with the conversation' })}
               </div>
               {others.map((one) => (
                  <MenuItem
                     key={one}
                     onClick={() => {
                        setMenu(null);
                        api.chat.configure(chatId, { agent: one }).catch(showProblem);
                     }}
                  >
                     <AgentLogo agent={one} />
                     {AGENT_NAMES[one]}
                  </MenuItem>
               ))}
            </Popover>
         </span>
         <IconButton label="Continue in terminal" className="size-7" disabled={!state.canFork} onClick={fork}>
            <SquareTerminal />
         </IconButton>
         <span className="relative">
            <IconButton label={say({ vi: 'Hiển thị chat', en: 'Chat display' })} className="size-7" onClick={() => setMenu('view')}>
               <Settings2 />
            </IconButton>
            <Popover open={menu === 'view'} onClose={() => setMenu(null)} className="top-8 right-0 w-60" >
               <div data-chat-view className="py-1 text-[13px]">
                  <div className="flex items-center px-2.5 py-1 text-[11.5px] text-muted-foreground">
                     <span className="flex-1">{say({ vi: 'Cỡ chữ', en: 'Text size' })}</span>
                     <span data-chat-size>{view.size} px</span>
                  </div>
                  <MenuItem disabled={view.size >= CHAT_SIZE.most} onClick={() => setChatView({ size: view.size + 1 })}>
                     <Plus />
                     {say({ vi: 'Tăng cỡ chữ', en: 'Increase font size' })}
                     {shortcut('Ctrl+=')}
                  </MenuItem>
                  <MenuItem disabled={view.size <= CHAT_SIZE.least} onClick={() => setChatView({ size: view.size - 1 })}>
                     <Minus />
                     {say({ vi: 'Giảm cỡ chữ', en: 'Decrease font size' })}
                     {shortcut('Ctrl+-')}
                  </MenuItem>
                  <MenuItem disabled={view.size === CHAT_SIZE.normal} onClick={() => setChatView({ size: CHAT_SIZE.normal })}>
                     <RotateCcw />
                     {say({ vi: 'Đặt lại', en: 'Reset' })}
                     {shortcut('Ctrl+0')}
                  </MenuItem>
                  <div className="my-1 border-t border-border" />
                  <div className="px-2.5 py-1 text-[11.5px] text-muted-foreground">{say({ vi: 'Độ rộng', en: 'Width' })}</div>
                  {(
                     [
                        ['comfortable', { vi: 'Vừa phải', en: 'Comfortable' }],
                        ['wide', { vi: 'Rộng', en: 'Wide' }],
                        ['full', { vi: 'Toàn bộ', en: 'Full' }],
                     ] as const
                  ).map(([value, label]) => (
                     <MenuItem key={value} onClick={() => setChatView({ width: value })}>
                        <span className={cn('size-1.5 rounded-full', view.width === value ? 'bg-foreground' : 'bg-transparent')} />
                        {say(label)}
                     </MenuItem>
                  ))}
               </div>
            </Popover>
         </span>
      </div>
   );
}
