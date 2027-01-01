// The rows of a diff, in its own tab (DiffView.tsx) and where a file tab compares: monospaced, with line numbers, added and
// removed lines tinted; and putting picked rows into a chat. Text from files is shown as text, never as markup.
// VI: Các dòng của một diff, trong tab riêng (DiffView.tsx) và ở chỗ tab file so sánh: chữ đơn cách, có số dòng, dòng thêm và bớt
// VI: được tô; và đưa các dòng đang chọn vào chat. Chữ trong file chỉ hiện là chữ, không bao giờ thành markup.
import { MessageSquarePlus, Plus } from 'lucide-react';
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { numbersOf, quoteOf, type CodeLine } from '../ai/quote';
import type { Tab } from '../ai/types';
import { changedWords } from '../ai/words';
import { RequestFailed } from './api';
import { useColours } from './colours';
import { CodeText } from './highlight';
import { cn } from './ui';
import { say as sayNow, useSay } from './store';

// A chat message holds 100,000 characters (src/ai/ipc.ts); half of it is left for the person's own words.
// VI: Một tin nhắn chat chứa 100.000 ký tự (src/ai/ipc.ts); một nửa để dành cho lời của người dùng.
const MOST_QUOTED = 50_000;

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

const sameLine = (one?: CodeLine, other?: CodeLine) => !!one && one.kind === other?.kind && one.text === other.text && (one.now ?? one.old) === (other.now ?? other.old);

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
   const [picked, setPicked] = useState<{ from: number; to: number; lines?: CodeLine[] }>();
   const drawn = useRef(lines);
   // A file read anew can put another line in the place of one that was picked, and a button must never act on that one: unless every line picked is
   // where it was, the choice is given up, before the page tells of a selection that now lies over other words.
   // VI: File đọc lại có thể đặt dòng khác vào chỗ dòng đã chọn, và nút không bao giờ được làm trên dòng đó: trừ khi mọi dòng đã chọn vẫn ở chỗ cũ,
   // VI: lựa chọn bị bỏ, trước khi trang báo về một phần chọn nay nằm trên chữ khác.
   const moved = !!picked && picked.lines !== lines && !picked.lines?.slice(picked.from, picked.to + 1).every((line, index) => sameLine(line, lines?.[picked.from + index]));
   useLayoutEffect(() => {
      drawn.current = lines;
      if (!moved) return;
      getSelection()?.removeAllRanges();
      setPicked(undefined);
   }, [lines, moved]);
   useEffect(() => {
      if (!visible) return;
      const look = () => {
         const rows = pickedRows(body.current);
         setPicked(rows && { ...rows, lines: drawn.current });
      };
      document.addEventListener('selectionchange', look);
      return () => {
         document.removeEventListener('selectionchange', look);
         setPicked(undefined);
      };
   }, [visible]);
   // The removed lines a file tab shows are not in the file. VI: Các dòng đã xoá mà tab file hiện ra không có trong file.
   const chosen = picked && !moved ? lines?.slice(picked.from, picked.to + 1).filter(({ kind }) => tab.contentType === 'diff' || kind !== 'del') : undefined;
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

// Why a file or diff could not be read, in the person's language. VI: Vì sao không đọc được file hay diff, theo ngôn ngữ người dùng.
export function reasonOf(cause: unknown) {
   const failure = cause instanceof RequestFailed ? cause.failure : { detail: String(cause) };
   return (failure.vi && sayNow({ vi: failure.vi, en: failure.en ?? '' })) || failure.detail || '';
}

export const CodeRows = memo(function CodeRows({ path, lines, body, onNote, under, hunk }: {
   path: string;
   lines: CodeLine[];
   body: RefObject<HTMLDivElement | null>;
   // For a diff under review: a press on a line's number, what goes under a line, and what a block offers.
   // VI: Cho diff đang review: bấm vào số dòng, thứ nằm dưới một dòng, và thao tác của một khối.
   onNote?: (row: number) => void;
   under?: Map<number, ReactNode>;
   hunk?: (row: number) => ReactNode;
}) {
   const coloured = useColours(path, lines);
   const words = useMemo(() => changedWords(lines), [lines]);
   return (
      <div className="w-max min-w-full" ref={body}>
         {lines.map((line, index) => {
            const number = line.now ?? line.old;
            const row = (
               <div
                  key={index}
                  data-row={index}
                  data-kind={line.kind}
                  className={cn(
                     'group/line flex',
                     line.kind === 'add' && 'bg-added/12',
                     line.kind === 'del' && 'bg-removed/12',
                     line.kind === 'hunk' && 'text-muted-foreground'
                  )}
               >
                  <span className="w-12 shrink-0 pr-2 text-right text-muted-foreground/60 select-none">{line.old ?? ''}</span>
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
                     <CodeText text={line.text} pieces={coloured?.[index]} marks={words.get(index)} />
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
