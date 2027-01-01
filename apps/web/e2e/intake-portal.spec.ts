import {
   expect,
   test,
   type Browser,
   type BrowserContext,
   type Locator,
   type Page,
} from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   workspace_id: string;
   email: string;
   password: string;
   intakeSenderEmail: string;
   intakeColleagueEmail: string;
   intakePortalId: string;
   intakeToken: string;
};
const api = 'http://localhost:4000/api/v1';
const portal = `/intake/${fixture.intakePortalId}`;
const PNG =
   'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM3sAAAAASUVORK5CYII=';
const contexts: BrowserContext[] = [];

/** Signs in from the share link and lands in the portal. VI: Đăng nhập từ link chia sẻ và vào thẳng cổng. */
async function join(browser: Browser, email: string): Promise<Page> {
   const context = await browser.newContext();
   contexts.push(context);
   const page = await context.newPage();
   await page.goto(`/intake/join/${fixture.intakeToken}`);
   await expect(page).toHaveURL(/\/auth\/login\?next=/);
   await page.getByLabel('Email', { exact: true }).fill(email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   // The first visit opens the description. VI: Lần vào đầu tiên mở phần mô tả.
   await expect(page).toHaveURL(new RegExp(`${portal}(/overview)?$`));
   await expect(page.getByRole('heading', { name: 'Regression portal' })).toBeVisible();
   return page;
}

type Paste = { html?: string; text?: string; files?: { name: string; type: string }[] };
async function paste(field: Locator, content: Paste) {
   await field.evaluate(
      (element, { content, png }) => {
         const data = new DataTransfer();
         if (content.html) data.setData('text/html', content.html);
         if (content.text) data.setData('text/plain', content.text);
         const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
         for (const file of content.files ?? [])
            data.items.add(new File([bytes], file.name, { type: file.type }));
         // Firefox ignores clipboardData in the ClipboardEvent constructor, so it is set on the instance.
         // VI: Firefox bỏ qua clipboardData trong constructor ClipboardEvent nên phải gán trên đối tượng.
         const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
         Object.defineProperty(event, 'clipboardData', { value: data });
         element.dispatchEvent(event);
      },
      { content, png: PNG }
   );
}

const editor = (page: Page) => page.getByRole('textbox', { name: 'Nội dung yêu cầu' });
const sendButton = (page: Page) => page.getByRole('button', { name: 'Gửi', exact: true });
async function openForm(page: Page) {
   await page.goto(`${portal}/new`);
   await expect(editor(page)).toBeVisible();
}
/** The code of the request the page moved to after sending. VI: Mã của yêu cầu mà trang chuyển tới sau khi gửi. */
async function sentNumber(page: Page) {
   await expect(page).toHaveURL(/\/mine\/\d+\?sent=1$/);
   return Number(/\/mine\/(\d+)/.exec(page.url())![1]);
}

test.afterEach(async () => {
   // A request may still be in flight when a test ends; left alone it fails the whole run.
   // VI: Có thể còn yêu cầu đang chạy khi test kết thúc; để nguyên thì nó làm hỏng cả lượt chạy.
   for (const page of contexts.flatMap((context) => context.pages()))
      await page.unrouteAll({ behavior: 'ignoreErrors' });
   await Promise.all(contexts.splice(0).map((context) => context.close()));
});

/** The team's page, signed in as the owner. VI: Trang của team, đăng nhập bằng tài khoản owner. */
async function openTeam(browser: Browser) {
   const context = await browser.newContext();
   contexts.push(context);
   const team = await context.newPage();
   await team.goto('/auth/login');
   await team.getByLabel('Email', { exact: true }).fill(fixture.email);
   await team.getByLabel('Password', { exact: true }).fill(fixture.password);
   await team.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(team).toHaveURL(new RegExp(`/${fixture.slug}/`));
   return team;
}

test('a lead writes the portal description with pictures and people read it on its own tab', async ({
   browser,
}) => {
   test.slow();
   const team = await openTeam(browser);
   await team.goto(`/${fixture.slug}/intake?tab=portals`);
   await team.getByRole('button', { name: 'Settings' }).first().click();
   const dialog = team.getByRole('dialog');
   const text = dialog.getByRole('textbox', { name: 'Description' });
   await expect(text).toBeVisible();
   await text.fill('');
   await text.pressSequentially('# Một\nChữ đầu\nChữ cuối');
   // A picture chosen from the disk lands at the cursor. VI: Ảnh chọn từ máy nằm đúng chỗ con trỏ.
   await text.getByText('Chữ đầu').click();
   await team.keyboard.type('.');
   await dialog.locator('input[type=file]').setInputFiles({
      name: 'chon.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG, 'base64'),
   });
   await expect(text.locator('img[src^="blob:"]')).toHaveCount(1);
   // A heading pasted into a line that has text joins that line. VI: Tiêu đề dán vào dòng đang có chữ sẽ nhập vào dòng đó.
   await text.getByText('Chữ cuối').click();
   await team.keyboard.press('End');
   await team.keyboard.press('Enter');
   await paste(text, {
      html: `<h2>Hai</h2><ul><li>mục</li></ul><img src="data:image/png;base64,${PNG}"><h2>Ba</h2><p><a href="https://flowie.test/x">link</a></p>`,
      text: 'Hai Ba',
   });
   await expect(text.locator('img[src^="blob:"]')).toHaveCount(2);

   // Closing asks first, and both modes keep everything. VI: Đóng thì hỏi trước, và hai chế độ đều giữ đủ nội dung.
   await dialog.getByRole('button', { name: 'Close' }).first().click();
   await team.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
   await dialog.getByRole('button', { name: 'Markdown' }).click();
   const source = await text.inputValue();
   expect(source.match(/!\[/g)).toHaveLength(2);
   expect(source.indexOf('![')).toBeGreaterThan(source.indexOf('Chữ đầu'));
   expect(source.indexOf('![')).toBeLessThan(source.indexOf('Chữ cuối'));
   await text.fill(
      `${source}\n\n<script>window.hacked = 1</script>\n<img src=x onerror="window.hacked = 1">`
   );
   await dialog.getByRole('button', { name: 'Rich Text' }).click();
   await expect(text.locator('img[src^="blob:"]')).toHaveCount(2);
   await dialog.getByRole('button', { name: 'Save' }).click();
   await expect(dialog).toHaveCount(0);

   const reader = await join(browser, fixture.intakeColleagueEmail);
   await reader.goto(`${portal}/overview`);
   await expect(reader.getByRole('button', { name: 'Tổng quan' })).toBeVisible();
   await expect(reader.locator('img[data-gallery-src^="blob:"]')).toHaveCount(2);
   await expect(reader.getByRole('navigation', { name: 'Mục lục' }).getByRole('link')).toHaveText([
      'Một',
      'Hai',
      'Ba',
   ]);
   expect(await reader.evaluate(() => (window as { hacked?: number }).hacked)).toBeUndefined();
   await reader.setViewportSize({ width: 360, height: 740 });
   const overflow = await reader.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
   );
   expect(overflow).toBeLessThanOrEqual(0);
   await reader.getByRole('button', { name: 'Danh sách yêu cầu' }).click();
   await expect(reader).toHaveURL(new RegExp(`${portal}$`));

   // The stored pictures come back into the editor. VI: Ảnh đã lưu hiện lại trong trình soạn.
   await team.getByRole('button', { name: 'Settings' }).first().click();
   await expect(text.locator('img[src^="blob:"]')).toHaveCount(2);
   await dialog.getByRole('button', { name: 'Close' }).first().click();
   await expect(dialog).toHaveCount(0);
});

test('a colleague outside the workspace sends text with pictures, and only the team reads it', async ({
   browser,
}) => {
   const sender = await join(browser, fixture.intakeSenderEmail);
   const colleague = await join(browser, fixture.intakeColleagueEmail);
   const stamp = `Xuất Excel lỗi ${Date.now()}`;

   await sender.getByRole('button', { name: 'Gửi yêu cầu' }).click();
   await expect(sender.getByText(fixture.intakeSenderEmail)).toBeVisible();
   await sender.getByLabel(/Phòng ban/).fill('Kế toán');
   await editor(sender).fill(stamp);
   await editor(sender).press('Enter');
   await paste(editor(sender), {
      html: `<p>Bước một</p><img src="data:image/png;base64,${PNG}"><p>Bước hai</p>`,
      text: 'Bước một Bước hai',
   });
   await expect(editor(sender)).toContainText('Bước hai');
   await expect(editor(sender).locator('img[src^="blob:"]')).toHaveCount(1);
   await editor(sender).press('End');
   await paste(editor(sender), { files: [{ name: 'image.png', type: 'image/png' }] });
   await expect(editor(sender).locator('img[src^="blob:"]')).toHaveCount(2);
   await sender.locator('input[type=file]').setInputFiles({
      name: 'mau.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7'),
   });
   await expect(sender.getByText('mau.pdf')).toBeVisible();
   await sendButton(sender).click();
   const number = await sentNumber(sender);
   await expect(sender.getByRole('heading', { name: `YC-${number}` })).toBeVisible();
   await expect(sender.getByText('Chờ phân loại')).toBeVisible();
   await expect(sender.getByText('Bước một')).toBeVisible();
   await expect(sender.locator('img[data-gallery-src^="blob:"]')).toHaveCount(2);
   await expect(sender.getByRole('link', { name: 'mau.pdf' })).toBeVisible();
   // The picture sits between the two steps it was copied with. VI: Ảnh nằm giữa hai bước như lúc chép.
   const top = async (item: Locator) => (await item.boundingBox())!.y;
   const picture = await top(sender.locator('img[data-gallery-src^="blob:"]').first());
   expect(await top(sender.getByText('Bước một'))).toBeLessThan(picture);
   expect(await top(sender.getByText('Bước hai'))).toBeGreaterThan(picture);

   await colleague.goto(portal);
   const row = colleague.getByRole('listitem').filter({ hasText: `YC-${number}` });
   await expect(row).toContainText('Kế toán');
   await expect(colleague.getByText(stamp)).toHaveCount(0);
   await expect(colleague.getByText('Regression Sender')).toHaveCount(0);
   await colleague.goto(`${portal}/mine/${number}`);
   await expect(colleague.getByText('Bạn không mở được cổng này')).toBeVisible();
   // The root of Flowie sends someone with no workspace back here. VI: Trang gốc của Flowie đưa người không có workspace về đây.
   await colleague.goto('/');
   await expect(colleague).toHaveURL(/\/intake$/);
   expect(
      (await colleague.request.get(`${api}/issues?workspaceId=${fixture.workspace_id}`)).status()
   ).toBe(403);

   const context = await browser.newContext();
   contexts.push(context);
   const team = await context.newPage();
   await team.goto('/auth/login');
   await team.getByLabel('Email', { exact: true }).fill(fixture.email);
   await team.getByLabel('Password', { exact: true }).fill(fixture.password);
   await team.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(team).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await team.getByRole('link', { name: 'External requests' }).click();
   await team.getByRole('button', { name: new RegExp(stamp) }).click();
   await expect(team.getByRole('heading', { name: `YC-${number}` })).toBeVisible();
   await expect(team.getByText(fixture.intakeSenderEmail)).toBeVisible();
   await expect(team.locator('img[data-gallery-src^="blob:"]')).toHaveCount(2);

   await sender
      .getByRole('textbox', { name: 'Bổ sung cho yêu cầu này' })
      .fill('Lỗi trên Edge bản mới');
   await sendButton(sender).click();
   await expect(sender.getByRole('heading', { name: 'Trao đổi' })).toBeVisible();
   await team.reload();
   await expect(team.getByText('Lỗi trên Edge bản mới')).toBeVisible();

   await sender.getByRole('button', { name: 'Rút yêu cầu' }).click();
   await sender.getByRole('alertdialog').getByRole('button', { name: 'Rút yêu cầu' }).click();
   await expect(sender.getByText('Đã rút', { exact: true })).toBeVisible();
   await colleague.goto(portal);
   await expect(colleague.getByText(`YC-${number}`, { exact: true })).toHaveCount(0);
});

