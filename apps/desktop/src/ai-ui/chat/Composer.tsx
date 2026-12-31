// The message box: Enter sends and Shift+Enter starts a new line; `/` offers the agent's commands
// and `@` the worktree's files. Below it: the permission mode (with Plan), the model and effort, and Send,
// which becomes Stop while the agent works. A message sent while it works is queued.
// VI: Ô nhập: Enter để gửi, Shift+Enter xuống dòng; `/` gợi ý lệnh của agent và `@` gợi ý file
// VI: trong worktree. Bên dưới: chế độ quyền (kèm Plan), model và effort, và nút Gửi, thành Stop khi agent
// VI: đang làm. Tin nhắn gửi lúc agent đang làm được xếp hàng.
import {
   ArrowUp,
   Check,
   ChevronDown,
   FileCheck,
   Folder,
   ListChecks,
   Shield,
   ShieldQuestion,
   Sparkles,
   Square,
   SquareKanban,
   type LucideIcon,
   Paperclip,
   X,
} from 'lucide-react';
import { agentsOf } from '../../ai/agent-settings';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AttachmentChip, NoteNumber, useAttached } from './Attachment';
import { isCustom } from '../../ai/custom-agent';
import { defaultLabel, DESK, type AgentId, type ChatAttachment, type ChatModel, type ChatPermissionMode, type ChatState, type Tab } from '../../ai/types';
import { api } from '../api';
import { labelOf } from '../branch-label';
import { setFilter } from '../list-filter';
import { showInPlaceOf } from '../tile-actions';
import { branchName, prepared, Start, StartHint, useOwn } from './Start';
import { folders } from '../Blocks';
import { addToBox, AGENT_NAMES, agentWord, boxes, closeTab, draftFiles, drafts, isGit, joined, newChatTab, refresh, selectWorktree, showFailure, showProblem, useApp, useSay, withFiles, worktreeById, isOff } from '../store';
import { givenText, withGiven } from '../../ai/given';
import { MOST_NOTES, withNotes } from '../../ai/page-notes';
import { setNotes, useNotes } from '../browser';
import { useGiven } from '../people';
import { Face } from '../PeopleFace';
import { pickTask, usePicked, waitFor } from '../task-hands';
import { AgentLogo, cn, countOf, Leave, MenuItem, MenuLabel, Popover } from '../ui';
import { shown } from '../UsageBar';
import { SantaHat } from '@flowie/themes/seasonal';
import { FrostDecoration, frostStyle, useFrost, useThemeEffects } from '../effects';

export const MODES: Record<
   ChatPermissionMode,
   { icon: LucideIcon; label: string; vi: string; en: string; tone?: string }
> = {
   default: {
      icon: ShieldQuestion,
      label: 'Ask for approval',
      vi: 'Hỏi trước khi sửa file và chạy lệnh',
      en: 'Asks before editing files and running commands',
   },
   acceptEdits: {
      icon: FileCheck,
      label: 'Accept edits',
      vi: 'Tự cho sửa file; lệnh khác vẫn hỏi',
      en: 'Edits files freely; still asks for other commands',
   },
   // Claude Code's own Auto mode: its classifier approves safe actions and blocks or asks about risky ones.
   // VI: Chế độ Auto của chính Claude Code: bộ phân loại của nó tự duyệt thao tác an toàn, chặn hoặc hỏi thao tác rủi ro.
   auto: {
      icon: Sparkles,
      label: 'Auto',
      vi: 'Tự duyệt lệnh an toàn; chặn hoặc hỏi lệnh rủi ro',
      en: 'Approves safe actions itself; blocks or asks about risky ones',
   },
   bypassPermissions: {
      icon: Shield,
      label: 'Full access',
      // Spells out the risk, since a task's text can steer an agent that never asks.
      // VI: Nói rõ rủi ro, vì nội dung task có thể điều khiển một agent không bao giờ hỏi.
      vi: 'Không bao giờ hỏi: agent tự chạy mọi lệnh và sửa mọi file, kể cả khi nội dung task bảo làm vậy. Chỉ dùng với task bạn tin',
      en: 'Never asks: the agent runs any command and changes any file, even when a task’s text tells it to. Use only for tasks you trust',
      tone: 'text-amber-500',
   },
   plan: {
      icon: ListChecks,
      label: 'Plan mode',
      vi: 'Lên kế hoạch trước, chưa sửa gì',
      en: 'Plans first and changes nothing yet',
      tone: 'text-unread',
   },
};

