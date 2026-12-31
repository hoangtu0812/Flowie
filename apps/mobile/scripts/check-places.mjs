// Checks src/places.ts with Node's TypeScript stripping (Node 22.18+): what the first screen lists, what screens are called and
// where one stands. VI: Kiểm tra src/places.ts bằng chế độ bỏ kiểu TypeScript của Node (Node 22.18+): màn đầu tiên liệt kê gì,
// các màn tên gì và một màn đứng ở đâu.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { setLanguage } from '../src/words.ts';
import { chatName, deskAt, isBranchName, movedWords, pageRows, whereAt, whereWords, wordsBranch, branchesOf, firstRows, isOver, unopened, isTooOld, onePerProject, taskBranch, taskColumns, taskDraft, taskIn, askParts, askTitle, canAnswerFromNotification, canResend, draftsToKeep, parsed, safeLink, isLocalAddress, TERM_LINK, chatState, doingLine, mergeChanges, needLine, newestOnly, stepsLabel, tokenAt, toTell, toolChanges, ranFor, routeName, tabOf, settle, sharedImages, filePlace, matches, treeLines, underRoot, tabName, desksOf, leadOf, plainWords, problemText, projectsOf, rowsOf, sayOf, sessionRoute, spotOf, canAnswerInList, runningOf, unasked, worksOf, projectWords, noteWords, commandsFor, spentWords, merge, flowChoice, unlessLocked, fileAt, linkPieces } from '../src/places.ts';

// The desks: the one on the computer's screen, the shared desk, then the others with something open, and never a worktree with nothing
// open. Workers stand under the chat that gave them work, wherever they are, and a tab outside the tiles is kept apart.
// VI: Các bàn: bàn đang hiện trên màn hình máy tính, Bàn chung, rồi các bàn khác có thứ đang mở, và không bao giờ có worktree chưa mở gì. Worker
// VI: đứng dưới chat đã giao việc cho nó, dù ở đâu, và tab ngoài các ô được để riêng.
const chat = (id, chatId, more) => ({ id, kind: 'chat', chatId, label: '', status: 'idle', agent: 'claude', ...more });
const view = {
   changes: true,
   desks: { shown: 'r::a' },
   needs: [{ kind: 'terminal', tabId: '2', worktree: 'a', worktreeId: 'r::a', ptyId: 'p1', detail: 'rm x' }],
   doing: { w1: { tool: 'Edit', target: 'C:/w/a.ts' } },
   workers: { w1: { coordinator: 'Lead', chatId: 'lead' }, w2: { coordinator: 'Lead', chatId: 'lead', waitsFor: ['w1'] }, w3: { coordinator: 'One', chatId: 'w1' }, x: { coordinator: 'Gone', chatId: 'gone' } },
   worktrees: [
      { id: 'r::old', name: 'old', repo: 'Flowie', at: 1, tabs: [] },
      { id: 'r::b', name: 'b', repo: 'Flowie', branch: 'fix', tabs: [chat('8', 'w2', { label: 'Second', status: 'working' }), chat('9', 'x')] },
      { id: 'r::newer', name: 'newer', repo: 'Flowie', at: 2, tabs: [{ id: '10', kind: 'terminal', label: 'gone', status: 'ended' }] },
      {
         id: 'r::a', name: 'a', repo: 'Flowie', branch: 'main', front: '2', tiles: ['1', '2', '5', '6'],
         tabs: [chat('1', 'lead', { label: 'Lead' }), { id: '2', kind: 'terminal', ptyId: 'p1', label: '', status: 'running', agentState: 'blocked' }, { id: '3', kind: 'terminal', label: 'gone', status: 'ended' }, chat('4', 'w1', { status: 'working' }), { id: '5', kind: 'git', label: 'Git', status: 'idle' }, { id: '6', kind: 'file', path: 'src/a.ts', label: 'a.ts', status: 'idle' }, chat('7', 'w3'), { id: '11', kind: 'browser', path: 'http://localhost:3000', label: 'Shop', status: 'idle' }],
      },
      { id: 'desk', name: 'Shared desk', repo: 'Shared desk', tabs: [] },
      { id: 'r::nunu', name: 'nunu', repo: 'Flowie', tabs: [{ id: '12', kind: 'terminal', ptyId: 'p2', label: '', status: 'running' }] },
   ],
};
const desks = desksOf('h', view, new Map([['lead', { failed: true, at: 5, text: '**Said**  it' }]]));
assert.deepEqual(desks.map(({ name, note, shown, cards, more }) => [name, note, shown, cards.map(({ title }) => title), more.map(({ title }) => title)]), [
   ['Flowie', 'main', true, ['Lead', 'Terminal', 'Git', 'a.ts'], ['Shop']],
   ['Flowie', 'fix', false, ['Claude Code'], []],
   ['Flowie', 'nunu', false, ['Terminal'], []],
]);
const [lead, terminal] = desks[0].cards;
assert.deepEqual(lead.crew.map(({ chatId, tree }) => [chatId, tree]), [['w2', 'r::b'], ['w1', 'r::a'], ['w3', 'r::a']]);
assert.deepEqual([lead.state, terminal.state], ['failed', 'waiting']);
// In the order they started, those of a worker right after it, and one that said it is done is done.
// VI: Theo thứ tự bắt đầu, worker của một worker đứng ngay sau nó, và worker đã báo xong là đã xong.
const timed = { ...view, workers: { w1: { ...view.workers.w1, startedAt: 1, running: true }, w2: { coordinator: 'Lead', chatId: 'lead', startedAt: 3, doneAt: 9, done: true }, w3: { ...view.workers.w3, startedAt: 2 } }, worktrees: view.worktrees.map((tree) => ({ ...tree, tabs: tree.tabs.map((tab) => (tab.chatId === 'w2' ? { ...tab, status: 'idle' } : tab)) })) };
assert.deepEqual(desksOf('h', timed)[0].cards[0].crew.map(({ chatId, depth, state, running }) => [chatId, depth, state, running]), [['w1', 0, 'working', true], ['w3', 1, 'idle', undefined], ['w2', 0, 'done', undefined]]);
assert.deepEqual(desks[0].cards.map(({ route }) => route.name), ['session', 'terminal', 'changes', 'file']);
assert.deepEqual(rowsOf(desks).map(({ tab }) => tab.id), ['1', '8', '4', '7', '2', '5', '6', '11', '9', '12']);
assert.deepEqual(projectsOf(view).map(({ id }) => id), ['r::newer', 'r::old']);
assert.deepEqual(leadOf(view, 'w3'), { worktreeId: 'r::a', tabId: 'lead' });
assert.equal(leadOf({ ...view, workers: { a: { coordinator: 'b', chatId: 'b' }, b: { coordinator: 'a', chatId: 'a' } } }, 'a'), undefined);
// Flowie Desktop before 0.42.0 is too old for this app; later ones say so by their automations, also when there are none.
// VI: Flowie Desktop trước 0.42.0 quá cũ với app này; các bản sau cho biết qua danh sách lịch tự động, kể cả khi trống.
assert.equal(isTooOld({ host: 'h', needs: [], bots: [{ id: 'b1' }], rooms: [], worktrees: [], sessions: 0 }), true, 'as 0.41.0 answers');
assert.equal(isTooOld({ host: 'h', needs: [], bots: [], rooms: [], worktrees: [], automations: [], sessions: 0 }), false, 'as 0.42.0 to 0.46.1 answer');
assert.equal(isTooOld({ host: 'h', needs: [], worktrees: [], automations: [], sessions: 0 }), false);
// With nothing open there is one empty desk to begin from, and an older computer shows each open tab. VI: Khi không mở gì vẫn có một bàn trống để bắt đầu, còn máy đời cũ thì hiện mọi tab đang mở.
assert.deepEqual(desksOf('h', { needs: [], worktrees: [view.worktrees[0]] }).map(({ id, cards, shown }) => [id, cards.length, shown]), [['desk', 0, false]]);
assert.deepEqual(desksOf('h', { ...view, desks: { shown: 'desk' } }).map(({ id }) => id), ['r::b', 'r::a', 'r::nunu']);
assert.equal(desksOf('h', { ...view, desks: undefined, workers: undefined, worktrees: [{ ...view.worktrees[3], tiles: undefined }] })[0].cards.length, 7);

