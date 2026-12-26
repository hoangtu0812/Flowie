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
   Network,
   Plus,
   RotateCcw,
   Settings2,
   ShieldCheck,
   SquareTerminal,
   ShieldX,
   X,
   Sparkles,
   Check,
   Copy,
   Send,
} from 'lucide-react';
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isCustom } from '../../ai/custom-agent';
import { CUT } from '../../ai/turn';
import { DESK, type AgentId, type AgentState, type ChatRecord, type ChatState, type ChatStatus, type Tab } from '../../ai/types';
import { api } from '../api';
import {
   AGENT_NAMES,
   agentWord,
   CHAT_SIZE,
   CHAT_WIDTHS,
   clearPendingStartup,
   newTab,
   nameChatTab,
   openChat,
   setChatView,
   showProblem,
   showWorkerChat,
   useApp,
   useChats,
   detailIn,
   useSay,
   worktreeById,
   isOff,
} from '../store';
import { move } from '../motion';
import { stuckOn, waitsFor, workerState } from '../worker-tree';
import { openWorkers, startWorker, useWorkers } from '../workers';
import { InTile, PaneBar } from '../Tile';
import { AgentLogo, Button, cn, IconButton, MenuItem, Popover, StatusGlyph, useTicking } from '../ui';
import { shallow } from 'zustand/shallow';
import { useShallow } from 'zustand/react/shallow';
import { ApprovalCard } from './Approval';
import { splitNotes } from '../../ai/page-notes';
import { AttachmentChip, SentNotes } from './Attachment';
import { BotTile } from '../BotTile';
import { OfferCard } from '../OfferCard';
import { SeasonalDecorations, seasonalInsets } from '@flowie/themes/seasonal';
import { EffectsLayer, useThemeEffects } from '../effects';
import { motionOf, turnMood } from '../bot-mood';
import { isQuiet, runsBehind, type BotPicture } from '../../ai/bot-types';
import { Composer, effortLabel } from './Composer';
import { Opening } from './Opening';
import { splitMentions } from './mentions';
import { Plan } from './Plan';
import { TurnUse } from './Use';
import { AskedCard, GivenCard, ReceivedCard, WaitingFor } from './RequestCard';
import { typedOf } from '../../ai/command-block';
import { activeWallpaperOpacity } from '../../ai/theme-format';
import { Markdown, OpenFile, RunCommand } from './Markdown';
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

export { took } from './activity';
import { groupWork, pageStep, planOf, stepsSummary, took, type WorkItem } from './activity';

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
         // A bot's whole answer of [quiet] is silence: not drawn, so no Copy and time under it either.
         // VI: Cả câu trả lời của bot chỉ là [quiet] là im lặng: không vẽ, nên cũng không có Copy và giờ bên dưới.
         const quiet = record.kind === 'text' && !record.parent && isQuiet(record.text);
         if (!quiet && (record.kind !== 'approval' || record.state !== 'pending')) current.work.push(record);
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
export function statusOf(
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
   if (end?.isError && end.error && end.error !== 'Interrupted by the user.') {
      return { state: 'failed', detail: end.error.split('\n')[0] };
   }
   if (runsBehind(state)) {
      const [first, ...more] = state.background!;
      return { state: 'working', detail: `In background: ${first.description}${more.length ? ` (+${more.length})` : ''}` };
   }
   if (!end) return { state: 'idle' };
   return { state: 'done', detail: `Done in ${took(end.ms)}` };
}

// The bot whose chat this is, for its picture at the head of each turn. Only a bot's own chats pass it; an
// ordinary agent chat shows no picture.
// VI: Bot sở hữu chat này, để hiện ảnh ở đầu mỗi lượt. Chỉ chat của bot mới truyền vào; chat agent thường không có ảnh.
export type ChatBot = { name: string; picture?: BotPicture; url?: string };

// Whether the pointer is down now. VI: Con trỏ có đang được nhấn không.
let pressed = false;
addEventListener('pointerdown', () => (pressed = true), true);
for (const name of ['pointerup', 'pointercancel', 'blur'] as const) addEventListener(name, () => (pressed = false), true);
// Follows `value`, but never while the pointer is down: what is being pressed must not move away from under it, above all an answer to a request.
// VI: Theo `value`, nhưng không bao giờ đổi khi con trỏ đang nhấn: thứ đang được bấm không được dời đi, nhất là câu trả lời cho một yêu cầu.
function useOnceReleased(value: boolean) {
   const [kept, setKept] = useState(value);
   useEffect(() => {
      if (!pressed) return setKept(value);
      const stop = new AbortController();
      for (const name of ['pointerup', 'pointercancel', 'blur'] as const) addEventListener(name, () => setTimeout(() => !stop.signal.aborted && setKept(value)), { signal: stop.signal });
      return () => stop.abort();
   }, [value]);
   return kept;
}

