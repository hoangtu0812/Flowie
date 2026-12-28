// Plan usage in the top bar end to end: Claude's from a stand-in of its OAuth usage endpoint with
// Claude Code's own credentials, Codex's from the stand-in app-server, Antigravity's from the stand-in
// `agy usage --json`. Each agent shows its 5-hour
// and weekly use with when they reset; the details list every window and the plan; Settings switch
// between used and left and turn an agent off; an expired sign-in says so without calling out.
// VI: Usage gói ở thanh trên từ đầu tới cuối: của Claude lấy từ bản giả của endpoint OAuth usage với
// VI: credentials của chính Claude Code, của Codex lấy từ app-server giả, của Antigravity lấy từ
// VI: `agy usage --json` giả. Mỗi agent hiện mức dùng 5 giờ và tuần
// VI: kèm lúc làm mới; phần chi tiết liệt kê mọi cửa sổ và gói; Settings đổi giữa đã dùng và còn lại và tắt
// VI: một agent; đăng nhập hết hạn thì báo vậy mà không gọi ra ngoài.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { newWorktree, readJson, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE_CODEX = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
const FAKE_CLAUDE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const FAKE_AGY = join(APP, 'test', 'fixtures', 'fake-agy.mjs');
let usageCalls = 0;
// A mock usage endpoint for Claude Code. VI: Endpoint usage giả lập của Claude Code.
const server = flowieServer((request, response) => {
   if (request.url === '/usage') {
      usageCalls += 1;
      if (
         request.headers.authorization !== 'Bearer test-token' ||
         request.headers['anthropic-beta'] !== 'oauth-2025-04-20'
      ) {
         response.statusCode = 401;
         return response.end('{}');
      }
      const at = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
      response.setHeader('Content-Type', 'application/json');
      return response.end(
         JSON.stringify({
            five_hour: { utilization: 42, resets_at: at(168.4) },
            seven_day: { utilization: 59, resets_at: at(6120.4) },
            limits: [
               {
                  kind: 'weekly_scoped',
                  percent: 3,
                  resets_at: at(6120.4),
                  scope: { model: { display_name: 'Fable' } },
               },
            ],
         })
      );
   }
   response.writeHead(404).end();
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

// Claude Code's credentials, valid until the given time. VI: Credentials của Claude Code, còn hạn tới giờ đã cho.
const signIn = (expiresAt) =>
   writeFile(
      join(home, 'claude-home', '.credentials.json'),
      JSON.stringify({
         claudeAiOauth: { accessToken: 'test-token', expiresAt, subscriptionType: 'max' },
      })
   );

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CODEX_PATH: FAKE_CODEX,
         FLOWIE_CLAUDE_PATH: FAKE_CLAUDE,
         FLOWIE_AGY_PATH: FAKE_AGY,
         FAKE_AGY_LOG: join(home, 'agy.log'),
         CODEX_HOME: join(home, 'codex-home'),
         CLAUDE_CONFIG_DIR: join(home, 'claude-home'),
         FLOWIE_CLAUDE_USAGE_URL: FLOWIE.replace('/flowie', '/usage'),
         FAKE_CODEX_LOG: join(home, 'codex.log'),
         FLOWIE_THEMES_DIR: join(home, 'dot-flowie', 'themes'),
         FAKE_CLAUDE_LOG: join(home, 'claude.log'),
         // Agent detection and the forked terminal find the stand-ins first.
         // VI: Việc dò agent và terminal fork gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await pane.waitForLoadState('domcontentloaded');
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
}

async function quit() {
   // "Stop all and quit": these tests want every session to end with the app.
   // VI: "Dừng hết và thoát": các test này muốn mọi phiên kết thúc cùng app.
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

const chat = () => pane.locator('[data-chat]:visible').first();
const input = () => pane.locator('[data-chat]:visible [data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

async function createWorktree(name, agent) {
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption(agent);
   await pane.locator('[role=dialog] input').first().fill(name);
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-usage-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   for (const [name, fake] of [
      ['codex', FAKE_CODEX],
      ['claude', FAKE_CLAUDE],
      ['agy', FAKE_AGY],
   ]) {
      if (process.platform === 'win32') {
         await writeFile(join(bin, `${name}.cmd`), `@node "${fake}" %*\r\n`);
      } else {
         await writeFile(join(bin, name), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
         await chmod(join(bin, name), 0o755);
      }
   }
   // On macOS Flowie also reads the Keychain; a stand-in `security` that finds nothing keeps these tests from
   // reading the real sign-in of whoever runs them. VI: Trên macOS Flowie còn đọc Keychain; `security` giả không tìm thấy
   // VI: gì để các test này không đọc đăng nhập thật của người chạy chúng.
   if (process.platform !== 'win32') {
      await writeFile(join(bin, 'security'), '#!/bin/sh\nexit 44\n');
      await chmod(join(bin, 'security'), 0o755);
   }
   const origin = join(home, 'origin');
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   git(
      origin,
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@e.com',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'first'
   );
   const repository = join(home, 'acme-web');
   git(home, 'clone', '-q', origin, repository);
   git(repository, 'config', 'user.name', 'Tu Pham');
   profile = join(home, 'profile');
   await mkdir(profile);
   // The workspaces folder exists, as one chosen in Settings would. VI: Thư mục workspaces có sẵn, như thư mục chọn trong Settings.
   await mkdir(join(home, 'workspaces'), { recursive: true });
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({
         schemaVersion: 1,
         repos: [
            {
               id: 'acme',
               path: repository.replaceAll('\\', '/'),
               displayName: 'acme-web',
               badgeColor: '#3b82f6',
               addedAt: 1,
               kind: 'git',
            },
         ],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');
   await mkdir(join(home, 'claude-home'));
   await signIn(Date.now() + 3_600_000);
   // A Codex login whose ID token names the Pro plan. VI: Một lần đăng nhập Codex có ID token ghi gói Pro.
   const claims = Buffer.from(
      JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_plan_type: 'pro' } })
   ).toString('base64url');
   await mkdir(join(home, 'codex-home'));
   await writeFile(
      join(home, 'codex-home', 'auth.json'),
      JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: `e30.${claims}.sig` } })
   );
});