// A computer with a desk for each project. Two repositories share a name, a tab works in another project than its desk, one worktree is gone, and
// two tabs are named by no desk: each is still there once. VI: Máy tính có bàn cho từng dự án. Hai repository trùng tên, một tab làm việc ở dự án
// VI: khác với bàn của nó, một worktree đã mất, và hai tab không bàn nào nêu: mỗi tab vẫn có mặt đúng một lần.
{
   const DAY = 86_400_000;
   const repo = (id, name) => ({ id, name, main: `${id}::/${id}` });
   const tree = (repoId, name, more) => ({ id: `${repoId}::/${name === 'main' ? repoId : name}`, name, repo: { s: 'web', a: 'api', o: 'web' }[repoId], branch: name, tabs: [], ...more });
   const lines = (count) => Array.from({ length: count }, (_, at) => chat('n' + at, 'cn' + at, { label: 'Old ' + at, last: 'done' }));
   const messy = {
      desks: { shown: 's::/s' },
      needs: [],
      workers: { helper: { coordinator: 'Boss', chatId: 'boss' } },
      projects: [
         { id: 'desk', name: 'Desk', repos: [], tabs: ['d1', 'd2'], tiles: ['d1'] },
         { id: 's::/s', name: 'Shop', repos: [repo('s', 'web'), repo('a', 'api')], tabs: ['s1', 'x1', 'a1', 's2', 's1', 'nobody', ...lines(12).map(({ id }) => id)], tiles: ['s1', 'x1'], front: 'x1' },
         { id: 'o::/o', name: 'Other', repos: [repo('o', 'web')], tabs: [], tiles: [] },
         { id: 'e::/e', name: 'Empty', repos: [repo('e', 'e')], tabs: [], tiles: [] },
      ],
      worktrees: [
         { id: 'desk', name: 'Shared desk', repo: '', tabs: [chat('d1', 'cd1', { label: 'Notes' })] },
         tree('s', 'main', { at: 5, tabs: [chat('s1', 'boss', { label: 'Boss' }), ...lines(12)] }),
         tree('s', 'fix', { at: 9, pr: { number: 7, state: 'open' }, tabs: [chat('s2', 'helper', { status: 'working' })] }),
         tree('s', 'idle', { at: 7 }),
         tree('a', 'main', { tabs: [chat('a1', 'ca1', { status: 'waiting', label: 'Ask' })] }),
         tree('o', 'main', { tabs: [chat('x1', 'cx1', { label: 'Guest' }), chat('late', 'clate', { label: 'Late' })] }),
         tree('o', 'lost', { gone: true, tabs: [chat('d2', 'cd2', { label: 'Lost' })] }),
         { id: 'z::/z', name: 'z', repo: 'z', tabs: [chat('z1', 'cz1', { label: 'Stray' })] },
         { id: 'e::/e', name: 'e', repo: 'e', branch: 'main', at: 3, tabs: [] },
      ],
   };
   const all = desksOf('h', messy);
   assert.deepEqual(all.map(({ id, name, shown }) => [id, name, shown]), [['s::/s', 'Shop', true], ['desk', 'Shared desk', false], ['o::/o', 'Other', false]]);
   const every = rowsOf(all).map(({ tab }) => tab.id);
   assert.deepEqual([...every].sort(), messy.worktrees.flatMap(({ tabs }) => tabs.map(({ id }) => id)).sort());
   const [shop, shared, other] = all;
   assert.deepEqual(rowsOf(all).filter(({ tab }) => !/^n/.test(tab.id)).map(({ title, branch, pr }) => [title, branch, pr?.number]), [
      ['Boss', 'web · main', undefined], ['Claude Code', 'web · fix', 7], ['Guest', 'web · main', undefined], ['Ask', 'api · main', undefined],
      ['Notes', undefined, undefined], ['Lost', 'web · folder gone', undefined], ['Stray', 'z · z', undefined],
      ['Late', 'main', undefined],
   ]);
   assert.deepEqual([shop.cards.map(({ title }) => title), shop.front, shared.more.length, other.tiled], [['Boss', 'Guest'], 'x1', 2, false]);
   // The first screen: tiles, and what waits or works. VI: Màn đầu tiên: các ô, và thứ đang chờ hoặc đang làm việc.
   assert.deepEqual([firstRows(shop).rows.map(({ title }) => title), firstRows(shop).rest], [['Boss', 'Guest', 'Ask'], 12]);
   assert.deepEqual([firstRows(shop, 2).rows.map(({ title }) => title), firstRows(shop, 2).rest], [['Boss', 'Ask'], 13]);
   assert.deepEqual(branchesOf(shop, messy).map(({ name, count }) => [name, count]), [['web · fix', 1], ['web · main', 13], ['api · main', 1], ['web · main', 1], ['web · idle', 0]]);
   // Folded: ended a day ago, in no tile. VI: Được gấp: xong từ một ngày trước, không nằm trong ô.
   const now = 10 * DAY;
   const old = shop.more.filter((row) => isOver(row, shop, now));
   assert.equal(old.length, 12);
   assert.equal(isOver({ ...old[0], at: now - DAY + 1 }, shop, now), false);
   assert.equal(isOver({ ...old[0], tab: { ...old[0].tab, ended: now - DAY + 1 } }, shop, now), false, 'the computer has started again since');
   assert.equal(isOver({ ...old[0], state: 'working' }, shop, now), false);
   assert.equal(isOver(shop.cards[1], shop, now), false);
   assert.equal(isOver({ ...other.cards[0], last: 'said' }, other, now), true, 'a desk whose tiles are not told');
   // Projects with nothing open are one line each; a branch with nothing open is still found by a search. VI: Dự án không mở gì thì mỗi dự án một
   // VI: dòng; nhánh không mở gì vẫn tìm được.
   assert.deepEqual([projectsOf(messy).map(({ id }) => id), unopened(messy).map(({ id }) => id)], [['e::/e'], ['s::/idle', 'e::/e']]);
   assert.deepEqual(onePerProject({ ...messy, desks: {} }).map(({ id }) => id), ['s::/s', 'a::/a', 'o::/o', 'e::/e', 'z::/z']);
   assert.equal(filePlace(messy, all).id, 's::/s');
   assert.deepEqual(routeName({ name: 'session', hostId: 'h', worktreeId: 's::/fix', tabId: 'helper' }, messy), { title: 'Claude Code', place: 'Shop · web · fix · #7' });
   assert.equal(spotOf(all, { name: 'session', hostId: 'h', worktreeId: 'o::/o', tabId: 'cx1' }, messy).desk.id, 's::/s');
   // A chat that went to another branch is found by the route it was opened with. VI: Chat đã sang nhánh khác vẫn tìm được bằng route lúc nó được mở.
   const before = { name: 'session', hostId: 'h', worktreeId: 's::/s', tabId: 'helper' };
   assert.deepEqual([tabOf(before, messy).tree.id, spotOf(all, before, messy).row.tree, routeName(before, messy).place], ['s::/fix', 's::/fix', 'Shop · web · fix · #7']);
   // The page of a desk by branch: a worker stands alone when its lead is elsewhere. VI: Trang của bàn theo nhánh: worker đứng riêng khi chat chính ở nơi khác.
   assert.deepEqual([pageRows(shop).length, pageRows(shop, 's::/fix').map(({ title, depth }) => [title, depth]), pageRows(shop, 's::/idle')], [15, [['Claude Code', undefined]], []]);
   assert.deepEqual([deskAt(messy, 'a::/x'), deskAt(messy, 'z::/z'), deskAt({}, 'a::/x')], ['s::/s', 'z::/z', 'a::/x']);
   assert.deepEqual([whereAt(messy, 's::/fix'), whereAt(messy, 'desk'), whereAt(messy, 'nowhere'), whereAt({ ...messy, projects: undefined }, 's::/fix')], [{ before: 'Shop', branch: 'web · fix', pr: 7 }, { before: 'Shared desk' }, undefined, undefined]);
   assert.equal(whereWords(undefined, 'fix'), 'fix');
   // Two at work in one folder are told of each other; not a worker and its lead, one that rests, or a chat elsewhere. VI: Hai bên cùng làm trong một thư mục
   // VI: thì được báo về nhau; không báo worker và chat chính của nó, bên đang nghỉ, hay chat ở nơi khác.
   const crowd = (workers) => {
      const tabs = [chat('p1', 'one', { status: 'working', label: 'One' }), chat('p2', 'two', { status: 'waiting', label: 'Two' }), chat('p3', 'rests', {})];
      const all = rowsOf(desksOf('h', { ...messy, workers, worktrees: [tree('s', 'main', { tabs }), tree('s', 'fix', { tabs: [chat('p4', 'away', { status: 'working' })] })] }));
      return Object.fromEntries(all.map(({ chatId, near }) => [chatId, near?.title]));
   };
   assert.deepEqual(crowd({}), { one: 'Two', two: 'One', rests: undefined, away: undefined });
   assert.deepEqual(crowd({ two: { coordinator: 'One', chatId: 'one' } }), { one: undefined, two: undefined, rests: undefined, away: undefined });
   // Nothing open anywhere, and a computer that names no desk at all. VI: Không mở gì ở đâu, và máy tính không nêu bàn nào.
   const bare = messy.worktrees.map((one) => ({ ...one, tabs: [] }));
   assert.deepEqual(desksOf('h', { ...messy, desks: {}, worktrees: bare }).map(({ id, repos, cards }) => [id, repos, cards.length]), [['desk', [], 0]]);
   assert.equal(rowsOf(desksOf('h', { ...messy, projects: [] })).length, every.length);
}

