// Checks src/places.ts with Node's TypeScript stripping (Node 22.18+): worktree dots, active counts and
// where a chat opens. VI: Kiểm tra src/places.ts bằng chế độ bỏ kiểu TypeScript của Node (Node 22.18+): chấm
// worktree, số đang chạy và chat mở ở đâu.
import assert from 'node:assert/strict';
import { arrange, askParts, askTitle, canAnswerFromNotification, draftsToKeep, parsed, safeLink, chatPlace, isLocalAddress, TERM_LINK, chatState, clearedAt, doingLine, isCleared, mergeChanges, needLine, newestOnly, stepsLabel, tokenAt, toTell, toolChanges, isActive, treeState, WORKSPACE_OPTIONS, mentionAt, newestTalk, roomOf, roomText } from '../src/places.ts';

const tree = (...tabs) => ({ id: 'r::w', name: 'w', repo: 'r', tabs: tabs.map((tab, i) => ({ id: 't' + i, label: '', ...tab })) });
const live = (agentState) => ({ kind: 'terminal', ptyId: 'p', status: 'running', agentState });
const chat = (status) => ({ kind: 'chat', chatId: 'c', status });

// A live terminal whose agent finished or failed still counts as active.
assert.equal(isActive(tree(live('done'))), true);
assert.equal(isActive(tree(live('failed'))), true);
assert.equal(isActive(tree({ kind: 'terminal', status: 'ended' })), false);
assert.equal(isActive(tree(chat('failed'))), false);
assert.equal(isActive(tree(chat('waiting'))), true);
// A plain live terminal does not hide a failed chat; waiting beats everything.
assert.equal(treeState(tree(live(), chat('failed'))), 'failed');
assert.equal(treeState(tree(live(), chat('idle'))), 'running');
assert.equal(treeState(tree(live('blocked'), chat('working'))), 'waiting');
assert.equal(treeState(tree(live('done'))), 'running');
assert.equal(treeState(tree(chat('idle'))), 'idle');
assert.equal(treeState(tree()), 'ended');

const bots = [{ id: 'b1', folder: 'nunu', homeChatId: 'home' }];
assert.deepEqual(chatPlace(bots, 'bot::nunu'), { botId: 'b1' });
assert.deepEqual(chatPlace(bots, 'bot::nunu', 'home'), { botId: 'b1' });
assert.deepEqual(chatPlace(bots, 'bot::nunu', 'sub'), { worktreeId: 'bot::nunu', tabId: 'sub' });
assert.deepEqual(chatPlace(bots, 'bot::gone', 'x'), { worktreeId: 'bot::gone', tabId: 'x' });
assert.deepEqual(chatPlace(bots, 'repo::C:/w', 'c'), { worktreeId: 'repo::C:/w', tabId: 'c' });

// Workspace options: groups keep the computer's project order; sleeping and default-branch worktrees can hide.
const named = (id, repo, extra) => ({ id, name: id, repo, tabs: [], ...extra });
const trees = [
   named('a', 'Flowie', { branch: 'main', at: 1 }),
   named('b', 'AI', { branch: 'feat/x', at: 3, tabs: [chat('working')] }),
   named('c', 'Flowie', { branch: 'claude/y', at: 2 }),
];
const ids = (groups) => groups.map(([repo, list]) => [repo, list.map(({ id }) => id)]);
assert.deepEqual(ids(arrange(trees, WORKSPACE_OPTIONS)), [['Flowie', ['c', 'a']], ['AI', ['b']]]);
assert.deepEqual(ids(arrange(trees, { ...WORKSPACE_OPTIONS, groupBy: 'none', sortBy: 'name' })), [['', ['c', 'b', 'a']]]);
assert.deepEqual(ids(arrange(trees, { ...WORKSPACE_OPTIONS, sleeping: false })), [['AI', ['b']]]);
assert.deepEqual(ids(arrange(trees, { ...WORKSPACE_OPTIONS, defaultBranch: false, project: 'Flowie' })), [['Flowie', ['c']]]);
assert.deepEqual(ids(arrange(trees, { ...WORKSPACE_OPTIONS, projectOrder: 'name' })), [['AI', ['b']], ['Flowie', ['c', 'a']]]);
assert.deepEqual(ids(arrange(trees, { ...WORKSPACE_OPTIONS, projectOrder: 'recent' })), [['AI', ['b']], ['Flowie', ['c', 'a']]]);
assert.deepEqual(ids(arrange([...trees, named('d', 'Notes')], { ...WORKSPACE_OPTIONS, noBranch: false })), [['Flowie', ['c', 'a']], ['AI', ['b']]]);

