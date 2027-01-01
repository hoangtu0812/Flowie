import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pinWebAppearance } from './web-appearance';

const api = 'http://localhost:4000/api/v1';
const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   workspace_id: string;
   email: string;
   deskRequesterEmail: string;
   chatMemberEmail: string;
   chatMemberSlug: string;
   password: string;
   issues: { identifier: string; title: string }[];
};
const PNG = Buffer.from(
   'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC',
   'base64'
);

type Options = Parameters<Browser['newContext']>[0];

/** A signed-in person in a browser of their own. VI: Một người đã đăng nhập trong trình duyệt riêng. */
async function person(browser: Browser, email: string, options: Options = {}): Promise<Page> {
   const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
   const signed = await context.request.post(`${api}/auth/login`, {
      data: { email, password: fixture.password },
   });
   expect(signed.ok()).toBeTruthy();
   const page = await context.newPage();
   page.setDefaultTimeout(10_000);
   await pinWebAppearance(page);
   return page;
}
const me = async (page: Page) =>
   (await (await page.request.get(`${api}/users/me`)).json()).data as { id: string; name: string };
const conversation = async (page: Page, userIds: string[], name?: string) =>
   (
      await (
         await page.request.post(`${api}/chat/conversations`, {
            data: { workspaceId: fixture.workspace_id, userIds, name },
         })
      ).json()
   ).data.id as string;
const say = (page: Page, id: string, content: string, mentionIds: string[] = []) =>
   page.request.post(`${api}/chat/conversations/${id}/messages`, { data: { content, mentionIds } });
const chat = (page: Page) => page.getByTestId('chat');
const bubble = (page: Page, text: string) =>
   page.locator('[data-message]').filter({ hasText: text });
/** The actions show over the bubble, not the whole row. VI: Các thao tác hiện khi trỏ vào bong bóng, không phải cả dòng. */
const point = (message: Locator) => message.locator('[role="toolbar"]').locator('..').hover();
async function write(page: Page, text: string) {
   const field = chat(page).locator('form textarea').last();
   await field.fill(text);
   await field.press('Enter');
}

