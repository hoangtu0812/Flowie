import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   email: string;
   password: string;
};

async function signIn(page: Page) {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
}

test('Flowie Desktop gathers AI in one group', async ({ page }) => {
   await page.addInitScript(() => {
      const calls: unknown[][] = [];
      const openWorkspace = (...task: unknown[]) => calls.push(task);
      Object.assign(window, { calls, flowieDesktop: { version: 3, openWorkspace } });
   });
   const calls = () => page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);
   await signIn(page);

   const group = page
      .locator('[data-sidebar="group"]')
      .filter({ has: page.getByText('AI Workspace', { exact: true }) });
   await expect(group.getByRole('link')).toHaveText(['Agent']);
   await expect(page.getByRole('link', { name: 'Agent', exact: true })).toHaveCount(1);
   await group.getByRole('button', { name: 'On this computer' }).click();
   expect(await calls()).toEqual([[]]);
});

// From bridge version 4 the group lists the workspaces on this computer, and the page says where its
// content area is so the app can lay a workspace over it.
// VI: Từ bridge version 4, nhóm liệt kê các workspace trên máy này, và trang báo vùng nội dung ở đâu để
// VI: app đặt workspace lên trên.
test('Flowie Desktop lists the workspaces in the sidebar and shows one beside it', async ({
   page,
}) => {
   await page.addInitScript(() => {
      const calls: unknown[][] = [];
      const tree = {
         repositories: [
            {
               name: 'flowie',
               workspaces: [
                  {
                     id: 'w1',
                     task: 'DTD-12',
                     title: 'Filter tasks',
                     branch: 'feature/dtd-12',
                     state: 'blocked',
                  },
                  { id: 'w2', branch: 'spike', state: '' },
                  {
                     id: 'w3',
                     title: 'Review sidebar',
                     branch: 'main',
                     state: 'working',
                     agent: 'codex',
                     folders: 2,
                  },
               ],
            },
            { name: 'empty', workspaces: [] },
         ],
      };
      const workspaces = {
         onChange: (listener: (value: typeof tree) => void) => {
            setTimeout(() => listener(tree));
            return () => {};
         },
         show: (id: string) => calls.push(['show', id]),
         hide: () => calls.push(['hide']),
         setBounds: (box: unknown) => calls.push(['bounds', box]),
         addFolder: () => calls.push(['addFolder']),
      };
      const openWorkspace = (...task: unknown[]) => calls.push(['open', ...task]);
      Object.assign(window, { calls, flowieDesktop: { version: 5, openWorkspace, workspaces } });
   });
   const calls = () => page.evaluate(() => (window as unknown as { calls: unknown[][] }).calls);
   const lastBounds = async () =>
      (await calls()).filter(([name]) => name === 'bounds').at(-1)?.[1] as
         { x: number; width: number; height: number } | null | undefined;
   await signIn(page);

   const group = page
      .locator('[data-sidebar="group"]')
      .filter({ has: page.getByText('AI Workspace', { exact: true }) });
   const workspace = group.getByRole('button', { name: /DTD-12 Filter tasks/ });
   await expect(workspace).toBeVisible();
   await expect(group.getByRole('button', { name: /spike/ })).toBeVisible();
   // A session shows its agent and how many more folders it uses.
   // VI: Phiên hiện agent của nó và số thư mục thêm mà nó dùng.
   const session = group.getByRole('button', { name: /Codex.*Review sidebar/ });
   await expect(session).toBeVisible();
   await expect(session).toContainText('+1');
   await expect(group.getByText('No workspace yet')).toBeVisible();
   await expect(group.getByText('On this computer')).toHaveCount(0);

   // The content area lies right of the sidebar. VI: Vùng nội dung nằm bên phải sidebar.
   await expect.poll(async () => (await lastBounds())?.width ?? 0).toBeGreaterThan(0);
   const sidebar = await page.locator('[data-sidebar="sidebar"]').boundingBox();
   expect((await lastBounds())!.x).toBeGreaterThanOrEqual(Math.floor(sidebar!.width));

   await workspace.click();
   expect(await calls()).toContainEqual(['show', 'w1']);

   // A dialog of the page is never covered. VI: Hộp thoại của trang không bao giờ bị che.
   await page.keyboard.press('ControlOrMeta+k');
   await expect.poll(lastBounds).toBeNull();
   await page.keyboard.press('Escape');
   await expect.poll(async () => (await lastBounds())?.width ?? 0).toBeGreaterThan(0);

   // Another sidebar link puts the Flowie page back. VI: Link khác của sidebar đưa trang Flowie trở lại.
   await page.getByRole('link', { name: 'Inbox', exact: true }).click();
   expect(await calls()).toContainEqual(['hide']);

   await group.getByRole('button', { name: 'New session' }).click();
   expect(await calls()).toContainEqual(['open']);
});

// With no code folder yet, the group offers to add one, and the app opens the system's folder picker.
// VI: Chưa có thư mục code thì nhóm mời thêm một thư mục, và app mở hộp chọn thư mục của hệ điều hành.
test('Flowie Desktop asks the app for a folder when there is none yet', async ({ page }) => {
   await page.addInitScript(() => {
      const calls: unknown[][] = [];
      const workspaces = {
         onChange: (listener: (value: { repositories: [] }) => void) => {
            setTimeout(() => listener({ repositories: [] }));
            return () => {};
         },
         show: () => {},
         hide: () => {},
         setBounds: () => {},
         addFolder: () => calls.push(['addFolder']),
      };
      const openWorkspace = (...task: unknown[]) => calls.push(['open', ...task]);
      Object.assign(window, { calls, flowieDesktop: { version: 5, openWorkspace, workspaces } });
   });
   await signIn(page);
   const group = page
      .locator('[data-sidebar="group"]')
      .filter({ has: page.getByText('AI Workspace', { exact: true }) });
   await group.getByRole('button', { name: 'Add a code folder' }).click();
   expect(await page.evaluate(() => (window as unknown as { calls: unknown[][] }).calls)).toEqual([
      ['addFolder'],
   ]);
});

// An installed copy can be older than the website, and then it has no workspace to open.
// VI: Bản đã cài có thể cũ hơn website, khi đó nó không có workspace để mở.
test('a browser and an older Flowie Desktop keep the sidebar as it was', async ({ page }) => {
   await page.addInitScript(() => Object.assign(window, { flowieDesktop: { version: 2 } }));
   await signIn(page);
   await expect(page.getByRole('link', { name: 'Agent', exact: true })).toBeVisible();
   await expect(page.getByText('AI Workspace')).toHaveCount(0);
});
