import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { ipcRenderer } from 'electron';
import { overall, prompt, report, SUPPORTED, type Status } from './status';

const windows = navigator.platform.startsWith('Win');
const QUIET = 400;

// Windows drops sequences it does not know from what is typed, but lets single keys through, written
// as ESC [ key ; scan code ; character ; down ; modifiers ; times _
// VI: Windows bỏ các chuỗi lạ trong phần gõ vào, nhưng cho từng phím đi qua nếu viết theo dạng trên.
const asTyped = (text: string) =>
   windows ? [...text].map((key) => `\x1b[0;0;${key.charCodeAt(0)};1;0;1_`).join('') : text;

export type Screen = ReturnType<typeof createScreen>;

// The screen of one workspace's terminal. It stays in the page, hidden, while something else is shown,
// so the program goes on and its state is still known.
// VI: Màn hình terminal của một workspace. Nó vẫn nằm trong trang, ở trạng thái ẩn, khi đang xem thứ
// VI: khác, nên chương trình vẫn chạy và app vẫn biết trạng thái của nó.
export function createScreen(path: string, changed: () => void) {
   const holder = document.createElement('div');
   document.querySelector('#screens')!.append(holder);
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

   const records = new Map<string, Status>();
   const screen = {
      path,
      holder,
      running: false,
      status: undefined as Status | undefined,
      size: () => ({ cols: terminal.cols, rows: terminal.rows }),
      focus: () => terminal.focus(),
      fit: () => fit.fit(),
      write: (text: string) =>
         terminal.write(text, () => ipcRenderer.send('read', path, text.length)),
      // Typed once the shell is ready for it, and never sent: that is up to the person.
      // VI: Gõ sẵn khi shell đã sẵn sàng, và không bao giờ tự gửi: việc đó là của người dùng.
      suggest(command: string) {
         let timer: number;
         const { dispose } = terminal.onWriteParsed(() => {
            clearTimeout(timer);
            timer = window.setTimeout(() => {
               dispose();
               ipcRenderer.send('input', path, command);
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
         update();
         terminal.options.disableStdin = true;
         const text = document.documentElement.lang === 'en' ? 'Stopped' : 'Đã dừng';
         terminal.write(`\r\n\x1b[0;2m[${text}]\x1b[0m\x1b[?25l`);
      },
      dispose() {
         terminal.dispose();
         holder.remove();
      },
   };

   const update = () => {
      const status = overall(records);
      if (status === screen.status) return;
      screen.status = status;
      ipcRenderer.send('status', path, status);
      changed();
   };
   terminal.parser.registerOscHandler(7501, (text) => {
      if (text === '?') {
         ipcRenderer.send('input', path, asTyped(`\x1b]7501;${SUPPORTED}\x1b\\`));
      } else report(records, text);
      update();
      return true;
   });
   terminal.parser.registerOscHandler(133, (text) => {
      if (text.startsWith('A')) prompt(records);
      update();
      return true;
   });

   terminal.onData((text) => ipcRenderer.send('input', path, text));
   terminal.onResize((size) => ipcRenderer.send('size', path, size));
   const keys = (value: boolean) => () => ipcRenderer.send('terminal-has-keys', value);
   terminal.textarea!.addEventListener('focus', keys(true));
   terminal.textarea!.addEventListener('blur', keys(false));
   terminal.attachCustomKeyEventHandler((event) => {
      const { type, key, shiftKey, ctrlKey, altKey } = event;
      // A new line in the request; on its own, Enter sends it.
      // VI: Xuống dòng trong lời yêu cầu; chỉ Enter thì gửi đi.
      if (key === 'Enter' && shiftKey) {
         if (type === 'keydown') ipcRenderer.send('input', path, '\x1b\r');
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
