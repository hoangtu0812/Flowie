// One terminal tab: xterm bound to a pty in the session daemon. It stays mounted, hidden, while other
// tabs show, as Orca's retained panes do. The agent's state is worked out in the daemon from its hooks
// and its screen (terminal-agents.ts); with a known Claude Code or Codex session the pane offers
// "Continue in chat".
// VI: Một tab terminal: xterm nối với một pty trong daemon phiên. Nó vẫn được gắn, ở trạng thái ẩn, khi tab khác
// VI: đang hiện, như các khung giữ lại của Orca. Trạng thái agent được daemon tính từ hook và màn hình
// VI: (terminal-agents.ts); khi biết phiên Claude Code hay Codex, pane có nút "Continue in chat".
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { MessageSquareShare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Tab } from '../ai/types';
import { api } from './api';
import { continueInChat, setPtyId, showProblem, useApp, useSay } from './store';
import { kebab, TERMINAL_TOKENS } from '../ai/theme-format';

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
const MONO = "'Geist Mono', 'Cascadia Mono', Consolas, monospace";

export function TerminalPane({ tab, visible }: { tab: Tab; visible: boolean }) {
   const holder = useRef<HTMLDivElement>(null);
   const terminal = useRef<Terminal | null>(null);
   const fit = useRef<FitAddon | null>(null);
   const dark = useApp((state) => state.dark);
   const theme = useApp((state) => state.theme);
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
         if (ptyId) screens.delete(ptyId);
         screen.dispose();
      };
   }, [tab.id, link]);

   useEffect(() => {
      if (!visible) return;
      requestAnimationFrame(() => {
         fit.current?.fit();
         terminal.current?.focus();
      });
   }, [visible]);

   useEffect(() => {
      if (!terminal.current || !holder.current) return;
      looks(terminal.current, holder.current);
      fit.current?.fit();
   }, [dark, theme]);

   return (
      <div
         className="absolute inset-0 bg-background px-3 pt-2 pb-1 text-foreground"
         style={{ visibility: visible ? 'visible' : 'hidden' }}
      >
         <div ref={holder} className="size-full bg-background" />
         <ContinueInChat tab={tab} />
      </div>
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
         className="absolute top-2 right-4 inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background/90 px-2.5 text-[12.5px] shadow-sm hover:bg-foreground/6 disabled:opacity-60"
      >
         <MessageSquareShare className="size-[14px]" />
         {say({ vi: 'Tiếp tục trong chat', en: 'Continue in chat' })}
      </button>
   );
}

// What the agent is doing, from its title without the spinner. VI: Agent đang làm gì, từ tiêu đề bỏ dấu xoay.
export const cleanTitle = (title: string) => title.replace(/^[◐◑◒◓✳⠀-⣿]\s*/, '').trim();