test('two people write to each other in real time and a third cannot look in', async ({
   browser,
}) => {
   const stamp = Date.now();
   const [owner, lan, outsider] = await Promise.all([
      person(browser, fixture.email),
      person(browser, fixture.deskRequesterEmail),
      person(browser, fixture.chatMemberEmail),
   ]);
   try {
      await lan.goto(`/${fixture.slug}/my-issues`);
      await owner.goto(`/${fixture.slug}/chat`);
      await chat(owner).getByRole('button', { name: 'New chat' }).first().click();
      const dialog = owner.getByRole('dialog', { name: 'New chat' });
      await dialog.getByLabel('Search people').fill('requester');
      await dialog.getByRole('checkbox', { name: 'Regression Requester' }).click();
      await dialog.getByRole('button', { name: 'Start chat' }).click();
      await expect(owner).toHaveURL(new RegExp(`/${fixture.slug}/chat/[a-z0-9]+$`));
      const link = owner.url();
      await write(owner, `Hello ${stamp} **bold** <b>not html</b>`);
      await expect(bubble(owner, `Hello ${stamp}`).locator('strong')).toHaveText('bold');

      // The other person hears of it on a page that is not Chat. VI: Người kia biết tin ngay ở trang không phải Chat.
      const item = lan.locator('[data-sidebar="menu-item"]', {
         has: lan.getByRole('link', { name: 'Chat', exact: true }),
      });
      await expect(item.locator('[data-sidebar="menu-badge"]')).toHaveText(/^\d+$/);
      await item.getByRole('link').click();
      await expect(lan).toHaveTitle(/^\(\d+\) Chat/);
      await chat(lan)
         .getByRole('link', { name: /Regression Owner/ })
         .first()
         .click();
      await expect(bubble(lan, `Hello ${stamp}`)).toContainText('<b>not html</b>');
      await expect(lan).toHaveTitle(/^Regression Owner - Chat/);
      await expect(owner.getByTestId('seen-by')).toHaveText('Seen');

      await chat(lan).locator('form textarea').pressSequentially('Hi');
      await expect(chat(owner).getByText('Requester is typing…')).toBeVisible();
      await write(lan, `Answer ${stamp}`);
      await expect(bubble(owner, `Answer ${stamp}`)).toBeVisible();
      await expect(chat(owner).getByText('Requester is typing…')).toHaveCount(0);

      const answer = bubble(owner, `Answer ${stamp}`);
      await point(answer);
      await answer.getByRole('button', { name: 'React with 👍' }).click();
      await expect(
         bubble(lan, `Answer ${stamp}`).getByRole('button', { name: '👍 1' })
      ).toBeVisible();
      await point(answer);
      await answer.getByRole('button', { name: 'Reply' }).click();
      await write(owner, `Quoted ${stamp}`);
      await expect(bubble(lan, `Quoted ${stamp}`)).toContainText(`Answer ${stamp}`);

      const mine = lan
         .locator('[data-message]')
         .filter({ hasText: `Answer ${stamp}` })
         .first();
      await point(mine);
      await mine.getByRole('button', { name: 'Edit' }).click();
      await lan.getByLabel('Edit message').fill(`Changed ${stamp}`);
      await lan.getByRole('button', { name: 'Save' }).click();
      await expect(bubble(owner, `Changed ${stamp}`).first()).toContainText('edited');
      await expect(bubble(owner, `Quoted ${stamp}`)).toContainText(`Changed ${stamp}`);
      const changed = bubble(lan, `Changed ${stamp}`).first();
      await point(changed);
      await changed.getByRole('button', { name: 'Delete' }).click();
      await lan.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
      await expect(
         owner.locator('[data-message]', { hasText: 'Message deleted.' }).first()
      ).toBeVisible();
      await expect(chat(owner).getByText(`Changed ${stamp}`)).toHaveCount(0);

      await outsider.goto(link);
      await expect(outsider.getByRole('heading', { name: 'Chat unavailable' })).toBeVisible();
      await expect(outsider.getByText(`Hello ${stamp}`)).toHaveCount(0);
      const id = link.split('/').at(-1);
      expect(
         (await outsider.request.get(`${api}/chat/conversations/${id}/messages`)).status()
      ).toBe(404);
   } finally {
      await Promise.all([owner, lan, outsider].map((page) => page.context().close()));
   }
});

