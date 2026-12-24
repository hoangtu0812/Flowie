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
import { MessageSquareShare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Tab } from '../ai/types';
import { api } from './api';
import { terminalSearch } from './Find';
import { Button, Dialog } from './ui';
import { continueInChat, setPtyId, showProblem, useApp, useSay } from './store';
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
         className="absolute inset-0 bg-background px-3 pt-2 pb-1 text-foreground"
         style={{ visibility: visible ? 'visible' : 'hidden' }}
      >
         <div ref={holder} className="size-full bg-background" />
         <ContinueInChat tab={tab} />
         <AskPaste tabId={tab.id} paste={paste} onDone={() => (setPaste(undefined), terminal.current?.focus())} onPaste={(text) => terminal.current?.paste(text)} />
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