// Among the tabs in no tile, those that wait or work come first, then those that just ended a turn. VI: Trong các tab không nằm trong ô, thứ đang chờ hoặc đang làm việc đứng trước, rồi tới thứ vừa xong một lượt.
const fold = desksOf('h', { needs: [], workers: { k: { coordinator: 'Boss', chatId: 'c5' } }, worktrees: [{ id: 'r::a', name: 'a', repo: 'F', tiles: ['1'], tabs: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map((id, at) => chat(String(at + 1), id, id === 'c4' ? { status: 'working' } : {})) }, { id: 'r::b', name: 'b', repo: 'F', tabs: [chat('9', 'k', { status: 'waiting' })] }] }, new Map([['c3', { at: 1 }], ['c6', { at: 2 }]]))[0].more;
assert.deepEqual([fold.map(({ chatId }) => chatId), worksOf(fold)], [['c5', 'c4', 'c6', 'c3', 'c2'], 1]);
// A chat at work without a tab, under its own name. VI: Chat đang làm việc mà không có tab, mang tên của chính nó.
const loose = { ...view, running: [{ chatId: 'n', worktreeId: 'desk', place: '~', title: '', agent: 'codex', status: 'working' }, { chatId: 'w9', worktreeId: 'r::nunu', place: 'Nunu', title: 'Checker', agent: 'claude', status: 'waiting' }] };
assert.deepEqual(runningOf('h', loose).map(({ title, place, state, route }) => [title, place, state, route.tabId]), [['Codex', 'Shared desk', 'working', 'n'], ['Checker', 'Nunu', 'waiting', 'w9']]);
assert.equal(routeName({ name: 'session', hostId: 'h', worktreeId: 'r::nunu', tabId: 'w9' }, loose).title, 'Checker');
assert.deepEqual(runningOf('h', view), []);
// Its request goes by that name too, and then the list below leaves it out. VI: Yêu cầu của nó cũng mang tên đó, và khi đó danh sách bên dưới bỏ nó ra.
const asks = { kind: 'approval', chatId: 'w9', worktree: 'checkout', tool: 'Bash', detail: 'ls' };
assert.equal(needLine(asks, loose).title, 'Checker');
assert.deepEqual(unasked(runningOf('h', loose), [asks]).map(({ chatId }) => chatId), ['n']);
// "main" is in every repository, so those go by the repository. VI: Repository nào cũng có "main", nên các dòng đó mang tên repository.
assert.deepEqual([{ name: 'shop', repo: 'Shop', branch: 'main' }, { name: 'Shop', repo: 'Shop', branch: 'dev' }, { name: 'Shop', repo: 'Shop' }, { name: 'wt', repo: 'Shop', branch: 'fix' }, { name: 'wt', repo: 'Shop' }].map(projectWords), [['Shop', 'main'], ['Shop', 'dev'], ['Shop', ''], ['fix', 'Shop'], ['wt', 'Shop']]);
// The computer's own notes in the app's language, and nobody else's. VI: Ghi chú của chính máy tính theo ngôn ngữ của app, còn chữ của người khác thì giữ nguyên.
setLanguage('vi');
assert.deepEqual(['Resumed from the session history.', 'A copy of the session. Anything.', 'A new chat with what was said in Claude Code.', 'Handed off from Codex.', 'Flowie added the brief of FL-1 with 3 likely files.', 'Flowie added the brief of FL-1.', 'Flowie could not read FL-1, so its brief was not added.', 'Codex reported an error.'].map(noteWords), ['Tiếp tục từ lịch sử phiên.', 'Bản sao của phiên. Phiên gốc giữ nguyên.', 'Chat mới, mang theo những gì đã nói trong Claude Code.', 'Nhận tiếp từ Codex.', 'Flowie đã thêm tóm tắt của FL-1 kèm 3 file có thể liên quan.', 'Flowie đã thêm tóm tắt của FL-1.', 'Flowie không đọc được FL-1, nên chưa thêm tóm tắt của task này.', 'Codex reported an error.']);
setLanguage('en');

