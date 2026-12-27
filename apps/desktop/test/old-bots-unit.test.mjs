// What bots and group chats left on a computer (src/ai/old-bots.ts, DTD-2124), without the app: which old chats can be opened, what
// a group chat reads like as one chat, what the saved tabs become, and that none of their files changes.
// VI: Những gì bot và group chat để lại trên máy (src/ai/old-bots.ts, DTD-2124), không cần app: mở lại được chat cũ nào, group chat
// VI: thành một chat trông thế nào, các tab đã lưu thành gì, và không file nào của chúng bị đổi.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';

const require = createRequire(import.meta.url);
const { oldChats, oldTalk, withOldChats, withoutBots } = require('../dist/ai/old-bots.js');

let home;
const made = [];
const BOTS = {
   bots: [
      { id: 'ann', name: 'Ann', folder: 'ann', agent: 'codex', homeChatId: 'ann-home', chats: [
         { chatId: 'ann-home', title: 'Home', kind: 'home' }, { chatId: 'ann-side', title: 'Release', kind: 'chat' },
         { chatId: 'ann-empty', title: 'New chat', kind: 'chat' }, { chatId: 'ann-room', title: 'Team', kind: 'room' }] },
      { id: 'ben', name: 'Ben', folder: 'ben', agent: 'claude', homeChatId: 'ben-home', chats: [{ chatId: 'ben-home', title: 'Home', kind: 'home' }] },
   ],
};
const ROOMS = {
   rooms: [
      { id: 'team', name: 'Team', members: ['ben', 'ann'], talks: [
         { id: 'talk-1', title: 'Menu', createdAt: 1, posts: [
            { id: 'p1', at: 10, text: 'fix the menu', attachments: [{ path: '/a.png', name: 'a.png', mime: 'image/png', size: 1 }] },
            { id: 'p2', at: 20, botId: 'ben', name: 'Ben', text: 'Done.' },
            { id: 'p3', at: 30, botId: 'ann', name: 'Ann', text: '', error: 'Out of tokens' }] },
         { id: 'talk-2', createdAt: 2, posts: [] }] },
      { id: 'quiet', name: 'Quiet', members: ['ben'], talks: [] },
   ],
};
beforeEach(() => {
   made.push((home = mkdtempSync(join(tmpdir(), 'flowie-old-bots-'))));
   mkdirSync(join(home, 'ai-chats'));
   writeFileSync(join(home, 'bots.json'), JSON.stringify(BOTS));
   writeFileSync(join(home, 'rooms.json'), JSON.stringify(ROOMS));
   for (const id of ['ann-home', 'ann-side', 'ann-room']) writeFileSync(join(home, 'ai-chats', `${id}.json`), '{}');
});
after(() => made.forEach((one) => rmSync(one, { recursive: true, force: true })));

test('the old chats that hold something are listed, those of a group once, and nothing is written', () => {
   const before = ['bots.json', 'rooms.json'].map((name) => readFileSync(join(home, name), 'utf8'));
   assert.deepEqual(
      oldChats(home).map(({ chatId, agent, name }) => [chatId, agent, name]).sort(),
      [['ann-home', 'codex', 'Ann'], ['ann-side', 'codex', 'Ann · Release'], ['talk-1', 'codex', 'Team · Menu']]
   );
   oldTalk(home, 'talk-1');
   withoutBots(home, { tabsByWorktree: { w: [{ id: 't', worktreeId: 'w', contentType: 'bot', path: 'ann' }] } });
   assert.deepEqual(['bots.json', 'rooms.json'].map((name) => readFileSync(join(home, name), 'utf8')), before);
});

test('files that are damaged, missing or of another shape are nothing, never an error', () => {
   for (const text of ['{', '[]', 'null', '{"bots": 1, "rooms": {}}', '{"bots": [null, 3], "rooms": [null, {"talks": [null, {"posts": [null]}]}]}']) {
      for (const name of ['bots.json', 'rooms.json']) writeFileSync(join(home, name), text);
      assert.deepEqual(withOldChats(home, []), [], text);
      assert.equal(oldTalk(home, 'talk-1'), undefined);
      assert.deepEqual(withoutBots(home, { tabsByWorktree: { w: [{ id: 't', contentType: 'bot', path: 'ann' }] } }).tabsByWorktree, { w: [] });
   }
   rmSync(join(home, 'bots.json'));
   rmSync(join(home, 'rooms.json'));
   assert.deepEqual(oldChats(home), []);
});

