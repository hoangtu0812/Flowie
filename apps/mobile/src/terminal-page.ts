// The page inside the terminal's webview: xterm, and what a finger does on it (DTD-2079): scroll, hold to select and drag
// the two ends, tap a link, a file path or a command, find words, pinch for the letter size; and how each command ended. It imports nothing, so
// apps/desktop/test/mobile-terminal.test.mjs can open it in a window.
// VI: Trang bên trong webview của terminal: xterm, và những gì ngón tay làm trên đó (DTD-2079): cuộn, giữ để chọn rồi kéo
// VI: hai đầu, chạm link, đường dẫn file hay một lệnh, tìm chữ, chụm để đổi cỡ chữ; và từng lệnh kết thúc ra sao. File không import gì, để
// VI: apps/desktop/test/mobile-terminal.test.mjs mở được nó trong một cửa sổ.

// `link` colours the dotted line under links and file paths, `done` and `failed` the mark of a command. VI: `link` là màu đường
// VI: chấm dưới link và đường dẫn file, `done` và `failed` là màu dấu của một lệnh.
export type Look = { background: string; foreground: string; fontSize: number; link: string; done: string; failed: string; ansi?: { [name: string]: string } };

export type Engine = { script: string; style: string; font: string; links: string };

export const page = ({ script, style, font, links }: Engine, { background, foreground, fontSize, link, done, failed, ansi = {} }: Look) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>${style}
html,body{margin:0;height:100%;background:${background};color:${foreground};overflow:hidden;--link:${link};--done:${done};--failed:${failed}}
#t{position:absolute;inset:6px 6px 6px 12px;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.layer{position:absolute;inset:0;pointer-events:none;z-index:10}
.layer div{position:absolute;box-sizing:border-box}
.link{border-bottom:1px dotted var(--link)}
.hit{background:rgba(234,179,8,.35)}
.now{background:rgba(234,179,8,.65)}
.end{width:32px;height:32px;margin-left:-16px;pointer-events:auto}
.end::after{content:'';position:absolute;left:9px;top:0;width:14px;height:14px;border-radius:7px;background:var(--link)}
.above::after{top:18px}
.mark{pointer-events:none}
.mark::before{content:'';position:absolute;top:50%;left:-9px;width:5px;height:5px;margin-top:-2.5px;border-radius:50%;background:var(--done)}
.mark::after{content:attr(data-words);position:absolute;top:0;left:0;width:var(--row);text-align:right;white-space:pre;font:.86em '${font}',monospace;opacity:.7}
.failed::before{background:var(--failed)}
.failed::after{color:var(--failed);opacity:1}
</style><script>${script}</script></head><body><div id="t"></div><script>
const say = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message));
const theme = (background, foreground, ansi) => ({ cursor: foreground, cursorAccent: background, selectionBackground: 'rgba(76,125,240,0.4)', selectionInactiveBackground: 'rgba(76,125,240,0.4)', ...ansi, background, foreground });
const term = new Terminal({ fontSize: ${fontSize}, lineHeight: 1.15, fontFamily: "'${font}', monospace", cursorBlink: true, scrollback: 5000,
  minimumContrastRatio: 4.5, allowProposedApi: true, theme: theme('${background}', '${foreground}', ${JSON.stringify(ansi)}), convertEol: false });
const box = document.getElementById('t');
const layer = document.createElement('div');
layer.className = 'layer';
// The two handles of a selection are moved, never made anew: a finger's events go on to the element it came down on, and are lost
// once that is taken off the page.
// VI: Hai tay cầm của vùng chọn chỉ được dời đi, không tạo lại: sự kiện của một ngón tay luôn tới phần tử nó đã chạm xuống, và mất
// VI: hẳn khi phần tử đó bị gỡ khỏi trang.
const handles = ['start', 'end'].map((end) => {
  const handle = layer.appendChild(document.createElement('div'));
  handle.className = 'end';
  handle.dataset.end = end;
  handle.hidden = true;
  return handle;
});
const cell = () => {
  const size = term._core && term._core._renderService && term._core._renderService.dimensions.css.cell;
  return size && size.width ? size : { width: 6.6, height: 13 };
};
const clamp = (value, most) => Math.max(0, Math.min(most, value));

