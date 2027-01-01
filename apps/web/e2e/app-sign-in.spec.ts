import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   email: string;
   password: string;
};
const api = 'http://localhost:4000/api/v1';
const verifier = 'v'.repeat(43),
   state = 's'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const asked = `/auth/app?challenge=${challenge}&state=${state}`;

// The address the browser is sent to. Chromium and Firefox show the redirect, WebKit only the request
// that follows it, and no test browser can open it.
// VI: Địa chỉ mà trình duyệt được chuyển tới. Chromium và Firefox cho thấy lượt chuyển hướng, WebKit chỉ
// VI: cho thấy yêu cầu đi sau nó, và không trình duyệt thử nào mở được địa chỉ này.
function returned(page: Page) {
   return new Promise<URL>((resolve) => {
      const see = (address = '') => address.startsWith('flowie:') && resolve(new URL(address));
      page.on('request', (request) => see(request.url()));
      page.on('response', (response) => see(response.headers().location));
   });
}

test('the phone app signs in through the browser, only after Allow, and is a device that can be revoked', async ({
   page,
   context,
   playwright,
}) => {
   await page.goto(asked);
   await expect(page).toHaveURL(/\/auth\/login\?next=/);
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/auth/app\\?challenge=${challenge}&state=${state}$`));
   await expect(page.getByText(fixture.email, { exact: true })).toBeVisible();

   const headers = (await page.request.get(asked)).headers();
   expect(headers['content-security-policy']).toBe("frame-ancestors 'none'");
   expect(headers['referrer-policy']).toBe('strict-origin');
   expect(headers['cache-control']).toContain('no-store');

   // Firefox never ends a click that leads to an address it cannot open.
   // VI: Firefox không bao giờ kết thúc một lượt bấm dẫn tới địa chỉ nó không mở được.
   const address = returned(page);
   void page
      .getByRole('button', { name: 'Allow', exact: true })
      .click()
      .catch(() => {});
   const back = await address;
   expect(back.host + back.pathname).toBe('signed-in');
   expect([...back.searchParams.keys()].sort()).toEqual(['code', 'state']);
   expect(back.searchParams.get('state')).toBe(state);

   const phone = await playwright.request.newContext({
      extraHTTPHeaders: { 'user-agent': 'Flowie AI, Android' },
   });
   const answer = await phone.post(`${api}/auth/app/token`, {
      data: { code: back.searchParams.get('code'), verifier },
   });
   expect(answer.status()).toBe(200);
   const { refreshToken } = (await answer.json()).data;

   const settings = await context.newPage();
   await settings.goto(`/${fixture.slug}/settings/security`);
   const devices = settings.getByRole('region', { name: 'Device sessions', exact: true });
   await devices
      .getByRole('listitem')
      .filter({ has: settings.getByText('Flowie app on Android', { exact: true }) })
      .first()
      .getByRole('button', { name: 'Revoke this device', exact: true })
      .click();
   await devices.getByRole('button', { name: 'Confirm device revocation', exact: true }).click();
   await expect(devices.getByRole('status').filter({ hasText: 'Sessions revoked.' })).toBeVisible();
   expect((await phone.post(`${api}/auth/refresh`, { data: { refreshToken } })).status()).toBe(401);
   await phone.dispose();
});

test('the page that signs the phone app in says what went wrong and keeps its place on the way', async ({
   page,
   context,
}) => {
   await page.goto('/auth/app');
   await expect(page.getByText('This page opens from the Flowie app on your phone.')).toBeVisible();
   await expect(page.getByRole('button', { name: 'Allow', exact: true })).toHaveCount(0);

   await page.goto(`/auth/mfa?next=${encodeURIComponent(asked)}`);
   await page.getByRole('link', { name: 'Start sign-in again' }).click();
   await expect(page).toHaveURL(`/auth/login?${new URLSearchParams({ next: asked })}`);

   await context.request.post(`${api}/auth/login`, {
      data: { email: fixture.email, password: fixture.password },
   });
   await page.goto(`${asked}&error=expired`);
   await expect(page.getByText('Your session was renewed. Press Allow again.')).toBeVisible();
   await page.goto(`${asked}&error=constructor`);
   await expect(page.getByText('The app could not be signed in.')).toBeVisible();

   // Microsoft must be asked for another account, or it takes the last one without a word.
   // VI: Phải yêu cầu Microsoft cho chọn tài khoản khác, nếu không nó lặng lẽ dùng lại tài khoản gần nhất.
   await page.route('**/auth/providers', (route) =>
      route.fulfill({ json: { data: { microsoft: { enabled: true } } } })
   );
   await page.getByRole('link', { name: 'Use another account' }).click();
   const href = await page
      .getByRole('link', { name: 'Sign in with Microsoft' })
      .getAttribute('href');
   const to = new URL(href!).searchParams;
   expect(to.get('select_account')).toBe('true');
   expect(to.get('next')).toBe(asked);
});

test('the sign-in pages follow the language of the app for one visit, under a choice made here', async ({
   page,
   context,
}) => {
   const allow = (name: string) => page.getByRole('button', { name, exact: true });
   await page.goto(`${asked}&lang=vi`);
   await expect(page).toHaveURL(`/auth/login?${new URLSearchParams({ next: asked })}`);
   await expect(page.getByLabel('Mật khẩu', { exact: true })).toBeVisible();
   await context.request.post(`${api}/auth/login`, {
      data: { email: fixture.email, password: fixture.password },
   });
   // The server sends the browser back without `lang`. VI: Máy chủ đưa trình duyệt về mà không có `lang`.
   await page.goto(`${asked}&error=expired`);
   await expect(allow('Cho phép')).toBeVisible();
   await page.goto(`${asked}&lang=fr`);
   await expect(allow('Cho phép')).toBeVisible();
   await page.goto(`${asked}&lang=en`);
   await expect(allow('Allow')).toBeVisible();

   // Nothing of this was saved as the person's own. VI: Không gì được lưu thành lựa chọn của người dùng.
   const locale = await page.evaluate(() => {
      const kept = JSON.parse(localStorage.getItem('ui-preferences')!);
      const { locale } = kept.state;
      kept.state.localeChosen = true;
      localStorage.setItem('ui-preferences', JSON.stringify(kept));
      return locale;
   });
   expect(locale).toBe('en');
   await page.goto(`${asked}&lang=vi`);
   await expect(allow('Allow')).toBeVisible();
});
