// The commands of a terminal, each on its own (DTD-2080): the shell says where one starts and how it ended (OSC 133, from
// terminal.ts and ai/shell-marks.ts), and the screen puts a mark beside it. xterm's markers follow the lines as they scroll
// and wrap, so nothing here counts them. A shell that says nothing has no marks and works as before.
// VI: Từng lệnh riêng của một terminal (DTD-2080): shell báo lệnh bắt đầu ở đâu và kết thúc ra sao (OSC 133, từ terminal.ts và
// VI: ai/shell-marks.ts), còn màn hình đặt một dấu bên cạnh. Marker của xterm tự theo dòng khi cuộn và xuống dòng, nên ở đây không
// VI: phải đếm. Shell không báo gì thì không có dấu và vẫn chạy như trước.
import type { IMarker, Terminal } from '@xterm/xterm';
import { create } from 'zustand';
import { took } from './chat/activity';
import { codeWords, readCommand, stopped } from './command-words';
import { coverOf, layoutOf, readResult, type Layout, type Readable } from '../ai/readable';

// `at` is the line of the prompt, `from` and `to` hold what was printed, up to column `end` of the last line.
// VI: `at` là dòng của dấu nhắc, `from` và `to` giữ phần được in ra, tới cột `end` của dòng cuối.
export type Command = { text: string; at: IMarker; from: IMarker; to?: IMarker; end?: number; code?: number; since?: number; took?: number; together?: boolean };
export type Commands = ReturnType<typeof followCommands>;
// A result that reads as a list, the rows of the screen it covers, and how many of its own rows are left above it.
// VI: Kết quả đọc được thành danh sách, các hàng màn hình mà nó phủ lên, và số hàng của chính nó còn lại phía trên.
export type Result = { command: Command; read: Readable; layout: Layout; top: number; rows: number; above: number };

// The command each terminal runs now, or ran last, by tab. VI: Lệnh mỗi terminal đang chạy, hoặc chạy gần nhất, theo tab.
export const useShells = create<Record<string, { text: string; state: 'working' | 'done' | 'failed' }>>(() => ({}));
// The commands whose text is wanted as it was printed, by the id of their mark, which no two terminals share. VI: Các lệnh mà người dùng muốn xem chữ gốc, theo id của dấu, vốn không trùng giữa hai terminal.
export const useRaw = create<Record<number, boolean>>(() => ({}));
export const showRaw = ({ at }: Command, raw: boolean) => useRaw.setState({ [at.id]: raw });
// Whether the shell of a terminal waits at its prompt, by tab, also one that has run nothing yet. A shell that says nothing is never here.
// VI: Shell của terminal có đang chờ ở dấu nhắc không, theo tab, kể cả shell chưa chạy gì. Shell không báo gì thì không bao giờ có ở đây.
export const usePrompts = create<Record<string, boolean>>(() => ({}));
// A command that is over sooner counts as no command: what is typed right after Enter is for the next prompt of them all.
// VI: Lệnh xong sớm hơn mức này coi như không có: chữ gõ ngay sau Enter là dành cho dấu nhắc kế tiếp của mọi terminal.
const RUNS = 500;
// One waits at its prompt while the other runs something, perhaps asking for a password: they are not to get the same words.
// VI: Một bên chờ ở dấu nhắc còn bên kia đang chạy gì đó, có thể đang hỏi mật khẩu: hai bên không được nhận cùng một chữ.
export const apart = (one: string, other: string, prompts = usePrompts.getState()) => one in prompts && other in prompts && prompts[one] !== prompts[other];
export const terminalCommands = new Map<string, Commands>();

