// Rows of a terminal's screen put in the place of others, in the buffer of xterm itself (DTD-2153): a table takes the rows it needs where the
// text of a result was, and the text comes back whole when it is asked for. xterm has no call for this, so its own buffer is changed.
// Windows keeps a screen of its own and moves the cursor by its rows, so the row the cursor is on never changes here: what is above it moves.
// - Fewer rows than before: rows come down from what was scrolled away. Where there are none, as in a new terminal, blank rows are put on
//   top (`lead`) and the screen is drawn that much higher, until the lines that scroll away take them along.
// - More rows than before: the top ones scroll away. While there is room under the cursor they are kept in sight (`pushed`).
// VI: Đặt các hàng khác vào chỗ một số hàng trên màn hình terminal, ngay trong bộ đệm của xterm (DTD-2153): bảng chiếm đúng số hàng nó cần ở
// VI: chỗ chữ của kết quả, và chữ quay lại nguyên vẹn khi cần. xterm không có hàm cho việc này nên phải sửa bộ đệm của nó.
// VI: Windows giữ một màn hình riêng và dời con trỏ theo hàng của nó, nên hàng của con trỏ không bao giờ đổi ở đây: chỉ phần phía trên dời đi.
// VI: - Ít hàng hơn trước: các hàng đã cuộn đi được kéo xuống. Khi không có hàng nào, như ở terminal mới, thì thêm hàng trống lên đầu (`lead`) và
// VI:   vẽ màn hình cao lên bấy nhiêu, tới khi các dòng cuộn đi kéo chúng theo.
// VI: - Nhiều hàng hơn trước: các hàng trên cùng cuộn đi. Khi dưới con trỏ còn chỗ thì vẫn giữ chúng trong tầm mắt (`pushed`).
import type { Terminal } from '@xterm/xterm';

// Marks a row that stands for something drawn over it: a blank sign that no program prints, so a row that was cleared or written over is known.
// VI: Đánh dấu hàng đang giữ chỗ cho thứ vẽ đè lên: một ký hiệu trống mà không chương trình nào in, nhờ đó biết được hàng đã bị xoá hay ghi đè.
export const STAND = '\u2800';
export type Line = { translateToString(trim?: boolean): string; setCellFromCodepoint(column: number, letter: number, width: number, look: unknown): void };
type Buffer = {
   lines: { length: number; get(row: number): Line | undefined; set(row: number, line: Line): void; splice(start: number, gone: number, ...lines: Line[]): void };
   ybase: number; ydisp: number; y: number; x: number; savedY: number;
   getNullCell(): unknown; getBlankLine(look: unknown): Line;
};
type Service = { buffers: { normal: Buffer; active: Buffer }; isUserScrolling: boolean; _onScroll: { fire(row: number): void } };

const serviceOf = (screen: Terminal) => (screen as unknown as { _core: { _bufferService: Service } })._core._bufferService;

// Shows the last rows of a screen that xterm takes for scrolled up by the person. Its own `scrollToBottom` reckons with heights that may be of an
// older size, and stops short of them.
// VI: Hiện các hàng cuối của màn hình mà xterm tưởng người dùng đã cuộn lên. `scrollToBottom` của nó tính bằng các chiều cao có thể còn của cỡ
// VI: cũ, nên dừng trước khi tới cuối.
export function showEnd(screen: Terminal) {
   const service = serviceOf(screen);
   if (!service.isUserScrolling) return;
   const { active } = service.buffers;
   service.isUserScrolling = false;
   active.ydisp = active.ybase;
   service._onScroll.fire(active.ydisp);
   screen.refresh(0, screen.rows - 1);
}