test('the history of sessions holds each old chat once, under its own name, found by that name and by what was said', () => {
   const session = (sessionId, title) => ({ key: `codex:${sessionId}`, agent: 'codex', sessionId, title, file: `${sessionId}.jsonl`, cwd: '/x', firstPrompt: title, lastText: '', latest: [], messages: 4, subagents: 0, startedAt: 1, updatedAt: 2, search: title });
   writeFileSync(join(home, 'ai-chats', 'ann-side.json'), JSON.stringify({ chatId: 'ann-side', sessionId: 'thread-9', records: [{ kind: 'text', id: 't', text: 'x'.repeat(9000) }] }));
   // As Claude's sessions were once kept: under the chat's own id. VI: Như phiên Claude từng được giữ: mang chính id của chat.
   const found = withOldChats(home, [session('thread-9', 'write the notes'), session('ann-home', 'hello'), session('other', 'not a chat of a bot')]);
   assert.deepEqual(found.map(({ key, chatId, title, messages }) => [key, chatId, title, messages]).sort(), [
      ['chat:ann-home', 'ann-home', 'Ann', 4], ['chat:ann-side', 'ann-side', 'Ann · Release', 4], ['chat:talk-1', 'talk-1', 'Team · Menu', 3], ['codex:other', undefined, 'not a chat of a bot', 4],
   ]);
   const holding = (text) => found.filter(({ search }) => search.includes(text)).map(({ title }) => title);
   assert.deepEqual([holding('ann · release'), holding('write the notes'), holding('fix the menu')], [['Ann · Release'], ['Ann · Release'], ['Team · Menu']]);
   assert.deepEqual(found.find(({ chatId }) => chatId === 'talk-1').latest, ['Done.']);
});

test('a group chat reads as one chat: who said what, files and failures too, for the agent of the bot that spoke last', () => {
   const { agent, records, note } = oldTalk(home, 'talk-1');
   assert.equal(agent, 'codex');
   assert.deepEqual(records.map(({ kind, text }) => [kind, text]), [['user', 'fix the menu'], ['text', '**Ben**\n\nDone.'], ['notice', 'Ann: Out of tokens']]);
   assert.equal(records[0].attachments[0].name, 'a.png');
   assert.match(note, /group chat Team/);
   assert.equal(oldTalk(home, 'talk-2'), undefined, 'nothing was said there');
   // One an older daemon saved empty is read again; one with words of its own is not. VI: Chat mà daemon cũ đã lưu trống thì được đọc lại; chat đã có nội dung riêng thì không.
   const journal = (data) => writeFileSync(join(home, 'ai-chats', 'talk-1.json'), JSON.stringify(data));
   journal({ chatId: 'talk-1', records: [] });
   assert.equal(oldTalk(home, 'talk-1').records.length, 3);
   journal({ chatId: 'talk-1', records: [{ kind: 'user', id: 'u', text: 'mine', at: 1 }] });
   assert.equal(oldTalk(home, 'talk-1'), undefined);
});

test('saved tabs: a bot and a group chat become the chat they showed, in place; what holds nothing closes; terminals move to the shared desk', () => {
   const tab = (id, contentType, path, more = {}) => ({ id, worktreeId: 'w', contentType, path, label: path ?? id, customLabel: null, createdAt: 1, ...more });
   const session = {
      activeWorktreeId: 'bot::ann',
      tabsByWorktree: {
         w: [tab('t1', 'terminal'), tab('t2', 'bot', 'ann', { shown: 'ann-side' }), tab('t3', 'room', 'team', { shown: 'gone' }), tab('t4', 'board', 'ann'), tab('t5', 'bot', 'ben'), tab('t6', 'bot', 'removed'), tab('t7', 'room', 'quiet'), tab('t8', 'file', 'a.md'), tab('t9', 'bot', 'ann', { shown: 'ann-empty' })],
         desk: [tab('d1', 'terminal', undefined, { worktreeId: 'desk' })],
         'bot::ann': [tab('b1', 'terminal', undefined, { worktreeId: 'bot::ann' }), tab('b2', 'file', 'SOUL.md', { worktreeId: 'bot::ann' })],
      },
   };
   const { activeWorktreeId, tabsByWorktree } = withoutBots(home, structuredClone(session));
   assert.equal(activeWorktreeId, 'desk');
   assert.deepEqual(Object.keys(tabsByWorktree).sort(), ['desk', 'w']);
   assert.deepEqual(
      tabsByWorktree.w.map(({ id, contentType, chatId, launchAgent, label }) => [id, contentType, chatId, launchAgent, label]),
      [['t1', 'terminal', undefined, undefined, 't1'], ['t2', 'agent-session', 'ann-side', 'codex', 'Ann · Release'], ['t3', 'agent-session', 'talk-1', 'codex', 'Team · Menu'], ['t8', 'file', undefined, undefined, 'a.md'], ['t9', 'agent-session', 'ann-home', 'codex', 'Ann']]
   );
   assert.deepEqual(tabsByWorktree.desk.map(({ id, worktreeId }) => [id, worktreeId]), [['d1', 'desk'], ['b1', 'desk']]);
   // Back from an older version, where the bot was opened beside its chat: one tab for one chat. VI: Quay lại từ bản cũ, nơi bot được mở cạnh chat của nó: một chat một tab.
   const twice = withoutBots(home, { tabsByWorktree: { w: [tab('t1', 'bot', 'ann')], x: [tab('t2', 'agent-session', undefined, { chatId: 'ann-home' })] } });
   assert.deepEqual([twice.tabsByWorktree.w, twice.tabsByWorktree.x.length], [[], 1]);
   // Nothing of bots in it: the same object, untouched. VI: Không có gì của bot: trả lại đúng đối tượng đó.
   const plain = { tabsByWorktree: { w: [tab('t1', 'terminal')] } };
   assert.equal(withoutBots(home, plain), plain);
});
