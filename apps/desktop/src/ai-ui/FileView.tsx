// A file tab (DTD-2015): code in colour with quick editing, Markdown drawn as the chat draws it, pictures, and PDFs in a
// page of their own. A save never goes over a file that changed meanwhile, for example by an agent.
// VI: Tab file (DTD-2015): code tô màu và sửa nhanh, Markdown vẽ như trong chat, ảnh, và PDF trong một trang riêng. Lưu không
// VI: bao giờ đè lên file đã đổi trong lúc đó, ví dụ do agent.
import { Code, ExternalLink, Eye, FileCode2, Pencil, RefreshCw, Save, Scan, Search } from 'lucide-react';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CodeLine } from '../ai/quote';
import type { OpenedFile, Tab } from '../ai/types';
import { api } from './api';
import { FileFolder, Markdown, OpenFile } from './chat/Markdown';
import { CodeRows, diffLines, QuoteButton, reasonOf } from './CodeView';
import { changeEdit, dropEdit, isDirty, saveEdit, setEdit, useEdits } from './edits';
import { Guest } from './Guest';
import { Explorer } from './RightPanels';
import { findInTab, isGit, showProblem, useSay } from './store';
import { InTile, PaneBar, Views } from './Tile';
import { cn, IconButton } from './ui';

const CHECKER = { background: 'repeating-conic-gradient(color-mix(in srgb, var(--foreground) 7%, transparent) 0 25%, transparent 0 50%) 0 0 / 20px 20px' };
const save = navigator.userAgent.includes('Macintosh') ? '⌘S' : 'Ctrl S';
const sizeOf = (bytes: number) => (bytes < 1000 ? `${bytes} B` : bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);
const numbered = (text: string): CodeLine[] => text.split('\n').map((line, index) => ({ kind: 'same', text: line, now: index + 1 }));

const barButton = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border px-2 font-medium text-foreground hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50';

function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, string, ReactNode?][]; onChange: (value: T) => void }) {
   if (useContext(InTile)) return <Views value={value} options={options} onChange={onChange} />;
   return (
      <span className="inline-flex shrink-0 overflow-hidden rounded-md border border-border">
         {options.map(([one, label]) => (
            <button
               key={one}
               type="button"
               aria-pressed={one === value}
               onClick={() => onChange(one)}
               className={cn('h-[22px] px-2 hover:bg-foreground/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', one === value && 'bg-pill-active text-foreground')}
            >
               {label}
            </button>
         ))}
      </span>
   );
}

