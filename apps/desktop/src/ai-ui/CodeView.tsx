// A diff or file tab: read-only, monospaced, with line numbers; added and removed lines tinted as in
// Orca's diff view. Text from files is shown as text, never as markup.
// VI: Tab diff hoặc file: chỉ đọc, chữ đơn cách, có số dòng; dòng thêm và bớt được tô như cách Orca hiện
// VI: diff. Chữ trong file chỉ hiện là chữ, không bao giờ thành markup.
import { MessageSquarePlus, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { numbersOf, quoteOf, type CodeLine } from '../ai/quote';
import type { Tab } from '../ai/types';
import { api, RequestFailed } from './api';
import { colouredLines, drawPieces, type Piece } from './highlight';
import { cn, IconButton } from './ui';
import { useSay } from './store';

// A chat message holds 100,000 characters (src/ai/ipc.ts); half of it is left for the person's own words.
// VI: Một tin nhắn chat chứa 100.000 ký tự (src/ai/ipc.ts); một nửa để dành cho lời của người dùng.
const MOST_QUOTED = 50_000;

function diffLines(text: string): CodeLine[] {
   const lines: CodeLine[] = [];
   let old = 0;
   let now = 0;
   for (const line of text.split('\n')) {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
      if (hunk) {
         old = Number(hunk[1]);
         now = Number(hunk[2]);
         lines.push({ kind: 'hunk', text: line });
      } else if (
         /^(diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename )/.test(line)
      ) {
         lines.push({ kind: 'meta', text: line });
      } else if (line.startsWith('+')) lines.push({ kind: 'add', text: line.slice(1), now: now++ });
      else if (line.startsWith('-')) lines.push({ kind: 'del', text: line.slice(1), old: old++ });
      else if (line || old || now)
         lines.push({ kind: 'same', text: line.slice(1), old: old++, now: now++ });
   }
   return lines.filter(({ kind }) => kind !== 'meta');
}

// The first and last rows of the selection, as places in the list of lines. A selection that ends before the first letter of
// a row, as a triple click leaves it, does not take that row.
// VI: Dòng đầu và cuối của phần đang chọn, theo vị trí trong danh sách dòng. Phần chọn kết thúc trước chữ đầu tiên của một
// VI: dòng, như khi bấm ba lần, thì không lấy dòng đó.
function pickedRows(body: HTMLElement | null) {
   const selection = getSelection();
   if (!body || !selection?.rangeCount || selection.isCollapsed) return undefined;
   const range = selection.getRangeAt(0);
   const rowOf = (node: Node) => {
      const row = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-row]');
      return row && body.contains(row) ? row : undefined;
   };
   const first = rowOf(range.startContainer);
   const last = rowOf(range.endContainer);
   if (!first || !last) return undefined;
   const before = document.createRange();
   before.setStart(last.lastElementChild!, 0);
   before.setEnd(range.endContainer, range.endOffset);
   const from = Number(first.dataset.row);
   const to = Number(last.dataset.row) - (last !== first && !before.toString() ? 1 : 0);
   return { from, to };
}

// Add to chat, shown while lines are picked. It keeps the selection itself, so picking lines does not draw a long file again.
// VI: Đưa vào chat, hiện khi có dòng đang chọn. Nó tự giữ phần chọn, nên chọn dòng không làm vẽ lại cả file dài.
function QuoteButton({
   body,
   tab,
   lines,
   visible,
   onQuote,
   onProblem,
}: {
   body: RefObject<HTMLDivElement | null>;
   tab: Tab;
   lines?: CodeLine[];
   visible: boolean;
   onQuote: (quote: string) => void;
   onProblem: (problem: string) => void;
}) {
   const say = useSay();
   const [picked, setPicked] = useState<{ from: number; to: number }>();
   useEffect(() => {
      if (!visible) return;
      const look = () => setPicked(pickedRows(body.current));
      document.addEventListener('selectionchange', look);
      return () => {
         document.removeEventListener('selectionchange', look);
         setPicked(undefined);
      };
   }, [visible]);
   const chosen = picked && lines?.slice(picked.from, picked.to + 1);
   const numbers = chosen && numbersOf(chosen);
   if (!chosen?.length) return null;
   return (
      <button
         type="button"
         data-quote
         // Pressing it must not clear the selection it is about. VI: Bấm nút không được làm mất chính phần đang chọn.
         onMouseDown={(event) => event.preventDefault()}
         onClick={() => {
            const quote = quoteOf(tab.path!, chosen, tab.contentType === 'diff');
            if (quote.length > MOST_QUOTED) {
               onProblem(say({ vi: 'Đoạn chọn quá dài để đưa vào chat. Hãy chọn ít dòng hơn.', en: 'The selection is too long for a chat. Pick fewer lines.' }));
            } else onQuote(quote);
         }}
         className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 font-medium text-foreground hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring"
      >
         <MessageSquarePlus className="size-3.5" />
         {say({ vi: 'Đưa vào chat', en: 'Add to chat' })}
         {numbers && (
            <span className="font-normal text-muted-foreground">
               {numbers.first === numbers.last ? numbers.first : `${numbers.first}–${numbers.last}`}
            </span>
         )}
      </button>
   );
}

