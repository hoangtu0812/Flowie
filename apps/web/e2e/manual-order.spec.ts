import { expect, test, type Page, type Locator } from '@playwright/test';
import { readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';
let createdIssueIds: string[] = [];

// Cleanup has its own budget so a timed-out drag cannot leave children on the shared fixture.
// VI: Dọn dữ liệu có ngân sách riêng để thao tác kéo hết giờ không để lại task con trên fixture dùng chung.
test.afterEach(async ({ context }) => {
   test.setTimeout(30000);
   const ids = createdIssueIds;
   createdIssueIds = [];
   for (const id of ids.reverse()) {
      const response = await context.request.delete(
         `${api}/issues/${id}?workspaceId=${fixture.workspace_id}`
      );
      expect(response.ok()).toBeTruthy();
   }
   // The shared parent goes back to the default sub-issue sort.
   // VI: Issue cha dùng chung trở về cách sắp sub-issue mặc định.
   await context.request.patch(
      `${api}/issues/${fixture.issues[0].id}?workspaceId=${fixture.workspace_id}`,
      { data: { subIssueSort: 'identifier-asc' } }
   );
});

test.beforeEach(async ({ page }) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
});
async function manual(page: Page) {
   await page.getByRole('button', { name: /^Display(?: options)?$/ }).click();
   await page
      .getByRole('combobox')
      .filter({ hasText: /Priority|Start date|Created|Title/ })
      .first()
      .click();
   await page.getByRole('option', { name: 'Manual', exact: true }).click();
   await page.keyboard.press('Escape');
}

async function dragRow(page: Page, handle: Locator, target: Locator, after = true) {
   await expect(page.locator('[data-dnd-dropping]')).toHaveCount(0);
   await expect(handle).toHaveAttribute('aria-roledescription', /.+/);
   // Earlier specs lengthen the shared fixture issue, so the rows can start below the viewport,
   // where a raw mouse press at their coordinates reaches nothing.
   // VI: Các spec trước làm issue fixture dùng chung dài ra, nên hàng có thể nằm dưới viewport,
   // VI: nơi thao tác chuột thô theo toạ độ không chạm vào phần tử nào.
   // Centring the target keeps the drop point clear of dnd-kit's auto-scroll zone at the edges.
   // VI: Đưa hàng đích vào giữa viewport để điểm thả tránh vùng tự cuộn ở mép của dnd-kit.
   await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
   await handle.scrollIntoViewIfNeeded();
   const from = (await handle.boundingBox())!;
   const targetId = await target.getAttribute('data-order-id');
   await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
   await page.mouse.down();
   await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 4 });
   await expect(page.locator('[data-dnd-placeholder]')).toBeVisible();
   // The row's collision detector swaps only while the pointer is past the target's middle and
   // still inside it. Aim a quarter of the target's height inside that band, measured after the
   // drag has started: a point 2px from the edge, measured before, missed the target whenever the
   // page settled by a few pixels. Each retry measures again; once the rows have swapped, the
   // same point lies on the near side of the target's middle and cannot swap them back.
   // VI: Detector của hàng chỉ đổi chỗ khi con trỏ đã qua điểm giữa hàng đích và vẫn nằm trong
   // VI: hàng đó. Nhắm vào điểm cách điểm giữa một phần tư chiều cao, đo sau khi đã bắt đầu kéo:
   // VI: điểm cách mép 2px đo từ trước sẽ trượt khỏi hàng đích mỗi khi trang xê dịch vài pixel.
   // VI: Mỗi lần thử đều đo lại; khi hai hàng đã đổi chỗ, cùng điểm đó nằm phía gần của điểm
   // VI: giữa hàng đích nên không thể đổi ngược lại.
   await expect(async () => {
      const to = (await target.boundingBox())!;
      await page.mouse.move(to.x + 80, to.y + to.height * (after ? 0.75 : 0.25), { steps: 6 });
      await expect
         .poll(
            () =>
               handle.evaluate(
                  (el, args) => {
                     const source = el.closest('[data-order-id]')!;
                     const target = document.querySelector(
                        `[data-order-id="${args.id}"]:not([data-dnd-placeholder])`
                     )!;
                     return Boolean(
                        source.compareDocumentPosition(target) &
                        (args.after
                           ? Node.DOCUMENT_POSITION_PRECEDING
                           : Node.DOCUMENT_POSITION_FOLLOWING)
                     );
                  },
                  { id: targetId, after }
               ),
            { timeout: 2000 }
         )
         .toBe(true);
   }).toPass({ timeout: 10000 });
   await page.mouse.up();
}