test('a sent request is changed by both sides, and every version stays readable', async ({
   browser,
}) => {
   test.slow();
   const sender = await join(browser, fixture.intakeSenderEmail);
   const stamp = `Bản đầu ${Date.now()}`;
   await openForm(sender);
   await sender.getByLabel(/Phòng ban/).fill('Kế toán');
   await editor(sender).fill(`${stamp} nút ẩn`);
   await paste(editor(sender), { files: [{ name: 'image.png', type: 'image/png' }] });
   await sendButton(sender).click();
   const number = await sentNumber(sender);
   const team = await openTeam(browser);
   await team.goto(`/${fixture.slug}/intake`);
   await team.getByRole('button', { name: new RegExp(stamp) }).click();

   // Both open the same version. VI: Cả hai cùng mở một bản.
   await sender.getByRole('button', { name: 'Sửa', exact: true }).click();
   await team.getByRole('button', { name: 'Edit', exact: true }).click();
   const senderText = sender.getByRole('textbox', { name: 'Nội dung yêu cầu' });
   await expect(senderText.locator('img[src^="blob:"]')).toHaveCount(1);
   await senderText.fill(`${stamp} nút mờ`);
   await sender.getByRole('button', { name: 'Lưu', exact: true }).click();
   await expect(sender.getByRole('button', { name: 'Đã chỉnh sửa' })).toBeVisible();
   await expect(sender.locator('img[data-gallery-src^="blob:"]')).toHaveCount(0);

   const teamText = team.getByRole('textbox', { name: 'Your request' });
   await teamText.fill('Chữ của team');
   await team.getByRole('button', { name: 'Save', exact: true }).click();
   await expect(team.getByText(/Someone else changed this/)).toBeVisible();
   await expect(teamText).toHaveText('Chữ của team');
   await team.reload();
   await team.getByRole('button', { name: new RegExp(stamp) }).click();
   await team.getByRole('button', { name: 'Edit', exact: true }).click();
   await teamText.fill(`${stamp} nút mờ trên Edge`);
   await team.getByRole('button', { name: 'Save', exact: true }).click();
   await team.getByRole('button', { name: 'Edited' }).click();
   const versions = team.getByRole('dialog');
   await expect(versions.getByText('Version 3')).toBeVisible();
   await expect(versions.locator('ins').first()).toHaveText(/^\s*trên Edge$/);

   await sender.reload();
   await expect(sender.getByText(/Team tiếp nhận đã sửa yêu cầu này/)).toBeVisible();
   await sender.getByRole('button', { name: 'Đã chỉnh sửa' }).click();
   const history = sender.getByRole('dialog');
   await expect(history.getByText('Bản gốc')).toBeVisible();
   await expect(history.getByText(/^Team tiếp nhận ·/)).toBeVisible();
   await expect(history.locator('del', { hasText: 'ẩn' })).toBeVisible();
   // The picture that was taken out still opens from the original. VI: Ảnh đã bỏ vẫn mở được từ bản gốc.
   await expect(history.locator('img[data-gallery-src^="blob:"]')).toHaveCount(1);
   await sender.setViewportSize({ width: 360, height: 740 });
   expect(
      await history.evaluate((node) => node.scrollWidth - node.clientWidth)
   ).toBeLessThanOrEqual(0);
   expect(number).toBeTruthy();
});

