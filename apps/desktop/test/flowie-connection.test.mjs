// Connecting Desktop to a Flowie server in the real app (DTD-2132): the address and token tried in Settings › Flowie, a project
// linked by the person, links that open on the connected server, and nothing asked once disconnected.
// VI: Kết nối Desktop với một server Flowie trong app thật (DTD-2132): thử địa chỉ và token ở Settings › Flowie, người dùng liên
// VI: kết một dự án, link mở đúng server đã nối, và không hỏi gì sau khi ngắt.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fakeFlowie } from './fake-flowie.mjs';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

let work, flowie;
const settings = () => work.pane.locator('[data-settings]');
const answer = (kind) => settings().locator(`[data-flowie-answer="${kind}"]`);
const check = async (address, token) => {
   if (address !== undefined) await settings().locator('[data-flowie-address]').fill(address);
   if (token !== undefined) await settings().locator('[data-flowie-token]').fill(token);
   await settings().getByRole('button', { name: 'Check connection' }).click();
   await settings().getByRole('button', { name: 'Check connection' }).waitFor();
};
const openSettings = async () => {
   await work.pane.locator('[data-gear] button').first().click();
   await work.pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await settings().locator('[data-settings-section="flowie"]').click();
   await settings().locator('[data-settings-page="flowie"]').waitFor();
};
const saved = async () => JSON.parse(await readFile(join(work.profile, 'ai-workspace.json'), 'utf8'));
const dialog = () => work.pane.getByRole('dialog');

before(async () => {
   flowie = await fakeFlowie({
      list_projects: () => ({
         items: [
            { id: 'p2', name: 'Customer portal', identifier: 'CP', teamId: 't1' },
            { id: 'p3', name: 'Data platform', identifier: 'DP', teamId: null },
            { id: 'p1', name: 'Shop', identifier: 'SH', teamId: 't1' },
         ],
         nextCursor: null,
      }),
      get_project_repositories: ({ projectId }) => ({ items: projectId === 'p1' ? [{ repositoryUrl: 'https://github.com/acme/shop' }] : projectId === 'p2' ? [{ repositoryUrl: 'https://github.com/acme/portal' }] : [] }),
   });
   work = await openWorkspaceApp({
      make: async (repository, git) => {
         await writeFile(join(repository, 'a.txt'), 'a\n');
         git('add', '.');
         git('commit', '-qm', 'first');
         git('remote', 'add', 'origin', 'git@github.com:acme/shop.git');
      },
   });
});
after(async () => {
   await work?.end();
   await flowie?.stop();
});

test('each way a connection can fail is said, and nothing is kept', async () => {
   await openSettings();
   assert.equal(await settings().getByRole('button', { name: 'Check connection' }).isDisabled(), true);
   assert.equal(await settings().getByRole('button', { name: 'Link', exact: true }).isDisabled(), true);
   for (const [address, token, words] of [
      ['http://flowie.example/flowie', 'x', /Only HTTPS/],
      [flowie.address, '', /Paste the token/],
      [flowie.root, 'token-one', /not Flowie/],
      [flowie.address, 'wrong', /wrong or has expired/],
      ['http://127.0.0.1:9/flowie', 'token-one', /cannot be reached/],
   ]) {
      await check(address, token);
      await answer('bad').filter({ hasText: words }).waitFor();
   }
   assert.equal((await saved()).settings.flowie, undefined);
   await work.shot('flowie-settings-error');
});

