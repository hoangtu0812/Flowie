import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// The path avoids this folder's own alias for '@playwright/test'.
// VI: Đường dẫn này tránh alias '@playwright/test' của chính thư mục này.
import {
   _electron,
   test as browserTest,
   type ElectronApplication,
} from '../node_modules/@playwright/test';

export * from '../node_modules/@playwright/test';

const APP = join(__dirname, '..');

// The file Electron saves, in the form the tests read a browser's download.
// VI: File mà Electron lưu, dưới dạng các test đọc một lượt tải của trình duyệt.
async function download(app: ElectronApplication, folder: string) {
   const { name, path, state } = await app.evaluate(
      ({ session }, folder) =>
         new Promise<{ name: string; path: string; state: string }>((resolve) =>
            session.defaultSession.once('will-download', (_event, item) => {
               const name = item.getFilename();
               const path = `${folder}/${name}`;
               item.setSavePath(path);
               item.once('done', (_done, state) => resolve({ name, path, state }));
            })
         ),
      folder
   );
   if (state !== 'completed') throw new Error(`download ${state}`);
   return { suggestedFilename: () => name, createReadStream: async () => createReadStream(path) };
}

// Each test gets a new copy of the app with empty data, as a browser gives it a new context.
// VI: Mỗi test có một bản app mới với dữ liệu trống, như trình duyệt cho nó một context mới.
export const test = browserTest.extend({
   context: async ({ baseURL }, use) => {
      const profile = await mkdtemp(join(tmpdir(), 'flowie-e2e-'));
      const app = await _electron.launch({
         args: [APP, `--user-data-dir=${profile}`],
         env: { ...process.env, FLOWIE_DESKTOP_URL: baseURL },
      });
      const page = await app.firstWindow();
      await page.waitForURL(/\/auth\/login/);
      // A native question would wait for a person. Leaving is what browsers do in these tests.
      // VI: Hộp thoại gốc sẽ chờ người bấm. Rời trang là điều trình duyệt làm trong các test này.
      await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 0));
      await page.setViewportSize({ width: 1280, height: 800 });

      // Playwright gives a browser context these; for Electron they are filled in here.
      // VI: Playwright có sẵn những phần này cho context của trình duyệt; với Electron phải tự thêm.
      const context = app.context();
      Object.assign((context as unknown as { _options: object })._options, { baseURL });
      const full = (url: string) => new URL(url, baseURL).href;
      const goto = page.goto.bind(page);
      page.goto = (url, options) => goto(full(url), options);
      const get = context.request.get.bind(context.request);
      context.request.get = (url, options) => get(full(url), options);
      context.newPage = async () => {
         browserTest.skip(true, 'Electron opens a window only when a page asks for one');
         throw new Error('unreachable');
      };
      const waitForEvent = page.waitForEvent.bind(page) as (...args: unknown[]) => Promise<unknown>;
      page.waitForEvent = ((event: string, ...rest: unknown[]) =>
         event === 'download' ? download(app, profile) : waitForEvent(event, ...rest)) as never;

      await use(context);
      await app.close();
      await rm(profile, { recursive: true, force: true });
   },
   page: async ({ context }, use) => use(context.pages()[0]),
});
