// How a tool call reads in the chat (DTD-2155): a card with an icon, what was done, the file or command it acted on, how long it
// took and how it ended. A card opens to the change as coloured code, the output of a command, or what was asked and answered.
// VI: Cách một lần gọi tool hiện trong chat (DTD-2155): một thẻ có biểu tượng, việc đã làm, file hoặc lệnh, thời gian và kết quả. Mở thẻ
// VI: ra để xem thay đổi dạng code có màu, kết quả của lệnh, hoặc nội dung hỏi và trả lời.
import {
   ChevronDown,
   ChevronRight,
   Check,
   FilePen,
   PenLine,
   FilePlus,
   BookOpen,
   FileText,
   FolderSearch,
   Camera,
   Globe,
   Keyboard,
   MousePointer2,
   Network,
   ListChecks,
   Search,
   SquareTerminal,
   X,
   Wrench,
   type LucideIcon,
} from 'lucide-react';
import { memo, useMemo, useState, type ReactNode } from 'react';
import type { ChatRecord } from '../../ai/types';
import { diffCounts } from '../../ai/diff';
import { BROWSER_TOOL, hostOf } from '../../ai/local-page';
import { diffLines, type CodeLine } from '../../ai/quote';
import { changedWords } from '../../ai/words';
import { colouredLines } from '../code-colours';
import { drawPieces, markPieces } from '../highlight';
import { say, useApp, useSay } from '../store';
import { cn } from '../ui';
import { isCommand, pageStep, took } from './activity';
import { AttachmentChip } from './Attachment';

type Tool = Extract<ChatRecord, { kind: 'tool' }>;
type Input = Record<string, unknown>;

const lines = (value: unknown) =>
   typeof value === 'string' && value ? value.replace(/\n$/, '').split('\n').length : 0;
const str = (value: unknown) => (typeof value === 'string' ? value : '');

// A path inside the worktree is shown relative to it. VI: Đường dẫn trong worktree hiện tương đối.
export function shortPath(path: string, root?: string) {
   const clean = path.replaceAll('\\', '/');
   const base = root?.replaceAll('\\', '/').replace(/\/$/, '');
   return base && clean.toLowerCase().startsWith(`${base.toLowerCase()}/`)
      ? clean.slice(base.length + 1)
      : clean;
}

export type ToolSummary = {
   icon: LucideIcon;
   verb: string;
   target: string;
   added?: number;
   removed?: number;
};

// A step in the browser tab, by what it did there; its answer names the button or field (src/browser.ts).
// VI: Một bước trong tab trình duyệt, theo việc nó làm ở đó; câu trả lời của nó nêu tên nút hay ô (src/browser.ts).
function describePageStep(kind: NonNullable<ReturnType<typeof pageStep>>, input: Input, result = ''): ToolSummary {
   const [, one, two] = /flowie browser \w+(?: ("[^"]*"|[^\s'"]+))?(?: ("[^"]*"|[^\s'"]+))?/.exec(str(input.command)) ?? [];
   const named = /^(?:Typed in|Clicked) [\w-]+ “(.*?)”/.exec(result)?.[1] || (one ? `#${one}` : '');
   switch (kind) {
      case 'open':
         return { icon: Globe, verb: say({ vi: 'Mở trang', en: 'Open page' }), target: one?.replaceAll('"', '') ?? '' };
      case 'read':
         return { icon: FileText, verb: say({ vi: 'Đọc trang', en: 'Read page' }), target: '' };
      case 'click':
         return { icon: MousePointer2, verb: say({ vi: 'Bấm', en: 'Click' }), target: named };
      case 'type':
         return { icon: Keyboard, verb: say({ vi: 'Gõ vào', en: 'Type in' }), target: [named, two?.replaceAll('"', '')].filter(Boolean).join(': ') };
      case 'shot':
         return { icon: Camera, verb: say({ vi: 'Chụp màn hình', en: 'Screenshot' }), target: '' };
   }
}

export function describeTool(name: string, input: Input, root?: string, result?: string, patch?: string): ToolSummary {
   const step = pageStep({ name, input });
   if (step) return describePageStep(step, input, result);
   const summary = describe(name, input, root);
   // The words an edit was asked with hold lines that stay; its patch does not. VI: Chữ của lời gọi sửa có cả dòng giữ nguyên; bản vá thì không.
   return patch ? { ...summary, ...diffCounts(patch) } : summary;
}

