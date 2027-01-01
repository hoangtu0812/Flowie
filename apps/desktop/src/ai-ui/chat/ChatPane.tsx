// An agent-session tab: the person's messages as bubbles; each turn of the agent as cards and answers, the newest left open and the
// ones before folded under "Worked for… ›" with only their answer out; queued messages; and at the foot the permission card or the
// line that says what is being done, over the message box.
// VI: Tab agent-session: tin nhắn của người dùng thành bong bóng; mỗi lượt của agent là các thẻ và câu trả lời, lượt mới nhất để mở, các
// VI: lượt trước gấp vào "Worked for… ›" và chỉ để câu trả lời ở ngoài; tin nhắn đang đợi; và dưới cùng là thẻ xin quyền hoặc dòng cho
// VI: biết đang làm gì, nằm trên ô nhập.
import {
   ArrowLeftRight,
   ArrowUpRight,
   Brain,
   ChevronDown,
   ChevronRight,
   ChevronUp,
   CircleAlert,
   CircleCheck,
   CircleX,
   Clock,
   MessageSquareShare,
   Minus,
   Network,
   Pencil,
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
   Workflow,
   Share2,
} from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isCustom } from '../../ai/custom-agent';
import { isShell } from '../../ai/shell-tool';
import { CUT } from '../../ai/turn';
import { DESK, type AgentId, type AgentState, type ChatModel, type ChatRecord, type ChatState, type Tab } from '../../ai/types';
import { deskFor } from '../desk-of';
import { projectsOf } from '../project-desks';
import { api } from '../api';
import { onBeat } from '../beat';
import {
   addToBox,
   AGENT_NAMES,
   agentWord,
   boxes,
   CHAT_SIZE,
   CHAT_WIDTHS,
   clearPendingStartup,
   newTab,
   nameChatTab,
   openChat,
   setChatView,
   showFailure,
   showProblem,
   useApp,
   useChats,
   detailIn,
   useSay,
   worktreeById,
   cornered,
   isOff,
} from '../store';
import { pickTask, usePicked } from '../task-hands';
import { move, still } from '../motion';
import { stuckOn, waitsFor, workerState } from '../worker-tree';
import { openWorkers, showWorkerChat, startWorker, useWorkers } from '../workers';
import { giveTask } from '../flows';
import { reasonOf } from '../CodeView';
import { NotesRead } from '../SettingsMemory';
import { shareChat, useCanShare } from '../share';
import { PaneBar, TileName } from '../Tile';
import { AgentLogo, Button, cn, IconButton, Leave, MenuItem, Popover, Running, StatusGlyph, useTicking } from '../ui';
import { create } from 'zustand';
import { shallow } from 'zustand/shallow';
import { useShallow } from 'zustand/react/shallow';
import { ApprovalCard } from './Approval';
import { splitGiven } from '../../ai/given';
import { splitNotes } from '../../ai/page-notes';
import { AttachmentChip, SentNotes } from './Attachment';
import { SeasonalDecorations, seasonalInsets } from '@flowie/themes/seasonal';
import { EffectsLayer, useThemeEffects } from '../effects';
import { isQuiet, runsBehind } from '../../ai/turn';
import { Composer, effortLabel } from './Composer';
import { BranchTag, MovedLine, MoveStrip } from '../ChatMove';
import { Opening } from './Opening';
import { Plan } from './Plan';
import { SentMarks } from './SentMarks';
import { TurnUse } from './Use';
import { typedOf } from '../../ai/command-block';
import { activeWallpaperOpacity } from '../../ai/theme-format';
import { written, type Written } from '../../ai/written';
import { Markdown, OpenFile, RunCommand } from './Markdown';
import { describeTool, DOING, ToolCard, TurnChanges } from './tools';

type Turn = {
   user?: Extract<ChatRecord, { kind: 'user' }>;
   work: ChatRecord[];
   end?: Extract<ChatRecord, { kind: 'turn' }>;
   // It ended because its agent died after so long, with no end of its own. VI: Nó kết thúc vì agent chết sau chừng ấy thời gian, không có phần kết riêng.
   failed?: number;
};

// The agents that take a message into the turn that runs; for the others it waits in the queue (chat.ts).
// VI: Các agent nhận tin vào lượt đang chạy; với agent khác thì tin chờ trong hàng đợi (chat.ts).
const JOINS = new Set<AgentId>(['claude', 'codex']);

// A chat's name from its first request: the first line without Markdown
// marks or mentions, cut at a word near 40 characters.
// VI: Tên chat lấy từ yêu cầu đầu tiên: dòng đầu bỏ dấu Markdown và @nhắc, cắt ở ranh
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
import { groupWork, isCommand, pageStep, planOf, runningStep, stepsSummary, took, toolAsked, type WorkItem } from './activity';

// Records grouped into turns: a message from the person, what the agent did, and how the turn ended.
// VI: Bản ghi gom thành lượt: tin nhắn của người dùng, những gì agent làm, và lượt kết thúc ra sao.
function turnsOf(records: ChatRecord[]) {
   const turns: Turn[] = [];
   let current: Turn | undefined;
   for (const record of records) {
      if (record.kind === 'user' && !(record.joined && current)) {
         current = { user: record, work: [] };
         turns.push(current);
      } else if (record.kind === 'turn') {
         if (!current) turns.push((current = { work: [] }));
         current.end = record;
         current = undefined;
      } else {
         if (!current) turns.push((current = { work: [] }));
         // A whole answer of [quiet] is silence: not drawn, so no Copy and time under it either.
         // VI: Cả câu trả lời chỉ là [quiet] là im lặng: không vẽ, nên cũng không có Copy và giờ bên dưới.
         const quiet = record.kind === 'text' && !record.parent && isQuiet(record.text);
         if (!quiet && (record.kind !== 'approval' || record.state !== 'pending')) current.work.push(record);
         if (record.kind === 'notice' && record.ms !== undefined) {
            current.failed = record.ms;
            current = undefined;
         }
      }
   }
   return turns;
}