export function followCommands(screen: Terminal, tabId: string, typedTogether: (tabId: string) => boolean | undefined) {
   let all: Command[] = [];
   let prompt: IMarker | undefined;
   let now: Command | undefined;
   let starting: ReturnType<typeof setTimeout> | undefined;
   // What a screen prints again when it comes back has no times of its own. VI: Phần màn hình in lại khi quay về không có thời gian riêng.
   let live = false;
   // Words that went to several terminals at once name none of them. VI: Chữ được gõ vào nhiều terminal cùng lúc thì không đặt tên cho terminal nào.
   const tell = ({ text, together }: { text: string; together?: boolean }, state: 'working' | 'done' | 'failed') => useShells.setState({ [tabId]: { text: together ? '' : text, state } });
   const forget = () => useShells.setState((shells) => Object.fromEntries(Object.entries(shells).filter(([id]) => id !== tabId)), true);

   // Windows moves the cursor by row and column, so a screen printed again at another width lands elsewhere: a mark there must
   // still have its own command beside it.
   // VI: Windows dời con trỏ theo hàng và cột, nên màn hình in lại ở bề rộng khác sẽ rơi vào chỗ khác: dấu ở đó phải còn đúng lệnh của
   // VI: nó bên cạnh.
   const inPlace = ({ at, from, text }: Command) => {
      let printed = '';
      for (let row = at.line; row <= from.line; row++) printed += screen.buffer.normal.getLine(row)?.translateToString(true) ?? '';
      return printed.replace(/\s/g, '').includes(text.split(' ')[0]!);
   };

   const mark = (command: Command) => {
      const drawn = screen.registerDecoration({ marker: command.at, layer: 'top' });
      drawn?.onRender((place) => {
         const width = place.closest<HTMLElement>('.xterm-screen')?.clientWidth ?? 0;
         place.classList.add('command-mark');
         place.dataset.command = command.code && !stopped(command.code) ? 'failed' : 'done';
         place.style.setProperty('--row', `${width}px`);
         const words = [codeWords(command.code), command.took && command.took >= 1000 ? took(command.took) : ''].filter(Boolean).join('  ');
         // Only where the line leaves room for it. VI: Chỉ khi dòng còn chỗ cho nó.
         const line = screen.buffer.normal.getLine(command.at.line)?.translateToString(true).trimEnd() ?? '';
         place.dataset.words = line.length + words.length + 4 < screen.cols ? words : '';
      });
   };

   const heard = screen.parser.registerOscHandler(133, (said) => {
      const [kind] = said;
      if (kind === 'A') {
         // The prompt is back with no word of how the command ended: the shell it ran in is gone. VI: Dấu nhắc trở lại mà không rõ lệnh kết thúc ra sao: shell chạy nó không còn nữa.
         if (now) forget();
         now = undefined;
         clearTimeout(starting);
         usePrompts.setState({ [tabId]: true });
         prompt = screen.registerMarker(0);
      } else if (kind === 'C' && prompt) {
         const from = screen.registerMarker(0);
         const text = readCommand(said);
         now = { text, at: prompt, from, ...(live && { since: Date.now(), together: typedTogether(tabId) }) };
         clearTimeout(starting);
         starting = setTimeout(() => usePrompts.setState({ [tabId]: false }), RUNS);
         tell(now, 'working');
      } else if (kind === 'D' && now) {
         const code = Number(said.split(';')[1]) || 0;
         const command: Command = { ...now, code, to: screen.registerMarker(0), end: screen.buffer.active.cursorX, ...(now.since && { took: Date.now() - now.since }) };
         now = undefined;
         tell(command, code && !stopped(code) ? 'failed' : 'done');
         if (!live && !inPlace(command)) return true;
         all = [...all.filter(({ at }) => !at.isDisposed), command];
         mark(command);
      }
      return true;
   });

   const kept = () => all.filter(({ at, to }) => !at.isDisposed && !to?.isDisposed);

   const text = (row: number) => screen.buffer.normal.getLine(row)?.translateToString(true) ?? '';
   // What it printed, with the lines the screen wrapped put together again, and the row each line starts at.
   // VI: Phần nó in ra, nối lại các dòng bị màn hình ngắt, và hàng mà mỗi dòng bắt đầu.
   const linesOf = ({ from, to, end = 0 }: Command) => {
      const lines: { text: string; row: number }[] = [];
      const last = to?.line ?? from.line;
      for (let row = from.line; row <= last; row++) {
         const line = screen.buffer.normal.getLine(row);
         if (!line || (row === last && !end)) continue;
         const wraps = screen.buffer.normal.getLine(row + 1)?.isWrapped && row < last;
         const part = line.translateToString(!wraps, 0, row === last ? end : undefined);
         if (line.isWrapped && lines.length) lines.at(-1)!.text += part;
         else lines.push({ text: part, row });
      }
      while (lines.length && !lines.at(-1)!.text.trim()) lines.pop();
      return lines;
   };
   const output = (command: Command) => linesOf(command).map((line) => line.text).join('\n').trimEnd();

   // Read once, and drawn only over the rows that hold exactly its text. After a change of width the text is wrapped again, and Windows prints
   // the screen again, so the rows are looked for anew, near the command; until they are found nothing is drawn, as other words may stand there.
   // VI: Chỉ đọc một lần, và chỉ vẽ lên đúng các hàng chứa chữ của nó. Sau khi đổi bề rộng, chữ được ngắt dòng lại và Windows in lại màn hình, nên
   // VI: phải tìm lại các hàng đó ở gần lệnh; chưa tìm thấy thì không vẽ gì, vì chỗ đó có thể là chữ khác.
   // `said` is the text without its spaces and line ends, and `skip` how much of it comes before the list. VI: `said` là chữ bỏ khoảng trắng và xuống dòng, `skip` là phần đứng trước danh sách.
   type Read = { read: Readable; said: string; skip: number; cols: number; top: number; rows: number; above: number; layout?: Layout; first: string; last: string };
   const results = new WeakMap<Command, Read | undefined>();
   const bare = (words: string) => words.replace(/\s/g, '');
   const placed = (command: Command, read: Pick<Read, 'read' | 'said' | 'skip'>, start: number, last: number): Read => {
      let end = last + 1;
      while (screen.buffer.normal.getLine(end)?.isWrapped) end++;
      const layout = layoutOf(read.read, end - start);
      const top = layout ? end - coverOf(layout, end - start) : start;
      return { ...read, cols: screen.cols, top: top - command.from.line, rows: end - top, above: top - start, layout, first: text(top), last: text(end - 1) };
   };
   const measure = (command: Command): Read | undefined => {
      const lines = linesOf(command);
      const words = (some: typeof lines) => some.map((line) => line.text).join('\n');
      const read = readResult(command.text, words(lines), command.code);
      return read && placed(command, { read, said: bare(words(lines)), skip: bare(words(lines.slice(0, read.from))).length }, lines[read.from]!.row, lines.at(-1)!.row);
   };
   const find = (command: Command, { read, said, skip }: Read) => {
      for (let away = 0; away <= 2 * screen.rows; away++) {
         for (const from of away ? [command.from.line - away, command.from.line + away] : [command.from.line]) {
            let start: number | undefined;
            let at = 0;
            for (let row = from; row < screen.buffer.normal.length; row++) {
               const words = bare(text(row));
               if (row === from && !words) break;
               if (at >= skip && words) start ??= row;
               if (!said.startsWith(words, at)) break;
               at += words.length;
               if (at === said.length) return start === undefined ? undefined : placed(command, { read, said, skip }, start, row);
            }
         }
      }
   };
   const result = (command: Command): Result | undefined => {
      if (command.from.isDisposed) return undefined;
      if (!results.has(command)) results.set(command, measure(command));
      let found = results.get(command);
      if (!found) return undefined;
      const top = command.from.line + found.top;
      if (found.cols !== screen.cols || text(top) !== found.first || text(top + found.rows - 1) !== found.last) {
         found = find(command, found);
         if (found) results.set(command, found);
      }
      return found?.layout && { command, read: found.read, layout: found.layout, top: command.from.line + found.top, rows: found.rows, above: found.above };
   };
   return {
      goLive: () => void (live = true),
      ended: () => {
         now = undefined;
         forget();
      },
      last: () => kept().at(-1),
      // The one a line belongs to, prompt included. VI: Lệnh mà một dòng thuộc về, kể cả dấu nhắc.
      at: (line: number) => (screen.buffer.active.type === 'normal' ? kept().find(({ at, to, end }) => line >= at.line && (line < to!.line || (line === to!.line && !!end))) : undefined),
      next: (line: number, back: boolean) => (back ? kept().findLast(({ at }) => at.line < line) : kept().find(({ at }) => at.line > line)),
      output,
      result,
      // The results with a row in sight. VI: Các kết quả có hàng đang thấy.
      results: () => {
         const { type, viewportY: top } = screen.buffer.active;
         if (type !== 'normal') return [];
         return kept().filter(({ at, to }) => to!.line >= top && at.line < top + screen.rows).flatMap((command) => result(command) ?? []);
      },
      stop: () => {
         heard.dispose();
         clearTimeout(starting);
         usePrompts.setState((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== tabId)), true);
         forget();
      },
   };
}