function describe(name: string, input: Input, root?: string): ToolSummary {
   const file = shortPath(str(input.file_path ?? input.notebook_path ?? input.path), root);
   switch (name) {
      case 'Read':
         return { icon: BookOpen, verb: 'Read', target: file };
      case 'Edit':
         return {
            icon: PenLine,
            verb: 'Edited',
            target: file,
            added: lines(input.new_string),
            removed: lines(input.old_string),
         };
      case 'MultiEdit': {
         const edits = Array.isArray(input.edits) ? (input.edits as Input[]) : [];
         return {
            icon: PenLine,
            verb: 'Edited',
            target: file,
            added: edits.reduce((sum, edit) => sum + lines(edit.new_string), 0),
            removed: edits.reduce((sum, edit) => sum + lines(edit.old_string), 0),
         };
      }
      case 'Write':
         return { icon: FilePlus, verb: 'Wrote', target: file, added: lines(input.content) };
      case 'NotebookEdit':
         return { icon: PenLine, verb: 'Edited', target: file };
      // Claude Code runs commands with PowerShell on Windows. VI: Claude Code chạy lệnh bằng PowerShell trên Windows.
      case 'Bash':
      case 'PowerShell':
         return { icon: SquareTerminal, verb: 'Ran', target: str(input.command) };
      case 'Grep':
         return { icon: Search, verb: 'Searched', target: str(input.pattern) };
      case 'Glob':
         return { icon: FolderSearch, verb: 'Listed', target: str(input.pattern) };
      case 'WebFetch':
         return { icon: Globe, verb: 'Fetched', target: str(input.url) };
      case 'WebSearch':
         return { icon: Globe, verb: 'Searched the web for', target: str(input.query) };
      case 'Task':
      case 'Agent':
         return { icon: Network, verb: 'Agent', target: str(input.description) };
      case 'Patch': {
         // Codex's file change: one or more files, each with a unified diff.
         // VI: Thay đổi file của Codex: một hay nhiều file, mỗi file một unified diff.
         const changes = patchChanges(input);
         const counts = changes.map(countsOf);
         return {
            icon: changes.some(({ kind }) => kind === 'add') ? FilePlus : PenLine,
            verb:
               changes.every(({ kind }) => kind === 'add') && changes.length ? 'Wrote' : 'Edited',
            target:
               changes.length === 1 ? shortPath(changes[0].path, root) : `${changes.length} files`,
            added: counts.reduce((sum, { added }) => sum + added, 0),
            removed: counts.reduce((sum, { removed }) => sum + removed, 0),
         };
      }
      case 'TodoWrite':
      case 'TaskCreate':
      case 'TaskUpdate':
      case 'UpdatePlan':
         return { icon: ListChecks, verb: 'Updated the to-do list', target: '' };
      case BROWSER_TOOL:
         return { icon: Globe, verb: say({ vi: 'dùng trang', en: 'the page' }), target: hostOf(str(input.origin)) };
      case 'ExitPlanMode':
         return { icon: ListChecks, verb: 'Proposed a plan', target: '' };
      default:
         return {
            icon: Wrench,
            verb: name.replace(/^mcp__/, '').replaceAll('__', ' · '),
            target: '',
         };
   }
}

// The lines of an edit: from its patch, with the file's own numbers, else its old and new words, without numbers.
// VI: Các dòng của một lần sửa: từ bản vá, có số dòng thật của file, không thì từ chữ cũ và mới, không có số dòng.
export function editLines(before: string, after: string, patch?: string): CodeLine[] {
   if (patch) return diffLines(patch);
   const split = (text: string) => (text ? text.replace(/\n$/, '').split(/\r?\n/) : []);
   const [old, now] = [split(before), split(after)];
   let start = 0;
   while (start < old.length && start < now.length && old[start] === now[start]) start++;
   let end = 0;
   while (end < old.length - start && end < now.length - start && old.at(-1 - end) === now.at(-1 - end)) end++;
   const line = (kind: CodeLine['kind']) => (text: string) => ({ kind, text });
   return [
      ...now.slice(0, start).map(line('same')), ...old.slice(start, old.length - end).map(line('del')),
      ...now.slice(start, now.length - end).map(line('add')), ...now.slice(now.length - end).map(line('same')),
   ];
}