export function ChatPane({ tab, visible, bot, front = true }: { tab: Tab; visible: boolean; bot?: ChatBot; front?: boolean }) {
   const say = useSay();
   const chatId = tab.chatId!;
   const inTile = useContext(InTile);
   // A bot's tile has a bar of its own (BotPage). VI: Ô của bot có thanh riêng (BotPage).
   const ownBar = inTile && !bot;
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const chat = useChats((chats) => chats[chatId]);
   const pending = useApp((state) => state.pendingStartupByTabId[tab.id]);
   const root = useApp(() => worktreeById(tab.worktreeId)?.path);
   const [failed, setFailed] = useState('');
   const scroller = useRef<HTMLDivElement>(null);
   const stuck = useRef(true);
   const lastTop = useRef(0);
   // Run on a command block of a finished answer: a terminal tab beside this chat that types the command.
   // VI: Chạy một khối lệnh của câu trả lời đã xong: một tab terminal cạnh chat này, gõ lệnh đó.
   const run = useCallback(
      (command: string) => void newTab(tab.worktreeId, { command: typedOf(command) }).catch(showProblem),
      [tab.worktreeId]
   );

   const open = () => {
      setFailed('');
      openChat(chatId, tab.worktreeId, tab.launchAgent).catch((cause) => {
         setFailed(String((cause as Error).message ?? cause));
         showProblem(cause);
      });
   };
   useEffect(open, [chatId, tab.worktreeId]);

   // The first request from Create worktree or the launch card goes once the chat is open.
   // VI: Yêu cầu đầu tiên từ Create worktree hay launch card được gửi khi chat đã mở.
   // Only once the chat is opened, so its first words are never written over by the opening.
   // VI: Chỉ khi chat đã mở, để lời đầu tiên không bị lần mở ghi đè.
   useEffect(() => {
      if (!chat || chat.partial || !pending?.command) return;
      clearPendingStartup(tab.id);
      api.chat.send(chatId, pending.command).catch(showProblem);
   }, [!!chat && !chat.partial, pending?.command]);

   const records = chat?.records;
   const state = chat?.state;
   const turns = records ? turnsOf(records) : [];
   const plan = records ? planOf(records) : [];
   const approval = records
      ?.slice()
      .reverse()
      .find((record) => record.kind === 'approval' && record.state === 'pending') as
      Extract<ChatRecord, { kind: 'approval' }> | undefined;
   const agent = state?.agent ?? tab.launchAgent ?? 'claude';
   const name = AGENT_NAMES[agent];
   // An agent's tile starts with its message box in the middle, which slides down once there is something to read (Opening.tsx).
   // Out of the front, the box is one line. VI: Ô của agent bắt đầu với ô nhập ở giữa, và ô nhập trượt xuống khi đã có thứ để đọc
   // VI: (Opening.tsx). Khi không ở phía trước, ô nhập chỉ còn một dòng.
   const opening = !!ownBar && !!chat && !chat.partial && !records?.length && !failed;
   // In a low tile the box is one line too while an approval waits, so both fit. VI: Trong ô thấp, ô nhập cũng chỉ còn một dòng khi đang có yêu cầu duyệt, để cả hai vừa chỗ.
   const [low, setLow] = useState(false);
   const folded = useOnceReleased(!!ownBar && (!front || (low && !!approval)));
   const dock = useRef<HTMLDivElement>(null);
   const middle = useRef<number>(undefined);
   useLayoutEffect(() => {
      const top = opening || middle.current !== undefined ? dock.current?.getBoundingClientRect().top : undefined;
      if (!opening && middle.current !== undefined && top !== undefined) move(dock.current, [{ transform: `translateY(${middle.current - top}px)` }, { transform: 'none' }], 520);
      middle.current = opening ? top : undefined;
   });

   useEffect(() => {
      if (state) nameChatTab(tab, state.agent);
   }, [state?.agent]);

   // The chat's state reaches the tab and the sidebar through ChatFeeds, for every chat tab.
   // VI: Trạng thái của chat tới tab và sidebar qua ChatFeeds, cho mọi tab chat.

   // Follows the newest words unless the person has scrolled up. VI: Theo chữ mới nhất trừ khi người dùng cuộn lên.
   useLayoutEffect(() => {
      const box = scroller.current;
      if (box && stuck.current) box.scrollTop = box.scrollHeight;
   }, [records, approval?.id]);

   // A turn that comes into view takes its real height only then, so the chat can grow right after it was put at its end: it is
   // put there again. VI: Lượt vừa vào khung nhìn mới có chiều cao thật, nên chat có thể dài thêm ngay sau khi được đưa về cuối:
   // VI: đưa về cuối lần nữa.
   useEffect(() => {
      const box = scroller.current;
      if (!box) return;
      const observer = new ResizeObserver(() => {
         if (stuck.current) box.scrollTop = box.scrollHeight;
         setLow(box.parentElement!.clientHeight < 430);
      });
      observer.observe(box.firstElementChild!);
      observer.observe(box.parentElement!);
      return () => observer.disconnect();
   }, []);

   // Ctrl+= / Ctrl+- / Ctrl+0 change the text size of the chat in view, as in Orca.
   // VI: Ctrl+= / Ctrl+- / Ctrl+0 đổi cỡ chữ của chat đang xem, như Orca.
   const view = useApp((app) => app.chatView);
   const theme = useApp((app) => app.theme);
   const wallpaper = theme?.wallpaperUrl;
   const veil = `color-mix(in srgb, var(--background) ${(1 - activeWallpaperOpacity(theme)) * 100}%, transparent)`;
   const effects = useThemeEffects();
   const { top, bottom } = seasonalInsets(effects.seasonal);
   const shown = useApp((app) => app.shown === true);
   useEffect(() => {
      if (!visible) return;
      const keys = (event: KeyboardEvent) => {
         // Several chats can be in view: one press is one step. VI: Nhiều chat có thể cùng hiện: một lần bấm là một bước.
         if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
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
         // `isolate` keeps the effects canvas above this background and below the chat. VI: `isolate` giữ canvas hiệu ứng trên nền này và dưới chat.
         className="absolute inset-0 isolate flex flex-col bg-background"
         style={{
            paddingBlockStart: top,
            paddingBlockEnd: bottom,
            visibility: visible ? 'visible' : 'hidden',
            ['--chat-width' as string]: CHAT_WIDTHS[view.width],
            ...(wallpaper && {
               // The background veil uses the same wallpaper opacity as the composer contrast check.
               // VI: Lớp phủ màu nền dùng chung độ đục wallpaper với phép kiểm tra tương phản khung nhập.
               background: `linear-gradient(${veil}, ${veil}), url("${wallpaper}") center / cover no-repeat var(--background)`,
            }),
         }}
         data-chat={chatId}
         data-pane={tab.id}
      >
         <OpenFile.Provider value={tab.worktreeId === DESK ? undefined : tab.worktreeId}>
         <EffectsLayer effects={effects} active={visible} />
         {effects.seasonal && <SeasonalDecorations seasonal={effects.seasonal} active={visible && shown} />}
         {ownBar && (
            <PaneBar named={false}>
               <AgentLogo agent={agent} className="size-[17px]" />
               <strong className="shrink-0 text-sm font-medium text-foreground" title={tab.customLabel ?? tab.label}>{agentWord(agent)}</strong>
               <span className="min-w-0 flex-1 truncate">{state && modelWords(state)}</span>
               <StatusChip state={status?.state ?? 'idle'} since={state?.turnStartedAt} cut={wasCut(chat?.records)} />
               {chat && state && <ChatToolbar chatId={chatId} state={state} tab={tab} inBar />}
            </PaneBar>
         )}
         {!ownBar && chat && state && <ChatToolbar chatId={chatId} state={state} tab={tab} topInset={top} />}
         <div
            ref={scroller}
            data-find
            onScroll={(event) => {
               const box = event.currentTarget;
               // Away from the end counts only after moving up: growing content also leaves the end behind.
               // VI: Chỉ tính là rời cuối khi cuộn lên: nội dung dài thêm cũng làm vị trí không còn ở cuối.
               if (box.scrollHeight - box.scrollTop - box.clientHeight < 80) stuck.current = true;
               else if (box.scrollTop < lastTop.current) stuck.current = false;
               lastTop.current = box.scrollTop;
            }}
            // The scrolling part starts under the floating toolbar (top-2 plus its 28px), so no content, such as a
            // code block's Run and Copy, can scroll beneath its buttons at any window or chat width.
            // VI: Phần cuộn bắt đầu dưới thanh công cụ nổi (top-2 cộng 28px), nên không nội dung nào, như nút Chạy và
            // VI: Sao chép của khối code, cuộn xuống dưới nút của nó được, ở mọi độ rộng cửa sổ hay chat.
            className={cn('min-h-0 flex-1 overflow-auto px-[22px] pb-2.5', ownBar ? 'pt-3' : 'mt-10 pt-1')}
         >
            <div className="mx-auto flex max-w-[var(--chat-width)] flex-col gap-3.5 leading-[1.6]" style={{ fontSize: view.size }}>
               {!chat && !failed && <p className="text-muted-foreground">…</p>}
               {failed && (
                  <div className="flex flex-wrap items-center gap-3">
                     <p className="text-destructive">{failed}</p>
                     <Button onClick={open}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>
                  </div>
               )}
               {chat && !records?.length && !ownBar && (
                  <div className={cn(inTile ? 'mt-3' : 'mt-[18vh]', 'flex flex-col items-center gap-2 text-center text-muted-foreground')}>
                     <span className="text-[15px] font-medium text-foreground">{name}</span>
                     {say({
                        vi: `Hỏi hay giao việc cho ${name} trong worktree này.`,
                        en: `Ask ${name} anything, or give it work in this worktree.`,
                     })}
                  </div>
               )}
               {turns.map((turn, index) => (
                  // Only a turn that ended without error is run from: the rest may be cut short.
                  // VI: Chỉ lượt đã xong không lỗi mới được chạy lệnh: phần còn lại có thể bị cụt.
                  <RunCommand.Provider
                     key={turn.user?.id ?? turn.work[0]?.id ?? index}
                     value={turn.end && !turn.end.isError && !(index === turns.length - 1 && working) ? run : undefined}
                  >
                     <TurnView
                        turn={turn}
                        chatId={chatId}
                        live={index === turns.length - 1 && working}
                        startedAt={state?.turnStartedAt}
                        root={root}
                        bot={bot}
                        newest={index === turns.length - 1}
                        status={state?.status}
                        approvalPending={!!approval}
                        behind={runsBehind(state)}
                     />
                  </RunCommand.Provider>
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
         {!!plan.length && <Plan steps={plan} working={working} asking={!!approval} />}
         {chat &&
            state && (
               <>
                  {approval ? (
                     // A request taller than its tile scrolls in place of reaching over the tile below. VI: Yêu cầu cao hơn ô thì cuộn, không tràn sang ô bên dưới.
                     <div className="min-h-0 overflow-y-auto pt-px">
                        <ApprovalCard
                           key={approval.id}
                           chatId={chatId}
                           approval={approval}
                           root={root}
                           agentName={inTile ? agentWord(agent) : name}
                        />
                     </div>
                  ) : (
                     <>
                        <RunningWorkers records={records ?? []} tab={tab} />
                        <WaitingFor chatId={chatId} />
                     </>
                  )}
                  {/* As in the approved mockup, a tile keeps its box below the request; what is sent waits its turn. It is the same box
                      before, during and after a request: a new one would drop what is being typed into it at that moment.
                      VI: Như mockup đã duyệt, ô vẫn giữ ô nhập dưới yêu cầu; thứ được gửi sẽ chờ tới lượt. Trước, trong và sau yêu cầu
                      VI: vẫn là đúng ô nhập đó: thay ô mới sẽ làm mất chữ đang được gõ vào lúc ấy. */}
                  {(!approval || inTile) && (
                     <div ref={dock} className={cn(ownBar && '@container', opening && 'is-opening')}>
                        {ownBar && <Opening agent={agent} on={opening} visible={visible} />}
                        <Composer chatId={chatId} state={state} tab={tab} folded={folded} opening={opening} front={front && visible} />
                     </div>
                  )}
               </>
            )}
         {opening && <div className="min-h-0 flex-[0.75]" />}
         </OpenFile.Provider>
      </div>
   );
}

// The model and the effort of a chat, as its tile names them. VI: Model và effort của chat, như ô của nó ghi.
export function modelWords(state: ChatState) {
   const model = state.models.find(({ value }) => value === state.model)?.label ?? state.model;
   const runs = state.model === 'default' && state.runs ? (state.models.find(({ value }) => value === state.runs)?.label ?? state.runs) : undefined;
   return [(runs ?? model).replace(/^Default · /, ''), effortLabel(state.effort).toLowerCase()].filter(Boolean).join(' · ');
}

// Whether the newest turn was cut off by the end of its session. VI: Lượt mới nhất có bị ngắt vì phiên của nó kết thúc không.
export const wasCut = (records?: ChatRecord[]) => {
   const end = records?.findLast((record) => record.kind === 'turn');
   return end?.kind === 'turn' && end.error === CUT.en;
};

export function StatusChip({ state, since, cut }: { state: AgentState; since?: number; cut?: boolean }) {
   const say = useSay();
   const asks = state === 'blocked' || state === 'waiting';
   const look = asks ? 'bg-agent-question/14 text-agent-question' : state === 'working' ? 'bg-hot/15 text-hot' : state === 'failed' ? 'bg-destructive/14 text-destructive' : 'bg-foreground/8';
   return (
      <span data-chat-status={state} className={cn('inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full px-2 text-xs whitespace-nowrap tabular-nums', look)}>
         {state === 'working' && <span aria-hidden className="size-[11px] animate-[spin_0.7s_linear_infinite] rounded-full border-2 border-hot/25 border-t-hot" />}
         {asks ? say({ vi: 'Cần bạn', en: 'Needs you' })
            : state === 'working' ? `${say({ vi: 'Đang làm', en: 'Working' })}${since ? ` ${took(Date.now() - since)}` : ''}`
               : state === 'done' ? say({ vi: 'Xong', en: 'Done' })
                  : state === 'failed' ? (cut ? say({ vi: 'Bị ngắt', en: 'Interrupted' }) : say({ vi: 'Lỗi', en: 'Failed' }))
                     : say({ vi: 'Rảnh', en: 'Idle' })}
      </span>
   );
}

// A long chat has hundreds of turns, and each piece of an answer makes the chat draw again: only turns that changed do.
// `turnsOf` makes new turns every time, of the same records. The running turn counts its seconds, so it always draws.
// VI: Chat dài có hàng trăm lượt, và mỗi mẩu câu trả lời làm chat vẽ lại: chỉ lượt nào đổi mới vẽ. `turnsOf` luôn tạo lượt mới,
// VI: từ cùng những bản ghi. Lượt đang chạy đếm giây nên luôn vẽ.
export const TurnView = memo(DrawTurn, ({ turn: before, ...was }, { turn, ...now }) =>
   !now.live && before.user === turn.user && before.end === turn.end && shallow(before.work, turn.work) && shallow(was, now)
);

function DrawTurn({
   turn,
   chatId,
   live,
   startedAt,
   root,
   bot,
   newest,
   status,
   approvalPending,
   behind,
}: {
   turn: Turn;
   chatId: string;
   live: boolean;
   startedAt?: number;
   root?: string;
   bot?: ChatBot;
   newest: boolean;
   status?: ChatStatus;
   approvalPending: boolean;
   behind: boolean;
}) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const { user, work, end } = turn;
   const sent = user?.text ? splitNotes(user.text) : undefined;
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
   const mood = turnMood(turn, { live, newest, status, approvalPending, behind });
   const head =
      bot && (live || work.length > 0 || end) ? (
         <BotTile name={bot.name} picture={bot.picture} url={bot.url} size="size-6" mood={mood} motion={motionOf(mood, live || behind, newest)} />
      ) : undefined;
   const workedFor = (
      <button
         type="button"
         onClick={() => setOpen(!open)}
         className={cn(
            'flex items-center gap-1 text-left text-[13px] text-muted-foreground',
            head ? 'min-w-0 flex-1 border-b border-border pb-1' : 'w-full border-b border-border pb-2'
         )}
      >
         Worked for {end ? took(end.ms) : ''}
         {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
      </button>
   );
   return (
      <div
         // Turns out of view are not laid out or painted. One with a box open is, since the box may reach past the turn.
         // VI: Lượt ngoài khung nhìn không được xếp chỗ hay vẽ. Lượt có hộp đang mở thì có, vì hộp có thể vượt ra ngoài lượt.
         className={cn(
            'flex flex-col gap-3.5',
            !newest && '[contain-intrinsic-size:auto_300px] [content-visibility:auto] [overflow-clip-margin:24px] has-[[aria-expanded=true]]:[content-visibility:visible]'
         )}
      >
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
                     {user.bots?.length
                        ? splitMentions(user.text, user.bots).map(({ text, name }, index) =>
                             name ? (
                                <span key={index} className="font-medium text-unread" data-mention={name}>
                                   {text}
                                </span>
                             ) : (
                                text
                             )
                          )
                        : (sent?.words ?? user.text)}
                     {sent && <SentNotes {...sent} />}
                  </div>
               )}
            </div>
         )}
         {/* A bot's turn opens with the bot's picture, then "Working for", "Worked for" or just its name, so a turn
             that is only an answer has its picture too. VI: Lượt của bot mở đầu bằng ảnh bot, rồi "Working for",
             "Worked for" hoặc chỉ tên bot, nên lượt chỉ có câu trả lời cũng có ảnh. */}
         {head && (
            <div className="flex items-center gap-2" data-turn-head>
               <span data-turn-picture>{head}</span>
               {live ? (
                  <div className="flex items-center gap-2 text-[13px] text-muted-foreground" data-working-for>
                     <span className="size-[10px] animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
                     Working for {took(Date.now() - (startedAt ?? Date.now()))}
                  </div>
               ) : end && !!folded.length ? (
                  workedFor
               ) : (
                  <span className="text-[13px] text-muted-foreground">{bot?.name}</span>
               )}
            </div>
         )}
         {!head && live && (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground" data-working-for>
               <span className="size-[10px] animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
               Working for {took(Date.now() - (startedAt ?? Date.now()))}
            </div>
         )}
         {!!cards.length && <Work records={cards} root={root} />}
         {!head && end && !!folded.length && workedFor}
         {open && <Work records={folded} root={root} />}
         <Work records={shown} root={root} />
         {end?.isError && end.error && (
            <div className="text-[13px] text-muted-foreground">{detailIn(say, end.error)}</div>
         )}
         {end && (!end.isError || end.use) && <TurnActions turn={turn} chatId={chatId} bot={!!bot} />}
      </div>
   );
}

export function Work({ records, root }: { records: ChatRecord[]; root?: string }) {
   return (
      <>
         {groupWork(records).map((item) => (
            <WorkPiece key={item.kind === 'one' ? item.record.id : `${item.kind}:${item.records[0].id}`} item={item} root={root} />
         ))}
      </>
   );
}

function OneRecord({ record, root }: { record: ChatRecord; root?: string }) {
   return (
      <Nested nested={'parent' in record && !!record.parent}>
         <Item record={record} root={root} />
      </Nested>
   );
}

// Orca's folded runs: "Running 2 commands <the one now>" / "Ran 4 commands · 1 failed", and "3 updates".
// A run with a step still going stays open, so what runs is always in view.
// VI: Các chuỗi gấp của Orca: "Running 2 commands <lệnh hiện tại>" / "Ran 4 commands · 1 failed", và "3 updates". Chuỗi còn
// VI: bước đang chạy thì để mở, để luôn thấy việc đang chạy.
function WorkPiece({ item, root }: { item: WorkItem; root?: string }) {
   const [open, setOpen] = useState<boolean | undefined>();
   if (item.kind === 'one') return <OneRecord record={item.record} root={root} />;
   if (item.kind === 'steps') {
      const { label, failed, running } = stepsSummary(item.records);
      const shown = open ?? false;
      const now = running && running.input ? describeTool(running.name, running.input, root) : undefined;
      return (
         <div className={cn('flex flex-col gap-1.5', shown && 'rounded-lg border border-border px-2.5 py-2')} data-steps>
            <button
               type="button"
               onClick={() => setOpen(!shown)}
               className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-left text-[13px] text-muted-foreground"
            >
               {running ? (
                  <span className="inline-flex size-[15px] shrink-0 items-center justify-center">
                     <span className="size-[10px] animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
                  </span>
               ) : (
                  <SquareTerminal className={cn('size-[15px] shrink-0', failed && 'text-destructive')} />
               )}
               <span className={cn('shrink-0', running && 'text-foreground')}>{label}</span>
               {!!failed && <span className="shrink-0 text-destructive">· {failed} failed</span>}
               {!running && !failed && <Check className="size-3.5 shrink-0 text-agent-done" />}
               {/* The command running now wraps below the label when the chat is narrow, instead of shrinking to nothing.
                   VI: Lệnh đang chạy xuống dòng dưới nhãn khi chat hẹp, thay vì co lại tới mất hẳn. */}
               {now?.target && <b className="max-w-full min-w-0 truncate font-mono text-[12px] font-normal text-foreground">{now.target}</b>}
               {running?.startedAt && (
                  <span className="ml-auto shrink-0 pl-2 text-2xs tabular-nums">{took(Date.now() - running.startedAt)}</span>
               )}
               {shown ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
            </button>
            {shown && (
               <div className="flex flex-col gap-1.5 border-l border-border pl-3">
                  {item.records.map((record) => (
                     <OneRecord key={record.id} record={record} root={root} />
                  ))}
               </div>
            )}
         </div>
      );
   }
   const shown = open ?? false;
   const last = item.records[item.records.length - 1];
   const lastText = last.kind === 'orchestration' ? `${last.event === 'started' ? 'Started' : last.event === 'task' ? 'Task for' : 'Update from'} ${last.worker}` : last.kind === 'bot' ? last.text : '';
   return (
      <div className={cn('flex flex-col gap-1.5', shown && 'rounded-lg border border-border px-2.5 py-2')} data-updates>
         <button
            type="button"
            onClick={() => setOpen(!shown)}
            className="flex min-w-0 items-center gap-2 text-left text-[13px] text-muted-foreground"
         >
            <Send className="size-[15px] shrink-0" />
            <b className="shrink-0 font-medium text-foreground">{item.records.length} updates</b>
            <span className="min-w-0 truncate">{lastText}</span>
            {shown ? <ChevronDown className="ml-auto size-3.5 shrink-0" /> : <ChevronRight className="ml-auto size-3.5 shrink-0" />}
         </button>
         {shown && (
            <div className="flex flex-col gap-1.5 border-l border-border pl-3">
               {item.records.map((record) => (
                  <OneRecord key={record.id} record={record} root={root} />
               ))}
            </div>
         )}
      </div>
   );
}

// Under a finished answer, as in Orca: Copy and when it was said, then what the turn used; a stopped or failed turn keeps the last two.
// VI: Dưới câu trả lời đã xong, như Orca: Copy và giờ nói, rồi lượt đã dùng bao nhiêu; lượt bị dừng hoặc lỗi giữ hai mục sau.
function TurnActions({ turn, chatId, bot }: { turn: Turn; chatId: string; bot: boolean }) {
   const [copied, setCopied] = useState(false);
   const answer = turn.work
      .filter((record) => record.kind === 'text' && !record.parent)
      .map((record) => (record.kind === 'text' ? record.text : ''))
      .join('\n\n');
   // A turn that ended with nothing to say ([quiet]) shows nothing. VI: Lượt kết thúc mà không nói gì ([quiet]) thì không hiện gì.
   if (!turn.end || (!answer && !turn.end.isError)) return null;
   return (
      <div className="-mt-1.5 flex flex-wrap items-center gap-1 text-2xs text-muted-foreground" data-turn-actions>
         {answer && !turn.end.isError && (
            <button
               type="button"
               title={copied ? 'Copied' : 'Copy'}
               aria-label="Copy"
               onClick={() => {
                  void navigator.clipboard.writeText(answer);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
               }}
               className="inline-flex size-6 items-center justify-center rounded-md hover:bg-foreground/6"
            >
               {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </button>
         )}
         <span>{new Date(turn.end.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
         <TurnUse end={turn.end} chatId={chatId} bot={bot} />
      </div>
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
            <div className="flex flex-col gap-1 text-[13px] text-muted-foreground">
               <button
                  type="button"
                  onClick={() => setOpen(!open)}
                  className="flex items-center gap-1.5"
               >
                  <Brain className="size-[15px]" />
                  {record.done && record.startedAt ? `Thought for ${took((record.endedAt ?? record.startedAt) - record.startedAt)}` : 'Thinking'}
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
         const allowed = record.state === 'allowed';
         // Needs no yes of its own, and its step is the row. VI: Không cần cho phép riêng, và bước của nó đã là một dòng.
         if (allowed && pageStep({ name: record.toolName, input: record.input })) return null;
         const { verb, target } = describeTool(record.toolName, record.input, root);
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
         return record.mail ? <ReceivedCard record={record} /> : <OrchestrationCard record={record} />;
      case 'bot':
         if (record.event === 'offer' && record.offer) return <OfferCard id={record.offer} fallback={record.text} />;
         if (record.asked) return <AskedCard asked={record.asked} at={record.at} />;
         if (record.given) return <GivenCard given={record.given} at={record.at} />;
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
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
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

const RUN_SOURCES = {
   chosen: { vi: 'tự chọn', en: 'chosen' },
   session: { vi: 'theo phiên này', en: 'from this session' },
   tier: { vi: 'cùng bậc', en: 'same tier' },
   default: { vi: 'mặc định', en: 'default' },
};
// "opus · high · from this session": the source once when both share it, else after each. An older card has none.
// VI: "opus · high · theo phiên này": nguồn ghi một lần khi cả hai giống nhau, không thì ghi sau mỗi thứ. Thẻ cũ không có nguồn.
// The model goes by the name its chat gives it; an agent that does not say which one its default is, is named instead.
// VI: Model mang tên mà chat của nó gọi; agent không cho biết mặc định của nó là model nào thì ghi tên agent.
function startedWith({ agent, model: id, effort, from }: Extract<ChatRecord, { kind: 'orchestration' }>, say: ReturnType<typeof useSay>, chat?: ChatState) {
   const known = id === 'default' && chat?.runs ? chat.runs : id;
   const label = chat?.models.find(({ value }) => value === known)?.label.replace(/^Default · /, '');
   const model = known !== 'default' ? (label ?? known) : label && label !== 'Default' ? label : say({ vi: `model mặc định của ${AGENT_NAMES[agent] ?? agent}`, en: `${AGENT_NAMES[agent] ?? agent}’s default model` });
   const source = from && !(id === 'default' && from.model === 'default') && say(RUN_SOURCES[from.model]);
   const own = from && from.effort !== from.model && say(RUN_SOURCES[from.effort]);
   return (own ? [model, source, effort, own] : [model, effort, source]).filter(Boolean).join(' · ');
}

// Orca's orchestration cards: "Started worker" (opens the worker), "Update from worker" (its words
// shown) and "Task from coordinator" (the task, folded). Mail between bots has its own (RequestCard.tsx).
// VI: Thẻ điều phối của Orca: "Started worker" (mở worker), "Update from worker" (hiện lời của worker),
// VI: và "Task from coordinator" (task, gấp lại). Thư giữa các bot có thẻ riêng (RequestCard.tsx).
function OrchestrationCard({ record }: { record: Extract<ChatRecord, { kind: 'orchestration' }> }) {
   const [open, setOpen] = useState(record.event === 'update');
   const say = useSay();
   const chat = useChats((chats) => (record.chatId ? chats[record.chatId]?.state : undefined));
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
      if (tab) void showWorkerChat({ ...tab, chatId: record.chatId, agent: tab.launchAgent ?? record.agent });
   };
   return (
      <div
         data-orchestration={record.event}
         className="flex flex-col gap-1.5 rounded-[10px] border border-border px-3.5 py-2"
      >
         <div className="flex items-center gap-2 text-[13px]">
            <AgentLogo agent={record.agent} />
            <span className="shrink-0 text-muted-foreground">{label}</span>
            <b className="min-w-0 truncate font-semibold">{title}</b>
            {record.chatId && (
               <IconButton label={`Open ${record.worker}`} className="size-5" onClick={go}>
                  <ArrowUpRight />
               </IconButton>
            )}
            {(record.model || record.effort) && (
               <span className="min-w-0 truncate text-xs text-muted-foreground" data-worker-model>
                  {startedWith(record, say, chat)}
               </span>
            )}
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">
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
         {record.event === 'started' && record.chatId && <WorkerNow chatId={record.chatId} />}
         {open && (
            <div className="text-[13px] whitespace-pre-wrap select-text">{record.text}</div>
         )}
      </div>
   );
}

// A worker's chat tab and its latest state, by the worker's chat. VI: Tab chat của worker và trạng thái mới nhất, theo chat của worker.
function useWorker(chatId: string) {
   const tab = useApp((state) => Object.values(state.tabsByWorktree).flat().find((one) => one.chatId === chatId));
   const status = useApp((state) => (tab ? state.agentStatus[`${tab.id}:main`] : undefined));
   return { tab, status };
}

const openTab = (tab: Tab) => {
   if (tab.chatId) void showWorkerChat({ ...tab, chatId: tab.chatId, agent: tab.launchAgent ?? 'claude' });
};

// What a started worker is doing now, live, under its card. VI: Worker đã mở đang làm gì, trực tiếp, dưới thẻ của nó.
function WorkerNow({ chatId }: { chatId: string }) {
   const say = useSay();
   const { status } = useWorker(chatId);
   const workers = useWorkers((state) => state.workers);
   const worker = workers.find((one) => one.chatId === chatId);
   const state = worker ? workerState(worker, status?.state, workers) : status?.state;
   const working = state === 'working';
   useTicking(working);
   if (!status) return null;
   const now = Date.now();
   const waits = worker ? waitsFor(worker, workers) : [];
   const stuck = worker ? stuckOn(worker, workers) : [];
   const word = stuck.length
      ? `Cannot start: ${stuck.join(', ')} stopped unfinished`
      : waits.length
        ? `Waits for ${waits.join(', ')}`
        : working
          ? 'Working'
          : state === 'blocked' || state === 'waiting'
            ? 'Waiting for you'
            : state === 'failed'
              ? 'Failed'
              : state === 'done'
                ? 'Done'
                : 'Idle';
   return (
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" data-worker-now={state}>
         <StatusGlyph state={state} />
         <span className={cn('min-w-0 truncate', (state === 'blocked' || state === 'waiting') && 'text-agent-question', state === 'failed' && 'text-destructive')}>{word}</span>
         {working && <span className="shrink-0 tabular-nums">{took(now - status.stateStartedAt)}</span>}
         {status.detail && <span className="min-w-0 truncate font-mono text-[12px]">· {detailIn(say, status.detail)}</span>}
         {working && !!status.since && <span className="shrink-0 tabular-nums">{took(now - status.since)}</span>}
      </div>
   );
}

// Orca's "N running" above the box: the workers this chat started that are still at it, each with what
// it is doing now; one opens its chat. VI: "N running" của Orca phía trên ô nhập: các worker chat này đã mở và vẫn đang làm,
// VI: mỗi worker kèm việc đang làm; bấm một worker để mở chat của nó.
function RunningWorkers({ records, tab }: { records: ChatRecord[]; tab: Tab }) {
   const say = useSay();
   const ids = [...new Set(records.flatMap((record) => (record.kind === 'orchestration' && record.event === 'started' && record.chatId ? [record.chatId] : [])))];
   const tabs = useApp(useShallow((state) => Object.values(state.tabsByWorktree).flat().filter((tab) => tab.chatId && ids.includes(tab.chatId))));
   const statuses = useApp((state) => state.agentStatus);
   const [open, setOpen] = useState(false);
   const rows = tabs
      .map((tab) => ({ tab, status: statuses[`${tab.id}:main`] }))
      .filter(({ status }) => status && (status.state === 'working' || status.state === 'blocked'));
   useTicking(open && rows.length > 0);
   if (!rows.length) return null;
   const now = Date.now();
   return (
      <div className="relative flex justify-center pb-1.5" data-running-workers>
         <button
            type="button"
            onClick={() => setOpen(!open)}
            className="inline-flex h-7 items-center gap-2 rounded-full border border-border bg-background px-3 text-[13px] shadow-sm hover:bg-foreground/4"
         >
            <span className="size-[9px] animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
            {rows.length} running
            {open ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
         </button>
         {open && (
            <div className="absolute bottom-9 z-20 flex w-[420px] max-w-[90%] flex-col gap-0.5 rounded-xl border border-border bg-card p-1.5 shadow-floating">
               {rows.map(({ tab, status }) => (
                  <button
                     key={tab.id}
                     type="button"
                     onClick={() => (setOpen(false), openTab(tab))}
                     className="flex min-w-0 flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-foreground/6"
                  >
                     <span className="flex min-w-0 items-center gap-2 text-[13px]">
                        <StatusGlyph state={status!.state} />
                        <AgentLogo agent={status!.agent ?? tab.launchAgent} />
                        <b className="min-w-0 flex-1 truncate font-medium">{tab.customLabel || tab.label}</b>
                        <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{took(now - status!.stateStartedAt)}</span>
                     </span>
                     {status!.detail && <span className="truncate pl-[34px] font-mono text-2xs text-muted-foreground">{status!.detail}</span>}
                  </button>
               ))}
               <button type="button" onClick={() => (setOpen(false), openWorkers(tab.worktreeId, tab))} className="mt-0.5 flex items-center gap-2 rounded-lg border-t border-border px-2.5 py-1.5 text-left text-[13px] text-muted-foreground hover:bg-foreground/6 hover:text-foreground">
                  <Network className="size-3.5" />
                  {say({ vi: 'Xem tất cả trong ô Workers', en: 'See all in the Workers tile' })}
               </button>
            </div>
         )}
      </div>
   );
}

// The chat's corner, after Orca's: Hand off to agent (the next message goes to another agent with the
// conversation so far), Continue in terminal, and the text size and width.
// VI: Góc của chat, theo Orca: Hand off to agent (tin nhắn kế tiếp tới agent khác, mang theo cuộc trò chuyện), Continue
// VI: in terminal, và cỡ chữ cùng độ rộng.
function ChatToolbar({ chatId, state, tab, topInset, inBar }: {
   chatId: string; state: ChatState; tab: Tab; topInset?: number; inBar?: boolean;
}) {
   const say = useSay();
   const installed = useApp((app) => app.agents);
   const settings = useApp((app) => app.settings);
   const view = useApp((app) => app.chatView);
   const [menu, setMenu] = useState<'hand' | 'work' | 'view' | null>(null);
   const given = useWorkers(({ workers }) => workers.filter(({ coordinator }) => coordinator === `chat:${chatId}`).length);
   const listed: AgentId[] = ['claude', 'codex', 'antigravity', 'opencode', ...installed.map(({ id }) => id).filter(isCustom)];
   const others = listed.filter(
      (one) => one !== (state.switchTo ?? state.agent) && !isOff({ settings }, one) && installed.find(({ id }) => id === one)?.installed !== false
   );
   const fork = () =>
      api.chat
         .fork(chatId)
         .then(({ agent, command }) => newTab(tab.worktreeId, { agent, command }))
         .catch(showProblem);
   const shortcut = (keys: string) => <span className="ml-auto pl-3 text-2xs text-muted-foreground">{keys}</span>;
   return (
      <div className={cn('z-10 flex items-center gap-0.5', !inBar && 'absolute top-2 right-3')} data-chat-toolbar
         style={topInset ? { top: `calc(var(--spacing) * 2 + ${topInset}px)` } : undefined}>
         <span className="relative">
            <IconButton label="Hand off to agent" className="size-7" onClick={() => setMenu('hand')}>
               <MessageSquareShare />
            </IconButton>
            <Popover open={menu === 'hand'} onClose={() => setMenu(null)} className="top-8 right-0 w-56">
               <div className="px-2.5 pt-1.5 pb-1 text-2xs text-muted-foreground">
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
         <span className={cn('flex items-center gap-0.5', inBar && 'tile-more')} data-open={menu === 'view' || menu === 'work' || undefined}>
         <span className="relative">
            <IconButton label="Workers" className="size-7" onClick={() => setMenu('work')}>
               <Network />
            </IconButton>
            <Popover open={menu === 'work'} onClose={() => setMenu(null)} className="top-8 right-0 w-60">
               <MenuItem onClick={() => (setMenu(null), startWorker(tab))}>
                  <Plus />
                  {say({ vi: 'Giao việc cho worker…', en: 'Give work to a worker…' })}
               </MenuItem>
               <MenuItem hint={given || undefined} onClick={() => (setMenu(null), openWorkers(tab.worktreeId, tab))}>
                  <Network />
                  {say({ vi: 'Xem các worker của chat này', en: 'See this chat’s workers' })}
               </MenuItem>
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
                  <div className="flex items-center px-2.5 py-1 text-2xs text-muted-foreground">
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
                  <div className="px-2.5 py-1 text-2xs text-muted-foreground">{say({ vi: 'Độ rộng', en: 'Width' })}</div>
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
         </span>
      </div>
   );
}
