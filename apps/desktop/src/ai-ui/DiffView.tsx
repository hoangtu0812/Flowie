// A diff tab (DTD-2012): the change of a file, or what a commit did to it. Changes not committed yet are staged, taken back or
// discarded by block or by the lines picked; notes on lines gather here until they go into a chat's box together.
// VI: Tab diff (DTD-2012): thay đổi của một file, hoặc một commit đã làm gì với nó. Thay đổi chưa commit được stage, bỏ stage
// VI: hay huỷ theo khối hoặc theo dòng đang chọn; ghi chú trên dòng gom ở đây tới khi cùng đưa vào ô nhập của một chat.
import { FileDiff as FileDiffIcon, MessageSquareShare, RefreshCw, Share2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { diffLines, type CodeLine } from '../ai/quote';
import type { FileDiff, LinesAction, Tab } from '../ai/types';
import { api } from './api';
import { once } from './once';
import { CodeRows, QuoteButton, reasonOf } from './CodeView';
import { dropNotes, isAt, isViewed, notesText, rowOf, saveNote, setViewed, useReview, type Note } from './review';
import { chatFor, confirmIn, quoteInChat, receiver, showFailure, unseen, useApp, useSay } from './store';
import { UndoButton } from './RightPanels';
import { placeName, shareText, useCanShare } from './share';
import { PaneBar, Views } from './Tile';
import { Button, cn, IconButton, useSteady } from './ui';

const MOST_SENT = 50_000;
const small = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50';
const changed = (lines: CodeLine[]) => lines.flatMap(({ kind, raw }) => ((kind === 'add' || kind === 'del') && raw !== undefined ? raw : []));

type Shown = Partial<FileDiff> & { text: string };
const sameDiff = (one?: Shown, other?: Shown) => one?.text === other?.text && one?.mark === other?.mark && one?.undo?.kind === other?.undo?.kind && one?.undo?.what === other?.undo?.what;

export function DiffView({ tab, visible, onQuote }: { tab: Tab; visible: boolean; onQuote: (quote: string) => void }) {
   const say = useSay();
   const { worktreeId, commit } = tab;
   const path = tab.path!;
   const staged = !!tab.staged;
   const place = { worktreeId, path, staged, commit };
   const [diff, setDiff] = useSteady<Shown | undefined>(undefined, sameDiff);
   const [problem, setProblem] = useState('');
   const [busy, setBusy] = useState(false);
   // The note being written, on a row. VI: Ghi chú đang viết, trên một hàng.
   const [writing, setWriting] = useState<{ row: number; note?: Note }>();
   // 'new' hides the lines taken out. VI: 'new' ẩn các dòng bị bỏ.
   const [shows, setShows] = useState<'unified' | 'new'>('unified');
   const body = useRef<HTMLDivElement>(null);
   const lines = useMemo(() => (diff ? diffLines(diff.text) : undefined), [diff?.text]);
   const allNotes = useReview((review) => review.notes);
   const notes = useMemo(() => allNotes.filter((note) => isAt(note, place)), [allNotes, tab.id]);
   const viewed = useReview((review) => isViewed(review, place, diff?.mark ?? ''));

   const canShare = useCanShare();
   const load = useCallback((fresh = false) => {
      const read = (): Promise<FileDiff | { text: string }> => (commit ? api.git.commitDiff(worktreeId, commit, path, tab.from).then((text) => ({ text })) : api.git.diff(worktreeId, path, staged));
      return once(`diff:${tab.id}`, fresh, read).then(
         (next) => {
            setProblem('');
            setDiff(next);
         },
         (cause) => setProblem(reasonOf(cause))
      );
   }, [tab.id]);
   useEffect(() => {
      if (!visible) return;
      void load();
      if (commit) return;
      // An agent may be changing the file meanwhile. VI: Agent có thể đang sửa file trong lúc này.
      const timer = setInterval(() => unseen(worktreeId) || void load(), 5000);
      return () => clearInterval(timer);
   }, [visible, tab.id]);

   const act = async (work: () => Promise<unknown>) => {
      setBusy(true);
      // Lines picked while it runs are the next choice of the person, and stay. VI: Dòng được chọn trong lúc chờ là lựa chọn tiếp theo của người dùng, nên được giữ.
      const ends = () => { const now = getSelection(); return [now?.anchorNode, now?.anchorOffset, now?.focusNode, now?.focusOffset]; };
      const before = ends();
      try {
         await work();
         if (ends().every((end, index) => end === before[index])) getSelection()?.removeAllRanges();
         await load(true);
      } catch (cause) {
         await load(true);
         setProblem(reasonOf(cause));
      } finally {
         setBusy(false);
      }
   };
   const apply = async (action: LinesAction, rows: number[]) => {
      if (busy || !diff?.version) return;
      const { version } = diff;
      if (
         action === 'discard' &&
         !confirmIn(worktreeId, say({ vi: `Huỷ ${rows.length} dòng thay đổi của ${path}?`, en: `Discard ${rows.length} changed line${rows.length === 1 ? '' : 's'} of ${path}?` }))
      ) return;
      await act(() => api.git.rows(worktreeId, path, action, version, rows));
   };
   const actions = (rows: number[], what: { vi: string; en: string }): ReactNode =>
      !commit && !!rows.length && (
         <>
            {staged ? (
               <button type="button" className={small} disabled={busy} onMouseDown={(event) => event.preventDefault()} onClick={() => void apply('unstage', rows)}>
                  {say({ vi: `Bỏ stage ${what.vi}`, en: `Unstage ${what.en}` })}
               </button>
            ) : (
               <>
                  <button type="button" className={small} disabled={busy} onMouseDown={(event) => event.preventDefault()} onClick={() => void apply('stage', rows)}>
                     {say({ vi: `Stage ${what.vi}`, en: `Stage ${what.en}` })}
                  </button>
                  <button type="button" className={small} disabled={busy} onMouseDown={(event) => event.preventDefault()} onClick={() => void apply('discard', rows)}>
                     {say({ vi: `Huỷ ${what.vi}`, en: `Discard ${what.en}` })}
                  </button>
               </>
            )}
         </>
      );
   const hunk = (row: number) => {
      const end = lines!.findIndex(({ kind }, index) => index > row && kind === 'hunk');
      return actions(changed(lines!.slice(row, end < 0 ? undefined : end)), { vi: 'khối', en: 'block' });
   };

   const under = useMemo(() => {
      const rows = new Map<number, ReactNode[]>();
      const put = (row: number, node: ReactNode) => rows.set(row, [...(rows.get(row) ?? []), node]);
      if (!lines) return rows;
      for (const note of notes) {
         if (writing?.note?.id === note.id) continue;
         const row = rowOf(note, lines);
         if (row >= 0) put(row, <NoteCard key={note.id} note={note} onEdit={() => setWriting({ row, note })} />);
      }
      if (writing) {
         const line = lines[writing.row];
         if (line)
            put(
               writing.row,
               <NoteForm
                  key="writing"
                  text={writing.note?.text ?? ''}
                  onCancel={() => setWriting(undefined)}
                  onSave={(text) => {
                     const around = lines.slice(Math.max(0, writing.row - 2), writing.row + 3).filter(({ kind }) => kind !== 'hunk' && kind !== 'meta');
                     saveNote(writing.note ? { ...writing.note, text } : { id: crypto.randomUUID(), ...place, line, around, text });
                     setWriting(undefined);
                  }}
               />
            );
      }
      return rows;
   }, [lines, notes, writing]);
   const lost = lines ? notes.filter((note) => rowOf(note, lines) < 0) : [];
   const onNote = useCallback((row: number) => setWriting({ row }), []);

   const where = commit ? ` · ${commit.slice(0, 9)}` : staged ? ' · staged' : ' · working tree';
   const [added, removed] = (['add', 'del'] as const).map((kind) => lines?.filter((line) => line.kind === kind).length ?? 0);
   const picked = (
      <QuoteButton
         body={body}
         tab={tab}
         lines={lines}
         visible={visible}
         onQuote={onQuote}
         onProblem={setProblem}
         more={(rows) => actions(changed(rows), { vi: 'dòng đã chọn', en: 'selected lines' })}
         nothing={
            !commit && !!lines?.length && (
               <Button disabled className="h-[30px]"><span title={say({ vi: 'Bôi chọn các dòng trong diff trước', en: 'Select lines in the diff first' })}>{staged ? say({ vi: 'Bỏ stage dòng', en: 'Unstage lines' }) : say({ vi: 'Stage dòng', en: 'Stage lines' })}</span></Button>
            )
         }
      />
   );
   const viewedBox = !commit && !!diff?.mark && !!lines?.length && (
      <label className="flex shrink-0 items-center gap-1.5">
         <input type="checkbox" checked={viewed} onChange={(event) => setViewed(place, event.target.checked ? diff.mark : undefined)} />
         {say({ vi: 'Đã xem', en: 'Viewed' })}
      </label>
   );
   const reload = (
      <IconButton label={say({ vi: 'Tải lại', en: 'Reload' })} onClick={() => void load(true)} className="size-6">
         <RefreshCw />
      </IconButton>
   );

   const undo = !commit && diff?.undo && <UndoButton worktreeId={worktreeId} undo={diff.undo} disabled={busy} onUndo={() => void act(() => api.git.undo(worktreeId, diff.undo!))} />;
   return (
      <div
         data-pane={tab.id}
         data-diff={path}
         className="@container absolute inset-0 flex flex-col bg-background"
         style={{ visibility: visible ? 'visible' : 'hidden' }}
      >
         <PaneBar named={false}>
            <FileDiffIcon className="size-[18px] shrink-0 text-hot" />
            <strong title={path} dir="rtl" className="min-w-0 truncate text-sm font-medium text-foreground"><bdi>{path}</bdi></strong>
            <span className="shrink-0 text-[13px]" title={where}>
               {!!added && <span className="text-added">+{added}</span>} {!!removed && <span className="text-removed">−{removed}</span>}
            </span>
            {(staged || commit) && <span className="min-w-0 shrink-9 truncate font-mono">{commit ? commit.slice(0, 9) : 'staged'}</span>}
            <span className="flex-1" />
            <span className="contents @max-[330px]/tile:hidden">{undo}</span>
            {canShare && !!lines?.length && (
               <span className="contents @max-[380px]/tile:hidden">
                  <IconButton label={say({ vi: 'Gửi diff này cho đồng nghiệp…', en: 'Send this diff to a colleague…' })} className="size-6" onClick={() => shareText({ kind: 'diff', name: path.split('/').at(-1)!, head: [placeName(worktreeId), commit?.slice(0, 9)].filter(Boolean).join(' · '), text: diff!.text.trimEnd() })}><Share2 /></IconButton>
               </span>
            )}
            <span className="contents @max-[300px]/tile:hidden">
               <Views value={shows} options={[['unified', 'Unified'], ['new', say({ vi: 'File mới', en: 'New file' })]]} onChange={setShows} />
            </span>
         </PaneBar>
         {problem && <p role="alert" className="m-0 border-b border-border px-4 py-2 text-[13px] text-destructive">{problem}</p>}
         <div data-find className={cn('min-h-0 flex-1 overflow-auto py-1.5 font-mono text-[12px] leading-[21px] select-text [&_[data-kind=hunk]]:bg-foreground/4', shows === 'new' && '[&_[data-kind=del]]:hidden')}>
            {!!lost.length && (
               <div className="px-3 pb-2 font-sans">
                  <p className="m-0 text-muted-foreground">{say({ vi: 'Ghi chú trên các dòng không còn trong diff:', en: 'Notes on lines that are no longer in the diff:' })}</p>
                  {lost.map((note) => (
                     <NoteCard key={note.id} note={note} />
                  ))}
               </div>
            )}
            {lines && !lines.length && !problem && (
               <p className="px-4 text-muted-foreground">
                  {say({ vi: 'Không có thay đổi.', en: 'No changes.' })}
               </p>
            )}
            {lines && <CodeRows path={path} lines={lines} body={body} onNote={onNote} under={under as Map<number, ReactNode>} hunk={commit ? undefined : hunk} />}
         </div>
         <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
            <SendNotes worktreeId={worktreeId} inTile />
            {picked}
            <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">{viewedBox}{reload}</span>
         </div>
      </div>
   );
}

const card = 'sticky left-14 my-1 mr-3 ml-14 flex w-[min(520px,calc(100cqw-80px))] flex-col gap-2 rounded-lg border border-border bg-card px-3 py-2 font-sans text-[13px] whitespace-normal select-text';

function NoteCard({ note, onEdit }: { note: Note; onEdit?: () => void }) {
   const say = useSay();
   const number = note.line.now ?? note.line.old;
   return (
      <div data-note className={card}>
         <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="flex-1">{say({ vi: `Ghi chú của bạn · dòng ${number}`, en: `Your note · line ${number}` })}</span>
            {onEdit && (
               <button type="button" className="hover:text-foreground" onClick={onEdit}>{say({ vi: 'Sửa', en: 'Edit' })}</button>
            )}
            <button type="button" className="hover:text-foreground" onClick={() => dropNotes([note.id])}>{say({ vi: 'Xoá', en: 'Delete' })}</button>
         </div>
         <p className="m-0 break-words whitespace-pre-wrap">{note.text}</p>
      </div>
   );
}

function NoteForm({ text: before, onSave, onCancel }: { text: string; onSave: (text: string) => void; onCancel: () => void }) {
   const say = useSay();
   const [text, setText] = useState(before);
   const save = () => text.trim() && onSave(text.trim());
   return (
      <form
         className={card}
         onSubmit={(event) => {
            event.preventDefault();
            save();
         }}
      >
         <textarea
            autoFocus
            rows={3}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
               if (event.key === 'Escape') onCancel();
               else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save();
               else return;
               event.preventDefault();
            }}
            aria-label={say({ vi: 'Ghi chú', en: 'Note' })}
            placeholder={say({ vi: 'Nói với agent cần đổi gì ở đây', en: 'Tell the agent what to change here' })}
            className="w-full resize-y rounded-md border border-border bg-background px-2 py-1.5 outline-none focus:border-ring"
         />
         <div className="flex justify-end gap-2">
            <Button onClick={onCancel}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary type="submit" disabled={!text.trim()}>{before ? say({ vi: 'Lưu', en: 'Save' }) : say({ vi: 'Thêm ghi chú', en: 'Add note' })}</Button>
         </div>
      </form>
   );
}

