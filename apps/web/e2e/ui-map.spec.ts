import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';

// The UI Map tab draws a repository's screens with arrows from `data-goto`, and its player follows
// a click on a `data-goto` element inside the sandboxed screen to the next screen (DTD-1107).
// VI: Tab UI Map vẽ các màn hình của repository kèm mũi tên từ `data-goto`, và trình chạy đi theo
// VI: cú bấm vào phần tử `data-goto` trong màn hình sandbox sang màn hình kế tiếp (DTD-1107).
test('UI Map shows screens, arrows and follows data-goto in the player', async ({
   page,
   context,
}) => {
   test.setTimeout(90000);
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const query = `workspaceId=${fixture.workspace_id}`;
   const suffix = Date.now().toString(36);
   const repository = await context.request.post(`${api}/agent-runs/repositories?${query}`, {
      data: {
         projectId: fixture.projectId,
         name: `UI map ${suffix}`,
         repositoryUrl: `https://example.test/ui-map-${suffix}.git`,
         baseBranch: 'main',
      },
   });
   expect(repository.ok(), await repository.text()).toBeTruthy();
   const repositoryId = (await repository.json()).data.id;
   try {
      const screens = await context.request.post(`${api}/ui-map/screens?${query}`, {
         data: {
            repositoryId,
            screens: [
               {
                  key: '/list',
                  name: 'Synthetic list',
                  spec: {
                     purpose: 'Synthetic purpose',
                     rules: [{ rule: 'Synthetic rule', where: 'header' }],
                  },
                  html: '<!doctype html><h1>List page</h1><button data-goto="/detail">Open detail</button>',
               },
               {
                  key: '/detail',
                  name: 'Synthetic detail',
                  html: '<!doctype html><h1>Detail page</h1>',
               },
            ],
         },
      });
      expect(screens.ok(), await screens.text()).toBeTruthy();
      const kit = await context.request.put(
         `${api}/ui-map/repositories/${repositoryId}/kit?${query}`,
         {
            data: {
               head: '<style>h1{color:rgb(200, 0, 0)}</style>',
               components: '<h1>Kit heading</h1>',
               guidelines: '## Messages\n\nWrite short, polite messages.',
               expectedVersion: 0,
            },
         }
      );
      expect(kit.ok(), await kit.text()).toBeTruthy();

      await page.goto(`/${fixture.slug}/project/${fixture.projectId}/ui-map`);
      await page.getByRole('tab', { name: `UI map ${suffix}` }).click();
      await expect(page.getByText('Synthetic list')).toBeVisible();
      await expect(page.getByText('Synthetic detail')).toBeVisible();
      await expect(page.locator('svg path[marker-end]')).toHaveCount(1);

      await page.getByRole('button', { name: /Synthetic list/ }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: /Synthetic list/ })).toBeVisible();
      await expect(dialog.getByRole('region', { name: 'Spec' })).toContainText('Synthetic purpose');
      await expect(dialog.getByRole('region', { name: 'Spec' })).toContainText('Synthetic rule');
      // A reviewer pins a comment on the screen and resolves it (DTD-1127).
      // VI: Người duyệt ghim góp ý lên màn hình rồi đánh dấu đã xử lý (DTD-1127).
      const notes = dialog.getByRole('region', { name: 'Comments' });
      await notes.getByRole('button', { name: 'Comment' }).click();
      await dialog
         .getByRole('button', { name: 'Place a comment' })
         .click({ position: { x: 40, y: 40 } });
      await dialog.getByRole('textbox', { name: 'Comment' }).fill('Synthetic feedback');
      await dialog.getByRole('button', { name: 'Post' }).click();
      await expect(notes).toContainText('Comments (1)');
      await expect(notes).toContainText('Synthetic feedback');
      await notes.getByRole('button', { name: 'Done' }).click();
      await notes.getByRole('button', { name: 'Resolve' }).click();
      await expect(notes).toContainText('Comments (0)');
      const frame = dialog.frameLocator('iframe');
      await frame.getByRole('button', { name: 'Open detail' }).click();
      await expect(dialog.getByRole('heading', { name: /Synthetic detail/ })).toBeVisible();
      await expect(
         dialog.frameLocator('iframe').getByRole('heading', { name: 'Detail page' })
      ).toBeVisible();
      // The design kit's head styles every screen, and its sample page opens from the toolbar.
      // VI: Head của design kit tạo kiểu cho mọi màn hình, và trang mẫu mở từ thanh công cụ.
      await expect(
         dialog.frameLocator('iframe').getByRole('heading', { name: 'Detail page' })
      ).toHaveCSS('color', 'rgb(200, 0, 0)');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Design kit/ }).click();
      await expect(
         page
            .getByRole('dialog')
            .frameLocator('iframe')
            .getByRole('heading', { name: 'Kit heading' })
      ).toHaveCSS('color', 'rgb(200, 0, 0)');
      await page.getByRole('dialog').getByRole('tab', { name: 'Guidelines' }).click();
      await expect(page.getByRole('dialog')).toContainText('Write short, polite messages.');
   } finally {
      await context.request.delete(`${api}/agent-runs/repositories/${repositoryId}?${query}`);
   }
});