export function FileView({ tab, visible, onQuote }: { tab: Tab; visible: boolean; onQuote: (quote: string) => void }) {
   const say = useSay();
   const path = tab.path!;
   const svg = /\.svg$/i.test(path);
   const drawable = svg || /\.(?:md|markdown)$/i.test(path);
   const [file, setFile] = useState<OpenedFile>();
   const [problem, setProblem] = useState('');
   // Opened at a line, the line is what to see. VI: Mở tới một dòng thì dòng đó là thứ cần thấy.
   const [source, setSource] = useState(!!tab.location);
   const [fit, setFit] = useState<'fit' | 'full'>('fit');
   const [natural, setNatural] = useState('');
   const [compared, setCompared] = useState<CodeLine[]>();
   const [busy, setBusy] = useState(false);
   const edit = useEdits((edits) => edits[tab.id]);
   const body = useRef<HTMLDivElement>(null);
   const box = useRef<HTMLTextAreaElement>(null);
   const start = useRef<{ at: number; preventScroll: boolean }>(undefined);
   const asText = svg && source;
   const text = file?.kind === 'text' ? file.text : undefined;
   const lines = useMemo(() => (text === undefined ? undefined : numbered(text)), [text]);

   const twice = useRef<ReturnType<typeof setTimeout>>(undefined);
   const asked = useRef(0);
   const reading = useRef<Promise<OpenedFile | undefined>>(undefined);
   const load = () => {
      const turn = ++asked.current;
      setProblem('');
      reading.current = api.files.open(tab.worktreeId, path, asText).then(
         (opened) => {
            if (turn !== asked.current) return opened;
            // The same text keeps its rows, so a tab shown again is not drawn again. VI: Chữ không đổi thì giữ các dòng, nên tab hiện lại không bị vẽ lại.
            setFile((before) => (before?.kind === 'text' && opened.kind === 'text' && before.version === opened.version && before.text === opened.text ? before : opened));
            return opened;
         },
         (cause) => {
            if (turn === asked.current) {
               setFile(undefined);
               setProblem(reasonOf(cause));
            }
            return undefined;
         }
      );
   };
   useEffect(() => {
      if (visible) load();
   }, [visible, tab.id, asText]);
   useEffect(() => {
      if (tab.location) setSource(true);
   }, [tab.location]);

   // Right after a save the rows are still the old ones, so the edit begins from the read under way.
   // VI: Ngay sau khi lưu, các dòng vẫn là bản cũ, nên việc sửa bắt đầu từ lần đọc đang chạy.
   const begin = async (line?: number) => {
      const file = await reading.current;
      if (file?.kind !== 'text' || !file.editable || useEdits.getState()[tab.id]) return;
      setSource(true);
      start.current = {
         at: line === undefined ? 0 : file.text.split('\n').slice(0, line).join('\n').length + (line ? 1 : 0),
         preventScroll: line !== undefined,
      };
      setEdit({ tab, base: file.text, text: file.text, version: file.version });
   };
   // The caret is placed before the box is first seen: later, it would move under what is already being typed.
   // VI: Đặt con trỏ trước khi ô soạn hiện ra: muộn hơn thì con trỏ sẽ nhảy trong lúc người dùng đã bắt đầu gõ.
   useLayoutEffect(() => {
      if (!edit || !start.current) return;
      const { at, preventScroll } = start.current;
      start.current = undefined;
      box.current?.focus({ preventScroll });
      box.current?.setSelectionRange(at, at);
   }, [edit]);
   const leave = () => {
      setCompared(undefined);
      dropEdit(tab.id);
      load();
   };
   const write = (over = false) => {
      if (busy) return;
      setBusy(true);
      void saveEdit(tab.id, over)
         .then((saved) => {
            if (!saved) return;
            setCompared(undefined);
            load();
         }, showProblem)
         .finally(() => setBusy(false));
   };
   const compare = () =>
      void api.files.compare(tab.worktreeId, path, edit!.text).then((diff) => setCompared(diffLines(diff)), showProblem);
   const outside = (
      <button type="button" className={barButton} onClick={() => void api.files.openOutside(tab.worktreeId, path).catch(showProblem)}>
         <ExternalLink className="size-3" />
         {say({ vi: 'Mở bên ngoài', en: 'Open outside' })}
      </button>
   );
   const dirty = isDirty(edit);
   const preview = drawable && !source && !edit;
   const inTile = !!useContext(InTile);
   const marks = useMarks(tab.worktreeId, inTile && visible);
   const icon = 'size-7 [&_svg]:size-[17px]';

   return (
      <div data-file={path} data-pane={tab.id} className="@container absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <PaneBar named={false} className="h-8 flex-nowrap! py-0">
            {inTile && <FileCode2 className="size-[18px] shrink-0 text-hot" />}
            {inTile && <strong title={path} dir="rtl" className="min-w-0 truncate text-sm font-medium text-foreground"><bdi>{path}</bdi></strong>}
            <span className="min-w-0 flex-1 truncate font-mono">
               {!inTile && path}
               {file && file.kind !== 'text' && ` · ${natural ? `${natural} · ` : ''}${sizeOf(file.size)}`}
            </span>
            {edit ? (
               <>
                  {dirty && <span>{say({ vi: 'Chưa lưu', en: 'Unsaved' })}</span>}
                  <button type="button" className={barButton} disabled={busy} onClick={leave}>
                     {dirty ? say({ vi: 'Bỏ thay đổi', en: 'Discard' }) : say({ vi: 'Xong', en: 'Done' })}
                  </button>
                  <button type="button" className={cn(barButton, inTile && 'hidden', 'border-transparent bg-primary text-primary-foreground hover:bg-primary/90')} disabled={busy || !dirty || edit.conflict !== undefined} onClick={() => write()}>
                     {say({ vi: 'Lưu', en: 'Save' })} <kbd className="font-mono opacity-70">{save}</kbd>
                  </button>
                  {inTile && <IconButton label={say({ vi: `Lưu (${save})`, en: `Save (${save})` })} className={icon} disabled={busy || !dirty || edit.conflict !== undefined} onClick={() => write()}><Save /></IconButton>}
               </>
            ) : (
               <>
                  <span className="contents @max-[300px]/tile:hidden">
                     {drawable && (file?.kind === 'text' || file?.kind === 'picture') && (
                        <Choice
                           value={source ? 'source' : 'preview'}
                           options={[['preview', say({ vi: 'Xem trước', en: 'Preview' }), <Eye />], ['source', say({ vi: 'Mã nguồn', en: 'Source' }), <Code />]]}
                           onChange={(value) => setSource(value === 'source')}
                        />
                     )}
                     {file?.kind === 'picture' && (
                        <Choice value={fit} options={[['fit', say({ vi: 'Vừa khung', en: 'Fit' }), <Scan />], ['full', '100%']]} onChange={setFit} />
                     )}
                     {file?.kind === 'pdf' && outside}
                     {file?.kind === 'text' && !preview && (
                        <QuoteButton body={body} tab={tab} lines={lines} visible={visible} onQuote={onQuote} onProblem={setProblem} />
                     )}
                  </span>
                  {inTile && file?.kind === 'text' && <IconButton label={say({ vi: 'Tìm trong file này', en: 'Find in this file' })} className={cn(icon, '@max-[330px]/tile:hidden')} onClick={findInTab}><Search /></IconButton>}
                  {inTile && file?.kind === 'text' && file.editable && <IconButton label={say({ vi: 'Sửa', en: 'Edit' })} className={icon} onClick={() => void begin()}><Pencil /></IconButton>}
                  {!inTile && file?.kind === 'text' && file.editable && (
                     <button type="button" className={barButton} onClick={() => void begin()}>
                        <Pencil className="size-3" />
                        {say({ vi: 'Sửa', en: 'Edit' })}
                     </button>
                  )}
                  <IconButton label={say({ vi: 'Tải lại', en: 'Reload' })} onClick={load} className={cn('size-6', inTile && 'tile-more @max-[420px]/tile:hidden')}>
                     <RefreshCw />
                  </IconButton>
               </>
            )}
         </PaneBar>
         {edit?.conflict !== undefined && (
            <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-agent-question/10 px-3 py-1.5 text-[13px]">
               <span className="min-w-52 flex-1">
                  <b>{edit.conflict ? say({ vi: 'File này đã đổi trên đĩa', en: 'This file changed on disk' }) : say({ vi: 'File này không còn trên đĩa', en: 'This file is gone from disk' })}</b>
                  {say({ vi: ' trong lúc bạn sửa, ví dụ do agent. Chưa ghi đè gì.', en: ' while you were editing, for example by an agent. Nothing was overwritten.' })}
               </span>
               <button type="button" className={barButton} onClick={() => (compared ? setCompared(undefined) : compare())}>
                  {compared ? say({ vi: 'Quay lại sửa', en: 'Back to editing' }) : say({ vi: 'So sánh', en: 'Compare' })}
               </button>
               <button type="button" className={barButton} disabled={busy} onClick={leave}>{say({ vi: 'Dùng file trên đĩa', en: 'Use the file on disk' })}</button>
               <button type="button" className={cn(barButton, 'text-destructive!')} disabled={busy} onClick={() => write(true)}>
                  {say({ vi: 'Ghi đè bằng bản của tôi', en: 'Overwrite with mine' })}
               </button>
            </div>
         )}
         <div className="flex min-h-0 flex-1">
         {/* The files beside it when the tile is wide enough, as in the mockup. VI: Các file ở bên cạnh khi ô đủ rộng, như mockup. */}
         {inTile && visible && (
            <nav aria-label={say({ vi: 'Các file', en: 'Files' })} className="hidden w-[190px] shrink-0 border-r border-border px-1.5 text-[13px] @[560px]:flex">
               <Explorer worktreeId={tab.worktreeId} current={path} marks={marks} />
            </nav>
         )}
         <div
            data-find
            className={cn('relative min-h-0 min-w-0 flex-1 overflow-auto', !preview && 'py-2 font-mono text-[12px] leading-5 select-text')}
            style={file?.kind === 'picture' && !edit ? CHECKER : undefined}
         >
            {problem && !edit && <p className="px-4 font-sans text-muted-foreground">{problem}</p>}
            {compared ? (
               <CodeRows path={path} lines={compared} diff visible={visible} body={body} />
            ) : edit ? (
               <div className="flex w-max min-w-full">
                  <pre aria-hidden className="m-0 w-12 shrink-0 pr-3 text-right text-muted-foreground/60 select-none">
                     {edit.text.split('\n').map((_line, index) => index + 1).join('\n')}
                  </pre>
                  <div className="relative ml-4 flex flex-1">
                  {/* The same text behind the box, for Find to mark. VI: Cùng chữ đó ở sau ô soạn, để ô Tìm đánh dấu. */}
                  <pre aria-hidden className="pointer-events-none absolute inset-0 m-0 font-[inherit] text-transparent">{edit.text}</pre>
                  <textarea
                     ref={box}
                     value={edit.text}
                     readOnly={busy}
                     spellCheck={false}
                     wrap="off"
                     aria-label={path}
                     onChange={(event) => changeEdit(tab.id, { text: event.target.value })}
                     onKeyDown={(event) => {
                        if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 's') return;
                        event.preventDefault();
                        if (dirty && edit.conflict === undefined) write();
                     }}
                     className="relative m-0 block flex-1 resize-none overflow-hidden border-0 bg-transparent p-0 pr-6 font-mono text-[12px] leading-5 whitespace-pre outline-none [field-sizing:content]"
                  />
                  </div>
               </div>
            ) : file?.kind === 'picture' ? (
               <div className={cn('flex p-4', fit === 'fit' ? 'size-full items-center justify-center' : 'min-h-full w-max min-w-full items-center justify-center')}>
                  <img
                     src={file.data}
                     alt={path}
                     onLoad={({ currentTarget }) => setNatural(`${currentTarget.naturalWidth} × ${currentTarget.naturalHeight}`)}
                     onError={() => setProblem(say({ vi: 'Không đọc được ảnh này.', en: 'This picture cannot be read.' }))}
                     className={cn(fit === 'fit' ? 'max-h-full max-w-full object-contain' : 'max-w-none')}
                  />
               </div>
            ) : file?.kind === 'pdf' ? (
               <Guest partition="flowie-pdf" onReady={(guest) => void api.files.showPdf(tab.worktreeId, path, guest).catch((cause) => setProblem(reasonOf(cause)))} />
            ) : file?.kind === 'large' ? (
               <div className="flex flex-col items-start gap-2 px-4 font-sans">
                  <p className="m-0 text-muted-foreground">{say({ vi: 'File quá lớn để hiện ở đây.', en: 'This file is too large to show here.' })}</p>
                  {outside}
               </div>
            ) : preview && text !== undefined ? (
               <div className="mx-auto max-w-[760px] px-7 py-4 text-[14px]">
                  <OpenFile.Provider value={tab.worktreeId}>
                     <FileFolder.Provider value={path.split('/').slice(0, -1).join('/')}>
                        <Markdown text={text} />
                     </FileFolder.Provider>
                  </OpenFile.Provider>
               </div>
            ) : (
               lines && (
                  <div
                     // A third click picks the whole line, so a double click waits a moment. VI: Bấm lần thứ ba là chọn cả dòng, nên bấm đúp chờ một chút.
                     onClick={({ detail, target }) => {
                        clearTimeout(twice.current);
                        const row = detail === 2 && (target as HTMLElement).closest<HTMLElement>('[data-row]');
                        if (row) twice.current = setTimeout(() => void begin(Number(row.dataset.row)), 300);
                     }}
                  >
                     <CodeRows path={path} lines={lines} location={tab.location} visible={visible} body={body} />
                  </div>
               )
            )}
         </div>
         </div>
      </div>
   );
}

// The files changed since the last commit, read again while the tile is seen. VI: Các file đã đổi từ commit gần nhất, đọc lại khi ô đang hiện.
function useMarks(worktreeId: string, on: boolean) {
   const [marks, setMarks] = useState<Set<string>>();
   useEffect(() => {
      if (!on || !isGit(worktreeId)) return;
      const read = () => void api.git.status(worktreeId).then(({ staged, unstaged }) => setMarks(new Set([...staged, ...unstaged].map(({ path }) => path))), () => {});
      read();
      const timer = setInterval(read, 5000);
      return () => clearInterval(timer);
   }, [worktreeId, on]);
   return marks;
}
