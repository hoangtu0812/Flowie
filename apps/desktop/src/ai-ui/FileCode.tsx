// The code of a file tab (DTD-2157): its rows with the changes since the index in the margin, a caret, and the strip that
// shows where in the file the changes are; and the box it is edited in, with the same measures so nothing jumps between them.
// VI: Phần code của tab file (DTD-2157): các dòng kèm thay đổi so với index ở lề, con trỏ, và dải cho thấy các chỗ đổi nằm ở đâu
// VI: trong file; và ô để sửa, cùng kích thước nên không gì nhảy khi chuyển giữa hai bên.
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { FileRow } from '../ai/file-rows';
import type { Piece } from './code-colours';
import { useColours } from './colours';
import { CodeText, drawPieces, markPieces } from './highlight';
import { useSay } from './store';

// As `.file-code` in styles.css has them. VI: Đúng như `.file-code` trong styles.css.
const ROW = 21;
export const TOP = 8;
export type Caret = { line: number; column: number };
// The line at the top of the view, and how far the view has gone past its upper edge. VI: Dòng ở đầu vùng nhìn, và vùng nhìn đã qua mép trên của nó bao xa.
export type Place = { line: number; past: number };
export const START: Place = { line: 1, past: -TOP };

// Rows are all as high as each other, so a place is arithmetic and holds for rows not drawn yet. The box has no removed rows.
// VI: Các dòng cao bằng nhau, nên vị trí chỉ là phép tính và đúng cả với dòng chưa vẽ. Ô sửa không có dòng đã xoá.
export function placeAt(top: number, rows: FileRow[] | undefined): Place {
   let at = Math.max(0, Math.floor((top - TOP) / ROW));
   if (!rows) return { line: at + 1, past: top - TOP - at * ROW };
   while (at < rows.length - 1 && rows[at]!.now === undefined) at++;
   return { line: rows[Math.min(at, rows.length - 1)]?.now ?? 1, past: top - TOP - at * ROW };
}
export function topOf({ line, past }: Place, rows: FileRow[] | undefined) {
   const at = rows ? rows.findIndex(({ now }) => now === line) : line - 1;
   return TOP + (at < 0 ? rows!.length - 1 : at) * ROW + past;
}

export const offsetOf = (text: string, { line, column }: Caret) => {
   const lines = text.split('\n');
   const before = lines.slice(0, line - 1);
   return Math.min(text.length, before.join('\n').length + (before.length ? 1 : 0) + Math.min(column - 1, lines[line - 1]?.length ?? 0));
};
export const caretAt = (text: string, at: number): Caret => {
   const before = text.slice(0, at);
   const start = before.lastIndexOf('\n') + 1;
   return { line: before.split('\n').length, column: at - start + 1 };
};

const digits = (last: number) => ({ '--digits': String(last).length }) as CSSProperties;
const SIGN = { add: '+', changed: '~', del: '−', same: '' };
const kindOf = ({ kind, changed }: FileRow) => (changed ? 'changed' : (kind as 'add' | 'del' | 'same'));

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

// Only the rows the caret leaves and enters are drawn again. A removed row is seen, not picked, copied or found: it is not in the file.
// VI: Chỉ dòng con trỏ rời đi và dòng nó tới được vẽ lại. Dòng đã xoá chỉ để nhìn, không chọn, chép hay tìm được: nó không có trong file.
const Row = memo(function Row({ row, index, pieces, column, target }: { row: FileRow; index: number; pieces?: Piece[]; column?: number; target: boolean }) {
   const kind = kindOf(row);
   const [before, after] = column === undefined ? [] : splitAt(markPieces(pieces ?? [{ text: row.text, colours: [] }], row.marks), column - 1);
   return (
      <div
         className="file-line"
         data-row={index}
         data-kind={kind}
         data-line={row.now}
         data-caret-line={column === undefined ? undefined : ''}
         data-target-line={target ? row.now : undefined}
      >
         <span className="file-number select-none">{row.now ?? ''}</span>
         <span className="file-sign select-none">{SIGN[kind]}</span>
         <span className={kind === 'del' ? 'file-text select-none' : 'file-text'}>
            {before && after ? (
               <>
                  {drawPieces(before)}
                  <i data-caret aria-hidden className="file-caret" />
                  {drawPieces(after)}
               </>
            ) : (
               <CodeText text={row.text} pieces={pieces} marks={row.marks} />
            )}
         </span>
      </div>
   );
});