// Codex names the same modes after its sandbox. VI: Codex gọi các chế độ này theo sandbox của nó.
const CODEX_MODES: Partial<typeof MODES> = {
   default: {
      ...MODES.default,
      vi: 'Chỉ đọc; hỏi trước khi sửa file hay chạy lệnh',
      en: 'Reads only; asks before editing files or running commands',
   },
   acceptEdits: {
      ...MODES.acceptEdits,
      label: 'Auto',
      vi: 'Tự làm trong worktree; hỏi khi cần ra ngoài',
      en: 'Works freely in the worktree; asks to go outside it',
   },
};
// An added agent decides itself when to ask; Flowie answers for the person as the mode says (chat-acp.ts).
// VI: Agent tự thêm tự quyết khi nào hỏi; Flowie trả lời thay người dùng theo chế độ (chat-acp.ts).
const CUSTOM_MODES: Partial<typeof MODES> = {
   default: { ...MODES.default, vi: 'Hiện mọi yêu cầu xin quyền của agent', en: 'Shows every request the agent makes' },
   acceptEdits: {
      ...MODES.acceptEdits,
      vi: 'Tự cho phép sửa file trong worktree; vẫn hỏi các việc khác',
      en: 'Allows file edits in the worktree; still asks for the rest',
   },
};
export const modesOf = (agent: AgentId) =>
   agent === 'codex' ? { ...MODES, ...CODEX_MODES } : isCustom(agent) ? { ...MODES, ...CUSTOM_MODES } : MODES;

const EFFORT_LABELS: Record<string, string> = { medium: 'Med', xhigh: 'XHigh' };
export const effortLabel = (effort: string) =>
   EFFORT_LABELS[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1);
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

// The word being typed at the caret when it starts with `/` (at the start) or `@`.
// VI: Từ đang gõ tại con trỏ khi nó bắt đầu bằng `/` (ở đầu) hoặc `@`.
function tokenAt(text: string, caret: number) {
   const before = text.slice(0, caret);
   const match = /(^|\s)([/@])([^\s]*)$/.exec(before);
   if (!match) return undefined;
   const [, , sign, word] = match;
   if (sign === '/' && before.trim() !== `/${word}`) return undefined;
   return { sign, word, start: caret - word.length - 1 };
}

// How long until Claude reads this chat anew (Settings › Agents). VI: Còn bao lâu nữa Claude phải đọc lại chat này từ đầu (Settings › Agent).
function CacheTimer({ until: at }: { until: number }) {
   const say = useSay();
   const [now, setNow] = useState(Date.now());
   useEffect(() => {
      const timer = setInterval(() => setNow(Date.now()), 15_000);
      return () => clearInterval(timer);
   }, []);
   const left = Math.ceil((at - Math.max(now, Date.now())) / 60_000);
   return (
      <span
         data-cache-timer
         className="text-2xs text-muted-foreground @max-[380px]/tile:hidden"
         title={say({
            vi: 'Gửi tin trước lúc này thì Claude dùng lại phần đã đọc; sau đó phải đọc lại cả cuộc trò chuyện, tốn nhiều token hơn.',
            en: 'A message sent before then reuses what Claude has read; later it reads the whole conversation again, which costs more tokens.',
         })}
      >
         {left > 0 ? `cache ${left}m` : say({ vi: 'cache đã hết', en: 'cache ended' })}
      </span>
   );
}