test('a picture the browser was not given stops the send until its frame is dealt with', async ({
   browser,
}) => {
   const page = await join(browser, fixture.intakeSenderEmail);
   await openForm(page);
   // The department may be left empty. VI: Phòng ban để trống được.
   await page.getByLabel(/Phòng ban/).fill('');
   await paste(editor(page), {
      html: '<p>Từ Word</p><p><img src="file:///C:/temp/msohtmlclip1/01/clip_image002.png" width="300"></p><p>Sau ảnh</p>',
      text: 'Từ Word Sau ảnh',
   });
   const frame = editor(page).locator('img[src$="/images/image-not-pasted.svg"]');
   await expect(frame).toHaveCount(1);
   await expect(editor(page)).toContainText('Sau ảnh');
   await sendButton(page).click();
   await expect(page.getByText('Thiếu 1 ảnh')).toBeVisible();
   await expect(page).toHaveURL(new RegExp(`${portal}/new$`));

   // Excel attaches a drawing of the cells it copied; the cells are enough.
   // VI: Excel đính kèm hình vẽ của các ô được chép; chỉ cần các ô.
   await paste(editor(page), {
      html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table><tr><td>Mã 42</td></tr></table></body></html>',
      text: 'Mã 42',
      files: [{ name: 'image.png', type: 'image/png' }],
   });
   await expect(editor(page)).toContainText('Mã 42');
   await expect(editor(page).locator('img[src^="blob:"]')).toHaveCount(0);

   await page.getByRole('button', { name: 'Markdown', exact: true }).click();
   const source = await editor(page).inputValue();
   await editor(page).fill(source.replace(/!\[[^\]]*\]\([^)]*\)/g, ''));
   await editor(page).press('End');
   await paste(editor(page), {
      html: `<p>Chữ trước</p><img src="data:image/png;base64,${PNG}"><p>chữ sau</p>`,
      text: 'Chữ trước chữ sau',
   });
   await expect(editor(page)).toHaveValue(/Chữ trước\s+!\[[^\]]+\]\(blob:[^)]+\)\s+chữ sau/);
   await page.locator('input[type=file]').setInputFiles({
      name: 'anh.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg/>'),
   });
   await expect(page.getByText(/Không gửi được anh\.svg/)).toBeVisible();
   await sendButton(page).click();
   await sentNumber(page);
   await expect(page.locator('img[data-gallery-src^="blob:"]')).toHaveCount(1);
});