// ---- The size of the terminal (DTD-2139). A program draws by row and column, so the page always has the size the computer's
// terminal has, and says how much it has room for; the app decides whether to ask the computer for that size. What does not fit is
// slid into view: sideways when the computer keeps its width, up and down while the keyboard covers half of the page.
// VI: Cỡ của terminal (DTD-2139). Chương trình vẽ theo hàng và cột, nên trang luôn có đúng cỡ của terminal trên máy tính, và báo nó chứa
// VI: được bao nhiêu; app quyết định có xin máy tính cỡ đó không. Phần không vừa thì được trượt vào khung: sang ngang khi máy tính giữ
// VI: bề rộng của nó, lên xuống khi bàn phím che nửa trang.
let sized = false, across = 0, tall = 0, room = '', panX = 0, panY = 0, following = true;
const over = () => {
  const { width, height } = cell();
  return { x: Math.max(0, term.cols * width - box.clientWidth), y: Math.max(0, term.rows * height - box.clientHeight) };
};
function slide(x, y) {
  const most = sized ? over() : { x: 0, y: 0 };
  panX = clamp(x, most.x);
  panY = clamp(y, most.y);
  term.element.style.transform = panX || panY ? 'translate(' + -panX + 'px,' + -panY + 'px)' : '';
}
// The cursor in view, with what is printed below it where both have room. A program that hides the cursor may leave it anywhere,
// such as under all it drew: then the last words are in view. VI: Con trỏ nằm trong khung, cùng những gì in bên dưới nó nếu đủ chỗ
// VI: cho cả hai. Chương trình ẩn con trỏ có thể để nó ở bất cứ đâu, như bên dưới mọi thứ đã vẽ: khi đó các chữ cuối nằm trong khung.
function follow() {
  if (!sized || !following) return;
  const { active } = term.buffer, { height } = cell(), hidden = term._core.coreService.isCursorHidden;
  let last = term.rows - 1;
  while (last > (hidden ? 0 : active.cursorY) && !active.getLine(active.baseY + last)?.translateToString(true).trim()) last -= 1;
  slide(panX, Math.min((hidden ? last : active.cursorY) * height, (last + 1) * height - box.clientHeight));
}
// A place of the screen in view, moved only when it is not. VI: Đưa một chỗ trên màn vào khung, chỉ dời khi nó đang khuất.
function reveal(column, row) {
  const { width, height } = cell(), x = column * width, y = row * height;
  slide(x < panX || x > panX + box.clientWidth - 6 * width ? x - box.clientWidth / 2 : panX, y < panY || y > panY + box.clientHeight - height ? y - box.clientHeight / 2 : panY);
}
// The whole width of the computer's terminal in view: on a phone on its side the letters are made just small enough for it. \`bigger\` is what
// the person adds to that, and then it slides again. Nothing is said about room meanwhile, as none is asked for.
// VI: Thấy trọn bề rộng terminal của máy tính: trên điện thoại nằm ngang, chữ được thu vừa đủ cho việc đó. \`bigger\` là phần người dùng cộng
// VI: thêm, và khi đó lại trượt được. Trong lúc này không báo chỗ trống, vì không xin cỡ nào.
// With the keyboard open little height is left: the letters are small enough for some rows of it too.
// VI: Khi bàn phím mở, chiều cao còn rất ít: chữ cũng đủ nhỏ để thấy được vài hàng.
const SMALLEST = 5, LARGEST = 15, FEWEST_ROWS = 5;
let whole = false, chosen = term.options.fontSize, bigger = 0;
function letters() {
  if (!whole || !sized) return void (term.options.fontSize = chosen);
  const { width } = cell(), share = width / term.options.fontSize;
  let size = Math.min(LARGEST, Math.ceil((2 * box.clientWidth) / term.cols / share) / 2);
  for (term.options.fontSize = size; size > SMALLEST && (term.cols * cell().width > box.clientWidth || FEWEST_ROWS * cell().height > box.clientHeight); ) term.options.fontSize = size -= 0.5;
  term.options.fontSize = Math.max(SMALLEST, size + bigger);
}
window.whole = (on, more) => {
  // Said again once the turn of the phone has settled. VI: Báo lại khi máy đã xoay xong.
  if (whole && !on) room = 'again';
  whole = on;
  bigger = more;
  fit();
};
// In line with what is written: before this it was made for one size, after it for another. VI: Đúng thứ tự với chữ được ghi: trước đó in cho một cỡ, sau đó cho cỡ khác.
window.size = (cols, rows) => {
  sized = true;
  if (!windows) return resized(cols, rows);
  // The console prints its screen again right after it. What still comes before that was made for the size before; without it
  // for a second, nothing is waited for. VI: Ngay sau đó console in lại màn hình. Thứ còn tới trước lần in lại là của cỡ trước; quá một giây không
  // VI: thấy in lại thì không chờ nữa.
  if (coming) resized(...coming);
  coming = [cols, rows];
  clearTimeout(waiting);
  waiting = setTimeout(come, 1000);
};
function resized(cols, rows) {
  term.write('', () => {
    if (term.cols !== cols || term.rows !== rows) (windows ? resizeAsConsole : (...to) => term.resize(...to))(cols, rows);
    if (whole) letters();
    follow();
  });
}
let windows = false, coming, waiting, cut = '';
function come() {
  clearTimeout(waiting);
  if (coming) resized(...coming);
  coming = undefined;
  const rest = cut;
  cut = '';
  if (rest) window.write(rest);
}
// How a Windows console starts to print its screen again: it may hide the cursor, tell its size and scroll by a row first.
// VI: Cách console của Windows bắt đầu in lại màn hình: trước đó nó có thể ẩn con trỏ, báo cỡ và cuộn một hàng.
const AGAIN = /(\\x1b\\[\\?25l)?(\\x1b\\[8;\\d+;\\d+t)?(\\x1b\\[m)?(\\x1b\\[\\d+;1H[\\r\\n]+)?\\x1b\\[H/;
const PART = /(\\x1b\\[\\?25l)?(\\x1b\\[8;\\d+;\\d+t)?(\\x1b\\[m)?(\\x1b\\[\\d+;1H[\\r\\n]*)?(\\x1b(\\[[?\\d;]*)?)?$/;
// A Windows console of another width keeps the first row of its screen first, and drops rows from the top only when the text no
// longer fits; then it prints that screen over ours. xterm puts its screen elsewhere: lower, and lines are read twice; higher, and
// lines are written over (DTD-2189). So the first row is set by the console's rule, from where rows stand and never from what they
// say: a program may print the same line twice.
// VI: Console của Windows khi đổi bề rộng vẫn giữ hàng đầu màn hình ở đầu, chỉ bỏ bớt hàng từ trên khi chữ không còn vừa; rồi nó in màn
// VI: hình đó đè lên màn hình ở đây. xterm đặt màn hình ở chỗ khác: thấp hơn thì dòng hiện hai lần, cao hơn thì dòng bị đè mất
// VI: (DTD-2189). Vì vậy hàng đầu được đặt theo quy tắc của console, dựa vào vị trí các hàng chứ không dựa vào nội dung: chương trình có
// VI: thể in hai dòng giống hệt nhau.
// Flowie Desktop follows the same rule in apps/desktop/src/ai-ui/console-size.ts, and this page can import nothing: a change of it goes into both.
// VI: Flowie Desktop theo cùng quy tắc trong apps/desktop/src/ai-ui/console-size.ts, mà trang này không import được gì: đổi quy tắc thì phải sửa cả hai nơi.
// A full-screen program covers that screen. The console wraps what is under it once, as the program ends, from the size it had when
// the program began; so what it held then is kept until the program ends.
// VI: Chương trình toàn màn hình che màn hình đó. Console chỉ ngắt lại phần bên dưới một lần, khi chương trình kết thúc, tính từ cỡ lúc
// VI: chương trình bắt đầu; nên những gì nó có lúc đó được giữ tới khi chương trình kết thúc.
// The column of a cursor that went on to a row of its own, counted from the start of its line. VI: Cột của con trỏ đã sang một hàng riêng, đếm từ đầu dòng của nó.
let covered, beyond = 0;
term.buffer.onBufferChange(() => { covered = undefined; });
function resizeAsConsole(cols, rows) {
  const buffer = term._core.buffers.normal, { lines } = buffer, old = term.cols, full = term.buffer.active.type !== 'normal';
  if (cols === old && !full) return term.resize(cols, rows);
  const wrapped = (y) => !!lines.get(y)?.isWrapped, words = (y) => lines.get(y).translateToString(true).trim();
  const ends = () => { let y = lines.length - 1; while (y > 0 && !words(y)) y--; return y; };
  const startOf = (y) => { while (y > 0 && wrapped(y)) y--; return y; };
  let last = ends();
  const known = covered, atEnd = buffer.ydisp === buffer.ybase;
  let { empty, under, count, column } = known ?? { empty: last < buffer.ybase || !words(last), under: Math.max(0, buffer.ybase + buffer.y - last), count: 0, column: 0 };
  // The console knows nothing of the rows above its screen. VI: Console không biết gì về các hàng ở trên màn hình của nó.
  if (!known) lines.get(buffer.ybase).isWrapped = false;
  for (let y = buffer.ybase; !known && y <= last; y++) {
    if (!wrapped(y)) count++;
    if (wrapped(y + 1)) continue;
    // Spaces it fills the rest of a row with are no part of the line. VI: Dấu cách nó dùng để lấp phần còn lại của hàng không thuộc về dòng.
    const line = lines.get(y);
    let x = old;
    while (x > 0 && line.getString(x - 1) === ' ' && !line.getBg(x - 1)) x--;
    if (x < old) line.replaceCells(x, old, buffer.getNullCell());
  }
  if (!known) {
    // Where the cursor is in the last line, when it stands there. VI: Con trỏ đang ở đâu trong dòng cuối, khi nó đứng ở đó.
    if (!empty && buffer.ybase + buffer.y === last) column = (last - startOf(last)) * old + buffer.x;
    // On the row the last size took it to, it still belongs to the line above. VI: Ở hàng mà cỡ trước đã đưa nó tới, nó vẫn thuộc dòng ở trên.
    else if (beyond && startOf(last) + Math.floor(beyond / old) === buffer.ybase + buffer.y && beyond % old === buffer.x) { column = beyond; under = 0; }
    beyond = 0;
  }
  if (full) covered = { empty, under, count, column };
  term.resize(cols, rows);
  last = ends();
  let top = last + 1;
  while (top > 0 && count) if (!wrapped(--top)) count--;
  // The space after a prompt can be all that goes on to another row, and takes the cursor there. VI: Dấu cách sau dấu nhắc có thể là thứ duy nhất sang hàng khác, và kéo con trỏ theo.
  const kept = under;
  if (column) under = Math.max(under, startOf(last) + Math.floor(column / cols) - last);
  if (under > kept) beyond = column;
  const first = empty ? last + (words(last) ? 1 : 0) : Math.max(top, last + under - rows + 1);
  while (lines.length > first + rows) lines.pop();
  // A full buffer drops its oldest row for each new one. VI: Buffer đã đầy thì mỗi hàng mới làm mất hàng cũ nhất.
  for (let more = first + rows - lines.length; more > 0; more--) lines.push(buffer.getBlankLine(buffer.getNullCell()));
  buffer.ybase = lines.length - rows;
  buffer.ydisp = atEnd ? buffer.ybase : Math.min(buffer.ydisp, buffer.ybase);
  buffer.y = Math.min(rows - 1, Math.max(0, last + under - first));
}
// Everything printed so far, each part at the size it was made for. VI: Mọi thứ đã in tới giờ, mỗi đoạn ở đúng cỡ nó được in cho.
// A console of Windows that grows adds rows below, where others take lines back from above; read the other way, lines are lost.
// VI: Console của Windows khi cao lên thì thêm hàng ở dưới, còn loại khác lấy lại dòng ở trên; hiểu nhầm thì mất dòng.
window.replay = (parts, cols, rows, again, fromWindows) => {
  come();
  windows = !!fromWindows;
  term.options.windowsPty = windows ? { backend: 'conpty' } : {};
  term.options.reflowCursorLine = windows;
  if (again) window.write('\x1bc', true);
  // xterm draws anyway once it was told not to for a second, and a slow phone reads for longer: its clock is stopped before that, and
  // starts anew with the next row.
  // VI: xterm vẫn vẽ khi đã bị bảo đừng vẽ quá một giây, mà điện thoại chậm đọc lâu hơn thế: đồng hồ của nó được dừng trước lúc đó, và
  // VI: chạy lại từ đầu ở hàng kế tiếp.
  const held = setInterval(() => term._core._renderService._syncOutputHandler.dispose(), 500);
  for (const part of parts) {
    // Drawn only once all is read, or the older parts would flash by. Said for each part, as a program's own text can end it.
    // VI: Chỉ vẽ khi đã đọc hết, nếu không các đoạn cũ sẽ chớp qua. Báo lại ở mỗi đoạn, vì chữ của chính chương trình có thể kết thúc nó.
    term.write('\\x1b[?2026h');
    window.size(part.cols, part.rows);
    // Nothing was printed before it, or it holds no screen printed again. VI: Trước nó chưa in gì, hoặc nó không có lần in lại màn hình nào.
    if (part === parts[0] || !AGAIN.test(part.text)) come();
    window.write(part.text, true);
  }
  window.size(cols, rows);
  term.write('\\x1b[?2026l', () => clearInterval(held));
};
// The keyboard makes the page lower, not the terminal: a page much lower than it was keeps its rows. Measured once the page has
// settled, as some phones slide the keyboard in step by step. VI: Bàn phím làm trang thấp đi, không làm terminal thấp đi: trang thấp hơn hẳn trước đó vẫn giữ số hàng. Đo khi
// VI: trang đã yên, vì có máy đẩy bàn phím lên từng nấc.
const KEYBOARD = 120;
let measuring;
function measure() {
  const { width, height } = cell();
  if (across !== box.clientWidth || tall - box.clientHeight < KEYBOARD) tall = box.clientHeight;
  across = box.clientWidth;
  const now = JSON.stringify({ type: 'room', cols: Math.max(20, Math.floor(across / width)), rows: Math.max(5, Math.floor(tall / height)) });
  if (now !== room) say(JSON.parse((room = now)));
}
function fit() {
  letters();
  if (!sized) fitAlone();
  clearTimeout(measuring);
  if (!whole || !sized) {
    if (room) measuring = setTimeout(measure, 200);
    else measure();
  }
  if (!sized) return;
  following = true;
  slide(panX, panY);
  follow();
}
// A computer that does not tell its size (Flowie Desktop up to 0.46.0): the view has the phone's width, whatever the output was
// made for. VI: Máy tính không báo cỡ (Flowie Desktop tới 0.46.0): khung theo bề rộng điện thoại, dù output được in cho cỡ nào.
function fitAlone() {
  const { width, height } = cell(), { cols } = term, chosen = term.getSelectionPosition();
  term.resize(Math.max(20, Math.floor(box.clientWidth / width)), Math.max(5, Math.floor(box.clientHeight / height)));
  // xterm drops the selection with every resize. The keyboard that closes under the finger holding a word changes only the height,
  // and then the same words are still in the same place.
  // VI: xterm bỏ vùng chọn mỗi lần đổi cỡ. Bàn phím đóng lại khi ngón tay còn giữ một từ chỉ làm đổi chiều cao, và khi đó các chữ ấy
  // VI: vẫn ở đúng chỗ cũ.
  if (chosen && term.cols === cols && !term.hasSelection()) term.select(chosen.start.x, chosen.start.y, (chosen.end.y - chosen.start.y) * cols + chosen.end.x - chosen.start.x);
}
let app = false;
// \`replay\`: the screen as it was so far, printed again. VI: \`replay\`: màn hình từ trước tới giờ, được in lại.
window.write = (data, replay) => {
  if (coming) {
    data = cut + data;
    // The start of it may be cut in two. VI: Chỗ bắt đầu đó có thể bị cắt làm hai.
    cut = AGAIN.test(data) ? '' : PART.exec(data)[0];
    data = data.slice(0, data.length - cut.length);
  }
  const at = coming ? data.search(AGAIN) : -1;
  if (at > 0) window.write(data.slice(0, at), replay);
  if (at >= 0) { come(); data = data.slice(at); }
  if (replay) term.write('', () => { live = false; });
  term.write(data, () => {
    if (replay) live = true;
    if (term.modes.applicationCursorKeysMode !== app) say({ type: 'cursor', app: (app = !app) });
  });
};
window.paste = (text) => term.paste(text);
window.look = (background, foreground, fontSize, link, done, failed, ansi) => {
  document.documentElement.style.background = document.body.style.background = background;
  document.body.style.color = foreground;
  for (const [name, colour] of Object.entries({ link, done, failed })) document.body.style.setProperty('--' + name, colour);
  term.options.theme = theme(background, foreground, ansi);
  chosen = fontSize;
  letters();
  setTimeout(fit, 50);
};

// Puts a line at the top of the view, or the end when it is past that; a throw that still goes on ends there. Through the buffer: xterm's own scrollLines counts from its
// scroll bar, which is wrong after a resize, as when the keyboard opens.
// VI: Đưa một dòng lên đầu khung nhìn, hoặc về cuối nếu dòng đó nằm quá cuối; cú hất còn đang trôi thì dừng ở đó. Đi qua buffer: scrollLines của chính xterm tính từ
// VI: thanh cuộn, vốn sai sau khi đổi cỡ, như lúc bàn phím mở.
window.goTo = (y = Infinity) => {
  cancelAnimationFrame(coasting);
  coasting = 0;
  const { viewportY, baseY } = term.buffer.active;
  term._core._bufferService.scrollLines(clamp(y, baseY) - viewportY);
  term.refresh(0, term.rows - 1);
  following = y === Infinity;
  if (following && sized) {
    reveal(term.buffer.active.cursorX, term.buffer.active.cursorY);
    follow();
  }
};

// A line with the parts it wrapped into as one, so index = row * cols + column.
// shortcut: a wide character (CJK, emoji) takes two columns and shifts what follows; count cells when that matters.
// VI: Một dòng gộp cả các phần bị ngắt, nên vị trí = hàng * số cột + cột. shortcut: ký tự rộng (CJK, emoji) chiếm hai
// VI: cột làm lệch phần sau; đếm theo ô khi cần.
// Stopped at the last line: past a full screen xterm gives the first lines again, so a screen of wrapped lines would never end.
// VI: Dừng ở dòng cuối: quá một màn hình đã đầy, xterm trả lại các dòng đầu, nên màn hình toàn dòng bị ngắt sẽ không bao giờ dứt.
function logical(y) {
  const buffer = term.buffer.active;
  while (y > 0 && buffer.getLine(y)?.isWrapped) y -= 1;
  let text = '', end = y;
  do { text += buffer.getLine(end)?.translateToString(false) ?? ''; end += 1; } while (end < buffer.length && buffer.getLine(end)?.isWrapped);
  return { y, end, text };
}
const links = new RegExp(${JSON.stringify(links)}, 'g');
let query = '', current = null;

// ---- How each command ended, as Desktop marks it (ai-ui/commands.ts): the shell says where one starts and ends (OSC 133) and a
// dot stands beside it, with its code and time where the line has room. The phone is narrower than the computer's terminal, so
// a mark is drawn only where the command's own line still is. A command that ended before this screen opened has no time.
// VI: Từng lệnh kết thúc ra sao, như Desktop đánh dấu (ai-ui/commands.ts): shell báo lệnh bắt đầu và kết thúc ở đâu (OSC 133) và
// VI: một chấm đứng cạnh nó, kèm mã và thời gian nếu dòng còn chỗ. Điện thoại hẹp hơn terminal của máy tính, nên dấu chỉ được vẽ
// VI: khi dòng của chính lệnh đó còn ở đấy. Lệnh kết thúc trước khi mở màn này thì không có thời gian.
let live = false, prompt, now;
const isStopped = (code) => code === 130 || code === -1073741510;
const codeWords = (code) => (!code ? '' : isStopped(code) ? '^C' : code < 0 ? '0x' + (code >>> 0).toString(16).toUpperCase() : String(code));
const lasted = (ms) => { const all = Math.round(ms / 1000); return all < 60 ? all + 's' : Math.floor(all / 60) + 'm ' + (all % 60) + 's'; };
function textOf(said) {
  const [, coded, text = ''] = /;cmdline(_url)?=(.*)$/s.exec(said) || [];
  let plain = text;
  try { if (coded) plain = decodeURIComponent(text); } catch { /* Cut in the middle of a letter. VI: Bị cắt giữa một chữ. */ }
  return plain.trim();
}
// The commands that ended (DTD-2167): \`line\` is what stands on the line of each, prompt and all, and \`output\` what it printed, read as
// it ended. VI: Các lệnh đã kết thúc (DTD-2167): \`line\` là chữ trên dòng của lệnh, cả dấu nhắc, \`output\` là phần nó in ra, đọc ngay lúc kết thúc.
let commands = [];
const bare = (y) => logical(y).text.replace(/\\s/g, '');
const isOn = ({ at, line }) => at.line >= 0 && bare(at.line) === line;
// The line being typed. Windows puts the cursor of a line that just fills its row on the empty one below.
// VI: Dòng đang gõ. Với dòng vừa khít một hàng, Windows đặt con trỏ ở hàng trống bên dưới.
const typedAt = () => {
  let { y } = logical(term.buffer.active.baseY + term.buffer.active.cursorY);
  while (y > 0 && !bare(y)) y = logical(y - 1).y;
  return y;
};
const markAt = (y) => term.registerMarker(y - term.buffer.normal.baseY - term.buffer.normal.cursorY);
function markEnd({ text, prompt, from, fromX, since }, code) {
  const name = text.split(/\\s/)[0];
  // Windows prints by row and column of the computer's wider terminal, so here a command may stand below its prompt's row, or
  // another one lands on its line later.
  // VI: Windows in theo hàng và cột của terminal rộng hơn trên máy tính, nên ở đây lệnh có thể nằm dưới hàng của dấu nhắc, hoặc
  // VI: lệnh khác đè lên dòng của nó về sau.
  let y = prompt.line;
  while (y >= 0 && y <= from.line && !logical(y).text.includes(name)) y = logical(y).end;
  // Printed again since, the prompt has no place any more: the command stands just above what it printed.
  // VI: Dấu nhắc đã bị in lại thì không còn chỗ: lệnh đứng ngay trên phần nó in ra.
  if (y < 0 || y > from.line) for (y = logical(from.line).y; y > 0 && y > from.line - term.rows && !logical(y).text.includes(name); ) y = logical(y - 1).y;
  if (!name || from.line < 0 || !logical(y).text.includes(name)) return;
  const { baseY, cursorX, cursorY } = term.buffer.normal;
  const one = { text, at: markAt(y), line: bare(y), output: outputOf(from.line, fromX, baseY + cursorY, cursorX), time: since && Date.now() - since >= 1000 ? lasted(Date.now() - since) : '', code };
  commands.push(one);
  drawMark(one);
}
function drawMark(one) {
  const words = [codeWords(one.code), one.time].filter(Boolean).join('  ');
  term.registerDecoration({ marker: one.at, layer: 'top' })?.onRender((place) => {
    place.classList.add('mark');
    place.style.visibility = isOn(one) ? '' : 'hidden';
    place.classList.toggle('failed', !!one.code && !isStopped(one.code));
    place.style.setProperty('--row', term.cols * cell().width + 'px');
    const line = term.buffer.normal.getLine(one.at.line)?.translateToString(true).trimEnd() ?? '';
    place.dataset.words = line.length + words.length + 4 < term.cols ? words : '';
  });
}
// After a change of size, as when the phone opens the terminal, Windows prints its screen again on other rows and says nothing of the
// commands in it. Each is looked for by its whole line, the last one first and from the bottom up, so the same command run twice keeps
// its order; the one still running takes its own line, and the line being typed is nobody's.
// VI: Sau khi đổi cỡ, như lúc điện thoại mở terminal, Windows in lại màn hình ở hàng khác mà không báo gì về các lệnh trong đó. Mỗi lệnh
// VI: được tìm theo cả dòng của nó, lệnh cuối trước và từ dưới lên, nên cùng một lệnh chạy hai lần vẫn giữ đúng thứ tự; lệnh đang chạy
// VI: nhận dòng của chính nó, và dòng đang gõ không thuộc về lệnh nào.
// xterm drops the marker of a line that is wiped, so a command without one is still looked for, unless many ran since.
// VI: xterm bỏ marker của dòng bị xoá, nên lệnh không còn marker vẫn được tìm, trừ khi đã có nhiều lệnh chạy sau nó.
const REPRINTED = 500, REMEMBERED = 50;
let settling;
function settle() {
  settling = undefined;
  commands = commands.filter(({ at }, index) => at.line >= 0 || index >= commands.length - REMEMBERED);
  if (term.buffer.active.type !== 'normal' || commands.every(isOn)) return;
  const { length } = term.buffer.normal, lines = [], first = Math.max(0, length - REPRINTED);
  const typing = now ? -1 : typedAt();
  for (let y = logical(first).y; y < length; y = logical(y).end) if (y !== typing) lines.push({ y, line: bare(y) });
  const own = now ? lines.map(({ line }) => line.endsWith(now.text.replace(/\\s/g, ''))).lastIndexOf(true) : -1;
  if (own >= 0) lines.splice(own, 1);
  for (const one of commands.filter(({ at }) => at.line < 0 || at.line >= first).reverse()) {
    let found = lines.length - 1;
    while (found >= 0 && lines[found].line !== one.line) found -= 1;
    if (found < 0) continue;
    const { y } = lines[found];
    lines.length = found;
    if (y === one.at.line) continue;
    one.at.dispose();
    one.at = markAt(y);
    drawMark(one);
  }
}
term.parser.registerOscHandler(133, (said) => {
  if (said[0] === 'A') { now = undefined; prompt = term.registerMarker(0); }
  if (said[0] === 'C' && prompt) now = { text: textOf(said), prompt, from: term.registerMarker(0), fromX: term.buffer.active.cursorX, since: live && Date.now() };
  if (said[0] === 'D' && now) { markEnd(now, Number(said.split(';')[1]) || 0); now = undefined; }
  return true;
});

// A screen that starts over keeps none: xterm leaves the old markers with their lines, where other words now stand.
// VI: Màn hình bắt đầu lại thì không giữ lệnh nào: xterm để nguyên marker cũ cùng số dòng, mà ở đó giờ là chữ khác.
term.parser.registerEscHandler({ final: 'c' }, () => {
  commands = [];
  prompt = now = undefined;
  return false;
});

// What was printed between two places, a wrapped line as the one line it is. VI: Phần được in giữa hai chỗ, dòng bị ngắt được nối lại.
function outputOf(from, fromX, to, toX) {
  const lines = [], { normal } = term.buffer;
  for (let y = from; y <= to; y += 1) {
    const line = normal.getLine(y), wraps = y < to && normal.getLine(y + 1)?.isWrapped;
    const part = line?.translateToString(!wraps, y === from ? fromX : 0, y === to ? toX : undefined) ?? '';
    if (line?.isWrapped && lines.length) lines[lines.length - 1] += part;
    else lines.push(part);
  }
  return lines.join('\\n').replace(/^\\s*\\n/, '').trimEnd();
}
// The command whose line was tapped. A row is lower than a finger is wide, so one just beside it counts too, but never the line being
// typed. VI: Lệnh có dòng vừa được chạm. Một hàng thấp hơn đầu ngón tay, nên chạm sát bên cũng tính, trừ dòng đang gõ.
function commandAt(x, y) {
  if (term.buffer.active.type !== 'normal') return;
  const on = (row) => commands.find((one) => one.at.line === logical(row).y && isOn(one));
  const { y: row } = spot(x, y);
  if (row >= typedAt()) return;
  if (on(row)) return on(row);
  return on(spot(x, y - 10).y) ?? on(spot(x, y + 10).y);
}
// To the command above the top of the view, or below it; past the last one, to the end. VI: Tới lệnh nằm trên đỉnh khung nhìn, hoặc dưới nó; quá lệnh cuối thì về cuối.
window.jump = (by) => {
  if (term.buffer.active.type !== 'normal') return;
  const { viewportY, baseY } = term.buffer.active, lines = commands.filter(isOn).map(({ at }) => at.line);
  const to = by < 0 ? lines.filter((line) => line < viewportY).pop() : lines.find((line) => line > viewportY && line <= baseY);
  if (to === undefined && by < 0) return;
  window.goTo(to);
  if (to !== undefined) slide(panX, 0);
};

// PowerShell's line editor moves by row and column of the computer's wider terminal, and always on the line being typed. Read
// here as they are, those moves would draw the command over a prompt that takes two rows on the phone. So a column the phone
// does not have, or a move made while the cursor is still on the prompt's line, is counted along that line and its wraps. To
// column 1 is left alone: that is how a screen is cleared.
// Only for a computer that does not tell its size; one that does needs none of this, as the columns are the same. A command longer
// than the computer's own row, or typed over several lines, is still drawn wrong here.
// VI: Trình sửa dòng của PowerShell di chuyển theo hàng và cột của terminal rộng hơn trên máy tính, và luôn ở dòng đang gõ. Đọc
// VI: nguyên như vậy ở đây thì lệnh sẽ vẽ đè lên dấu nhắc chiếm hai hàng trên điện thoại. Vì vậy cột mà điện thoại không có, hoặc
// VI: lần di chuyển khi con trỏ còn ở dòng của dấu nhắc, được đếm dọc theo dòng đó cùng các phần bị ngắt. Về cột 1 thì giữ nguyên:
// VI: đó là cách xoá màn hình. Chỉ dùng cho máy tính không báo cỡ; máy có báo thì không cần, vì số cột đã giống nhau. Lệnh dài hơn
// VI: một hàng của chính máy tính, hoặc gõ trên nhiều dòng, vẫn vẽ sai ở đây.
term.parser.registerCsiHandler({ final: 'H' }, ([, column = 1]) => {
  const { type, baseY, cursorY } = term.buffer.active;
  if (sized || type !== 'normal' || column < 2) return false;
  const { y } = logical(baseY + cursorY);
  if (column <= term.cols && !(prompt && prompt.line >= 0 && logical(prompt.line).y === y)) return false;
  // At the very end of a full row the cursor waits there, and the next letter wraps by itself. VI: Ở cuối một hàng đã đầy, con trỏ chờ tại đó và chữ kế tiếp tự xuống hàng.
  const isFull = (column - 1) % term.cols === 0, row = y + Math.floor((column - 1) / term.cols) - (isFull ? 1 : 0);
  term._core.buffer.y = Math.max(0, Math.min(term.rows - 1, row - baseY));
  term._core.buffer.x = isFull ? term.cols : (column - 1) % term.cols;
  return true;
});

// ---- What is drawn over the text. VI: Những gì vẽ đè lên chữ.
function paint(y, index, length, name) {
  const { viewportY } = term.buffer.active, { width, height } = cell();
  for (let at = index; at < index + length; ) {
    const column = at % term.cols, row = y + Math.floor(at / term.cols) - viewportY;
    const count = Math.min(index + length - at, term.cols - column);
    if (row >= 0 && row < term.rows) {
      const part = layer.appendChild(document.createElement('div'));
      part.className = name;
      part.style.cssText = 'left:' + column * width + 'px;top:' + row * height + 'px;width:' + count * width + 'px;height:' + height + 'px';
    }
    at += count;
  }
}
let told = '', marked = false;
function draw() {
  if (commands.length) settling ??= setTimeout(settle, 200);
  if (commands.some(isOn) !== marked) say({ type: 'commands', on: (marked = !marked) });
  for (const part of layer.querySelectorAll(':not(.end)')) part.remove();
  const { viewportY, length } = term.buffer.active;
  for (let y = viewportY; y < viewportY + term.rows && y < length; ) {
    const line = logical(y);
    for (const found of line.text.matchAll(links)) paint(line.y, found.index, found[0].length, 'link');
    if (query) {
      const lower = line.text.toLowerCase();
      for (let at = lower.indexOf(query); at >= 0; at = lower.indexOf(query, at + query.length)) {
        paint(line.y, at, query.length, current && current.y === line.y && current.at === at ? 'now' : 'hit');
      }
    }
    y = line.end;
  }
  // A selection scrolled out of sight takes its menu along. VI: Chỗ chọn bị cuộn khuất thì menu của nó cũng ẩn theo.
  const range = term.getSelectionPosition(), chosen = range && range.end.y >= viewportY && range.start.y < viewportY + term.rows ? range : undefined;
  const { width, height } = cell();
  const top = chosen ? (chosen.start.y - viewportY) * height : 0, bottom = chosen ? (chosen.end.y - viewportY + 1) * height : 0;
  for (const handle of handles) {
    const { end } = handle.dataset, spot = chosen?.[end], row = spot ? spot.y - viewportY : -1;
    handle.hidden = row < 0 || row >= term.rows;
    if (handle.hidden) continue;
    // The start's handle stands above its line and the end's hangs below, so neither covers what is selected; on the
    // first row there is no room above. VI: Tay cầm đầu đứng trên dòng, tay cầm cuối treo dưới, để không che phần đang
    // VI: chọn; ở hàng đầu thì phía trên không còn chỗ.
    const above = end === 'start' && row > 0;
    handle.className = above ? 'end above' : 'end';
    handle.dataset.lift = above ? 1 : -1;
    handle.style.cssText = 'left:' + spot.x * width + 'px;top:' + (above ? row * height - 32 : (row + 1) * height) + 'px';
  }
  // The app draws the menu, so it is told where the selection is when that moves. VI: App vẽ menu, nên được báo chỗ chọn khi nó dời đi.
  const state = JSON.stringify(chosen ? { type: 'selection', on: true, top: top + 6 - panY, bottom: bottom + 6 - panY } : { type: 'selection', on: false });
  if (state !== told) say(JSON.parse((told = state)));
}

// ---- Find. VI: Tìm.
function hits() {
  const all = [], { length } = term.buffer.active;
  for (let y = 0; query && y < length; ) {
    const line = logical(y), lower = line.text.toLowerCase();
    for (let at = lower.indexOf(query); at >= 0; at = lower.indexOf(query, at + query.length)) all.push({ y: line.y, at });
    y = line.end;
  }
  return all;
}
// From the newest match, then that many steps. VI: Bắt đầu từ chỗ khớp mới nhất, rồi đi thêm số bước đó.
window.step = (by) => {
  const all = hits();
  let index = current ? all.findIndex((one) => one.y === current.y && one.at === current.at) : -1;
  index = index < 0 ? all.length - 1 : (index + by + all.length) % all.length;
  current = all[index] || null;
  if (current) {
    const row = current.y + Math.floor(current.at / term.cols);
    window.goTo(row - Math.floor(term.rows / 2));
    if (sized) reveal(current.at % term.cols, row - term.buffer.active.viewportY);
  }
  say({ type: 'found', at: index + 1, total: all.length });
  draw();
};
window.find = (words) => { query = words.toLowerCase(); current = null; window.step(0); };

// ---- Selection. VI: Chọn chữ.
function spot(x, y) {
  const from = term.element.querySelector('.xterm-screen').getBoundingClientRect(), { width, height } = cell();
  return { x: clamp(Math.floor((x - from.left) / width), term.cols - 1), y: term.buffer.active.viewportY + clamp(Math.floor((y - from.top) / height), term.rows - 1) };
}
function select(a, b) {
  const [from, to] = a.y - b.y || a.x - b.x ? (a.y < b.y || (a.y === b.y && a.x < b.x) ? [a, b] : [b, a]) : [a, b];
  term.select(from.x, from.y, (to.y - from.y) * term.cols + to.x - from.x + 1);
}
// The run of non-blank characters around a place. VI: Cụm ký tự không trống quanh một chỗ.
function word(place) {
  const line = logical(place.y), index = (place.y - line.y) * term.cols + place.x;
  let from = index, to = index;
  if (/\\S/.test(line.text[index] || '')) {
    while (from > 0 && /\\S/.test(line.text[from - 1])) from -= 1;
    while (to < line.text.length - 1 && /\\S/.test(line.text[to + 1])) to += 1;
  }
  term.select(from % term.cols, line.y + Math.floor(from / term.cols), to - from + 1);
}
function linkAt(place) {
  const line = logical(place.y), index = (place.y - line.y) * term.cols + place.x;
  for (const found of line.text.matchAll(links)) if (index >= found.index && index < found.index + found[0].length) return found[0];
}
window.selectLine = () => {
  const chosen = term.getSelectionPosition();
  if (chosen) term.selectLines(chosen.start.y, chosen.end.y);
};
window.selectAll = () => term.selectAll();
window.copySelection = () => { say({ type: 'copy', data: term.getSelection() }); term.clearSelection(); };
window.clearSelection = () => term.clearSelection();

// ---- What is on the screen now, a wrapped line as the one line it is. VI: Những gì đang hiện trên màn, dòng bị ngắt được nối lại.
window.screenText = () => {
  const { active } = term.buffer, lines = [];
  for (let at = active.viewportY; at < active.viewportY + term.rows; at += 1) {
    const line = active.getLine(at);
    if (!line) continue;
    if (line.isWrapped && lines.length) lines[lines.length - 1] += line.translateToString(true);
    else lines.push(line.translateToString(true));
  }
  say({ type: 'screen', data: lines.join('\\n').trimEnd() });
};

// A command is remembered only when the terminal showed it back, so what is typed at a password prompt never is.
// VI: Lệnh chỉ được nhớ khi terminal hiện lại nó, nên thứ gõ vào chỗ hỏi mật khẩu không bao giờ được lưu.
let marker;
window.mark = () => {
  marker?.dispose();
  marker = term.buffer.active.type === 'normal' ? term.registerMarker(0) : undefined;
};
window.echoed = (command) => {
  if (!marker || marker.line < 0) return;
  let seen = '';
  for (let y = marker.line; y < term.buffer.active.length; ) {
    const line = logical(y);
    seen += line.text.trimEnd() + '\\n';
    y = line.end;
  }
  // The start is enough: a shell redraws a long line for the computer's width, so the phone may show only part of it.
  // VI: Chỉ cần đoạn đầu: shell vẽ lại dòng dài theo bề rộng của máy tính, nên điện thoại có thể chỉ hiện một phần.
  if (seen.includes(command.slice(0, 20))) say({ type: 'echoed', data: command });
};

// ---- Scroll: xterm answers a wheel but not a finger. Its own lines are moved here; a full-screen program (less, vim, an agent)
// has none, so it gets a wheel, which xterm turns into what that program asked for: arrows or mouse reports.
// VI: Cuộn: xterm đáp lại con lăn chứ không đáp ngón tay. Các dòng của chính nó được cuộn ở đây; chương trình toàn màn hình (less,
// VI: vim, agent) thì không có dòng nào để cuộn, nên nhận con lăn, và xterm đổi thành thứ chương trình đó cần: mũi tên hoặc báo
// VI: cáo chuột.
let scrolling, coasting = 0, rest = 0;
const hasLines = () => term.buffer.active.type === 'normal' && term.modes.mouseTrackingMode === 'none';
// Moves the text with the finger, whole lines at a time; false at either end. VI: Dời chữ theo ngón tay, từng dòng trọn; false khi đã tới đầu hoặc cuối.
function scroll(pixels, clientX, clientY) {
  // First what the page itself hides, then the terminal's older lines. VI: Trước hết là phần trang đang che, rồi mới tới các dòng cũ của terminal.
  const before = panY;
  if (sized && over().y) {
    slide(panX, panY - pixels);
    if (panY !== before) following = false;
    pixels -= before - panY;
    if (Math.abs(pixels) < 1) return true;
  }
  rest -= pixels / cell().height;
  const lines = Math.trunc(rest), from = term.buffer.active.viewportY;
  rest -= lines;
  if (!lines) return true;
  if (hasLines()) { window.goTo(from + lines); return term.buffer.active.viewportY !== from; }
  const wheel = { deltaY: Math.sign(lines), deltaMode: 1, clientX, clientY, bubbles: true, cancelable: true };
  for (let left = Math.abs(lines); left; left -= 1) term.element.querySelector('.xterm-screen').dispatchEvent(new WheelEvent('wheel', wheel));
}
// Thrown, it goes on and slows down as Android's lists do. VI: Được hất đi, nó trôi tiếp và chậm dần như danh sách của Android.
function coast(speed) {
  let last = performance.now();
  const step = (now) => {
    const passed = now - last;
    last = now;
    speed *= 0.998 ** passed;
    // A program that took the screen meanwhile gets none of it. VI: Chương trình vừa chiếm màn hình thì không nhận phần còn lại của cú hất.
    coasting = hasLines() && scroll(speed * passed) && Math.abs(speed) > 0.03 ? requestAnimationFrame(step) : 0;
  };
  coasting = requestAnimationFrame(step);
}

// ---- Fingers. VI: Ngón tay.
let start, timer, held = false, dragged, lifted, apart, sideways;
const far = (touches) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
const keep = (event) => { event.preventDefault(); event.stopPropagation(); };
const on = (name, run) => box.addEventListener(name, run, { capture: true, passive: false });
// Every finger that comes down starts from nothing, whatever became of the last one. VI: Mỗi ngón đặt xuống đều bắt đầu lại từ đầu, dù lần trước kết thúc thế nào.
const forget = () => {
  clearTimeout(timer);
  start = scrolling = dragged = apart = sideways = undefined;
  held = false;
};
on('touchstart', (event) => {
  forget();
  // A touch on text that still moves only stops it. VI: Chạm khi chữ còn đang trôi thì chỉ làm nó dừng.
  const isStop = !!coasting;
  cancelAnimationFrame(coasting);
  coasting = 0;
  if (event.touches.length > 1) { apart = far(event.touches); return keep(event); }
  const end = event.target.dataset.end, chosen = term.getSelectionPosition();
  if (end && chosen) {
    // The other end stays. The end of a selection is one past its last character. VI: Đầu kia đứng yên. Điểm cuối là sau ký tự cuối một ô.
    dragged = end === 'start' ? { x: Math.max(0, chosen.end.x - 1), y: chosen.end.y } : chosen.start;
    lifted = Number(event.target.dataset.lift);
    return keep(event);
  }
  start = { x: event.touches[0].clientX, y: event.touches[0].clientY, isStop };
  timer = setTimeout(() => { held = true; word(spot(start.x, start.y)); }, 450);
});
on('touchmove', (event) => {
  const [touch] = event.touches;
  if (apart && event.touches.length > 1) {
    const ratio = far(event.touches) / apart;
    if (ratio > 1.15 || ratio < 0.87) { say({ type: 'size', by: ratio > 1 ? 1 : -1 }); apart = far(event.touches); }
    return keep(event);
  }
  // The finger is on the handle, one row off the text it moves. VI: Ngón tay ở trên tay cầm, lệch một hàng so với chữ.
  if (dragged) { select(dragged, spot(touch.clientX, touch.clientY + lifted * cell().height)); return keep(event); }
  if (held) return keep(event);
  // Up or down it scrolls; sideways it slides a terminal wider than the page, and is else left to the app, which goes to the tile
  // beside. VI: Lên xuống thì cuộn; sang ngang thì trượt terminal rộng hơn trang, còn không thì để cho app, app sẽ sang ô bên cạnh.
  if (start && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) {
    clearTimeout(timer);
    if (Math.abs(touch.clientY - start.y) > Math.abs(touch.clientX - start.x)) { scrolling = { y: start.y, at: event.timeStamp, speed: 0 }; rest = 0; }
    else if (sized && over().x) sideways = start.x;
    start = undefined;
  }
  if (sideways !== undefined) {
    slide(panX + sideways - touch.clientX, panY);
    sideways = touch.clientX;
    return keep(event);
  }
  if (!scrolling) return;
  const by = touch.clientY - scrolling.y, passed = event.timeStamp - scrolling.at;
  scroll(by, touch.clientX, touch.clientY);
  scrolling = { y: touch.clientY, at: event.timeStamp, speed: passed ? 0.6 * (by / passed) + 0.4 * scrolling.speed : scrolling.speed };
  keep(event);
});
const lift = (event) => {
  const tap = start, thrown = scrolling, taken = apart || dragged || held || sideways !== undefined;
  forget();
  // Two of three fingers may still be down, and not the two of before. VI: Có thể vẫn còn hai trong ba ngón, và không phải hai ngón lúc trước.
  if (event.touches.length > 1) apart = far(event.touches);
  if (taken) return keep(event);
  if (thrown) {
    const { at, speed } = thrown;
    // Held still before it lifts, the finger throws nothing. VI: Ngón tay dừng lại trước khi nhấc thì không hất gì.
    if (event.type === 'touchend' && event.timeStamp - at < 60 && Math.abs(speed) > 0.2) coast(speed);
    return keep(event);
  }
  if (!tap || event.type === 'touchcancel') return;
  // Always kept: Android would make a press of it, which takes the focus from the app's box and closes the keyboard.
  // VI: Luôn giữ lại: nếu không Android sẽ coi là một cú nhấn, giành tiêu điểm của ô nhập trong app và làm bàn phím đóng.
  keep(event);
  if (tap.isStop) return;
  const place = spot(tap.x, tap.y);
  if (term.hasSelection()) return term.clearSelection();
  const found = linkAt(place);
  if (found) return say({ type: 'link', data: found });
  const ran = commandAt(tap.x, tap.y);
  // \`idle\`: the shell waits with nothing typed yet, told by the sign its line ends with. Another sign counts as words, so a command
  // is never put behind half a line. VI: \`idle\`: shell đang chờ và chưa gõ gì, nhận ra nhờ ký hiệu ở cuối dòng. Ký hiệu lạ thì coi
  // VI: như có chữ, để không bao giờ nối một lệnh vào sau dòng gõ dở.
  if (ran) return say({ type: 'command', command: { text: ran.text, output: ran.output, ended: isStopped(ran.code) ? 'stopped' : ran.code ? 'failed' : 'done', code: codeWords(ran.code), time: ran.time, idle: !!prompt && !now && /[>$#%❯➜›»λ]$/.test(bare(typedAt())) } });
  // The click of a program that listens to the mouse. VI: Cú click dành cho chương trình đang nghe chuột.
  if (term.modes.mouseTrackingMode !== 'none') {
    for (const [type, buttons] of [['mousedown', 1], ['mouseup', 0]]) event.target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, clientX: tap.x, clientY: tap.y, buttons }));
  }
  say({ type: 'tap' });
};
on('touchend', lift);
on('touchcancel', lift);
// Android sends this at a long press; xterm would answer it by selecting a word of its own. VI: Android gửi sự kiện này khi giữ lâu; xterm sẽ đáp bằng cách tự chọn một từ.
on('contextmenu', keep);

const begin = () => {
  term.open(box);
  // There is one place to type, the app's box below: xterm's own never opens the keyboard. VI: Chỉ có một chỗ để gõ là ô của app bên dưới: ô của xterm không bao giờ mở bàn phím.
  term.textarea.disabled = true;
  term.element.querySelector('.xterm-screen').appendChild(layer);
  term.onRender(() => {
    follow();
    draw();
  });
  term.onScroll(draw);
  term.onSelectionChange(draw);
  // Before 'ready': the screen so far is printed right after it, and a resize in the middle of that loses its first lines.
  // VI: Trước 'ready': màn hình từ trước được in ngay sau đó, và đổi cỡ giữa chừng làm mất những dòng đầu.
  fit();
  window.addEventListener('resize', fit); setTimeout(fit, 50);
  term.onData((data) => say({ type: 'input', data }));
  // Mouse reports in the oldest form. VI: Báo cáo chuột ở dạng cũ nhất.
  term.onBinary((data) => say({ type: 'input', data }));
  // xterm shows its cursor only after the first focus, and here nothing is focused: typing goes through the box below.
  // VI: xterm chỉ hiện con trỏ sau lần focus đầu, mà ở đây không gì được focus: chữ gõ qua ô bên dưới.
  term._core._showCursor?.();
  say({ type: 'ready' });
};
Promise.all([400, 700].map((weight) => document.fonts.load(weight + " 12px '${font}'"))).then(begin, begin);
</script></body></html>`;