test('a group carries mentions, files and tasks, and sends waiting messages once', async ({
   browser,
}) => {
   const stamp = Date.now();
   const [owner, requester, member] = await Promise.all([
      person(browser, fixture.email),
      person(browser, fixture.deskRequesterEmail),
      person(browser, fixture.chatMemberEmail),
   ]);
   try {
      const people = await Promise.all([me(requester), me(member)]);
      const id = await conversation(
         owner,
         people.map((one) => one.id),
         `Group ${stamp}`
      );
      await say(requester, id, `Please look ${stamp}`);
      await owner.goto(`/${fixture.slug}/chat/${id}`);
      await expect(owner.getByRole('heading', { name: `Group ${stamp}` })).toBeVisible();
      await expect(chat(owner).getByText('3 members', { exact: false }).first()).toBeVisible();
      await expect(owner.locator('[data-new-messages]')).toBeVisible();

      const field = chat(owner).locator('form textarea');
      await field.fill('@requester');
      await owner.getByRole('option', { name: 'Regression Requester' }).click();
      await field.pressSequentially(`see ${fixture.issues[0].identifier}`);
      await owner
         .getByTestId('chat-photo')
         .setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
      await expect(chat(owner).getByRole('button', { name: 'Remove shot.png' })).toBeVisible();
      await expect(chat(owner).getByText('Uploading…')).toHaveCount(0);
      await field.press('Enter');
      const sent = bubble(owner, '@Regression Requester');
      await expect(sent.locator('[data-task-card]')).toContainText(fixture.issues[0].title);
      await expect(sent.getByRole('img', { name: 'shot.png' })).toBeVisible();
      // This person is in no team, so the card tells only the code. VI: Người này không ở nhóm nào nên thẻ chỉ có mã.
      await requester.goto(`/${fixture.slug}/chat/${id}`);
      await expect(
         requester.getByText(`${fixture.issues[0].identifier} · No access to this task`).first()
      ).toBeVisible();
      await expect(requester.getByText(fixture.issues[0].title)).toHaveCount(0);

      // The "Seen by" line pushes the messages up when it appears, from under a pointer that rests.
      // VI: Dòng "Đã xem" khi hiện ra đẩy các tin lên, khiến con trỏ đang để yên rơi ra ngoài tin.
      await expect(owner.getByTestId('seen-by')).toBeVisible();
      const asked = bubble(owner, `Please look ${stamp}`);
      await point(asked);
      await asked.getByRole('button', { name: 'Create task' }).click();
      const dialog = owner.getByRole('dialog', { name: 'Create task from message' });
      await expect(dialog.getByLabel('Title')).toHaveValue(`Please look ${stamp}`);
      await expect(dialog.getByLabel('Description')).toHaveValue(
         `Regression Requester: Please look ${stamp}`
      );
      await dialog.getByRole('combobox', { name: 'Project' }).click();
      await owner.getByRole('option', { name: 'Regression project' }).first().click();
      await dialog.getByRole('button', { name: 'Create task' }).click();
      await expect(asked.locator('[data-task-card]')).toContainText(`Please look ${stamp}`);

      // The first try is lost on the way back: the client key keeps the second from sending twice.
      // VI: Lần đầu mất câu trả lời: client key giữ cho lần thứ hai không gửi trùng.
      let lost = 0;
      await owner.route(`**/chat/conversations/${id}/messages`, async (route) => {
         if (route.request().method() !== 'POST' || lost++) return route.continue();
         await route.fetch();
         await route.abort();
      });
      await write(owner, `Once ${stamp}`);
      await expect.poll(() => lost, { timeout: 15_000 }).toBe(2);
      await expect(owner.locator('[data-outgoing]')).toHaveCount(0);
      await expect(bubble(owner, `Once ${stamp}`)).toHaveCount(1);
      await expect(bubble(requester, `Once ${stamp}`)).toHaveCount(1);

      const details = owner.getByRole('complementary', { name: 'Group details' });
      if (!(await details.isVisible()))
         await owner.getByRole('button', { name: 'Details' }).click();
      await expect(details.getByText('shot.png')).toBeVisible();
      await details
         .getByRole('button', { name: 'Remove Regression Colleague Lan from the group' })
         .click();
      await expect(details.getByText('Regression Colleague Lan')).toHaveCount(0);
      await requester.getByRole('button', { name: 'Details' }).click();
      await requester.getByRole('button', { name: 'Leave group...' }).click();
      await requester.getByRole('button', { name: 'Leave', exact: true }).click();
      await expect(requester).toHaveURL(new RegExp('/chat$'));
      await expect(requester.getByText(`Group ${stamp}`)).toHaveCount(0);
   } finally {
      await Promise.all([owner, requester, member].map((page) => page.context().close()));
   }
});

test('a chat of one workspace is read and answered from another', async ({ browser }) => {
   const stamp = Date.now();
   const [owner, requester, lan] = await Promise.all([
      person(browser, fixture.email),
      person(browser, fixture.deskRequesterEmail),
      person(browser, fixture.chatMemberEmail),
   ]);
   try {
      const people = await Promise.all([me(requester), me(lan)]);
      const id = await conversation(
         owner,
         people.map((one) => one.id),
         `Across ${stamp}`
      );
      await lan.goto(`/${fixture.chatMemberSlug}/chat`);
      const row = lan.locator(`[data-conversation="${id}"]`);
      await expect(row).toContainText(`Across ${stamp}`);
      // The socket is the one of the other workspace. VI: Socket là của workspace kia.
      await say(owner, id, `Live ${stamp}`);
      await expect(row).toContainText(`Live ${stamp}`);
      await row.click();
      await expect(lan).toHaveURL(new RegExp(`/${fixture.chatMemberSlug}/chat/${id}$`));
      await write(lan, `From afar ${stamp}`);
      await owner.goto(`/${fixture.slug}/chat/${id}`);
      await expect(bubble(owner, `From afar ${stamp}`)).toBeVisible();
      // People to add are those of the group's workspace; Lan's own has nobody else.
      // VI: Người để thêm là của workspace chứa nhóm; workspace của Lan không có ai khác.
      const removed = await owner.request.delete(
         `${api}/chat/conversations/${id}/members/${people[0].id}`
      );
      expect(removed.ok()).toBeTruthy();
      const details = lan.getByRole('complementary', { name: 'Group details' });
      if (!(await details.isVisible())) await lan.getByRole('button', { name: 'Details' }).click();
      await details.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(
         lan
            .getByRole('dialog', { name: 'Add people' })
            .getByRole('checkbox', { name: 'Regression Requester' })
      ).toBeVisible();
   } finally {
      await Promise.all([owner, requester, lan].map((page) => page.context().close()));
   }
});

