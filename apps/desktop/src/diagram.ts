// Draws the Mermaid diagrams of the chats in a page of their own, never on screen: opened at the first diagram and closed
// after a quiet minute. The library is large and a diagram can keep it busy, so neither may slow the chat, and what an
// agent wrote never runs next to the chats.
// VI: Vẽ sơ đồ Mermaid của các chat trong một trang riêng, không bao giờ hiện ra: mở khi gặp sơ đồ đầu tiên và đóng sau một
// VI: phút không dùng. Thư viện lớn và một sơ đồ có thể làm nó bận lâu, nên không được làm chậm chat, và thứ agent viết
// VI: không bao giờ chạy cạnh các chat.
import { session, WebContentsView } from 'electron';
import { join } from 'node:path';
import { DIAGRAM_COLOURS, type Diagram, type DiagramLook } from './ai/types';

const MOST_SOURCE = 50_000;
const SLOW = 10_000;
const QUIET = 60_000;

let page: { view: WebContentsView; ready: Promise<void> } | undefined;
let quiet: NodeJS.Timeout | undefined;
let last: Promise<unknown> = Promise.resolve();

function open() {
   if (page) return page;
   const view = new WebContentsView({
      webPreferences: { session: session.fromPartition('diagram'), backgroundThrottling: false },
   });
   view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
   view.webContents.on('will-frame-navigate', (event) => event.preventDefault());
   page = { view, ready: view.webContents.loadFile(join(__dirname, '../diagram.html')) };
   return page;
}

function close() {
   const contents = page?.view.webContents;
   page = undefined;
   if (!contents || contents.isDestroyed()) return;
   // A page stuck in a diagram does not answer a close. VI: Trang kẹt trong một sơ đồ sẽ không phản hồi lệnh đóng.
   contents.forcefullyCrashRenderer();
   contents.close();
}

async function draw(code: string, look: DiagramLook): Promise<Diagram | undefined> {
   clearTimeout(quiet);
   let slow: NodeJS.Timeout | undefined;
   try {
      return await Promise.race([
         (async () => {
            const { view, ready } = open();
            await ready;
            return view.webContents.executeJavaScript(`draw(${JSON.stringify(code)}, ${JSON.stringify(look)})`);
         })(),
         new Promise<never>((_resolve, reject) => {
            slow = setTimeout(() => reject(new Error('The diagram took too long.')), SLOW);
         }),
      ]);
   } catch {
      close();
      return undefined;
   } finally {
      clearTimeout(slow);
      quiet = setTimeout(close, QUIET);
   }
}

// One at a time, since Mermaid keeps one configuration for the page. Undefined means the chat shows the source.
// VI: Lần lượt từng cái, vì Mermaid giữ một cấu hình cho cả trang. Undefined nghĩa là chat hiện mã nguồn.
export function drawDiagram(code: unknown, look: unknown): Promise<Diagram | undefined> {
   const given = (look ?? {}) as Record<string, unknown>;
   if (typeof code !== 'string' || code.length > MOST_SOURCE || !DIAGRAM_COLOURS.every((name) => /^#[0-9a-f]{6}$/.test(String(given[name])))) return Promise.resolve(undefined);
   const drawing = last.then(() => draw(code, given as DiagramLook));
   last = drawing;
   return drawing;
}