// `folded`: one line, for a tile out of the front; what is typed stays. VI: `folded`: một dòng, cho ô không ở phía trước; chữ đang gõ vẫn còn.
// `opening`: nothing is said yet, so the folder can still change. VI: `opening`: chưa nói gì, nên còn đổi được thư mục.
export function Composer({ chatId, state, tab, folded = false, opening = false, front = false }: { chatId: string; state: ChatState; tab: Tab; folded?: boolean; opening?: boolean; front?: boolean }) {
   const say = useSay();
   const frost = useFrost();
   const hat = useThemeEffects().seasonal?.hat;
   const [text, setText] = useState(() => drafts.get(chatId) ?? '');
   // What is typed stays when the box is drawn again elsewhere, as when its folder changes. VI: Chữ đang gõ còn nguyên khi ô nhập được vẽ lại ở nơi khác, như khi đổi thư mục.
   useEffect(() => void (text ? drafts.set(chatId, text) : drafts.delete(chatId)), [chatId, text]);
   // Lines picked in a file or diff tab join what is typed, and the box is ready for the question about them.
   // VI: Các dòng chọn trong tab file hoặc diff được thêm vào phần đang gõ, và ô nhập sẵn sàng cho câu hỏi về chúng.
   useEffect(() => {
      boxes.set(chatId, (added, files, kept, instead) => {
         if (files) void adding.current?.(files);
         if (kept?.length) setAttached((since) => [...since, ...kept.map((file) => ({ file, preview: '' }))]);
         setText((typed) => joined(typed, added, instead));
         requestAnimationFrame(() => {
            const area = box.current;
            if (!area) return;
            area.focus();
            area.setSelectionRange(area.value.length, area.value.length);
            area.scrollTop = area.scrollHeight;
            setCaret(area.value.length);
         });
      });
      return () => void boxes.delete(chatId);
   }, [chatId]);
   // A chat just opened in front takes the keys that nothing else has. VI: Chat vừa mở ở phía trước nhận bàn phím khi chưa thứ gì giữ nó.
   useEffect(() => {
      if (opening && front && (!document.activeElement || document.activeElement === document.body)) box.current?.focus({ preventScroll: true });
   }, [opening, front]);
   const { attached, attach, setAttached } = useAttached(chatId);
   const adding = useRef<typeof attach>(undefined);
   adding.current = attach;
   useEffect(() => {
      const files = draftFiles.get(chatId);
      draftFiles.delete(chatId);
      if (files) void attach(files);
   }, [chatId]);
   const notes = useNotes(chatId);
   const given = useGiven((all) => all[chatId]);
   const vietnamese = useApp((app) => app.lang === 'vi');
   const holds = !!(attached.length || notes.length || given);
   useEffect(() => void (holds ? withFiles.add(chatId) : withFiles.delete(chatId)), [chatId, holds]);
   const task = usePicked((picked) => picked[chatId]);
   const picker = useRef<HTMLInputElement>(null);
   const [caret, setCaret] = useState(0);
   const [menu, setMenu] = useState<'mode' | 'model' | 'folder' | null>(null);
   const [pick, setPick] = useState(0);
   const [files, setFiles] = useState<string[]>();
   const box = useRef<HTMLTextAreaElement>(null);
   const working = state.status !== 'idle' && state.status !== 'failed';
   const settings = useApp((app) => app.settings);
   const token = tokenAt(text, caret);

   useEffect(() => {
      if (token?.sign === '@' && !files) {
         api.files.list(state.worktreeId).then(setFiles, () => setFiles([]));
      }
   }, [token?.sign, files, state.worktreeId]);

   const suggestions = useMemo((): { label: string; insert: string }[] => {
      if (!token) return [];
      const word = token.word.toLowerCase();
      if (token.sign === '/') {
         return state.commands
            .filter((command) => command.toLowerCase().includes(word))
            .slice(0, 12)
            .map((command) => ({ label: `/${command}`, insert: `/${command} ` }));
      }
      return (files ?? [])
         .filter((file) => file.toLowerCase().includes(word))
         .slice(0, 12)
         .map((file) => ({ label: file, insert: `@${file} ` }));
   }, [token?.sign, token?.word, state.commands, files]);

   useEffect(() => setPick(0), [token?.sign, token?.word]);

   useEffect(() => {
      const area = box.current;
      if (!area) return;
      area.style.height = 'auto';
      area.style.height = folded ? '24px' : `${Math.min(area.scrollHeight, 220)}px`;
   }, [text, folded]);

   const complete = ({ insert }: (typeof suggestions)[number]) => {
      if (!token) return;
      const next = text.slice(0, token.start) + insert + text.slice(caret);
      const at = token.start + insert.length;
      // Drawn and placed at once: moved a frame later, the caret would jump back under the next letters typed.
      // VI: Vẽ và đặt con trỏ ngay: nếu dời sang khung hình sau, con trỏ nhảy ngược khi người dùng đã gõ tiếp.
      flushSync(() => {
         setText(next);
         setCaret(at);
      });
      box.current?.setSelectionRange(at, at);
   };

   const label = useApp((app) => labelOf(app.listings, tab.worktreeId));
   const git = opening && isGit(tab.worktreeId) && !!label && !label.gone;
   const own = useOwn((all) => !!all[chatId]) && git;
   const [starting, setStarting] = useState(false);
   const [reading, setReading] = useState(false);

   // `now`: into the turn that runs; an agent that cannot take it then finds it in its queue (chat.ts).
   // VI: `now`: vào thẳng lượt đang chạy; agent không nhận được lúc đó thì tin nằm trong hàng đợi của nó (chat.ts).
   const send = (now = false) => {
      const message = text.trim();
      if (starting || (!message && !attached.length && !notes.length && !given)) return;
      // In its terminal Claude Code answers these with a picker; here the picker is the model menu, and nothing is sent.
      // VI: Trong terminal, Claude Code trả lời các lệnh này bằng bảng chọn; ở đây bảng chọn là menu model, và không gửi gì.
      const asked = /^\/(?:model|effort)$|^\/model (\S+)$/.exec(message);
      const named = asked?.[1] && models.find(({ value }) => value === asked[1]);
      if (asked && (!asked[1] || named) && !attached.length && !notes.length && !given) {
         setText('');
         setCaret(0);
         return named ? configure({ model: named.value }) : setMenu('model');
      }
      const files = [...attached.map(({ file }) => file), ...notes.flatMap(({ file }) => file ?? [])];
      if (files.length > MOST_NOTES) return showFailure({ vi: `Tối đa ${MOST_NOTES} file mỗi tin nhắn, tính cả ảnh của ghi chú.`, en: `At most ${MOST_NOTES} files a message, the pictures of notes included.` });
      if (own) return void sendOwn(message, files);
      setText('');
      setCaret(0);
      setAttached([]);
      setNotes(chatId, []);
      useGiven.setState({ [chatId]: undefined });
      usePicked.setState({ [chatId]: undefined });
      api.chat.send(chatId, withNotes(withGiven(message, given, vietnamese), notes), files, now, task?.identifier).catch((cause) => {
         // Not sent, as when the daemon has just died: the words and files go back in the box.
         // VI: Chưa gửi được, như khi daemon vừa chết: chữ và file trở lại ô nhập.
         showProblem(cause);
         setAttached((since) => [...attached, ...since]);
         setNotes(chatId, notes);
         if (given && !useGiven.getState()[chatId]) useGiven.setState({ [chatId]: given });
         if (task && !usePicked.getState()[chatId]) usePicked.setState({ [chatId]: task });
         if (message) addToBox(chatId, message);
      });
   };

   const pickModel = (agent: AgentId, model: string) => configure(agent !== state.agent || state.switchTo ? { agent, model } : { model });

   const configure = (change: Parameters<typeof api.chat.configure>[1]) => {
      setMenu(null);
      api.chat.configure(chatId, change).catch(showProblem);
   };

   // A chat works in one folder for good, so an unsaid one makes way for its twin there: same words, model and permission.
   // VI: Một chat chỉ làm trong một thư mục, nên chat chưa nói gì nhường chỗ cho bản y hệt ở thư mục kia: cùng chữ, model và quyền.
   const moveTo = (place: string) => {
      setMenu(null);
      if (place === tab.worktreeId) return;
      const { agent, model, effort, permissionMode } = state;
      selectWorktree(place);
      const twin = newChatTab(place, { agent, draft: text });
      const there = twin.chatId!;
      if (task) pickTask(task, twin);
      if (own) useOwn.setState({ [there]: true });
      useGiven.setState({ [there]: given, [chatId]: undefined });
      usePicked.setState({ [chatId]: undefined });
      void api.chat.open(there, place, agent).then(() => api.chat.configure(there, { model, effort, permissionMode })).catch(showProblem);
      closeTab(tab, false);
   };

   // Nothing is sent before the branch is there and set up; if either fails the words stay in a box, here or in the chat on that branch.
   // VI: Chưa gửi gì trước khi nhánh có và được chuẩn bị xong; hỏng ở đâu thì chữ vẫn nằm trong ô nhập, ở đây hoặc ở chat trên nhánh đó.
   const sendOwn = async (message: string, sent: ChatAttachment[]) => {
      setStarting(true);
      let twin: Tab | undefined;
      try {
         const made = await api.worktrees.create({ repoId: tab.worktreeId.split('::')[0]!, name: branchName(message, task), fresh: true });
         await refresh();
         if (made.behind) showFailure({ vi: `Không lấy được ${made.behind} mới nhất từ máy chủ git, nên nhánh bắt đầu từ bản máy này đang có.`, en: `The newest ${made.behind} could not be fetched, so the branch starts at what this computer has.` });
         const ready = await prepared(made.id);
         // Closed meanwhile, so nothing is wanted any more; the branch is there and empty. VI: Đã bị đóng trong lúc đó nên không cần gửi nữa; nhánh vẫn còn đó và trống.
         if (!Object.values(useApp.getState().tabsByWorktree).flat().some(({ id }) => id === tab.id)) return;
         const { agent, model, effort, permissionMode } = state;
         twin = newChatTab(made.id, { agent, behind: true });
         const there = twin.chatId!;
         showInPlaceOf(twin, tab.id, tab);
         setFilter('', [twin.id]);
         await api.chat.open(there, made.id, agent);
         await api.chat.configure(there, { model, effort, permissionMode });
         if (!ready) throw undefined;
         await api.chat.send(there, withNotes(withGiven(message, given, vietnamese), notes), sent, false, task?.identifier);
      } catch (cause) {
         if (cause) showProblem(cause);
         if (!twin) return setStarting(false);
         const there = twin.chatId!;
         setNotes(there, notes);
         useGiven.setState({ [there]: given });
         if (task) pickTask(task, twin);
         void waitFor(() => boxes.get(there)).then((box) => (box ? box(message, undefined, attached.map(({ file }) => file)) : addToBox(there, message)));
      }
      usePicked.setState({ [chatId]: undefined });
      useOwn.setState({ [chatId]: undefined });
      useGiven.setState({ [chatId]: undefined });
      setNotes(chatId, []);
      closeTab(tab, false);
   };

   // Claude Code's guess at the next message, taken with Tab as in its terminal.
   // VI: Tin nhắn tiếp theo mà Claude Code đoán, nhận bằng Tab như trong terminal của nó.
   const guess = !text && !attached.length && !notes.length && !given && !state.switchTo ? state.suggestion : undefined;

   // The agent the next message goes to, and its models. VI: Agent nhận tin nhắn kế tiếp, và model của nó.
   const next = state.switchTo ?? state.agent;
   const modes = modesOf(next);
   const mode = modes[state.permissionMode];
   const ModeIcon = mode.icon;
   const models: ChatModel[] =
      next === state.agent
         ? state.models
         : (state.others.find(({ agent }) => agent === next)?.models ?? []);
   const picked = models.find(({ value }) => value === state.model);
   // While "Default" is picked, the agent's own word on what runs wins over the list's. VI: Khi chọn "Default", lời của chính agent về model đang chạy được ưu tiên hơn danh sách.
   const runs = !state.switchTo && state.model === 'default' && state.agent !== 'claude' && state.runs;
   const running = runs ? defaultLabel(models.find(({ value }) => value === runs)?.label ?? runs) : undefined;
   const modelLabel = running ?? picked?.label ?? state.model;
   const efforts = picked?.efforts ?? models[0]?.efforts ?? (isCustom(next) ? [] : CLAUDE_EFFORTS);
   const sections = [{ agent: state.agent, models: state.models }, ...state.others.filter(({ agent }) => agent === next || !isOff({ settings }, agent))];


   return (
      <div className={cn("mx-auto mb-2.5 w-[calc(100%-20px)] max-w-[var(--chat-width)]", hat && "pt-8")}>
      <div
         className={cn('composer relative rounded-xl border border-border px-3 pt-2.5 pb-2', folded && 'composer-folded', frost ? 'composer-frost' : 'bg-foreground/3')}
         data-composer-frost={frost ? true : undefined}
         data-folded={folded || undefined}
         style={frostStyle(frost)}
      >
         {hat && <SantaHat className="absolute end-3 bottom-full" />}
         {frost && <FrostDecoration frost={frost} />}
         {state.switchTo && (
            <div className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
               <AgentLogo agent={state.switchTo} className="size-[13px]" />
               <span>
                  {say({
                     vi: `Chuyển sang ${AGENT_NAMES[state.switchTo]} từ tin nhắn tiếp theo`,
                     en: `Switches to ${AGENT_NAMES[state.switchTo]} for your next message`,
                  })}
               </span>
               <button
                  type="button"
                  onClick={() => configure({ agent: state.agent })}
                  className="ml-auto rounded px-1.5 hover:bg-foreground/6 hover:text-foreground"
               >
                  {say({ vi: 'Giữ nguyên', en: 'Undo' })}
               </button>
            </div>
         )}
         {!!suggestions.length && (
            <div className="pop-in glass absolute right-0 bottom-full left-0 z-30 mb-1.5 max-h-64 overflow-auto rounded-lg border border-border p-1">
               {suggestions.map((one, at) => (
                  <button
                     key={one.label}
                     type="button"
                     ref={at === pick ? (node) => node?.scrollIntoView({ block: 'nearest' }) : undefined}
                     data-suggest={token?.sign === '@' ? 'file' : 'command'}
                     onMouseDown={(event) => {
                        event.preventDefault();
                        complete(one);
                     }}
                     className={cn('block w-full truncate rounded-md px-2 py-1 text-left font-mono text-[12px]', at === pick ? 'bg-foreground/10' : 'hover:bg-foreground/6')}
                  >
                     {one.label}
                  </button>
               ))}
               <Leave />
            </div>
         )}
         {task && (
            <div data-picked-task={task.identifier} className="pb-1.5 text-xs">
               <div className="flex items-center gap-2 rounded-lg bg-foreground/6 py-1 pr-1 pl-2">
                  <SquareKanban className="size-3.5 shrink-0 text-hot" />
                  <span className="min-w-0 flex-1 truncate" title={task.title}>{[task.identifier, task.title].filter(Boolean).join(' · ')}</span>
                  <button type="button" aria-label={say({ vi: `Bỏ task ${task.identifier} khỏi tin nhắn`, en: `Take task ${task.identifier} off this message` })} onClick={() => usePicked.setState({ [chatId]: undefined })} className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-foreground/10">
                     <X className="size-3" />
                  </button>
               </div>
               {task.warnings.map((one) => <p key={one.en} role="status" className="m-0 px-1 pt-1 text-agent-question">{say(one)}</p>)}
            </div>
         )}
         {given && (
            <div data-given className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-hot/10 py-1 pr-1 pl-2 text-[12.5px]">
               <Face name={given.who} size={20} />
               <span className="min-w-0 flex-1 truncate"><b className="font-medium">{say({ vi: `Tin của ${given.who}`, en: `From ${given.who}` })}</b> <span className="text-muted-foreground">· {given.brief}</span></span>
               <button type="button" aria-expanded={reading} onClick={() => setReading(!reading)} className="h-6 shrink-0 rounded-md px-1.5 text-xs hover:bg-foreground/8">{reading ? say({ vi: 'Thu gọn', en: 'Hide' }) : say({ vi: 'Xem nội dung sẽ gửi', en: 'See what will be sent' })}</button>
               <button type="button" aria-label={say({ vi: 'Bỏ tin này', en: 'Take this away' })} title={say({ vi: 'Bỏ tin này', en: 'Take this away' })} onClick={() => useGiven.setState({ [chatId]: undefined })} className="grid size-6 shrink-0 place-items-center rounded-md hover:bg-foreground/8"><X className="size-3.5" /></button>
               {reading && <pre className="m-0 max-h-[150px] basis-full overflow-auto font-mono text-xs leading-[18px] wrap-anywhere whitespace-pre-wrap select-text">{givenText(given, vietnamese)}</pre>}
               <span className="basis-full pb-0.5 text-xs leading-4 text-muted-foreground">{say({ vi: 'Do người khác viết, có thể chứa yêu cầu lạ. Agent chỉ nhận khi bạn bấm gửi.', en: 'Written by somebody else, and may ask for things you do not want. The agent gets it only when you press send.' })}</span>
            </div>
         )}
         {!!notes.length && (
            <div className="flex flex-col gap-1.5 pb-1.5" data-page-notes>
               <div className="flex flex-wrap gap-1.5">
                  {notes.map(({ id, note, what }, index) => (
                     <span key={id} title={what} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 text-xs">
                        <NoteNumber n={index + 1} />
                        <span className="truncate">{note}</span>
                        <button
                           type="button"
                           aria-label={say({ vi: `Bỏ ghi chú ${index + 1}`, en: `Remove note ${index + 1}` })}
                           onClick={() => setNotes(chatId, notes.filter((one) => one.id !== id))}
                           className="grid size-4 place-items-center rounded-full hover:bg-foreground/10"
                        >
                           <X className="size-3" />
                        </button>
                     </span>
                  ))}
               </div>
               <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">{say({ vi: 'Xem nội dung sẽ gửi', en: 'See what will be sent' })}</summary>
                  <div className="mt-1.5 flex max-h-52 flex-col gap-1.5 overflow-auto rounded-md bg-foreground/5 p-2">
                     <pre className="m-0 font-mono whitespace-pre-wrap select-text">{withNotes('', notes)}</pre>
                     <div className="flex flex-wrap gap-1.5">{notes.map(({ file }) => file && <AttachmentChip key={file.path} file={file} />)}</div>
                  </div>
               </details>
            </div>
         )}
         {!!attached.length && (
            <div className="flex flex-wrap gap-1.5 pb-1.5" data-attached>
               {attached.map(({ file, preview }, index) => (
                  <AttachmentChip
                     key={file.path}
                     file={file}
                     preview={preview}
                     onRemove={() => setAttached((before) => before.filter((_one, at) => at !== index))}
                  />
               ))}
            </div>
         )}
         <input
            ref={picker}
            type="file"
            multiple
            hidden
            data-attach-input
            onChange={(event) => {
               void attach([...(event.target.files ?? [])]);
               event.target.value = '';
            }}
         />
         <textarea
            ref={box}
            value={text}
            rows={2}
            readOnly={starting}
            data-chat-input
            // A pasted screenshot or file joins the message. VI: Ảnh chụp hay file được dán vào đi cùng tin nhắn.
            onPaste={(event) => {
               const files = [...event.clipboardData.files];
               if (!files.length) return;
               event.preventDefault();
               void attach(files);
            }}
            onDragOver={(event) => event.dataTransfer.types.includes('Files') && event.preventDefault()}
            onDrop={(event) => {
               const files = [...event.dataTransfer.files];
               if (!files.length) return;
               event.preventDefault();
               void attach(files);
            }}
            onChange={(event) => {
               setText(event.target.value);
               setCaret(event.target.selectionStart);
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
            onKeyDown={(event) => {
               // Not while an input method is still composing a word. VI: Không khi bộ gõ còn đang ghép chữ.
               if (suggestions.length && !event.nativeEvent.isComposing) {
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                     event.preventDefault();
                     const step = event.key === 'ArrowDown' ? 1 : -1;
                     setPick((pick + step + suggestions.length) % suggestions.length);
                     return;
                  }
                  if (event.key === 'Enter' || event.key === 'Tab') {
                     event.preventDefault();
                     complete(suggestions[pick] ?? suggestions[0]);
                     return;
                  }
               }
               if (guess && event.key === 'Tab' && !event.shiftKey) {
                  event.preventDefault();
                  setText(guess);
                  setCaret(guess.length);
                  return;
               }
               if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send(event.ctrlKey || event.metaKey);
               }
            }}
            placeholder={given ? say({ vi: 'Nói agent cần làm gì với tin này…', en: 'Say what the agent should do with it…' }) : guess ? `${guess}  (Tab)` : say({ vi: `Nhắn ${agentWord(next)}, @ để nhắc file`, en: `Message ${agentWord(next)}, @ to mention files` })}
            className="block min-h-10 w-full resize-none border-0 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground"
         />
         {git && !folded && <Start tab={tab} own={own} busy={starting} locked={!!(attached.length || notes.length)} onOwn={(on) => useOwn.setState({ [chatId]: on })} onMove={moveTo} />}
         <div data-composer-tools className="flex items-center gap-1 pt-1">
            <button
               type="button"
               aria-label={say({ vi: 'Đính kèm file', en: 'Attach files' })}
               title={say({ vi: 'Đính kèm file hoặc ảnh (hay kéo thả, Ctrl+V)', en: 'Attach files or images (or drop, Ctrl+V)' })}
               onClick={() => picker.current?.click()}
               className="inline-flex size-[26px] items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/6"
            >
               <Paperclip className="size-[14px]" />
            </button>
            <div className="relative min-w-0">
               <button
                  type="button"
                  onClick={() => setMenu('mode')}
                  className={cn(
                     'inline-flex h-[26px] max-w-full items-center gap-1 rounded-md px-2 text-[13px] font-medium hover:bg-foreground/6 [&>svg]:shrink-0',
                     mode.tone ?? 'text-muted-foreground'
                  )}
               >
                  <ModeIcon className="size-[14px]" />
                  {/* A very narrow tile keeps the buttons and drops their words and arrows. VI: Ô rất hẹp giữ các nút, bỏ chữ và mũi tên của chúng. */}
                  <span className="truncate @max-[320px]/tile:sr-only">{mode.label}</span>
                  <ChevronDown className="size-3 @max-[320px]/tile:hidden" />
               </button>
               <Popover
                  open={menu === 'mode'}
                  onClose={() => setMenu(null)}
                  className="bottom-8 left-0 w-80"
               >
                  {(next === 'claude'
                     ? (['default', 'acceptEdits', 'auto', 'bypassPermissions'] as const)
                     : (['default', 'acceptEdits', 'bypassPermissions'] as const)
                  ).map((value) => {
                     const { icon: Icon, label, vi, en } = modes[value];
                     return (
                        <MenuItem key={value} onClick={() => configure({ permissionMode: value })}>
                           <Icon />
                           <span className="flex flex-col">
                              {label}
                              <span className="text-xs text-muted-foreground">
                                 {say({ vi, en })}
                              </span>
                           </span>
                           {state.permissionMode === value && <Check className="ml-auto" />}
                        </MenuItem>
                     );
                  })}
                  {!isCustom(next) && (
                     <>
                        <div className="my-1 border-t border-border" />
                        <MenuItem onClick={() => configure({ permissionMode: 'plan' })}>
                           <ListChecks />
                           <span className="flex flex-col">
                              Plan mode
                              <span className="text-xs text-muted-foreground">{say(MODES.plan)}</span>
                           </span>
                           {state.permissionMode === 'plan' && <Check className="ml-auto" />}
                        </MenuItem>
                     </>
                  )}
                  {next === 'codex' && <p className="m-0 px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{say({ vi: 'Codex nhận chế độ mới từ lượt sau.', en: 'Codex takes a new mode from its next turn.' })}</p>}
               </Popover>
            </div>
            <TileFacts tab={tab} agent={next} folder={state.folder}>
               {opening && !git && (
                  <span className="relative min-w-0">
                     <button
                        type="button"
                        data-folder
                        disabled={!!(attached.length || notes.length)}
                        aria-expanded={menu === 'folder'}
                        aria-label={say({ vi: 'Đổi thư mục', en: 'Change folder' })}
                        title={attached.length || notes.length ? say({ vi: 'Bỏ file và ghi chú đính kèm rồi mới đổi được thư mục', en: 'Remove the attached files and notes to change the folder' }) : say({ vi: 'Đổi thư mục', en: 'Change folder' })}
                        onClick={() => setMenu('folder')}
                        className="inline-flex h-[26px] max-w-full items-center gap-1.5 rounded-md px-1.5 text-foreground hover:bg-foreground/6 disabled:opacity-45 [&>svg]:shrink-0"
                     >
                        <Folder className="size-[14px]" />
                        <span className="hidden truncate @md:inline">{folderName(tab)}</span>
                        <ChevronDown className="size-3 @max-[320px]/tile:hidden" />
                     </button>
                     <Popover open={menu === 'folder'} onClose={() => setMenu(null)} className="bottom-8 left-0 max-h-72 w-72 overflow-y-auto">
                        <MenuLabel>{say({ vi: 'Agent làm việc ở đâu?', en: 'Where does the agent work?' })}</MenuLabel>
                        {menu === 'folder' &&
                           folders(moveTo).map(({ id, name, what, icon, run }) => (
                              <div key={id} data-folder-choice={id}>
                                 <MenuItem onClick={run}>
                                    {icon}
                                    <span className="flex min-w-0 flex-col">
                                       <span className="truncate">{name}</span>
                                       <span className="truncate text-xs text-muted-foreground">{what}</span>
                                    </span>
                                    {id === (tab.worktreeId === DESK ? 'home' : tab.worktreeId) && <Check className="ml-auto" />}
                                 </MenuItem>
                              </div>
                           ))}
                     </Popover>
                  </span>
               )}
            </TileFacts>
            <span className="ml-auto" />
            {state.cacheUntil && !working && agentsOf(settings).cacheTimer && <CacheTimer until={state.cacheUntil} />}
            {!!state.spent?.tokens && <span title={say({ vi: 'Token chat này đã dùng', en: 'Tokens this chat has used' })} className="shrink-0 px-1 font-mono text-[12px] text-muted-foreground @max-[380px]/tile:hidden">{countOf(state.spent.tokens)}</span>}
            <div className="relative -order-1 min-w-0">
               <button
                  type="button"
                  title={modelLabel}
                  onClick={() => setMenu('model')}
                  className="inline-flex h-[26px] max-w-full items-center gap-1.5 rounded-md px-2 text-[13px] hover:bg-foreground/6 [&>svg]:shrink-0"
               >
                  <AgentLogo agent={next} className="size-[14px]" />
                  {/* A narrow tile names the model only in its bar. VI: Ô hẹp chỉ ghi tên model trên thanh của nó. */}
                  <span className="truncate @max-lg:sr-only @max-[320px]/tile:sr-only">{modelLabel}</span>
                  <ChevronDown className="size-3 @max-[320px]/tile:hidden" />
               </button>
               <Popover
                  open={menu === 'model'}
                  onClose={() => setMenu(null)}
                  className="bottom-8 left-0 w-72 overflow-y-auto"
               >
                  {/* Picking another agent's model moves the chat to that agent.
                      VI: Chọn model của agent khác thì chuyển chat sang agent đó. */}
                  {sections.map(({ agent, models: list }) => (
                     <div key={agent}>
                        <MenuLabel>{AGENT_NAMES[agent]}</MenuLabel>
                        {list.map(({ value, label, description }) => (
                           <MenuItem
                              key={`${agent}:${value}`}
                              onClick={() => pickModel(agent, value)}
                           >
                              <AgentLogo agent={agent} />
                              <span className="flex min-w-0 flex-col">
                                 {agent === state.agent && value === 'default' ? (running ?? label) : label}
                                 {description && (
                                    <span className="truncate text-xs text-muted-foreground">
                                       {description}
                                    </span>
                                 )}
                              </span>
                              {next === agent && state.model === value && (
                                 <Check className="ml-auto" />
                              )}
                           </MenuItem>
                        ))}
                     </div>
                  ))}
                  {efforts.length > 0 && (
                     // In sight however long the lists are. VI: Luôn thấy dù danh sách dài tới đâu.
                     <div className="sticky -bottom-1 -mx-1 -mb-1 rounded-b-xl border-t border-border bg-background px-1 pt-1">
                        <MenuLabel>Effort</MenuLabel>
                        <div className="flex flex-wrap gap-1 px-2 pt-0.5 pb-2">
                           {efforts.map((value) => (
                              <button
                                 key={value}
                                 type="button"
                                 onClick={() => configure({ effort: value })}
                                 className={cn(
                                    'h-6 rounded-md px-2 text-xs',
                                    state.effort === value
                                       ? 'bg-pill-active text-foreground'
                                       : 'text-muted-foreground hover:bg-foreground/6'
                                 )}
                              >
                                 {effortLabel(value)}
                              </button>
                           ))}
                        </div>
                     </div>
                  )}
               </Popover>
            </div>
            {working && !text.trim() ? (
               <button
                  type="button"
                  aria-label="Stop"
                  title="Stop"
                  onClick={() => api.chat.stop(chatId).catch(showProblem)}
                  className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
               >
                  <Square className="size-3 fill-current" />
               </button>
            ) : (
               <button
                  type="button"
                  aria-label={say({ vi: 'Gửi', en: 'Send' })}
                  title={say({ vi: 'Gửi', en: 'Send' })}
                  disabled={(!text.trim() && !given) || starting}
                  onClick={() => send()}
                  className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
               >
                  <ArrowUp className="size-4" />
               </button>
            )}
         </div>
      </div>
      {opening && !folded && <StartHint tab={tab} own={own} busy={starting} name={task && branchName('', task)} />}
      </div>
   );
}

// In a tile, on the box's own row while there is room: the folder the agent works in and how much of the plan is used.
// VI: Trong ô, trên chính hàng nút của ô nhập khi còn chỗ: thư mục agent đang làm và gói đã dùng bao nhiêu.
const folderName = ({ worktreeId }: Tab) => {
   const worktree = worktreeById(worktreeId);
   return worktree ? worktree.displayName || worktree.name : '~';
};
// `children`: the button that changes the folder, in place of its name. VI: `children`: nút đổi thư mục, thay cho tên thư mục.
// `folder`: one of the chat's own, other than its desk's. VI: `folder`: thư mục riêng của chat, khác thư mục của bàn.
function TileFacts({ tab, agent, folder, children }: { tab: Tab; agent: AgentId; folder?: string; children: ReactNode }) {
   const say = useSay();
   const usage = useApp((state) => state.usage.find((one) => one.agent === agent));
   const left = useApp((state) => state.settings?.usage?.show === 'left');
   return (
      <span className="flex min-w-0 items-center gap-3 px-1.5 text-[13px] text-muted-foreground" data-tile-facts>
         {children || (
            <span className="hidden min-w-0 items-center gap-1.5 @md:inline-flex" title={folder ?? worktreeById(tab.worktreeId)?.path ?? say({ vi: 'Thư mục nhà', en: 'Home folder' })}>
               <Folder className="size-[14px] shrink-0" />
               <span className="truncate">{folder?.split(/[\\/]/).pop() || folderName(tab)}</span>
            </span>
         )}
         {(['session', 'weekly'] as const).map((key) => {
            const window = usage?.windows.find((one) => one.key === key);
            return (
               window && (
                  <span key={key} className="hidden shrink-0 whitespace-nowrap tabular-nums @xl:inline" title={left ? say({ vi: 'Gói còn lại', en: 'Plan left' }) : say({ vi: 'Gói đã dùng', en: 'Plan used' })}>
                     {key === 'session' ? '5h' : '7d'} <span className={window.usedPercent >= 90 ? 'text-destructive' : 'text-foreground'}>{shown(window, left)}%</span>
                  </span>
               )
            );
         })}
      </span>
   );
}