after(() => endApp({ profile, running, server, folder: home }));

const cluster = (agent) => pane.locator(`[data-usage-agent="${agent}"]`);
const says = (agent, words) => until(`${agent}: ${words}`, async () => (await cluster(agent).count()) && (await cluster(agent).getAttribute('title')) === words);
const size = (width, height = 900) => app.evaluate(({ BaseWindow }, [width, height]) => BaseWindow.getAllWindows().forEach((window) => (window.setMinimumSize(300, 300), window.setSize(width, height))), [width, height]);

test("the top bar shows each agent's 5-hour and weekly use with when they reset", async () => {
   await launch();
   // Wide enough for every agent: the screens of the Windows CI machines are not. VI: Đủ rộng cho mọi agent: màn hình của máy CI Windows thì không.
   // Asked again, since the window can still take its first size. VI: Yêu cầu lại, vì cửa sổ có thể còn đang nhận kích thước đầu tiên.
   await until('a wide window', async () => (await size(1700), pane.evaluate(() => innerWidth >= 1600)));
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await says('claude', 'Claude Code · 42% 2h 48m · 59% 4d 6h');
   await says('codex', 'Codex · 21% 2h 48m · 59% 4d 6h');
   await says('antigravity', 'Antigravity · 21% 2h 48m · 59% 4d 6h');
   await cluster('claude').getByText('42%', { exact: true }).waitFor();
});

// 59% of the week is gone after two fifths of it, so it will not last; the 5 hours will. VI: 59% của tuần đã hết khi mới qua hai phần năm, nên sẽ không đủ; 5 giờ thì đủ.
test('a window that will run out before it resets says when, as an estimate', async () => {
   const mark = cluster('claude').locator('[data-usage-out]');
   await mark.getByText(/^~\w{3},? \d{2}:\d{2}$/).waitFor();
   assert.match(await mark.getAttribute('title'), /^Weekly · Estimate: at this pace it runs out around /);
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'usage-bar.png') });
   await cluster('claude').click();
   const details = pane.locator('[data-usage-details="claude"]');
   await details.getByText(/^Estimate: at this pace it runs out around \w{3},? \d{2}:\d{2}$/).waitFor();
   assert.equal(await details.getByText(/^Estimate/).count(), 1, 'for the week only');
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'usage-panel.png') });
   await pane.keyboard.press('Escape');
});