// A task's proposals show in its Prototype panel with before/after frames; Apply makes the
// proposal the screen's next version and empties the panel (DTD-1108).
// VI: Đề xuất của task hiện trong panel Prototype với khung trước/sau; Áp dụng biến đề xuất thành
// VI: version kế tiếp của màn hình và làm trống panel (DTD-1108).
test('a task shows its UI Map proposals and applies them', async ({ page, context }) => {
   test.setTimeout(90000);
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const query = `workspaceId=${fixture.workspace_id}`;
   const suffix = Date.now().toString(36);
   const repository = await context.request.post(`${api}/agent-runs/repositories?${query}`, {
      data: {
         projectId: fixture.projectId,
         name: `UI proposals ${suffix}`,
         repositoryUrl: `https://example.test/ui-proposals-${suffix}.git`,
         baseBranch: 'main',
      },
   });
   expect(repository.ok(), await repository.text()).toBeTruthy();
   const repositoryId = (await repository.json()).data.id;
   const created = await context.request.post(`${api}/issues`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         projectId: fixture.projectId,
         title: `Synthetic prototype task ${suffix}`,
      },
   });
   expect(created.ok(), await created.text()).toBeTruthy();
   const issue = (await created.json()).data;
   try {
      const proposed = await context.request.post(`${api}/ui-map/screens?${query}`, {
         data: {
            repositoryId,
            issueId: issue.id,
            changeSummary: 'Synthetic redesign',
            screens: [{ key: '/inbox', name: 'Synthetic inbox', html: '<h1>Inbox draft</h1>' }],
         },
      });
      expect(proposed.ok(), await proposed.text()).toBeTruthy();

      await page.goto(`/${fixture.slug}/issue/${issue.identifier}`);
      const panel = page.getByRole('region', { name: 'Prototype' });
      await expect(panel.getByText('Synthetic inbox')).toBeVisible();
      await expect(panel.getByText('Synthetic redesign')).toBeVisible();
      await expect(panel.getByRole('list', { name: 'Prototype check' })).toContainText(
         'The spec has no purpose.'
      );
      await expect(
         panel.frameLocator('iframe[title="Synthetic inbox · After"]').getByRole('heading', {
            name: 'Inbox draft',
         })
      ).toBeVisible();
      await panel.getByRole('button', { name: 'Apply' }).click();
      await expect(panel).toBeHidden();
      const canvas = await context.request.get(
         `${api}/ui-map/repositories/${repositoryId}/canvas?${query}`
      );
      expect((await canvas.json()).data.screens[0].version).toBe(1);
   } finally {
      await context.request.delete(`${api}/issues/${issue.id}?${query}`);
      await context.request.delete(`${api}/agent-runs/repositories/${repositoryId}?${query}`);
   }
});

