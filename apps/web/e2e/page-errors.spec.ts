import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pageErrors } from './page-errors';

// Only WebKit reports these as page errors. The same server is another origin under its other name, and it never allows
// one. VI: Chỉ WebKit báo loại này thành page error. Cùng máy chủ đó, gọi bằng tên khác là một origin khác, và nó không
// VI: bao giờ cho phép origin nào.
test('requests of a page being left are no page errors, a real CORS failure is', async ({
   page,
   browserName,
}) => {
   test.skip(browserName !== 'webkit');
   const server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html');
      setTimeout(() => response.end('<p>ready</p>'), request.url === '/next' ? 500 : 0);
   });
   await new Promise<void>((ready) => server.listen(0, ready));
   const { port } = server.address() as AddressInfo;
   try {
      const every: string[] = [];
      page.on('pageerror', (error) => every.push(error.message));
      const errors = pageErrors(page);
      await page.goto(`http://localhost:${port}/`);
      await page.evaluate(() => {
         setInterval(() => {
            history.replaceState(null, '', '/moved');
            fetch('/data').catch(() => {});
         }, 20);
      });
      await page.goto(`http://localhost:${port}/next`);
      expect(every.length).toBeGreaterThan(0);
      expect(errors).toEqual([]);

      await page.evaluate((url) => fetch(url).catch(() => {}), `http://127.0.0.1:${port}/data`);
      await expect.poll(() => errors).toHaveLength(1);
      expect(errors[0]).toContain('/data due to access control checks.');
   } finally {
      server.closeAllConnections();
      server.close();
   }
});