test('the id of a merged chat opens the kept one, and a chat nobody shares is read only', async ({
   browser,
}) => {
   const stamp = Date.now();
   const [owner, requester] = await Promise.all([
      person(browser, fixture.email),
      person(browser, fixture.deskRequesterEmail),
   ]);
   try {
      const id = await conversation(owner, [(await me(requester)).id]);
      const sent = await say(requester, id, `Kept ${stamp}`);
      const { id: messageId } = (await sent.json()).data;
      // As the server answers the id of a chat merged into another. VI: Đúng như máy chủ trả lời id của một cuộc đã nhập vào cuộc khác.
      await owner.route(`${api}/chat/conversations/old-id*/**`, (route) =>
         route.continue({ url: route.request().url().replace('old-id', id) })
      );
      await owner.route(`${api}/chat/conversations/old-id`, async (route) => {
         const response = await route.fetch({
            url: route.request().url().replace('old-id', id),
         });
         const { data } = await response.json();
         const merged = { ...data, id: 'old-id', mergedIntoId: id };
         await route.fulfill({ response, json: { data: merged } });
      });
      await owner.goto(`/${fixture.slug}/chat/old-id?message=${messageId}`);
      await expect(owner).toHaveURL(
         new RegExp(`/${fixture.slug}/chat/${id}\\?message=${messageId}$`)
      );
      await expect(bubble(owner, `Kept ${stamp}`)).toBeVisible();
      await expect(chat(owner).locator('form textarea')).toBeVisible();

      await owner.route(`${api}/chat/conversations/${id}`, async (route) => {
         const response = await route.fetch();
         const { data } = await response.json();
         await route.fulfill({ response, json: { data: { ...data, readOnly: true } } });
      });
      await owner.reload();
      const message = bubble(owner, `Kept ${stamp}`);
      await expect(message).toBeVisible();
      await expect(chat(owner).getByText('You can only read this chat.')).toBeVisible();
      await expect(chat(owner).locator('form textarea')).toHaveCount(0);
      await expect(message.getByRole('button', { name: 'Copy link to message' })).toBeAttached();
      for (const name of ['Reply', 'Create task'])
         await expect(message.getByRole('button', { name })).toHaveCount(0);
   } finally {
      await Promise.all([owner, requester].map((page) => page.context().close()));
   }
});

/**
 * A group with `count` messages, `line 0` the oldest, served in pages of `size`: short pages stand for a
 * tall window. With more than 40 unread the chat would open at the first of them. `steer` decides about each request for messages before it goes on.
 * VI: Nhóm có `count` tin, `line 0` cũ nhất, trả theo trang `size` tin: trang ngắn thay cho cửa sổ cao.
 * VI: Quá 40 tin chưa đọc thì chat mở ở tin chưa đọc đầu tiên. `steer` quyết định với từng lần xin tin trước khi cho đi tiếp.
 */
async function longChat(
   page: Page,
   other: Page,
   { count, size }: { count: number; size: number },
   steer: (asked: URLSearchParams) => Promise<'fail' | void> | 'fail' | void = () => undefined
) {
   const stamp = Date.now();
   // A group, because two people share one direct chat and every test would write to the same.
   // VI: Dùng nhóm, vì hai người chỉ có một chat riêng nên mọi test sẽ cùng ghi vào một cuộc.
   const people = (
      await (await page.request.get(`${api}/users?workspaceId=${fixture.workspace_id}`)).json()
   ).data as { id: string; email: string }[];
   const third = people.find((one) => one.email === fixture.deskRequesterEmail)!;
   const id = await conversation(page, [(await me(other)).id, third.id], `Long ${stamp}`);
   for (let index = 0; index < count; index++)
      expect(
         (await say(other, id, `line ${index} of${index === 5 ? ' needle' : ''} ${stamp}`)).ok()
      ).toBeTruthy();
   await page.route(new RegExp(`/conversations/${id}/messages(\\?|$)`), async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const url = new URL(route.request().url());
      if ((await steer(url.searchParams)) === 'fail')
         return route.fulfill({ status: 500, json: {} });
      // Catching up names its own size. VI: Lần đọc bù tự nêu cỡ trang.
      if (!url.searchParams.has('limit')) url.searchParams.set('limit', String(size));
      await route.continue({ url: url.href });
   });
   const lines = async () =>
      (await page.locator('[data-message]').allInnerTexts())
         .flatMap((text) => /line (\d+) of/.exec(text)?.[1] ?? [])
         .map(Number);
   return { id, stamp, lines, url: `/${fixture.slug}/chat/${id}` };
}
const upTo = (count: number) => Array.from({ length: count }, (_, index) => index);