// Every note of the worktree goes into the chat's box, for the person to read once more and send.
// VI: Mọi ghi chú của worktree vào ô nhập của chat, để người dùng đọc lại rồi tự gửi.
export function SendNotes({ worktreeId, inTile }: { worktreeId: string; inTile?: boolean }) {
   const say = useSay();
   const notes = useReview((review) => review.notes);
   const mine = notes.filter((note) => note.worktreeId === worktreeId);
   // The chat they would go to. VI: Chat sẽ nhận ghi chú.
   const chat = useApp(() => chatFor(worktreeId));
   if (!mine.length && !inTile) return null;
   const to = chat ? (chat.customLabel ?? chat.label) : say({ vi: 'chat mới', en: 'a new chat' });
   return (
      <button
         type="button"
         data-send-notes
         disabled={!mine.length}
         className={cn('inline-flex items-center bg-primary font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-45', inTile ? 'h-[30px] min-w-0 gap-1.5 rounded-lg px-3 text-[13px]' : 'h-6 max-w-64 shrink-0 gap-1 rounded-md px-2')}
         onClick={() => {
            const text = notesText(mine);
            if (text.length > MOST_SENT) {
               return showFailure({ vi: 'Các ghi chú quá dài cho một tin nhắn. Hãy xoá bớt rồi gửi.', en: 'The notes are too long for one message. Delete some, then send.' });
            }
            quoteInChat(worktreeId, text);
            dropNotes(mine.map(({ id }) => id));
         }}
      >
         <MessageSquareShare className={cn('shrink-0', inTile ? 'size-4' : 'size-3.5')} />
         <span className="truncate">{inTile ? (mine.length ? say({ vi: `Gửi ${mine.length} ghi chú cho ${receiver(worktreeId)}`, en: `Send ${mine.length} comment${mine.length === 1 ? '' : 's'} to ${receiver(worktreeId)}` }) : say({ vi: 'Chưa có ghi chú', en: 'No comments yet' })) : say({ vi: `Đưa ${mine.length} ghi chú vào ${to}`, en: `Send ${mine.length} note${mine.length === 1 ? '' : 's'} to ${to}` })}</span>
      </button>
   );
}
