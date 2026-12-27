// How a tool call reads in the chat, after Orca's tool rows: an icon, a verb and what it acted on
// ("Read src/a.ts", "Ran pnpm test", "Edited CHANGELOG.md +6 −1"). A row opens to show the command,
// the change as a diff, or the result.
// VI: Cách một lần gọi tool hiện trong chat, theo dòng tool của Orca: biểu tượng, động từ và đối tượng
// VI: ("Read src/a.ts", "Ran pnpm test", "Edited CHANGELOG.md +6 −1"). Mở dòng ra để xem lệnh, thay đổi
// VI: dạng diff, hoặc kết quả.
import {
   ChevronDown,
   ChevronRight,
   CircleCheck,
   FilePen,
   FilePlus,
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
   Wrench,
   type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import type { ChatRecord } from '../../ai/types';
import { diffCounts } from '../../ai/diff';
import { BROWSER_TOOL, hostOf } from '../../ai/local-page';
import { say, useSay } from '../store';
import { cn } from '../ui';
import { pageStep, took } from './activity';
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

export function describeTool(name: string, input: Input, root?: string, result?: string): ToolSummary {
   const step = pageStep({ name, input });
   if (step) return describePageStep(step, input, result);
   const file = shortPath(str(input.file_path ?? input.notebook_path ?? input.path), root);
   switch (name) {
      case 'Read':
         return { icon: FileText, verb: 'Read', target: file };
      case 'Edit':
         return {
            icon: FilePen,
            verb: 'Edited',
            target: file,
            added: lines(input.new_string),
            removed: lines(input.old_string),
         };
      case 'MultiEdit': {
         const edits = Array.isArray(input.edits) ? (input.edits as Input[]) : [];
         return {
            icon: FilePen,
            verb: 'Edited',
            target: file,
            added: edits.reduce((sum, edit) => sum + lines(edit.new_string), 0),
            removed: edits.reduce((sum, edit) => sum + lines(edit.old_string), 0),
         };
      }
      case 'Write':
         return { icon: FilePlus, verb: 'Wrote', target: file, added: lines(input.content) };
      case 'NotebookEdit':
         return { icon: FilePen, verb: 'Edited', target: file };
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
            icon: changes.some(({ kind }) => kind === 'add') ? FilePlus : FilePen,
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

// Old and new text of an edit as removed and added lines. VI: Văn bản cũ và mới của lần sửa thành dòng bớt/thêm.
export function EditDiff({ before, after }: { before: string; after: string }) {
   const removed = before ? before.replace(/\n$/, '').split('\n') : [];
   const added = after ? after.replace(/\n$/, '').split('\n') : [];
   return (
      <div className="max-h-72 overflow-auto rounded-lg border border-border font-mono text-[12px] leading-5">
         <div className="w-max min-w-full">
            {removed.map((line, index) => (
               <div key={`r${index}`} className="flex bg-removed/12">
                  <span className="w-5 shrink-0 text-center text-removed">−</span>
                  <span className="pr-4 whitespace-pre">{line}</span>
               </div>
            ))}
            {added.map((line, index) => (
               <div key={`a${index}`} className="flex bg-added/12">
                  <span className="w-5 shrink-0 text-center text-added">+</span>
                  <span className="pr-4 whitespace-pre">{line}</span>
               </div>
            ))}
         </div>
      </div>
   );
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

// A unified diff drawn line by line. VI: Unified diff vẽ từng dòng.
function UnifiedDiff({ diff }: { diff: string }) {
   const rows = diff.replace(/\n$/, '').split('\n');
   return (
      <div className="max-h-72 overflow-auto rounded-lg border border-border font-mono text-[12px] leading-5">
         <div className="w-max min-w-full">
            {rows.map((line, index) => {
               const added = line.startsWith('+') && !line.startsWith('+++');
               const removed = line.startsWith('-') && !line.startsWith('---');
               return (
                  <div
                     key={index}
                     className={cn(
                        'pr-4 pl-2 whitespace-pre',
                        added && 'bg-added/12',
                        removed && 'bg-removed/12',
                        line.startsWith('@@') && 'text-muted-foreground'
                     )}
                  >
                     {line || ' '}
                  </div>
               );
            })}
         </div>
      </div>
   );
}

const STEP_MARK: Record<string, string> = { completed: '✓', inProgress: '▸', pending: '○' };

export function ToolDetail({ name, input, root }: { name: string; input: Input; root?: string }) {
   if (name === 'Patch') {
      return (
         <div className="flex flex-col gap-1.5">
            {patchChanges(input).map(({ path, kind, diff }) => (
               <div key={path} className="flex flex-col gap-1">
                  <span className="font-mono text-[12px] text-muted-foreground">
                     {kind === 'add' ? 'new ' : kind === 'delete' ? 'deleted ' : ''}
                     {shortPath(path, root)}
                  </span>
                  {diff && <UnifiedDiff diff={diff} />}
               </div>
            ))}
         </div>
      );
   }
   if (name === 'UpdatePlan' && Array.isArray(input.plan)) {
      return (
         <div className="flex flex-col gap-0.5 text-[13px]">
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
   if (name === 'Edit')
      return <EditDiff before={str(input.old_string)} after={str(input.new_string)} />;
   if (name === 'MultiEdit' && Array.isArray(input.edits)) {
      return (
         <div className="flex flex-col gap-1.5">
            {(input.edits as Input[]).map((edit, index) => (
               <EditDiff key={index} before={str(edit.old_string)} after={str(edit.new_string)} />
            ))}
         </div>
      );
   }
   if (name === 'Write') return <EditDiff before="" after={str(input.content)} />;
   if (name === 'Bash') {
      return (
         <pre className="overflow-x-auto rounded-lg bg-foreground/6 px-3 py-2 font-mono text-[12px] whitespace-pre-wrap">
            {str(input.command)}
         </pre>
      );
   }
   return (
      <pre className="max-h-60 overflow-auto rounded-lg bg-foreground/6 px-3 py-2 font-mono text-[12px] whitespace-pre-wrap">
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

export function ToolRow({ tool, root }: { tool: Tool; root?: string }) {
   const [open, setOpen] = useState(false);
   const {
      icon: Icon,
      verb,
      target,
      added,
      removed,
   } = describeTool(tool.name, tool.input, root, tool.result);
   // A finished step carries a check and its file in the mode's blue, as in the mockup. VI: Bước đã xong có dấu tích và tên file màu xanh của chế độ, như mockup.
   const Mark = tool.isError ? Icon : CircleCheck;
   const shot = tool.done && !tool.isError && pageStep(tool) === 'shot' ? tool.result?.trim().split('\n').at(-1) : undefined;
   return (
      <div className="flex flex-col gap-1.5">
         <button
            type="button"
            onClick={() => setOpen(!open)}
            className="group/tool flex min-w-0 items-center gap-2 text-left text-[13px] text-muted-foreground"
         >
            {tool.done ? (
               <Mark className={cn('size-[15px] shrink-0', tool.isError ? 'text-destructive' : 'text-added')} />
            ) : (
               <span className="inline-flex size-[15px] shrink-0 items-center justify-center">
                  <span className="size-[10px] animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
               </span>
            )}
            <span className="shrink-0">{tool.done && !tool.isError ? verb : (DOING[verb] ?? verb)}</span>
            {target && (
               <b
                  className="min-w-0 truncate font-mono text-[12px] font-normal text-hot"
               >
                  {target}
               </b>
            )}
            {tool.done && tool.isError && <span className="shrink-0 text-destructive">{tool.result ? say({ vi: 'không được', en: 'failed' }) : say({ vi: 'chưa xong', en: 'not finished' })}</span>}
            <span className="flex-1" />
            {!tool.isError && !!added && <span className="shrink-0 text-added">+{added}</span>}
            {!tool.isError && !!removed && <span className="shrink-0 text-removed">−{removed}</span>}
            {/* How long it ran, or has run so far; unknown when it was cut short. VI: Đã chạy bao lâu, hoặc tới giờ đã chạy bao lâu; không rõ khi bị ngắt. */}
            {!!tool.startedAt && (!!tool.endedAt || !tool.done) && (
               <span className="shrink-0 pl-2 text-2xs text-muted-foreground tabular-nums" data-took>
                  {took((tool.endedAt ?? Date.now()) - tool.startedAt)}
               </span>
            )}
            {open ? (
               <ChevronDown className="size-3.5 shrink-0" />
            ) : (
               <ChevronRight className="size-3.5 shrink-0 opacity-0 group-hover/tool:opacity-100" />
            )}
         </button>
         {shot && (
            <span className="pl-6" data-page-shot>
               <AttachmentChip file={{ name: 'page.png', path: shot, mime: 'image/png', size: 0 }} />
            </span>
         )}
         {open && (
            <div className="flex flex-col gap-1.5 pl-6">
               <ToolDetail name={tool.name} input={tool.input} root={root} />
               {tool.result && (
                  <pre
                     className={cn(
                        'max-h-60 overflow-auto rounded-lg border border-border px-3 py-2 font-mono text-[12px] whitespace-pre-wrap select-text',
                        tool.isError && 'text-destructive'
                     )}
                  >
                     {tool.result}
                  </pre>
               )}
            </div>
         )}
      </div>
   );
}

// The files a turn changed, each once with every change made to it, in the order first touched; its subagents' too. Writing a
// file counts all its lines as added, since the record does not hold what stood there before.
// VI: Các file mà một lượt đã đổi, mỗi file một lần kèm mọi thay đổi của nó, theo thứ tự chạm đầu tiên; gồm cả của subagent. Ghi
// VI: một file thì tính mọi dòng là thêm, vì bản ghi không giữ nội dung cũ.
const WRITES = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
export function filesChanged(records: ChatRecord[], root?: string) {
   const files = new Map<string, { added: number; removed: number; parts: Pick<Tool, 'name' | 'input'>[] }>();
   for (const record of records) {
      if (record.kind !== 'tool' || !record.done || record.isError) continue;
      const parts = record.name === 'Patch' ? patchChanges(record.input).map((change) => ({ name: 'Patch', input: { changes: [change] } }))
         : WRITES.has(record.name) ? [record] : [];
      for (const { name, input } of parts) {
         const { target, added = 0, removed = 0 } = describeTool(name, input, root);
         if (!target) continue;
         const file = files.get(target) ?? { added: 0, removed: 0, parts: [] };
         files.set(target, { added: file.added + added, removed: file.removed + removed, parts: [...file.parts, { name, input }] });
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
