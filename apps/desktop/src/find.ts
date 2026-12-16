import { join } from 'node:path';
import { BrowserWindow, WebContentsView, type BaseWindow, type WebContents } from 'electron';
import { TITLE_BAR } from './workspace';

const WIDTH = 360;
const HEIGHT = 44;

const bars = new Map<WebContents, WebContentsView>();

// Browsers draw this bar themselves; Electron only does the searching.
// VI: Trình duyệt tự vẽ thanh này; Electron chỉ lo phần tìm.
export function openFindBar(window: BaseWindow, page: WebContents) {
   const bar = bars.get(page) ?? createFindBar(window, page);
   bar.setVisible(true);
   bar.webContents.focus();
   bar.webContents.send('open');
}

function createFindBar(window: BaseWindow, page: WebContents) {
   const bar = new WebContentsView({
      webPreferences: { preload: join(__dirname, 'find-bar.js') },
   });
   const contents = bar.webContents;
   bars.set(page, bar);

   const place = () => {
      const [width] = window.getContentSize();
      // The main window's page starts below its own title bar. VI: Trang của cửa sổ chính bắt đầu dưới thanh tiêu đề riêng.
      const top = window instanceof BrowserWindow ? 0 : TITLE_BAR;
      bar.setBounds({ x: Math.max(0, width - WIDTH - 16), y: top + 8, width: WIDTH, height: HEIGHT });
   };
   const close = () => {
      if (!bar.getVisible()) return;
      page.stopFindInPage('keepSelection');
      bar.setVisible(false);
      page.focus();
   };
   contents.ipc.on('find', (_event, text: string, forward: boolean, again: boolean) => {
      if (text) page.findInPage(text, { forward, findNext: !again });
      else page.stopFindInPage('clearSelection');
   });
   contents.ipc.on('close', close);
   page.on('found-in-page', (_event, { activeMatchOrdinal, matches, finalUpdate }) => {
      if (finalUpdate) contents.send('found', activeMatchOrdinal, matches);
   });
   page.on('did-navigate', close);
   page.once('destroyed', () => {
      bars.delete(page);
      contents.close();
   });

   bar.setBorderRadius(10);
   window.contentView.addChildView(bar);
   place();
   window.on('resize', place);
   contents.loadFile(join(__dirname, '../find.html')).catch((error) => console.error(error));
   return bar;
}
