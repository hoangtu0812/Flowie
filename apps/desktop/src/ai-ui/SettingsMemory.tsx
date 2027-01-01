// Settings › Memory (DTD-2466): the person's notes that every agent reads, SOUL.md for the whole app and one MEMORY.md for each project
// (ai/memory.ts), line by line or as the file. A refused line stays in its box with the reason under it, and what is being typed is kept
// while the person looks at another book or leaves the page. Lines are shown as plain text, never drawn as Markdown.
// VI: Settings › Bộ nhớ (DTD-2466): sổ nhớ của người dùng mà mọi agent đọc, SOUL.md cho cả app và mỗi dự án một MEMORY.md (ai/memory.ts), xem
// VI: theo từng dòng hoặc cả file. Dòng bị từ chối vẫn nằm trong ô kèm lý do ngay dưới, và chữ đang gõ được giữ khi người dùng xem sổ khác hay rời
// VI: trang. Các dòng hiện đúng chữ thô, không bao giờ được vẽ theo Markdown.
import { BookText, Brain, Check, Copy, Lock, Pencil, Plus, Search, Trash2, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import type { MemoryBook, MemoryLine } from '../ai/memory';
import type { ChatState } from '../ai/types';
import { api, RequestFailed } from './api';
import { deskFor } from './desk-of';
import { projectsOf } from './project-desks';
import { CARD, FIELD, Segments, type Words } from './settings-ui';
import { openSettings, showProblem, useApp, useSay } from './store';
import { Button, cn, IconButton, Leave } from './ui';

export const MEMORY_TEXT = {
   book: { vi: 'Sổ', en: 'Book' },
   shared: { vi: 'Chung · SOUL.md', en: 'Shared · SOUL.md' },
   perProject: { vi: 'Theo dự án · MEMORY.md', en: 'Per project · MEMORY.md' },
   project: { vi: 'Dự án', en: 'Project' },
   sharedAbout: { vi: 'Đúng với mọi dự án: cách trả lời, cách làm việc, nguyên tắc.', en: 'True for every project: how to answer, how to work, principles.' },
   full: { vi: 'Mức đầy của sổ', en: 'How full the book is' },
   search: { vi: 'Tìm trong sổ này', en: 'Search this book' },
   none: { vi: 'Không có dòng nào khớp.', en: 'No line matches.' },
   view: { vi: 'Cách xem', en: 'View' },
   lines: { vi: 'Từng dòng', en: 'Lines' },
   file: { vi: 'File Markdown', en: 'Markdown file' },
   copy: { vi: 'Chép', en: 'Copy' },
   copied: { vi: 'Đã chép', en: 'Copied' },
   add: { vi: 'Thêm dòng', en: 'Add line' },
   newLine: { vi: 'Dòng mới', en: 'New line' },
   oneThing: { vi: 'Một điều cần nhớ, một câu', en: 'One thing to remember, one sentence' },
   addToBook: { vi: 'Thêm vào sổ', en: 'Add to the book' },
   editLine: { vi: 'Sửa dòng', en: 'Edit line' },
   edit: { vi: 'Sửa', en: 'Edit' },
   delete: { vi: 'Xoá', en: 'Delete' },
   cancel: { vi: 'Huỷ', en: 'Cancel' },
   save: { vi: 'Lưu', en: 'Save' },
   isFull: { vi: 'Sổ đầy. Agent vẫn đọc cả sổ, nhưng không thêm được dòng mới: xoá hoặc gộp vài dòng cũ.', en: 'This book is full. Agents still read all of it, but no line can be added: delete or merge some old ones.' },
   damaged: { vi: 'Không đọc được file này nên agent chưa nhận sổ. Khi bạn thêm dòng, Flowie giữ file cũ dưới tên khác rồi tạo file mới.', en: 'This file cannot be read, so agents are not given the book. When you add a line, Flowie keeps the old file under another name and makes a new one.' },
   write: { vi: 'Ghi điều agent không tự đọc được từ mã, AGENTS.md hay bảng task. Vài gợi ý:', en: 'Write what an agent cannot read from the code, AGENTS.md or the task board. Some ideas:' },
   again: { vi: 'Đọc lại', en: 'Read again' },
   whenRead: { vi: 'Phiên mới nhận sổ ngay. Chat đang mở giữ bản cũ tới khi agent của nó mở lại, ví dụ sau khi bạn đóng rồi mở lại chat.', en: 'A new session gets the book at once. An open chat keeps its copy until its agent opens again, for example after you close the chat and open it again.' },
   terminals: { vi: 'Trong ô Terminal, Claude Code và OpenCode do Flowie mở có đọc sổ. Codex, Antigravity và agent bạn tự gõ lệnh để mở thì chưa.', en: 'In a Terminal tile, Claude Code and OpenCode opened by Flowie read the books. Codex, Antigravity and an agent you start by typing its command do not yet.' },
   here: { vi: 'Hai file này nằm trên máy này và không tự đồng bộ sang máy khác.', en: 'These files are on this computer and are not synced to another one.' },
} satisfies Record<string, Words>;
// What a project's first lines may be about; each only fills the box. VI: Những dòng đầu của một dự án có thể nói về điều gì; mỗi gợi ý chỉ điền vào ô.
const EXAMPLES: Words[] = [
   { vi: 'Mục tiêu của dự án này là gì, cho ai dùng.', en: 'What this project is for, and who uses it.' },
   { vi: 'Cách chạy và kiểm tra: lệnh nào, dữ liệu mẫu ở đâu.', en: 'How to run and check it: which command, where sample data is.' },
   { vi: 'Một quyết định đã chốt, kèm lý do.', en: 'A decision already made, and why.' },
];
// From this many characters left a book counts as full. VI: Còn lại từng này ký tự thì sổ tính là đầy.
const NEARLY = 80;
const SHARED = 'soul';
const fileOf = (book: string) => (book === SHARED ? 'SOUL.md' : 'MEMORY.md');
const linesWord = (count: number): Words => ({ vi: `${count} dòng`, en: `${count} line${count === 1 ? '' : 's'}` });

// `drafts`: the open boxes of each book by line, '' for a new one. `gone`: the line just deleted. `fresh`: the line just written.
// VI: `drafts`: các ô đang mở của từng sổ theo dòng, '' là dòng mới. `gone`: dòng vừa xoá. `fresh`: dòng vừa ghi.
type Draft = { text: string; wrong?: Words };
type Notes = {
   book: string;
   project?: string;
   books: Record<string, MemoryBook | undefined>;
   drafts: Record<string, Record<string, Draft>>;
   wrong?: Words;
   gone?: { book: string; id: string };
   fresh?: string;
};
const useNotes = create<Notes>(() => ({ book: SHARED, books: {}, drafts: {} }));
const choose = (book: string) => useNotes.setState({ book, wrong: undefined, ...(book !== SHARED && { project: book }) });
export const openMemory = (book: string) => (choose(book), openSettings('memory'));

const wordsOf = (cause: unknown): Words => {
   const { vi, en, detail = String(cause) } = cause instanceof RequestFailed ? cause.failure : ({} as Partial<RequestFailed['failure']>);
   return { vi: vi ?? detail, en: en ?? detail };
};
const read = (book: string) =>
   api.memory.read(book).then(
      (found) => useNotes.setState(({ books }) => ({ books: { ...books, [book]: found }, wrong: undefined })),
      (cause) => useNotes.setState({ wrong: wordsOf(cause) })
   );
const setDraft = (book: string, id: string, draft?: Draft) =>
   useNotes.setState(({ drafts }) => {
      const { [id]: _, ...others } = drafts[book] ?? {};
      return { drafts: { ...drafts, [book]: draft ? { ...others, [id]: draft } : others } };
   });
// The book as it is once written. A deletion in it can no longer be undone, as the daemon has it. VI: Sổ sau khi ghi. Lần xoá trong sổ đó không hoàn tác được nữa, đúng như ở daemon.
const keep = (book: string, now: MemoryBook, fresh?: string) =>
   useNotes.setState(({ books, gone }) => ({ books: { ...books, [book]: now }, gone: gone?.book === book ? undefined : gone, fresh }));
// Once what was just changed is drawn. VI: Khi phần vừa đổi đã được vẽ.
const focusOn = (...places: string[]) => requestAnimationFrame(() => places.map((one) => document.querySelector<HTMLElement>(`[data-memory] ${one}`)).find((one) => one && !one.matches(':disabled'))?.focus());

async function remove(book: string, id: string, next?: string) {
   try {
      keep(book, await api.memory.remove(book, id));
      useNotes.setState({ gone: { book, id } });
      focusOn(...(next ? [`[data-line="${next}"] button:last-of-type`] : []), '[data-add] button', 'input');
   } catch (cause) {
      showProblem(cause);
      void read(book);
   }
}
async function undo({ book, id }: { book: string; id: string }) {
   try {
      keep(book, await api.memory.restore(book, id), id);
   } catch (cause) {
      useNotes.setState({ gone: undefined });
      showProblem(cause);
      void read(book);
   }
}

const Notice = ({ bad, icon, children }: { bad?: boolean; icon: ReactNode; children: ReactNode }) => (
   <div
      role={bad ? 'alert' : undefined}
      className={cn(
         'flex items-start gap-2.5 rounded-[10px] border px-3 py-2 text-[12.5px] leading-[18px] [&_svg]:mt-px [&_svg]:size-4 [&_svg]:shrink-0',
         bad ? 'border-destructive/35 bg-destructive/9 [&_svg]:text-destructive' : 'border-agent-question/30 bg-agent-question/9 [&_svg]:text-agent-question'
      )}
   >
      {icon}
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
   </div>
);

// The box of a new line, or of one being changed. `lost`: the line it was opened for is no longer in the book, so its words go in as a new one.
// VI: Ô của dòng mới, hoặc của dòng đang sửa. `lost`: dòng mà ô này mở ra để sửa không còn trong sổ, nên chữ sẽ được thêm thành dòng mới.
function Box({ book, id, draft: { text, wrong }, lost }: { book: string; id: string; draft: Draft; lost?: boolean }) {
   const say = useSay();
   const box = useRef<HTMLTextAreaElement>(null);
   const [busy, setBusy] = useState(false);
   const adds = !id || lost;
   useEffect(() => {
      const one = box.current!;
      one.focus();
      one.setSelectionRange(one.value.length, one.value.length);
   }, []);
   const back = (line?: string) => focusOn(...(line ? [`[data-line="${line}"] button`] : []), '[data-add] button', 'input');
   const save = async () => {
      if (busy) return;
      setBusy(true);
      try {
         const now = await (adds ? api.memory.add(book, text) : api.memory.edit(book, id, text));
         const line = adds ? now.lines.at(-1)?.id : id;
         setDraft(book, id);
         keep(book, now, line);
         back(adds ? undefined : id);
      } catch (cause) {
         setDraft(book, id, { text, wrong: wordsOf(cause) });
         setBusy(false);
         box.current?.focus();
      }
   };
   const cancel = () => {
      setDraft(book, id);
      back(lost ? undefined : id);
   };
   return (
      <div data-box={id || 'new'} className="people-fresh flex flex-col gap-1.5 py-2.5 pr-2 pl-3.5">
         <textarea
            ref={box}
            value={text}
            readOnly={busy}
            aria-label={say(adds ? MEMORY_TEXT.newLine : MEMORY_TEXT.editLine)}
            aria-invalid={!!wrong}
            placeholder={say(MEMORY_TEXT.oneThing)}
            onChange={(event) => setDraft(book, id, { text: event.target.value })}
            onKeyDown={(event) => {
               // Enter also ends a word being composed, as Vietnamese keyboards do. VI: Enter còn dùng để chốt chữ đang ghép, như các bộ gõ tiếng Việt.
               if (event.nativeEvent.isComposing) return;
               if (event.key === 'Enter' && !event.shiftKey) (event.preventDefault(), void save());
               if (event.key === 'Escape') (event.stopPropagation(), cancel());
            }}
            className="block min-h-[54px] w-full resize-y rounded-lg border border-border bg-background/55 px-2.5 py-2 text-[13px] leading-normal [field-sizing:content] outline-none placeholder:text-muted-foreground focus:border-ring"
         />
         {wrong && <Notice bad icon={<Lock />}>{say(wrong)}</Notice>}
         <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={cancel}>{say(MEMORY_TEXT.cancel)}</Button>
            <Button primary disabled={busy} onClick={() => void save()}>{say(adds ? MEMORY_TEXT.addToBook : MEMORY_TEXT.save)}</Button>
         </div>
      </div>
   );
}

function Found({ text, query }: { text: string; query: string }) {
   const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
   if (at < 0) return text;
   return <>{text.slice(0, at)}<mark className="rounded-[3px] bg-find text-inherit">{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>;
}

function Line({ book, line: { id, text, date, from }, next, query }: { book: string; line: MemoryLine; next?: string; query: string }) {
   const say = useSay();
   const row = useRef<HTMLDivElement>(null);
   const fresh = useNotes((state) => state.fresh === id);
   useEffect(() => {
      if (!fresh) return;
      row.current!.scrollIntoView({ block: 'nearest' });
      const timer = setTimeout(() => useNotes.setState({ fresh: undefined }), 600);
      return () => clearTimeout(timer);
   }, [fresh]);
   return (
      <div ref={row} data-line={id} className={cn('group/line flex items-start gap-3 py-2.5 pr-2 pl-3.5', fresh && 'people-fresh')}>
         <div className="min-w-0 flex-1">
            <div data-words className="select-text [overflow-wrap:anywhere]"><Found text={text} query={query} /></div>
            <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
               {date && `${date.split('-').reverse().join('/')} · `}
               {from
                  ? say({ vi: `đề nghị từ chat “${from}”`, en: `suggested in the chat “${from}”` })
                  : say(date ? { vi: 'bạn viết', en: 'you wrote it' } : { vi: 'bạn viết trong file', en: 'you wrote it in the file' })}
            </div>
         </div>
         <div className="flex opacity-0 group-focus-within/line:opacity-100 group-hover/line:opacity-100">
            <IconButton label={say(MEMORY_TEXT.edit)} onClick={() => setDraft(book, id, { text })}><Pencil /></IconButton>
            <IconButton label={say(MEMORY_TEXT.delete)} onClick={() => void remove(book, id, next)}><Trash2 /></IconButton>
         </div>
      </div>
   );
}

function Meter({ used, limit, full }: { used: number; limit: number; full: boolean }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const shown = (count: number) => count.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');
   return (
      <div role="meter" aria-label={say(MEMORY_TEXT.full)} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} aria-valuetext={`${shown(used)} / ${shown(limit)}`} className={cn('flex items-center gap-2 text-xs tabular-nums', full ? 'text-agent-question' : 'text-muted-foreground')}>
         <span className="block h-1 w-[120px] overflow-hidden rounded-full bg-foreground/11">
            <span className={cn('block h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300', full ? 'bg-agent-question' : 'bg-foreground/55')} style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
         </span>
         {shown(used)} / {shown(limit)} {say({ vi: 'ký tự', en: 'characters' })}
      </div>
   );
}

function MarkdownFile({ name, text }: { name: string; text: string }) {
   const say = useSay();
   const [copied, setCopied] = useState(false);
   useEffect(() => {
      if (!copied) return;
      const timer = setTimeout(() => setCopied(false), 2000);
      return () => clearTimeout(timer);
   }, [copied]);
   return (
      <div data-file className="overflow-hidden rounded-[10px] border border-border">
         <div className="flex items-center gap-2 border-b border-border py-1.5 pr-1.5 pl-3">
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{name}</span>
            <Button className="h-7 text-xs [&_svg]:size-3.5" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), showProblem)}>
               {copied ? <Check /> : <Copy />}
               {say(copied ? MEMORY_TEXT.copied : MEMORY_TEXT.copy)}
            </Button>
         </div>
         <pre className="m-0 bg-background/60 px-3 py-2.5 font-mono text-xs leading-[18px] whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{text}</pre>
      </div>
   );
}