type Approval = Extract<ChatRecord, { kind: 'approval' }>;
type Tool = Extract<ChatRecord, { kind: 'tool' }>;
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
                 : isShell(approval.toolName)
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
   if (end?.isError && !end.stopped && end.error && end.error !== 'Interrupted by the user.') {
      return { state: 'failed', detail: end.error.split('\n')[0] };
   }
   if (runsBehind(state)) {
      const [first, ...more] = state.background!;
      return { state: 'working', detail: `In background: ${first.description}${more.length ? ` (+${more.length})` : ''}` };
   }
   if (!end) return { state: 'idle' };
   return { state: 'done', detail: `Done in ${took(end.ms)}` };
}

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

// A request just answered stays a moment with the answer on it, then goes (DTD-2155). Another request takes its place at once.
// VI: Yêu cầu vừa được trả lời ở lại một lát kèm câu trả lời, rồi rút đi (DTD-2155). Yêu cầu khác tới thì thay chỗ ngay.
const ANSWER_STAYS = 420;
const ANSWER_LEAVES = 150;
function useAnswered(records: ChatRecord[] | undefined, approval: Approval | undefined) {
   const [answered, setAnswered] = useState<{ approval: Approval; leaving: boolean }>();
   const asked = useRef<string>(undefined);
   // Before the next paint, so the card never blinks away and back. VI: Trước lần vẽ kế tiếp, để thẻ không chớp mất rồi hiện lại.
   useLayoutEffect(() => {
      const before = asked.current;
      asked.current = approval?.id;
      if (approval) return setAnswered(undefined);
      const one = before && records?.find((record): record is Approval => record.kind === 'approval' && record.id === before);
      if (one && (one.state === 'allowed' || one.state === 'denied') && !still()) setAnswered({ approval: one, leaving: false });
   }, [approval?.id]);
   useEffect(() => {
      if (!answered) return;
      const timer = setTimeout(() => setAnswered(answered.leaving ? undefined : { ...answered, leaving: true }), answered.leaving ? ANSWER_LEAVES : ANSWER_STAYS);
      return () => clearTimeout(timer);
   }, [answered]);
   return approval ? undefined : answered;
}

// What the agent is at, in the person's words, for the line over the box. VI: Agent đang làm gì, bằng lời của người dùng, cho dòng phía trên ô nhập.
const TESTS = /\b(?:test|tests|vitest|jest|mocha|pytest|playwright)\b/i;
export function doing(records: ChatRecord[]) {
   const step = runningStep(records);
   if (step) {
      const { verb } = describeTool(step.name, step.input ?? {});
      if (isCommand(step.name)) return TESTS.test(String(step.input?.command)) ? { vi: 'Đang chạy test', en: 'Running tests' } : { vi: 'Đang chạy lệnh', en: 'Running a command' };
      if (verb === 'Read') return { vi: 'Đang đọc code', en: 'Reading code' };
      if (verb === 'Edited' || verb === 'Wrote') return { vi: 'Đang sửa', en: 'Editing' };
      if (verb === 'Searched' || verb === 'Listed') return { vi: 'Đang tìm trong code', en: 'Searching the code' };
      if (verb === 'Fetched' || verb === 'Searched the web for') return { vi: 'Đang tra trên web', en: 'Looking on the web' };
      if (verb === 'Agent') return { vi: 'Agent con đang làm', en: 'A subagent is working' };
      return { vi: 'Đang dùng công cụ', en: 'Using a tool' };
   }
   const last = records.at(-1);
   return last?.kind === 'text' && !last.done ? { vi: 'Đang viết', en: 'Writing' } : { vi: 'Đang nghĩ', en: 'Thinking' };
}

// The line right over the message box while a turn runs (DTD-2155). Its clock writes itself, so the chat is not drawn on every beat.
// VI: Dòng ngay trên ô nhập khi lượt đang chạy (DTD-2155). Đồng hồ tự ghi số của nó, nên chat không phải vẽ lại ở mỗi nhịp.
function WorkingLine({ records, since, visible }: { records: ChatRecord[]; since?: number; visible: boolean }) {
   const say = useSay();
   const clock = useRef<HTMLSpanElement>(null);
   useEffect(() => {
      const from = since ?? Date.now();
      const write = () => {
         const seconds = Math.max(0, Date.now() - from) / 1000;
         if (clock.current) clock.current.textContent = seconds < 60 ? `${seconds.toFixed(1)}s` : `${Math.floor(seconds / 60)}m ${(seconds % 60).toFixed(1)}s`;
      };
      write();
      if (!visible) return;
      return onBeat(write);
   }, [since, visible]);
   return (
      <div data-working-for className="mx-auto flex h-7 w-[calc(100%-20px)] max-w-[var(--chat-width)] shrink-0 items-center gap-[9px] px-1.5 text-[13px] whitespace-nowrap">
         <span aria-hidden className="chat-beat"><i /><i /><i /></span>
         <span className="min-w-0 truncate text-agent-working">{say(doing(records))}</span>
         <span ref={clock} className="shrink-0 font-mono text-[12px] text-muted-foreground" />
         <span className="ml-auto shrink-0 text-muted-foreground @max-[450px]/tile:hidden">{say({ vi: 'Esc để dừng', en: 'Esc to stop' })}</span>
      </div>
   );
}