// A change as code: numbers, colours, a bar at the edge of changed lines and a darker mark on the words that changed.
// VI: Một thay đổi dạng code: số dòng, màu cú pháp, vạch ở lề các dòng thay đổi và phần tô đậm trên chữ đã đổi.
export const ChatDiff = memo(function ChatDiff({ path, lines, bare }: { path: string; lines: CodeLine[]; bare?: boolean }) {
   const coloured = useMemo(() => colouredLines(path, lines), [path, lines]);
   const words = useMemo(() => changedWords(lines), [lines]);
   const numbered = lines.some(({ old, now }) => old !== undefined || now !== undefined);
   return (
      <div data-chat-diff tabIndex={0} className={cn('chat-code', !bare && 'rounded-lg border border-border')}>
         <div>
            {lines.map((line, index) =>
               // Where one part ends and the next begins; the first needs no such line. VI: Chỗ hết một phần và sang phần sau; phần đầu không cần dòng này.
               line.kind === 'hunk' ? index > 0 && <div key={index} data-kind="hunk">⋯</div> : (
                  <div key={index} data-kind={line.kind}>
                     {numbered && <u>{line.now ?? line.old ?? ''}</u>}
                     <s>{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}</s>
                     <span>{drawPieces(markPieces(coloured?.[index] ?? [{ text: line.text, colours: [] }], words.get(index)))}</span>
                  </div>
               )
            )}
         </div>
      </div>
   );
});

function EditDiff({ path, before, after, patch, bare }: { path: string; before: string; after: string; patch?: string; bare?: boolean }) {
   const lines = useMemo(() => editLines(before, after, patch), [before, after, patch]);
   return <ChatDiff path={path} lines={lines} bare={bare} />;
}

// What a command printed: ticks and crosses in their colours, times faint. VI: Những gì lệnh in ra: dấu tích và dấu gạch có màu, thời gian mờ.
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const OUTPUT = /(^\s*[✓✔√](?=\s))|(^\s*[✗✘×✖](?=\s))|(\b\d+ (?:passed|passing)\b)|(\b[1-9]\d* (?:failed|failing)\b)|((?<![\w.])\(?\d+(?:\.\d+)?\s?m?s\)?(?![\w.])|\(\d+\))/gm;
const LOOKS = ['text-added', 'text-removed', 'text-added', 'text-removed', 'text-muted-foreground'];
function Output({ text, bad }: { text: string; bad?: boolean }) {
   const parts = useMemo(() => {
      const plain = text.replace(ANSI, '').replace(/\n+$/, '');
      const all: ReactNode[] = [];
      let at = 0;
      for (const match of plain.matchAll(OUTPUT)) {
         const look = LOOKS[match.slice(1).findIndex((one) => one !== undefined)];
         all.push(plain.slice(at, match.index), <span key={match.index} className={look}>{match[0]}</span>);
         at = match.index + match[0].length;
      }
      return [...all, plain.slice(at)];
   }, [text]);
   return <pre data-output className={cn('chat-output', bad && 'text-destructive')}>{parts}</pre>;
}

type Change = { path: string; kind: string; diff: string };

export function patchChanges(input: Input): Change[] {
   const changes = Array.isArray(input.changes) ? (input.changes as Input[]) : [];
   return changes.map((change) => ({
      path: str(change.path),
      kind: str((change.kind as Input | undefined)?.type ?? change.kind),
      diff: str(change.diff),
   }));
}

// A new or deleted file comes as its whole text, which has no + or −. VI: File mới hay bị xoá được gửi nguyên nội dung, không có dấu + hay −.
const countsOf = ({ kind, diff }: Change) =>
   kind === 'add' ? { added: lines(diff), removed: 0 } : kind === 'delete' ? { added: 0, removed: lines(diff) } : diffCounts(diff);

// Codex sends a new or deleted file whole, and a change as a unified diff. VI: Codex gửi file mới hay bị xoá nguyên cả file, còn thay đổi thì là unified diff.
function ChangeDiff({ change: { path, kind, diff }, bare }: { change: Change; bare?: boolean }) {
   const lines = useMemo(() => {
      if (kind !== 'add' && kind !== 'delete') return diffLines(diff);
      return diff.replace(/\n$/, '').split('\n').map((text, index): CodeLine => (kind === 'add' ? { kind: 'add', text, now: index + 1 } : { kind: 'del', text, old: index + 1 }));
   }, [kind, diff]);
   return <ChatDiff path={path} lines={lines} bare={bare} />;
}

function NewFile({ path, text, bare }: { path: string; text: string; bare?: boolean }) {
   const lines = useMemo(() => text.replace(/\n$/, '').split(/\r?\n/).map((one, index): CodeLine => ({ kind: 'add', text: one, now: index + 1 })), [text]);
   return <ChatDiff path={path} lines={lines} bare={bare} />;
}

