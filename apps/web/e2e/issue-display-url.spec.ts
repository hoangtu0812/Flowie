import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   userId: string;
   email: string;
   password: string;
};
const api = 'http://localhost:4000/api/v1';
const DEFAULT_ORDER = [
   'labels',
   'subProjects',
   'milestone',
   'project',
   'startDate',
   'targetDate',
   'estimatedEffort',
   'actualEffort',
   'created',
   'dueDate',
   'assignee',
];

// The fixture account is shared by every spec, so its issue columns start and end unconfigured.
// VI: Tài khoản fixture dùng chung cho mọi spec, nên cột issue bắt đầu và kết thúc ở trạng thái
// VI: chưa cấu hình.
async function clearColumns(request: APIRequestContext) {
   const current = (await (await request.get(`${api}/users/me/ui-preferences`)).json()).data;
   const saved = await request.put(`${api}/users/me/ui-preferences`, {
      data: {
         accountId: fixture.userId,
         expectedVersion: current.version,
         values: { issueColumns: null },
      },
   });
   expect(saved.ok(), await saved.text()).toBeTruthy();
}

const storedColumns = async (request: APIRequestContext) =>
   (await (await request.get(`${api}/users/me/ui-preferences`)).json()).data.values.issueColumns;

const headerKeys = (page: Page) =>
   page
      .locator('[data-issue-column]')
      .evaluateAll((cells) => cells.map((cell) => cell.getAttribute('data-issue-column')));

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);

async function openDisplay(page: Page) {
   await page.getByRole('button', { name: 'Display', exact: true }).click();
   return page.getByRole('dialog').last();
}

test.beforeEach(async ({ page, context }) => {
   await page.setViewportSize({ width: 1920, height: 1000 });
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await clearColumns(context.request);
});

test.afterEach(async ({ context }) => {
   await clearColumns(context.request);
});

test('a shared issues URL opens the same Display options and columns, and follows changes', async ({
   page,
   context,
}) => {
   await page.goto(
      `/${fixture.slug}/team/GEN/all?group=priority&order=created&cols=id,status,priority,assignee,labels`
   );
   await expect.poll(() => headerKeys(page)).toEqual(['assignee', 'labels']);
   let display = await openDisplay(page);
   await expect(display.getByRole('combobox').nth(0)).toHaveText('Priority');
   await expect(display.getByRole('combobox').nth(2)).toHaveText('Created');

   // Changing an option rewrites the URL in place.
   // VI: Đổi một option thì URL được ghi lại tại chỗ.
   await display.getByRole('combobox').nth(0).click();
   await page.getByRole('option', { name: 'Assignee', exact: true }).click();
   await expect.poll(() => param(page, 'group')).toBe('assignee');
   expect(param(page, 'order')).toBe('created');
   await page.keyboard.press('Escape');

   // Columns from a link are not saved to the opener's account.
   // VI: Cột từ link không được lưu vào tài khoản người mở.
   expect(await storedColumns(context.request)).toBeNull();

   await page.reload();
   await expect.poll(() => headerKeys(page)).toEqual(['assignee', 'labels']);
   display = await openDisplay(page);
   await expect(display.getByRole('combobox').nth(0)).toHaveText('Assignee');
});

test('no or invalid URL parameters keep the default view and a short URL', async ({ page }) => {
   await page.goto(`/${fixture.slug}/team/GEN/all?group=bogus&cols=nope`);
   await expect.poll(() => headerKeys(page)).toEqual(DEFAULT_ORDER);
   await expect.poll(() => param(page, 'group')).toBeNull();
   expect(param(page, 'cols')).toBeNull();
   const display = await openDisplay(page);
   await expect(display.getByRole('combobox').nth(0)).toHaveText('Status');
});

test('the buttons of the list stay where they are while it loads', async ({ page }) => {
   await page.addInitScript(() => {
      const edges: number[] = [];
      Object.assign(window, { edges });
      const look = () => {
         const button = document.querySelector('button[aria-label="Display"]');
         const edge = button && Math.round(button.getBoundingClientRect().right);
         if (edge && edge !== edges.at(-1)) edges.push(edge);
         requestAnimationFrame(look);
      };
      look();
   });
   await page.goto(`/${fixture.slug}/team/GEN/all`);
   await expect(page.getByRole('button', { name: 'Issue actions' })).toBeEnabled();
   expect(await page.evaluate(() => (window as unknown as { edges: number[] }).edges)).toHaveLength(
      1
   );
});