// What a row says. VI: Một dòng nói gì.
assert.deepEqual([lead, terminal, ...lead.crew.slice(0, 2)].map((row) => sayOf(row, view)), [{ text: 'Said it', step: undefined }, { text: 'rm x', asks: true }, { text: 'Starts after: w1' }, { text: '', step: 'Editing a.ts' }]);
assert.equal(plainWords('## Done\n- see [the log](http://x) and `a.ts`\n```ts\nx\n```'), 'Done see the log and a.ts x');
// Only a command that shows whole can be allowed from the first screen. VI: Chỉ lệnh hiện trọn vẹn mới cho phép được từ màn đầu tiên.
const inList = (tool, detail, kind = 'approval') => canAnswerInList({ kind, tool, detail });
assert.deepEqual([inList('Bash', 'pnpm test'), inList('PowerShell', 'a\nb\nc'), inList('Bash', 'x'.repeat(121)), inList('Bash', 'a\nb\nc\nd'), inList('Bash', ''), inList('Edit', 'a.ts'), inList('AskUserQuestion', ''), inList('Bash', 'rm x', 'terminal')], [true, true, false, false, false, false, false, false]);

// The project a flow runs in is chosen on its card, never by a plain yes; a computer that sends no list keeps its yes.
// VI: Dự án để chạy quy trình được chọn trên thẻ của nó, không bao giờ bằng lời đồng ý suông; máy tính không gửi danh sách thì giữ nút đồng ý.
const projects = [{ id: 'r::C:/shop', name: 'shop' }];
assert.deepEqual(flowChoice({ task: 'DTD-1', projects }), { task: 'DTD-1', title: '', flow: '', projects, unread: true });
assert.equal(flowChoice({ task: 'fix the total', flow: 'Short', projects: [] }).unread, false);
assert.equal(flowChoice({ task: 'DTD-1' }), undefined);
assert.equal(needLine({ kind: 'approval', tool: 'FlowieRun', chatId: 'c', worktree: 'Desk', detail: 'Run a flow?', choose: true }).text, 'Choose a project for the flow');

