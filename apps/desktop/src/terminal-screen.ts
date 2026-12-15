import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { ipcRenderer } from 'electron';
import { fromTitle, overall, prompt, report, SUPPORTED, type Status } from './status';

const windows = navigator.platform.startsWith('Win');
const QUIET = 400;

export type Screen = ReturnType<typeof createScreen>;

// The screen of one terminal. It stays in the page, hidden, while something else is shown, so the
// program goes on and its state is still known.
// VI: Màn hình của một terminal. Nó vẫn nằm trong trang, ở trạng thái ẩn, khi đang xem thứ khác, nên
// VI: chương trình vẫn chạy và app vẫn biết trạng thái của nó.
export function createScreen(id: string, holder: HTMLElement, changed: () => void) {
   const open = (_event: MouseEvent, url: string) => ipcRenderer.send('link', url);
   const name = (_event: MouseEvent, url: string) => (holder.title = url);
   const unname = () => (holder.title = '');
   const terminal = new Terminal({
      fontFamily: 'Menlo, Consolas, monospace',
      fontSize: 12,
      scrollback: 5000,
      // Programs pick colours for a dark screen; this keeps them readable on every theme of Flowie.
      // VI: Chương trình thường chọn màu cho nền tối; dòng này giữ cho chữ đọc được ở mọi theme của Flowie.
      minimumContrastRatio: 4.5,
      linkHandler: { activate: open, hover: name, leave: unname },
   });
   const fit = new FitAddon();
   terminal.loadAddon(fit);
   terminal.loadAddon(new WebLinksAddon(open, { hover: name, leave: unname }));
   terminal.open(holder);

   const records: Parameters<typeof overall>[0] = new Map();
   let titled: Status | undefined;
   const screen = {
      id,
      holder,
      running: false,
      status: undefined as Status | undefined,
      size: () => ({ cols: terminal.cols, rows: terminal.rows }),
      focus: () => terminal.focus(),
      fit: () => {
         if (holder.offsetParent) fit.fit();
      },
      // As the person would paste it: never sent, and a program is told that it was pasted.
      // VI: Như khi người dùng tự dán: không bao giờ tự gửi, và chương trình được báo là chữ dán.
      paste: (text: string) => terminal.paste(text),
      write: (text: string) =>
         terminal.write(text, () => ipcRenderer.send('read', id, text.length)),
      // Typed once the shell is ready for it, and never sent: that is up to the person.
      // VI: Gõ sẵn khi shell đã sẵn sàng, và không bao giờ tự gửi: việc đó là của người dùng.
      suggest(command: string) {
         let timer: number;
         const { dispose } = terminal.onWriteParsed(() => {
            clearTimeout(timer);
            timer = window.setTimeout(() => {
               dispose();
               ipcRenderer.send('input', id, command);
            }, QUIET);
         });
      },
      setColors() {
         const { color, backgroundColor, outlineColor } = getComputedStyle(holder);
         terminal.options.theme = {
            foreground: color,
            background: backgroundColor,
            cursor: color,
            cursorAccent: backgroundColor,
            selectionBackground: outlineColor,
         };
      },
      end() {
         screen.running = false;
         records.clear();
         titled = undefined;
         update();
         terminal.options.disableStdin = true;
         const text = document.documentElement.lang === 'en' ? 'Stopped' : 'Đã dừng';
         terminal.write(`\r\n\x1b[0;2m[${text}]\x1b[0m\x1b[?25l`);
         changed();
      },
      dispose() {
         resized.disconnect();
         terminal.dispose();
      },
   };

   const resized = new ResizeObserver(() => screen.fit());
   resized.observe(holder);

   const update = () => {
      const status = overall(records) ?? titled;
      if (status === screen.status) return;
      screen.status = status;
      ipcRenderer.send('status', id, status);
      changed();
   };
   terminal.parser.registerOscHandler(7501, (text) => {
      if (text === '?') ipcRenderer.send('input', id, `\x1b]7501;${SUPPORTED}\x1b\\`);
      else report(records, text);
      update();
      return true;
   });
   terminal.onTitleChange((title) => {
      titled = fromTitle(title, titled);
      update();
   });
   terminal.parser.registerOscHandler(133, (text) => {
      if (text.startsWith('A')) prompt(records);
      update();
      return true;
   });

   terminal.onData((text) => ipcRenderer.send('input', id, text));
   terminal.onResize((size) => ipcRenderer.send('size', id, size));
   const keys = (value: boolean) => () => ipcRenderer.send('terminal-has-keys', value);
   terminal.textarea!.addEventListener('focus', keys(true));
   terminal.textarea!.addEventListener('blur', keys(false));
   terminal.attachCustomKeyEventHandler((event) => {
      const { type, key, shiftKey, ctrlKey, altKey } = event;
      // A new line in the request; on its own, Enter sends it.
      // VI: Xuống dòng trong lời yêu cầu; chỉ Enter thì gửi đi.
      if (key === 'Enter' && shiftKey) {
         if (type === 'keydown') ipcRenderer.send('input', id, '\x1b\r');
         event.preventDefault();
         return false;
      }
      // As in Windows Terminal: Ctrl+C copies what is selected, and stops the program otherwise.
      // VI: Như Windows Terminal: Ctrl+C sao chép phần đang chọn, không chọn gì thì dừng chương trình.
      if (windows && ctrlKey && !shiftKey && !altKey && type === 'keydown') {
         if (key === 'v') return false;
         if (key === 'c' && terminal.hasSelection()) {
            setTimeout(() => terminal.clearSelection());
            return false;
         }
      }
      return true;
   });
   screen.setColors();
   return screen;
}