test('older messages come until the room is full, also when it grows', async ({ browser }) => {
   const [owner, lan] = await Promise.all([
      person(browser, fixture.email),
      person(browser, fixture.chatMemberEmail),
   ]);
   try {
      const long = await longChat(owner, lan, { count: 24, size: 4 });
      await owner.setViewportSize({ width: 1280, height: 500 });
      await owner.goto(long.url);
      await expect.poll(async () => (await long.lines()).length).toBeGreaterThan(4);
      await owner.setViewportSize({ width: 1280, height: 2000 });
      await expect.poll(long.lines).toEqual(upTo(24));
   } finally {
      await Promise.all([owner, lan].map((page) => page.context().close()));
   }
});

test('a page of older messages that fails is said, and asked for again only by hand', async ({
   browser,
}) => {
   const [owner, lan] = await Promise.all([
      person(browser, fixture.email),
      person(browser, fixture.chatMemberEmail),
   ]);
   try {
      let broken = true;
      let asked = 0;
      const long = await longChat(owner, lan, { count: 12, size: 4 }, (query) => {
         if (!query.has('before') || !broken) return;
         asked++;
         return 'fail';
      });
      await owner.goto(long.url);
      const notice = chat(owner).getByRole('alert');
      await expect(notice).toContainText('Older messages could not be loaded.');
      // Nothing may ask by itself now, however long one waits. VI: Từ đây không được tự xin lại, chờ bao lâu cũng vậy.
      await owner.waitForTimeout(1_500);
      expect(asked).toBe(1);
      expect(await long.lines()).toEqual([8, 9, 10, 11]);
      broken = false;
      await notice.getByRole('button', { name: 'Try again' }).click();
      await expect.poll(long.lines).toEqual(upTo(12));
      await expect(notice).toHaveCount(0);
   } finally {
      await Promise.all([owner, lan].map((page) => page.context().close()));
   }
});

for (const late of ['older', 'new'] as const)
   test(`${late} messages that arrive after the chat was opened elsewhere leave no gap`, async ({
      browser,
   }) => {
      const [owner, lan] = await Promise.all([
         person(browser, fixture.email),
         person(browser, fixture.chatMemberEmail),
      ]);
      try {
         let go = () => {};
         const gate = new Promise<void>((done) => (go = done));
         let held = 0;
         let hold = late === 'older';
         const long = await longChat(owner, lan, { count: 40, size: 10 }, async (query) => {
            if (!hold || !query.has(late === 'older' ? 'before' : 'after')) return;
            held++;
            await gate;
         });
         await owner.goto(long.url);
         await expect(bubble(owner, 'line 39 of')).toBeVisible();
         let last = 39;
         if (late === 'new') {
            await owner.waitForLoadState('networkidle');
            hold = true;
            await say(lan, long.id, `line ${++last} of ${long.stamp}`);
         }
         await expect.poll(() => held).toBe(1);
         await chat(owner).getByRole('button', { name: 'Search in this chat' }).click();
         await chat(owner).getByRole('textbox', { name: 'Search in this chat' }).fill('needle');
         await chat(owner)
            .getByRole('link', { name: /line 5 of needle/ })
            .click();
         await expect(bubble(owner, 'line 5 of')).toBeVisible();
         await expect.poll(long.lines).not.toContain(39);
         hold = false;
         const arrived = owner.waitForResponse((answer) =>
            new RegExp(late === 'older' ? 'before=' : 'after=').test(answer.url())
         );
         go();
         await arrived;
         await expect
            .poll(async () => {
               await owner
                  .getByTestId('chat-stream')
                  .evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
               return (await long.lines()).at(-1);
            })
            .toBe(last);
         const shown = await long.lines();
         expect(shown).toEqual(upTo(last + 1).slice(shown[0]));
      } finally {
         await Promise.all([owner, lan].map((page) => page.context().close()));
      }
   });