// Where a screen stands and what is beside it. VI: Một màn đứng ở đâu và bên cạnh có gì.
const session = (worktreeId, tabId) => ({ name: 'session', hostId: 'h', worktreeId, tabId });
const beside = (route) => {
   const spot = spotOf(desks, route, view);
   return spot && [spot.row.title, spot.lead?.title, spot.among.length];
};
assert.deepEqual(beside(session('r::a', 'lead')), ['Lead', undefined, 4]);
assert.deepEqual(beside(session('r::b', 'w2')), ['Second', 'Lead', 3]);
assert.deepEqual(beside({ name: 'tile', hostId: 'h', worktreeId: 'r::a', tabId: '11' }), ['Shop', undefined, 0]);
assert.equal(beside({ name: 'sessions', hostId: 'h' }), undefined);
assert.equal(beside(session('r::a', 'gone')), undefined);

// A screen's name: the tab's own, its agent's, or what the route knew before the computer listed it.
// VI: Tên của một màn: tên của tab, tên agent của nó, hoặc những gì route biết trước khi máy tính liệt kê nó.
assert.deepEqual(routeName(session('r::a', 'lead'), view), { title: 'Lead', place: 'Flowie · main' });
assert.deepEqual(routeName(session('r::a'), view), { title: 'Lead', place: 'Flowie · main' });
assert.deepEqual(routeName(session('r::a', 'new')), { title: 'Chat', place: '' });
assert.deepEqual(routeName({ name: 'terminal', hostId: 'h', ptyId: 'new', title: 'Flowie · main' }, view), { title: 'Terminal', place: 'Flowie · main' });
assert.equal(tabOf({ name: 'terminal', hostId: 'h', ptyId: 'p1', title: '' }, view).tab.id, '2');
assert.equal(tabOf({ name: 'files', hostId: 'h', worktreeId: 'r::a' }, view), undefined);

// A session that is open goes to its tab. VI: Phiên đang mở thì đi tới tab của nó.
assert.equal(sessionRoute('h', { place: 'p' }), undefined);
assert.equal(sessionRoute('h', { place: 'p', open: { worktreeId: 'r::a', ptyId: 'p1' } }).name, 'terminal');
assert.deepEqual(sessionRoute('h', { place: 'p', open: { worktreeId: 'r::a', chatId: 'c' } }), session('r::a', 'c'));

// Git's own words for a folder that is gone never reach a person. VI: Lời của chính Git về một thư mục đã mất không bao giờ tới người dùng.
assert.equal(problemText(new Error("fatal: cannot change to 'C:/x': No such file or directory")), 'This project’s folder is no longer on the computer.');
assert.equal(problemText(new Error('ENOENT: no such file or directory, open x'), true), 'This file is no longer on the computer.');
assert.equal(problemText(new Error('Too large')), 'Too large');

