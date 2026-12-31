// One terminal tab: xterm bound to a pty in the session daemon. It stays mounted, hidden, while other
// tabs show, so its screen and scroll place are kept. The agent's state is worked out in the daemon from its hooks
// and its screen (terminal-agents.ts); with a known Claude Code or Codex session the pane offers
// "Continue in chat".
// VI: Một tab terminal: xterm nối với một pty trong daemon phiên. Nó vẫn được gắn, ở trạng thái ẩn, khi tab khác
// VI: đang hiện, nên màn hình và chỗ đang cuộn được giữ nguyên. Trạng thái agent được daemon tính từ hook và màn hình
// VI: (terminal-agents.ts); khi biết phiên Claude Code hay Codex, pane có nút "Continue in chat".
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { Check, Copy, FileText, FolderOpen, ListTree, MessageSquareShare, MessageSquareText, Smartphone, Unplug, X, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Size } from '../ai/pty';
import type { Tab } from '../ai/types';
import { api } from './api';
import { took } from './chat/activity';
import { Landscape } from './chat/Opening';
import { codeWords, commandForAgent, stopped } from './command-words';
import { followCommands, leftOut, showRaw, terminalCommands, useFolders, useLines, useRaw, type Command, type Commands } from './commands';
import { terminalSearch } from './Find';
import { sizeWithConsole, sizeWithOutput } from './console-size';
import { showEnd } from './folds';
import { Results, useReadable } from './Results';
import { MAC } from './keys';
import { worktreeOf } from './git-status';
import { Prompts } from './Prompts';
import { TerminalHead } from './TerminalHead';
import { Button, cn, Dialog, IconButton, useSteady } from './ui';
import { moveTerminal } from './tile-actions';
import { shareOutput, useCanShare } from './share';
import { addRepo, continueInChat, quoteInChat, receiver, setPtyId, showProblem, useApp, useSay } from './store';
import { kebab, TERMINAL_TOKENS } from '../ai/theme-format';
import { relayed } from './together';
import { followCursor } from './trail';

// Every screen, by pty, to route output. VI: Mọi màn hình, theo pty, để chuyển output tới đúng chỗ.
const screens = new Map<string, Terminal>();
const ended = new Set<string>();
const runs = (ptyId?: string): ptyId is string => !!ptyId && !ended.has(ptyId);
// Types words into a running terminal as a paste, without Enter; false while its screen is not here. VI: Gõ chữ vào một terminal đang chạy như khi dán, không có Enter; false khi màn hình của nó chưa có.
export function pasteInto(ptyId: string | undefined, text: string) {
   const screen = ptyId && !ended.has(ptyId) ? screens.get(ptyId) : undefined;
   screen?.paste(text);
   screen?.focus();
   return !!screen;
}
// The tab whose shell each pty is, to end what it was running. VI: Tab của mỗi pty, để kết thúc lệnh nó đang chạy.
const tabOf = new Map<string, string>();
// A phone shows the terminal at a size of its own, and this screen follows it (DTD-2139); each pane here is told when that starts and
// ends. VI: Điện thoại hiện terminal ở cỡ riêng, và màn hình này theo cỡ đó (DTD-2139); mỗi pane ở đây được báo lúc bắt đầu và kết thúc.
type Lent = Size & { name: string };
const lenders = new Map<string, (size: Size, lent?: Lent) => void>();
let routed = false;
// A shell can print before the answer that names its terminal is here: the app passes output on at once, and an answer that came
// with it a step later. While a terminal is asked for, output no screen takes is kept, unread, so the terminal itself stops at its
// limit; dropped, the first prompt never showed.
// VI: Shell có thể in trước khi có câu trả lời nêu tên terminal của nó: app chuyển output đi ngay, còn câu trả lời tới cùng lúc thì
// VI: chậm hơn một bước. Trong lúc đang xin một terminal, output chưa màn hình nào nhận được giữ lại, chưa tính là đã đọc, nên chính
// VI: terminal dừng ở giới hạn của nó; nếu bỏ đi thì dấu nhắc đầu tiên không bao giờ hiện.
let asked = 0;
let early: { id: string; data: string; sent?: number }[] = [];

const show = (screen: Terminal, id: string, data: string) => screen.write(data, () => api.pty.read(id, data.length));
const EXITED = '\r\n\x1b[2m[exited]\x1b[0m\r\n';

// Gives a new screen what was kept for it: all of a new shell's, whose replay holds none of it; of one that ran already, what came past
// `sent`, the end of its replay. A daemon from before sends no count, so of those nothing is given.
// VI: Đưa cho màn hình mới phần đã giữ cho nó: với shell mới là tất cả, vì replay không có gì trong đó; với terminal đã chạy từ trước thì
// VI: chỉ phần sau `sent`, chỗ replay kết thúc. Daemon bản cũ không gửi số đếm nên trường hợp sau không đưa gì.
function giveEarly(screen: Terminal, id: string, reattached: boolean, sent = 0) {
   const mine = early.filter((one) => one.id === id);
   early = early.filter((one) => one.id !== id);
   for (const one of mine) {
      if (!reattached || (one.sent ?? 0) > sent) show(screen, id, one.data);
      else api.pty.read(id, one.data.length);
   }
   if (ended.has(id)) screen.write(EXITED);
}

