// What a review of changes holds before it reaches an agent (DTD-2012): notes on lines of a diff, and which files were
// looked at. Kept on this computer, so a restart loses none.
// VI: Những gì một lượt review giữ trước khi tới agent (DTD-2012): ghi chú trên dòng diff, và file nào đã xem. Lưu trên máy
// VI: này, nên mở lại app không mất.
import { create } from 'zustand';
import { quoteOf, type CodeLine } from '../ai/quote';

export type Note = {
   id: string;
   worktreeId: string;
   path: string;
   staged?: boolean;
   commit?: string;
   // The line, and the lines around it as they were. VI: Dòng đó, và các dòng quanh nó lúc ghi chú.
   line: CodeLine;
   around: CodeLine[];
   text: string;
};
type Review = { notes: Note[]; viewed: Record<string, string> };

const KEY = 'flowie.review';
const MOST_VIEWED = 1000;
function read(): Review {
   try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Review>;
      return { notes: Array.isArray(saved.notes) ? saved.notes : [], viewed: saved.viewed && typeof saved.viewed === 'object' ? saved.viewed : {} };
   } catch {
      return { notes: [], viewed: {} };
   }
}
export const useReview = create<Review>(() => read());
useReview.subscribe((review) => {
   try {
      localStorage.setItem(KEY, JSON.stringify(review));
   } catch {
      // Storage full: the review still works for this run. VI: Bộ nhớ đầy: review vẫn dùng được trong lần chạy này.
   }
});

export type Place = { worktreeId: string; path: string; staged?: boolean; commit?: string };
export const isAt = (note: Note, place: Place) =>
   note.worktreeId === place.worktreeId && note.path === place.path && !!note.staged === !!place.staged && note.commit === place.commit;

export function saveNote(note: Note) {
   useReview.setState(({ notes }) => ({
      notes: notes.some(({ id }) => id === note.id) ? notes.map((one) => (one.id === note.id ? note : one)) : [...notes, note],
   }));
}
export const dropNotes = (ids: string[]) => useReview.setState(({ notes }) => ({ notes: notes.filter(({ id }) => !ids.includes(id)) }));

// The row a note is on now: the same line with the same words, or, when lines moved, the nearest one with those words.
// VI: Hàng hiện tại của một ghi chú: đúng dòng đó với đúng chữ đó, hoặc, khi các dòng đã dịch chuyển, dòng gần nhất có chữ đó.
export function rowOf(note: Note, lines: CodeLine[]) {
   const number = (line: CodeLine) => line.now ?? line.old ?? 0;
   let best = -1;
   lines.forEach((line, index) => {
      if (line.kind !== note.line.kind || line.text !== note.line.text) return;
      if (best < 0 || Math.abs(number(line) - number(note.line)) < Math.abs(number(lines[best]) - number(note.line))) best = index;
   });
   return best;
}

// The notes as one message for the agent: where each is, the lines, then the words. VI: Các ghi chú thành một tin cho agent: ở đâu, các dòng code, rồi lời ghi chú.
export const notesText = (notes: Note[]) =>
   notes
      .map((note) => {
         const place = quoteOf(note.path, note.around, true).replace(/^`([^`]*)`/, () => {
            const at = note.line.now ?? note.line.old;
            const why = note.commit ? ` (commit ${note.commit.slice(0, 9)})` : note.staged ? ' (staged)' : '';
            return `\`${note.path}:${at}\`${why}`;
         });
         return `${place}${note.text.trim()}\n`;
      })
      .join('\n');

const keyOf = ({ worktreeId, path, staged }: Place) => `${worktreeId}\n${staged ? 'staged' : ''}\n${path}`;
export const isViewed = (review: Review, place: Place, mark: string) => !!mark && review.viewed[keyOf(place)] === mark;
export function setViewed(place: Place, mark: string | undefined) {
   useReview.setState(({ viewed }) => {
      const { [keyOf(place)]: _old, ...rest } = viewed;
      return { viewed: Object.fromEntries([...Object.entries(rest), ...(mark ? [[keyOf(place), mark]] : [])].slice(-MOST_VIEWED)) };
   });
}