// The pieces before and after a place in the row, for the mark a link jumps to.
// VI: Các đoạn trước và sau một vị trí trong dòng, để đặt dấu mà link nhảy tới.
function splitAt(pieces: Piece[], column: number): [Piece[], Piece[]] {
   const before: Piece[] = [];
   const after: Piece[] = [];
   for (const { text, colours } of pieces) {
      const cut = Math.max(0, Math.min(text.length, column));
      if (cut) before.push({ text: text.slice(0, cut), colours });
      if (cut < text.length) after.push({ text: text.slice(cut), colours });
      column -= text.length;
   }
   return [before, after];
}

export function CodeView({ tab, visible, onQuote }: { tab: Tab; visible: boolean; onQuote: (quote: string) => void }) {
   const say = useSay();
   const [lines, setLines] = useState<CodeLine[]>();
   const coloured = useMemo(() => lines && colouredLines(tab.path!, lines), [lines, tab.path]);
   const body = useRef<HTMLDivElement>(null);
   const [problem, setProblem] = useState('');
   const destination = useRef<HTMLElement>(null);
   const targetLine = lines?.length && tab.location ? Math.min(tab.location.line, lines.length) : undefined;
   const load = () => {
      setProblem('');
      const request =
         tab.contentType === 'diff'
            ? api.git.diff(tab.worktreeId, tab.path!, !!tab.staged).then(diffLines)
            : api.files.read(tab.worktreeId, tab.path!).then((text) =>
                 text.split('\n').map((line, index) => ({
                    kind: 'same' as const,
                    text: line,
                    now: index + 1,
                 }))
              );
      request.then(setLines, (cause) => {
         const failure = cause instanceof RequestFailed ? cause.failure : { detail: String(cause) };
         setProblem(
            (failure.vi && say({ vi: failure.vi, en: failure.en ?? '' })) || failure.detail || ''
         );
      });
   };
   useEffect(load, [tab.id]);
   useEffect(() => {
      if (visible) load();
   }, [visible]);
   useEffect(() => {
      if (visible) destination.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
   }, [lines, tab.location, visible]);
   return (
      <div
         className="absolute inset-0 flex flex-col bg-background"
         style={{ visibility: visible ? 'visible' : 'hidden' }}
      >
         <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate font-mono">
               {tab.path}
               {tab.contentType === 'diff' && (tab.staged ? ' · staged' : ' · working tree')}
            </span>
            <QuoteButton body={body} tab={tab} lines={lines} visible={visible} onQuote={onQuote} onProblem={setProblem} />
            <IconButton
               label={say({ vi: 'Tải lại', en: 'Reload' })}
               onClick={load}
               className="size-6"
            >
               <RefreshCw />
            </IconButton>
         </div>
         <div className="min-h-0 flex-1 overflow-auto py-2 font-mono text-[12.5px] leading-5 select-text">
            {problem && <p className="px-4 text-muted-foreground">{problem}</p>}
            {lines && !lines.length && (
               <p className="px-4 text-muted-foreground">
                  {say({ vi: 'Không có thay đổi.', en: 'No changes.' })}
               </p>
            )}
            <div className="w-max min-w-full" ref={body}>
               {lines?.map((line, index) => {
                  const selected = targetLine !== undefined && line.now === targetLine;
                  const pieces = coloured?.[index] ?? [{ text: line.text, colours: [] }];
                  const [before, after] = selected ? splitAt(pieces, (tab.location?.column ?? 1) - 1) : [pieces, []];
                  return <div
                     key={index}
                     data-row={index}
                     data-target-line={selected ? targetLine : undefined}
                     className={cn(
                        'flex',
                        line.kind === 'add' && 'bg-added/12',
                        line.kind === 'del' && 'bg-removed/12',
                        line.kind === 'hunk' && 'text-muted-foreground',
                        selected && 'bg-unread/10'
                     )}
                  >
                     {tab.contentType === 'diff' && (
                        <span className="w-12 shrink-0 pr-2 text-right text-muted-foreground/60 select-none">
                           {line.old ?? ''}
                        </span>
                     )}
                     <span className="w-12 shrink-0 pr-3 text-right text-muted-foreground/60 select-none">
                        {line.now ?? ''}
                     </span>
                     <span
                        className={cn(
                           'w-4 shrink-0 select-none',
                           line.kind === 'add' && 'text-added',
                           line.kind === 'del' && 'text-removed'
                        )}
                     >
                        {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}
                     </span>
                     <span className="pr-6 whitespace-pre">
                        {drawPieces(before)}
                        {selected && <span ref={destination} className="inline-block" />}
                        {drawPieces(after)}
                     </span>
                  </div>;
               })}
            </div>
         </div>
      </div>
   );
}