export function MemorySettings() {
   const say = useSay();
   const projects = useApp((state) => projectsOf(state.listings));
   const desk = useApp((state) => state.activeWorktreeId && deskFor(state, state.activeWorktreeId));
   const { book: asked, project: last, books, drafts: all, wrong } = useNotes();
   const [query, setQuery] = useState('');
   const [asFile, setAsFile] = useState(false);
   // A project taken off the list meanwhile has no book to show. VI: Dự án đã bị bỏ khỏi danh sách thì không còn sổ để hiện.
   const project = projects.find(({ id }) => id === asked);
   const book = project ? project.id : SHARED;
   const theirs = [last, desk].find((one) => projects.some(({ id }) => id === one)) ?? projects[0]?.id;
   // Read again when the person comes back, as they may have changed the file by hand. VI: Đọc lại khi người dùng quay về, vì họ có thể đã sửa file bằng tay.
   useEffect(() => {
      const again = () => void read(book);
      again();
      window.addEventListener('focus', again);
      return () => window.removeEventListener('focus', again);
   }, [book]);
   const go = (to: string) => (choose(to), setQuery(''));
   const notes = books[book];
   const drafts = all[book] ?? {};
   const full = !!notes && notes.used > notes.limit - NEARLY;
   const has = (id: string) => !!notes?.lines.some((line) => line.id === id);
   const lines = notes?.lines.filter(({ id, text }) => drafts[id] || text.toLowerCase().includes(query.toLowerCase())) ?? [];
   const loose = Object.keys(drafts).filter((id) => !has(id));
   const add = (text = '') => setDraft(book, '', drafts[''] ?? { text });
   return (
      <div data-memory={book} className="flex flex-col gap-3">
         <div className="flex flex-wrap items-center gap-2">
            <Segments
               label={say(MEMORY_TEXT.book)}
               value={project ? 'project' : SHARED}
               options={[{ value: SHARED, label: say(MEMORY_TEXT.shared) }, ...(theirs ? [{ value: 'project', label: say(MEMORY_TEXT.perProject) }] : [])]}
               onChange={(value) => go(value === SHARED ? SHARED : theirs!)}
            />
            {project && (
               <select className={cn(FIELD, 'max-w-60')} aria-label={say(MEMORY_TEXT.project)} value={book} onChange={(event) => go(event.target.value)}>
                  {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
               </select>
            )}
         </div>
         <p className="m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {project
               ? say({ vi: `Chỉ phiên của ${project.name} đọc sổ này. Trái với SOUL.md thì theo sổ này.`, en: `Only sessions of ${project.name} read this book. Where it contradicts SOUL.md, this book wins.` })
               : say(MEMORY_TEXT.sharedAbout)}
         </p>
         {wrong && (
            <div className="flex flex-wrap items-center gap-2">
               <div className="min-w-0 flex-1"><Notice bad icon={<TriangleAlert />}>{say(wrong)}</Notice></div>
               <Button onClick={() => void read(book)}>{say(MEMORY_TEXT.again)}</Button>
            </div>
         )}
         {notes && (
            <>
               <div className="flex flex-wrap items-center gap-2">
                  <h2 className="m-0 text-[15px] font-semibold">{fileOf(book)}</h2>
                  <span data-count className="rounded-full bg-foreground/8 px-1.5 text-2xs text-muted-foreground">{say(linesWord(notes.lines.length))}</span>
                  <span className="flex-1" />
                  <Meter used={notes.used} limit={notes.limit} full={full} />
               </div>
               <div className="flex flex-wrap items-center gap-2">
                  <label className="flex h-8 min-w-40 flex-1 items-center gap-2 rounded-lg border border-border px-2.5 text-muted-foreground focus-within:border-foreground/40 [&_svg]:size-3.5">
                     <Search />
                     <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setQuery('')} placeholder={say(MEMORY_TEXT.search)} aria-label={say(MEMORY_TEXT.search)} className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground" />
                  </label>
                  <Segments label={say(MEMORY_TEXT.view)} value={asFile ? 'file' : 'lines'} options={[{ value: 'lines', label: say(MEMORY_TEXT.lines) }, { value: 'file', label: say(MEMORY_TEXT.file) }]} onChange={(value) => setAsFile(value === 'file')} />
                  <span data-add className="contents"><Button primary disabled={full || asFile} onClick={() => add()}><Plus className="size-4" />{say(MEMORY_TEXT.add)}</Button></span>
               </div>
               {full && <Notice icon={<TriangleAlert />}>{say(MEMORY_TEXT.isFull)}</Notice>}
               {notes.damaged && <Notice icon={<TriangleAlert />}>{say(MEMORY_TEXT.damaged)}</Notice>}
               {notes.aside && <Notice icon={<TriangleAlert />}>{say({ vi: `File cũ không đọc được, nay giữ dưới tên ${notes.aside}.`, en: `The old file could not be read and is now kept as ${notes.aside}.` })}</Notice>}
               {asFile ? (
                  <MarkdownFile name={fileOf(book)} text={notes.file} />
               ) : (
                  <div className={CARD}>
                     {loose.map((id) => <Box key={`${book} ${id}`} book={book} id={id} draft={drafts[id]!} lost={!!id} />)}
                     {lines.map((line, at) =>
                        drafts[line.id]
                           ? <Box key={`${book} ${line.id} box`} book={book} id={line.id} draft={drafts[line.id]!} />
                           : <Line key={line.id} book={book} line={line} next={(lines[at + 1] ?? lines[at - 1])?.id} query={query} />
                     )}
                     {!!notes.lines.length && !lines.length && <p role="status" className="m-0 px-3.5 py-2.5 text-muted-foreground">{say(MEMORY_TEXT.none)}</p>}
                     {!notes.lines.length && !loose.length && !notes.damaged && (
                        <div data-empty className="flex flex-col items-center gap-2 px-4 py-6 text-center text-muted-foreground">
                           <BookText className="size-5" />
                           <strong className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                              {project ? say({ vi: `Sổ của ${project.name} đang trống`, en: `The book of ${project.name} is empty` }) : say({ vi: 'Sổ chung đang trống', en: 'The shared book is empty' })}
                           </strong>
                           {project && (
                              <>
                                 <span>{say(MEMORY_TEXT.write)}</span>
                                 <div className="mt-1.5 flex w-full max-w-[460px] flex-col gap-1.5">
                                    {EXAMPLES.map((one) => (
                                       <button key={one.en} type="button" onClick={() => add(say(one))} className="flex min-h-9 items-center gap-2 rounded-[9px] border border-border px-3 py-1.5 text-left text-[13px] text-foreground hover:bg-foreground/5">
                                          <Plus className="size-3.5 shrink-0 text-muted-foreground" />
                                          {say(one)}
                                       </button>
                                    ))}
                                 </div>
                              </>
                           )}
                        </div>
                     )}
                  </div>
               )}
            </>
         )}
         <ul data-facts className="m-0 flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
            {[MEMORY_TEXT.whenRead, MEMORY_TEXT.terminals, MEMORY_TEXT.here].map((one) => <li key={one.en}>{say(one)}</li>)}
         </ul>
      </div>
   );
}