test('a phone shows one screen at a time inside another app', async ({ browser }) => {
   const stamp = Date.now();
   const [phone, other] = await Promise.all([
      person(browser, fixture.email, { viewport: { width: 390, height: 780 }, hasTouch: true }),
      person(browser, fixture.deskRequesterEmail),
   ]);
   try {
      const id = await conversation(other, [(await me(phone)).id]);
      await say(other, id, `Phone ${stamp}`);
      await phone.addInitScript(() => {
         const posted: string[] = [];
         Object.assign(window, {
            posted,
            ReactNativeWebView: { postMessage: (message: string) => posted.push(message) },
         });
      });
      await phone.goto(`/${fixture.slug}/chat?embed=1`);
      await expect(phone).toHaveTitle(/^\(\d+\) Chat/);
      await expect(phone.locator('[data-slot="sidebar-trigger"]')).toBeHidden();
      await phone.getByRole('button', { name: 'Back', exact: true }).click();
      expect(
         await phone.evaluate(() => (window as unknown as { posted: string[] }).posted)
      ).toEqual(['chat:back']);
      await phone.locator(`[data-conversation="${id}"]`).click();
      await expect(bubble(phone, `Phone ${stamp}`)).toBeVisible();
      await expect(phone.getByRole('region', { name: 'Chats' })).toBeHidden();
      await expect
         .poll(() => phone.evaluate(() => document.documentElement.scrollWidth))
         .toBeLessThanOrEqual(390);

      const text = bubble(phone, `Phone ${stamp}`).getByText(`Phone ${stamp}`);
      const box = (await text.boundingBox())!;
      const point = {
         pointerType: 'touch',
         clientX: box.x + 5,
         clientY: box.y + 5,
         bubbles: true,
      };
      await text.dispatchEvent('pointerdown', point);
      const sheet = phone.getByRole('dialog', { name: 'Message actions' });
      await expect(sheet).toBeVisible();
      await text.dispatchEvent('pointerup', point);
      await sheet.getByRole('button', { name: 'Reply' }).click();
      await expect(phone.getByText('Replying to Regression Requester')).toBeVisible();
      await phone.getByRole('textbox').fill(`From phone ${stamp}`);
      await phone.getByRole('button', { name: 'Send' }).click();
      await expect(bubble(phone, `From phone ${stamp}`)).toContainText(`Phone ${stamp}`);

      await phone.getByRole('button', { name: 'Details' }).click();
      await expect(phone.getByRole('heading', { name: 'Chat details' })).toBeVisible();
      await phone.goBack();
      await expect(bubble(phone, `From phone ${stamp}`)).toBeVisible();
      // The mark outlives the address it came with. VI: Dấu nhúng còn lại sau khi địa chỉ đã đổi.
      await phone.reload();
      await expect(phone.locator('html')).toHaveAttribute('data-embed', '1');
      await phone.getByRole('link', { name: 'Back to chats' }).click();
      await expect(phone.getByRole('region', { name: 'Chats' })).toBeVisible();
   } finally {
      await Promise.all([phone, other].map((page) => page.context().close()));
   }
});