export function ChatPane({ tab, visible, front = true }: { tab: Tab; visible: boolean; front?: boolean }) {
   const say = useSay();
   const chatId = tab.chatId!;
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const chat = useChats((chats) => chats[chatId]);
   const pending = useApp((state) => state.pendingStartupByTabId[tab.id]);
   const root = useApp(() => worktreeById(tab.worktreeId)?.path);
   const projectName = useApp((state) => projectsOf(state.listings).find(({ id }) => id === deskFor(state, tab.worktreeId))?.name);
   const [failed, setFailed] = useState('');
   const scroller = useRef<HTMLDivElement>(null);
   const stuck = useRef(true);
   const lastTop = useRef(0);
   // Run on a command block of a finished answer: a terminal tab beside this chat that types the command.
   // VI: Chạy một khối lệnh của câu trả lời đã xong: một tab terminal cạnh chat này, gõ lệnh đó.
   const folder = chat?.state?.folder;
   const run = useCallback(
      (command: string) => void newTab(tab.worktreeId, { command: typedOf(command), folder }).catch(showProblem),
      [tab.worktreeId, folder]
   );

   const open = () => {
      setFailed('');
      openChat(chatId, tab.worktreeId, tab.launchAgent).catch((cause) => setFailed(reasonOf(cause)));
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
   // Once there, the marks stay while a message is left: they take the scrollbar's place, and a box whose edge changes loses the reader's place.
   // VI: Đã hiện thì các vạch ở lại khi còn tin: chúng đứng chỗ của thanh cuộn, và khung đổi lề thì mất chỗ người dùng đang đọc.
   const sent = records?.filter(({ kind }) => kind === 'user').length ?? 0;
   const marks = useRef(false);
   marks.current ||= sent > 1;
   const marked = marks.current && sent > 0;
   const plan = records ? planOf(records) : [];
   const approval = records
      ?.slice()
      .reverse()
      .find((record) => record.kind === 'approval' && record.state === 'pending') as
      Extract<ChatRecord, { kind: 'approval' }> | undefined;
   const answered = useAnswered(records, approval);
   // Its card comes when the request has been answered and is gone. VI: Thẻ của nó hiện khi yêu cầu đã được trả lời và rút đi.
   const asking = approval ?? answered?.approval;
   const held = asking && records && toolAsked(records, asking);
   const agent = state?.agent ?? tab.launchAgent ?? 'claude';
   // An agent's tile starts with its message box in the middle, which slides down once there is something to read (Opening.tsx).
   // Out of the front, the box is one line. VI: Ô của agent bắt đầu với ô nhập ở giữa, và ô nhập trượt xuống khi đã có thứ để đọc
   // VI: (Opening.tsx). Khi không ở phía trước, ô nhập chỉ còn một dòng.
   const opening = !!chat && !chat.partial && !records?.length && !failed;
   // In a low tile the box is one line too while an approval waits, so both fit. VI: Trong ô thấp, ô nhập cũng chỉ còn một dòng khi đang có yêu cầu duyệt, để cả hai vừa chỗ.
   const [low, setLow] = useState(false);
   const folded = useOnceReleased(!front || (low && !!approval));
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
      const pane = box.closest<HTMLElement>('[data-pane]')!;
      const observer = new ResizeObserver(() => {
         if (stuck.current) box.scrollTop = box.scrollHeight;
         setLow(pane.clientHeight < 430);
      });
      observer.observe(box.firstElementChild!);
      observer.observe(pane);
      return () => observer.disconnect();
   }, []);

   // Ctrl+= / Ctrl+- / Ctrl+0 change the text size of the chat in view.
   // VI: Ctrl+= / Ctrl+- / Ctrl+0 đổi cỡ chữ của chat đang xem.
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
   const working =
      state?.status === 'working' || state?.status === 'starting' || state?.status === 'waiting';
   useTicking(working && visible);

   // Escape stops the turn of the chat in front. Menus, dialogs and the find box hear it first and keep it to themselves.
   // VI: Escape dừng lượt của chat ở phía trước. Menu, hộp thoại và ô tìm nghe trước và giữ phím đó cho mình.
   const stoppable = visible && front && !approval && (state?.status === 'working' || state?.status === 'starting');
   useEffect(() => {
      if (!stoppable) return;
      const escape = (event: KeyboardEvent) => {
         if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat || document.querySelector('[aria-modal], [data-overview]')) return;
         const from = event.target as Element;
         // With nothing in focus, a list floating over the tiles is what it closes. VI: Khi không ô nào giữ bàn phím, thứ nó đóng là danh sách đang nổi trên các ô.
         if (from === document.body ? document.querySelector('[data-desk-list][data-floating]') : !from.closest(`[data-pane="${CSS.escape(tab.id)}"]`)) return;
         api.chat.stop(chatId).catch(showProblem);
      };
      addEventListener('keydown', escape);
      return () => removeEventListener('keydown', escape);
   }, [stoppable, chatId, tab.id]);

   // The card in the corner says the name itself. VI: Thẻ ở góc màn hình đã tự ghi tên.
   const named = useApp((state) => cornered(state)?.id !== tab.id && tab.customLabel);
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
         <PaneBar named={false}>
            <AgentLogo agent={agent} className="size-[17px]" />
            <TileName tab={tab}>
               <strong className={cn('text-sm font-medium text-foreground', named ? 'min-w-10 truncate' : 'shrink-0')} title={tab.customLabel ?? tab.label}>{named || agentWord(agent)}</strong>
            </TileName>
            {!opening && <BranchTag tab={tab} />}
            <span className="min-w-0 flex-1 truncate">{state && modelWords(state)}</span>
            <StatusChip state={status?.state ?? 'idle'} cut={wasCut(chat?.records)} />
            {chat && state && <ChatToolbar chatId={chatId} state={state} tab={tab} />}
         </PaneBar>
         {/* With two messages or more, their marks take the scrollbar's place. VI: Có từ hai tin trở lên thì các vạch của chúng thay thanh cuộn. */}
         <div className="relative flex min-h-0 flex-1">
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
            className={cn('min-w-0 flex-1 overflow-auto pt-3 pb-2.5 pl-[22px]', marked ? 'pr-[26px] [scrollbar-width:none]' : 'pr-[22px]')}
         >
            <div className="mx-auto flex max-w-[var(--chat-width)] flex-col gap-3.5 leading-[1.6]" style={{ fontSize: view.size }}>
               {!chat && !failed && <p className="text-muted-foreground">…</p>}
               {failed && (
                  <div className="flex flex-wrap items-center gap-3">
                     <p className="text-destructive">{failed}</p>
                     <Button onClick={open}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>
                  </div>
               )}
               {state?.notes && !!turns.length && <NotesRead notes={state.notes} worktreeId={tab.worktreeId} />}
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
                        root={root}
                        newest={index === turns.length - 1}
                        held={index === turns.length - 1 ? held?.id : undefined}
                     />
                  </RunCommand.Provider>
               ))}
            </div>
         </div>
         {marked && <SentMarks view={scroller} stuck={stuck} records={records!} pane={tab.id} visible={visible} front={front} size={view.size} />}
         </div>
         {state && state.queued.some(({ quiet }) => !quiet) && (
            <div className="flex flex-col gap-1.5 pb-1.5">
               {/* In a narrow chat the words have the first line and the buttons the next. VI: Trong chat hẹp, lời nhắn nằm dòng đầu, các nút nằm dòng sau. */}
               {state.queued
                  .filter(({ quiet }) => !quiet)
                  .map(({ id, text, attachments, task }) => (
                     <div
                        key={id}
                        data-waiting-message
                        className="mx-auto flex w-[calc(100%-44px)] max-w-[var(--chat-width)] items-center gap-2 @max-[440px]/tile:flex-wrap @max-[440px]/tile:gap-y-1 rounded-lg border border-dashed border-border px-2.5 py-1.5 text-[13px]"
                     >
                        <Clock className="size-[14px] shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate @max-[440px]/tile:basis-[calc(100%-22px)]">{text}</span>
                        <span className="@max-[440px]/tile:mr-auto rounded-full bg-foreground/8 px-2 text-2xs text-muted-foreground">
                           Queued
                        </span>
                        {(!working || (JOINS.has(state.agent) && !state.switchTo)) && (
                           <Button
                              className="h-6"
                              onClick={() => api.chat.unqueue(chatId, id, true).catch(showProblem)}
                           >
                              {say({ vi: 'Gửi ngay', en: 'Send now' })}
                           </Button>
                        )}
                        {/* It may have gone to the agent at that very moment; the chat shows it then. VI: Đúng lúc đó tin có thể vừa tới agent; khi ấy chat đã hiện nó. */}
                        <IconButton
                           label={say({ vi: 'Sửa', en: 'Edit' })}
                           className="size-6"
                           onClick={() =>
                              void api.chat.unqueue(chatId, id).then((waited) => {
                                 if (waited === false) showFailure({ vi: 'Tin này vừa được gửi đi.', en: 'This message was just sent.' });
                                 else {
                                    const box = boxes.get(chatId);
                                    if (box) box(text, undefined, attachments);
                                    else addToBox(chatId, text);
                                    if (task && !usePicked.getState()[chatId]) pickTask({ identifier: task, title: '', projectId: null }, tab);
                                 }
                              }, showProblem)
                           }
                        >
                           <Pencil />
                        </IconButton>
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
                           agentName={agentWord(agent)}
                        />
                     </div>
                  ) : answered ? (
                     <Answered allowed={answered.approval.state === 'allowed'} leaving={answered.leaving} />
                  ) : (
                     <>
                        <RunningWorkers records={records ?? []} tab={tab} />
                        {working && state.status !== 'waiting' && <WorkingLine records={records ?? []} since={state.turnStartedAt} visible={visible} />}
                     </>
                  )}
                  {/* As in the approved mockup, a tile keeps its box below the request; what is sent waits its turn. It is the same box
                      before, during and after a request: a new one would drop what is being typed into it at that moment.
                      VI: Như mockup đã duyệt, ô vẫn giữ ô nhập dưới yêu cầu; thứ được gửi sẽ chờ tới lượt. Trước, trong và sau yêu cầu
                      VI: vẫn là đúng ô nhập đó: thay ô mới sẽ làm mất chữ đang được gõ vào lúc ấy. */}
                  <div ref={dock} className={cn('@container', opening && 'is-opening')}>
                     <Opening agent={agent} project={projectName ?? say({ vi: 'Bàn chung', en: 'Shared desk' })} on={opening} visible={visible} />
                     {!opening && !(low && approval) && <MoveStrip tab={tab} state={state} records={records ?? []} />}
                     <Composer chatId={chatId} state={state} tab={tab} folded={folded} opening={opening} front={front && visible} />
                  </div>
               </>
            )}
         {opening && <div className="min-h-0 flex-[0.75]" />}
         </OpenFile.Provider>
      </div>
   );
}