test("Antigravity's details list each quota group's 5-hour and weekly windows", async () => {
   await cluster('antigravity').click();
   const details = pane.locator('[data-usage-details="antigravity"]');
   for (const label of ['5 hours · Gemini Models', 'Weekly · Gemini Models', '5 hours · Claude and GPT models', 'Weekly · Claude and GPT models']) {
      await details.getByText(label, { exact: true }).waitFor();
   }
   await details.getByText('94% used').waitFor();
   await pane.keyboard.press('Escape');
});

// With three agents the panel is taller than a 640-pixel window: it stays inside the window and scrolls from
// Claude at the top to Antigravity's last window. waitFor alone would pass with the content off screen, so the
// boxes are measured. VI: Với ba agent bảng cao hơn cửa sổ 640 pixel: nó nằm trong cửa sổ và cuộn được từ Claude ở
// VI: trên cùng tới cửa sổ cuối của Antigravity. Chỉ waitFor thì vẫn đạt khi nội dung ngoài màn hình, nên đo khung.
test('in a short window the usage panel stays on screen and scrolls to every agent', async () => {
   await size(1700, 640);
   await until('the short window', () => pane.evaluate(() => innerHeight <= 640));
   await cluster('claude').click();
   const panel = pane.locator('[data-usage-panel]').locator('..');
   await panel.waitFor();
   const seen = (selector) =>
      pane.evaluate((selector) => {
         const box = document.querySelector(selector).getBoundingClientRect();
         return box.top >= 0 && box.bottom <= innerHeight;
      }, selector);
   const box = await panel.boundingBox();
   assert.ok(box.y >= 0 && box.y + box.height <= (await pane.evaluate(() => innerHeight)), JSON.stringify(box));
   assert.ok(await panel.evaluate((element) => element.scrollHeight > element.clientHeight), 'the panel scrolls');
   await panel.evaluate((element) => element.scrollTo(0, 0));
   assert.ok(await seen('[data-usage-details="claude"]'), 'Claude is reachable at the top');
   await panel.evaluate((element) => element.scrollTo(0, element.scrollHeight));
   assert.ok(await seen('[data-usage-details="antigravity"] > :last-child'), 'Antigravity is reachable at the bottom');
   await pane.keyboard.press('Escape');
});

// The top bar has room for one line: the most used agent and how many more. Under 760 there is none, so the list has them all.
// VI: Thanh trên chỉ đủ một dòng: agent dùng nhiều nhất và số còn lại. Dưới 760 thì không đủ chỗ, nên danh sách hiện mọi agent.
test('the bar shows the most used agent and how many more; in a narrower window the list shows them all', async () => {
   const bar = pane.locator('[data-title-bar]');
   const fits = () => pane.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
   const shot = async (name) => process.env.FLOWIE_SHOTS && pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `usage-${name}.png`) });
   await size(1280, 640);
   await until('the pane at 1280', () => pane.evaluate(() => innerWidth <= 1280));
   await bar.getByText('+2').waitFor();
   assert.equal(await bar.locator('[data-usage-agent]').count(), 1);
   assert.ok(await fits(), 'the bar fits at 1280');
   await shot(1280);
   await bar.getByText('+2').click();
   await pane.locator('[data-usage-details="codex"]').waitFor();
   await pane.keyboard.press('Escape');
   const list = pane.locator('[data-desk-list]');
   for (const width of [800, 460]) {
      await size(width, 640);
      await bar.locator('[data-usage]').waitFor({ state: 'detached' });
      if (width === 460) {
         // Pressed once the window is narrow and has put the list away: earlier, the key would close it. VI: Chỉ bấm khi cửa sổ đã hẹp và đã cất danh sách: sớm hơn thì phím sẽ đóng nó.
         await list.waitFor({ state: 'detached' });
         await pane.keyboard.press('ControlOrMeta+b');
      }
      await list.locator('[data-usage-agent="claude"]').getByText('42%', { exact: true }).waitFor();
      assert.equal(await list.locator('[data-usage-agent]').count(), 3);
      assert.ok((await list.locator('[data-usage]').boundingBox()).height < 24, 'the three and the refresh button are on one line');
      await until(`nothing sticks out at ${width}`, fits);
      await shot(width);
   }
   await size(1700);
   await bar.locator('[data-usage]').waitFor();
});

