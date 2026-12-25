// One terminal tab: xterm bound to a pty in the session daemon. It stays mounted, hidden, while other
// tabs show, as Orca's retained panes do. The agent's state is worked out in the daemon from its hooks
// and its screen (terminal-agents.ts); with a known Claude Code or Codex session the pane offers
// "Continue in chat".
// VI: Một tab terminal: xterm nối với một pty trong daemon phiên. Nó vẫn được gắn, ở trạng thái ẩn, khi tab khác
// VI: đang hiện, như các khung giữ lại của Orca. Trạng thái agent được daemon tính từ hook và màn hình
// VI: (terminal-agents.ts); khi biết phiên Claude Code hay Codex, pane có nút "Continue in chat".
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { FolderOpen, MessageSquareShare, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Tab } from '../ai/types';
import { api } from './api';
import { Landscape } from './chat/Opening';
import { terminalSearch } from './Find';
import { Button, Dialog, IconButton } from './ui';
import { moveTerminal } from './developer';
import { continueInChat, refresh, setPtyId, showProblem, useApp, useSay } from './store';
import { kebab, TERMINAL_TOKENS } from '../ai/theme-format';
import { followCursor } from './trail';

// Every screen, by pty, to route output. VI: Mọi màn hình, theo pty, để chuyển output tới đúng chỗ.
const screens = new Map<string, Terminal>();
const ended = new Set<string>();
let routed = false;

function route() {
   if (routed) return;
   routed = true;
   api.pty.onData((id, data) => {
      const screen = screens.get(id);
      if (screen) screen.write(data, () => api.pty.read(id, data.length));
      else api.pty.read(id, data.length);
   });
   api.pty.onExit((id) => {
      ended.add(id);
      screens.get(id)?.write('\r\n\x1b[2m[exited]\x1b[0m\r\n');
   });
}

// The screen's colours and font from the pane's CSS, so a custom theme's `--terminal-*` colours and fonts
// (DTD-1783) reach xterm; a colour the theme leaves out keeps xterm's own palette.
// VI: Màu và font của màn hình lấy từ CSS của pane, để màu `--terminal-*` và font của theme tự tạo (DTD-1783) tới
// VI: được xterm; màu theme bỏ trống giữ bảng màu riêng của xterm.
function colours(holder: HTMLElement) {
   const style = getComputedStyle(holder);
   const palette = Object.fromEntries(
      TERMINAL_TOKENS.map((token) => [
         token,
         style.getPropertyValue(`--terminal-${kebab(token)}`).trim() || undefined,
      ])
   );
   return {
      background: style.backgroundColor,
      foreground: style.color,
      cursor: style.color,
      cursorAccent: style.backgroundColor,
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
const MONO = "'Ioskeley Mono Term', 'Geist Mono', 'Cascadia Mono', Consolas, monospace";

// `front` is the pane that takes the keys, when several are in view. VI: `front` là pane nhận phím, khi nhiều pane cùng hiện.
export function TerminalPane({ tab, visible, front = visible }: { tab: Tab; visible: boolean; front?: boolean }) {
   const holder = useRef<HTMLDivElement>(null);
   const terminal = useRef<Terminal | null>(null);
   const [paste, setPaste] = useState<string>();
   const fit = useRef<FitAddon | null>(null);
   const dark = useApp((state) => state.dark);
   const theme = useApp((state) => state.theme);
   const developer = useApp((state) => state.developer);
   const [folder, setFolder] = useState<string>();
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
      });
      const fitting = new FitAddon();
      screen.loadAddon(fitting);
      screen.loadAddon(new WebLinksAddon((_event, url) => api.app.openLink(url)));
      const search = new SearchAddon();
      screen.loadAddon(search);
      terminalSearch.set(tab.id, search);
      // PowerShell's prompt says its folder (terminal.ts). VI: Dấu nhắc PowerShell báo thư mục của nó (terminal.ts).
      screen.parser.registerOscHandler(9, (said) => {
         if (!said.startsWith('9;')) return false;
         setFolder(said.slice(2).replace(/^"|"$/g, ''));
         return true;
      });
      const stopTrail = followCursor(screen);
      screen.open(holder.current!);
      looks(screen, holder.current!);
      terminal.current = screen;
      fit.current = fitting;

      const paneKey = `${tab.id}:main`;
      let ptyId: string | undefined;
      screen.onData((data) => ptyId && api.pty.write(ptyId, data));
      screen.onResize(({ cols, rows }) => ptyId && api.pty.resize(ptyId, cols, rows));
      screen.textarea?.addEventListener('focus', () => api.app.terminalHasKeys(true));
      screen.textarea?.addEventListener('blur', () => api.app.terminalHasKeys(false));

      // Without bracketed paste the shell runs each line as it comes, so several lines are asked about first.
      // VI: Không có bracketed paste thì shell chạy từng dòng ngay khi nhận, nên dán nhiều dòng thì hỏi trước.
      holder.current!.addEventListener('paste', (event) => {
         const text = event.clipboardData?.getData('text/plain') ?? '';
         if (screen.modes.bracketedPasteMode || trusted.has(tab.id) || linesOf(text).length < 2) return;
         event.preventDefault();
         event.stopPropagation();
         setPaste(text);
      }, true);

      fitting.fit();
      const { ptyIdByTabId, pendingStartupByTabId } = useApp.getState();
      void api.pty
         .spawn({
            ptyId: ptyIdByTabId[tab.id],
            worktreeId: tab.worktreeId,
            paneKey,
            cols: screen.cols,
            rows: screen.rows,
            command: ptyIdByTabId[tab.id] ? undefined : pendingStartupByTabId[tab.id]?.command,
            agent: tab.launchAgent,
         })
         .then(({ id, replay }) => {
            ptyId = id;
            screens.set(id, screen);
            if (replay) screen.write(replay);
            setPtyId(tab.id, id);
            api.pty.resize(id, screen.cols, screen.rows);
         }, showProblem);

      const observer = new ResizeObserver(() => {
         if (holder.current?.offsetParent) fitting.fit();
      });
      observer.observe(holder.current!);
      return () => {
         observer.disconnect();
         stopTrail();
         if (ptyId) screens.delete(ptyId);
         terminalSearch.delete(tab.id);
         screen.dispose();
      };
   }, [tab.id, link]);

   useEffect(() => {
      if (!visible) return;
      requestAnimationFrame(() => {
         fit.current?.fit();
         if (front) terminal.current?.focus();
      });
   }, [visible, front]);

   useEffect(() => {
      if (!terminal.current || !holder.current) return;
      looks(terminal.current, holder.current);
      fit.current?.fit();
   }, [dark, theme, developer]);

   return (
      <div
         data-pane={tab.id}
         className="absolute inset-0 flex flex-col bg-background px-3 pt-2 pb-1 text-foreground"
         style={{ visibility: visible ? 'visible' : 'hidden' }}
      >
         <div ref={holder} className="min-h-0 w-full flex-1 bg-background" />
         {/* Over the screen, faint, as xterm paints its own background. VI: Phủ nhạt lên màn hình, vì xterm tự tô nền. */}
         {developer && <Landscape visible={visible} className="bottom-0 opacity-30 [--clear:0px_0px_at_0_0]!" />}
         {developer && <Elsewhere tab={tab} visible={visible} said={folder} onMoved={() => terminal.current?.focus()} />}
         <ContinueInChat tab={tab} />
         <AskPaste tabId={tab.id} paste={paste} onDone={() => (setPaste(undefined), terminal.current?.focus())} onPaste={(text) => terminal.current?.paste(text)} />
      </div>
   );
}

