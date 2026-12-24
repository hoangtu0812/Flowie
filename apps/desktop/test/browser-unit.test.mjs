// The rules of the browser tab (DTD-2016), without the app: which addresses are this computer's, which commands need no
// permission of their own, and the gate that asks the person once per address and chat.
// VI: Luật của tab trình duyệt (DTD-2016), không cần app: địa chỉ nào là của máy này, lệnh nào không cần xin quyền riêng, và cổng hỏi
// VI: người dùng một lần cho mỗi địa chỉ trong mỗi chat.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder, page, BrowserGate, activity;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-browser-unit-'));
   const load = async (name, path) => {
      const file = join(folder, `${name}.mjs`);
      await build({ entryPoints: [path], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent' });
      return import(pathToFileURL(file).href);
   };
   page = await load('page', 'src/ai/local-page.ts');
   ({ BrowserGate } = await load('gate', 'src/ai/browser-access.ts'));
   activity = await load('activity', 'src/ai-ui/chat/activity.ts');
});
after(() => rm(folder, { recursive: true, force: true }));

test('only addresses of this computer count as local, however they are written', () => {
   const { localOrigin } = page;
   for (const [address, origin] of [
      ['http://localhost:5173/a?b#c', 'http://localhost:5173'],
      ['https://LOCALHOST/', 'https://localhost'],
      ['http://127.0.0.1:80/', 'http://127.0.0.1'],
      ['http://2130706433:3000/', 'http://127.0.0.1:3000'],
      ['http://[::1]:3000/', 'http://[::1]:3000'],
      ['http://app.localhost:3000/', 'http://app.localhost:3000'],
   ]) assert.equal(localOrigin(address), origin, address);
   for (const address of [
      'https://example.com/', 'http://localhost.example.com/', 'http://example.com/localhost', 'http://localhost@example.com/', 'http://notlocalhost/',
      'http://127.0.0.1.example.com/', 'http://10.0.0.1/', 'http://0.0.0.0/', 'http://192.168.1.4:5173/', 'file:///etc/passwd', 'about:blank', 'javascript:1', 'ftp://localhost/', '', 'localhost:5173',
   ]) assert.equal(localOrigin(address), undefined, address);
});