export function foldRows(screen: Terminal) {
   const service = serviceOf(screen);
   // Made before the screen is put on the page. VI: Hàm này chạy trước khi màn hình được đặt vào trang.
   const area = () => screen.element?.querySelector<HTMLElement>('.xterm-screen');
   let lead = 0;
   let pushed = 0;
   const stand = () => {
      const { normal } = service.buffers;
      // `undefined` gives a cell without colours. VI: `undefined` cho ra ô không màu.
      const line = normal.getBlankLine(undefined);
      line.setCellFromCodepoint(0, STAND.codePointAt(0)!, 1, normal.getNullCell());
      return line;
   };
   const stands = (row: number) => service.buffers.normal.lines.get(row)?.translateToString(true) === STAND;
   const show = (row: number) => {
      const { normal, active } = service.buffers;
      normal.ydisp = Math.min(normal.ybase, Math.max(0, row));
      if (active !== normal) return;
      service._onScroll.fire(normal.ydisp);
      screen.refresh(0, screen.rows - 1);
   };

   // The rows as the lines printed since have left them. VI: Tình trạng các hàng sau những dòng vừa in ra.
   const look = () => {
      const { normal, active } = service.buffers;
      if ((!lead && !pushed) || active !== normal) return;
      let kept = 0;
      while (kept < Math.min(lead, normal.ybase + normal.y) && stands(kept)) kept++;
      const away = Math.min((lead = kept), normal.ybase);
      if (away) {
         normal.lines.splice(0, away);
         normal.ybase -= away;
         normal.savedY = Math.max(0, normal.savedY - away);
         lead -= away;
         show(normal.ydisp - away);
      }
      pushed = Math.min(pushed, screen.rows - 1 - normal.y, normal.ybase);
      const top = normal.ybase - pushed;
      if (service.isUserScrolling && normal.ydisp < top) return;
      service.isUserScrolling = false;
      if (normal.ydisp !== top) show(top);
   };
   const watched = [
      screen.onWriteParsed(look),
      screen.onScroll(look),
      // Along with the rows it belongs to. VI: Cùng lúc với các hàng của nó.
      screen.onRender(() => void (area()!.style.transform = lead && screen.buffer.active.type === 'normal' ? `translateY(${(-100 * lead) / screen.rows}%)` : '')),
      // A cleared screen shows nothing of what was above it. VI: Màn hình vừa xoá thì không hiện gì của phần phía trên nó.
      screen.parser.registerCsiHandler({ final: 'J' }, ([how]) => {
         const { normal } = service.buffers;
         if (how === 2 || how === 3 || (!how && !normal.x && !normal.y)) pushed = 0;
         return false;
      }),
   ];

   return {
      // The rows on top that hold nothing and are out of sight. VI: Các hàng trên cùng không chứa gì và nằm ngoài tầm mắt.
      lead: () => lead,
      cell: () => ({ height: (area()?.clientHeight ?? 0) / screen.rows, width: area()?.clientWidth ?? 0 }),
      stand,
      take: (start: number, count: number) => Array.from({ length: count }, (_one, index) => service.buffers.normal.lines.get(start + index)!),
      // Puts `lines` where `count` rows are from `start` on. The cursor has to be below them. VI: Đặt `lines` vào chỗ `count` hàng kể từ `start`. Con trỏ phải nằm dưới chúng.
      replace(start: number, count: number, lines: Line[]) {
         const { normal } = service.buffers;
         const more = lines.length - count;
         const { ydisp, ybase } = normal;
         const follows = !service.isUserScrolling || ydisp >= ybase - pushed;
         if (screen.hasSelection()) screen.clearSelection();
         lines.slice(0, count).forEach((line, index) => normal.lines.set(start + index, line));
         // Only rows below the first are taken out or put in, so the marks at its ends stay. VI: Chỉ bỏ hoặc thêm các hàng dưới hàng đầu, nên các dấu ở hai đầu vẫn còn.
         if (more < 0) normal.lines.splice(start + lines.length, -more);
         else if (more) {
            const eaten = Math.min(lead, more);
            if (eaten) normal.lines.splice(0, eaten);
            lead -= eaten;
            normal.lines.splice(start - eaten + count, 0, ...lines.slice(count));
            pushed += more - eaten;
         }
         if (more < 0) pushed = Math.max(0, pushed + more);
         const need = screen.rows - normal.lines.length;
         if (need > 0) {
            normal.lines.splice(0, 0, ...Array.from({ length: need }, stand));
            lead += need;
         }
         normal.ybase = normal.lines.length - screen.rows;
         normal.savedY = Math.max(0, normal.savedY + normal.ybase - ybase);
         pushed = Math.max(0, Math.min(pushed, screen.rows - 1 - normal.y, normal.ybase));
         show(follows ? normal.ybase - pushed : start + count <= ydisp ? ydisp + more : ydisp);
      },
      stop: () => watched.forEach((one) => one.dispose()),
   };
}