test('manual issue order supports drag, keyboard and reload', async ({ page }, testInfo) => {
   await page.goto(`/${fixture.slug}/issues`);
   await expect(
      page.getByRole('link', { name: fixture.issues[0].title, exact: true })
   ).toBeVisible();
   await expect(page.getByRole('button', { name: /^Reorder / })).toHaveCount(0);
   await manual(page);
   // Count only the rows this fixture seeded. The issues list shows everything
   // in the project, so an issue another spec failed to clean up is counted here
   // too and fails a test that never touched it — which is how a timeout in
   // epic-type on one browser project broke this one on the next.
   // VI: Chỉ đếm những dòng do fixture này tạo. Danh sách issue hiển thị mọi thứ
   // trong project, nên một issue mà spec khác không dọn kịp cũng bị đếm vào đây
   // và làm hỏng một test không hề liên quan — đúng cách mà một lần timeout của
   // epic-type ở project trình duyệt này làm hỏng test này ở project kế tiếp.
   const seeded = (fixture.issues as { id: string }[]).map((item) => item.id);
   const rows = page.locator(seeded.map((id) => `[data-order-id="${id}"]`).join(','));
   await expect(rows).toHaveCount(seeded.length);
   const ids = await rows.evaluateAll((items) =>
      items.map((item) => item.getAttribute('data-order-id'))
   );
   const source = fixture.issues.find((item: { id: string }) => item.id === ids[1]);
   const target = rows.first();
   const saved = page.waitForResponse(
      (response) =>
         response.url().endsWith('/manual-order') && response.request().method() === 'POST'
   );
   const dragHandle = page.getByRole('button', {
      name: `Reorder ${source.identifier}`,
      exact: true,
   });
   const from = (await dragHandle.boundingBox())!,
      to = (await target.boundingBox())!;
   await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
   await page.mouse.down();
   await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 4 });
   await expect(page.locator('[data-dnd-placeholder]')).toBeVisible();
   const placeholder = await page.locator('[data-dnd-placeholder]').boundingBox();
   expect(placeholder!.height).toBeGreaterThanOrEqual(44);
   await page.screenshot({ path: testInfo.outputPath('manual-placeholder.png'), fullPage: true });
   await page.mouse.move(to.x + 80, to.y + 2, { steps: 12 });
   // Rows swap on the frame after the pointer moves; releasing sooner keeps the old order.
   // VI: Hàng đổi chỗ ở frame sau khi con trỏ di chuyển; thả sớm hơn sẽ giữ thứ tự cũ.
   await expect(
      page.locator('[data-order-id]:not([data-dnd-placeholder])').first()
   ).toHaveAttribute('data-order-id', source.id);
   await page.mouse.up();
   expect((await saved).ok()).toBeTruthy();
   await expect(rows.first()).toHaveAttribute('data-order-id', source.id);
   await page.reload();
   await expect(rows.first()).toHaveAttribute('data-order-id', source.id);
   await expect(page.getByRole('button', { name: /^Move (up|down) / })).toHaveCount(0);
   const handle = page.getByRole('button', { name: `Reorder ${source.identifier}`, exact: true });
   await expect(page.locator('[data-dnd-dropping]')).toHaveCount(0);
   await handle.focus();
   await handle.press('Space');
   await handle.press('ArrowDown');
   await handle.press('Space');
   await expect(rows.first()).toHaveAttribute('data-order-id', ids[0]!);
   await page.screenshot({ path: testInfo.outputPath('manual-issues.png'), fullPage: true });
});

test('manual project order persists after keyboard moves', async ({ page, context }) => {
   const response = await context.request.post(`${api}/projects`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         name: 'Another order project',
         identifier: `O${Date.now().toString(36).slice(-7).toUpperCase()}`,
      },
   });
   expect(response.ok()).toBeTruthy();
   const project = (await response.json()).data;
   try {
      await page.goto(`/${fixture.slug}/projects`);
      await manual(page);
      const rows = page.locator('[data-order-id]');
      await expect(rows).toHaveCount(2);
      const id = await rows.last().getAttribute('data-order-id');
      await page
         .getByRole('button', {
            name: `Reorder ${id === project.id ? project.name : 'Regression project'}`,
            exact: true,
         })
         .focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Space');
      await expect(rows.first()).toHaveAttribute('data-order-id', id!);
      await page.reload();
      await expect(rows.first()).toHaveAttribute('data-order-id', id!);
      const target = rows.last();
      const saved = page.waitForResponse(
         (response) =>
            response.url().endsWith('/manual-order') && response.request().method() === 'POST'
      );
      await dragRow(
         page,
         page.getByRole('button', {
            name: `Reorder ${id === project.id ? project.name : 'Regression project'}`,
            exact: true,
         }),
         target
      );
      expect((await saved).ok()).toBeTruthy();
      await expect(rows.last()).toHaveAttribute('data-order-id', id!);
   } finally {
      await context.request.delete(
         `${api}/projects/${project.id}?workspaceId=${fixture.workspace_id}`
      );
   }
});

