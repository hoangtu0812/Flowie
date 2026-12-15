import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   email: string;
   password: string;
};

// The sidebar used to own the notification socket, so Settings and narrow windows heard nothing.
// VI: Trước đây sidebar giữ socket thông báo, nên Settings và cửa sổ hẹp không nhận được gì.
test('notifications arrive without a sidebar and reach Flowie Desktop', async ({ page }) => {
   await page.addInitScript(() => {
      const calls: (number | 'show')[] = [];
      const shown: Notification[] = [];
      class FakeNotification {
         static permission = 'granted';
         onclick?: () => void;
         constructor() {
            shown.push(this as unknown as Notification);
         }
         close() {}
      }
      Object.assign(window, {
         calls,
         shown,
         Notification: FakeNotification,
         flowieDesktop: {
            version: 2,
            setUnreadCount: (count: number) => calls.push(count),
            show: () => {
               calls.push('show');
               // Survives the full page load that opening the Inbox does.
               // VI: Còn lại sau lần tải cả trang khi mở Inbox.
               sessionStorage.setItem('showed', 'yes');
            },
         },
      });
   });
   let unread = 1;
   let userId = '';
   await page.route('**/api/v1/users/me', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      userId = (body.data ?? body).id;
      await route.fulfill({ response });
   });
   await page.route('**/api/v1/notifications?*', (route) =>
      route.fulfill({
         json: {
            data: Array.from({ length: unread }, (_, index) => ({
               id: `n${index}`,
               type: 'issue.mentioned',
               entityType: 'issue',
               entityId: `i${index}`,
               data: {},
               readAt: null,
               createdAt: '2026-12-15T00:00:00Z',
            })),
         },
      })
   );
   await page.route('**/api/v1/notifications/channels?*', (route) =>
      route.fulfill({ json: { data: { desktopEnabled: true } } })
   );
   let send: (message: string) => void = () => undefined;
   await page.routeWebSocket(/\/notifications\/stream/, (socket) => {
      send = (message) => socket.send(message);
   });
   const calls = () => page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);

   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   await page.setViewportSize({ width: 900, height: 700 });
   await page.goto(`/${fixture.slug}/settings/notifications`);
   await expect.poll(async () => (await calls()).at(-1)).toBe(1);

   unread = 2;
   await page.evaluate(() =>
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' })
   );
   send(JSON.stringify({ type: 'notification.created', notification: { id: 'n1', userId } }));
   await expect.poll(async () => (await calls()).at(-1)).toBe(2);

   await page.waitForFunction(() => (window as unknown as { shown: unknown[] }).shown.length === 1);
   await page.evaluate(() =>
      (window as unknown as { shown: { onclick: () => void }[] }).shown[0].onclick()
   );
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/inbox$`));
   expect(await page.evaluate(() => sessionStorage.getItem('showed'))).toBe('yes');
});