// Says a line was deleted, and puts it back; it stays when the person leaves the page, and while it is pointed at.
// VI: Báo một dòng vừa bị xoá, và trả nó lại; vẫn còn khi người dùng rời trang, và khi con trỏ đang ở trên nó.
export function MemoryNotice() {
   const say = useSay();
   const gone = useNotes((state) => state.gone);
   const [over, setOver] = useState(false);
   useEffect(() => {
      if (!gone || over) return;
      const timer = setTimeout(() => useNotes.setState({ gone: undefined }), 12_000);
      return () => clearTimeout(timer);
   }, [gone, over]);
   if (!gone) return null;
   return createPortal(
      <div data-line-deleted role="status" onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} className="pop-in glass fixed bottom-16 left-1/2 z-50 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2.5 rounded-xl border border-border py-1.5 pr-2 pl-3.5 text-[13px] [--pop-from:14px]">
         {say({ vi: 'Đã xoá một dòng', en: 'Deleted a line' })}
         <Button className="h-7 text-xs" onClick={() => (setOver(false), void undo(gone))}>{say({ vi: 'Hoàn tác', en: 'Undo' })}</Button>
         <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={() => (setOver(false), useNotes.setState({ gone: undefined }))}><X /></IconButton>
         <Leave to={8} />
      </div>,
      document.body
   );
}

// At the head of a chat: what its session was given of each book, as many lines as it had then. Each opens its book.
// VI: Ở đầu chat: phiên đã được đưa gì của mỗi sổ, đúng số dòng lúc đó. Mỗi mục mở sổ của nó.
export function NotesRead({ notes, worktreeId }: { notes: NonNullable<ChatState['notes']>; worktreeId: string }) {
   const say = useSay();
   const project = useApp((state) => projectsOf(state.listings).find(({ id }) => id === deskFor(state, worktreeId)));
   const books = [
      { id: SHARED, name: 'SOUL.md', count: notes.soul },
      { id: project?.id, name: project?.name, count: notes.own },
   ];
   return (
      <div data-notes-read className="flex flex-wrap items-center justify-center gap-1 text-xs text-muted-foreground">
         <Brain className="size-[13px]" />
         {say({ vi: 'Đã đọc sổ:', en: 'Read:' })}
         {books.map(({ id, name, count }) => id && !!count && (
            <button key={id} type="button" onClick={() => openMemory(id)} className="h-[22px] max-w-full truncate rounded-[7px] bg-foreground/8 px-2 hover:bg-foreground/13">
               {name} · {say(linesWord(count))}
            </button>
         ))}
      </div>
   );
}
