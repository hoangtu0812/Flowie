// The commands of a terminal, each on its own (DTD-2080): the shell says where one starts and how it ended (OSC 133, from
// ai/shell-marks.ts), and the screen puts a mark beside it. xterm's markers follow the lines as they scroll
// and wrap, so nothing here counts them. A shell that says nothing has no marks and works as before.
// VI: Từng lệnh riêng của một terminal (DTD-2080): shell báo lệnh bắt đầu ở đâu và kết thúc ra sao (OSC 133, từ
// VI: ai/shell-marks.ts), còn màn hình đặt một dấu bên cạnh. Marker của xterm tự theo dòng khi cuộn và xuống dòng, nên ở đây không
// VI: phải đếm. Shell không báo gì thì không có dấu và vẫn chạy như trước.
import type { IMarker, Terminal } from '@xterm/xterm';
import { create } from 'zustand';
import { took } from './chat/activity';
import { codeWords, readCommand, stopped } from './command-words';
import { headAt } from './git-status';
import { extrasOf, type Extras } from './result-extras';
import { saveSettings, useApp } from './store';
import { foldRows, STAND, type Line } from './folds';
import { heightOf, kindOf, readResult, type Kind, type Readable } from '../ai/readable';

// `at` is the line of the prompt, `from` and `to` hold what was printed, up to column `end` of the last line.
// VI: `at` là dòng của dấu nhắc, `from` và `to` giữ phần được in ra, tới cột `end` của dòng cuối.
// `over` is when it ended, for one that was seen to. VI: `over` là lúc nó kết thúc, với lệnh mà app thấy kết thúc.
export type Command = { text: string; at: IMarker; from: IMarker; to?: IMarker; end?: number; code?: number; since?: number; took?: number; together?: boolean; drawn?: boolean; over?: number; folder?: string; extras?: Extras };
export type Commands = ReturnType<typeof followCommands>;
// A result that reads as a table, and the rows of the screen it has. `as` is how it stands there: as the table; as its own text, with one more row
// for the way back; or as its text for the moment, while the screen takes a new size, with the table drawn over it.
// VI: Kết quả đọc được thành bảng, và các hàng màn hình của nó. `as` là cách nó đang đứng: là bảng; là chữ gốc, kèm một hàng để quay lại; hoặc tạm
// VI: là chữ gốc trong lúc màn hình đổi cỡ, với bảng vẽ đè lên.
export type Result = { command: Command; read: Readable; as: 'table' | 'raw' | 'over'; top: number; rows: number; extras?: Extras };

// The command each terminal runs now, or ran last, by tab. VI: Lệnh mỗi terminal đang chạy, hoặc chạy gần nhất, theo tab.
export const useShells = create<Record<string, { text: string; state: 'working' | 'done' | 'failed' }>>(() => ({}));
// The folder each terminal was last seen in, by tab (TerminalPane.tsx). VI: Thư mục mà mỗi terminal đang đứng ở lần biết gần nhất, theo tab (TerminalPane.tsx).
export const useFolders = create<Record<string, string>>(() => ({}));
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
const apart = (one: string, other: string, prompts = usePrompts.getState()) => one in prompts && other in prompts && prompts[one] !== prompts[other];
// The terminals that the line being typed in each terminal leaves out. Chosen as the line begins and kept to its end, so none gets half a line; the
// marks on the tiles read the same choice. VI: Các terminal mà dòng đang gõ trong mỗi terminal bỏ qua. Chọn lúc bắt đầu dòng và giữ tới hết dòng, để
// VI: không terminal nào nhận nửa dòng; nhãn trên các ô đọc đúng lựa chọn này.
export const useLines = create<Record<string, string[] | undefined>>(() => ({}));
export const leftOut = (one: string, other: string, prompts = usePrompts.getState(), lines = useLines.getState()) => lines[one]?.includes(other) ?? apart(one, other, prompts);
// Whether a command is the agent whose session the terminal is known by, typed by hand. VI: Lệnh có phải là agent gõ tay, mà terminal đang mang phiên của nó, hay không.
export const runsAgent = (command?: string, agent?: string) => !!agent && !!command?.includes(agent);
// A prompt that Flowie draws (Prompts.tsx), by the number its shell gave it: where it stood, and of its command the time it began, how long it took, and the branch and changed files there.
// VI: Dấu nhắc do Flowie vẽ (Prompts.tsx), theo số mà shell đặt cho nó: đứng ở đâu, và về lệnh của nó: bắt đầu lúc nào, chạy bao lâu, nhánh và số file đã đổi ở đó.
type Ran = { since?: number; took?: number; branch?: string; changed?: number; extras?: Extras };
export type Prompt = { id: number; folder: string; state: 'waits' | 'runs' | 'over'; ran?: Ran };
// What the shell does not print about them, so a terminal that comes back has it too. VI: Những gì shell không in ra về chúng, để terminal mở lại vẫn có.
const RAN_KEY = 'flowie-prompts';
const MOST_RAN = 500;
const ran = new Map<string, Ran>((() => {
   try {
      return JSON.parse(localStorage.getItem(RAN_KEY) ?? '[]');
   } catch {
      return [];
   }
})());
function keepRan(key: string, what: Ran) {
   ran.delete(key);
   ran.set(key, what);
   for (const old of [...ran.keys()].slice(0, -MOST_RAN)) ran.delete(old);
   localStorage.setItem(RAN_KEY, JSON.stringify([...ran]));
}
export const terminalCommands = new Map<string, Commands>();

