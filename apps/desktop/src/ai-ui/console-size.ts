// A new size for a terminal of Windows (DTD-2266). After every change the Windows console prints its whole screen again. It keeps the first
// row of its screen first, and drops rows from the top only when the text no longer fits. xterm wraps the lines anew and puts its screen
// elsewhere: higher, and the print goes over lines that are lost; lower, and lines stand there twice. So on Windows the first row is set by
// the console's rule, from where rows stand and never from what they say: a program may print the same line twice.
// The phone does the same in the page of its terminal (apps/mobile/src/terminal-page.ts), which is one string for a web view and can import
// nothing: a change of the rule goes into both.
// VI: Cỡ mới cho terminal của Windows (DTD-2266). Sau mỗi lần đổi cỡ, console của Windows in lại cả màn hình. Nó giữ hàng đầu màn hình ở đầu,
// VI: chỉ bỏ bớt hàng từ trên khi chữ không còn vừa. xterm ngắt lại dòng rồi đặt màn hình ở chỗ khác: cao hơn thì lần in lại đè mất dòng, thấp
// VI: hơn thì dòng hiện hai lần. Vì vậy trên Windows hàng đầu được đặt theo quy tắc của console, dựa vào vị trí các hàng chứ không dựa vào nội
// VI: dung: chương trình có thể in hai dòng giống hệt nhau.
// VI: Điện thoại làm y như vậy trong trang terminal của nó (apps/mobile/src/terminal-page.ts), vốn là một chuỗi cho web view và không import
// VI: được gì: đổi quy tắc thì phải sửa cả hai nơi.
import type { Terminal } from '@xterm/xterm';
import type { Part, Size } from '../ai/pty';

type Row = { isWrapped: boolean; translateToString(trim?: boolean): string; getString(column: number): string; getBg(column: number): number; replaceCells(from: number, to: number, cell: unknown): void };
type Rows = {
   lines: { length: number; get(row: number): Row | undefined; pop(): void; push(row: Row): void };
   ybase: number; ydisp: number; y: number; x: number;
   getNullCell(): unknown; getBlankLine(look: unknown): Row;
};
type Service = { buffers: { normal: Rows; active: Rows }; _onScroll: { fire(row: number): void } };