// Clear hides what finished until then on each computer, and nothing that finishes later or on another one.
// VI: Clear ẩn những gì đã xong tới lúc đó trên từng máy, không ẩn cái xong sau hay ở máy khác.
const cleared = clearedAt([{ hostId: 'h', at: 5 }, { hostId: 'h', at: 9 }, { hostId: 'h' }], { away: 3 });
assert.deepEqual(cleared, { away: 3, h: 9 });
assert.equal(isCleared({ hostId: 'h', at: 9 }, cleared), true);
assert.equal(isCleared({ hostId: 'h' }, cleared), true);
assert.equal(isCleared({ hostId: 'h', at: 10 }, cleared), false);
assert.equal(isCleared({ hostId: 'other', at: 1 }, cleared), false);
assert.equal(isCleared({ hostId: 'h', at: 1 }), false);

// @ and / as Desktop's composer reads them. VI: @ và / như ô nhập của Desktop đọc.
assert.deepEqual(tokenAt('@', 1), { sign: '@', word: '', start: 0 });
assert.deepEqual(tokenAt('see @src/ap', 11), { sign: '@', word: 'src/ap', start: 4 });
assert.deepEqual(tokenAt('/rev', 4), { sign: '/', word: 'rev', start: 0 });
assert.equal(tokenAt('fix /rev', 8), undefined);
assert.equal(tokenAt('mail@x', 6), undefined);
assert.equal(tokenAt('@a b', 4), undefined);

// "Changed N files": Claude edits and writes, Codex patches, one entry per file.
// VI: "Changed N files": Edit và Write của Claude, Patch của Codex, mỗi file một mục.
const nl = (...parts) => parts.join('\n');
assert.deepEqual(toolChanges('Write', { file_path: 'a.md', content: nl('x', 'y', '') }), [{ path: 'a.md', added: 2, removed: 0 }]);
assert.deepEqual(toolChanges('Edit', { file_path: 'a.md', old_string: 'x', new_string: nl('x', 'z') }), [{ path: 'a.md', added: 2, removed: 1 }]);
assert.deepEqual(toolChanges('MultiEdit', { file_path: 'b', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: '', new_string: 'c' }] }), [{ path: 'b', added: 2, removed: 1 }]);
assert.deepEqual(
   toolChanges('Patch', {
      changes: [
         { path: 'c.ts', kind: { type: 'update' }, diff: nl('--- a/c.ts', '+++ b/c.ts', '@@ -1 +1,2 @@', '-old', '+new', '+more') },
         { path: 'd.ts', kind: 'add', diff: nl('one', 'two') },
      ],
   }),
   [{ path: 'c.ts', added: 2, removed: 1 }, { path: 'd.ts', added: 2, removed: 0 }]
);
assert.deepEqual(toolChanges('Bash', { command: 'ls' }), []);
assert.deepEqual(mergeChanges([{ path: 'a', added: 1, removed: 0 }, { path: 'b', added: 1, removed: 1 }, { path: 'a', added: 2, removed: 3 }]), [
   { path: 'a', added: 3, removed: 3 },
   { path: 'b', added: 1, removed: 1 },
]);

// A chat at rest reads as its last turn's end; a live one keeps its state. VI: Chat đang nghỉ đọc theo kết thúc lượt cuối; chat đang chạy giữ trạng thái.
assert.equal(chatState('idle', { failed: false }), 'done');
assert.equal(chatState('idle', { failed: true }), 'failed');
assert.equal(chatState('working', { failed: false }), 'working');
assert.equal(chatState('idle'), 'idle');

