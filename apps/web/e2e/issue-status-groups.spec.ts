import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';

// A request may still be in flight when a test ends; left alone it fails the whole run.
// VI: Có thể còn yêu cầu đang chạy khi test kết thúc; để nguyên thì nó làm hỏng cả lượt chạy.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('status groups open for work to do and finished issues load after open ones', async ({
   page,
   context,
}, testInfo) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   const workspace = `workspaceId=${fixture.workspace_id}`;
   const options = await (await context.request.get(`${api}/issues/options?${workspace}`)).json();
   const statusId = (name: string) =>
      options.data.statuses.find((status: { name: string }) => status.name === name).id;
   const created = await context.request.post(`${api}/projects`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         name: `Status groups ${Date.now()}`,
         identifier: `S${Date.now().toString(36).slice(-7).toUpperCase()}`,
      },
   });
   expect(created.ok(), await created.text()).toBeTruthy();
   const project = (await created.json()).data;
   const issues: string[] = [];
   try {
      // The finished issues are the newest, so created order alone would load them first.
      // VI: Issue đã xong là issue mới nhất, nên nếu chỉ theo ngày tạo thì chúng được tải trước.
      const names = ['Todo', 'Paused', 'Backlog', ...Array<string>(5).fill('Done')];
      for (const [index, name] of names.entries()) {
         const response = await context.request.post(`${api}/issues`, {
            data: {
               workspaceId: fixture.workspace_id,
               teamId: fixture.team_id,
               projectId: project.id,
               statusId: statusId(name),
               title: `${name} item ${index}`,
            },
         });
         expect(response.ok(), await response.text()).toBeTruthy();
         issues.push((await response.json()).data.id);
      }
      // Real pages and cursors, only smaller. VI: Trang và cursor thật, chỉ nhỏ hơn.
      let limit = 3;
      await page.route('**/api/v1/issues?**', async (route) => {
         const url = new URL(route.request().url());
         url.searchParams.set('limit', String(limit));
         await route.fulfill({ response: await route.fetch({ url: url.toString() }) });
      });
      const group = (name: string, count: number) =>
         page.getByRole('button', {
            name: `${name}, ${count} ${count === 1 ? 'issue' : 'issues'}`,
            exact: true,
         });
      const title = (text: string) => page.getByText(text, { exact: true });
      const list = `/${fixture.slug}/project/${project.id}/issues`;

      await page.goto(list);
      await expect(group('Todo', 1)).toHaveAttribute('aria-expanded', 'true');
      await expect(group('Backlog', 1)).toHaveAttribute('aria-expanded', 'true');
      await expect(group('Paused', 1)).toHaveAttribute('aria-expanded', 'false');
      await expect(group('Done', 5)).toHaveAttribute('aria-expanded', 'false');
      await expect(title('Todo item 0')).toBeVisible();
      await expect(title('Paused item 1')).toHaveCount(0);
      const footer = page.getByRole('contentinfo');
      await expect(footer).toContainText('3 of 8 issues loaded');
      // The side panel covers the whole project, not the loaded page.
      // VI: Panel bên phải tính trên toàn dự án, không phải trên trang đã tải.
      await expect(page.getByText('Completed', { exact: true }).locator('xpath=..')).toHaveText(
         'Completed5'
      );
      await page.screenshot({ path: testInfo.outputPath('status-groups.png') });

      // Loading more keeps what the person folded and opened.
      // VI: Tải thêm vẫn giữ các nhóm người dùng đã thu gọn và mở ra.
      await group('Todo', 1).click();
      await group('Paused', 1).click();
      await footer.getByRole('button', { name: 'Load more issues', exact: true }).click();
      await expect(footer).toContainText('6 of 8 issues loaded');
      await expect(group('Todo', 1)).toHaveAttribute('aria-expanded', 'false');
      await expect(group('Paused', 1)).toHaveAttribute('aria-expanded', 'true');
      await expect(group('Done', 5)).toHaveAttribute('aria-expanded', 'false');

      // Opening a group with nothing loaded fetches it, and it pages on its own.
      // VI: Mở nhóm chưa tải gì thì nhóm tự tải, và có phân trang riêng.
      await page.reload();
      await group('Done', 5).click();
      await expect(title('Done item 7')).toBeVisible();
      await expect(title('Done item 3')).toHaveCount(0);
      await page.getByRole('button', { name: 'Load more in Done (2 left)', exact: true }).click();
      await expect(title('Done item 3')).toBeVisible();
      await expect(group('Done', 5)).toBeVisible();
      await expect(footer).toHaveCount(0);

      // A status filter asks for that status, so its group is open.
      // VI: Lọc theo status là đang cần xem status đó, nên nhóm của nó mở sẵn.
      const filters = [
         { columnId: 'status', type: 'option', operator: 'is', values: [statusId('Done')] },
      ];
      await page.goto(`${list}?filters=${encodeURIComponent(JSON.stringify(filters))}`);
      await expect(group('Done', 5)).toHaveAttribute('aria-expanded', 'true');
      await expect(title('Done item 7')).toBeVisible();

      await page.goto(`${list}?group=assignee&subgroup=status`);
      await expect(group('Todo', 1)).toHaveAttribute('aria-expanded', 'true');
      await expect(group('Paused', 1)).toHaveAttribute('aria-expanded', 'false');
      await footer.getByRole('button', { name: 'Load more issues', exact: true }).click();
      await expect(group('Done', 3)).toHaveAttribute('aria-expanded', 'false');

      // On the Board too, a column of work to do fills itself; a finished one waits for its button.
      // VI: Ở Board cũng vậy: cột việc cần làm tự tải, cột đã xong chờ bấm nút.
      limit = 1;
      await page.goto(`${list}?layout=board&group=status&subgroup=none`);
      await expect(title('Todo item 0')).toBeVisible();
      await expect(
         page.getByRole('button', { name: 'Load more in Done (5 left)', exact: true })
      ).toBeVisible();

      limit = 3;
      await page.goto(`${list}?layout=list&group=status&completed=none`);
      await expect(group('Todo', 1)).toBeVisible();
      await expect(page.getByRole('button', { name: /^Done, / })).toHaveCount(0);
      await expect(footer).toHaveCount(0);
   } finally {
      for (const id of issues) await context.request.delete(`${api}/issues/${id}?${workspace}`);
      await context.request.delete(`${api}/projects/${project.id}?${workspace}`);
   }
});