// What was answered, in the place of the request. VI: Đã trả lời gì, ở đúng chỗ của yêu cầu.
function Answered({ allowed, leaving }: { allowed: boolean; leaving: boolean }) {
   const say = useSay();
   const Icon = allowed ? CircleCheck : CircleX;
   return (
      <div role="status" data-answered={allowed ? 'allowed' : 'denied'} data-leaving={leaving || undefined} className={cn('chat-answered mx-auto mb-3 flex w-[calc(100%-28px)] max-w-[var(--chat-width)] items-center gap-2 rounded-xl border border-border bg-foreground/3 px-3.5 py-3 text-[13px] font-medium', allowed && 'text-added')}>
         <Icon className="size-[15px] shrink-0" />
         {allowed ? say({ vi: 'Đã cho phép', en: 'Allowed' }) : say({ vi: 'Đã từ chối', en: 'Denied' })}
      </div>
   );
}

// See written.ts. VI: Xem written.ts.
const AsWritten = ({ parts }: { parts: Written[] }) =>
   parts.map((part, index) =>
      typeof part === 'string' ? part
      : part.as === 'bold' ? <b key={index} className="font-semibold"><AsWritten parts={part.parts} /></b>
      : <code key={index} className={cn('bg-foreground/8 font-mono text-[12px]', part.as === 'block' ? 'my-1 block rounded-lg px-3 py-2' : 'rounded px-1 py-px')}>{part.text}</code>
   );

// The models an agent offers, asked until there is an answer: a worker whose chat is closed has only the id of its model, such as "sonnet".
// VI: Các model một agent có, hỏi tới khi có câu trả lời: worker có chat đã đóng chỉ còn id của model, như "sonnet".
const useModels = create<Partial<Record<AgentId, ChatModel[]>>>(() => ({}));
export function useOffered(agent: AgentId, needed = true) {
   const models = useModels((all) => all[agent]);
   useEffect(() => {
      if (!needed || useModels.getState()[agent]) return;
      useModels.setState({ [agent]: [] });
      void api.models(agent).then(([one]) => useModels.setState({ [agent]: one?.models.length ? one.models : undefined }), () => useModels.setState({ [agent]: undefined }));
   }, [agent, needed]);
   return models ?? [];
}
export const modelName = (id: string, models: ChatModel[]) => (models.find(({ value }) => value === id)?.label ?? id).replace(/^Default · /, '');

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