test('a direct message notifies a person who is elsewhere, without its text', async ({
   browser,
}) => {
   const stamp = Date.now();
   const [owner, requester, member] = await Promise.all([
      person(browser, fixture.email),
      person(browser, fixture.deskRequesterEmail),
      person(browser, fixture.chatMemberEmail),
   ]);
   try {
      await owner.addInitScript(() => {
         const shown: { title: string; body?: string }[] = [];
         class FakeNotification {
            static permission = 'granted';
            onclick?: () => void;
            constructor(title: string, options?: NotificationOptions) {
               shown.push({ title, body: options?.body });
            }
            close() {}
         }
         class CountedSocket extends WebSocket {
            constructor(...parts: ConstructorParameters<typeof WebSocket>) {
               super(...parts);
               this.addEventListener('open', () => Object.assign(window, { listening: true }));
            }
         }
         Object.assign(window, { shown, Notification: FakeNotification, WebSocket: CountedSocket });
         Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
      });
      await owner.route('**/api/v1/notifications/channels?*', (route) =>
         route.fulfill({ json: { data: { desktopEnabled: true } } })
      );
      const self = await me(owner);
      const others = await Promise.all([me(requester), me(member)]);
      const direct = await conversation(requester, [self.id]);
      const group = await conversation(
         owner,
         others.map((one) => one.id),
         `Quiet ${stamp}`
      );
      await owner.goto(`/${fixture.slug}/my-issues`);
      await owner.waitForFunction(() => 'listening' in window);
      const shown = () => owner.evaluate(() => (window as unknown as { shown: unknown[] }).shown);
      await say(requester, group, `Ordinary ${stamp}`);
      await say(requester, direct, `Secret ${stamp}`);
      await expect
         .poll(shown)
         .toEqual([{ title: 'Regression Requester', body: 'Sent you a message' }]);
      await say(requester, group, `@${self.name} hi`, [self.id]);
      await expect
         .poll(async () => (await shown()).at(-1))
         .toEqual({ title: `Quiet ${stamp}`, body: 'Regression Requester mentioned you' });
   } finally {
      await Promise.all([owner, requester, member].map((page) => page.context().close()));
   }
});

for (const { title, path, permission, notified } of [
   { title: 'embedded notifies', path: 'chat?embed=1', permission: 'granted', notified: true },
   { title: 'in a browser stays quiet', path: 'chat', permission: 'granted', notified: false },
   { title: 'embedded and denied stays quiet', path: 'chat?embed=1', permission: 'denied' },
]) {
   test(`with the browser switch off, chat ${title}`, async ({ browser }) => {
      const stamp = Date.now();
      const [owner, requester, member] = await Promise.all([
         person(browser, fixture.email),
         person(browser, fixture.deskRequesterEmail),
         person(browser, fixture.chatMemberEmail),
      ]);
      try {
         await owner.addInitScript((permission) => {
            const shown: string[] = [];
            class FakeNotification {
               static permission = permission;
               constructor(_title: string, options?: NotificationOptions) {
                  shown.push(options?.body ?? '');
               }
               close() {}
            }
            class CountedSocket extends WebSocket {
               constructor(...parts: ConstructorParameters<typeof WebSocket>) {
                  super(...parts);
                  this.addEventListener('open', () => Object.assign(window, { listening: true }));
               }
            }
            Object.assign(window, {
               shown,
               Notification: FakeNotification,
               WebSocket: CountedSocket,
            });
            Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
         }, permission);
         let asked = 0;
         await owner.route('**/api/v1/notifications/channels?*', (route) => {
            asked += 1;
            return route.fulfill({ json: { data: { desktopEnabled: false } } });
         });
         const self = await me(owner);
         const others = await Promise.all([me(requester), me(member)]);
         const direct = await conversation(requester, [self.id]);
         const group = await conversation(
            owner,
            others.map((one) => one.id),
            `Switch ${stamp}`
         );
         await owner.goto(`/${fixture.slug}/${path}`);
         await owner.waitForFunction(() => 'listening' in window);
         const shown = () =>
            owner.evaluate(() => (window as unknown as { shown: string[] }).shown.sort());
         await say(requester, group, `Ordinary ${stamp}`);
         await say(requester, direct, `Secret ${stamp}`);
         await say(requester, group, `Last ${stamp}`, [self.id]);
         await expect(owner.getByRole('region', { name: 'Chats' })).toContainText(`Last ${stamp}`);
         if (notified) {
            await expect
               .poll(shown)
               .toEqual(['Regression Requester mentioned you', 'Sent you a message']);
         } else {
            // Both the direct message and the mention asked first. VI: Tin riêng và @nhắc đều đã hỏi công tắc.
            if (permission === 'granted') await expect.poll(() => asked).toBe(2);
            expect(await shown()).toEqual([]);
         }
      } finally {
         await Promise.all([owner, requester, member].map((page) => page.context().close()));
      }
   });
}
