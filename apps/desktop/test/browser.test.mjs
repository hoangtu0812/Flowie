// The browser tab in the real app (DTD-2016): the person opens a page; an agent asks for it once, then reads, types, clicks and
// takes a screenshot through the real CLI while its pointer shows; Stop ends it; a page elsewhere is never read; and the page
// is kept when its tab goes to the shelf and back, or its tile changes.
// VI: Tab trình duyệt trong app thật (DTD-2016): người dùng mở một trang; agent xin dùng một lần, rồi đọc, gõ, bấm và chụp màn hình
// VI: qua CLI thật trong lúc con trỏ của nó hiện ra; Dừng thì hết; trang ở nơi khác không bao giờ bị đọc; và trang được giữ khi tab của
// VI: nó vào khay rồi ra lại, hay ô của nó đổi chỗ.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { showTab, tabRows, until } from './wait.mjs';

const chatId = '20000000-0000-4000-8000-000000000001';
const FORM = `<!doctype html><meta charset="utf-8"><title>Orders</title>
<style>body{font:15px system-ui;margin:28px;color:#1c2733}label{display:block;margin:12px 0}input,textarea,select{display:block;width:320px;padding:7px;font:inherit}button{padding:8px 16px;font:inherit}#corner{position:fixed;right:0;bottom:0;width:40px;height:40px;background:#00c000}iframe{border:0;width:200px;height:40px}.gone{display:none}</style>
<h1>Orders</h1><p>Three orders <b>wait</b> today.</p><p class="gone">never shown</p>
<label>Note <input id="note" value="old words"></label>
<label>Gate <select id="gate"><option>North</option><option>South</option></select></label>
<label>Day <input id="day" type="date"></label>
<label>PIN <input id="pin" type="password" value="1234"></label>
<label>File <input type="file"></label>
<button id="save">Save</button> <button disabled>Delete</button> <a href="http://elsewhere.test/secret">Elsewhere</a>
<p id="saved"></p><i id="corner"></i><iframe></iframe>
<script>
document.querySelector('iframe').src = 'http://elsewhere.test/frame';
save.onclick = (event) => { saved.textContent = 'Saved: ' + note.value + ' / ' + gate.value + ' / ' + day.value + ' / trusted ' + event.isTrusted; };
window.loads = 1;
</script>`;
// The dev server, and through the proxy below also http://elsewhere.test. VI: Dev server, và qua proxy bên dưới cũng là http://elsewhere.test.
const site = createServer((request, answer) => {
   answer.setHeader('content-type', 'text/html');
   answer.end(/elsewhere/.test(request.headers.host) ? '<title>Elsewhere</title><p>private words of another site</p>' : FORM);
});
let work, pane, chat, url, log;
const bar = () => pane.locator('[data-browser]:visible');
const page = () => pane.locator('[data-browser-page]');
const may = (state) => bar().locator(`[data-may="${state}"]`).waitFor();
const guest = (code) =>
   work.app.evaluate(({ webContents, session }, code) => webContents.getAllWebContents().find((one) => one.session === session.fromPartition('persist:flowie-browser'))?.executeJavaScript(code), code);
const send = async (...lines) => {
   if (!(await chat.isVisible())) await showTab(pane, 'agent-session');
   const box = chat.locator('textarea');
   await box.fill(['use the page', ...lines].join('\n'));
   await box.press('Enter');
};
const ran = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line.startsWith('ran ')).map((line) => JSON.parse(line.slice(4)));
// Says where the message went when its commands never ran. VI: Nói tin nhắn đã đi đâu khi các lệnh của nó không chạy.
const stuck = async (cause) => {
   const saved = await readFile(join(work.profile, 'ai-chats', `${chatId}.json`), 'utf8').then(JSON.parse, () => ({}));
   throw new Error(`${cause.message}; in the box: ${JSON.stringify(await chat.locator('textarea').inputValue())}; queued: ${JSON.stringify(saved.queued)}; last: ${JSON.stringify(saved.records?.slice(-3))}`.slice(0, 1500));
};
const results = async (count) => (await until(`${count} commands run`, async () => ((await ran()).length >= count ? ran() : undefined)).catch(stuck)).slice(-1)[0];
let done = 0;
// Runs the lines and gives what each printed. VI: Chạy các dòng và trả về điều mỗi dòng in ra.
const run = async (...lines) => {
   await send(...lines);
   done += lines.length;
   await results(done);
   return (await ran()).slice(-lines.length);
};
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await work.app.evaluate(async ({ webContents }, path) => {
      const image = await webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).capturePage();
      process.getBuiltinModule('node:fs').writeFileSync(path, image.toPNG());
   }, join(process.env.FLOWIE_SHOTS, `${name}.png`));
};

