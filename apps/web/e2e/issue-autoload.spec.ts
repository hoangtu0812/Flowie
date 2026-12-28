import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';
const workspace = `workspaceId=${fixture.workspace_id}`;

test.beforeEach(async ({ page }) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
});
// A request may still be in flight when a test ends; left alone it fails the whole run.
// VI: Có thể còn yêu cầu đang chạy khi test kết thúc; để nguyên thì nó làm hỏng cả lượt chạy.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('a long list loads on while it is scrolled, keeps its place, and offers a retry', async ({
   page,
   context,
}, testInfo) => {
   test.setTimeout(120_000);
   const stamp = Date.now();
   const created = await context.request.post(`${api}/projects`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         name: `Autoload ${stamp}`,
         identifier: `A${stamp.toString(36).slice(-7).toUpperCase()}`,
      },
   });
   expect(created.ok(), await created.text()).toBeTruthy();
   const project = (await created.json()).data;
   const options = await (await context.request.get(`${api}/issues/options?${workspace}`)).json();
   const todo = options.data.statuses.find(({ name }: { name: string }) => name === 'Todo').id;
   const issues: string[] = [];
   try {
      // The urgent ones are the oldest, so they come last yet stand in the group above.
      // VI: Các issue urgent cũ nhất nên tải sau cùng, nhưng nằm ở nhóm phía trên.
      for (let index = 0; index < 60; index += 1) {
         const response = await context.request.post(`${api}/issues`, {
            data: {
               workspaceId: fixture.workspace_id,
               teamId: fixture.team_id,
               projectId: project.id,
               statusId: todo,
               priority: index < 20 ? 'URGENT' : 'LOW',
               title: `Long list ${index}`,
            },
         });
         expect(response.ok(), await response.text()).toBeTruthy();
         issues.push((await response.json()).data.id);
      }
      // Real pages and cursors, only smaller; the last page fails once, and is slow.
      // VI: Trang và cursor thật, chỉ nhỏ hơn; trang cuối lỗi một lần, và chậm.
      let pages = 0;
      await page.route('**/api/v1/issues?**', async (route) => {
         const url = new URL(route.request().url());
         url.searchParams.set('limit', '20');
         const next =
            url.searchParams.has('cursor') && url.searchParams.get('group') === 'priority';
         if (next) pages += 1;
         if (next && pages === 2) return route.fulfill({ status: 503, json: { message: 'Busy.' } });
         const response = await route.fetch({ url: url.toString() });
         if (pages > 2) await new Promise((resolve) => setTimeout(resolve, 500));
         await route.fulfill({ response });
      });
      const group = (name: string, count: number) =>
         page.getByRole('button', { name: `${name}, ${count} issues`, exact: true });
      const list = page.locator('[data-issue-scroll]');
      const rows = page.getByText(/^Long list \d+$/);
      const footer = page.getByRole('contentinfo');

      // The totals are the real ones from the first page on, and the count is in sight.
      // VI: Tổng là số thật ngay từ trang đầu, và số đã tải nằm trong tầm nhìn.
      await page.goto(
         `/${fixture.slug}/project/${project.id}/issues?group=priority&subgroup=assignee`
      );
      await expect(group('Low', 40)).toBeVisible({ timeout: 30_000 });
      await expect(group('Urgent', 20)).toBeVisible();
      await expect(group('No assignee', 40)).toBeVisible();
      await expect(footer).toContainText('40 of 60 issues loaded');
      await expect(footer).toBeInViewport({ ratio: 1 });
      await expect(rows).toHaveCount(40);
      await page.screenshot({ path: testInfo.outputPath('autoload.png') });
      expect(pages).toBe(1);

      // Scrolling near the end asks for the next page; it failed, so nothing is asked again until
      // the button. VI: Cuộn gần cuối thì gọi trang tiếp; trang đó lỗi nên không gọi lại tới khi bấm nút.
      await list.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await expect(footer.getByRole('alert')).toContainText('Busy.');
      await expect(rows).toHaveCount(40);
      expect(pages).toBe(2);

      // The urgent issues are added above; the row in the middle never moves.
      // VI: Các issue urgent được thêm phía trên; dòng ở giữa không hề di chuyển.
      const moved = list.evaluate(async (element) => {
         const box = element.getBoundingClientRect();
         const row = document.elementFromPoint(box.x + 300, box.y + box.height / 2)!;
         const start = row.getBoundingClientRect().top;
         const before = element.scrollHeight;
         let height = before;
         let most = 0;
         let after = 0;
         const measure = () =>
            (most = Math.max(most, Math.abs(row.getBoundingClientRect().top - start)));
         // The list puts a new height right between a frame's callbacks and its paint, so only what
         // is painted counts. VI: Danh sách chỉnh chiều cao mới giữa callback của khung hình và lúc vẽ,
         // nên chỉ tính những gì được vẽ ra.
         new ResizeObserver(() => {
            height = element.scrollHeight;
            measure();
         }).observe(element.firstElementChild!);
         while (after < 40) {
            await new Promise(requestAnimationFrame);
            if (element.scrollHeight === height) measure();
            if (height > before + 500) after += 1;
         }
         return most;
      });
      await footer.getByRole('button', { name: 'Retry more issues', exact: true }).click();
      await expect(footer.getByRole('button', { name: 'Loading more issues…' })).toBeDisabled();
      expect(await moved).toBeLessThan(3);
      await expect(footer).toHaveText('60 issues');
      await expect(rows).toHaveCount(60);
      expect(new Set(await rows.allTextContents()).size).toBe(60);
      await expect(group('Urgent', 20)).toBeVisible();

      // A group opened by hand is not held back like rows that load: its own rows come into sight.
      // VI: Nhóm người dùng tự mở không bị giữ lại như các dòng tự tải: các dòng của nó hiện ra ngay.
      await list.evaluate((element) => element.scrollTo(0, 20));
      // Clicked on its name: the button is as wide as all columns, and to reach its middle Firefox
      // scrolls the list sideways, away from the titles.
      // VI: Bấm vào tên nhóm: nút rộng bằng tất cả các cột, và để tới giữa nút thì Firefox cuộn ngang
      // VI: danh sách, làm khuất cột tiêu đề.
      const name = { position: { x: 40, y: 20 } };
      await group('Urgent', 20).click(name);
      await expect(rows).toHaveCount(40);
      await group('Urgent', 20).click(name);
      await expect(rows).toHaveCount(60);
      await expect(page.getByText('Long list 18', { exact: true })).toBeInViewport();
   } finally {
      for (const id of issues) await context.request.delete(`${api}/issues/${id}?${workspace}`);
      await context.request.delete(`${api}/projects/${project.id}?${workspace}`);
   }
});

test('every page with an issue list says how much of it is loaded, in sight', async ({ page }) => {
   // One issue and no more, so the list stays partial. VI: Chỉ một issue, nên danh sách luôn còn thiếu.
   let given = false;
   await page.route('**/api/v1/issues?**', async (route) => {
      const url = new URL(route.request().url());
      if (given && url.searchParams.has('cursor')) return;
      given = true;
      url.searchParams.set('limit', '1');
      await route.fulfill({ response: await route.fetch({ url: url.toString() }) });
   });
   for (const path of [
      'team/GEN/all',
      'my-issues?tab=created',
      `project/${fixture.projectId}/issues`,
      `profiles/${fixture.userId}?tab=created`,
   ])
      for (const layout of ['list', 'board']) {
         given = false;
         const query = `layout=${layout}&group=assignee&subgroup=none`;
         await page.goto(`/${fixture.slug}/${path}${path.includes('?') ? '&' : '?'}${query}`);
         const footer = page.getByRole('contentinfo');
         await expect(footer, path).toContainText(/1 of \d+ issues loaded/);
         await expect(footer, path).toBeInViewport({ ratio: 1 });
      }
});