// Tabs of one place that would read the same are numbered, and an ended one does not count.
// VI: Các tab cùng một nơi mà đọc giống nhau thì được đánh số, và tab đã kết thúc không được tính.
const twins = { tabs: ['a', undefined, 'b', 'c'].map((ptyId, id) => ({ id: 'twin' + id, kind: 'terminal', ptyId, label: '', status: 'running' })) };
assert.deepEqual([0, 2, 3].map((at) => tabName(twins, twins.tabs[at])), ['Terminal', 'Terminal 2', 'Terminal 3']);
// When the first one closes the others keep their numbers, and a new one takes the free one.
// VI: Khi tab đầu đóng, các tab khác giữ số của mình, và tab mới lấy số còn trống.
const later = { tabs: [...twins.tabs.slice(2), { ...twins.tabs[0], id: 'new' }] };
assert.deepEqual(later.tabs.map((tab) => tabName(later, tab)), ['Terminal 2', 'Terminal 3', 'Terminal']);
assert.deepEqual([14_900, 240_000, 3_780_000, -5].map(ranFor), ['14s', '4m', '1h 3m', '0s']);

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

// A panel follows the finger to one of its stops, or closes. VI: Bảng theo ngón tay tới một trong các nấc, hoặc đóng.
assert.equal(settle(0.05, 0, 0.33, false), 'tall');
assert.equal(settle(0.3, 0, 0.33, true), 'low');
assert.equal(settle(0.5, 0, 0.33, false), 'closed');
assert.equal(settle(0.3, -1, 0.33, false), 'tall');
assert.equal(settle(0.1, 1, 0.33, true), 'low');
assert.equal(settle(0.36, 1, 0.33, false), 'closed');
assert.equal(settle(0.05, 0, 0, false), 'low');
assert.equal(settle(0.2, 0, 0, false), 'closed');
assert.equal(settle(0.02, 1, 0, true), 'closed');

// The link of a share, as Android's Uri writes it. VI: Link của một lần chia sẻ, đúng như Uri của Android ghi ra.
assert.deepEqual(sharedImages('flowie://share?at=1&uri=content%3A%2F%2Fmedia%2F1%3Fa%3Db%26c&uri=content%3A%2F%2Fx%2F%C3%A1%20b'), ['content://media/1?a=b&c', 'content://x/á b']);
assert.deepEqual(sharedImages('flowie://share?at=1'), []);
assert.equal(sharedImages('flowie://pair?code=1'), undefined);

// A message goes again only when the phone can send all of it. VI: Một tin chỉ được gửi lại khi điện thoại gửi được trọn vẹn.
const png = { name: 'a.png', mime: 'image/png', size: 1, ref: '12345678-a.png' };
assert.equal(canResend({}), true);
assert.equal(canResend({ attachments: [png] }), true);
assert.equal(canResend({ attachments: [png, { ...png, mime: 'application/pdf' }] }), false);
assert.equal(canResend({ attachments: [{ ...png, ref: undefined }] }), false);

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
const listed = { worktrees: [{ id: 'r::w', name: 'w', repo: 'r', tabs: [{ kind: 'chat', chatId: 'c', label: 'Fix search', status: 'waiting' }] }] };
assert.deepEqual(needLine(approval('Bash', 'ls'), listed), { title: 'Fix search', text: 'Run: ls' });
const unnamed = { worktrees: [{ id: 'r::w', name: 'w', repo: 'r', tabs: [{ kind: 'chat', chatId: 'c', label: 'Claude Code', status: 'waiting' }] }] };
assert.equal(needLine(approval('Bash', 'ls'), unnamed).title, 'w');
assert.equal(askTitle('Write', '/a/b.ts'), 'Edit b.ts?');
assert.equal(askTitle('mcp__x', ''), 'Use mcp__x?');
assert.deepEqual(needLine(approval('Edit', '/a/b.ts')), { title: 'w', text: 'Edit b.ts' });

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
assert.equal(canAnswerFromNotification({ kind: 'terminal', detail: 'x' }, false), false);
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
const found = (line) => line.match(new RegExp(TERM_LINK, 'g')) ?? [];
assert.deepEqual(found('  at src/cart/total.ts:42 (1 failed)'), ['src/cart/total.ts:42']);
assert.deepEqual(found('Local: http://localhost:5173/, docs https://vite.dev/guide.'), ['http://localhost:5173/', 'https://vite.dev/guide']);
assert.deepEqual(found(String.raw`see C:\work\acme\a.ts:3:9 and ./b/c.json)`), [String.raw`C:\work\acme\a.ts:3:9`, './b/c.json']);
assert.deepEqual(found('C:/work/acme/a.ts:3 and src/a.ts:42-50.'), ['C:/work/acme/a.ts:3', 'src/a.ts:42-50']);
assert.deepEqual(found('15 passed, 1/2.5 done, file:// and javascript:alert(1)'), []);
assert.equal(isLocalAddress('http://localhost:5173/'), true);
assert.equal(isLocalAddress('http://127.0.0.1'), true);
assert.equal(isLocalAddress('http://localhost.evil.com/'), false);
assert.equal(isLocalAddress('http://localhost@evil.com/'), false);

// Search: every word counts, in any case and with or without Vietnamese accents.
// VI: Tìm kiếm: mọi từ đều tính, không phân biệt hoa thường và dấu tiếng Việt.
assert.ok(matches('bao CAO', 'Báo cáo tuần') && matches('đang', 'dang') && matches('dang', 'Đang mở') && matches('  main fix ', 'Fix it', undefined, 'Flowie · main'));
assert.ok(!matches('fix gone', 'Fix it'));

// Files are looked for on the desk in front, else in the project used last. VI: File được tìm ở bàn đang ở trước, không thì ở dự án dùng gần nhất.
assert.deepEqual(filePlace(view, desks), { id: 'r::a', name: 'Flowie · main' });
assert.equal(filePlace(view, []).id, 'r::newer');
assert.equal(filePlace(undefined, []), undefined);

