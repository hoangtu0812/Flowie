// The page inside the terminal's webview: xterm, and what a finger does on it (DTD-2079): hold to select and drag
// the two ends, tap a link or file path, find words, pinch for the letter size; and how each command ended. It imports nothing, so
// apps/desktop/test/mobile-terminal.test.mjs can open it in a window.
// VI: Trang bên trong webview của terminal: xterm, và những gì ngón tay làm trên đó (DTD-2079): giữ để chọn rồi kéo
// VI: hai đầu, chạm link hay đường dẫn file, tìm chữ, chụm để đổi cỡ chữ; và từng lệnh kết thúc ra sao. File không import gì, để
// VI: apps/desktop/test/mobile-terminal.test.mjs mở được nó trong một cửa sổ.

// `link` colours the dotted line under links and file paths, `done` and `failed` the mark of a command. VI: `link` là màu đường
// VI: chấm dưới link và đường dẫn file, `done` và `failed` là màu dấu của một lệnh.
export type Look = { background: string; foreground: string; fontSize: number; link: string; done: string; failed: string };

export type Engine = { script: string; style: string; font: string; links: string };

export const page = ({ script, style, font, links }: Engine, { background, foreground, fontSize, link, done, failed }: Look) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>${style}
html,body{margin:0;height:100%;background:${background};overflow:hidden;--link:${link};--done:${done};--failed:${failed}}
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
const theme = (background, foreground) => ({ background, foreground, cursor: foreground, cursorAccent: background, selectionBackground: 'rgba(76,125,240,0.4)', selectionInactiveBackground: 'rgba(76,125,240,0.4)' });
const term = new Terminal({ fontSize: ${fontSize}, lineHeight: 1.15, fontFamily: "'${font}', monospace", cursorBlink: true, scrollback: 5000,
  minimumContrastRatio: 4.5, allowProposedApi: true, theme: theme('${background}', '${foreground}'), convertEol: false });
const box = document.getElementById('t');
const layer = document.createElement('div');
layer.className = 'layer';
const cell = () => {
  const size = term._core && term._core._renderService && term._core._renderService.dimensions.css.cell;
  return size && size.width ? size : { width: 6.6, height: 13 };
};
// Fits the view to the phone's width from one character's size. VI: Vừa khung theo bề rộng điện thoại từ cỡ một ký tự.
function fit() {
  const { width, height } = cell();
  term.resize(Math.max(20, Math.floor(box.clientWidth / width)), Math.max(5, Math.floor(box.clientHeight / height)));
}
let app = false;
// \`replay\`: the screen as it was so far, printed again. VI: \`replay\`: màn hình từ trước tới giờ, được in lại.
window.write = (data, replay) => {
  if (replay) term.write('', () => { live = false; prompt = now = undefined; });
  term.write(data, () => {
    if (replay) live = true;
    if (term.modes.applicationCursorKeysMode !== app) say({ type: 'cursor', app: (app = !app) });
  });
};
window.paste = (text) => term.paste(text);
window.look = (background, foreground, fontSize, link, done, failed) => {
  document.documentElement.style.background = document.body.style.background = background;
  for (const [name, colour] of Object.entries({ link, done, failed })) document.body.style.setProperty('--' + name, colour);
  term.options.theme = theme(background, foreground);
  term.options.fontSize = fontSize;
  setTimeout(fit, 50);
};

