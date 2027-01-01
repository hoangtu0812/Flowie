import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   userId: string;
   email: string;
   password: string;
};

// Flowie Desktop before 0.60.0 keeps the chat page open inside its own window.
// VI: Flowie Desktop trước 0.60.0 giữ trang chat mở bên trong cửa sổ của nó.
for (const embedded of [true, false]) {
   test(`a page ${embedded ? 'inside another app has no decorations and keeps the Inbox quiet' : 'in a browser has both'}`, async ({
      page,
   }) => {
      const signed = await page.request.post('http://localhost:4000/api/v1/auth/login', {
         data: { email: fixture.email, password: fixture.password },
      });
      expect(signed.ok()).toBeTruthy();
      await page.addInitScript(() => {
         const shown: string[] = [];
         const counts: number[] = [];
         class FakeNotification {
            static permission = 'granted';
            constructor(_title: string, options?: NotificationOptions) {
               shown.push(options?.body ?? '');
            }
            close() {}
         }
         Object.assign(window, {
            shown,
            counts,
            Notification: FakeNotification,
            flowieDesktop: { version: 2, setUnreadCount: (count: number) => counts.push(count) },
         });
         const getItem = Storage.prototype.getItem;
         Storage.prototype.getItem = function (this: Storage, name: string) {
            return name.startsWith('flowie:shared-theme:')
               ? '{"themeId":"flowie-christmas","season":"tet-2027"}'
               : getItem.call(this, name);
         };
      });
      let unread = 1;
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
      const count = () =>
         page.evaluate(() => (window as unknown as { counts: number[] }).counts.at(-1));
      const arrive = async () => {
         unread += 1;
         send(
            JSON.stringify({
               type: 'notification.created',
               notification: { id: `n${unread - 1}`, userId: fixture.userId, entityType: 'issue' },
            })
         );
         await expect.poll(count).toBe(unread);
      };

      await page.goto(`/${fixture.slug}/chat${embedded ? '?embed=1' : ''}`);
      await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'flowie-christmas');
      await expect.poll(count).toBe(1);
      const decorations = page.locator('canvas[data-effects], [data-seasonal-top]');
      await expect(decorations).toHaveCount(embedded ? 0 : 2);

      await page.evaluate(() =>
         Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' })
      );
      // The second row gives a notice of the first one the time to appear. VI: Dòng thứ hai cho thông báo của dòng đầu đủ thời gian hiện ra.
      await arrive();
      await arrive();
      const shown = () =>
         page.evaluate(() => (window as unknown as { shown: string[] }).shown.length);
      if (embedded) expect(await shown()).toBe(0);
      else await expect.poll(shown).toBe(2);
   });
}