// The last answer is here, so what is left belongs to no screen. VI: Đã có câu trả lời cuối, nên phần còn lại không thuộc màn hình nào.
function answered() {
   asked -= 1;
   if (asked) return;
   for (const { id, data } of early) api.pty.read(id, data.length);
   early = [];
}

function route() {
   if (routed) return;
   routed = true;
   api.pty.onData((id, data, sent) => {
      const screen = screens.get(id);
      if (screen) show(screen, id, data);
      else if (asked) early.push({ id, data, sent });
      else api.pty.read(id, data.length);
   });
   api.pty.onSize((id, cols, rows, name) => lenders.get(id)?.({ cols, rows }, name === undefined ? undefined : { cols, rows, name }));
   api.pty.onExit((id) => {
      ended.add(id);
      terminalCommands.get(tabOf.get(id) ?? '')?.ended();
      screens.get(id)?.write(EXITED);
   });
}

// The marked terminals beside this one: none unless the person is typing into several and this is one of them.
// VI: Các terminal được đánh dấu cùng với terminal này: không có, trừ khi người dùng đang gõ vào nhiều terminal và đây là một trong số đó.
function others(tabId: string) {
   const { together, ptyIdByTabId } = useApp.getState();
   return !together?.ids.includes(tabId) ? [] : together.ids.flatMap((id) => {
      const pty = ptyIdByTabId[id];
      const screen = pty && !ended.has(pty) ? screens.get(pty) : undefined;
      return id !== tabId && screen ? [{ id, pty: pty!, screen }] : [];
   });
}

// Of those, the ones that get what is typed now. VI: Trong số đó, những terminal nhận chữ gõ lúc này.
const getters = (tabId: string) => others(tabId).filter(({ id }) => !leftOut(tabId, id));

// The terminals whose words went to several, and whether that line is still open. The shell tells of a command later than it was
// typed, when typing together may be off already, and those words name no tab. A line begun in one terminal alone ends it.
// VI: Các terminal có chữ đã gửi tới nhiều nơi, và dòng đó còn dở hay không. Shell báo lệnh trễ hơn lúc gõ, khi việc gõ chung có thể đã
// VI: tắt, mà những chữ đó không đặt tên cho tab nào. Một dòng bắt đầu gõ riêng trong một terminal thì hết.
const shared = new Map<string, boolean>();

// The screen's colours and font from the pane's CSS, so a custom theme's `--terminal-*` colours and fonts
// (DTD-1783) reach xterm; a colour the theme leaves out keeps xterm's own palette.
// VI: Màu và font của màn hình lấy từ CSS của pane, để màu `--terminal-*` và font của theme tự tạo (DTD-1783) tới
// VI: được xterm; màu theme bỏ trống giữ bảng màu riêng của xterm.
// The tile behind is glass; the theme's own background is what xterm reckons its contrast against.
// VI: Ô phía sau là kính; xterm tính tương phản theo màu nền của chính theme.
function colours(holder: HTMLElement) {
   const style = getComputedStyle(holder);
   const background = style.getPropertyValue('--background').trim();
   const palette = Object.fromEntries(
      TERMINAL_TOKENS.map((token) => [
         token,
         style.getPropertyValue(`--terminal-${kebab(token)}`).trim() || undefined,
      ])
   );
   return {
      background,
      foreground: style.color,
      cursor: useApp.getState().settings?.prompt === 'mine' ? style.color : style.getPropertyValue('--hot').trim(),
      cursorAccent: background,
      selectionBackground: 'rgba(127,127,127,0.35)',
      ...Object.fromEntries(Object.entries(palette).filter(([, colour]) => colour)),
   };
}
function looks(screen: Terminal, holder: HTMLElement) {
   const style = getComputedStyle(holder);
   screen.options.theme = colours(holder);
   screen.options.fontFamily = style.getPropertyValue('--mono-font').trim() || MONO;
   screen.options.fontSize = Number(style.getPropertyValue('--terminal-size')) || 12.5;
}
const WINDOWS = navigator.userAgent.includes('Windows');
const MONO = "'Ioskeley Mono Term', 'Geist Mono', 'Cascadia Mono', Consolas, monospace";