const STEP_MARK: Record<string, string> = { completed: '✓', inProgress: '▸', pending: '○' };

// `bare`: inside a card, which has the frame and names the file. VI: `bare`: nằm trong thẻ, vốn đã có khung và tên file.
export function ToolDetail({ name, input, root, patch, bare }: { name: string; input: Input; root?: string; patch?: string; bare?: boolean }) {
   if (name === 'Patch') {
      const changes = patchChanges(input);
      if (bare && changes.length === 1) return changes[0]!.diff ? <ChangeDiff change={changes[0]!} bare /> : null;
      return (
         <div className={cn('flex flex-col gap-1.5', bare && 'border-t border-border p-2.5')}>
            {changes.map((change) => {
               const { path, kind, diff } = change;
               return (
               <div key={path} className="flex flex-col gap-1">
                  <span className="font-mono text-[12px] text-muted-foreground">
                     {kind === 'add' ? 'new ' : kind === 'delete' ? 'deleted ' : ''}
                     {shortPath(path, root)}
                  </span>
                  {diff && <ChangeDiff change={change} />}
               </div>
               );
            })}
         </div>
      );
   }
   if (name === 'UpdatePlan' && Array.isArray(input.plan)) {
      return (
         <div className={cn('flex flex-col gap-0.5 text-[13px]', bare && 'border-t border-border px-3 py-2')}>
            {(input.plan as Input[]).map((step, index) => (
               <div
                  key={index}
                  className={cn(
                     'flex gap-2',
                     step.status === 'completed' && 'text-muted-foreground line-through'
                  )}
               >
                  <span className="w-3 shrink-0 text-center">
                     {STEP_MARK[str(step.status)] ?? '○'}
                  </span>
                  {str(step.step)}
               </div>
            ))}
         </div>
      );
   }
   const path = str(input.file_path ?? input.notebook_path ?? input.path);
   if (patch) return <EditDiff path={path} before="" after="" patch={patch} bare={bare} />;
   if (name === 'Edit') return <EditDiff path={path} before={str(input.old_string)} after={str(input.new_string)} bare={bare} />;
   if (name === 'MultiEdit' && Array.isArray(input.edits)) {
      return (
         <div className={cn('flex flex-col gap-1.5', bare && 'border-t border-border p-2.5')}>
            {(input.edits as Input[]).map((edit, index) => (
               <EditDiff key={index} path={path} before={str(edit.old_string)} after={str(edit.new_string)} />
            ))}
         </div>
      );
   }
   if (name === 'Write') return <NewFile path={path} text={str(input.content)} bare={bare} />;
   if (isCommand(name)) {
      // A card names its command; only one it cannot show whole is written out. VI: Thẻ đã ghi lệnh; chỉ viết lại lệnh nào thẻ không hiện hết được.
      if (bare && str(input.command).length <= 60 && !str(input.command).includes('\n')) return null;
      return (
         <pre className={cn('overflow-x-auto bg-foreground/6 px-3 py-2 font-mono text-[12px] whitespace-pre-wrap', bare ? 'border-t border-border' : 'rounded-lg')}>
            {str(input.command)}
         </pre>
      );
   }
   return (
      <pre className={cn('max-h-60 overflow-auto bg-foreground/6 px-3 py-2 font-mono text-[12px] whitespace-pre-wrap', bare ? 'border-t border-border' : 'rounded-lg')}>
         {JSON.stringify(input, null, 2)}
      </pre>
   );
}

// A tool still running, waiting for the person's answer, refused or cut off reads in the present: "Writing notes.md",
// not "Wrote notes.md" when nothing was written.
// VI: Tool đang chạy, đang chờ người dùng trả lời, bị từ chối hay bị ngắt được ghi ở thì hiện tại: "Writing notes.md", chứ không
// VI: phải "Wrote notes.md" khi chưa ghi gì.
export const DOING: Record<string, string> = {
   Read: 'Reading',
   Edited: 'Editing',
   Wrote: 'Writing',
   Ran: 'Running',
   Searched: 'Searching',
   Listed: 'Listing',
   Fetched: 'Fetching',
   'Searched the web for': 'Searching the web for',
   'Updated the to-do list': 'Updating the to-do list',
   'Proposed a plan': 'Proposing a plan',
};