before(async () => {
   await new Promise((ready) => site.listen(0, '127.0.0.1', ready));
   url = `http://localhost:${site.address().port}/`;
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'agent-session', chatId, launchAgent: 'claude', label: 'Chat' }],
      env: { FLOWIE_CLAUDE_PATH: join(APP, 'test', 'fixtures', 'fake-claude.mjs'), FAKE_CLAUDE_LOG: join(APP, 'node_modules', `.browser-test-${process.pid}.log`) },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
   });
   log = join(APP, 'node_modules', `.browser-test-${process.pid}.log`);
   pane = work.pane;
   chat = pane.locator(`[data-chat="${chatId}"]`);
   await work.app.evaluate(({ session }, port) => session.fromPartition('persist:flowie-browser').setProxy({ proxyRules: `http://127.0.0.1:${port}` }), site.address().port);
});
after(async () => {
   await work?.end();
   site.close();
   const { rm } = await import('node:fs/promises');
   await rm(log, { force: true });
});

test('an agent opens a page behind its chat, once the person allows that address', async () => {
   await send(`flowie browser open ${url}`, 'flowie browser read');
   const card = chat.locator('[data-approval]');
   await card.getByText(/Claude( Code)? wants to use the page localhost:/).waitFor();
   assert.equal(await tabRows(pane, 'browser').count(), 0, 'nothing opens before the answer');
   await shot('asking');
   await card.getByRole('button', { name: 'Allow in this chat' }).click();
   done += 2;
   await results(done);
   const [opened, read] = await ran();
   assert.match(opened.content, /^Opened http:\/\/localhost:\d+\/ “Orders”$/);
   assert.equal(read.failed, false, read.content);
   assert.match(read.content, /^Read “Orders”: 5 fields, 2 buttons, 1 link\n/);
   assert.match(read.content, /# Orders\nThree orders wait today\.\n\[1\] field “Note”: old words\n\[2\] list “Gate”: North\n/);
   assert.match(read.content, /field “PIN”: \(hidden\)/);
   assert.match(read.content, /button “Delete” \(off limits: disabled\)/);
   assert.doesNotMatch(read.content, /1234|never shown|private words/);
   assert.ok(await chat.isVisible(), 'the chat stays in front');
   await chat.getByText(/^Worked for/).last().click();
   await chat.getByText('Read page').waitFor();
});

test('it types, picks, clicks as a person would, and its screenshot shows in the chat, all behind the chat', async () => {
   const steps = await run('flowie browser type 1 "Giao buổi sáng"', 'flowie browser type 2 "South"', 'flowie browser type 3 "2027-01-15"', 'flowie browser click 6', 'flowie browser shot');
   assert.deepEqual(steps.map(({ failed }) => failed), [false, false, false, false, false], JSON.stringify(steps));
   assert.match(steps[0].content, /Typed in field “Note”; it now holds “Giao buổi sáng”/);
   assert.equal(await guest('saved.textContent'), 'Saved: Giao buổi sáng / South / 2027-01-15 / trusted true');
   const path = steps[4].content.split('\n').at(-1);
   const png = await readFile(path);
   assert.equal(png.subarray(1, 4).toString(), 'PNG');
   // The whole of what is in sight, at the page's own size: its last corner is in the picture's last corner.
   // VI: Toàn bộ phần đang thấy, đúng cỡ của trang: góc cuối của trang nằm ở góc cuối của ảnh.
   assert.equal(png.readUInt32BE(16), await guest('innerWidth'));
   const pixel = await work.app.evaluate(({ nativeImage }, path) => {
      const image = nativeImage.createFromPath(path);
      return [...image.toBitmap().subarray(-4 * (10 * image.getSize().width + 10)).subarray(0, 4)];
   }, path);
   assert.ok(pixel[1] > 150 && pixel[0] < 90 && pixel[2] < 90, `the corner is ${pixel}`);
   if (process.env.FLOWIE_SHOTS) await writeFile(join(process.env.FLOWIE_SHOTS, 'agent-shot.png'), png);
   await until('this turn folded too', async () => (await chat.getByText(/^Worked for/).count()) === 2);
   await chat.getByText(/^Worked for/).last().click();
   await chat.locator('[data-page-shot] img').waitFor();
   assert.equal(await chat.locator('[data-approval]').count(), 0, 'asked once only');
   await shot('chat-steps');
});

test('what it may not do is refused with a reason', async () => {
   const [file, disabled, gone, option] = await run('flowie browser click 5', 'flowie browser click 7', 'flowie browser click 99', 'flowie browser type 2 "West"');
   assert.match(file.content, /Files cannot be chosen/);
   assert.match(disabled.content, /is disabled/);
   assert.match(gone.content, /no such number/);
   assert.match(option.content, /has no “West”.*North, South/);
});

test('the person sees the page, who may use it, and an agent at work; Stop ends it until they write again', async () => {
   await showTab(pane, 'browser');
   await may('allowed');
   assert.equal(await guest('window.loads'), 1);
   await until('the page to be in sight', () => page().evaluate((one) => one.dataset.seen === 'true' && one.getBoundingClientRect().width > 300));
   await guest('window.loads = 7');
   await pane.keyboard.press('ControlOrMeta+Alt+s');
   await pane.locator('[data-shelved]').waitFor();
   await showTab(pane, 'browser');
   await until('the page over its tile', () => page().evaluate((one) => {
      const slot = document.querySelector('[data-browser] [data-slot]').getBoundingClientRect();
      const box = one.getBoundingClientRect();
      return one.dataset.seen === 'true' && Math.abs(box.left - slot.left) < 2 && Math.abs(box.top - slot.top) < 2 && Math.abs(box.width - slot.width) < 2;
   }));
   assert.equal(await guest('window.loads'), 7, 'the same page, not loaded again');
   await send('flowie browser read', 'flowie browser click 1', 'flowie browser type 1 "one"', 'flowie browser type 1 "two"', 'flowie browser type 1 "three"', 'flowie browser type 1 "four"', 'flowie browser type 1 "five"', 'flowie browser type 1 "six"', 'flowie browser type 1 "seven"');
   await page().locator('[data-agent-cursor]').waitFor();
   await shot('in-its-tile');
   await page().locator('[data-using]').getByRole('button', { name: 'Stop' }).click();
   await may('denied');
   await until('the rest refused', async () => /does not let you/.test((await ran()).at(-1).content));
   done += 9;
   await results(done);
   assert.notEqual(await guest('note.value'), 'seven');
   await send('flowie browser read');
   await may('asking');
   await shot('asking-again');
   await chat.locator('[data-approval]').getByRole('button', { name: 'Allow in this chat' }).click();
   done += 1;
   assert.equal((await results(done)).failed, false);
});

test('a page elsewhere opens for the person, and no agent can read it, also when a click leads there', async () => {
   await showTab(pane, 'browser');
   const [, click, read, shotOf] = await run('flowie browser read', 'flowie browser click 8', 'flowie browser read', 'flowie browser shot');
   assert.match(click.content, /The page went to elsewhere\.test/);
   for (const one of [read, shotOf]) {
      assert.equal(one.failed, true);
      assert.match(one.content, /elsewhere\.test is not on this computer/);
   }
   for (const { content } of await ran()) assert.doesNotMatch(content, /private words/);
   await showTab(pane, 'browser');
   await may('outside');
   await bar().getByRole('button', { name: 'Back' }).click();
   await may('allowed');
});

test('the person points at elements, writes notes, sees what goes to the chat, and sends it with a picture', async () => {
   await guest('note.value = "typed"; saved.textContent = ""; document.querySelector("#save").setAttribute("onmousedown", "saved.textContent = 1")');
   await bar().getByRole('button', { name: 'Pick elements' }).click();
   // A click as the mouse makes it, in the page's own process. VI: Cú bấm như chuột tạo ra, ở tiến trình của chính trang.
   const point = async (selector) => {
      const at = await guest(`(({ left, top, width, height }) => ({ x: Math.round(left + width / 2), y: Math.round(top + height / 2) }))(document.querySelector('${selector}').getBoundingClientRect())`);
      await until('the page to be in sight', () => page().evaluate((one) => one.dataset.seen === 'true'));
      await new Promise((resolve) => setTimeout(resolve, 300));
      await work.app.evaluate(({ webContents, session }, { x, y }) => {
         const one = webContents.getAllWebContents().find((each) => each.session === session.fromPartition('persist:flowie-browser'));
         one.sendInputEvent({ type: 'mouseMove', x, y });
         one.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
         one.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      }, at);
   };
   const box = page().locator('[data-note-box]');
   await point('#save');
   await box.getByText('button#save').waitFor();
   await box.getByRole('textbox').fill('Move this to the right');
   await shot('pick');
   await box.getByRole('button', { name: 'Add' }).click();
   // The chat stands beside the page here, with the notes over its box. VI: Ở đây chat nằm cạnh trang, có các ghi chú phía trên ô nhập.
   await chat.locator('[data-page-notes]').getByText('Move this to the right', { exact: true }).waitFor();
   await point('#pin');
   await box.getByText('input#pin').waitFor();
   await box.getByRole('textbox').fill('Label it');
   await box.getByRole('textbox').press('Enter');
   await box.waitFor({ state: 'detached' });
   await point('h1');
   await box.getByText('h1', { exact: true }).waitFor();
   await box.getByRole('button', { name: 'Cancel' }).click();
   await bar().getByRole('button', { name: 'Pick elements' }).click();
   assert.equal(await guest('saved.textContent'), '', 'the page heard none of the clicks');
   await shot('pick-marks');
   assert.equal(await bar().getByRole('button', { name: '2 notes' }).count(), 0, 'its button is for a chat out of sight');
   const waiting = chat.locator('[data-page-notes]');
   await waiting.getByText('See what will be sent').click();
   const preview = await waiting.locator('pre').textContent();
   assert.match(preview, /1\. Move this to the right\nElement: button#save\nPage: http:\/\/localhost:\d+\/\nPicture: element-1\.png\n```html\n<button id="save"/);
   assert.match(preview, /```css\n[^`]*padding: 8px 16px;/);
   assert.match(preview, /type="password">/);
   assert.doesNotMatch(preview, /1234/);
   await shot('pick-chat');
   await waiting.getByRole('button', { name: 'Remove note 2' }).click();
   await chat.locator('textarea').fill('Please');
   await chat.locator('textarea').press('Enter');
   const mine = chat.locator('[data-sent-notes]');
   await mine.getByText('Move this to the right').first().waitFor();
   assert.equal(await waiting.count(), 0);
   await until('the picture in the chat', async () => (await chat.locator('[data-sent-attachments] img').count()) === 1);
   await until('the marks gone and the page clickable again', async () => (await guest('document.elementFromPoint(40, 40).localName')) !== 'div');
   await showTab(pane, 'browser');
});

test('the address box opens pages, the phone size narrows the page, and a server that is off says so', async () => {
   const address = bar().locator('[data-address]');
   await bar().getByRole('button', { name: 'Phone size' }).click();
   await until('a phone width', () => page().evaluate((one) => Math.round(one.getBoundingClientRect().width) === 390));
   await shot('phone');
   await bar().getByRole('button', { name: 'Phone size' }).click();
   await address.fill('localhost:1');
   await address.press('Enter');
   await page().getByText('localhost:1 did not answer').waitFor();
   assert.equal(await address.inputValue(), 'localhost:1/');
   await address.focus();
   assert.equal(await address.inputValue(), 'http://localhost:1/', 'whole while it is edited');
   await address.fill('file:///etc/passwd');
   await address.press('Enter');
   await pane.getByText('This is not a web address.').waitFor();
});

test('the page has no Node, no preload, no permissions, and keeps to its own session', async () => {
   const page = await work.app.evaluate(({ webContents, session }) => {
      const mine = session.fromPartition('persist:flowie-browser');
      const one = webContents.getAllWebContents().find((each) => each.session === mine);
      const { nodeIntegration, preload, sandbox, contextIsolation } = one.getLastWebPreferences();
      return { type: one.getType(), nodeIntegration: !!nodeIntegration, preload: !!preload, sandbox, contextIsolation };
   });
   assert.deepEqual(page, { type: 'webview', nodeIntegration: false, preload: false, sandbox: true, contextIsolation: true });
});