// A line with the parts it wrapped into as one, so index = row * cols + column.
// shortcut: a wide character (CJK, emoji) takes two columns and shifts what follows; count cells when that matters.
// VI: Một dòng gộp cả các phần bị ngắt, nên vị trí = hàng * số cột + cột. shortcut: ký tự rộng (CJK, emoji) chiếm hai
// VI: cột làm lệch phần sau; đếm theo ô khi cần.
function logical(y) {
  const buffer = term.buffer.active;
  while (y > 0 && buffer.getLine(y)?.isWrapped) y -= 1;
  let text = '', end = y;
  do { text += buffer.getLine(end)?.translateToString(false) ?? ''; end += 1; } while (buffer.getLine(end)?.isWrapped);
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
function nameOf(said) {
  const [, coded, text = ''] = /;cmdline(_url)?=(.*)$/s.exec(said) || [];
  let plain = text;
  try { if (coded) plain = decodeURIComponent(text); } catch { /* Cut in the middle of a letter. VI: Bị cắt giữa một chữ. */ }
  return plain.trim().split(/\\s/)[0];
}
function markEnd({ name, prompt, from, since }, code) {
  const isOn = (y) => y >= 0 && logical(y).text.includes(name);
  // Windows prints by row and column of the computer's wider terminal, so here a command may stand below its prompt's row, or
  // another one lands on its line later.
  // VI: Windows in theo hàng và cột của terminal rộng hơn trên máy tính, nên ở đây lệnh có thể nằm dưới hàng của dấu nhắc, hoặc
  // VI: lệnh khác đè lên dòng của nó về sau.
  let y = prompt.line;
  while (y >= 0 && y <= from.line && !isOn(y)) y = logical(y).end;
  if (!name || y < 0 || y > from.line) return;
  const at = term.registerMarker(y - term.buffer.normal.baseY - term.buffer.normal.cursorY);
  const words = [codeWords(code), since && Date.now() - since >= 1000 ? lasted(Date.now() - since) : ''].filter(Boolean).join('  ');
  term.registerDecoration({ marker: at, layer: 'top' })?.onRender((place) => {
    place.classList.add('mark');
    place.style.visibility = isOn(at.line) ? '' : 'hidden';
    place.classList.toggle('failed', !!code && !isStopped(code));
    place.style.setProperty('--row', term.cols * cell().width + 'px');
    const line = term.buffer.normal.getLine(at.line)?.translateToString(true).trimEnd() ?? '';
    place.dataset.words = line.length + words.length + 4 < term.cols ? words : '';
  });
}
term.parser.registerOscHandler(133, (said) => {
  if (said[0] === 'A') { now = undefined; prompt = term.registerMarker(0); }
  if (said[0] === 'C' && prompt) now = { name: nameOf(said), prompt, from: term.registerMarker(0), since: live && Date.now() };
  if (said[0] === 'D' && now) { markEnd(now, Number(said.split(';')[1]) || 0); now = undefined; }
  return true;
});

// PowerShell's line editor moves by row and column of the computer's wider terminal, and always on the line being typed. Read
// here as they are, those moves would draw the command over a prompt that takes two rows on the phone. So a column the phone
// does not have, or a move made while the cursor is still on the prompt's line, is counted along that line and its wraps. To
// column 1 is left alone: that is how a screen is cleared.
// shortcut: a command longer than the computer's own row, or typed over several lines, is still drawn wrong; the computer has to
// tell its size for that.
// VI: Trình sửa dòng của PowerShell di chuyển theo hàng và cột của terminal rộng hơn trên máy tính, và luôn ở dòng đang gõ. Đọc
// VI: nguyên như vậy ở đây thì lệnh sẽ vẽ đè lên dấu nhắc chiếm hai hàng trên điện thoại. Vì vậy cột mà điện thoại không có, hoặc
// VI: lần di chuyển khi con trỏ còn ở dòng của dấu nhắc, được đếm dọc theo dòng đó cùng các phần bị ngắt. Về cột 1 thì giữ nguyên:
// VI: đó là cách xoá màn hình. shortcut: lệnh dài hơn một hàng của chính máy tính, hoặc gõ trên nhiều dòng, vẫn vẽ sai; muốn đúng
// VI: thì máy tính phải báo kích thước của nó.
term.parser.registerCsiHandler({ final: 'H' }, ([, column = 1]) => {
  const { type, baseY, cursorY } = term.buffer.active;
  if (type !== 'normal' || column < 2) return false;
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
let told = '';
function draw() {
  layer.textContent = '';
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
  const chosen = term.getSelectionPosition();
  let top = 0, bottom = 0;
  if (chosen) {
    const { width, height } = cell();
    top = (chosen.start.y - viewportY) * height;
    bottom = (chosen.end.y - viewportY + 1) * height;
    for (const [end, spot] of [['start', chosen.start], ['end', chosen.end]]) {
      const row = spot.y - viewportY;
      if (row < 0 || row >= term.rows) continue;
      const handle = layer.appendChild(document.createElement('div'));
      // The start's handle stands above its line and the end's hangs below, so neither covers what is selected; on the
      // first row there is no room above. VI: Tay cầm đầu đứng trên dòng, tay cầm cuối treo dưới, để không che phần đang
      // VI: chọn; ở hàng đầu thì phía trên không còn chỗ.
      const above = end === 'start' && row > 0;
      handle.className = above ? 'end above' : 'end';
      handle.dataset.end = end;
      handle.dataset.lift = above ? 1 : -1;
      handle.style.cssText = 'left:' + spot.x * width + 'px;top:' + (above ? row * height - 32 : (row + 1) * height) + 'px';
    }
  }
  // The app draws the menu, so it is told where the selection is when that moves. VI: App vẽ menu, nên được báo chỗ chọn khi nó dời đi.
  const state = JSON.stringify(chosen ? { type: 'selection', on: true, top: top + 6, bottom: bottom + 6 } : { type: 'selection', on: false });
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
  if (current) term.scrollToLine(Math.max(0, current.y + Math.floor(current.at / term.cols) - Math.floor(term.rows / 2)));
  say({ type: 'found', at: index + 1, total: all.length });
  draw();
};
window.find = (words) => { query = words.toLowerCase(); current = null; window.step(0); };

// ---- Selection. VI: Chọn chữ.
const clamp = (value, most) => Math.max(0, Math.min(most, value));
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

// ---- Fingers. VI: Ngón tay.
let start, timer, held = false, dragged, lifted, apart;
const far = (touches) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
const keep = (event) => { event.preventDefault(); event.stopPropagation(); };
const on = (name, run) => box.addEventListener(name, run, { capture: true, passive: false });
on('touchstart', (event) => {
  clearTimeout(timer);
  if (event.touches.length > 1) { start = undefined; apart = far(event.touches); return keep(event); }
  const end = event.target.dataset.end, chosen = term.getSelectionPosition();
  if (end && chosen) {
    // The other end stays. The end of a selection is one past its last character. VI: Đầu kia đứng yên. Điểm cuối là sau ký tự cuối một ô.
    dragged = end === 'start' ? { x: Math.max(0, chosen.end.x - 1), y: chosen.end.y } : chosen.start;
    lifted = Number(event.target.dataset.lift);
    return keep(event);
  }
  held = false;
  start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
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
  if (start && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) { clearTimeout(timer); start = undefined; }
});
const lift = (event) => {
  clearTimeout(timer);
  if (apart || dragged || held) {
    if (event.touches.length < 2) apart = undefined;
    dragged = undefined;
    held = false;
    start = undefined;
    return keep(event);
  }
  if (!start || event.type === 'touchcancel') return;
  const place = spot(start.x, start.y);
  start = undefined;
  if (term.hasSelection()) { term.clearSelection(); return keep(event); }
  const found = linkAt(place);
  if (found) { keep(event); say({ type: 'link', data: found }); }
};
on('touchend', lift);
on('touchcancel', lift);
// Android sends this at a long press; xterm would answer it by focusing its text box, and the keyboard rising resizes
// the terminal, which drops the selection. VI: Android gửi sự kiện này khi giữ lâu; xterm sẽ đáp bằng cách focus ô chữ
// VI: của nó, bàn phím hiện lên làm terminal đổi cỡ và mất chỗ đang chọn.
on('contextmenu', keep);

const begin = () => {
  term.open(box);
  term.element.querySelector('.xterm-screen').appendChild(layer);
  term.onRender(draw);
  term.onScroll(draw);
  term.onSelectionChange(draw);
  // Before 'ready': the screen so far is printed right after it, and a resize in the middle of that loses its first lines.
  // VI: Trước 'ready': màn hình từ trước được in ngay sau đó, và đổi cỡ giữa chừng làm mất những dòng đầu.
  fit();
  window.addEventListener('resize', fit); setTimeout(fit, 50);
  term.onData((data) => say({ type: 'input', data }));
  // xterm shows its cursor only after the first focus, and here nothing is focused: typing goes through the box below.
  // VI: xterm chỉ hiện con trỏ sau lần focus đầu, mà ở đây không gì được focus: chữ gõ qua ô bên dưới.
  term._core._showCursor?.();
  say({ type: 'ready' });
};
Promise.all([400, 700].map((weight) => document.fonts.load(weight + " 12px '${font}'"))).then(begin, begin);
</script></body></html>`;