export function StatusChip({ state, cut }: { state: AgentState; cut?: boolean }) {
   const say = useSay();
   const asks = state === 'blocked' || state === 'waiting';
   const look = asks ? 'bg-agent-question/11 text-agent-question' : state === 'working' ? 'bg-agent-working/11 text-agent-working' : state === 'done' ? 'bg-added/11 text-added' : state === 'failed' ? 'bg-removed/11 text-removed' : 'bg-foreground/11';
   return (
      <span data-chat-status={state} className={cn('inline-flex h-[22px] shrink-0 items-center rounded-[7px] px-2 text-xs whitespace-nowrap', look)}>
         {asks ? say({ vi: 'Cần bạn', en: 'Needs you' })
            : state === 'working' ? say({ vi: 'Đang làm', en: 'Working' })
               : state === 'done' ? say({ vi: 'Xong', en: 'Done' })
                  : state === 'failed' ? (cut ? say({ vi: 'Bị ngắt', en: 'Interrupted' }) : say({ vi: 'Lỗi', en: 'Failed' }))
                     : say({ vi: 'Rảnh', en: 'Idle' })}
      </span>
   );
}

// A long chat has hundreds of turns, and each piece of an answer makes the chat draw again: only turns that changed do.
// `turnsOf` makes new turns every time, of the same records.
// VI: Chat dài có hàng trăm lượt, và mỗi mẩu câu trả lời làm chat vẽ lại: chỉ lượt nào đổi mới vẽ. `turnsOf` luôn tạo lượt mới,
// VI: từ cùng những bản ghi.
export const TurnView = memo(DrawTurn, ({ turn: before, ...was }, { turn, ...now }) =>
   !now.live && before.user === turn.user && before.end === turn.end && shallow(before.work, turn.work) && shallow(was, now)
);

function DrawTurn({
   turn,
   chatId,
   live,
   root,
   newest,
   held,
}: {
   turn: Turn;
   chatId: string;
   live: boolean;
   root?: string;
   newest: boolean;
   // The tool call the request in view is about. VI: Lần gọi tool mà yêu cầu đang hiện nói tới.
   held?: string;
}) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const { user, work: all, end, failed } = turn;
   // A request answered with yes or no is told by the card of what it asked for. VI: Yêu cầu đã được đồng ý hay từ chối thì thẻ của chính việc đó đã nói.
   const told = all.flatMap((record) => (record.kind === 'approval' && (record.state === 'allowed' || record.state === 'denied') ? [{ record, tool: toolAsked(all, record) }] : []));
   const denied = new Set(told.flatMap(({ record, tool }) => (tool && record.state === 'denied' ? [tool.id] : [])));
   const work = all.filter((record) => (record.kind === 'tool' ? record.id !== held : !told.some((one) => one.record === record && one.tool)));
   // What was there when the turn came into view does not slide in. VI: Thứ đã có khi lượt vừa hiện thì không trượt vào.
   const seen = useRef(false);
   useEffect(() => void (seen.current = true), []);
   const ms = end?.ms ?? failed;
   const over = ms !== undefined;
   const cut = !!end && (end.stopped || end.error === CUT.en);
   // The newest turn stays as it was watched and folds when the next one begins (DTD-2155). A folded turn keeps its last words out, also
   // those the person spoke after; what came before is under "Worked for".
   // VI: Lượt mới nhất để nguyên như lúc đang xem và gấp lại khi lượt kế tiếp bắt đầu (DTD-2155). Lượt đã gấp để lời cuối ở ngoài, kể cả
   // VI: khi người dùng nói thêm sau đó; phần trước đó nằm trong "Worked for".
   const folds = over && !newest;
   const isAnswer = (record: ChatRecord) =>
      (record.kind === 'text' && !record.parent) || record.kind === 'notice' || record.kind === 'user';
   let answerFrom = work.length;
   if (folds) while (answerFrom > 0 && isAnswer(work[answerFrom - 1])) answerFrom -= 1;
   // Orchestration cards never fold away: they say who started or answered whom.
   // VI: Thẻ điều phối không bao giờ bị gấp: chúng cho biết ai đã mở hay trả lời ai.
   // Neither does what the person said meanwhile. VI: Lời người dùng nói trong lúc đó cũng vậy.
   const stays = ({ kind }: ChatRecord) => kind === 'orchestration' || kind === 'note' || kind === 'user';
   const before = folds ? work.slice(0, answerFrom) : [];
   const cards = before.filter(stays);
   const folded = before.filter((record) => !stays(record));
   const shown = folds ? work.slice(answerFrom) : work;
   const workedFor = (
      <button
         type="button"
         disabled={!folded.length}
         onClick={() => setOpen(!open)}
         className={cn(
            'flex w-full items-center gap-1 border-b border-border pb-2 text-left text-[13px] text-muted-foreground'
         )}
      >
         {cut ? 'Interrupted after' : failed !== undefined || end?.isError ? 'Failed after' : 'Worked for'} {took(ms ?? 0)}
         {!folded.length ? null : open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
      </button>
   );
   return (
      <div
         data-turn
         // Turns out of view are not laid out or painted. One with a box open is, since the box may reach past the turn.
         // VI: Lượt ngoài khung nhìn không được xếp chỗ hay vẽ. Lượt có hộp đang mở thì có, vì hộp có thể vượt ra ngoài lượt.
         className={cn(
            'flex flex-col gap-3.5',
            !newest && '[contain-intrinsic-size:auto_300px] [content-visibility:auto] [overflow-clip-margin:24px] has-[[aria-expanded=true]]:[content-visibility:visible]'
         )}
      >
         {user && <Said user={user} />}
         {!!cards.length && <Work records={cards} root={root} denied={denied} />}
         {folds && (!!folded.length || cut || failed !== undefined || end?.isError) && workedFor}
         {open && <Work records={folded} root={root} denied={denied} />}
         <Work records={shown} root={root} live={!folds} fresh={newest && seen.current} denied={denied} />
         {over && newest && (cut || failed !== undefined || end?.isError) && workedFor}
         {/* Not twice, when the agent said the reason itself. VI: Không hiện hai lần khi chính agent đã nói lý do. */}
         {end?.isError && end.error && !end.stopped && !all.some((record) => record.kind === 'text' && record.text.trim() === end.error!.trim()) && (
            <div className="text-[13px] text-muted-foreground">{detailIn(say, end.error)}</div>
         )}
         {over && <TurnChanges records={all} root={root} />}
         {end && (!end.isError || end.use) && <TurnActions turn={turn} chatId={chatId} />}
      </div>
   );
}