// A path from a terminal goes to the computer relative to its worktree. VI: Đường dẫn từ terminal gửi tới máy tính theo dạng tương đối với worktree.
assert.equal(underRoot('r::C:/work/app', 'c:\\Work\\app\\src\\a.ts'), 'src/a.ts');
assert.equal(underRoot('r::/work/app', '/work/application/a.ts'), '/work/application/a.ts');
assert.equal(underRoot('r::/work/app', 'src/a.ts'), 'src/a.ts');

// The file and line an agent names, in the forms agents write. VI: File và dòng mà agent nêu, theo các dạng agent hay viết.
const spaced = 'r::C:/My Work/app';
for (const [link, path, line] of [
   ['src/a.ts', 'src/a.ts', undefined],
   ['src/a.ts:42', 'src/a.ts', 42],
   ['a.ts:42:7', 'a.ts', 42],
   ['src/a.ts:42-50', 'src/a.ts', 42],
   ['src/a.ts#L42-L50', 'src/a.ts', 42],
   [String.raw`c:\my work\APP\src\a.ts:3:9`, 'src/a.ts', 3],
   ['C:/My%20Work/app/a.ts', 'a.ts', undefined],
   ['C:/other/a.ts:1', 'C:/other/a.ts', 1],
]) assert.deepEqual(fileAt(spaced, link), { path, line }, link);
for (const link of ['https://a.vn/b.ts', 'mailto:a@b.vn', 'mailto:1@b.vn', 'file:///x/a.ts', 'javascript:x', 'intent://x', '#top']) assert.equal(fileAt(spaced, link), undefined, link);

// What prose holds to press. Without a worktree, only addresses. VI: Những gì chạm được trong văn xuôi. Không có worktree thì chỉ có địa chỉ.
const pressed = (words, tree = spaced) => linkPieces(words, tree).filter(({ isLink }) => isLink).map(({ text }) => text);
assert.deepEqual(pressed('Sửa src/a.ts:42:7, (./b/c.json) và https://a.vn/x.'), ['src/a.ts:42:7', './b/c.json', 'https://a.vn/x']);
assert.deepEqual(pressed(String.raw`C:\My Work\app\a.ts:3, C:/My Work/app/src/b.ts; D:\x\c.ts`), [String.raw`C:\My Work\app\a.ts:3`, 'C:/My Work/app/src/b.ts', String.raw`D:\x\c.ts`]);
for (const words of ['a/b', 'npm run build', 'and/or', '31/12/2026', '1/2.5', 'km/h.', 'v1.2', 'a.ts', '~/a/b.ts', 'application/vnd.ms-excel', 'origin/main...HEAD', 'thư/mục/a.md', 'app/[id]/x/page.tsx', 'file:///C:/x/a.ts']) assert.deepEqual(pressed(words), [], words);
assert.deepEqual(linkPieces('src/a.ts and https://a.vn').filter(({ isLink }) => isLink).map(({ text }) => text), ['https://a.vn']);
// Without the limit this ends as a path, after seconds of search. VI: Không có giới hạn thì chuỗi này thành đường dẫn, sau nhiều giây tìm.
const data = `${'ab/cd/ef'.repeat(5000)}.ts`;
assert.deepEqual(linkPieces(data, spaced), [{ text: data, isLink: false }]);
assert.equal(linkPieces('x src/a.ts, ~/b/c.ts y', spaced).map(({ text }) => text).join(''), 'x src/a.ts, ~/b/c.ts y');

// The file tree. VI: Cây file.
const held = { '': { entries: [{ name: 'src', folder: true }, { name: 'docs', folder: true }, { name: 'a.md' }], more: true }, src: { entries: [] }, docs: 'Gone' };
assert.deepEqual(treeLines({}, []).map(({ note }) => note), ['loading']);
assert.deepEqual(treeLines(held, ['src', 'docs']).map(({ note, path, depth, open }) => [note ?? path, depth, open]), [
   ['src', 0, true], ['empty', 1, undefined], ['docs', 0, true], ['problem', 1, undefined], ['a.md', 0, false], ['more', 0, undefined],
]);
assert.equal(new Set(treeLines(held, ['src', 'docs']).map(({ key }) => key)).size, 6);

