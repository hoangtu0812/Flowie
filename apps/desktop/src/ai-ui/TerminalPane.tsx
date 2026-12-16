// One terminal tab: xterm bound to a pty in the main process. It stays mounted, hidden, while other
// tabs show, as Orca's retained panes do, so a program keeps running and its state stays known. The
// agent's state comes from what the program says about itself: OSC 7501 (Claude Code and Codex) or,
// failing that, its title (a spinner while working, ✳ when it is the person's turn).
// VI: Một tab terminal: xterm nối với một pty ở tiến trình chính. Nó vẫn được gắn, ở trạng thái ẩn, khi tab
// VI: khác đang hiện, như các khung giữ lại của Orca, nên chương trình vẫn chạy và vẫn biết trạng thái. Trạng
// VI: thái agent lấy từ điều chương trình tự báo: OSC 7501 (Claude Code và Codex), không có thì từ tiêu đề
// VI: (đang xoay khi làm, ✳ khi đến lượt người dùng).
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { useEffect, useRef } from 'react';
import type { AgentState, Tab } from '../ai/types';
import { api } from './api';
import { setAgentStatus, setPtyId, showProblem, useApp } from './store';

const SUPPORTED = '?:states=blocked,working,error,done,idle:kinds=permission,question,auth';
const ORDER: AgentState[] = ['blocked', 'working', 'failed', 'done', 'idle'];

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

function colours(holder: HTMLElement) {
   const style = getComputedStyle(holder);
   return {
      background: style.backgroundColor,
      foreground: style.color,
      cursor: style.color,
      cursorAccent: style.backgroundColor,
      selectionBackground: 'rgba(127,127,127,0.35)',
   };
}

export function TerminalPane({ tab, visible }: { tab: Tab; visible: boolean }) {
   const holder = useRef<HTMLDivElement>(null);
   const terminal = useRef<Terminal | null>(null);
   const fit = useRef<FitAddon | null>(null);
   const dark = useApp((state) => state.dark);

   useEffect(() => {
      route();
      const screen = new Terminal({
         fontFamily: "'Geist Mono', 'Cascadia Mono', Consolas, monospace",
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
      screen.options.theme = colours(holder.current!);
      terminal.current = screen;
      fit.current = fitting;

      const paneKey = `${tab.id}:main`;
      const records = new Map<string, AgentState>();
      let titled: AgentState | undefined;
      let lastTitle = '';
      // The program's own one-line message (OSC 7501 `msg`), e.g. "approve Write: notes.md".
      // VI: Dòng mô tả của chính chương trình (`msg` của OSC 7501), ví dụ "approve Write: notes.md".
      let message = '';
      let ptyId: string | undefined;
      const report = () => {
         const states = [...records.values()];
         let state = ORDER.find((one) => states.includes(one)) ?? titled;
         if (!state && !tab.launchAgent) return;
         state ??= 'idle';
         setAgentStatus({
            paneKey,
            tabId: tab.id,
            worktreeId: tab.worktreeId,
            agent: tab.launchAgent,
            state,
            title: cleanTitle(lastTitle),
            detail: message || undefined,
            stateStartedAt: Date.now(),
            updatedAt: Date.now(),
         });
      };
      screen.parser.registerOscHandler(7501, (text) => {
         if (text === '?' && ptyId) api.pty.write(ptyId, `\x1b]7501;${SUPPORTED}\x1b\\`);
         else {
            const fields = Object.fromEntries(
               text.split(':').map((pair) => pair.split(/=(.*)/s).map((part) => part.trim()))
            );
            const id = fields.id ?? '';
            if (fields.msg !== undefined) message = decodeMessage(fields.msg);
            if (fields.state === 'clear') {
               records.clear();
               message = '';
            }
            if (fields.state && fields.state !== 'clear')
               records.set(id, fields.state === 'error' ? 'failed' : (fields.state as AgentState));
         }
         report();
         return true;
      });
      screen.onTitleChange((title) => {
         lastTitle = title;
         if (/^[◐◑◒◓⠀-⣿]/.test(title)) titled = 'working';
         else if (title.startsWith('✳')) titled = titled === 'working' ? 'done' : 'idle';
         report();
      });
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
         })
         .then(({ id, replay }) => {
            ptyId = id;
            screens.set(id, screen);
            if (replay) screen.write(replay);
            setPtyId(tab.id, id);
            api.pty.resize(id, screen.cols, screen.rows);
            if (tab.launchAgent) report();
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
   }, [tab.id]);

   useEffect(() => {
      if (!visible) return;
      requestAnimationFrame(() => {
         fit.current?.fit();
         terminal.current?.focus();
      });
   }, [visible]);

   useEffect(() => {
      if (terminal.current && holder.current)
         terminal.current.options.theme = colours(holder.current);
   }, [dark]);

   return (
      <div
         className="absolute inset-0 bg-background px-3 pt-2 pb-1 text-foreground"
         style={{ visibility: visible ? 'visible' : 'hidden' }}
      >
         <div ref={holder} className="size-full bg-background" />
      </div>
   );
}

// What the agent is doing, from its title without the spinner. VI: Agent đang làm gì, từ tiêu đề bỏ dấu xoay.
// OSC 7501 sends `msg` as base64 of UTF-8 text; anything that does not decode, or carries control
// characters, is dropped, as Orca's parser does.
// VI: OSC 7501 gửi `msg` dạng base64 của chữ UTF-8; phần không giải mã được, hay có ký tự điều khiển, bị bỏ,
// VI: như bộ đọc của Orca.
export function decodeMessage(encoded: string) {
   try {
      const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return /[\u0000-\u001f\u007f-\u009f]/.test(text) ? '' : text.slice(0, 200);
   } catch {
      return '';
   }
}

export const cleanTitle = (title: string) => title.replace(/^[◐◑◒◓✳⠀-⣿]\s*/, '').trim();