test("an agent's details list every window, the plan and when they were read", async () => {
   await cluster('claude').click();
   const details = pane.locator('[data-usage-details="claude"]');
   await details.getByText('Claude Max').waitFor();
   for (const label of ['5 hours', 'Weekly', 'Weekly · Fable']) {
      await details.getByText(label, { exact: true }).waitFor();
   }
   await details.getByText('42% used').waitFor();
   await details.getByText('Resets in 2h 48m').waitFor();
   await details.getByText(/^Updated /).waitFor();
   await pane.keyboard.press('Escape');
});

test('`flowie account list` gives an agent the plans, quota, models and tiers, and nothing else of a sign-in', async () => {
   await mkdir(join(home, 'dot-flowie'), { recursive: true });
   await writeFile(join(home, 'dot-flowie', 'model-tiers.json'), JSON.stringify({ codex: { cheap: 'gpt-mini', strongest: 'gpt-fake' } }));
   const shim = join(profile, 'bin', process.platform === 'win32' ? 'flowie.cmd' : 'flowie');
   // Not the Sync one: the usage endpoint is served by this very process. VI: Không dùng bản Sync: endpoint usage do chính tiến trình này phục vụ.
   const run = async (...args) => {
      const [file, given] = process.platform === 'win32' ? ['cmd.exe', ['/d', '/c', shim, ...args]] : [shim, args];
      return (await promisify(execFile)(file, given, { env: { ...process.env, FLOWIE_HOME: profile }, timeout: 90_000 })).stdout;
   };
   const printed = await run('account', 'list', '--json');
   const by = Object.fromEntries(JSON.parse(printed).map((one) => [one.agent, one]));
   assert.deepEqual([by.claude.plan, by.claude.signedIn, by.codex.plan], ['Claude Max', true, 'ChatGPT Pro']);
   assert.deepEqual(by.claude.usage.map(({ window, usedPercent }) => [window, usedPercent]), [['5 hours', 42], ['Weekly', 59], ['Weekly · Fable', 3]]);
   assert.ok(by.codex.usage.every(({ resetsAt }) => new Date(resetsAt) > new Date()));
   assert.deepEqual(by.codex.models.find(({ id }) => id === 'gpt-mini').efforts, ['low', 'medium', 'high']);
   assert.deepEqual([by.codex.tiers.cheap, by.codex.tiers.strongest], ['gpt-mini', 'gpt-fake']);
   assert.doesNotMatch(printed + (await run('account', 'list')), /test-token|e30\.|@|accessToken|id_token/);
});

test('Settings switch the bar to what is left and turn Codex off', async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="usage"]').click();
   await pane.getByLabel('How usage shows').selectOption('left');
   await says('claude', 'Claude Code · 58% 2h 48m · 41% 4d 6h');
   await pane.getByRole('switch', { name: 'Usage codex' }).click();
   await cluster('codex').waitFor({ state: 'detached' });
   await until('the saved setting', async () => {
      const usage = (await readJson(join(profile, 'ai-workspace.json')))?.settings?.usage;
      return usage?.codex === false && usage?.claude === true && usage?.show === 'left';
   });
});

test('an expired Claude sign-in says so and is not sent out', async () => {
   await quit();
   await signIn(Date.now() - 60_000);
   const before = usageCalls;
   await launch();
   await size(1700);
   await says('claude', 'Claude Code · Sign-in expired');
   assert.equal(usageCalls, before);
   await quit();
});