test('a lost connection or an ended session keeps the draft and stores it once', async ({
   browser,
}) => {
   const page = await join(browser, fixture.intakeSenderEmail);
   await openForm(page);
   await page.getByLabel(/Phòng ban/).fill('Nhân sự');
   await editor(page).fill('Bài viết khi mạng yếu');
   await paste(editor(page), { files: [{ name: 'image.png', type: 'image/png' }] });
   const stored = async () => {
      const mine = await page.request.get(`${api}/intake/portals/${fixture.intakePortalId}/mine`);
      return ((await mine.json()) as { data: unknown[] }).data.length;
   };
   const before = await stored();
   const keys: string[] = [];
   let failure: 'after' | 'session' | undefined = 'after';
   await page.route('**/submissions', async (route) => {
      const key = /name="clientKey"\r\n\r\n([\w-]+)/.exec(
         route.request().postDataBuffer()?.toString('latin1') ?? ''
      );
      if (key) keys.push(key[1]);
      if (failure === 'session') return route.fulfill({ status: 401, json: { message: 'x' } });
      if (failure === 'after') {
         // The server stores the post, and its answer never arrives. Playwright cannot replay a body
         // with files in WebKit, so there the first try reaches the server empty.
         // VI: Server đã lưu bài nhưng câu trả lời không về tới. Playwright không phát lại được body có
         // VI: tệp trên WebKit, nên ở đó lần đầu tới server bị rỗng.
         await route.fetch();
         return route.abort('connectionreset');
      }
      return route.continue();
   });
   await sendButton(page).click();
   await expect(page.getByText('Chưa gửi được')).toBeVisible();
   await expect(editor(page)).toContainText('Bài viết khi mạng yếu');
   await expect(editor(page).locator('img[src^="blob:"]')).toHaveCount(1);
   failure = 'session';
   await sendButton(page).click();
   await expect(page.getByText('Phiên đăng nhập đã hết hạn')).toBeVisible();
   await expect(page.getByRole('link', { name: 'Đăng nhập ở tab mới' })).toHaveAttribute(
      'target',
      '_blank'
   );
   failure = undefined;
   await sendButton(page).click();
   await sentNumber(page);
   expect(await stored()).toBe(before + 1);
   if (keys.length) expect(new Set(keys).size).toBe(1);

   // A reload keeps the text and says that the picture is gone. VI: Tải lại trang giữ chữ và cho biết ảnh đã mất.
   await openForm(page);
   await expect(page.getByLabel(/Phòng ban/)).toHaveValue('Nhân sự');
   await expect(editor(page)).toHaveText('');
   await editor(page).fill('Bản nháp dở');
   await paste(editor(page), { files: [{ name: 'image.png', type: 'image/png' }] });
   await page.reload();
   await expect(editor(page)).toContainText('Bản nháp dở');
   await expect(editor(page).locator('img[src$="/images/image-not-pasted.svg"]')).toHaveCount(1);
});