// A key for each row that stays with its words when lines are added or removed above, so only what changed is drawn again.
// VI: Khoá của mỗi dòng đi theo chữ của nó khi phía trên thêm hoặc bớt dòng, nên chỉ phần đã đổi được vẽ lại.
function useKeys(rows: FileRow[]) {
   const was = useRef<{ rows: FileRow[]; keys: number[]; next: number }>({ rows: [], keys: [], next: 0 });
   return useMemo(() => {
      const { rows: old, keys } = was.current;
      let { next } = was.current;
      const least = Math.min(old.length, rows.length);
      let start = 0;
      while (start < least && old[start]!.text === rows[start]!.text) start++;
      let end = 0;
      while (end < least - start && old.at(-1 - end)!.text === rows.at(-1 - end)!.text) end++;
      const now = rows.map((_row, index) => {
         if (index < start || rows.length === old.length) return keys[index]!;
         return index >= rows.length - end ? keys[index - rows.length + old.length]! : next++;
      });
      was.current = { rows, keys: now, next };
      return now;
   }, [rows]);
}

export function FileRows({ path, rows, caret, target, body, onCaret, onEdit }: {
   path: string;
   rows: FileRow[];
   caret: Caret;
   // The line a link asked for. VI: Dòng mà link yêu cầu.
   target?: number;
   body: RefObject<HTMLDivElement | null>;
   onCaret: (caret: Caret) => void;
   onEdit?: (caret: Caret) => void;
}) {
   const coloured = useColours(path, rows);
   const keys = useKeys(rows);
   const placeOf = (from: HTMLElement): Caret | undefined => {
      const row = from.closest<HTMLElement>('[data-line]');
      if (!row) return undefined;
      const line = Number(row.dataset.line);
      const text = row.lastElementChild!;
      const { focusNode, focusOffset } = getSelection() ?? {};
      if (!focusNode || !text.contains(focusNode)) return { line, column: 1 };
      const before = document.createRange();
      before.setStart(text, 0);
      before.setEnd(focusNode, focusOffset!);
      return { line, column: before.toString().length + 1 };
   };
   return (
      <div
         ref={body}
         tabIndex={0}
         role="group"
         aria-label={path}
         className="file-code w-max min-w-full -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
         style={digits(rows.at(-1)?.now ?? rows.length)}
         onClick={(event) => {
            // Text just picked keeps the caret where it was. VI: Vừa chọn chữ thì con trỏ ở yên.
            const at = getSelection()?.isCollapsed === false ? undefined : placeOf(event.target as HTMLElement);
            if (at) onCaret(at);
         }}
         onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.altKey || !onEdit) return;
            event.preventDefault();
            onEdit(caret);
         }}
      >
         {rows.map((row, index) => (
            <Row key={keys[index]} row={row} index={index} pieces={coloured?.[index]} column={row.now === caret.line ? caret.column : undefined} target={target !== undefined && row.now === target} />
         ))}
      </div>
   );
}

// Where the changes are in the whole file. Marks that would lie on each other are one, so a long file stays light.
// VI: Các chỗ đổi nằm ở đâu trong cả file. Các vạch sẽ đè lên nhau thì gộp làm một, để file dài vẫn nhẹ.
export function Ruler({ rows }: { rows: FileRow[] }) {
   const marks = useMemo(() => {
      const places = new Map<string, { kind: string; at: number }>();
      rows.forEach((row, index) => {
         const kind = kindOf(row);
         const at = Math.round((index / rows.length) * 1000) / 10;
         if (kind !== 'same') places.set(`${kind} ${Math.round(at * 2)}`, { kind, at });
      });
      return [...places.values()];
   }, [rows]);
   return (
      <div aria-hidden data-ruler className="file-ruler">
         {marks.map(({ kind, at }) => <i key={`${kind} ${at}`} data-kind={kind} style={{ top: `min(${at}%, 100% - 4px)` }} />)}
      </div>
   );
}

