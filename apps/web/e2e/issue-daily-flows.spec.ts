import { formatDay } from '../features/shared/date-format';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openFilterSection } from './filter-menu';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';
const made: string[] = [];

const day = (offset: number) => {
   const date = new Date(Date.now() + offset * 86_400_000);
   return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(date);
};
const monthDay = (value: string) =>
   new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      timeZone: 'UTC',
   });

async function createIssue(context: BrowserContext, data: Record<string, unknown>) {
   const response = await context.request.post(`${api}/issues`, {
      data: { workspaceId: fixture.workspace_id, teamId: fixture.team_id, ...data },
   });
   expect(response.ok(), await response.text()).toBeTruthy();
   const issue = (await response.json()).data as { id: string; identifier: string; title: string };
   made.push(`issues/${issue.id}`);
   return issue;
}

async function createProject(context: BrowserContext) {
   const response = await context.request.post(`${api}/projects`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         name: `Daily flows ${Date.now()}`,
         identifier: `D${Date.now().toString(36).slice(-7).toUpperCase()}`,
      },
   });
   expect(response.ok(), await response.text()).toBeTruthy();
   const project = (await response.json()).data as { id: string; slug: string };
   made.push(`projects/${project.id}`);
   return project;
}

async function statuses(context: BrowserContext): Promise<Record<string, string>> {
   const response = await context.request.get(
      `${api}/issues/options?workspaceId=${fixture.workspace_id}`
   );
   const { data } = await response.json();
   return Object.fromEntries(
      data.statuses.map((status: { name: string; id: string }) => [status.name, status.id])
   );
}

const openPalette = async (page: Page) => {
   const palette = page.getByRole('dialog', { name: 'Command menu' });
   await expect(async () => {
      if (!(await palette.isVisible()))
         await page.getByRole('button', { name: /^Search…/ }).click();
      await expect(palette).toBeVisible({ timeout: 2000 });
   }).toPass({ timeout: 15000 });
   return palette;
};

test.use({ timezoneId: 'Asia/Ho_Chi_Minh' });
test.beforeEach(async ({ page }) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
});

// Other specs count the issues and projects of this workspace. VI: Spec khác đếm số issue và dự án của workspace này.
test.afterEach(async ({ context }) => {
   for (const path of made.splice(0).reverse()) {
      const response = await context.request.delete(
         `${api}/${path}?workspaceId=${fixture.workspace_id}`
      );
      expect(response.ok(), await response.text()).toBeTruthy();
   }
});

test('the status and priority names on the issue page open their menus', async ({
   page,
   context,
}, testInfo) => {
   const issue = await createIssue(context, {
      title: `Detail row ${Date.now()}`,
      statusId: (await statuses(context)).Todo,
   });
   await page.goto(`/${fixture.slug}/issue/${issue.identifier}`);
   const status = page.getByRole('combobox', { name: 'Status: Todo', exact: true });
   await status.getByText('Todo', { exact: true }).click();
   const options = page.getByRole('option');
   await expect(options.filter({ hasText: 'In Progress' })).toBeVisible();
   for (const text of await options.allInnerTexts()) expect(text).not.toMatch(/\d/);
   await page.screenshot({ path: testInfo.outputPath('detail-status.png') });
   await options.filter({ hasText: 'In Progress' }).click();
   await expect(
      page.getByRole('combobox', { name: 'Status: In Progress', exact: true })
   ).toBeVisible();

   // The same with the keyboard only. VI: Tương tự, chỉ dùng bàn phím.
   const priority = page.getByRole('combobox', { name: /^Priority: / });
   await priority.focus();
   await page.keyboard.press('Enter');
   await expect(page.getByPlaceholder('Set priority...')).toBeFocused();
   await page.keyboard.type('high');
   for (const text of await options.allInnerTexts()) expect(text).not.toMatch(/\d/);
   await page.keyboard.press('Enter');
   await expect(page.getByRole('combobox', { name: 'Priority: High', exact: true })).toBeVisible();
});

