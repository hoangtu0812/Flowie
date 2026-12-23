import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';

async function createIssue(context: BrowserContext, data: Record<string, unknown>) {
   const response = await context.request.post(`${api}/issues`, {
      data: { workspaceId: fixture.workspace_id, teamId: fixture.team_id, ...data },
   });
   expect(response.ok(), await response.text()).toBeTruthy();
   return (await response.json()).data as { id: string; identifier: string; title: string };
}
const remove = (context: BrowserContext, id: string) =>
   context.request.delete(`${api}/issues/${id}?workspaceId=${fixture.workspace_id}`);
const box = async (locator: Locator) => (await locator.boundingBox())!;

/** Nothing on the page or in the given row is cut off sideways. VI: Không có gì bị cắt theo chiều ngang. */
async function expectWithin(page: Page, locators: Locator[], width: number) {
   expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width
   );
   for (const locator of locators) {
      const { x, width: size } = await box(locator);
      expect(x, String(locator)).toBeGreaterThanOrEqual(0);
      expect(x + size, String(locator)).toBeLessThanOrEqual(width);
   }
}

test.beforeEach(async ({ page }) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.waitForLoadState('networkidle');
});

test('creating an issue marks a missing title and links to the new issue', async ({
   page,
   context,
}, testInfo) => {
   await page.goto(`/${fixture.slug}/my-issues`);
   await page.getByRole('button', { name: 'Create issue', exact: true }).first().click();
   const dialog = page.getByRole('dialog', { name: 'Create issue', exact: true });
   const title = dialog.getByLabel('Issue title', { exact: true });
   const submit = dialog.getByRole('button', { name: 'Create issue', exact: true });
   await title.fill('   ');
   await submit.click();
   await expect(dialog.getByRole('alert')).toHaveText('Title is required');
   await expect(title).toHaveAttribute('aria-invalid', 'true');
   await expect(title).toBeFocused();
   await page.screenshot({ path: testInfo.outputPath('title-required.png') });
   const name = `Linked from toast ${Date.now()}`;
   await title.fill(name);
   await expect(dialog.getByRole('alert')).toHaveCount(0);

   const saved = page.waitForResponse(
      (response) =>
         response.url().endsWith('/api/v1/issues') && response.request().method() === 'POST'
   );
   await submit.click();
   const { data } = await (await saved).json();
   try {
      await expect(page.getByText(`${data.identifier} · ${name}`, { exact: true })).toBeVisible();
      await page.waitForTimeout(500);
      await page.screenshot({ path: testInfo.outputPath('created-toast.png') });
      await page.getByRole('button', { name: 'Open issue', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/issue/${data.identifier}`));
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
   } finally {
      await remove(context, data.id);
   }
});

test('the issue page keeps work first, folds SLA and time log, and does not jump', async ({
   page,
   context,
}, testInfo) => {
   const issue = await createIssue(context, {
      title: `Page layout ${Date.now()}`,
      projectId: fixture.projectId,
      startDate: '2030-12-03',
      targetDate: '2030-12-09',
      estimatedEffort: 12.25,
   });
   // Hold the document list back to see what its arrival does to the rest of the page.
   // VI: Giữ danh sách tài liệu lại để xem khi nó về thì phần còn lại của trang có dịch không.
   let release = () => {};
   const held = new Promise<void>((resolve) => (release = resolve));
   await page.route(
      (url) => url.pathname.endsWith('/documents/issue-links'),
      async (route) => {
         await held;
         await route.continue();
      }
   );
   try {
      await page.goto(`/${fixture.slug}/issue/${issue.identifier}`);
      const documents = page.getByRole('region', { name: 'Related documents', exact: true });
      const sla = page.getByRole('region', { name: 'Issue SLA', exact: true });
      const time = page.getByRole('region', { name: 'Time log', exact: true });
      const comment = page.getByRole('textbox', { name: 'Comment', exact: true });
      await expect(time.getByText('No time logged yet.').first()).toBeVisible();
      await expect(sla.getByText('Loading SLA…')).toHaveCount(0);
      await page.waitForTimeout(500);
      await expect(documents.getByText('This task has no FDS/TDS yet.')).toHaveCount(0);
      const before = (await box(sla)).y;
      release();
      await expect(documents.getByText('This task has no FDS/TDS yet.')).toBeVisible();
      expect((await box(sla)).y).toBe(before);

      const subIssues = page.getByRole('button', { name: /Add sub-issue/i }).first();
      const order = [subIssues, documents, sla, time, comment];
      const tops = await Promise.all(order.map(async (locator) => (await box(locator)).y));
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
      expect((await box(sla)).height).toBeLessThan(40);
      expect((await box(time)).height).toBeLessThan(40);

      // Schedule and effort show in full in the sidebar. VI: Lịch và effort hiện đủ ở sidebar.
      const aside = page.locator('aside');
      for (const text of [/Dec 3, 2030 → Dec 9, 2030/, /Est 12\.25/]) {
         const value = aside.getByText(text);
         await expect(value).toBeVisible();
         expect(await value.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(
            true
         );
      }
      for (const name of ['AI', 'Diffs'])
         await expect(aside.getByRole('button', { name, exact: true })).toHaveAttribute(
            'aria-expanded',
            'false'
         );
      await aside.getByRole('button', { name: 'Diffs', exact: true }).click();
      await expect(aside.getByText(/No linked pull requests/)).toBeVisible();
      await page.screenshot({
         animations: 'disabled',
         path: testInfo.outputPath('detail.png'),
         fullPage: true,
      });

      await time.getByRole('button', { name: /^Time log/ }).click();
      await time.getByLabel('Hours', { exact: true }).fill('1.5');
      await time.getByRole('button', { name: 'Log time', exact: true }).click();
      await expect(time.getByRole('listitem')).toHaveCount(1);
      await time.getByRole('button', { name: /^Time log/ }).click();
      await expect(time.getByRole('button', { name: 'Time log 1.5 h', exact: true })).toBeVisible();
   } finally {
      release();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await remove(context, issue.id);
   }
});

test('issues stay usable on a 375px phone', async ({ page, context }, testInfo) => {
   const width = 375;
   const issue = await createIssue(context, {
      title: `Phone row with a title long enough to need the whole first line ${Date.now()}`,
      projectId: fixture.projectId,
      assigneeId: fixture.userId,
      dueDate: '2030-12-15',
   });
   try {
      await page.setViewportSize({ width, height: 812 });
      await page.goto(`/${fixture.slug}/my-issues`);
      const link = page.getByRole('link', { name: issue.title, exact: true });
      await link.scrollIntoViewIfNeeded();
      const row = page.locator('[data-slot="context-menu-trigger"]').filter({ has: link });
      const status = row.getByRole('combobox', { name: /^Status:/ });
      const due = row.getByTitle('Edit due date');
      await expect(due).toHaveText('Dec 15, 2030');
      await expectWithin(page, [link, status, due], width);
      const [linkBox, statusBox, dueBox] = [await box(link), await box(status), await box(due)];
      expect(statusBox.y).toBeGreaterThanOrEqual(linkBox.y + linkBox.height - 1);
      expect(Math.abs(statusBox.y - dueBox.y)).toBeLessThan(6);
      const scroller = await link.evaluate((node) => {
         let current: HTMLElement | null = node as HTMLElement;
         let wide = 0;
         while ((current = current.parentElement))
            wide = Math.max(wide, current.scrollWidth - current.clientWidth);
         return wide;
      });
      expect(scroller).toBeLessThanOrEqual(1);
      await expectWithin(
         page,
         [
            page.getByRole('button', { name: 'Display', exact: true }),
            page.getByRole('button', { name: 'Filter', exact: true }).first(),
            page.getByRole('button', { name: 'Assigned', exact: true }),
         ],
         width
      );
      await page.screenshot({ path: testInfo.outputPath('phone-list.png') });

      const project = `/${fixture.slug}/project/${fixture.projectId}`;
      await page.goto(`${project}/issues`);
      await expect(link).toBeVisible();
      await expectWithin(
         page,
         [
            page.getByRole('link', { name: 'Issues', exact: true }).last(),
            page.getByRole('button', { name: 'Display', exact: true }),
            page.getByRole('button', { name: 'Toggle side panel', exact: true }),
            page.getByRole('button', { name: 'Issue actions', exact: true }),
         ],
         width
      );
      const tab = page.locator('a[aria-current="page"]').filter({ hasText: /^Issues$/ });
      await expect
         .poll(() =>
            tab.evaluate((node) => {
               const [own, row] = [node, node.parentElement!].map((n) => n.getBoundingClientRect());
               return own.left >= row.left - 1 && own.right <= row.right + 1;
            })
         )
         .toBe(true);
      await page.screenshot({ path: testInfo.outputPath('phone-project.png') });

      await page.goto(`/${fixture.slug}/issue/${issue.identifier}`);
      const dueRow = page.getByRole('button', { name: /^Due date/ });
      await expectWithin(
         page,
         [
            page.getByRole('combobox', { name: /^Status:/ }),
            page.getByRole('button', { name: /^Assignee/ }),
            dueRow,
         ],
         width
      );
      expect((await box(dueRow)).y).toBeLessThan(500);
      await page.screenshot({ path: testInfo.outputPath('phone-detail.png') });
      await dueRow.click();
      await page.locator('[data-slot="popover-content"]').getByRole('textbox').fill('12/20/2030');
      await expect(dueRow).toContainText('Dec 20, 2030');
   } finally {
      await remove(context, issue.id);
   }
});