// "Update from code" opens the sandbox session where the agent rebuilds the UI Map (DTD-1115);
// the sandbox itself is mocked, as in sandbox-page.spec.ts.
// VI: "Update from code" mở phiên sandbox nơi agent dựng lại UI Map (DTD-1115); sandbox được giả
// VI: lập như trong sandbox-page.spec.ts.
test('Update from code opens the UI Map session in the sandbox', async ({ page, context }) => {
   let opened: unknown;
   await page.route('**/api/v1/sandbox', (route) =>
      route.fulfill({ json: { data: { state: 'running' } } })
   );
   await page.route('**/api/v1/sandbox/ui-map', (route) => {
      opened = route.request().postDataJSON();
      return route.fulfill({ json: { data: { session: 'uimap-web' } } });
   });
   await page.route(/\/api\/v1\/sandbox\/ui\/\?arg=/, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p>terminal is here</p>' })
   );
   await page.route('**/api/v1/sandbox/sessions', (route) => route.fulfill({ json: { data: [] } }));
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const query = `workspaceId=${fixture.workspace_id}`;
   const suffix = Date.now().toString(36);
   const repository = await context.request.post(`${api}/agent-runs/repositories?${query}`, {
      data: {
         projectId: fixture.projectId,
         name: `UI code ${suffix}`,
         repositoryUrl: `https://example.test/ui-code-${suffix}.git`,
         baseBranch: 'main',
      },
   });
   expect(repository.ok(), await repository.text()).toBeTruthy();
   const repositoryId = (await repository.json()).data.id;
   try {
      await page.goto(`/${fixture.slug}/project/${fixture.projectId}/ui-map`);
      await page.getByRole('tab', { name: `UI code ${suffix}` }).click();
      await page.getByRole('button', { name: 'Update from code' }).click();
      await page.getByRole('menuitem', { name: 'With Codex' }).click();
      await expect(page).toHaveURL(/\/sandbox\?session=uimap-web$/);
      expect(opened).toEqual({ workspaceId: fixture.workspace_id, repositoryId, agent: 'codex' });
   } finally {
      await context.request.delete(`${api}/agent-runs/repositories/${repositoryId}?${query}`);
   }
});

// A flow numbers its steps on the canvas and plays them in order in the player (DTD-1125).
// VI: Luồng đánh số các bước trên canvas và chạy lần lượt trong trình chạy thử (DTD-1125).
test('a business flow shows its steps and plays them in order', async ({ page, context }) => {
   test.setTimeout(90000);
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const query = `workspaceId=${fixture.workspace_id}`;
   const suffix = Date.now().toString(36);
   const repository = await context.request.post(`${api}/agent-runs/repositories?${query}`, {
      data: {
         projectId: fixture.projectId,
         name: `UI flow ${suffix}`,
         repositoryUrl: `https://example.test/ui-flow-${suffix}.git`,
         baseBranch: 'main',
      },
   });
   expect(repository.ok(), await repository.text()).toBeTruthy();
   const repositoryId = (await repository.json()).data.id;
   try {
      const screens = await context.request.post(`${api}/ui-map/screens?${query}`, {
         data: {
            repositoryId,
            screens: [
               { key: '/orders', name: 'Synthetic orders', html: '<h1>Orders</h1>' },
               { key: '/orders/[id]', name: 'Synthetic order', html: '<h1>Order</h1>' },
            ],
         },
      });
      expect(screens.ok(), await screens.text()).toBeTruthy();
      const flow = await context.request.post(`${api}/ui-map/flows?${query}`, {
         data: {
            repositoryId,
            key: 'approve',
            name: 'Synthetic approval',
            expectedVersion: 0,
            steps: [
               { screen: '/orders', action: 'Open the order', role: 'Planner' },
               {
                  screen: '/orders/[id]',
                  action: 'Approve',
                  role: 'Supervisor',
                  condition: 'All tasks planned',
                  outcome: 'Status Approved',
               },
            ],
         },
      });
      expect(flow.ok(), await flow.text()).toBeTruthy();

      await page.goto(`/${fixture.slug}/project/${fixture.projectId}/ui-map`);
      await page.getByRole('tab', { name: `UI flow ${suffix}` }).click();
      await page.getByRole('button', { name: 'Flows (1)' }).click();
      await page.getByRole('menuitem', { name: /Synthetic approval/ }).click();
      await expect(page.getByLabel('Step 2')).toBeVisible();
      await page
         .getByRole('region', { name: 'Flow' })
         .getByRole('button', { name: 'Play flow' })
         .click();
      const dialog = page.getByRole('dialog');
      const bar = dialog.getByRole('region', { name: 'Flow step' });
      await expect(bar).toContainText('Step 1/2');
      await expect(dialog.getByRole('heading', { name: /Synthetic orders/ })).toBeVisible();
      await bar.getByRole('button', { name: 'Next step' }).click();
      await expect(bar).toContainText('Step 2/2');
      await expect(bar).toContainText('If: All tasks planned');
      await expect(dialog.getByRole('heading', { name: /Synthetic order\b/ })).toBeVisible();
   } finally {
      await context.request.delete(`${api}/agent-runs/repositories/${repositoryId}?${query}`);
   }
});
