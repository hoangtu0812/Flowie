import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);

// A stand-in for Flowie that signs the first visitor in with a cookie shaped like the real one.
// VI: Server thay thế Flowie, đăng nhập lượt đầu bằng cookie có cùng thuộc tính với cookie thật.
test('a signed-in session survives quitting the app', async () => {
   const cookies = [];
   const server = createServer((request, response) => {
      if (request.url === '/flowie') {
         cookies.push(request.headers.cookie);
         response.setHeader(
            'Set-Cookie',
            'flowie_refresh=token; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax'
         );
      }
      response.setHeader('Content-Type', 'text/html');
      response.end('<title>Flowie</title>');
   });
   await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
   const profile = await mkdtemp(join(tmpdir(), 'flowie-desktop-'));

   try {
      for (let launch = 0; launch < 2; launch += 1) {
         const app = await _electron.launch({
            args: [APP, `--user-data-dir=${profile}`],
            env: {
               ...process.env,
               FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`,
            },
         });
         const page = await app.firstWindow();
         await page.waitForFunction(() => document.title === 'Flowie');
         await app.close();
      }
      assert.deepEqual(cookies, [undefined, 'flowie_refresh=token']);
   } finally {
      server.close();
      await rm(profile, { recursive: true, force: true });
   }
});