// A colleague's message that went with it (DTD-2422). VI: Tin của đồng nghiệp đi cùng (DTD-2422).
function GivenQuote({ who, at, content }: { who: string; at: string; content: string }) {
   const say = useSay();
   return (
      <details data-sent-given className="mb-1.5 border-l-2 border-hot/55 pl-[9px] text-[12.5px] leading-[18px] whitespace-normal text-muted-foreground">
         <summary className="cursor-pointer list-none"><b className="font-medium text-foreground">{say({ vi: `Tin của ${who}`, en: `From ${who}` })}</b> · {at}<span className="block max-w-[420px] truncate">{content.slice(0, 200)}</span></summary>
         <pre className="m-0 mt-1 max-h-72 overflow-auto font-mono text-xs wrap-anywhere whitespace-pre-wrap">{content}</pre>
      </details>
   );
}
// What the person sent. VI: Những gì người dùng đã gửi.
function Said({ user }: { user: NonNullable<Turn['user']> }) {
   const sent = user.text ? splitNotes(user.text) : undefined;
   const given = splitGiven(sent?.words ?? user.text);
   return (
      <div data-said={user.id} className="flex max-w-[80%] flex-col items-end gap-1.5 self-end">
         {!!user.attachments?.length && (
            <div className="flex flex-wrap justify-end gap-1.5" data-sent-attachments>
               {user.attachments.map((file) => (
                  <AttachmentChip key={file.path} file={file} />
               ))}
            </div>
         )}
         {!!user.text && (
            <div className="rounded-[14px] bg-foreground/8 px-[13px] py-[7px] whitespace-pre-wrap select-text">
               {given && <GivenQuote {...given} />}
               {given?.words ?? sent?.words ?? user.text}
               {sent && <SentNotes {...sent} />}
            </div>
         )}
      </div>
   );
}

// How the cards of a turn are shown; see ToolCard. VI: Thẻ của một lượt hiện thế nào; xem ToolCard.
type Shown = { root?: string; fresh?: boolean; denied?: Set<string> };

// While a turn runs each step is a card of its own; a finished one folds its runs of steps.
// VI: Khi lượt đang chạy, mỗi bước là một thẻ riêng; lượt đã xong thì gấp các chuỗi bước.
export function Work({ records, live, ...shown }: { records: ChatRecord[]; live?: boolean } & Shown) {
   const items = groupWork(records).flatMap((item): WorkItem[] => (live && item.kind === 'steps' ? item.records.map((record) => ({ kind: 'one', record })) : [item]));
   const starts = useRef(new Set<string>());
   const pieces = (some: WorkItem[], fresh = shown.fresh) =>
      some.map((item) => <WorkPiece key={keyOf(item)} item={item} {...shown} fresh={fresh} />);
   if (!live) return <>{pieces(items)}</>;
   // A part goes on starting where it once did: when the oldest steps leave a very long turn (chat-feed.ts), the others stay as they are drawn,
   // and the reader's place with them.
   // VI: Cụm luôn bắt đầu ở chỗ nó đã bắt đầu: khi các bước cũ nhất rời một lượt rất dài (chat-feed.ts), các bước khác vẫn nguyên như đã vẽ, và
   // VI: chỗ đang đọc cũng vậy.
   const parts: WorkItem[][] = [];
   for (const item of items) {
      if (!parts.length || parts.at(-1)!.length === PART || starts.current.has(keyOf(item))) {
         starts.current.add(keyOf(item));
         parts.push([]);
      }
      parts.at(-1)!.push(item);
   }
   return (
      <>
         {parts.map((some, at) => (
            // The marks beside the scrollbar measure what the person said, so that stays on the page. A request that waits is not in the
            // turn at all: it stands over the box. VI: Các vạch cạnh thanh cuộn đo lời người dùng nói, nên lời đó ở lại trang. Yêu cầu
            // VI: đang chờ trả lời thì không nằm trong lượt: nó đứng trên ô nhập.
            <Part key={keyOf(some[0])} count={some.length} close={isCard(parts[at - 1]?.at(-1)) && isCard(some[0])} stays={at >= parts.length - 2 || some.some((item) => item.kind === 'one' && item.record.kind === 'user')}>
               {(back) => pieces(some, shown.fresh && !back)}
            </Part>
         ))}
      </>
   );
}