test('the portal fits a phone, speaks two languages and refuses a wrong link', async ({
   browser,
}) => {
   const page = await join(browser, fixture.intakeSenderEmail);
   await page.setViewportSize({ width: 360, height: 740 });
   for (const path of [
      '/intake',
      portal,
      `${portal}/overview`,
      `${portal}/new`,
      `${portal}/mine`,
   ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(
         () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
   }
   // The buttons go below the name instead of over it. VI: Các nút nằm dưới tên cổng, không đè lên.
   await page.goto(portal);
   const name = await page.getByRole('heading', { level: 1 }).boundingBox();
   const send = await page.getByRole('button', { name: 'Gửi yêu cầu' }).boundingBox();
   expect(send!.y).toBeGreaterThanOrEqual(name!.y + name!.height);
   await page.goto(`${portal}/mine`);
   await page.getByRole('button', { name: 'English' }).click();
   await expect(page.getByRole('button', { name: 'Send a request' })).toBeVisible();
   await page.reload();
   await expect(page.getByRole('button', { name: 'Send a request' })).toBeVisible();
   await page.getByRole('button', { name: 'Tiếng Việt' }).click();
   await page.goto('/intake/join/wrong');
   await expect(page.getByText('Bạn không mở được cổng này')).toBeVisible();
   expect(await page.locator('meta[name=referrer]').getAttribute('content')).toBe('no-referrer');
});

test('the team turns one request into work, a repeat and an answer, and others read only what it published', async ({
   browser,
}) => {
   test.slow();
   const sender = await join(browser, fixture.intakeSenderEmail);
   const colleague = await join(browser, fixture.intakeColleagueEmail);
   const stamp = `Việc ${Date.now()}`;
   await openForm(sender);
   await sender.getByLabel(/Phòng ban/).fill('Kế toán');
   await editor(sender).fill(`${stamp} chi tiết riêng`);
   await paste(editor(sender), { files: [{ name: 'image.png', type: 'image/png' }] });
   await sendButton(sender).click();
   const number = await sentNumber(sender);

   const context = await browser.newContext();
   contexts.push(context);
   const team = await context.newPage();
   await team.goto('/auth/login');
   await team.getByLabel('Email', { exact: true }).fill(fixture.email);
   await team.getByLabel('Password', { exact: true }).fill(fixture.password);
   await team.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(team).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await team.goto(`/${fixture.slug}/intake`);
   await team.getByRole('button', { name: new RegExp(stamp) }).click();
   await team.getByRole('button', { name: 'Start looking' }).click();
   await expect(team.getByText('started to look at this request')).toBeVisible();

   // Ask, and get the answer. VI: Hỏi lại và nhận câu trả lời.
   await team.getByRole('radio', { name: 'Ask a question' }).click();
   await team.getByRole('textbox', { name: 'Message' }).fill('Anh dùng trình duyệt nào?');
   await team.getByRole('button', { name: 'Send', exact: true }).click();
   await expect(team.getByText('More information needed').last()).toBeVisible();
   await sender.goto(`${portal}/mine/${number}`);
   await expect(sender.getByText('Cần bổ sung')).toBeVisible();
   await sender.getByRole('textbox', { name: 'Bổ sung cho yêu cầu này' }).fill('Edge');
   await sendButton(sender).click();
   await expect(sender.getByText('Chờ phân loại')).toBeVisible();
   await team.reload();

   // Two parts: one becomes an issue, one is closed; a missing reason stops the save.
   // VI: Hai phần: một thành issue, một bị đóng; thiếu lý do thì không lưu được.
   await team.getByRole('button', { name: 'Decide this request' }).click();
   const form = team.getByRole('region', { name: 'Decide this request' });
   await form.getByLabel(/What this part asks for/).fill(stamp);
   await expect(form.getByLabel(/Issue title/)).toHaveValue(stamp);
   await expect(form.getByLabel(/Public title/)).toHaveValue(stamp);
   await form.getByLabel(/Public description/).fill('Nội dung cho mọi người');
   await form.getByRole('checkbox').first().check();
   await form.getByRole('button', { name: 'Add a part' }).click();
   await form
      .getByLabel(/What this part asks for/)
      .last()
      .fill('Nút Duyệt');
   await form.getByRole('combobox', { name: 'Decision' }).last().click();
   await team.getByRole('option', { name: 'Not a problem' }).click();
   await form.getByRole('button', { name: 'Save decision' }).click();
   await expect(form.getByText('Part 2: write an explanation for the sender.')).toBeVisible();
   await form.getByLabel(/Explanation for the sender/).fill('Nút chỉ hiện với người duyệt.');
   await form.getByRole('button', { name: 'Save decision' }).click();
   const results = team.getByRole('region', { name: 'Results' });
   await expect(results.getByText('Accepted')).toBeVisible();
   await expect(results.getByText('Draft')).toBeVisible();
   // The issue editor loaded the same picture before. VI: Trước đó editor đã tải chính ảnh này.
   await team.reload();
   await expect(team.locator('img[data-gallery-src^="blob:"]')).toHaveCount(1);

   await sender.reload();
   await expect(sender.getByText('Nội dung đang được biên tập.')).toBeVisible();
   await expect(sender.getByText('Nút chỉ hiện với người duyệt.').first()).toBeVisible();
   await colleague.goto(portal);
   await expect(colleague.getByText(stamp)).toHaveCount(0);

   await results.getByRole('button', { name: 'Publish' }).click();
   await expect(results.getByText('Published')).toBeVisible();
   await colleague.reload();
   await colleague.getByPlaceholder('Tìm kiếm').fill(stamp.replace('ệ', 'e'));
   await colleague.getByRole('link', { name: new RegExp(stamp) }).click();
   await expect(colleague.getByRole('heading', { name: stamp })).toBeVisible();
   await expect(colleague.getByText('Nội dung cho mọi người')).toBeVisible();
   await expect(colleague.locator('img[data-gallery-src^="blob:"]')).toHaveCount(1);
   await expect(colleague.getByText('chi tiết riêng')).toHaveCount(0);
   await expect(colleague.getByText('Regression Sender')).toHaveCount(0);

   // A second request that repeats the first is linked to it. VI: Yêu cầu thứ hai trùng với yêu cầu đầu được nối vào.
   await openForm(colleague);
   await colleague.getByLabel(/Phòng ban/).fill('Nhân sự');
   await editor(colleague).fill(`Cũng cần ${stamp}`);
   await sendButton(colleague).click();
   await sentNumber(colleague);
   await team.goto(`/${fixture.slug}/intake`);
   await team.getByRole('button', { name: new RegExp(`Cũng cần ${stamp}`) }).click();
   await team.getByRole('button', { name: 'Decide this request' }).click();
   await form.getByLabel(/What this part asks for/).fill('Trùng');
   await form.getByRole('combobox', { name: 'Decision' }).click();
   await team.getByRole('option', { name: 'Repeats an existing issue' }).click();
   await form.getByRole('button', { name: 'Choose the issue' }).click();
   await team.getByRole('dialog').getByRole('textbox').fill(stamp);
   await team
      .getByRole('dialog')
      .getByRole('button', { name: new RegExp(stamp) })
      .click();
   await form.getByRole('button', { name: 'Save decision' }).click();
   await expect(results.getByText('Already reported')).toBeVisible();
   await colleague.reload();
   await expect(colleague.getByText('Đã có người báo trước.', { exact: true })).toBeVisible();
   await expect(colleague.getByRole('link', { name: new RegExp(stamp) })).toBeVisible();

   // From the issue to the portal and back; only the team gets the way to the issue.
   // VI: Từ issue sang cổng và ngược lại; chỉ team có đường tới issue.
   await results.getByRole('link', { name: new RegExp(stamp) }).click();
   const onPortal = team.getByRole('region', { name: 'On the request portal' });
   await expect(onPortal.getByRole('link', { name: /^YC-/ })).toHaveCount(2);
   await expect(onPortal.getByText('Published')).toBeVisible();
   await colleague.goto(portal);
   await colleague.getByRole('link', { name: new RegExp(stamp) }).click();
   await expect(colleague.getByRole('heading', { name: stamp })).toBeVisible();
   await expect(colleague.getByRole('link', { name: /^Mở / })).toHaveCount(0);
   await team.goto(new URL(colleague.url()).pathname);
   await team.getByRole('link', { name: /^Mở / }).click();
   await expect(onPortal).toBeVisible();
   await onPortal.getByRole('link', { name: /^YC-/ }).last().click();
   await expect(results).toBeVisible();

   // The team edits the public page, then takes it off the portal. VI: Team sửa trang công khai rồi gỡ khỏi cổng.
   await team.getByRole('button', { name: 'On the portal', exact: true }).click();
   await team.getByRole('button', { name: new RegExp(`CV-.*${stamp}`) }).click();
   await team.getByLabel(/Public title/).fill(`${stamp} mới`);
   await team.getByRole('button', { name: 'Save', exact: true }).click();
   await expect(team.getByRole('button', { name: new RegExp(`${stamp} mới`) })).toBeVisible();
   await team.getByRole('button', { name: 'Hide from the portal' }).click();
   await expect(team.getByRole('button', { name: 'Save and publish' })).toBeVisible();
   await colleague.goto(portal);
   await expect(colleague.getByText(stamp)).toHaveCount(0);

   // Other files count the team's tasks, whichever of them runs next. VI: Các file khác đếm task của team, dù file nào chạy kế tiếp.
   const listed = await team.request.get(
      `${api}/issues?workspaceId=${fixture.workspace_id}&limit=100`
   );
   const made = (await listed.json()).data.find(
      (issue: { title: string }) => issue.title === stamp
   );
   const removed = await team.request.delete(
      `${api}/issues/${made.id}?workspaceId=${fixture.workspace_id}`
   );
   expect(removed.ok(), await removed.text()).toBeTruthy();
});

test('an agent decides a request through MCP and a person approves its closing', async ({
   browser,
}) => {
   test.slow();
   const sender = await join(browser, fixture.intakeSenderEmail);
   const stamp = `Agent ${Date.now()}`;
   await openForm(sender);
   await sender.getByLabel(/Phòng ban/).fill('Kế toán');
   await editor(sender).fill(`${stamp} nút duyệt bị ẩn`);
   await paste(editor(sender), { files: [{ name: 'image.png', type: 'image/png' }] });
   await sendButton(sender).click();
   const number = await sentNumber(sender);

   const context = await browser.newContext();
   contexts.push(context);
   const team = await context.newPage();
   await team.goto('/auth/login');
   await team.getByLabel('Email', { exact: true }).fill(fixture.email);
   await team.getByLabel('Password', { exact: true }).fill(fixture.password);
   await team.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(team).toHaveURL(new RegExp(`/${fixture.slug}/`));

   // The permissions of the portal are offered to a team that has one.
   // VI: Quyền của cổng được đưa ra cho team đang có cổng.
   await team.goto(`/${fixture.slug}/settings/mcp`);
   await team.getByRole('button', { name: 'New connection', exact: true }).first().click();
   await team.getByRole('textbox', { name: /^Connection name/ }).fill(stamp);
   await team.getByRole('button', { name: /^Allowed projects/ }).click();
   await team.getByRole('option', { name: 'Regression project' }).click();
   await team.keyboard.press('Escape');
   for (const permission of [
      'Read requests from your team portals',
      'Decide portal requests and ask senders',
      'Create and edit tasks',
   ])
      await team.getByRole('checkbox', { name: permission }).check();
   const created = team.waitForResponse(
      (response) =>
         /\/mcp\/connections/.test(response.url()) && response.request().method() === 'POST'
   );
   await team
      .getByRole('dialog')
      .getByRole('button', { name: /^Create/ })
      .click();
   const { token } = (await (await created).json()).data;
   const call = async (name: string, args: Record<string, unknown>) => {
      const response = await fetch(`${api.replace(/\/api\/v1$/, '')}/mcp/`, {
         method: 'POST',
         headers: {
            'authorization': `Bearer ${token}`,
            'content-type': 'application/json',
            'accept': 'application/json, text/event-stream',
         },
         body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
         }),
      });
      const { result } = await response.json();
      expect(result.isError ?? false, JSON.stringify(result.structuredContent)).toBe(false);
      return result;
   };
   const read = await call('get_intake_submission', { submissionId: `YC-${number}` });
   expect(read.content.map((item: { type: string }) => item.type)).toEqual(['image', 'text']);
   expect(read.content[1].text).not.toContain('imageBase64');
   await call('triage_intake_submission', {
      submissionId: read.structuredContent.id,
      expectedVersion: read.structuredContent.version,
      idempotencyKey: stamp,
      results: [
         {
            part: 'Nút Duyệt',
            action: 'propose_close',
            outcome: 'invalid',
            explanation: 'Nút chỉ hiện với người có quyền duyệt.',
         },
      ],
   });

   await sender.goto(`${portal}/mine/${number}`);
   await expect(sender.getByText('Đang xem xét').first()).toBeVisible();
   await expect(sender.getByText('Nút chỉ hiện với người có quyền duyệt.')).toHaveCount(0);
   await team.goto(`/${fixture.slug}/intake`);
   await team.getByRole('button', { name: new RegExp(stamp) }).click();
   const results = team.getByRole('region', { name: 'Results' });
   await expect(results.getByText('AI suggests: Not a problem')).toBeVisible();
   await expect(team.getByText(/\(AI\) suggested closing this request/)).toBeVisible();
   await results.getByRole('button', { name: 'Approve and send' }).click();
   await expect(results.getByText('AI suggests: Not a problem')).toHaveCount(0);
   await sender.reload();
   await expect(sender.getByText('Nút chỉ hiện với người có quyền duyệt.').first()).toBeVisible();
});

