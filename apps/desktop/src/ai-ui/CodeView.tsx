// The rows of code that diff tabs (DiffView.tsx) and file tabs (FileView.tsx) share: monospaced, with line numbers; added
// and removed lines tinted as in Orca's diff view. Text from files is shown as text, never as markup.
// VI: Các dòng code dùng chung cho tab diff (DiffView.tsx) và tab file (FileView.tsx): chữ đơn cách, có số dòng; dòng thêm và
// VI: bớt được tô như cách Orca hiện diff. Chữ trong file chỉ hiện là chữ, không bao giờ thành markup.
import { MessageSquarePlus, Plus } from 'lucide-react';
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { numbersOf, quoteOf, type CodeLine } from '../ai/quote';
import type { Tab } from '../ai/types';
import { changedWords } from '../ai/words';
import { RequestFailed } from './api';
import { colouredLines, drawPieces, markPieces, type Piece } from './highlight';
import { cn } from './ui';
import { say as sayNow, useSay } from './store';

// A chat message holds 100,000 characters (src/ai/ipc.ts); half of it is left for the person's own words.
// VI: Một tin nhắn chat chứa 100.000 ký tự (src/ai/ipc.ts); một nửa để dành cho lời của người dùng.
const MOST_QUOTED = 50_000;

// The lines of a diff. The counts of each hunk say where it ends, so a changed line that itself looks like a header of the
// diff ("-- a comment") stays a line. VI: Các dòng của một diff. Số đếm của mỗi khối cho biết khối kết thúc ở đâu, nên một
// VI: dòng thay đổi trông giống phần đầu diff ("-- ghi chú") vẫn là một dòng.
export function diffLines(text: string): CodeLine[] {
   const lines: CodeLine[] = [];
   let [old, now, oldLeft, nowLeft] = [0, 0, 0, 0];
   text.split('\n').forEach((line, raw) => {
      if (oldLeft > 0 || nowLeft > 0) {
         if (line.startsWith('\\')) return;
         const sign = line[0];
         if (sign !== '+') oldLeft--;
         if (sign !== '-') nowLeft--;
         if (sign === '+') lines.push({ kind: 'add', text: line.slice(1), now: now++, raw });
         else if (sign === '-') lines.push({ kind: 'del', text: line.slice(1), old: old++, raw });
         else lines.push({ kind: 'same', text: line.slice(1), old: old++, now: now++, raw });
         return;
      }
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hunk) {
         [old, oldLeft, now, nowLeft] = [Number(hunk[1]), Number(hunk[2] ?? 1), Number(hunk[3]), Number(hunk[4] ?? 1)];
         lines.push({ kind: 'hunk', text: line, raw });
      } else if (/^Binary files |^old mode |^new mode |^rename /.test(line)) lines.push({ kind: 'meta', text: line });
   });
   return lines;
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
export function QuoteButton({
   body,
   tab,
   lines,
   visible,
   onQuote,
   onProblem,
   more,
   nothing = null,
}: {
   body: RefObject<HTMLDivElement | null>;
   tab: Tab;
   lines?: CodeLine[];
   visible: boolean;
   onQuote: (quote: string) => void;
   onProblem: (problem: string) => void;
   // More to do with the rows picked. VI: Những việc khác làm được với các dòng đang chọn.
   more?: (rows: CodeLine[]) => ReactNode;
   // What stands here while no row is picked. VI: Thứ nằm ở đây khi chưa chọn dòng nào.
   nothing?: ReactNode;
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
   if (!chosen?.length) return nothing;
   return (
      <>
      {more?.(chosen)}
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
      </>
   );
}

// The pieces before and after a place in the row, for the mark a link jumps to.
// VI: Các đoạn trước và sau một vị trí trong dòng, để đặt dấu mà link nhảy tới.
function splitAt(pieces: Piece[], column: number): [Piece[], Piece[]] {
   const before: Piece[] = [];
   const after: Piece[] = [];
   for (const { text, ...look } of pieces) {
      const cut = Math.max(0, Math.min(text.length, column));
      if (cut) before.push({ text: text.slice(0, cut), ...look });
      if (cut < text.length) after.push({ text: text.slice(cut), ...look });
      column -= text.length;
   }
   return [before, after];
}

// Why a file or diff could not be read, in the person's language. VI: Vì sao không đọc được file hay diff, theo ngôn ngữ người dùng.
export function reasonOf(cause: unknown) {
   const failure = cause instanceof RequestFailed ? cause.failure : { detail: String(cause) };
   return (failure.vi && sayNow({ vi: failure.vi, en: failure.en ?? '' })) || failure.detail || '';
}

export const CodeRows = memo(function CodeRows({ path, lines, diff, location, visible, body, onNote, under, hunk }: {
   path: string;
   lines: CodeLine[];
   diff?: boolean;
   location?: Tab['location'];
   visible: boolean;
   body: RefObject<HTMLDivElement | null>;
   // For a diff under review: a press on a line's number, what goes under a line, and what a block offers.
   // VI: Cho diff đang review: bấm vào số dòng, thứ nằm dưới một dòng, và thao tác của một khối.
   onNote?: (row: number) => void;
   under?: Map<number, ReactNode>;
   hunk?: (row: number) => ReactNode;
}) {
   const coloured = useMemo(() => colouredLines(path, lines), [lines, path]);
   const words = useMemo(() => (diff ? changedWords(lines) : undefined), [lines, diff]);
   const destination = useRef<HTMLElement>(null);
   const targetLine = lines.length && location ? Math.min(location.line, lines.length) : undefined;
   useEffect(() => {
      if (visible) destination.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
   }, [lines, location, visible]);
   return (
      <div className="w-max min-w-full" ref={body}>
         {lines.map((line, index) => {
            const selected = targetLine !== undefined && line.now === targetLine;
            const pieces = markPieces(coloured?.[index] ?? [{ text: line.text, colours: [] }], words?.get(index));
            const [before, after] = selected ? splitAt(pieces, (location?.column ?? 1) - 1) : [pieces, []];
            const number = line.now ?? line.old;
            const row = (
               <div
                  key={index}
                  data-row={index}
                  data-kind={line.kind}
                  data-target-line={selected ? targetLine : undefined}
                  className={cn(
                     'group/line flex',
                     line.kind === 'add' && 'bg-added/12',
                     line.kind === 'del' && 'bg-removed/12',
                     line.kind === 'hunk' && 'text-muted-foreground',
                     selected && 'bg-unread/10'
                  )}
               >
                  {diff && (
                     <span className="w-12 shrink-0 pr-2 text-right text-muted-foreground/60 select-none">{line.old ?? ''}</span>
                  )}
                  {onNote && number !== undefined ? (
                     <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => onNote(index)}
                        aria-label={sayNow({ vi: `Ghi chú dòng ${number}`, en: `Add a note on line ${number}` })}
                        className="relative w-12 shrink-0 pr-3 text-right text-muted-foreground/60 select-none"
                     >
                        <span className="group-hover/line:invisible">{line.now ?? ''}</span>
                        <span className="absolute inset-y-0.5 right-2 hidden w-5 items-center justify-center rounded bg-hot text-background group-hover/line:flex">
                           <Plus className="size-3" />
                        </span>
                     </button>
                  ) : (
                     <span className="w-12 shrink-0 pr-3 text-right text-muted-foreground/60 select-none">{line.now ?? ''}</span>
                  )}
                  <span
                     className={cn(
                        'w-4 shrink-0 select-none',
                        line.kind === 'add' && 'text-added',
                        line.kind === 'del' && 'text-removed'
                     )}
                  >
                     {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}
                  </span>
                  {/* In a narrow tile the buttons of a block lie where its header is, which says no more than the numbers under it.
                      VI: Ở ô hẹp, các nút của khối nằm đúng chỗ dòng tiêu đề, dòng này không nói gì hơn các số dòng bên dưới. */}
                  <span className={cn('pr-6 whitespace-pre', line.kind === 'hunk' && hunk && '@max-[400px]/tile:invisible')}>
                     {drawPieces(before)}
                     {selected && <span ref={destination} className="inline-block" />}
                     {drawPieces(after)}
                  </span>
                  {/* No width of its own, so the buttons never make a short diff scroll sideways. VI: Không chiếm bề ngang, để các nút không làm diff ngắn phải cuộn ngang. */}
                  {line.kind === 'hunk' && hunk && <span className="sticky right-2 ml-auto flex w-0 justify-end gap-1 font-sans whitespace-nowrap select-none *:shrink-0">{hunk(index)}</span>}
               </div>
            );
            const extra = under?.get(index);
            return extra ? (
               <Fragment key={index}>
                  {row}
                  {extra}
               </Fragment>
            ) : (
               row
            );
         })}
      </div>
   );
});