const keyOf = (item: WorkItem) => (item.kind === 'one' ? `${item.record.kind}:${item.record.id}` : `${item.kind}:${item.records[0].id}`);
const isCard = (item?: WorkItem) => item?.kind === 'one' && item.record.kind === 'tool' && !item.record.parent;
// The open turn can run for hours, and thousands of steps on the page took the window's memory and a whole processor core (DTD-2361).
// So its work is cut in parts, and one far from view leaves an empty space of its own height until it comes near. A part stays when it
// is one of the last two, which hold more than the tallest tile shows, or while something in it is in use: words picked, the focus,
// anything the person has pressed. Find needs every word on the page, and so does a screen reader, which reads past what is in view.
// VI: Lượt đang mở có thể chạy hàng giờ, và hàng nghìn bước trên trang từng chiếm bộ nhớ của cửa sổ cùng trọn một nhân CPU (DTD-2361).
// VI: Vì vậy phần việc của nó được cắt thành cụm, và cụm ở xa khung nhìn để lại khoảng trống đúng chiều cao cho tới khi lại gần. Cụm được
// VI: giữ khi là một trong hai cụm cuối, vốn dài hơn phần mà ô cao nhất hiện được, hoặc khi có thứ trong đó đang dùng: chữ đang chọn, focus,
// VI: bất kỳ gì người dùng đã bấm. Tìm cần mọi chữ có trên trang, và trình đọc màn hình cũng vậy vì nó đọc cả phần ngoài khung nhìn.
const PART = 40;
// How far from view a part comes back, in pixels. VI: Cụm hiện lại khi còn cách khung nhìn bao xa, tính bằng pixel.
const NEAR = 1500;
// A step's height with the space under it, for a part that came while the chat was out of sight and has no height yet.
// VI: Chiều cao một bước cùng khoảng trống bên dưới, cho cụm xuất hiện khi chat không hiện và chưa có chiều cao.
const STEP = 46;
// `close`: a card follows a card, as `.chat-card + .chat-card` in styles.css has it. VI: `close`: thẻ nối tiếp thẻ, như `.chat-card + .chat-card` trong styles.css.
function Part({ count, close, stays, children }: { count: number; close: boolean; stays: boolean; children: (back: boolean) => ReactNode }) {
   const box = useRef<HTMLDivElement>(null);
   const [away, setAway] = useState<number>();
   const pressed = useRef(false);
   const measured = useRef(false);
   const whole = useApp((state) => !!state.reader || (!!state.finding && box.current?.closest<HTMLElement>('[data-pane]')?.dataset.pane === state.finding.tabId));
   const gone = away !== undefined && !stays && !whole;
   // What comes back does not slide in again. VI: Thứ hiện lại thì không trượt vào lần nữa.
   const back = useRef(false);
   if (gone) back.current = true;
   useEffect(() => {
      if (stays) return;
      const one = box.current!;
      const root = one.closest<HTMLElement>('[data-find]')!;
      const near = new IntersectionObserver((looks) => {
         // Looks can come together: the last is how it is now. VI: Các lần xét có thể tới cùng lúc: lần cuối là tình trạng hiện giờ.
         const { isIntersecting } = looks.at(-1)!;
         // As laid out: the look's own rectangle is of the tile as it is drawn, which grows from a small chip when it leaves the shelf. No number while
         // out of sight. VI: Theo bố cục: khung của lần xét là theo ô đang được vẽ, mà ô thì lớn dần từ một thẻ nhỏ khi rời khay. Lúc khuất thì không ra số.
         const height = parseFloat(getComputedStyle(one).height) || 0;
         measured.current ||= height > 0;
         if (isIntersecting) return setAway(undefined);
         if (pressed.current || one.contains(document.activeElement) || picked(one)) return;
         if (height) setAway(height);
         else if (!measured.current && !root.clientHeight) setAway(count * STEP);
      }, { root, rootMargin: `${NEAR}px 0px` });
      near.observe(one);
      // Shown again after it was out of sight, it is looked at again. VI: Hiện lại sau khi khuất thì được xét lại.
      const again = () => (near.unobserve(one), near.observe(one));
      const shown = new ResizeObserver(again);
      shown.observe(root);
      let held = false;
      const select = () => {
         const was = held;
         held = picked(one);
         if (held) setAway(undefined);
         else if (was) again();
      };
      document.addEventListener('selectionchange', select);
      return () => {
         near.disconnect();
         shown.disconnect();
         document.removeEventListener('selectionchange', select);
      };
   }, [stays]);
   return (
      <div ref={box} data-part={gone ? 'away' : 'here'} style={gone ? { height: away } : undefined} className={cn('flex flex-col gap-3.5', close && 'mt-[-5px]')} onClickCapture={() => void (pressed.current = true)}>
         {!gone && children(back.current)}
      </div>
   );
}
const picked = (one: Element) => {
   const now = getSelection();
   return !!now && !now.isCollapsed && now.containsNode(one, true);
};

function OneRecord({ record, ...shown }: { record: ChatRecord } & Shown) {
   return (
      <Nested nested={'parent' in record && !!record.parent}>
         <Item record={record} {...shown} />
      </Nested>
   );
}

// Folded runs: "Ran 4 commands · 1 failed", and "3 updates". VI: Các chuỗi được gấp: "Ran 4 commands · 1 failed", và "3 updates".
function WorkPiece({ item, ...how }: { item: WorkItem } & Shown) {
   const [open, setOpen] = useState<boolean | undefined>();
   if (item.kind === 'one') return <OneRecord record={item.record} {...how} />;
   if (item.kind === 'steps') {
      const { label, failed, running } = stepsSummary(item.records);
      const shown = open ?? false;
      const now = running && running.input ? describeTool(running.name, running.input, how.root) : undefined;
      return (
         <div className={cn('flex flex-col gap-1.5', shown && 'rounded-lg border border-border px-2.5 py-2')} data-steps>
            <button
               type="button"
               onClick={() => setOpen(!shown)}
               className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-left text-[13px] text-muted-foreground"
            >
               {running ? (
                  <Running className="size-[15px] text-agent-working" />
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
                     <OneRecord key={`${record.kind}:${record.id}`} record={record} {...how} />
                  ))}
               </div>
            )}
         </div>
      );
   }
   const shown = open ?? false;
   const last = item.records[item.records.length - 1];
   const lastText = last.kind === 'orchestration' ? `${last.event === 'started' ? 'Started' : last.event === 'task' ? 'Task for' : 'Update from'} ${last.worker}` : last.kind === 'note' ? last.text : '';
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
                  <OneRecord key={`${record.kind}:${record.id}`} record={record} {...how} />
               ))}
            </div>
         )}
      </div>
   );
}

