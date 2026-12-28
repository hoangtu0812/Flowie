// The colours of a file, a diff or an edit in a chat. Short code has them at once. Longer code shows its words first and gets its colours
// from a thread outside the window (ai/colours.ts), as working them out can take seconds; what takes too long stays plain.
// VI: Màu của một file, một diff hoặc một lần sửa trong chat. Đoạn ngắn có màu ngay. Đoạn dài hiện chữ trước và nhận màu từ một luồng ngoài
// VI: cửa sổ (ai/colours.ts), vì việc tính màu có thể mất vài giây; đoạn nào quá lâu thì để chữ thường.
import { useEffect, useMemo, useReducer, useRef } from 'react';
import type { CodeLine } from '../ai/quote';
import { api } from './api';
import { canColour, colouredLines, sizeOf, type Piece } from './code-colours';

// The slowest language takes about 50 ms for this much, and four times that for twice as much. VI: Ngôn ngữ chậm nhất mất khoảng 50 ms cho chừng này chữ, và gấp đôi chữ thì gấp bốn thời gian.
const SHORT = 2_000;
// Drawing holds the window too. A line of more pieces than this stays plain: React takes the square of their number to put them in a line
// that is there. The others come in groups of about this many pieces.
// VI: Vẽ màu cũng giữ cửa sổ. Dòng có nhiều mảnh hơn mức này thì để chữ thường: React mất thời gian theo bình phương số mảnh để đưa chúng vào
// VI: một dòng đã có. Các dòng khác được vẽ theo từng nhóm chừng này mảnh.
const MOST_IN_LINE = 2_000;
const MOST_AT_ONCE = 5_000;
// One text at a time, so a chat full of long edits does not start a thread for each. VI: Mỗi lúc một đoạn, để chat có nhiều lần sửa dài không mở mỗi lần một luồng.
let turn = Promise.resolve();

type Coloured = (Piece[] | undefined)[] | undefined;
const alike = (one: Piece[] | undefined, other: Piece[]) =>
   one?.length === other.length && one.every(({ text, colours }, index) => text === other[index]!.text && colours.join() === other[index]!.colours.join());

export function useColours(path: string, lines: CodeLine[]): Coloured {
   const got = useRef<{ path: string; lines: CodeLine[]; pieces: Coloured }>(undefined);
   const [drawn, draw] = useReducer((count: number) => count + 1, 0);
   const long = useMemo(() => sizeOf(lines) > SHORT && canColour(path, lines), [path, lines]);
   const now = useMemo(() => (long ? undefined : colouredLines(path, lines)), [path, lines, long]);
   const shown = useMemo(() => {
      const last = got.current;
      if (!long || last?.path !== path) return now;
      if (last.lines === lines) return last.pieces;
      // Until the new colours are here, a line with the same words keeps those it had. VI: Khi màu mới chưa tới, dòng có chữ giống hệt giữ màu đang có.
      const known = new Map(last.lines.map(({ text }, index) => [text, last.pieces?.[index]]));
      return lines.map(({ text }, index) => (last.lines[index]?.text === text ? last.pieces?.[index] : known.get(text)));
   }, [path, lines, long, now, drawn]);
   useEffect(() => {
      // What is on the screen is what the next text starts from. VI: Những gì đang hiện là điểm bắt đầu cho chữ tiếp theo.
      got.current = { path, lines, pieces: shown };
      if (!long) return;
      // What a newer text replaced is dropped, also before its turn. VI: Yêu cầu bị chữ mới hơn thay thì bỏ, kể cả khi chưa tới lượt.
      let gone = false;
      turn = turn.then(async () => {
         if (gone) return;
         const runs = await api.files.colours(path, lines).catch(() => undefined);
         const pieces = [...(shown ?? [])];
         let count = 0;
         let changed = false;
         for (let index = 0; index < lines.length && !gone; index++) {
            const row = runs?.rows[index];
            const next: Piece[] | undefined = row && row.length <= MOST_IN_LINE * 2 ? [] : undefined;
            for (let at = 0, from = 0; next && at < row!.length; at += 2) next.push({ text: lines[index]!.text.slice(from, (from += row![at]!)), colours: runs!.looks[row![at + 1]!]! });
            // A line that keeps its colours is not drawn again. VI: Dòng giữ nguyên màu thì không vẽ lại.
            if (next ? !alike(pieces[index], next) : pieces[index]) {
               pieces[index] = next;
               changed = true;
            }
            count += next?.length ?? 1;
            if (count < MOST_AT_ONCE) continue;
            if (changed) {
               got.current = { path, lines, pieces: [...pieces] };
               draw();
            }
            count = 0;
            changed = false;
            await new Promise((done) => setTimeout(done));
         }
         if (gone) return;
         got.current = { path, lines, pieces };
         draw();
         // One text that fails must not keep the colours from all that come after it. VI: Một đoạn bị lỗi không được làm mọi đoạn sau đó mất màu.
      }).catch(console.error);
      return () => {
         gone = true;
      };
   }, [path, lines, long]);
   return shown;
}