// `front` is the pane that takes the keys, when several are in view. VI: `front` là pane nhận phím, khi nhiều pane cùng hiện.
export function TerminalPane({ tab, visible, front = visible }: { tab: Tab; visible: boolean; front?: boolean }) {
   const holder = useRef<HTMLDivElement>(null);
   const terminal = useRef<Terminal | null>(null);
   const [paste, setPaste] = useState<string>();
   const fit = useRef<(() => void) | null>(null);
   // The command the arrows went to last. VI: Lệnh mà phím mũi tên vừa tới.
   const reached = useRef<Command | undefined>(undefined);
   const dark = useApp((state) => state.dark);
   const theme = useApp((state) => state.theme);
   const style = useApp((state) => state.settings?.prompt);
   const [said, setSaid] = useState<string>();
   const folder = useFolder(tab, visible, said);
   useEffect(() => void (folder && useFolders.setState({ [tab.id]: folder })), [tab.id, folder]);
   const [ended, setEnded] = useState(false);
   const [lent, setLent] = useState<Lent>();
   const [pointed, setPointed] = useSteady<Pointed | undefined>(undefined, (one, other) => one?.command === other?.command);
   const [shell, setShell] = useState<{ screen: Terminal; commands: Commands }>();
   // Another link to the daemon starts the screen again from what the terminal has. VI: Kết nối lại với daemon thì mở lại màn hình từ những gì terminal đang có.
   const link = useApp((state) => state.link);

   useEffect(() => {
      route();
      const screen = new Terminal({
         fontFamily: MONO,
         fontSize: 12.5,
         lineHeight: 1.2,
         scrollback: 5000,
         minimumContrastRatio: 4.5,
         allowProposedApi: true,
         // Windows prints its screen again from the first row at a new size, so the rows a higher tile gains stay empty for it: xterm would
         // fill them from what was scrolled away, and that would be written over.
         // VI: Khi đổi cỡ, Windows in lại màn hình của nó từ hàng đầu, nên các hàng có thêm khi ô cao lên phải để trống: xterm vốn lấy phần đã
         // VI: cuộn đi lấp vào, và phần đó sẽ bị ghi đè.
         ...(WINDOWS && { windowsPty: { backend: 'conpty' as const } }),
      });
      // Before the commands below, which take their tables off the screen ahead of a new size. VI: Đặt trước phần lệnh ở dưới, vốn gỡ các bảng khỏi màn hình trước khi đổi cỡ.
      const byConsole = WINDOWS ? sizeWithConsole(screen, ({ cols, rows }) => api.pty.resize(ptyId!, cols, rows)) : undefined;
      const inLine = sizeWithOutput(screen, ({ cols, rows }) => api.pty.resize(ptyId!, cols, rows));
      const fitting = new FitAddon();
      screen.loadAddon(fitting);
      screen.loadAddon(new WebLinksAddon((_event, url) => api.app.openLink(url)));
      const search = new SearchAddon();
      screen.loadAddon(search);
      terminalSearch.set(tab.id, search);
      // PowerShell’s prompt says its folder (shell-marks.ts). VI: Dấu nhắc PowerShell báo thư mục của nó (shell-marks.ts).
      screen.parser.registerOscHandler(9, (said) => {
         if (!said.startsWith('9;')) return false;
         setSaid(said.slice(2).replace(/^"|"$/g, ''));
         return true;
      });
      const stopTrail = followCursor(screen);
      const commands = followCommands(screen, tab.id, (id) => shared.has(id) || useApp.getState().together?.ids.includes(id));
      terminalCommands.set(tab.id, commands);
      setShell({ screen, commands });
      const point = (command?: Command) => setPointed(command && { command, top: topOf(screen, command) });
      screen.onScroll(() => point());
      screen.onResize(() => point());
      // Ctrl Shift (⌘ Shift) with an arrow goes from command to command, as Windows Terminal scrolls. VI: Ctrl Shift (⌘ Shift) cùng mũi tên đi từ lệnh này sang lệnh khác.
      screen.attachCustomKeyEventHandler((event) => {
         // As a paste of the page, asked about and passed on as text: sent as a key, each PowerShell would paste the clipboard by itself.
         // VI: Để trang tự dán, có hỏi trước và chuyển đi như chữ: nếu gửi như phím thì mỗi PowerShell sẽ tự dán clipboard.
         if (!MAC && event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'v' && others(tab.id).length) return false;
         const back = event.key === 'ArrowUp';
         if (event.altKey || !event.shiftKey || !(MAC ? event.metaKey : event.ctrlKey) || !(back || event.key === 'ArrowDown')) return true;
         event.preventDefault();
         if (event.type !== 'keydown') return false;
         const to = commands.next(reached.current?.at.line ?? screen.buffer.active.length, back);
         // A prompt that Flowie draws begins two rows above. VI: Dấu nhắc do Flowie vẽ bắt đầu từ hai hàng phía trên.
         if (to) screen.scrollToLine(Math.max(0, to.at.line - (to.drawn ? 2 : 1)));
         else if (!back) screen.scrollToBottom();
         reached.current = to;
         point(to);
         return false;
      });
      // A key, not any data: a shell may ask to be told when the focus leaves, as on a press of a button here. VI: Phím bấm, không phải mọi dữ liệu: shell có thể xin được báo khi mất focus, như khi bấm một nút ở đây.
      screen.onKey(() => {
         reached.current = undefined;
         point();
      });
      screen.open(holder.current!);
      looks(screen, holder.current!);
      const area = screen.element!.querySelector<HTMLElement>('.xterm-screen')!;
      const roam = (event: MouseEvent) => {
         const row = Math.floor((event.clientY - area.getBoundingClientRect().top) / (area.clientHeight / screen.rows));
         // While a button is down the person selects, and a program may want the mouse. VI: Đang giữ nút chuột là đang bôi chọn, và chương trình có thể cần chuột.
         point(event.buttons ? undefined : commands.at(screen.buffer.active.viewportY + row));
      };
      screen.element!.addEventListener('mousemove', roam);
      screen.element!.addEventListener('mousedown', () => point());
      terminal.current = screen;
      // xterm keeps its old height while it believes itself out of sight, and a line printed right after a new size then threw the
      // screen back to its first line. So the size waits until xterm knows it is in sight: its own observer, made in open(), is told first.
      // VI: xterm giữ chiều cao cũ khi còn tưởng mình bị khuất, và một dòng in ra ngay sau khi đổi cỡ sẽ hất màn hình về dòng đầu tiên. Nên
      // VI: việc đổi cỡ chờ tới khi xterm biết nó đang hiện: observer riêng của nó, tạo trong open(), được báo trước.
      let inSight = true;
      let phone: Lent | undefined;
      const size = () => {
         if (!inSight || !holder.current?.offsetParent) return;
         if (!phone) {
            // A shell that is there prints its screen again for each size; one that ended does not. VI: Shell đang chạy thì in lại màn hình cho mỗi cỡ; shell đã kết thúc thì không.
            const next = runs(ptyId) ? fitting.proposeDimensions() : undefined;
            return next?.cols && next.rows ? (byConsole ?? inLine).want({ cols: next.cols, rows: next.rows }) : fitting.fit();
         }
         // The phone's screen drawn small enough to be seen whole here, and the size this tile gets back later kept up to date.
         // VI: Màn hình của điện thoại được thu nhỏ vừa đủ để thấy trọn ở đây, và cỡ mà ô này nhận lại sau đó vẫn được cập nhật.
         const own = fitting.proposeDimensions();
         if (!own) return;
         screen.element!.style.transformOrigin = '0 0';
         screen.element!.style.transform = `scale(${Math.min(1, own.cols / screen.cols, own.rows / screen.rows)})`;
         if (ptyId) api.pty.resize(ptyId, own.cols, own.rows);
      };
      // In line with the output, which was made for one size before this and for another after it. VI: Đúng thứ tự với output, vì phần trước và phần sau được in cho hai cỡ khác nhau.
      let away = false;
      const lend = (to: Size, now?: Lent) => {
         const taken = () => {
            if (!now && !phone) return byConsole ? undefined : inLine.told(to);
            inLine.stop();
            phone = now;
            setLent(now);
            screen.element!.style.transform = '';
            screen.resize(to.cols, to.rows);
            size();
         };
         if (!byConsole) screen.write('', taken);
         // This window's own size is told here too. VI: Cỡ của chính cửa sổ này cũng được báo ở đây.
         else if (now || away) {
            away = !!now;
            byConsole.got(to, taken);
         }
      };
      const paneKey = `${tab.id}:main`;
      let ptyId: string | undefined;
      // Out of sight xterm goes on reckoning with its old height. Where a phone has it lower, that is too high to reach the last row, which
      // xterm takes for the person having scrolled up, and it follows the output no more. Nobody scrolls what they do not see, so a screen that
      // was at its end is put there again, a frame later, when xterm has its new height too.
      // VI: Khi bị khuất, xterm vẫn tính theo chiều cao cũ. Nếu điện thoại đang để nó thấp hơn thì chiều cao đó quá lớn để tới được hàng cuối;
      // VI: xterm tưởng người dùng đã cuộn lên và thôi đi theo output. Không ai cuộn thứ mình không thấy, nên màn hình vốn đang ở cuối được đưa
      // VI: về cuối, trễ một khung hình, khi xterm cũng đã có chiều cao mới.
      let atEnd = true;
      let back = 0;
      const sight = new IntersectionObserver((seen) => {
         const now = seen.at(-1)!.isIntersecting;
         const { viewportY, baseY } = screen.buffer.active;
         if (inSight && !now) atEnd = viewportY === baseY;
         if (!inSight && now && atEnd) back = requestAnimationFrame(() => showEnd(screen));
         inSight = now;
         size();
      });
      sight.observe(area);
      fit.current = size;

      // Typed before the terminal is connected, as right after it moved to another desk; sent once it is.
      // VI: Gõ trước khi terminal nối xong, như ngay sau khi nó sang bàn khác; nối xong thì gửi.
      let typed = '';
      screen.onData((data) => {
         if (!ptyId) return void (typed += data);
         if (data.includes('\r')) setEnded(false);
         api.pty.write(ptyId, data);
         if (relayed(data, screen.modes) === undefined) return;
         const all = others(tab.id);
         const to = getters(tab.id);
         if (all.length && !useLines.getState()[tab.id]) useLines.setState({ [tab.id]: all.filter((one) => !to.some(({ id }) => id === one.id)).map(({ id }) => id) });
         for (const { pty, screen: other } of to) api.pty.write(pty, relayed(data, other.modes)!);
         const over = /[\r\x03]/.test(data);
         if (to.length) for (const id of [tab.id, ...to.map((one) => one.id)]) shared.set(id, !over);
         else if (shared.get(tab.id) === false) shared.delete(tab.id);
         else if (over && shared.has(tab.id)) shared.set(tab.id, false);
         if (over) useLines.setState({ [tab.id]: undefined });
      });
      screen.textarea?.addEventListener('focus', () => api.app.terminalHasKeys(true));
      screen.textarea?.addEventListener('blur', () => api.app.terminalHasKeys(false));

      // Without bracketed paste the shell runs each line as it comes, so several lines are asked about first.
      // VI: Không có bracketed paste thì shell chạy từng dòng ngay khi nhận, nên dán nhiều dòng thì hỏi trước.
      holder.current!.addEventListener('paste', (event) => {
         const text = event.clipboardData?.getData('text/plain') ?? '';
         if (linesOf(text).length < 2 || [{ id: tab.id, screen }, ...getters(tab.id)].every((one) => one.screen.modes.bracketedPasteMode || trusted.has(one.id))) return;
         event.preventDefault();
         event.stopPropagation();
         setPaste(text);
      }, true);

      fitting.fit();
      const { ptyIdByTabId, pendingStartupByTabId } = useApp.getState();
      asked += 1;
      void api.pty
         .spawn({
            ptyId: ptyIdByTabId[tab.id],
            worktreeId: tab.worktreeId,
            paneKey,
            cols: screen.cols,
            rows: screen.rows,
            command: ptyIdByTabId[tab.id] ? undefined : pendingStartupByTabId[tab.id]?.command,
            folder: pendingStartupByTabId[tab.id]?.folder,
            agent: tab.launchAgent,
         })
         .then(({ id, replay, parts, lent: held, sent, reattached, restored }) => {
            // Closed before its shell had a name to be stopped by. VI: Đã bị đóng trước khi shell có tên để mà dừng.
            if (!Object.values(useApp.getState().tabsByWorktree).flat().some((one) => one.id === tab.id)) return void api.pty.kill(id);
            ptyId = id;
            setEnded(!!restored && useApp.getState().lostAt === link);
            screens.set(id, screen);
            tabOf.set(id, tab.id);
            lenders.set(id, lend);
            const own = { cols: screen.cols, rows: screen.rows };
            if (parts) {
               // Printed for a phone's size and for this one: each piece is read at its own. VI: In cho cỡ của điện thoại và cho cỡ này: mỗi đoạn được đọc ở đúng cỡ của nó.
               if (byConsole) byConsole.replay(parts);
               else for (const part of parts) {
                  screen.write('', () => screen.resize(part.cols, part.rows));
                  screen.write(part.text);
               }
               screen.write('', () => {
                  if (!held && !byConsole) screen.resize(own.cols, own.rows);
                  commands.goLive();
                  // The tile may have got another size meanwhile. VI: Trong lúc đó ô có thể đã đổi cỡ.
                  size();
               });
               if (held) lend(held, held);
            } else screen.write(replay ?? '', commands.goLive);
            giveEarly(screen, id, reattached, sent);
            setPtyId(tab.id, id);
            if (byConsole && parts && !held) byConsole.want(own);
            else api.pty.resize(id, own.cols, own.rows);
            if (typed) screen.input(typed, false);
         }, showProblem)
         .finally(answered);

      const observer = new ResizeObserver(size);
      observer.observe(holder.current!);
      return () => {
         observer.disconnect();
         sight.disconnect();
         byConsole?.stop();
         inLine.stop();
         cancelAnimationFrame(back);
         stopTrail();
         commands.stop();
         setShell(undefined);
         terminalCommands.delete(tab.id);
         shared.delete(tab.id);
         useLines.setState({ [tab.id]: undefined });
         if (ptyId) screens.delete(ptyId);
         if (ptyId) lenders.delete(ptyId);
         setLent(undefined);
         terminalSearch.delete(tab.id);
         screen.dispose();
      };
   }, [tab.id, link]);
   // Measured once the phone's note is in or out of the page: one that comes and goes between two frames is no change to the observer.
   // VI: Đo khi ghi chú về điện thoại đã vào hoặc ra khỏi trang: nếu nó hiện rồi mất giữa hai khung hình thì observer không thấy gì đổi.
   useEffect(() => fit.current?.(), [lent]);

   useEffect(() => {
      if (!visible) return;
      // Dropped when the person goes elsewhere first, or it would take the keys from where they type now. VI: Bỏ đi nếu người dùng đã sang chỗ khác trước, nếu không nó lấy bàn phím khỏi nơi họ đang gõ.
      const frame = requestAnimationFrame(() => {
         fit.current?.();
         // Not from a box being typed in, as a tab's new name in the list or an answer in a dialog: its Enter would run in the shell. VI: Không lấy từ ô đang gõ, như tên mới của tab trong danh sách hay câu trả lời trong hộp thoại: phím Enter ở đó sẽ chạy trong shell.
         if (front && !document.activeElement?.matches('input, textarea:not([data-tile] *)')) terminal.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
   }, [visible, front]);

   useEffect(() => {
      if (!terminal.current || !holder.current) return;
      looks(terminal.current, holder.current);
      fit.current?.();
   }, [dark, theme, style]);

   // The prompt in sight changes with the choice in Settings: a key that only Flowie's part of the shell knows (shell-marks.ts).
   // VI: Dấu nhắc đang thấy đổi theo lựa chọn trong Settings: một phím mà chỉ phần của Flowie trong shell biết (shell-marks.ts).
   // Only once it is seen, and a moment after: behind Settings it is as wide as the window, and a prompt printed for that width broke up in the tile.
   // VI: Chỉ khi terminal đang hiện, và sau một nhịp: ở phía sau Settings nó rộng bằng cửa sổ, và dấu nhắc in cho bề rộng đó bị vỡ khi về lại ô.
   useEffect(() => {
      if (!style || !visible) return;
      const timer = setTimeout(() => {
         const ptyId = useApp.getState().ptyIdByTabId[tab.id];
         if (ptyId && terminalCommands.get(tab.id)?.outdated(style === 'mine')) api.pty.write(ptyId, '\x1b[24;8~');
      }, 150);
      return () => clearTimeout(timer);
   }, [style, visible]);

   return (
      // Cut at its edge: xterm's unseen input box stays where the cursor was when a tile gets lower, and took the presses meant for the tile below.
      // VI: Cắt tại mép: ô nhập vô hình của xterm ở lại chỗ con trỏ cũ khi ô bị thu thấp, và nhận mất cú bấm dành cho ô bên dưới.
      <div
         data-pane={tab.id}
         className="absolute inset-0 flex flex-col overflow-clip bg-background px-[18px] pb-3 text-foreground"
         style={{ visibility: visible ? 'visible' : 'hidden' }}
         onMouseLeave={() => setPointed(undefined)}
      >
         {/* Out to the tile's edges, past this pane's own margins. VI: Ra tới mép ô, vượt qua lề riêng của pane này. */}
         <div className="-mx-[18px] mb-4 shrink-0">
            <TerminalHead tab={tab} visible={visible} folder={folder} screen={shell?.screen} />
         </div>
         {/* Cut here too, for the lines that come and go below. VI: Cắt cả ở đây, vì các dòng hiện ra rồi mất đi ở bên dưới. */}
         <div ref={holder} className="min-h-0 w-full flex-1 overflow-clip bg-(--terminal-background)" />
         {/* Over the screen, faint. VI: Phủ nhạt lên màn hình. */}
         <Landscape visible={visible} className="bottom-0 opacity-30 [--clear:0px_0px_at_0_0]!" />
         {visible && shell && <Results tab={tab} {...shell} />}
         {visible && shell && <Prompts tab={tab} {...shell} />}
         {visible && pointed && <CommandTools tab={tab} pointed={pointed} commands={terminalCommands.get(tab.id)} onDone={() => terminal.current?.focus()} />}
         {lent && <OnPhone lent={lent} onTake={() => (api.pty.takeBack(ptyIdOf(tab.id)!), terminal.current?.focus())} />}
         {ended && <Ended onDone={() => (setEnded(false), terminal.current?.focus())} />}
         <Elsewhere tab={tab} folder={folder} onMoved={() => terminal.current?.focus()} />
         <ContinueInChat tab={tab} />
         <AskPaste tabId={tab.id} paste={paste} onDone={() => (setPaste(undefined), terminal.current?.focus())} onPaste={(text) => terminal.current?.paste(text)} />
      </div>
   );
}

type Pointed = { command: Command; top: number };
// Where a command's first line in sight is, from the top of its pane. VI: Dòng đầu còn thấy của một lệnh nằm ở đâu, tính từ mép trên của pane.
function topOf(screen: Terminal, { at }: Command) {
   const area = screen.element!.querySelector<HTMLElement>('.xterm-screen')!;
   const row = Math.max(0, at.line - screen.buffer.active.viewportY);
   return area.getBoundingClientRect().top - area.closest('[data-pane]')!.getBoundingClientRect().top + (row * area.clientHeight) / screen.rows;
}

export function sendCommand(tab: Tab, commands: Commands, command: Command) {
   quoteInChat(tab.worktreeId, commandForAgent(command.text, command.code, commands.output(command), useApp.getState().lang === 'vi'));
}

// What can be done with the command pointed at, over its first line. VI: Những gì làm được với lệnh đang trỏ vào, nằm trên dòng đầu của nó.
function CommandTools({ tab, pointed: { command, top }, commands, onDone }: { tab: Tab; pointed: Pointed; commands?: Commands; onDone: () => void }) {
   const say = useSay();
   const [copied, setCopied] = useState<Command>();
   const readable = useReadable();
   const raw = useRaw((state) => state[command.at.id]);
   const canShare = useCanShare();
   if (!commands) return null;
   const result = commands.result(command);
   return (
      <div data-command-tools style={{ top: top - 3 }} className="absolute right-4 z-10 flex h-6 max-w-[70%] items-center gap-0.5 rounded-md border border-border bg-popover pr-0.5 pl-2 text-xs shadow-sm">
         <span className={cn('min-w-0 truncate font-mono', command.code && !stopped(command.code) ? 'text-destructive' : 'text-muted-foreground')}>
            {stopped(command.code) ? say({ vi: 'đã dừng', en: 'stopped' }) : command.code ? say({ vi: `lỗi ${codeWords(command.code)}`, en: `exit ${codeWords(command.code)}` }) : 'ok'}
            {!!command.took && command.took >= 1000 && ` · ${took(command.took)}`}
         </span>
         <IconButton label={say({ vi: 'Chép kết quả của lệnh', en: 'Copy the command’s output' })} className="size-5 [&_svg]:size-3.5" onClick={() => void navigator.clipboard.writeText(commands.output(command)).then(() => setCopied(command), showProblem)}>
            {copied === command ? <Check /> : <Copy />}
         </IconButton>
         {result && readable(result.read.kind) && (
            <IconButton
               label={raw ? say({ vi: 'Hiện dạng bảng', en: 'Show as a table' }) : say({ vi: 'Xem chữ gốc', en: 'Show the raw text' })}
               className="size-5 [&_svg]:size-3.5"
               onClick={() => {
                  showRaw(command, !raw);
                  onDone();
               }}
            >
               {raw ? <ListTree /> : <FileText />}
            </IconButton>
         )}
         <IconButton label={say({ vi: `Đưa lệnh và kết quả cho ${receiver(tab.worktreeId)}`, en: `Give the command and its output to ${receiver(tab.worktreeId)}` })} className="size-5 [&_svg]:size-3.5" onClick={() => sendCommand(tab, commands, command)}>
            <MessageSquareText />
         </IconButton>
         {canShare && <IconButton label={say({ vi: 'Gửi lệnh và kết quả cho đồng nghiệp…', en: 'Send the command and its output to a colleague…' })} className="size-5 [&_svg]:size-3.5" onClick={() => shareOutput(tab, { command })}><Share2 /></IconButton>}
      </div>
   );
}

const POLL_MS = 2000;
// The folder a terminal stands in: as its prompt says it, else as the system does. VI: Thư mục terminal đang đứng: theo dấu nhắc báo, không thì theo hệ thống.
function useFolder(tab: Tab, visible: boolean, said?: string) {
   const ptyId = useApp((state) => state.ptyIdByTabId[tab.id]);
   const [asked, setAsked] = useState<string>();
   useEffect(() => {
      // Only where the system can tell; on Windows the prompt has said it. VI: Chỉ ở nơi hệ thống cho biết; trên Windows dấu nhắc đã báo.
      if (!visible || !ptyId || navigator.userAgent.includes('Windows')) return;
      let timer: ReturnType<typeof setTimeout>;
      let gone = false;
      const ask = async () => {
         if (!document.hidden) {
            const folder = await api.pty.folder(ptyId).catch(() => undefined);
            if (gone) return;
            if (folder) setAsked(folder);
         }
         timer = setTimeout(ask, POLL_MS);
      };
      void ask();
      return () => {
         gone = true;
         clearTimeout(timer);
      };
   }, [visible, ptyId]);
   return said ?? asked;
}

// The terminal went to another project than its desk's, so Git and Checks beside it are about something else: said in one line,
// with a button that takes the terminal to that project's desk. A folder that is neither a project nor in git says nothing.
// VI: Terminal đã sang dự án khác với bàn của nó, nên Git và Checks bên cạnh đang nói về thứ khác: báo trong một dòng, kèm nút đưa
// VI: terminal sang bàn của dự án đó. Thư mục không phải dự án và không thuộc git thì không báo gì.
function Elsewhere({ tab, folder, onMoved }: { tab: Tab; folder?: string; onMoved: () => void }) {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const [unknown, setUnknown] = useState<{ folder: string; name?: string }>();
   const [quiet, setQuiet] = useState<string>();
   const [busy, setBusy] = useState(false);
   const known = folder ? worktreeOf(folder) : undefined;
   useEffect(() => {
      if (!folder || known) return setUnknown(undefined);
      let gone = false;
      api.repos.gitName(folder).then((name) => !gone && setUnknown({ folder, name }), () => !gone && setUnknown(undefined));
      return () => void (gone = true);
   }, [folder, known?.id, listings]);
   const name = known ? known.displayName || known.name : unknown && unknown.folder === folder ? unknown.name : undefined;
   if (!folder || !name || known?.id === tab.worktreeId || quiet === name) return null;
   const go = async () => {
      if (!known) await addRepo(folder);
      const there = known ?? worktreeOf(folder);
      if (!there) return;
      await moveTerminal(tab, there.id);
      onMoved();
   };
   return (
      <div data-elsewhere className="@container -mx-1 mt-1 flex h-9 shrink-0 items-center gap-2 rounded-lg border border-border bg-foreground/4 pr-1 pl-2.5 text-[13px]">
         <FolderOpen className="size-[14px] shrink-0 text-muted-foreground" />
         <span className="min-w-0 flex-1" title={folder}><span role="status" className="block truncate @max-md:sr-only">{say({ vi: `Terminal đang ở ${name}`, en: `This terminal is in ${name}` })}</span></span>
         <button
            type="button"
            data-to-desk
            disabled={busy}
            onClick={() => {
               setBusy(true);
               void go().catch(showProblem).finally(() => setBusy(false));
            }}
            className="h-7 min-w-0 shrink truncate rounded-md bg-foreground px-2.5 font-medium text-background hover:bg-foreground/85 disabled:opacity-60"
         >
            {known ? say({ vi: `Chuyển sang bàn ${name}`, en: `Move to ${name}’s desk` }) : say({ vi: `Thêm dự án ${name} và chuyển sang`, en: `Add ${name} and move there` })}
         </button>
         <IconButton label={say({ vi: 'Ở lại đây', en: 'Stay here' })} onClick={() => setQuiet(name)} className="size-7 shrink-0"><X /></IconButton>
      </div>
   );
}

// After the daemon ended by itself: the prompt that is back is not the one that was there. Said here too, as Windows clears the screen when
// a shell starts, so the line that the terminal itself has about it is out of sight. Gone with the first command.
// VI: Sau khi daemon tự kết thúc: dấu nhắc trở lại không phải dấu nhắc trước đó. Nói cả ở đây, vì Windows xoá màn hình khi shell mở, nên
// VI: dòng mà chính terminal ghi về việc này bị khuất. Mất đi khi chạy lệnh đầu tiên.
const ptyIdOf = (tabId: string) => useApp.getState().ptyIdByTabId[tabId];
// The size is a phone's, so the person at the computer sees why their terminal got narrow, and can end it. VI: Cỡ đang là của điện thoại, nên người ngồi ở máy tính thấy vì sao terminal hẹp lại, và kết thúc được.
function OnPhone({ lent, onTake }: { lent: Lent; onTake: () => void }) {
   const say = useSay();
   return (
      <div data-on-phone className="-mx-1 mt-1 flex min-h-9 shrink-0 items-center gap-2 rounded-lg border border-border bg-foreground/4 pr-1 pl-2.5 text-[13px]">
         <Smartphone className="size-[14px] shrink-0 text-muted-foreground" />
         <span role="status" className="min-w-0 flex-1 py-1.5">{say({ vi: `${lent.name} đang xem, nên terminal tạm rộng ${lent.cols} cột.`, en: `${lent.name} is showing this, so it is ${lent.cols} columns wide for now.` })}</span>
         <Button className="h-7 shrink-0" onClick={onTake}>{say({ vi: 'Lấy lại cỡ', en: 'Take the size back' })}</Button>
      </div>
   );
}

function Ended({ onDone }: { onDone: () => void }) {
   const say = useSay();
   return (
      <div data-ended className="-mx-1 mt-1 flex min-h-9 shrink-0 items-center gap-2 rounded-lg border border-border bg-foreground/4 pr-1 pl-2.5 text-[13px]">
         <Unplug className="size-[14px] shrink-0 text-destructive" />
         <span role="status" className="min-w-0 flex-1 py-1.5">{say({ vi: 'Phiên trước của terminal này đã dừng. Cuộn lên để xem những gì nó đã in.', en: 'This terminal’s earlier session stopped. Scroll up for what it printed.' })}</span>
         <IconButton label={say({ vi: 'Đóng', en: 'Dismiss' })} onClick={onDone} className="size-7 shrink-0"><X /></IconButton>
      </div>
   );
}

const trusted = new Set<string>();
const linesOf = (text: string) => text.replace(/\r?\n$/, '').split(/\r\n|\r|\n/);

function AskPaste({ tabId, paste, onDone, onPaste }: { tabId: string; paste?: string; onDone: () => void; onPaste: (text: string) => void }) {
   const say = useSay();
   const [quiet, setQuiet] = useState(false);
   const lines = linesOf(paste ?? '');
   const count = 1 + getters(tabId).length;
   return (
      <Dialog open={paste !== undefined} onClose={onDone} width="w-[480px]">
         <h2 className="text-[15px] font-semibold">
            {count > 1 ? say({ vi: `Dán ${lines.length} dòng vào ${count} terminal?`, en: `Paste ${lines.length} lines into ${count} terminals?` }) : say({ vi: `Dán ${lines.length} dòng vào terminal?`, en: `Paste ${lines.length} lines into the terminal?` })}
         </h2>
         <p className="text-[13px] text-muted-foreground">
            {say({ vi: 'Shell có thể chạy từng dòng ngay khi dán.', en: 'The shell may run each line as soon as it is pasted.' })}
         </p>
         <pre className="m-0 max-h-52 shrink-0 overflow-auto rounded-md border border-border bg-foreground/4 px-3 py-2 font-mono text-xs">{lines.slice(0, 200).join('\n')}{lines.length > 200 && '\n…'}</pre>
         <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={quiet} onChange={(event) => setQuiet(event.target.checked)} />
            {say({ vi: 'Không hỏi lại trong terminal này', en: 'Don’t ask again in this terminal' })}
         </label>
         <div className="flex justify-end gap-2">
            <Button autoFocus onClick={onDone}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button
               primary
               onClick={() => {
                  if (quiet) for (const id of [tabId, ...getters(tabId).map((one) => one.id)]) trusted.add(id);
                  onPaste(paste!);
                  onDone();
               }}
            >
               {say({ vi: 'Dán', en: 'Paste' })}
            </Button>
         </div>
      </Dialog>
   );
}

// Shown once the daemon knows the Claude Code or Codex session and the agent is not in a turn.
// VI: Hiện khi daemon biết phiên Claude Code hay Codex và agent không đang trong lượt.
function ContinueInChat({ tab }: { tab: Tab }) {
   const say = useSay();
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const [busy, setBusy] = useState(false);
   if (!status?.sessionId || (status.agent !== 'claude' && status.agent !== 'codex') || status.state === 'working') {
      return null;
   }
   return (
      <button
         type="button"
         data-continue-in-chat
         disabled={busy}
         onClick={() => {
            setBusy(true);
            void continueInChat(tab)
               .catch(showProblem)
               .finally(() => setBusy(false));
         }}
         className="absolute top-14 right-4 inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background/90 px-2.5 text-[13px] shadow-sm hover:bg-foreground/6 disabled:opacity-60"
      >
         <MessageSquareShare className="size-[14px]" />
         {say({ vi: 'Tiếp tục trong chat', en: 'Continue in chat' })}
      </button>
   );
}