// What a card calls each kind of work. VI: Thẻ gọi tên từng loại việc.
const NAMES: Record<string, { vi: string; en: string }> = {
   Read: { vi: 'Đọc', en: 'Read' },
   Edited: { vi: 'Sửa', en: 'Edit' },
   Wrote: { vi: 'Viết', en: 'Write' },
   Ran: { vi: 'Chạy', en: 'Run' },
   Searched: { vi: 'Tìm', en: 'Search' },
   Listed: { vi: 'Liệt kê', en: 'List' },
   Fetched: { vi: 'Tải trang', en: 'Fetch' },
   'Searched the web for': { vi: 'Tìm trên web', en: 'Web search' },
   Agent: { vi: 'Agent con', en: 'Agent' },
   'Updated the to-do list': { vi: 'Danh sách việc', en: 'To-do list' },
   'Proposed a plan': { vi: 'Kế hoạch', en: 'Plan' },
};

// "0.3 s" in the person's language, "1m 12s" from a minute on. VI: "0,3 s" theo ngôn ngữ người dùng, từ một phút là "1m 12s".
const shortly = (ms: number, lang: string) =>
   ms < 60_000 ? `${(ms / 1000).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s` : took(ms);

const Tag = ({ look, icon: Icon, children }: { look?: string; icon?: LucideIcon; children: ReactNode }) => (
   <span data-tool-tag className={cn('inline-flex h-5 shrink-0 items-center gap-[5px] rounded-[7px] px-[7px] text-xs', look ?? 'bg-foreground/11')}>
      {Icon && <Icon className="size-3" />}
      {children}
   </span>
);

const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'Patch']);
// An edit longer than this waits for a press: drawing thousands of lines unasked holds the window.
// VI: Lần sửa dài hơn mức này chờ được bấm: tự vẽ hàng nghìn dòng sẽ làm đứng cửa sổ.
const MOST_LINES = 400;

// `live`: in the turn that runs now, where edits and commands show what they did without a press. `fresh`: it has just come, and
// slides in. `denied`: the person said no to it.
// VI: `live`: nằm trong lượt đang chạy, ở đó thẻ sửa và chạy lệnh hiện luôn kết quả không cần bấm. `fresh`: vừa mới có, và trượt vào.
// VI: `denied`: người dùng đã từ chối nó.
export const ToolCard = memo(function ToolCard({ tool, root, live, fresh, denied }: { tool: Tool; root?: string; live?: boolean; fresh?: boolean; denied?: boolean }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const [chosen, setOpen] = useState<boolean>();
   const [entered] = useState(fresh);
   const { name, input, result, patch, done, isError } = tool;
   const { icon: Icon, verb, target, added, removed } = describeTool(name, input, root, result, patch);
   const shows = !!done && !isError && (EDITS.has(name) || (isCommand(name) && !!result?.trim() && !pageStep(tool)));
   const open = chosen ?? (!!live && shows && (added ?? 0) + (removed ?? 0) <= MOST_LINES);
   const shot = done && !isError && pageStep(tool) === 'shot' ? result?.trim().split('\n').at(-1) : undefined;
   // An edit that went well says so with its lines; the agent's own confirmation adds nothing.
   // VI: Lần sửa thành công đã nói bằng các dòng của nó; lời xác nhận của agent không thêm gì.
   const answer = result && !(EDITS.has(name) && !isError) ? result : undefined;
   return (
      <div data-tool-card={done ? (denied ? 'denied' : isError ? 'failed' : 'done') : 'running'} className={cn('chat-card', entered && 'chat-card-in')}>
         <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon className="size-[15px] shrink-0" />
            <b className="shrink-0 font-medium text-foreground">{NAMES[verb] ? say(NAMES[verb]) : verb}</b>
            <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={target || undefined}>{target}</span>
            {!isError && (!!added || !!removed) && (
               <span className="shrink-0 font-mono text-[12px]">
                  {!!added && <span className="text-added">+{added}</span>} {!!removed && <span className="text-removed">−{removed}</span>}
               </span>
            )}
            {/* Unknown when it was cut short. VI: Không rõ khi bị ngắt. */}
            {done && !denied && !!tool.startedAt && !!tool.endedAt && (
               <span className="shrink-0 font-mono text-[12px]" data-took>{shortly(tool.endedAt - tool.startedAt, lang)}</span>
            )}
            {!done ? (
               <span role="img" aria-label={say({ vi: 'Đang chạy', en: 'Running' })} className="mx-1 size-3 shrink-0 animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
            ) : denied ? (
               <Tag>{say({ vi: 'Đã từ chối', en: 'Denied' })}</Tag>
            ) : isError ? (
               <Tag look="bg-removed/11 text-removed" icon={X}>{result ? say({ vi: 'Lỗi', en: 'Failed' }) : say({ vi: 'Chưa xong', en: 'Not finished' })}</Tag>
            ) : (
               <Tag look="bg-added/11 text-added" icon={Check}>{say({ vi: 'Xong', en: 'Done' })}</Tag>
            )}
         </button>
         {shot && (
            <span className="block px-2.5 pb-2.5" data-page-shot>
               <AttachmentChip file={{ name: 'page.png', path: shot, mime: 'image/png', size: 0 }} />
            </span>
         )}
         {open && (
            <div className={cn(chosen && 'chat-card-open')}>
               <ToolDetail name={name} input={input} root={root} patch={patch} bare />
               {answer && <Output text={answer} bad={isError && !denied} />}
            </div>
         )}
      </div>
   );
});