test('sub-issues reorder among siblings and retain nested children', async ({ page, context }) => {
   const ids = createdIssueIds;
   const create = async (title: string, parentIssueId: string) => {
      const response = await context.request.post(`${api}/issues`, {
         data: {
            workspaceId: fixture.workspace_id,
            teamId: fixture.team_id,
            projectId: fixture.projectId,
            parentIssueId,
            title,
         },
      });
      expect(response.ok()).toBeTruthy();
      const issue = (await response.json()).data;
      ids.push(issue.id);
      return issue;
   };
   {
      const parent = fixture.issues[0];
      const a = await create('Manual child A', parent.id),
         b = await create('Manual child B', parent.id);
      const nested = await create('Manual grandchild', a.id);
      const nested2 = await create('Manual grandchild two', a.id);
      const options = (
         await (
            await context.request.get(
               `${api}/issues/options?workspaceId=${fixture.workspace_id}&teamId=${fixture.team_id}`
            )
         ).json()
      ).data;
      const done = options.statuses.find(
         (status: { category: string }) => status.category === 'COMPLETED'
      );
      expect(done).toBeTruthy();
      expect(
         (
            await context.request.patch(
               `${api}/issues/${b.id}?workspaceId=${fixture.workspace_id}`,
               { data: { statusId: done.id } }
            )
         ).ok()
      ).toBeTruthy();
      // Sub-issues sort by Issue ID by default (DTD-1565); dragging is offered under Manual only.
      // VI: Sub-issue mặc định sắp theo Issue ID (DTD-1565); chỉ chế độ Manual mới cho kéo thả.
      expect(
         (
            await context.request.patch(
               `${api}/issues/${parent.id}?workspaceId=${fixture.workspace_id}`,
               { data: { subIssueSort: 'manual' } }
            )
         ).ok()
      ).toBeTruthy();
      await page.goto(`/${fixture.slug}/issue/${parent.identifier}`);
      const rows = page.getByTestId('sub-issue-row');
      await expect(rows).toHaveCount(4);
      const order = await rows.allTextContents();
      const rootOrder = order.filter(
         (text) => text.includes(a.identifier) || text.includes(b.identifier)
      );
      const moved = rootOrder[1].includes(b.identifier) ? b : a;
      await expect(page.locator('[data-dnd-dropping]')).toHaveCount(0);
      const keyboardHandle = page.getByRole('button', {
         name: `Reorder ${moved.identifier}`,
         exact: true,
      });
      // dnd-kit writes the handle's role description once it has registered the
      // row, and its keyboard sensor answers nothing before that. Pressing
      // straight after focus sent the whole sequence into a row that was not
      // draggable yet: the pick-up never happened, the order never changed, and
      // the failure read as a missing feature rather than a race. The same
      // guard already protects the pointer path in dragRow.
      // VI: dnd-kit ghi role description của tay cầm khi đã đăng ký xong hàng đó,
      // VI: và bộ cảm biến bàn phím của nó không đáp lại gì trước thời điểm ấy.
      // VI: Bấm ngay sau khi focus sẽ gửi cả chuỗi phím vào một hàng chưa kéo
      // VI: được: thao tác nhấc lên không xảy ra, thứ tự không đổi, và lỗi hiện
      // VI: ra như thiếu tính năng chứ không phải tranh chấp thời điểm. Đường đi
      // VI: bằng chuột trong dragRow vốn đã được chính bước canh này bảo vệ.
      await expect(keyboardHandle).toHaveAttribute('aria-roledescription', /.+/);
      // Each key is a separate step for dnd-kit: the pick-up starts the drag a
      // frame later, the arrow moves the row a frame after that, and the drop
      // commits whatever index the row holds at that moment. Pressing the three
      // keys back to back let WebKit drop before the move landed, so the order
      // never changed. Wait for each step to show before the next key.
      // VI: Mỗi phím là một bước riêng với dnd-kit: nhấc lên bắt đầu kéo ở khung
      // VI: hình sau, mũi tên dời hàng ở khung hình kế tiếp, và thả sẽ lưu đúng vị
      // VI: trí hàng đang có lúc đó. Bấm liền ba phím khiến WebKit thả trước khi
      // VI: hàng kịp dời, nên thứ tự không đổi. Chờ từng bước hiện ra rồi mới bấm
      // VI: phím tiếp theo.
      await keyboardHandle.press('Space');
      await expect(page.locator('[data-dnd-dragging]')).not.toHaveCount(0);
      await keyboardHandle.press('ArrowUp');
      await expect(rows.first()).toContainText(moved.identifier);
      await keyboardHandle.press('Space');
      await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
      await expect(page.locator('[data-dnd-dropping]')).toHaveCount(0);
      await expect(rows.first()).toContainText(moved.identifier);
      await page.reload();
      await expect(rows.first()).toContainText(moved.identifier);
      const other = moved.id === a.id ? b : a;
      const target = page.locator(`[data-order-id="${other.id}"]`);
      const saved = page.waitForResponse(
         (response) =>
            response.url().endsWith('/manual-order') && response.request().method() === 'POST'
      );
      await dragRow(
         page,
         page.getByRole('button', { name: `Reorder ${moved.identifier}`, exact: true }),
         target
      );
      expect((await saved).ok()).toBeTruthy();
      await expect(rows.first()).toContainText(other.identifier);
      await page.reload();
      await expect(rows.first()).toContainText(other.identifier);
      // The test always drags the childless row across the expanded one, whichever comes first.
      // VI: Test luôn kéo hàng không có con qua hàng đang mở con, dù hàng nào đứng trước.
      const crossed = page.waitForResponse(
         (response) =>
            response.url().endsWith('/manual-order') && response.request().method() === 'POST'
      );
      await dragRow(
         page,
         page.getByRole('button', { name: `Reorder ${b.identifier}`, exact: true }),
         page.locator(`[data-order-id="${a.id}"]`),
         other.id === b.id
      );
      expect((await crossed).ok()).toBeTruthy();
      await expect(rows.first()).toContainText(moved.identifier);
      const detail = (
         await (
            await context.request.get(
               `${api}/issues/${nested.id}?workspaceId=${fixture.workspace_id}`
            )
         ).json()
      ).data;
      expect(detail.parentIssueId).toBe(a.id);
      const grandchildren = rows.filter({ hasText: /Manual grandchild/ });
      const grandchildOrder = await grandchildren.allTextContents();
      const lastGrandchild = grandchildOrder[1].includes(nested2.identifier) ? nested2 : nested;
      const nestedSaved = page.waitForResponse(
         (r) => r.url().endsWith('/manual-order') && r.request().method() === 'POST'
      );
      await expect(page.locator('[data-dnd-dropping]')).toHaveCount(0);
      await page
         .getByRole('button', { name: `Reorder ${lastGrandchild.identifier}`, exact: true })
         .focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Space');
      expect((await nestedSaved).ok()).toBeTruthy();
      await expect(grandchildren.first()).toContainText(lastGrandchild.identifier);
      await page.reload();
      await expect(grandchildren.first()).toContainText(lastGrandchild.identifier);
      expect(
         (
            await context.request
               .get(`${api}/issues/${nested2.id}?workspaceId=${fixture.workspace_id}`)
               .then((r) => r.json())
         ).data.parentIssueId
      ).toBe(a.id);
      await expect(page.locator('[data-dnd-dropping]')).toHaveCount(0);
      const sorter = page.getByRole('combobox', { name: 'Sort sub-issues', exact: true });
      const aFirst =
         options.statuses.findIndex((status: { id: string }) => status.id === a.status.id) <
         options.statuses.findIndex((status: { id: string }) => status.id === done.id);
      for (const [option, first] of [
         ['Issue ID ascending', a.identifier],
         ['Issue ID descending', b.identifier],
         ['Status ascending', aFirst ? a.identifier : b.identifier],
         ['Status descending', aFirst ? b.identifier : a.identifier],
      ]) {
         await sorter.click();
         await page.getByRole('option', { name: option, exact: true }).click();
         await expect(rows.first()).toContainText(first);
         await expect(page.getByRole('button', { name: /^Reorder / })).toHaveCount(0);
      }
      await sorter.click();
      await page.getByRole('option', { name: 'Sort: Manual', exact: true }).click();
      const handles = page.getByRole('button', { name: /^Reorder / });

      await expect(handles).toHaveCount(4);
      let writes = 0;
      page.on('request', (r) => {
         if (r.url().endsWith('/manual-order') && r.method() === 'POST') writes++;
      });
      await handles.first().focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Escape');
      expect(writes).toBe(0);
   }
});