// How the console starts to print its screen again: it may hide the cursor, tell its size and scroll by a row first. PART is the start of
// that at the end of a piece of output, which can be cut anywhere.
// VI: Cách console bắt đầu in lại màn hình: trước đó nó có thể ẩn con trỏ, báo cỡ và cuộn một hàng. PART là đoạn đầu của phần đó ở cuối một
// VI: mẩu output, vốn có thể bị cắt ở bất kỳ đâu.
const AGAIN = /(\x1b\[\?25l)?(\x1b\[8;\d+;\d+t)?(\x1b\[m)?(\x1b\[\d+;1H[\r\n]+)?\x1b\[H/;
const PART = /(\x1b\[\?25l)?(\x1b\[8;\d+;\d+t)?(\x1b\[m)?(\x1b\[\d+;1H[\r\n]*)?(\x1b(\[[?\d;]*)?)?$/;
// How long a print that does not come is waited for. VI: Chờ lần in lại bao lâu khi nó không tới.
const WAIT = 1000;

// Makes `resize` of this screen follow the rule. VI: Cho `resize` của màn hình này theo quy tắc đó.
function resizeAsConsole(screen: Terminal) {
   const service = (screen as unknown as { _core: { _bufferService: Service } })._core._bufferService;
   const plain = screen.resize.bind(screen);
   screen.options.reflowCursorLine = true;
   // A full-screen program covers that screen. The console wraps what is under it once, as the program ends, from the size it had when the
   // program began; so what it held then is kept until the program ends.
   // VI: Chương trình toàn màn hình che màn hình đó. Console chỉ ngắt lại phần bên dưới một lần, khi chương trình kết thúc, tính từ cỡ lúc chương
   // VI: trình bắt đầu; nên những gì nó có lúc đó được giữ tới khi chương trình kết thúc.
   let covered: { empty: boolean; under: number; count: number; column: number } | undefined;
   screen.buffer.onBufferChange(() => void (covered = undefined));
   // The column of a cursor that went on to a row of its own, counted from the start of its line. VI: Cột của con trỏ đã sang một hàng riêng, đếm từ đầu dòng của nó.
   let over = 0;
   screen.resize = (cols, rows) => {
      const buffer = service.buffers.normal;
      const { lines } = buffer;
      const full = service.buffers.active !== buffer;
      const old = screen.cols;
      if (cols === old && (!full || rows === screen.rows)) return plain(cols, rows);
      const wrapped = (row: number) => !!lines.get(row)?.isWrapped;
      const words = (row: number) => !!lines.get(row)!.translateToString(true).trim();
      const ends = () => {
         let row = lines.length - 1;
         while (row > 0 && !words(row)) row--;
         return row;
      };
      const startOf = (row: number) => {
         while (row > 0 && wrapped(row)) row--;
         return row;
      };
      let last = ends();
      const atEnd = buffer.ydisp === buffer.ybase;
      const held = covered ?? { empty: last < buffer.ybase || !words(last), under: Math.max(0, buffer.ybase + buffer.y - last), count: 0, column: 0 };
      if (!covered) {
         // The console knows nothing of the rows above its screen. VI: Console không biết gì về các hàng ở trên màn hình của nó.
         lines.get(buffer.ybase)!.isWrapped = false;
         for (let row = buffer.ybase; row <= last; row++) {
            if (!wrapped(row)) held.count++;
            if (wrapped(row + 1)) continue;
            // Spaces it fills the rest of a row with are no part of the line. VI: Dấu cách nó dùng để lấp phần còn lại của hàng không thuộc về dòng.
            const line = lines.get(row)!;
            let end = old;
            while (end > 0 && line.getString(end - 1) === ' ' && !line.getBg(end - 1)) end--;
            if (end < old) line.replaceCells(end, old, buffer.getNullCell());
         }
         // Where the cursor is in the last line, when it stands there. VI: Con trỏ đang ở đâu trong dòng cuối, khi nó đứng ở đó.
         if (!held.empty && buffer.ybase + buffer.y === last) held.column = (last - startOf(last)) * old + buffer.x;
         // On the row the last size took it to, it still belongs to the line above. VI: Ở hàng mà cỡ trước đã đưa nó tới, nó vẫn thuộc dòng ở trên.
         else if (over && startOf(last) + Math.floor(over / old) === buffer.ybase + buffer.y && over % old === buffer.x) (held.column = over), (held.under = 0);
         over = 0;
         if (full) covered = held;
      }
      plain(cols, rows);
      last = ends();
      let top = last + 1;
      for (let left = held.count; top > 0 && left; ) if (!wrapped(--top)) left--;
      // The space after a prompt can be all that goes on to another row, and takes the cursor there. VI: Dấu cách sau dấu nhắc có thể là thứ duy nhất sang hàng khác, và kéo con trỏ theo.
      const under = Math.max(held.under, held.column ? startOf(last) + Math.floor(held.column / cols) - last : 0);
      const first = held.empty ? last + (words(last) ? 1 : 0) : Math.max(top, last + under - rows + 1);
      while (lines.length > first + rows) lines.pop();
      // A full buffer drops its oldest row for each new one. VI: Buffer đã đầy thì mỗi hàng mới làm mất hàng cũ nhất.
      for (let more = first + rows - lines.length; more > 0; more--) lines.push(buffer.getBlankLine(buffer.getNullCell()));
      buffer.ybase = lines.length - rows;
      buffer.ydisp = atEnd ? buffer.ybase : Math.min(buffer.ydisp, buffer.ybase);
      buffer.y = Math.min(rows - 1, Math.max(0, last + under - first));
      if (under > held.under) over = held.column;
      if (full) return;
      // The scroll bar goes with it. VI: Thanh cuộn đi theo.
      service._onScroll.fire(buffer.ydisp);
      screen.refresh(0, rows - 1);
   };
}

const same = (one: Size, other: Size) => one.cols === other.cols && one.rows === other.rows;

// The same on macOS and Linux (DTD-2354), where the terminal itself says in its output from where a size counts, and that is `told`. A shell
// redraws its prompt by going up the rows it had at the size before. On a screen that is wider already the prompt has fewer rows, and the
// shell clears lines above it. A terminal that never said a size, one of a daemon from before an update, has the screen changed at once.
// VI: Việc tương tự trên macOS và Linux (DTD-2354): ở đó chính terminal báo trong output rằng cỡ mới tính từ đâu, và đó là `told`. Shell vẽ lại
// VI: dấu nhắc bằng cách lùi lên số hàng nó có ở cỡ trước. Trên màn hình đã rộng ra thì dấu nhắc ít hàng hơn, và shell xóa mất các dòng ở
// VI: trên. Terminal chưa từng báo cỡ, tức là của daemon có từ trước khi cập nhật, thì màn hình đổi ngay.
export function sizeWithOutput(screen: Terminal, ask: (size: Size) => void) {
   let tells = false;
   let coming: Size | undefined;
   let waiting: ReturnType<typeof setTimeout> | undefined;
   const stop = () => {
      clearTimeout(waiting);
      coming = undefined;
   };
   return {
      want: (next: Size) => {
         if (same(next, coming ?? screen)) return;
         stop();
         if (tells) {
            coming = next;
            waiting = setTimeout(() => (stop(), screen.resize(next.cols, next.rows)), WAIT);
         } else screen.resize(next.cols, next.rows);
         ask(next);
      },
      told: (size: Size) => {
         tells = true;
         if (coming && same(size, coming)) stop();
         screen.resize(size.cols, size.rows);
      },
      stop,
   };
}

// Gives a screen its sizes at the right place in the output: a size counts from where the console starts to print its screen again, as output
// of the old size can still come after the size was asked for. `write` of the screen looks for that place. `ask` tells the terminal a size.
// VI: Cho màn hình nhận cỡ ở đúng chỗ trong output: cỡ mới tính từ chỗ console bắt đầu in lại màn hình, vì output của cỡ cũ còn có thể tới sau
// VI: khi đã xin cỡ mới. `write` của màn hình tìm chỗ đó. `ask` báo cỡ cho terminal.
export function sizeWithConsole(screen: Terminal, ask: (size: Size) => void) {
   resizeAsConsole(screen);
   const plain = screen.write.bind(screen);
   // The size of what is written now, the one the console is to print for, and the one wanted after it. VI: Cỡ của phần đang ghi, cỡ mà console sắp in cho, và cỡ muốn có sau đó.
   let size: Size = { cols: screen.cols, rows: screen.rows };
   let coming: (Size & { done?: () => void }) | undefined;
   let wanted: Size | undefined;
   let waiting: ReturnType<typeof setTimeout> | undefined;
   let cut = '';
   screen.onResize(({ cols, rows }) => coming || (size = { cols, rows }));
   const come = () => {
      clearTimeout(waiting);
      if (!coming) return;
      const { cols, rows, done } = coming;
      coming = undefined;
      size = { cols, rows };
      plain('', () => {
         screen.resize(cols, rows);
         done?.();
      });
      if (cut) plain(cut);
      cut = '';
      const next = wanted;
      wanted = undefined;
      if (next) want(next);
   };
   const wait = (next: Size, done?: () => void) => {
      coming = { ...next, done };
      clearTimeout(waiting);
      waiting = setTimeout(come, WAIT);
   };
   // One size at a time: while the tile is being dragged the console prints for one, and then gets the latest, so no print is taken for another's.
   // VI: Mỗi lúc một cỡ: khi đang kéo ô, console in cho một cỡ rồi nhận cỡ mới nhất, nên không lần in nào bị nhầm là của cỡ khác.
   const want = (next: Size) => {
      if (coming) return void (wanted = next);
      if (same(next, size)) return;
      wait(next);
      ask(next);
   };
   screen.write = (data, done) => {
      if (!coming || typeof data !== 'string') return plain(data, done);
      const all = cut + data;
      const at = all.search(AGAIN);
      cut = at < 0 ? PART.exec(all)![0] : '';
      if (at < 0) return plain(all.slice(0, all.length - cut.length), done);
      plain(all.slice(0, at));
      come();
      // Not looked at again: the next size was asked for only now, and this print is not for it. VI: Không xem lại phần này: cỡ kế tiếp vừa mới được xin, lần in này không phải cho nó.
      plain(all.slice(at), done);
   };
   return {
      want,
      // A size the terminal got from elsewhere, as from a phone. VI: Cỡ mà terminal nhận từ nơi khác, như từ điện thoại.
      got: (next: Size, done: () => void) => {
         wanted = undefined;
         come();
         if (same(next, size)) plain('', done);
         else wait(next, done);
      },
      // What was printed before this screen was here, each piece at the size it was made for. VI: Những gì đã in trước khi có màn hình này, mỗi đoạn ở đúng cỡ nó được in cho.
      replay: (parts: Part[]) => {
         for (const [index, { text, ...own }] of parts.entries()) {
            // Drawn only once all is read, or the older pieces would flash by. Said for each piece, as a program's own text can end it.
            // VI: Chỉ vẽ khi đã đọc hết, nếu không các đoạn cũ sẽ chớp qua. Báo lại ở mỗi đoạn, vì chữ của chính chương trình có thể kết thúc nó.
            plain('\x1b[?2026h');
            if (!same(own, size)) wait(own);
            // Nothing was printed before the first, or it holds no screen printed again. VI: Trước đoạn đầu chưa in gì, hoặc đoạn đó không có lần in lại nào.
            if (!index || !AGAIN.test(text)) come();
            screen.write(text);
         }
         come();
         plain('\x1b[?2026l');
      },
      stop: () => clearTimeout(waiting),
   };
}
