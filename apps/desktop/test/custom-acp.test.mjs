// An agent added in Settings › Agents by its ACP command (DTD-2014), in the real app with a stand-in agent: added in the
// form, opened from the New tab menu, asked for permission in each mode, stopped, carried on after a restart although it
// cannot open its session again, and gone from the menus once removed.
// VI: Agent được thêm trong Settings › Agent bằng lệnh ACP (DTD-2014), trong app thật với agent giả: thêm bằng form, mở từ menu
// VI: Tab mới, xin quyền trong từng chế độ, dừng được, tiếp tục sau khi mở lại app dù không mở lại được phiên, và biến mất
// VI: khỏi menu khi bị xóa.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { flowieServer } from './flowie-server.mjs';
import { freePort } from './free-port.mjs';
import { endApp, stopDaemon } from './stop-daemon.mjs';
import { readJson, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const COMMAND = `node "${join(APP, 'test', 'fixtures', 'fake-opencode.mjs')}" acp --forgetful`;
const server = flowieServer();
let folder, profile, repository, app, pane;

async function launch() {
   app = await _electron.launch({
      args: [APP, '--user-data-dir=' + profile],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`,
         FLOWIE_DESKTOP_LANG: 'en',
         FLOWIE_BOTS_DIR: join(folder, 'bots'),
         FLOWIE_THEMES_DIR: join(folder, 'themes'),
         FLOWIE_MOBILE_PORT: String(await freePort()),
         // The stand-in asks only when told to. VI: Agent giả chỉ hỏi khi được bảo.
         OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { edit: 'ask', bash: 'ask' } }),
         FAKE_OPENCODE_LOG: join(folder, 'agent.log'),
      },
   });
   await until('the workspace opens', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:theme', { scheme: 'light', lang: 'en' }));
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-custom-acp-')));
   repository = join(folder, 'checkout');
   profile = join(folder, 'profile');
   await Promise.all([repository, profile].map((dir) => mkdir(dir, { recursive: true })));
   execFileSync('git', ['init', '-q', '-b', 'main', repository]);
   const path = repository.replaceAll('\\', '/');
   await writeFile(join(profile, 'ai-workspace.json'), JSON.stringify({
      schemaVersion: 1,
      repos: [{ id: 'repo', path, displayName: 'Checkout', badgeColor: '#3b82f6', addedAt: 1, kind: 'folder' }],
      settings: { workspaceDir: folder },
      session: {
         activeWorktreeId: 'repo::' + path,
         tabsByWorktree: { ['repo::' + path]: [] },
         groupsByWorktree: { ['repo::' + path]: [{ id: 'group', worktreeId: 'repo::' + path, tabOrder: [], recentTabIds: [], activeTabId: null }] },
         layoutByWorktree: { ['repo::' + path]: { type: 'leaf', id: 'group' } },
         activeGroupIdByWorktree: { ['repo::' + path]: 'group' },
      },
   }));
   await launch();
});

after(() => endApp({ profile, running: app?.process(), server, folder }));

// The app leaves its daemon running when no chat works, and the agent with it; both end here, once the chat is on disk.
// VI: App để daemon chạy tiếp khi không chat nào đang làm, cùng với agent; ở đây cả hai đều dừng, sau khi chat đã ghi ra đĩa.
async function restart(saved) {
   const chats = join(profile, 'ai-chats');
   await until('the chat is saved', async () => (await Promise.all((await readdir(chats)).filter((name) => name.endsWith('.json')).map((name) => readFile(join(chats, name), 'utf8')))).some((text) => text.includes(saved)));
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(app.process(), 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
   stopDaemon(profile);
   await launch();
}

const chat = () => pane.locator('[data-chat]:visible').first();
const send = async (text) => {
   await chat().locator('[data-chat-input]').fill(text);
   await chat().locator('[data-chat-input]').press('Enter');
};
const customs = async () => (await readJson(join(profile, 'ai-workspace.json')))?.settings?.agents?.custom ?? [];
const card = () => pane.locator('[data-custom-agents]');
const openAgents = async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('nav[aria-label="Settings"]').getByRole('button', { name: 'Agents', exact: true }).click();
   await card().waitFor();
};
const back = () => pane.getByRole('button', { name: 'Back to app' }).click();
const answers = async () => (await readFile(join(folder, 'agent.log'), 'utf8')).split('\n').filter((line) => line.includes('"approval"')).map((line) => JSON.parse(line).outcome.optionId);
const pickMode = async (label) => {
   await chat().getByRole('button', { name: /^(Ask for approval|Accept edits|Full access)/ }).first().click();
   await pane.getByRole('button', { name: new RegExp(`^${label}`) }).last().click();
};

test('an agent is added by its name and command, and a command that is not there says so', async () => {
   await openAgents();
   await card().getByRole('button', { name: 'Add agent' }).click();
   const add = card().getByRole('button', { name: 'Add agent' });
   await card().getByLabel('Name').fill('Codex');
   await card().getByLabel('ACP command').fill('flowie-no-such-agent acp');
   await card().getByText('There is already an agent with this name.').waitFor();
   assert.ok(await add.isDisabled());
   await card().getByLabel('Name').fill('My Agent');
   await card().getByLabel('ACP command').press('Enter');
   await card().getByText('This command was not found on this computer').waitFor();

   await card().getByRole('button', { name: 'Edit My Agent' }).click();
   await card().getByLabel('ACP command').fill(COMMAND);
   await card().getByRole('button', { name: 'Save' }).click();
   await card().getByText('This command was not found on this computer').waitFor({ state: 'detached' });
   await until('the saved agent', async () => (await customs())[0]?.command === COMMAND);
   assert.deepEqual(await customs(), [{ id: 'acp-my-agent', name: 'My Agent', command: COMMAND }]);
   if (process.env.FLOWIE_SHOTS) {
      await card().scrollIntoViewIfNeeded();
      await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'custom-agent.png') });
   }
   await back();
});

test('it chats, asks for permission, and is refused', async () => {
   await pane.getByRole('menuitem', { name: /New My Agent agent/ }).or(pane.getByRole('button', { name: /New My Agent agent/ })).first().click();
   await chat().waitFor();
   await send('hello');
   await chat().getByText(/Echo: hello .* new ses_/).waitFor();
   await send('run it');
   await pane.locator('[data-approval]').getByText('npm test').first().waitFor();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'custom-chat.png') });
   await pane.locator('[data-approval]').getByRole('button', { name: 'Allow', exact: true }).click();
   await chat().getByText('Tests passed.').waitFor();
   await send('run it');
   await pane.locator('[data-approval]').getByRole('button', { name: 'Deny' }).click();
   await chat().getByText('Not run.').waitFor();
   assert.deepEqual(await answers(), ['once', 'reject']);
});

test('Accept edits allows an edit in the worktree but still asks before a command; Full access allows both', async () => {
   await pickMode('Accept edits');
   await send('edit it');
   await chat().getByText('Edited.').waitFor();
   assert.match(await readFile(join(repository, 'notes.md'), 'utf8'), /notes/);
   await send('run it');
   await pane.locator('[data-approval]').getByRole('button', { name: 'Allow', exact: true }).click();
   await until('the second run', async () => (await chat().getByText('Tests passed.').count()) === 2);
   await pickMode('Full access');
   await send('run it');
   await until('the third run', async () => (await chat().getByText('Tests passed.').count()) === 3);
   assert.deepEqual(await answers(), ['once', 'reject', 'once', 'once', 'once']);
   await pickMode('Ask for approval');
});

test('Stop ends its turn', async () => {
   await send('slow');
   await chat().getByText(/word3/).waitFor();
   await pane.getByRole('button', { name: 'Stop' }).click();
   await chat().getByText('Interrupted').first().waitFor();
   assert.equal(await chat().getByText(/word59/).count(), 0);
});

test('after a restart it opens a new session and gets the conversation', async () => {
   await restart('Interrupted');
   await chat().getByText('Not run.').waitFor();
   await send('still there');
   await chat().getByText(/Echo: still there .* new ses_\w+ \| carried/).waitFor();
});

test('a removed agent leaves the menus, and its chat says why it cannot go on', async () => {
   await openAgents();
   await card().getByRole('button', { name: 'Remove My Agent' }).click();
   await until('no agent', async () => !(await customs()).length);
   await back();
   await pane.getByRole('button', { name: 'New tab' }).first().click();
   await pane.getByText('New Claude Code agent').first().waitFor();
   assert.equal(await pane.getByText('New My Agent agent').count(), 0);
   await pane.keyboard.press('Escape');
   // The agent that runs goes on; a chat opened anew needs the command. VI: Agent đang chạy thì chạy tiếp; chat mở lại mới cần lệnh.
   await restart('still there');
   await send('anyone');
   await chat().getByText(/This chat’s agent is no longer in Settings › Agents/).first().waitFor();
});