// Commands are found without accents and in either language; Git leads to the worktree's own screen, and what the computer lacks is left out.
// VI: Lệnh tìm được khi không gõ dấu và bằng cả hai ngôn ngữ; Git dẫn tới màn của đúng worktree, và thứ máy tính chưa có thì bỏ đi.
{
   const tree = { id: 'r::/a', name: 'a', repo: 'web', branch: 'fix/cart', tabs: [] };
   const home = { ...view, worktrees: [tree], projects: [], changes: true, git: { push: true } };
   const keys = (query, of = home) => commandsFor(query, 'h', of).map(({ key }) => key);
   assert.deepEqual([keys('giao dien'), keys('THEME'), keys('muc dung')], [['look'], ['look'], ['usage']]);
   assert.deepEqual([keys('giay phep'), keys('licences')], [['notices'], ['notices']]);
   assert.deepEqual(keys('push'), ['git:r::/a']);
   assert.deepEqual(commandsFor('merge cart', 'h', home)[0].go, { name: 'changes', hostId: 'h', worktreeId: 'r::/a' });
   assert.deepEqual([keys('worktree'), keys('worktree', { ...home, git: undefined }), commandsFor('push', 'h')], [['tree'], [], []]);
   // Tasks: one worktree stands for its project, the filters, and the line that gives a task. VI: Task: một worktree đại diện cho dự án, các bộ lọc, và dòng giao task.
   const two = { ...home, tasks: true, desks: { shown: 'r::/b' }, worktrees: [...home.worktrees, { ...home.worktrees.find(({ id }) => id === 'r::/a'), id: 'r::/b' }] };
   assert.deepEqual(onePerProject(two).map(({ id }) => id), ['r::/b']);
   assert.deepEqual([keys('flowie issue', two), keys('flowie issue')], [['tasks:r::/b'], []]);
   const columns = [{ name: 'Todo', category: 'UNSTARTED', tasks: [{ id: 'A-1', title: 'Sửa giá', priority: 'NONE', mine: true }, { id: 'A-2', title: 'Giỏ hàng', priority: 'NONE', tags: ['Web'] }] }];
   const left = (...how) => taskColumns(columns, ...how)[0].tasks.map(({ id }) => id);
   assert.deepEqual([left('', false), left('', true), left('gio web', false), left('a-1', false)], [['A-1', 'A-2'], ['A-1'], ['A-2'], ['A-1']]);
   assert.equal(taskIn(taskDraft('DTD-12', 'Look at the cart first')), 'DTD-12');
   assert.equal(taskDraft('DTD-13', taskDraft('DTD-12', 'Look at the cart first')), taskDraft('DTD-13', 'Look at the cart first'));
   // A branch of its own is named with a task or without one. VI: Nhánh riêng có tên dù có gắn task hay không.
   assert.deepEqual([chatName('\n Fix the fee \nand more'), chatName(taskDraft('DTD-12', 'Look at the cart')), chatName(taskDraft('DTD-12'))], ['Fix the fee', 'DTD-12 Look at the cart', 'DTD-12']);
   assert.deepEqual([taskIn('Do task DTD-12 and more'), taskIn('see DTD-12'), taskIn('')], [undefined, undefined, undefined]);
   assert.deepEqual([wordsBranch('Làm tròn thuế: 1 đồng'), wordsBranch('…'), taskBranch('DTD-12', '…')], ['lam-tron-thue-1-dong', '', 'dtd-12']);
   assert.deepEqual(['fix/cart', 'a', '', 'a b', 'a..b', '-a', '.a', 'a/', 'a.lock', 'a@{1}', 'a*'].filter(isBranchName), ['fix/cart', 'a']);
   assert.deepEqual([movedWords('main → fix', { keep: 'take', count: 2 }), movedWords('main → fix', { keep: 'leave', count: 0 }), movedWords('fix → main', { keep: 'take', count: 2, back: true })], ['main → fix · brought 2 files', 'main → fix', 'fix → main · taken back']);
   assert.equal(taskBranch('DTD-12', 'Task của dự án trên điện thoại: danh sách, board'), 'dtd-12-task-cua-du-an-tren');
   assert.deepEqual([spentWords({ tokens: 128_400, priced: 2, costUsd: 0.416 }), spentWords({ tokens: 2_340_000, priced: 0, costUsd: 0 }), spentWords({ tokens: 999_600, priced: 0, costUsd: 0 })].map((one) => one.match(/[\d.]+[KM]|\$[\d.]+/g)), [['128K', '$0.42'], ['2.3M'], ['1.0M']]);
}
// A row that left stays where it was seen, also when several left, when the first did, or when the others changed places; one that is back stands once.
// VI: Dòng đã rời vẫn ở chỗ đang thấy, kể cả khi nhiều dòng cùng rời, khi dòng đầu rời, hay khi các dòng khác đổi chỗ; dòng quay lại chỉ có một.
{
   const list = (words) => [...words].map((key) => ({ key }));
   const seen = (before, now, left = (one) => one) => merge(list(before), list(now), left).map(({ key }) => key).join('');
   assert.deepEqual([seen('abcd', 'ad'), seen('abc', 'bc'), seen('abc', ''), seen('abcd', 'dca'), seen('ab', 'xab'), seen('abc', 'abc')], ['abcd', 'abc', 'abc', 'dcab', 'xab', 'abc']);
   assert.equal(seen('abc', 'c', (one) => (one.key === 'b' ? undefined : one)), 'ac');
}

// A question left open answers nothing while the app is locked, and answers again once it is not; every question of the app is such a one.
// VI: Hộp thoại còn mở không trả lời gì khi app đang khoá, và trả lời lại khi đã mở khoá; mọi hộp thoại hỏi của app đều như vậy.
{
   let locked = false;
   const did = [];
   const [cancel, go] = unlessLocked([{ text: 'Cancel', style: 'cancel' }, { text: 'Go', onPress: () => did.push('go') }], () => locked);
   assert.deepEqual([cancel.text, cancel.style, go.text], ['Cancel', 'cancel', 'Go']);
   locked = true;
   cancel.onPress();
   go.onPress();
   assert.deepEqual(did, []);
   locked = false;
   cancel.onPress();
   go.onPress();
   assert.deepEqual(did, ['go']);
   const src = new URL('../src/', import.meta.url);
   const open = readdirSync(src).filter((name) => /^(?!.*generated).*\.tsx?$/.test(name) && /\bAlert\b(?=[^\n]*from 'react-native')|\bAlert\.\w+\(/.test(readFileSync(new URL(name, src), 'utf8')));
   assert.deepEqual(open, ['question.ts']);
}
console.log('ok: places');