test('the command menu finds issues that are not loaded, by title and by identifier', async ({
   page,
   context,
}, testInfo) => {
   await page.goto(`/${fixture.slug}/settings/preferences`);
   const palette = await openPalette(page);
   const input = palette.getByRole('combobox');
   // Created after the page loaded, so only the server knows them.
   // VI: Tạo sau khi trang đã tải nên chỉ máy chủ biết.
   const stamp = Date.now().toString(36);
   const issue = await createIssue(context, { title: `Kiểm tra máy bơm ${stamp}` });
   await createIssue(context, { title: `See ${issue.identifier} for the pump ${stamp}` });

   await input.fill(`kiem tra may bom ${stamp}`);
   const found = palette.getByRole('option').filter({ hasText: issue.title });
   await expect(found).toBeVisible();
   await page.screenshot({ path: testInfo.outputPath('palette-title.png') });

   await input.fill(`nothing has this title ${stamp}`);
   await expect(palette.getByRole('status')).toHaveText('No matching issues.');

   await page.route('**/api/v1/search?**', (route) => route.fulfill({ status: 503, json: {} }));
   await input.fill(`failing ${stamp}`);
   await expect(palette.getByRole('status')).toHaveText('Could not search issues.');
   await page.unroute('**/api/v1/search?**');

   await input.fill(issue.identifier.toLowerCase());
   await expect(palette.getByRole('option').filter({ hasText: 'for the pump' })).toBeVisible();
   await expect(palette.getByRole('option').filter({ hasText: /GEN-/ }).first()).toContainText(
      issue.title
   );
   await expect(found).toHaveAttribute('aria-selected', 'true');
   await page.screenshot({ path: testInfo.outputPath('palette-id.png') });
   await page.keyboard.press('Enter');
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/issue/${issue.identifier}$`));
});

test('board cards show the due date and the filter finds overdue issues', async ({
   page,
   context,
}, testInfo) => {
   const project = await createProject(context);
   const status = await statuses(context);
   const add = (title: string, dueDate?: string, name = 'Todo') =>
      createIssue(context, { projectId: project.id, title, dueDate, statusId: status[name] });
   await add('Late work', day(-2));
   await add('Late but done', day(-2), 'Done');
   await add('Work for today', day(0));
   await add('Work for later', day(40));
   // An SLA policy left by another spec gives new issues a due date; clear it.
   // VI: Chính sách SLA do spec khác để lại tự đặt hạn cho issue mới; xoá hạn đó.
   const undated = await add('Work without date');
   const cleared = await context.request.patch(
      `${api}/issues/${undated.id}?workspaceId=${fixture.workspace_id}`,
      { data: { dueDate: null } }
   );
   expect(cleared.ok(), await cleared.text()).toBeTruthy();

   // The team list filtered to this project, so every filter below is a combination.
   // VI: Danh sách của team đã lọc theo dự án này, nên mọi bộ lọc bên dưới đều là kết hợp.
   const list = (...filters: Record<string, unknown>[]) =>
      `/${fixture.slug}/team/${fixture.team_id}/all?layout=board&group=status&subgroup=none&filters=${encodeURIComponent(
         JSON.stringify([
            { columnId: 'project', type: 'option', operator: 'is', values: [project.id] },
            ...filters,
         ])
      )}`;
   await page.goto(list());
   await expect(page.getByText('Late work', { exact: true })).toBeVisible();
   const late = page.getByTitle(/^Overdue: /);
   await expect(late).toHaveCount(1);
   await expect(late).toContainText(monthDay(day(-2)));
   await expect(late).toHaveClass(/text-red-500/);
   // Today, later and the finished one have a plain date; the one without a due date has none.
   // VI: Hôm nay, về sau và việc đã xong có ngày thường; việc không có hạn thì không hiện ngày.
   await expect(page.getByTitle(/^Due date: /)).toHaveCount(3);
   await page.screenshot({ path: testInfo.outputPath('board-due.png') });

   const titles = async (...expected: string[]) => {
      for (const title of [
         'Late work',
         'Late but done',
         'Work for today',
         'Work for later',
         'Work without date',
      ])
         await expect(page.getByText(title, { exact: true })).toHaveCount(
            expected.includes(title) ? 1 : 0
         );
   };
   await openFilterSection(page, 'Due date');
   await page.getByRole('option', { name: 'Overdue' }).click();
   await page.screenshot({ path: testInfo.outputPath('filter-due.png') });
   await page.keyboard.press('Escape');
   await titles('Late work');
   await expect(page).toHaveURL(/overdue/);
   await page.reload();
   await titles('Late work');

   // A picked range is kept as calendar days, together with the other filters.
   // VI: Khoảng ngày đã chọn được giữ theo ngày lịch, cùng với các bộ lọc khác.
   await page.goto(
      list(
         {
            columnId: 'dueDate',
            type: 'date',
            operator: 'is between',
            values: [day(-3), day(0)],
         },
         { columnId: 'creator', type: 'option', operator: 'is', values: [fixture.userId] }
      )
   );
   await titles('Late work', 'Late but done', 'Work for today');
   await expect(page.getByText('Due date range', { exact: true })).toBeVisible();
   await expect(page.getByText('Creator', { exact: true })).toBeVisible();
   await page.screenshot({ path: testInfo.outputPath('filter-range.png') });

   await page.goto(list());
   await titles(
      'Late work',
      'Late but done',
      'Work for today',
      'Work for later',
      'Work without date'
   );
   await openFilterSection(page, 'Due date range');
   await page
      .getByRole('gridcell', { name: String(Number(day(0).slice(8))), exact: true })
      .and(page.locator(':not(.day-outside)'))
      .click();
   await expect.poll(() => decodeURIComponent(page.url())).toContain(`"values":["${day(0)}"]`);
   await page.screenshot({ path: testInfo.outputPath('filter-calendar.png') });
   await page.keyboard.press('Escape');
   await titles('Work for today');
});

test('the create form keeps and saves dates and effort, and picks the only team', async ({
   page,
}, testInfo) => {
   await page.goto(`/${fixture.slug}/my-issues`);
   const open = () =>
      page.getByRole('button', { name: 'Create issue', exact: true }).first().click();
   const dialog = page.getByRole('dialog', { name: 'Create issue', exact: true });
   const title = `Planned issue ${Date.now()}`;
   const values = {
      'Start date': day(0),
      'End date': day(2),
      'Due date': day(3),
      'Effort (man-days)': '1.25',
   };
   await open();
   await dialog.getByLabel('Issue title', { exact: true }).fill(title);
   for (const [label, value] of Object.entries(values))
      await dialog.getByLabel(label, { exact: true }).fill(value);
   await page.screenshot({ path: testInfo.outputPath('create-form.png') });
   await page.keyboard.press('Escape');
   await expect(dialog).toBeHidden();
   await open();
   // A typed day comes back in the account's own format. VI: Ngày đã gõ hiện lại theo định dạng của tài khoản.
   for (const [label, value] of Object.entries(values))
      await expect(dialog.getByLabel(label, { exact: true })).toHaveValue(
         label.endsWith('date') ? formatDay(value, 'en-US') : value
      );

   const saved = page.waitForResponse(
      (response) =>
         response.url().endsWith('/api/v1/issues') && response.request().method() === 'POST'
   );
   await dialog.getByRole('button', { name: 'Create issue', exact: true }).click();
   const { data } = await (await saved).json();
   made.push(`issues/${data.id}`);
   expect(data.team.id).toBe(fixture.team_id);
   expect(data.startDate).toContain(day(0));
   expect(data.targetDate).toContain(day(2));
   expect(data.dueDate).toContain(day(3));
   expect(data.estimatedEffort).toBe(1.25);
});