test('what is typed becomes a web address, or nothing', () => {
   const { webAddress } = page;
   for (const [typed, address] of [
      [' localhost:5173 ', 'http://localhost:5173/'], ['127.0.0.1/x', 'http://127.0.0.1/x'], ['example.com/a', 'https://example.com/a'],
      ['http://example.com', 'http://example.com/'], ['HTTPS://example.com', 'https://example.com/'],
   ]) assert.equal(webAddress(typed), address, typed);
   for (const typed of ['', 'two words', 'word', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', '/etc/passwd', 'about:blank']) assert.equal(webAddress(typed), undefined, typed);
});

test('one plain step runs without asking about the command; anything a shell would read more into asks', () => {
   const { browserStep } = page;
   for (const [command, kind] of [
      ['flowie browser open http://localhost:5173/orders', 'open'], ['flowie browser read', 'read'], ['flowie browser click 4', 'click'],
      ['flowie browser type 3 "Giao buổi sáng, trước 9 giờ (cổng B) & gọi"', 'type'], ['flowie browser shot --json', 'shot'],
   ]) assert.equal(browserStep('Bash', command), kind, command);
   for (const command of [
      'flowie browser read; rm -rf x', 'flowie browser read && ls', 'flowie browser read | sh', 'flowie browser read > a', 'flowie browser read\nls',
      'flowie browser type 3 "$(cat .env)"', 'flowie browser type 3 "$HOME"', 'flowie browser type 3 "`id`"', 'flowie browser type 3 "a\\"b"', 'flowie browser type 3 "%PATH%"',
      'flowie browser type 3 --text-file .env', 'flowie browser type 3 "--text-file" .env', 'flowie browser type 3 “x” ; ls', "flowie browser type 3 'x'", 'flowie browser type 3 ~/.ssh', 'flowie browser type 3 *',
      'FLOWIE_X=1 flowie browser read', 'flowie browser close', 'flowie send --text x', './flowie browser read',
   ]) assert.equal(browserStep('Bash', command), undefined, command);
   assert.equal(browserStep('Write', 'flowie browser read'), undefined);
});

test('page steps stay in view in the chat while other steps fold', () => {
   const tool = (id, command) => ({ kind: 'tool', id, name: 'Bash', input: { command }, done: true });
   const items = activity.groupWork([tool('a', 'ls'), tool('b', 'pwd'), tool('c', 'flowie browser read'), tool('d', `/bin/zsh -lc 'flowie browser click 2'`)]);
   assert.deepEqual(items.map((item) => (item.kind === 'one' ? item.record.id : item.kind)), ['steps', 'c', 'd']);
});

// A gate whose person answers with `answer`, and what happened. VI: Cổng có người dùng trả lời bằng `answer`, và những gì đã xảy ra.
function gate({ url = 'http://localhost:5173/', patience, during } = {}) {
   const seen = { asked: [], app: [], states: [] };
   let settle;
   const host = {
      placeOf: (chatId) => ({ chat: { worktreeId: 'w', agent: 'claude' }, other: { worktreeId: 'w', agent: 'codex' }, bot: { worktreeId: 'bot::1', agent: 'claude' } })[chatId],
      ask: (chatId, origin) => (seen.asked.push([chatId, origin]), new Promise((resolve) => (settle = resolve))),
      app: async (method, args) => {
         if (method === 'browser.page') return url;
         seen.app.push([method, args[0].origin]);
         during?.(one);
         return method === 'browser.shot' ? { text: 'Took', picture: 'AAAA' } : { text: 'done' };
      },
      keep: (chatId) => `/kept/${chatId}.png`,
      changed: (all) => seen.states.push(all.map(({ state }) => state).join()),
   };
   const one = new BrowserGate(host, patience);
   return Object.assign(seen, { gate: one, answer: (decision, message) => settle({ decision, message }), lost: () => settle(undefined) });
}
const later = () => new Promise((done) => setTimeout(done, 5));

test('the person is asked once per address and chat, and every step waits for the answer', async () => {
   const one = gate({ patience: 200 });
   const read = one.gate.run('browser.read', {}, 'chat');
   const shot = one.gate.run('browser.shot', {}, 'chat');
   await later();
   assert.deepEqual(one.asked, [['chat', 'http://localhost:5173']]);
   assert.deepEqual(one.app, []);
   one.answer('allow');
   assert.deepEqual(await read, { text: 'done' });
   assert.deepEqual(await shot, { text: 'Took\n/kept/chat.png', path: '/kept/chat.png' });
   await one.gate.run('browser.click', { id: '4' }, 'chat');
   assert.equal(one.asked.length, 1);
   // Another address, and another chat, are asked about on their own. VI: Địa chỉ khác, và chat khác, được hỏi riêng.
   void one.gate.run('browser.open', { id: 'localhost:9999' }, 'chat').catch(() => {});
   void one.gate.run('browser.read', {}, 'other').catch(() => {});
   await later();
   assert.deepEqual(one.asked.slice(1), [['chat', 'http://localhost:9999'], ['other', 'http://localhost:5173']]);
   assert.equal(one.app.length, 3);
});

test('a refusal holds until the person writes again, and an answer that never came may be asked again', async () => {
   const one = gate();
   const read = one.gate.run('browser.read', {}, 'chat');
   await later();
   one.answer('deny', 'use the tests');
   await assert.rejects(read, /does not let you use localhost:5173: use the tests/);
   await assert.rejects(one.gate.run('browser.read', {}, 'chat'), /does not let you/);
   assert.equal(one.asked.length, 1);
   one.gate.messaged('chat');
   const again = one.gate.run('browser.read', {}, 'chat');
   await later();
   assert.equal(one.asked.length, 2);
   one.lost();
   await assert.rejects(again, /ended without an answer/);
   assert.deepEqual(one.gate.list(), []);
   assert.deepEqual(one.app, []);
});

test('a command that waits too long says so, and the next one joins the same request', async () => {
   const one = gate({ patience: 10 });
   await assert.rejects(one.gate.run('browser.read', {}, 'chat'), /has not answered yet/);
   const read = one.gate.run('browser.read', {}, 'chat');
   await later();
   one.answer('allow');
   await read;
   assert.equal(one.asked.length, 1);
});

test('Stop, or closing the chat, gives the agent nothing of the step that was running', async () => {
   for (const end of ['stop', 'closed']) {
      const one = gate({ during: (running) => running[end]('chat') });
      const read = one.gate.run('browser.read', {}, 'chat');
      await later();
      one.answer('allow');
      await assert.rejects(read, /does not let you/);
   }
});

test('pages elsewhere, bots, terminals and unknown commands are refused without asking the person', async () => {
   const one = gate({ url: 'https://example.com/a' });
   await assert.rejects(one.gate.run('browser.read', {}, 'chat'), /example\.com is not on this computer/);
   await assert.rejects(one.gate.run('browser.open', { id: 'https://example.com' }, 'chat'), /not on this computer/);
   await assert.rejects(one.gate.run('browser.open', { id: 'file:///etc/passwd' }, 'chat'), /Give an address/);
   await assert.rejects(one.gate.run('browser.read', {}, 'bot'), /worktree's chat/);
   await assert.rejects(one.gate.run('browser.read', {}, undefined), /worktree's chat/);
   await assert.rejects(one.gate.run('browser.page', {}, 'chat'), /Unknown command/);
   await assert.rejects(gate({ url: null }).gate.run('browser.read', {}, 'chat'), /No page is open/);
   assert.deepEqual([one.asked, one.app], [[], []]);
});