// The files a turn changed, each once with every change made to it, in the order first touched; its subagents' too. Writing a
// file counts all its lines as added, since the record does not hold what stood there before.
// VI: Các file mà một lượt đã đổi, mỗi file một lần kèm mọi thay đổi của nó, theo thứ tự chạm đầu tiên; gồm cả của subagent. Ghi
// VI: một file thì tính mọi dòng là thêm, vì bản ghi không giữ nội dung cũ.
const WRITES = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
export function filesChanged(records: ChatRecord[], root?: string) {
   const files = new Map<string, { added: number; removed: number; parts: Pick<Tool, 'name' | 'input' | 'patch'>[] }>();
   for (const record of records) {
      if (record.kind !== 'tool' || !record.done || record.isError) continue;
      const parts = record.name === 'Patch' ? patchChanges(record.input).map((change): Pick<Tool, 'name' | 'input' | 'patch'> => ({ name: 'Patch', input: { changes: [change] } }))
         : WRITES.has(record.name) ? [record] : [];
      for (const { name, input, patch } of parts) {
         const { target, added = 0, removed = 0 } = describeTool(name, input, root, undefined, patch);
         if (!target) continue;
         const file = files.get(target) ?? { added: 0, removed: 0, parts: [] };
         files.set(target, { added: file.added + added, removed: file.removed + removed, parts: [...file.parts, { name, input, patch }] });
      }
   }
   return [...files].map(([path, file]) => ({ path, ...file }));
}

const Counts = ({ added, removed }: { added: number; removed: number }) => (
   <>
      {!!added && <span className="shrink-0 text-added">+{added}</span>}
      {!!removed && <span className="shrink-0 text-removed">−{removed}</span>}
   </>
);

// One card for what a finished turn changed: it opens to the files, and a file to its changes. VI: Một thẻ cho những gì lượt đã xong thay đổi: mở ra các file, và mở file ra các thay đổi.
export function TurnChanges({ records, root }: { records: ChatRecord[]; root?: string }) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const [shown, setShown] = useState<string>();
   const files = filesChanged(records, root);
   if (!files.length) return null;
   const sum = (key: 'added' | 'removed') => files.reduce((all, file) => all + file[key], 0);
   const row = 'flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 text-left';
   const Arrow = open ? ChevronDown : ChevronRight;
   return (
      <div data-turn-changes className="overflow-hidden rounded-lg border border-border text-[13px] text-muted-foreground">
         <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={row}>
            <FilePen className="size-[15px] shrink-0" />
            <span className="min-w-0 truncate">{say({ vi: `${files.length} file đã đổi`, en: `${files.length} file${files.length === 1 ? '' : 's'} changed` })}</span>
            <Counts added={sum('added')} removed={sum('removed')} />
            <Arrow className="ml-auto size-3.5 shrink-0" />
         </button>
         {open && files.map(({ path, added, removed, parts }) => (
            <div key={path} className="border-t border-border">
               <button type="button" aria-expanded={shown === path} onClick={() => setShown(shown === path ? undefined : path)} className={row}>
                  <b className="min-w-0 truncate font-mono text-[12px] font-normal text-hot" title={path}>{path}</b>
                  <Counts added={added} removed={removed} />
                  {shown === path ? <ChevronDown className="ml-auto size-3.5 shrink-0" /> : <ChevronRight className="ml-auto size-3.5 shrink-0" />}
               </button>
               {shown === path && (
                  <div className="flex flex-col gap-1.5 px-2.5 pb-2.5">
                     {parts.map((part, index) => <ToolDetail key={index} {...part} root={root} />)}
                  </div>
               )}
            </div>
         ))}
      </div>
   );
}