// Under a finished answer: Copy and when it was said, then what the turn used; a stopped or failed turn keeps the last two.
// VI: Dưới câu trả lời đã xong: Copy và giờ nói, rồi lượt đã dùng bao nhiêu; lượt bị dừng hoặc lỗi giữ hai mục sau.
function TurnActions({ turn, chatId }: { turn: Turn; chatId: string }) {
   const say = useSay();
   const canShare = useCanShare();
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
         {canShare && answer && !turn.end.isError && (
            <IconButton label={say({ vi: 'Gửi cho đồng nghiệp…', en: 'Send to a colleague…' })} className="size-6 [&_svg]:size-3.5" onClick={() => {
               const tab = Object.values(useApp.getState().tabsByWorktree).flat().find((one) => one.chatId === chatId);
               if (tab) shareChat(tab, { turn: turn.end!.id });
            }}>
               <Share2 />
            </IconButton>
         )}
         <span>{new Date(turn.end.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
         <TurnUse end={turn.end} chatId={chatId} />
      </div>
   );
}

// What a subagent did sits indented under the agent that started it. VI: Việc của subagent thụt vào trong.
const Nested = ({ nested, children }: { nested: boolean; children: ReactNode }) =>
   nested ? <div className="border-l border-border pl-3">{children}</div> : <>{children}</>;

function Item({ record, root, fresh, denied }: { record: ChatRecord } & Shown) {
   const [open, setOpen] = useState(false);
   switch (record.kind) {
      case 'user':
         return <Said user={record} />;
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
         return <ToolCard tool={record} root={root} fresh={fresh} denied={denied?.has(record.id)} />;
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
                  {record.toolName === 'ExitPlanMode' ? 'the plan' : `${allowed ? verb : (DOING[verb] ?? verb)} ${target}`.trim()}
               </span>
               {record.answer && <span className="truncate italic">“{record.answer}”</span>}
            </div>
         );
      }
      case 'orchestration':
         return <OrchestrationCard record={record} />;
      case 'note':
         if (record.moved) return <MovedLine record={record} />;
         return (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground" data-note={record.event}>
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
function startedWith({ agent, model: id, effort, from }: Extract<ChatRecord, { kind: 'orchestration' }>, say: ReturnType<typeof useSay>, models: ChatModel[], runs?: string) {
   const known = id === 'default' && runs ? runs : id;
   const label = models.find(({ value }) => value === known)?.label.replace(/^Default · /, '');
   const model = known !== 'default' ? (label ?? known) : label && label !== 'Default' ? label : say({ vi: `model mặc định của ${AGENT_NAMES[agent] ?? agent}`, en: `${AGENT_NAMES[agent] ?? agent}’s default model` });
   const source = from && !(id === 'default' && from.model === 'default') && say(RUN_SOURCES[from.model]);
   const own = from && from.effort !== from.model && say(RUN_SOURCES[from.effort]);
   return (own ? [model, source, effort, own] : [model, effort, source]).filter(Boolean).join(' · ');
}

// The orchestration cards: "Started worker" (opens the worker), "Update from worker" (its words
// shown) and "Task from coordinator" (the task, folded); "Message from" is on cards from before 0.42.0.
// VI: Thẻ điều phối: "Started worker" (mở worker), "Update from worker" (hiện lời của worker),
// VI: và "Task from coordinator" (task, gấp lại); "Message from" có trên thẻ từ trước 0.42.0.
function OrchestrationCard({ record }: { record: Extract<ChatRecord, { kind: 'orchestration' }> }) {
   const [open, setOpen] = useState(record.event === 'update');
   const say = useSay();
   const chat = useChats((chats) => (record.chatId ? chats[record.chatId]?.state : undefined));
   const offered = useOffered(record.agent, !chat && !!record.model);
   const label =
      record.mail
         ? 'Message from'
         : record.event === 'started'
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
         {/* In a narrow chat the title and the model have a line each: beside the label and a 12-hour time nothing is left for them.
             VI: Trong chat hẹp, tên và model mỗi thứ một dòng: cạnh nhãn và giờ kiểu 12 tiếng thì không còn chỗ cho chúng. */}
         <div className="flex items-center gap-2 text-[13px] @max-[440px]/tile:flex-wrap @max-[440px]/tile:gap-y-0.5">
            <AgentLogo agent={record.agent} />
            <span className="shrink-0 text-muted-foreground @max-[440px]/tile:flex-1 @max-[440px]/tile:truncate">{label}</span>
            <b className="min-w-0 truncate font-semibold @max-[440px]/tile:order-last @max-[440px]/tile:basis-full">{title}</b>
            {record.chatId && (
               <IconButton label={`Open ${record.worker}`} className="size-5" onClick={go}>
                  <ArrowUpRight />
               </IconButton>
            )}
            {(record.model || record.effort) && (
               <span className="min-w-0 truncate text-xs text-muted-foreground @max-[440px]/tile:order-last @max-[440px]/tile:basis-full" data-worker-model>
                  {startedWith(record, say, chat?.models ?? offered, chat?.runs)}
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
            <div className="text-[13px] break-words whitespace-pre-wrap select-text"><AsWritten parts={written(record.text)} /></div>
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

// "N workers running" above the box: the workers this chat started that are still at it, each with what
// it is doing now; one opens its chat. VI: "N workers running" phía trên ô nhập: các worker chat này đã mở và vẫn đang làm,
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
            <Running />
            {say({ vi: `${rows.length} worker đang chạy`, en: `${rows.length} ${rows.length === 1 ? 'worker' : 'workers'} running` })}
            {open ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
         </button>
         {open && (
            <div className="pop-in glass absolute bottom-9 z-20 flex w-[420px] max-w-[90%] flex-col gap-0.5 rounded-xl border border-border p-1.5">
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
               <Leave />
            </div>
         )}
      </div>
   );
}

// The chat's corner: Hand off to agent (the next message goes to another agent with the
// conversation so far), Continue in terminal, and the text size and width.
// VI: Góc của chat: Hand off to agent (tin nhắn kế tiếp tới agent khác, mang theo cuộc trò chuyện), Continue
// VI: in terminal, và cỡ chữ cùng độ rộng.
function ChatToolbar({ chatId, state, tab }: { chatId: string; state: ChatState; tab: Tab }) {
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
   const canShare = useCanShare();
   const shortcut = (keys: string) => <span className="ml-auto pl-3 text-2xs text-muted-foreground">{keys}</span>;
   return (
      <div className="z-10 flex items-center gap-0.5" data-chat-toolbar>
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
         <span className="tile-more flex items-center gap-0.5" data-open={menu === 'view' || menu === 'work' || undefined}>
         <span className="relative">
            <IconButton label="Workers" className="size-7" onClick={() => setMenu('work')}>
               <Network />
            </IconButton>
            <Popover open={menu === 'work'} onClose={() => setMenu(null)} className="top-8 right-0 w-60">
               <MenuItem onClick={() => (setMenu(null), startWorker(tab))}>
                  <Plus />
                  {say({ vi: 'Giao việc cho worker…', en: 'Give work to a worker…' })}
               </MenuItem>
               {tab.worktreeId !== DESK && (
                  <MenuItem onClick={() => (setMenu(null), giveTask({ place: tab.worktreeId, from: tab }))}>
                     <Workflow />
                     {say({ vi: 'Giao task cho quy trình…', en: 'Give a task to a flow…' })}
                  </MenuItem>
               )}
               <MenuItem hint={given || undefined} onClick={() => (setMenu(null), openWorkers(tab.worktreeId, tab))}>
                  <Network />
                  {say({ vi: 'Xem các worker của chat này', en: 'See this chat’s workers' })}
               </MenuItem>
            </Popover>
         </span>
         {canShare && <IconButton label={say({ vi: 'Gửi đoạn chat này cho đồng nghiệp…', en: 'Send part of this chat to a colleague…' })} className="size-7" onClick={() => shareChat(tab)}><Share2 /></IconButton>}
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
