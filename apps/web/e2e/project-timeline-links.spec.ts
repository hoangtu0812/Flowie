import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   workspace_id: string;
   email: string;
   password: string;
   projectId: string;
   team_id: string;
};
const api = 'http://localhost:4000/api/v1';

// Dragging from one bar to another links the two issues, an overlap turns the arrow late, the shift
// button moves the waiting issue after its blocker, and the arrow can be removed (DTD-2217).
// VI: Kéo từ thanh này sang thanh kia sẽ nối hai issue, lịch chồng làm mũi tên báo muộn, nút dời đẩy
// VI: issue đang chờ ra sau issue chặn, và gỡ được mũi tên (DTD-2217).
test('project timeline links issues, shifts the waiting one and removes the link', async ({
   page,
   context,
}) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const create = async (title: string, dates: Partial<Record<string, string>>) => {
      const response = await context.request.post(`${api}/issues`, {
         data: {
            workspaceId: fixture.workspace_id,
            teamId: fixture.team_id,
            projectId: fixture.projectId,
            title: `${title} ${Date.now()}`,
            ...dates,
         },
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).data as { id: string; identifier: string };
   };
   const first = await create('Blocker', { startDate: '2026-11-02', targetDate: '2026-11-10' });
   const second = await create('Waiting', { startDate: '2026-11-05', targetDate: '2026-11-08' });
   const undated = await create('Unplanned', {});
   const overdue = await create('Overdue', { startDate: '2026-01-05', dueDate: '2026-01-09' });
   try {
      await page.goto(`/${fixture.slug}/project/${fixture.projectId}/timeline?from=2026-11-02`);
      const bar = (id: string) => page.getByRole('button', { name: new RegExp(`^${id} · `) });
      await expect(bar(second.identifier)).toHaveAccessibleName(/Nov 5 – Nov 8$/);

      // The column heading stays on screen and its edge resizes from the keyboard.
      // VI: Tiêu đề cột luôn trong khung và mép cột đổi độ rộng được bằng bàn phím.
      const edge = page.getByRole('separator', { name: 'Resize the issue column' });
      await expect(edge).toBeInViewport();
      const width = Number(await edge.getAttribute('aria-valuenow'));
      await edge.press('ArrowRight');
      await expect(edge).toHaveAttribute('aria-valuenow', String(width + 16));

      // Past its due date: the row counts the days, as the "Overdue" filter would.
      // VI: Quá due date: hàng đếm số ngày, đúng như bộ lọc "Overdue".
      await expect(
         page.locator(`[data-row-id="${overdue.id}"]`).getByText(/^\+\d+d$/)
      ).toBeVisible();

      await expect(bar(undated.identifier)).toHaveAccessibleName(/no dates$/);
      await page.getByRole('button', { name: /^Hide undated/ }).click();
      await expect(bar(undated.identifier)).toHaveCount(0);

      await page.locator(`[data-row-id="${first.id}"]`).hover();
      const dot = (await page.locator(`[data-link-from="${first.id}"]`).boundingBox())!;
      const target = (await page.locator(`[data-row-id="${second.id}"]`).boundingBox())!;
      await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
      await page.mouse.down();
      await page.mouse.move(dot.x + 40, target.y + target.height / 2, { steps: 5 });
      await page.mouse.up();
      const arrow = page.locator(`[aria-label="${first.identifier} blocks ${second.identifier}"]`);
      await expect(arrow).toHaveAttribute('data-dependency', 'late');

      await page.getByRole('button', { name: 'Shift 1 dependent' }).click();
      await expect(bar(second.identifier)).toHaveAccessibleName(/Nov 11 – Nov 14$/);
      await expect(arrow).toHaveAttribute('data-dependency', 'ok');

      // A real click on the line itself. VI: Bấm thật lên chính đường nối.
      const point = await arrow.evaluate((path) => {
         const line = path as SVGPathElement;
         const at = line.getPointAtLength(line.getTotalLength() / 2);
         const screen = new DOMPoint(at.x, at.y).matrixTransform(line.getScreenCTM()!);
         return { x: screen.x, y: screen.y };
      });
      await page.mouse.click(point.x, point.y);
      await page
         .getByRole('button', {
            name: `Remove link: ${first.identifier} blocks ${second.identifier}`,
         })
         .click();
      await expect(arrow).toHaveCount(0);
   } finally {
      for (const issue of [first, second, undated, overdue])
         await context.request.delete(
            `${api}/issues/${issue.id}?workspaceId=${fixture.workspace_id}`
         );
   }
});