test('a sender switches the emails of a portal off and on', async ({ browser }) => {
   const page = await join(browser, fixture.intakeSenderEmail);
   // The test server sends no email, so the page is told that it does.
   // VI: Server thử không gửi email, nên trang được báo là có.
   let emailEnabled = true;
   await page.route(`${api}/intake/portals/${fixture.intakePortalId}`, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ response, json: { data: { ...body.data, emailEnabled } } });
   });
   await page.goto(`${portal}/mine`);
   const control = page.getByRole('switch', { name: /Gửi email cho tôi/ });
   await expect(control).toBeChecked();
   const saved = page.waitForResponse((response) => response.url().endsWith('/me'));
   await control.click();
   expect((await saved).status()).toBe(200);
   await expect(control).not.toBeChecked();
   emailEnabled = false;
   await page.reload();
   await expect(control).not.toBeChecked();
   await control.click();
   await expect(control).toBeChecked();
});

test('a request is sent for a colleague chosen from the directory, never for a typed name', async ({
   browser,
}) => {
   const page = await join(browser, fixture.intakeSenderEmail);
   await openForm(page);
   await editor(page).fill('Gửi giúp đồng nghiệp');
   await page.getByRole('switch', { name: 'Gửi hộ người khác' }).click();
   await expect(sendButton(page)).toBeDisabled();
   const picker = page.getByRole('combobox', { name: /Gửi hộ ai/ });

   // This server has no Microsoft directory. VI: Server này không có danh bạ Microsoft.
   await picker.pressSequentially('bí');
   await expect(page.getByText('Flowie chưa tìm được trong danh bạ công ty.')).toBeVisible();

   await page.route('**/people?*', (route) =>
      route.fulfill({
         json: { data: [{ id: 'object-1', name: 'Bích Trần', email: 'bich@example.test' }] },
         headers: {
            'access-control-allow-origin': new URL(page.url()).origin,
            'access-control-allow-credentials': 'true',
         },
      })
   );
   await picker.pressSequentially('ch');
   await expect(sendButton(page)).toBeDisabled();
   await page.getByRole('option', { name: /Bích Trần/ }).click();
   await expect(page.getByText('bich@example.test')).toBeVisible();
   const sent = page.waitForRequest((request) => request.url().endsWith('/submissions'));
   await sendButton(page).click();
   expect((await sent).postData()).toContain('object-1');
   // The text stays when the directory refuses. VI: Chữ còn nguyên khi danh bạ từ chối.
   await expect(editor(page)).toContainText('Gửi giúp đồng nghiệp');

   await page.getByRole('switch', { name: 'Gửi hộ người khác' }).click();
   await sendButton(page).click();
   await sentNumber(page);
});