// Two answers back in reverse order: only the newest question's is used. VI: Hai câu trả lời về ngược thứ tự: chỉ dùng của câu hỏi mới nhất.
const ask = newestOnly();
const used = [];
let first;
ask(new Promise((done) => (first = done)), (value) => used.push(value));
ask(Promise.resolve('@notes'), (value) => used.push(value));
await new Promise((done) => setTimeout(done, 0));
first('@n');
await new Promise((done) => setTimeout(done, 0));
assert.deepEqual(used, ['@notes']);
// An answer still on its way when the words change is dropped before the next question is asked.
// VI: Câu trả lời còn đang về khi chữ đổi bị bỏ trước khi câu hỏi kế tiếp được hỏi.
let late;
ask(new Promise((done) => (late = done)), (value) => used.push(value));
ask.drop();
late('@stale');
await new Promise((done) => setTimeout(done, 0));
assert.deepEqual(used, ['@notes']);
// What a chat does now, what it did, and what a request asks. VI: Chat đang làm gì, đã làm gì, và một yêu cầu hỏi gì.
assert.equal(doingLine({ tool: 'Edit', target: 'C:\\work\\daemon.ts' }), 'Editing daemon.ts');
assert.equal(doingLine({ tool: 'Bash', target: 'npm test' }), 'Running npm test');
assert.equal(doingLine({ tool: 'PowerShell', target: 'dir' }), 'Running dir');
assert.equal(doingLine({ tool: 'mcp__x', target: '' }), 'mcp__x');
assert.equal(doingLine(undefined), '');
const step = (name, input = {}) => ({ name, input });
assert.equal(stepsLabel([step('Read', { file_path: 'a' }), step('Read', { file_path: 'a' }), step('Read', { file_path: 'b' }), step('Bash')]), 'Read 2 files, ran 1 command');
assert.equal(stepsLabel([step('Grep'), step('Glob'), step('mcp__x')]), 'Made 2 searches, used 1 tool');
const approval = (tool, detail) => ({ kind: 'approval', chatId: 'c', worktree: 'w', tool, detail });
const listed = { bots: [], worktrees: [tree({ kind: 'chat', chatId: 'c', label: 'Fix search', status: 'waiting' })] };
assert.deepEqual(needLine(approval('Bash', 'ls'), listed), { title: 'Fix search', text: 'Run: ls' });
const unnamed = { bots: [], worktrees: [tree({ kind: 'chat', chatId: 'c', label: 'Claude Code', status: 'waiting' })] };
assert.equal(needLine(approval('Bash', 'ls'), unnamed).title, 'w');
assert.equal(askTitle('Write', '/a/b.ts'), 'Edit b.ts?');
assert.equal(askTitle('mcp__x', ''), 'Use mcp__x?');
assert.deepEqual(needLine(approval('Edit', '/a/b.ts')), { title: 'w', text: 'Edit b.ts' });
assert.deepEqual(needLine({ kind: 'bot', bot: 'Nunu', ask: 'Go?' }), { title: 'Nunu', text: 'Go?' });

// While the computer is in use nothing is told; what still waits when it is left is, once.
// VI: Khi máy tính đang được dùng thì không báo gì; thứ vẫn còn chờ lúc rời máy thì được báo, một lần.
const need = (approvalId) => ({ kind: 'approval', chatId: 'c', approvalId });
const keyOf = ({ approvalId }) => approvalId;
const quiet = toTell([], [need('1'), need('2')], new Set(), true, keyOf);
assert.deepEqual([quiet.tell.length, quiet.held.size], [0, 2]);
const left = toTell([need('1'), need('2')], [need('2'), need('3')], quiet.held, false, keyOf);
assert.deepEqual([left.tell.map(({ approvalId }) => approvalId), left.held.size], [['2', '3'], 0]);
assert.deepEqual(toTell([need('2'), need('3')], [need('2'), need('3')], left.held, false, keyOf).tell, []);