const plain = (path: string) => `${path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()}/`;
// The worktree a folder is in: the deepest one that holds it. VI: Worktree chứa một thư mục: cái nằm sâu nhất chứa nó.
const worktreeOf = (folder: string) =>
   useApp.getState().listings
      .flatMap(({ worktrees }) => worktrees)
      .filter(({ path }) => plain(folder).startsWith(plain(path)))
      .sort((a, b) => b.path.length - a.path.length)[0];
const POLL_MS = 2000;

// The terminal went to another project than its desk's, so Git and Checks beside it are about something else: said in one line,
// with a button that takes the terminal to that project's desk. A folder that is neither a project nor in git says nothing.
// VI: Terminal đã sang dự án khác với bàn của nó, nên Git và Checks bên cạnh đang nói về thứ khác: báo trong một dòng, kèm nút đưa
// VI: terminal sang bàn của dự án đó. Thư mục không phải dự án và không thuộc git thì không báo gì.
function Elsewhere({ tab, visible, said, onMoved }: { tab: Tab; visible: boolean; said?: string; onMoved: () => void }) {
   const say = useSay();
   const ptyId = useApp((state) => state.ptyIdByTabId[tab.id]);
   const listings = useApp((state) => state.listings);
   const [asked, setAsked] = useState<string>();
   const [unknown, setUnknown] = useState<{ folder: string; name?: string }>();
   const [quiet, setQuiet] = useState<string>();
   const [busy, setBusy] = useState(false);
   const ours = !tab.worktreeId.startsWith('bot::');
   useEffect(() => {
      // Only where the system can tell; on Windows the prompt has said it. VI: Chỉ ở nơi hệ thống cho biết; trên Windows dấu nhắc đã báo.
      if (!visible || !ours || !ptyId || navigator.userAgent.includes('Windows')) return;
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
   }, [visible, ours, ptyId]);
   const folder = ours ? (said ?? asked) : undefined;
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
      if (!known) await api.repos.add(folder).then(refresh);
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

const trusted = new Set<string>();
const linesOf = (text: string) => text.replace(/\r?\n$/, '').split(/\r\n|\r|\n/);

function AskPaste({ tabId, paste, onDone, onPaste }: { tabId: string; paste?: string; onDone: () => void; onPaste: (text: string) => void }) {
   const say = useSay();
   const [quiet, setQuiet] = useState(false);
   const lines = linesOf(paste ?? '');
   return (
      <Dialog open={paste !== undefined} onClose={onDone} width="w-[480px]">
         <h2 className="text-[15px] font-semibold">
            {say({ vi: `Dán ${lines.length} dòng vào terminal?`, en: `Paste ${lines.length} lines into the terminal?` })}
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
            <Button onClick={onDone}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button
               primary
               onClick={() => {
                  if (quiet) trusted.add(tabId);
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
         className="absolute top-2 right-4 inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background/90 px-2.5 text-[13px] shadow-sm hover:bg-foreground/6 disabled:opacity-60"
      >
         <MessageSquareShare className="size-[14px]" />
         {say({ vi: 'Tiếp tục trong chat', en: 'Continue in chat' })}
      </button>
   );
}

// What the agent is doing, from its title without the spinner. VI: Agent đang làm gì, từ tiêu đề bỏ dấu xoay.
export const cleanTitle = (title: string) => title.replace(/^[◐◑◒◓✳⠀-⣿]\s*/, '').trim();