export function FileBox({ path, text, busy, box, caret, onCaret, onChange, onSave }: {
   path: string;
   text: string;
   busy: boolean;
   box: RefObject<HTMLTextAreaElement | null>;
   caret: Caret;
   onCaret: (caret: Caret) => void;
   onChange: (text: string) => void;
   onSave: () => void;
}) {
   const lines = useMemo(() => text.split('\n').map((_line, index) => index + 1), [text]);
   return (
      <div className="file-code relative flex w-max min-w-full" style={digits(lines.length)}>
         <div aria-hidden className="file-now select-none" style={{ top: TOP + (caret.line - 1) * ROW }}><div className="file-number">{caret.line}</div></div>
         <pre aria-hidden className="file-number my-0 mr-0 ml-[3px] font-[inherit] select-none">{lines.join('\n')}</pre>
         <div className="relative ml-2 flex flex-1">
            {/* The same text behind the box, for Find to mark. VI: Cùng chữ đó ở sau ô soạn, để ô Tìm đánh dấu. */}
            <pre aria-hidden className="pointer-events-none absolute inset-0 m-0 font-[inherit] text-transparent">{text}</pre>
            <textarea
               ref={box}
               value={text}
               readOnly={busy}
               spellCheck={false}
               wrap="off"
               aria-label={path}
               onSelect={({ currentTarget: { value, selectionEnd } }) => onCaret(caretAt(value, selectionEnd))}
               onChange={(event) => onChange(event.target.value)}
               onKeyDown={(event) => {
                  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 's') return;
                  event.preventDefault();
                  onSave();
               }}
               className="file-box relative m-0 block flex-1 resize-none overflow-hidden border-0 bg-transparent p-0 pr-10 font-[inherit] whitespace-pre outline-none [field-sizing:content]"
            />
         </div>
      </div>
   );
}

const ENDINGS = { lf: 'LF', crlf: 'CRLF (Windows)' };

// Line, column and how much is picked. It keeps the count itself, so picking text does not draw a long file again.
// VI: Dòng, cột và đang chọn bao nhiêu. Nó tự giữ số đếm, nên chọn chữ không làm vẽ lại cả file dài.
export function Position({ caret, endings, body, box, className }: {
   caret: Caret;
   endings?: 'lf' | 'crlf' | 'mixed';
   body: RefObject<HTMLElement | null>;
   box: RefObject<HTMLTextAreaElement | null>;
   className?: string;
}) {
   const say = useSay();
   const [picked, setPicked] = useState(0);
   useEffect(() => {
      const count = () => {
         const area = box.current;
         if (area) return setPicked(area.selectionEnd - area.selectionStart);
         const selection = getSelection();
         setPicked(selection && !selection.isCollapsed && body.current?.contains(selection.anchorNode) ? selection.toString().length : 0);
      };
      document.addEventListener('selectionchange', count);
      return () => document.removeEventListener('selectionchange', count);
   }, []);
   const ending = endings && (endings === 'mixed' ? say({ vi: 'lẫn CRLF và LF', en: 'CRLF and LF mixed' }) : ENDINGS[endings]);
   return (
      <span data-position className={className} title={ending && say({ vi: `Kiểu xuống dòng: ${ending}`, en: `Line endings: ${ending}` })}>
         {say({ vi: `Dòng ${caret.line}, Cột ${caret.column}`, en: `Ln ${caret.line}, Col ${caret.column}` })}
         {picked > 0 && say({ vi: ` (${picked} đang chọn)`, en: ` (${picked} selected)` })}
      </span>
   );
}