export function followCommands(screen: Terminal, tabId: string, typedTogether: (tabId: string) => boolean | undefined) {
   let all: Command[] = [];
   let prompt: IMarker | undefined;
   let now: Command | undefined;
   let starting: ReturnType<typeof setTimeout> | undefined;
   // What a screen prints again when it comes back has no times of its own. VI: Phần màn hình in lại khi quay về không có thời gian riêng.
   let live = false;
   const prompts = new Map<number, Prompt>();
   let drawn: Prompt | undefined;
   // The shell can print its prompt anew when asked. VI: Shell in lại được dấu nhắc khi được bảo.
   let told = false;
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

   // Windows can print the screen again on other rows after a change of size, and a mark made before it may be left on a row that is
   // empty or holds other words: it is drawn only beside the line of its command.
   // VI: Sau khi đổi cỡ, Windows có thể in lại màn hình ở hàng khác, và dấu có từ trước có thể nằm lại trên hàng trống hay hàng có chữ
   // VI: khác: dấu chỉ được vẽ khi đứng cạnh đúng dòng lệnh của nó.
   let sizes = 0;
   const onItsLine = ({ at, from, text: typed }: Command) => {
      let said = '';
      for (let row = at.line; row <= from.line; row++) said += text(row);
      return !!text(at.line).trim() && bare(said).includes(bare(typed.split('\n')[0]!));
   };

   const mark = (command: Command) => {
      const made = sizes;
      const drawn = screen.registerDecoration({ marker: command.at, layer: 'top' });
      drawn?.onRender((place) => {
         const width = place.closest<HTMLElement>('.xterm-screen')?.clientWidth ?? 0;
         place.classList.toggle('command-mark', made === sizes || onItsLine(command));
         place.dataset.command = command.code && !stopped(command.code) ? 'failed' : 'done';
         place.style.setProperty('--row', `${width}px`);
         const words = [codeWords(command.code), command.took && command.took >= 1000 ? took(command.took) : ''].filter(Boolean).join('  ');
         // Only where the line leaves room for it. VI: Chỉ khi dòng còn chỗ cho nó.
         const line = screen.buffer.normal.getLine(command.at.line)?.translateToString(true).trimEnd() ?? '';
         place.dataset.words = line.length + words.length + 4 < screen.cols ? words : '';
      });
   };

   // The results whose rows are not those of their text now, and that text. VI: Các kết quả mà hàng trên màn hình lúc này không phải là chữ của chúng, và chữ đó.
   type Fold = { as: 'table' | 'raw'; lines: Line[]; seen: [number, string][] };
   const folds = new Map<Command, Fold>();
   const rows = foldRows(screen);
   // While the screen takes a new size, or gets back what it had, the text of every result is in it, as Windows prints it again by its own rows.
   // VI: Trong lúc màn hình đổi cỡ, hoặc nhận lại những gì nó đã có, chữ của mọi kết quả nằm ở đó, vì Windows in lại chúng theo hàng của nó.
   let sizing = performance.now();
   let calm: ReturnType<typeof setTimeout> | undefined;
   // What is still to be asked for the commands that ended meanwhile. VI: Những gì còn phải hỏi cho các lệnh kết thúc trong lúc đó.
   const late: (() => void)[] = [];
   const readable = (kind: Kind) => useApp.getState().settings?.readable?.[kind] !== false;
   const looked = () => useApp.getState().finding?.tabId === tabId;

   const heard = screen.parser.registerOscHandler(133, (said) => {
      const [kind] = said;
      if (kind === 'A') {
         // The prompt is back with no word of how the command ended: the shell it ran in is gone. VI: Dấu nhắc trở lại mà không rõ lệnh kết thúc ra sao: shell chạy nó không còn nữa.
         if (now) forget();
         now = undefined;
         clearTimeout(starting);
         usePrompts.setState({ [tabId]: true });
         prompt = screen.registerMarker(0);
         if (drawn) drawn.state = 'over';
         const [, id, folder] = /;flowie=(\w+)(?:;cwd=(.*))?$/s.exec(said) ?? [];
         drawn = folder ? { id: Number(id), folder, state: 'waits', ran: ran.get(`${tabId}:${id}`) } : undefined;
         if (drawn) prompts.set(drawn.id, drawn);
         told = !!id;
         // The person has a prompt of their own, so that is what stays until they choose. VI: Người dùng có dấu nhắc riêng, nên giữ nguyên nó tới khi họ chọn.
         if (id === 'own' && live && !useApp.getState().settings?.prompt) void saveSettings({ prompt: 'mine' }).catch(() => {});
      } else if (kind === 'C' && prompt) {
         const from = screen.registerMarker(0);
         const text = readCommand(said);
         now = { text, at: prompt, from, drawn: !!drawn, folder: drawn?.folder ?? useFolders.getState()[tabId], extras: drawn?.ran?.extras, ...(live && { since: Date.now(), together: typedTogether(tabId) }) };
         if (drawn) {
            drawn.state = 'runs';
            if (live) keepRan(`${tabId}:${drawn.id}`, (drawn.ran = { since: Date.now(), ...headAt(drawn.folder) }));
         }
         clearTimeout(starting);
         starting = setTimeout(() => usePrompts.setState({ [tabId]: false }), RUNS);
         tell(now, 'working');
      } else if (kind === 'D' && now) {
         const code = Number(said.split(';')[1]) || 0;
         const command: Command = { ...now, code, to: screen.registerMarker(0), end: screen.buffer.active.cursorX, ...(now.since && { took: Date.now() - now.since, over: performance.now() }) };
         if (live && drawn?.ran?.since) keepRan(`${tabId}:${drawn.id}`, Object.assign(drawn.ran, { took: Date.now() - drawn.ran.since }));
         now = undefined;
         tell(command, code && !stopped(code) ? 'failed' : 'done');
         if (!live && !inPlace(command)) return true;
         all = [...all.filter(({ at }) => !at.isDisposed), command];
         if (!command.drawn) mark(command);
         const own = drawn;
         const ask = () => {
            const read = results.get(command)?.read;
            if (!read || !command.folder) return;
            void extrasOf(read, command.folder).then((extras) => {
               if (!extras) return;
               command.extras = extras;
               if (own?.ran) keepRan(`${tabId}:${own.id}`, Object.assign(own.ran, { extras }));
               screen.refresh(0, screen.rows - 1);
            }, () => {});
         };
         if (!kindOf(command.text)) return true;
         if (live && sizing) late.push(ask);
         if (sizing) return true;
         measured(command);
         arrange();
         if (live) ask();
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
   const output = (command: Command) => results.get(command)?.text ?? linesOf(command).map((line) => line.text).join('\n').trimEnd();

   // Read once, and drawn only over the rows that hold exactly its text. After a change of width the text is wrapped again, and Windows prints
   // the screen again, so the rows are looked for anew, near the command; until they are found nothing is drawn, as other words may stand there.
   // VI: Chỉ đọc một lần, và chỉ vẽ lên đúng các hàng chứa chữ của nó. Sau khi đổi bề rộng, chữ được ngắt dòng lại và Windows in lại màn hình, nên
   // VI: phải tìm lại các hàng đó ở gần lệnh; chưa tìm thấy thì không vẽ gì, vì chỗ đó có thể là chữ khác.
   // `said` is the text without its spaces and line ends, and `skip` how much of it comes before the list. VI: `said` là chữ bỏ khoảng trắng và xuống dòng, `skip` là phần đứng trước danh sách.
   // `tail` is the empty rows after it, which the table takes too, as it takes those before it. `seen` is what two of its rows hold, by how far down they are: it is still there while they do.
   // VI: `tail` là các hàng trống sau nó, bảng chiếm luôn, như các hàng trống trước nó. `seen` là chữ của hai hàng, theo khoảng cách từ trên xuống: còn đúng thì kết quả còn ở đó.
   // `text` is all it printed and `own` the part the table stands for, as they were when it ended. VI: `text` là toàn bộ phần đã in và `own` là phần mà bảng thay cho, đúng như lúc lệnh kết thúc.
   type Read = { read: Readable; text: string; own: string; said: string; skip: number; tail: number; cols: number; top: number; rows: number; seen: [number, string][] };
   const results = new WeakMap<Command, Read | undefined>();
   const bare = (words: string) => words.replace(/\s/g, '');
   const emptyAfter = (row: number, most: number) => {
      let count = 0;
      while (count < most && !text(row + count).trim()) count++;
      return count;
   };
   const placed = (command: Command, read: Pick<Read, 'read' | 'text' | 'own' | 'said' | 'skip' | 'tail'>, start: number, last: number): Read => {
      let end = last + 1;
      while (screen.buffer.normal.getLine(end)?.isWrapped) end++;
      const seen = [start, end - 1];
      if (!read.skip) while (start > command.at.line + 1 && !text(start - 1).trim()) start--;
      end += emptyAfter(end, read.tail);
      return { ...read, cols: screen.cols, top: start - command.from.line, rows: end - start, seen: seen.map((row) => [row - start, text(row)]) };
   };
   const measure = (command: Command): Read | undefined => {
      const lines = linesOf(command);
      const words = (some: typeof lines) => some.map((line) => line.text).join('\n');
      const read = readResult(command.text, words(lines), command.code);
      const last = lines.at(-1)?.row ?? 0;
      const tail = command.end ? 0 : emptyAfter(last + 1, (command.to?.line ?? 0) - last - 1);
      const start = lines.slice(read?.from).find((line) => line.text.trim())?.row ?? 0;
      return read && placed(command, { read, text: words(lines).trimEnd(), own: words(lines.slice(read.from)).trimEnd(), said: bare(words(lines)), skip: bare(words(lines.slice(0, read.from))).length, tail }, start, last);
   };
   // The rows of a result: its command, its first, the one after it, and the first and last of its list. VI: Các hàng của một kết quả: lệnh, hàng đầu, hàng ngay sau nó, và hàng đầu, hàng cuối của danh sách.
   type Place = { at: number; from: number; to: number; start: number; last: number };
   // Every place that holds a result right under its command, away from the rows that others have. The line of the command is asked for too,
   // as the same text may have been printed by something else. VI: Mọi chỗ chứa một kết quả ngay dưới lệnh của nó, trừ các hàng kết quả khác đang
   // VI: có. Đòi cả dòng lệnh, vì cùng chữ đó có thể do thứ khác in ra.
   const places = (command: Command, { said, skip, tail }: Read, first: number, last: number, words: (row: number) => string, free: (from: number, to: number) => boolean) => {
      const typed = bare(command.text.split('\n').at(-1)!);
      // The row where the line of the command starts. VI: Hàng mà dòng lệnh bắt đầu.
      const lineAbove = (from: number) => {
         let said = '';
         for (let row = from - 1; row >= Math.max(0, from - 2 - Math.ceil(command.text.length / screen.cols)); row--) {
            said = words(row) + said;
            if (!said.includes(typed)) continue;
            // A longer command that starts the same, as `git status; echo done`, is another one. What a prompt puts at the right may follow.
            // VI: Lệnh dài hơn mà mở đầu giống vậy, như `git status; echo done`, là lệnh khác. Phần dấu nhắc in ở bên phải thì được đứng sau.
            if (/^[;|&<>-]/.test(said.slice(said.lastIndexOf(typed) + typed.length))) return undefined;
            while (screen.buffer.normal.getLine(row)?.isWrapped) row--;
            return row;
         }
      };
      const found: Place[] = [];
      for (let from = Math.max(0, first); from <= last; from++) {
         if (!words(from)) continue;
         let start: number | undefined;
         let at = 0;
         for (let row = from; row < screen.buffer.normal.length && said.startsWith(words(row), at); row++) {
            if (at >= skip && words(row)) start ??= row;
            at += words(row).length;
            if (at < said.length) continue;
            const at0 = start === undefined || !free(start, row + 1) ? undefined : lineAbove(from);
            if (at0 === undefined) break;
            found.push({ at: at0, from, to: row + 1 + emptyAfter(row + 1, tail), start: start!, last: row });
            from = row;
            break;
         }
      }
      // At a new size Windows prints again what it still has, and not always on the rows it came from: a few lines in the middle can be written
      // over or stand there twice. What is left right under the line of the command, up to the last words of the result, is still that result.
      // VI: Khi đổi cỡ, Windows in lại phần nó còn giữ, và không phải lúc nào cũng đúng hàng cũ: vài dòng ở giữa có thể bị ghi đè hoặc lặp lại.
      // VI: Phần còn lại ngay dưới dòng lệnh, tới những chữ cuối của kết quả, vẫn là kết quả đó.
      for (let line = Math.max(0, first - screen.rows); typed && line <= last; line++) {
         if (!words(line).endsWith(typed) || found.some(({ at, to }) => line >= at && line < to)) continue;
         let end: number | undefined;
         let start: number | undefined;
         for (let row = line + 1; row < screen.buffer.normal.length && said.includes(words(row)); row++) {
            if (!words(row)) continue;
            if (!skip || !said.slice(0, skip).includes(words(row))) start ??= row;
            if (said.endsWith(words(row))) end = row;
         }
         const at = end === undefined || start === undefined || start >= end || !free(start, end + 1) ? undefined : lineAbove(line + 1);
         if (at !== undefined) found.push({ at, from: line + 1, to: end! + 1 + emptyAfter(end! + 1, tail), start: start!, last: end! });
      }
      return found.sort((one, other) => one.from - other.from);
   };
   // Puts every result in its place, all of them together: one place has one result. Those of the same text (`git status` run again) can only be
   // told apart by their order, so when one of them has moved they are all placed anew, the last in the last place. The longest text goes
   // first, as a shorter one may be part of it. A result without a place of its own is not drawn: the text stays as it was printed.
   // VI: Đặt mọi kết quả vào chỗ của nó, làm cùng một lượt: mỗi chỗ chỉ có một kết quả. Những kết quả cùng chữ (`git status` chạy lại) chỉ phân
   // VI: biệt được theo thứ tự, nên khi một cái đã dời thì đặt lại cả nhóm, cái cuối vào chỗ cuối. Chữ dài hơn được đặt trước, vì chữ ngắn hơn có thể
   // VI: là một phần của nó. Kết quả không có chỗ riêng thì không vẽ: chữ giữ nguyên như lúc in.
   let moved = true;
   const measured = (command: Command) => {
      if (results.has(command) || command.from.isDisposed) return;
      results.set(command, measure(command));
      moved = true;
   };
   // The marks go with the text they belong to: one left on a row that goes away at the next width would take its command with it.
   // VI: Các dấu đi theo chữ của chúng: dấu nằm lại trên hàng sẽ mất ở bề rộng kế tiếp thì kéo theo cả lệnh của nó.
   const anchor = (command: Command, { at, from, to }: Place) => {
      if (command.at.line === at && command.from.line === from && command.to?.line === to) return;
      const raw = useRaw.getState()[command.at.id];
      const { baseY, cursorY } = screen.buffer.normal;
      for (const marker of [command.at, command.from, command.to]) marker?.dispose();
      const [atRow, fromRow, toRow] = [at, from, to].map((row) => screen.registerMarker(row - baseY - cursorY));
      Object.assign(command, { at: atRow, from: fromRow, to: toRow, end: 0 });
      if (raw) showRaw(command, true);
      if (!command.drawn) mark(command);
   };
   const move = () => void (moved = true);
   const watched = [screen.onWriteParsed(() => (move(), rest())), screen.onResize(() => (sizes++, move()))];
   const settle = () => {
      if (!moved || screen.buffer.active.type !== 'normal') return;
      moved = false;
      const found = kept().flatMap((command) => {
         const read = results.get(command);
         return read ? [{ command, read, top: command.from.line + read.top }] : [];
      });
      type One = (typeof found)[number];
      const meet = (one: { top: number; read: Read }, from: number, to: number) => one.top < to && from < one.top + one.read.rows;
      const still = ({ read, top }: One) => read.cols === screen.cols && read.seen.every(([row, said]) => text(top + row) === said);
      // One whose rows were written over may have been printed again as text, and is looked for as such. VI: Kết quả có hàng bị ghi đè có thể vừa được in lại thành chữ, nên được tìm lại như chữ.
      for (const one of found) if (folds.has(one.command) && !still(one)) folds.delete(one.command), (one.read = { ...one.read, cols: 0 });
      const folded = found.filter(({ command }) => folds.has(command));
      const every = found.filter((one) => !folded.includes(one));
      const groups = Map.groupBy(every, ({ command, read }) => `${command.text}\n${read.said}`);
      const there = every.filter(still);
      const lost = [...groups.values()].filter((group) => group.some((one) => !there.includes(one) || there.some((other) => other !== one && meet(other, one.top, one.top + one.read.rows))));
      if (!lost.length) return;
      const taken: { top: number; read: Read }[] = [...folded, ...there.filter((one) => !lost.some((group) => group.includes(one)))];
      const read: string[] = [];
      const words = (row: number) => (read[row] ??= bare(text(row)));
      // Nor what the running command prints: the same words there are its own, not those of an earlier run that was cleared.
      // VI: Cũng không lấy phần lệnh đang chạy in ra: cùng chữ ở đó là của nó, không phải của lần chạy trước đã bị xoá.
      const free = (from: number, to: number) => !taken.some((one) => meet(one, from, to)) && !(now && to > now.from.line);
      for (const group of lost.sort(([one], [other]) => other!.read.said.length - one!.read.said.length)) {
         const lines = group.map(({ command }) => command.from.line);
         const found = places(group[0]!.command, group[0]!.read, Math.min(...lines) - 2 * screen.rows, Math.max(...lines) + 2 * screen.rows, words, free);
         for (const { command, read } of group.toReversed()) {
            const place = found.pop();
            if (place) anchor(command, place);
            const now = place ? placed(command, read, place.start, place.last) : { ...read, cols: 0 };
            results.set(command, now);
            if (place) taken.push({ top: command.from.line + now.top, read: now });
         }
      }
   };
   // Gives a result the rows of what is wanted of it now. VI: Cho kết quả đúng số hàng của thứ đang cần hiện.
   const fold = (command: Command) => {
      const read = results.get(command);
      if (!read || read.cols !== screen.cols || command.at.isDisposed || command.from.isDisposed) return;
      const now = folds.get(command);
      const { height, width } = rows.cell();
      const as = sizing || looked() || !readable(read.read.kind) ? undefined : useRaw.getState()[command.at.id] ? 'raw' : 'table';
      if (as === 'table' && !height) return;
      const want = as === 'table' ? Math.ceil((heightOf(read.read, width) + 2) / height) : undefined;
      if (now?.as === as && (!want || want === read.rows)) return;
      const start = command.from.line + read.top;
      const { baseY, cursorY } = screen.buffer.normal;
      if (baseY + cursorY < start + read.rows) return;
      const lines = now?.lines ?? rows.take(start, read.rows);
      const shown = as === 'table' ? Array.from({ length: want! }, rows.stand) : as ? [...lines, rows.stand()] : lines;
      rows.replace(start, read.rows, shown);
      if (as) folds.set(command, { as, lines, seen: now?.seen ?? read.seen });
      else folds.delete(command);
      const own = now?.seen ?? read.seen;
      const seen: Read['seen'] = as === 'table' ? [[0, STAND], [shown.length - 1, STAND]] : as ? [...own, [lines.length, STAND]] : own;
      results.set(command, { ...read, rows: shown.length, seen });
   };
   let arranging = false;
   const arrange = () => {
      // Putting a mark in its place can ask for this again. VI: Đặt lại một dấu có thể gọi lại chính việc này.
      if (arranging) return;
      arranging = true;
      for (const command of folds.keys()) if (command.at.isDisposed || command.from.isDisposed) folds.delete(command);
      settle();
      for (const command of kept()) fold(command);
      arranging = false;
   };
   // The new size is taken once the program has printed for it, or after a while when it never stops. VI: Cỡ mới coi như xong khi chương trình đã in xong cho nó, hoặc sau một lúc nếu nó không ngừng in.
   const [QUIET, LONGEST] = [250, 1500];
   const rest = () => {
      if (!sizing) return;
      clearTimeout(calm);
      calm = setTimeout(() => {
         sizing = 0;
         for (const command of kept()) if (kindOf(command.text)) measured(command);
         arrange();
         for (const ask of late.splice(0)) ask();
         screen.refresh(0, screen.rows - 1);
      }, Math.max(0, Math.min(QUIET, sizing + LONGEST - performance.now())));
   };
   const resize = screen.resize.bind(screen);
   screen.resize = (cols, height) => {
      if (cols !== screen.cols || height !== screen.rows) {
         sizing ||= performance.now();
         arrange();
         rest();
      }
      resize(cols, height);
   };
   const choices = [
      useRaw.subscribe(arrange),
      useApp.subscribe((state, before) => {
         if (state.finding?.tabId !== before.finding?.tabId || state.settings?.readable !== before.settings?.readable) arrange();
      }),
   ];
   const result = (command: Command): Result | undefined => {
      measured(command);
      settle();
      fold(command);
      const found = results.get(command);
      if (!found || command.from.isDisposed || found.cols !== screen.cols) return undefined;
      const as = folds.get(command)?.as ?? (sizing && readable(found.read.kind) && !looked() && !useRaw.getState()[command.at.id] ? 'over' : undefined);
      return as && { command, read: found.read, as, top: command.from.line + found.top, rows: found.rows, extras: command.extras };
   };
   return {
      goLive: () => {
         live = true;
         sizing = performance.now();
         rest();
      },
      ended: () => {
         now = undefined;
         forget();
      },
      last: () => kept().at(-1),
      prompts,
      // Whether the prompt in sight is of another kind than the one chosen now, and nothing runs. VI: Dấu nhắc đang thấy có khác kiểu vừa chọn không, khi không có gì đang chạy.
      outdated: (own: boolean) => told && !now && !!drawn === own,
      // The one a line belongs to, prompt included. VI: Lệnh mà một dòng thuộc về, kể cả dấu nhắc.
      at: (line: number) => (screen.buffer.active.type === 'normal' ? kept().find(({ at, to, end }) => line >= at.line && (line < to!.line || (line === to!.line && !!end))) : undefined),
      next: (line: number, back: boolean) => (back ? kept().findLast(({ at }) => at.line < line) : kept().find(({ at }) => at.line > line)),
      output,
      // The text selected on the screen, with the text of each table in it instead of its blank rows. VI: Chữ đang bôi chọn trên màn hình, với chữ gốc của mỗi bảng thay cho các hàng trống của nó.
      selected: () => {
         const range = screen.getSelectionPosition();
         if (!range) return undefined;
         const [from, to] = [range.start.y + Number(range.start.x > 0), range.end.y - Number(!range.end.x)];
         const covered = [...folds].map(([command, { as }]) => ({ as, own: results.get(command)!.own, top: command.from.line + results.get(command)!.top, rows: results.get(command)!.rows }))
            .filter(({ top, rows }) => top <= to && top + rows > from).sort((one, other) => one.top - other.top);
         return screen.getSelection().replace(new RegExp(`(${STAND}\\r?\\n)*${STAND}(\\r?\\n)?`, 'g'), (_all, _row, end = '') => {
            const one = covered.shift();
            return one?.as === 'table' ? one.own + end : '';
         });
      },
      result,
      // The line where a command that will read as a table is printing, while it runs. VI: Dòng mà lệnh sẽ đọc thành bảng đang in tới, khi nó còn chạy.
      busy: () => {
         const { type, baseY, cursorX, cursorY } = screen.buffer.active;
         const kind = live && now && type === 'normal' && !now.from.isDisposed ? kindOf(now.text) : undefined;
         return kind && readable(kind) ? baseY + cursorY + Number(cursorX > 0) : undefined;
      },
      // The results with a row in sight. VI: Các kết quả có hàng đang thấy.
      results: () => {
         const { type, viewportY: top } = screen.buffer.active;
         if (type !== 'normal') return [];
         const inSight = () => kept().filter(({ at, to }) => to!.line >= top && at.line < top + screen.rows);
         inSight().forEach(measured);
         settle();
         return inSight().flatMap((command) => result(command) ?? []);
      },
      stop: () => {
         heard.dispose();
         rows.stop();
         clearTimeout(calm);
         for (const one of choices) one();
         for (const one of watched) one.dispose();
         clearTimeout(starting);
         usePrompts.setState((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== tabId)), true);
         forget();
      },
   };
}
