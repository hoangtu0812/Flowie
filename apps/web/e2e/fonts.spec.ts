import { expect, test } from '@playwright/test';

/**
 * The fonts are the server's own, and a file is fetched only when the page shows its letters (DTD-2447).
 * VI: Font nằm ngay trên server, và mỗi file chỉ được tải khi trang có chữ của nó (DTD-2447).
 */
test('the page loads Geist from its own server and Vietnamese only when shown', async ({
   page,
   baseURL,
}) => {
   const files: string[] = [];
   page.on('request', (request) => {
      if (request.resourceType() === 'font' || /\.woff2?(\?|$)/.test(request.url()))
         files.push(request.url());
   });
   await page.goto('/auth/login');
   await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(2);
   await page.evaluate(() => document.fonts.ready);
   expect(files.filter((url) => url.includes('vietnamese'))).toEqual([]);

   await page.evaluate(() => {
      for (const name of ['sans', 'mono']) {
         const line = document.createElement('p');
         line.style.fontFamily = `var(--font-geist-${name})`;
         line.textContent = 'Tiếng Việt: ậ ữ ỗ';
         document.body.append(line);
      }
   });
   for (const name of ['geist-vietnamese', 'geist-mono-vietnamese'])
      await expect.poll(() => files.filter((url) => url.includes(name)).length).toBe(1);
   await page.evaluate(() => document.fonts.ready);
   // The "... Fallback" faces are the computer's own Arial, which a Linux test machine lacks.
   // VI: Các font "... Fallback" là Arial có sẵn trên máy, thứ mà máy thử Linux không có.
   expect(
      await page.evaluate(() =>
         [...document.fonts]
            .filter((font) => font.status === 'error' && !font.family.includes('Fallback'))
            .map((font) => font.family)
      )
   ).toEqual([]);
   // The preloaded Latin file is the only one: the package's copy of it stays unused.
   // VI: Chỉ dùng file Latin đã preload: bản sao của nó trong gói không được tải.
   expect(files.filter((url) => url.includes('-latin-wght'))).toEqual([]);
   expect(files.filter((url) => !url.startsWith(baseURL!))).toEqual([]);
});