test('a working connection is kept without its token in the settings, and links open on that server', async () => {
   await check(`${flowie.address}/`, 'token-one');
   await answer('good').filter({ hasText: 'Connected as Minh, workspace Team one.' }).waitFor();
   assert.equal(await settings().locator('[data-flowie-address]').inputValue(), flowie.address);
   assert.equal(await settings().locator('[data-flowie-token]').inputValue(), '');
   assert.equal((await saved()).settings.flowie.address, flowie.address);
   for (const file of ['ai-workspace.json', 'flowie-token']) assert.ok(!(await readFile(join(work.profile, file))).includes('token-one'), file);
   assert.ok(flowie.state.asked.every(({ cookie }) => !cookie));

   await work.app.evaluate(({ app, shell }) => {
      globalThis.opened = [];
      shell.openExternal = async (url) => void globalThis.opened.push(url);
      app.emit('second-instance', {}, ['flowie://team-one/issue/DTD-1']);
   });
   await settings().getByRole('button', { name: 'Create a token on the web' }).click();
   const opened = await until('two pages open', () => work.app.evaluate(() => globalThis.opened.length === 2 && globalThis.opened));
   assert.deepEqual(opened, [`${flowie.address}/team-one/issue/DTD-1`, `${flowie.address}/team-one/settings/mcp`]);
});

test('the project with the folder’s repository is offered, and the person links it', async () => {
   await settings().getByRole('button', { name: 'Link', exact: true }).click();
   await dialog().getByText('Has this folder’s repository').waitFor();
   const names = await dialog().locator('[data-flowie-projects] label').allInnerTexts();
   assert.match(names[0], /Shop/);
   assert.equal(await dialog().getByRole('radio', { name: /Shop/ }).isChecked(), true);
   assert.equal((await saved()).repos[0].flowie, undefined);
   await work.shot('flowie-link');
   await dialog().getByRole('button', { name: 'Link', exact: true }).click();
   await dialog().waitFor({ state: 'detached' });
   await settings().locator('[data-linked-project]').getByText('Shop · SH').waitFor();
   await work.shot('flowie-settings');
   await until('the link on disk', async () => (await saved()).repos[0].flowie?.projectId === 'p1');
});

test('a project added while connected is asked about, and skipping links nothing', async () => {
   await settings().getByRole('button', { name: 'Close' }).click();
   const other = join(work.folder, 'other');
   await mkdir(other);
   execFileSync('git', ['init', '-q', other]);
   await work.app.evaluate(({ dialog }, path) => void (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })), other);
   await work.pane.getByRole('button', { name: 'Add project' }).first().click();
   await dialog().getByText('The folder other was just added.', { exact: false }).waitFor();
   await dialog().getByRole('textbox', { name: 'Find a project' }).fill('portal');
   assert.equal(await dialog().getByRole('radio').count(), 1);
   assert.equal(await dialog().getByRole('button', { name: 'Link', exact: true }).isDisabled(), true);
   await dialog().getByRole('button', { name: 'Skip' }).click();
   await dialog().waitFor({ state: 'detached' });
   await until('the project on disk', async () => (await saved()).repos.length === 2);
   assert.equal((await saved()).repos[1].flowie, undefined);
});

test('the connection outlives a restart, an ended token is said, and disconnecting keeps the links and asks nothing more', async () => {
   await work.reopen();
   await work.theme('light');
   await openSettings();
   await answer('good').filter({ hasText: 'Team one' }).waitFor();
   await check(undefined, '');
   await answer('good').waitFor();
   flowie.state.token = 'token-two';
   await check(undefined, '');
   await answer('bad').filter({ hasText: 'wrong or has expired' }).waitFor();
   assert.equal((await saved()).settings.flowie.address, flowie.address);

   await settings().getByRole('button', { name: 'Disconnect' }).click();
   await settings().getByRole('button', { name: 'Disconnect' }).waitFor({ state: 'detached' });
   const kept = await saved();
   assert.equal(kept.settings.flowie, undefined);
   assert.equal(kept.repos[0].flowie.projectId, 'p1');
   await assert.rejects(readFile(join(work.profile, 'flowie-token')));
   assert.equal(await settings().getByText('Shop · SH').count(), 0);
   const before = flowie.state.asked.length;
   await work.reopen();
   await work.theme('light');
   await work.pane.locator('[data-desk-list]').waitFor();
   assert.equal(flowie.state.asked.length, before);
});