// Links, notifications, the whole of a request, drafts and damaged saved data.
// VI: Link, thông báo, toàn bộ nội dung yêu cầu, bản nháp và dữ liệu lưu bị hỏng.
for (const link of ['https://a.vn/x?y', 'HTTP://a.vn', 'mailto:a@b.vn']) assert.equal(safeLink(link), link);
for (const link of ['tel:1', 'intent://x', 'file:///x', 'javascript:x', 'flowie://pair?code=1', './a.md', 'https://a b']) assert.equal(safeLink(link), undefined);
const wants = (tool, detail) => ({ kind: 'approval', tool, detail });
assert.equal(canAnswerFromNotification(wants('Bash', 'ls'), false), true);
assert.equal(canAnswerFromNotification(wants('Bash', 'ls'), true), false);
assert.equal(canAnswerFromNotification(wants('Bash', 'x'.repeat(400)), false), false);
assert.equal(canAnswerFromNotification(wants('Bash', ''), false), false);
assert.equal(canAnswerFromNotification(wants('ExitPlanMode', 'plan'), false), false);
assert.equal(canAnswerFromNotification(wants('Write', 'notes.md'), false), false);
assert.equal(canAnswerFromNotification({ kind: 'bot', ask: 'x' }, false), false);
assert.deepEqual(askParts('Edit', { file_path: 'a.ts', old_string: 'x', new_string: 'y' }).map(({ kind, text }) => kind + text), ['plaina.ts', 'delx', 'addy']);
assert.deepEqual(askParts('Bash', { command: 'ls' }, 'Lists').map(({ text }) => text), ['ls', 'Lists']);
assert.equal(askParts('Write', { file_path: 'a', content: 'x'.repeat(5000) })[1].text.length, 5000);
assert.match(askParts('mcp__x', { a: 1 })[0].text, /"a": 1/);
assert.deepEqual(askParts('mcp__x', {}), []);
assert.deepEqual(draftsToKeep({ a: { text: 'x'.repeat(15000) }, b: { text: ' ' }, c: undefined, d: { text: 'y'.repeat(15000) }, e: { text: 'z' } }), { d: 'y'.repeat(15000), e: 'z' });
assert.deepEqual(parsed('[1]', true), [1]);
assert.deepEqual(parsed('{"a":1}'), { a: 1 });
for (const bad of [null, '', '{', 'null', '"x"', '[1]']) assert.equal(parsed(bad), undefined);
assert.equal(parsed('{}', true), undefined);
// Group chats: the newest conversation, the room of a member's chat, its line, and the name being typed.
// VI: Group chat: cuộc trò chuyện mới nhất, phòng của chat thành viên, dòng của nó, và tên đang gõ.
const talk = (id, at, more) => ({ id, title: '', at, chats: { b1: `${id}-b1` }, open: [], busy: [], ...more });
const group = (...talks) => ({ id: 'r', name: 'Release', members: ['b1'], answers: 'mentioned', talks });
const people = [{ id: 'b1', name: 'Em bé Nu' }];
const still = group(talk('old', 1), talk('new', 2, { last: { text: 'hi' } }));
assert.equal(newestTalk(still).id, 'new');
assert.equal(roomOf([still], 'old-b1').talk.id, 'old');
assert.equal(roomOf([still], undefined), undefined);
assert.equal(roomOf(undefined, 'old-b1'), undefined);
assert.deepEqual(roomText(still, people), { text: 'You: hi', state: 'idle' });
const at = (waiting) => ({ busy: [{ botId: 'b1', root: 'p', waiting }] });
assert.deepEqual(roomText(group(talk('a', 1, at(false))), people), { text: 'Em bé Nu working', state: 'working' });
assert.deepEqual(roomText(group(talk('a', 1, at(true)), talk('b', 2, at(false))), people), { text: 'Em bé Nu needs your approval', state: 'waiting' });
assert.deepEqual(mentionAt('ask @em bé', 10), { word: 'em bé', start: 4 });
assert.deepEqual(mentionAt('@', 1), { word: '', start: 0 });
assert.equal(mentionAt('mail a@b', 8), undefined);

const found = (line) => line.match(new RegExp(TERM_LINK, 'g')) ?? [];
assert.deepEqual(found('  at src/cart/total.ts:42 (1 failed)'), ['src/cart/total.ts:42']);
assert.deepEqual(found('Local: http://localhost:5173/, docs https://vite.dev/guide.'), ['http://localhost:5173/', 'https://vite.dev/guide']);
assert.deepEqual(found(String.raw`see C:\work\acme\a.ts:3:9 and ./b/c.json)`), [String.raw`C:\work\acme\a.ts:3:9`, './b/c.json']);
assert.deepEqual(found('15 passed, 1/2.5 done, file:// and javascript:alert(1)'), []);
assert.equal(isLocalAddress('http://localhost:5173/'), true);
assert.equal(isLocalAddress('http://127.0.0.1'), true);
assert.equal(isLocalAddress('http://localhost.evil.com/'), false);
assert.equal(isLocalAddress('http://localhost@evil.com/'), false);

console.log('ok: places');
