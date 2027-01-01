// Checks src/room.ts with Node's TypeScript stripping (Node 22.18+): what a phone shows of the room of a project's PM, which card is open and
// which plan a message goes with, what it does with a computer that has no rooms, and that the page of the flow is still found by a search.
// VI: Kiểm tra src/room.ts bằng chế độ bỏ kiểu TypeScript của Node (Node 22.18+): điện thoại hiện gì từ phòng PM của một dự án, thẻ nào còn mở và
// VI: tin nhắn đi kèm kế hoạch nào, làm gì với máy tính chưa có phòng, và trang Quy trình vẫn tìm thấy được bằng ô tìm kiếm.
import assert from 'node:assert/strict';
import { flowNeeds, runsAt } from '../src/flows.ts';
import { chatOf, against, answersOf, resultOf, begunWith, botIn, botName, modelWord, cardIn, cardInSight, cardOf, cardOn, countsOf, dayWords, feedOf, inView, isBotOfPm, isUsed, readOn, rightsOf, roomNeeds, roomOf, roomsOf, shownFor, standingOf, stripOf, turnOf, typedYes, withAnswer, yesTo } from '../src/room.ts';
import { commandsFor, desksOf, projectsOf, routeName } from '../src/places.ts';
import { setLanguage } from '../src/words.ts';

setLanguage('en');
const both = (words) => ({ vi: words, en: words });
const task = (identifier) => ({ identifier, title: `do ${identifier}` });
const code = { id: 's1', role: 'code', kind: 'code', name: both('Code'), state: 'run' };
const job = (id, state, more) => ({ id, task: task(id), state, steps: [code], asks: [], ...more });
const plan = (id, more) => ({ id, rev: 1, hash: 'h', at: 1, task: task('KV-9'), goal: 'a goal', flow: 'F', steps: [{ id: 'c', kind: 'code', name: both('Code'), agent: 'claude', access: 'auto', brief: 'does it' }], ...more });
const ask = { id: 'q', at: 5, step: 's1', why: 'rounds', title: both('Free?'), text: both(''), facts: [], options: [{ id: 'yes', label: both('Yes') }] };
const room = (more) => ({ desk: 'r::main', pm: { agent: 'claude', state: 'rest' }, most: 2, team: [{ id: 'code', kind: 'code', name: both('Code'), icon: '', what: '', access: 'auto', jobs: [] }], plans: [], jobs: [], ...more });
const need = { kind: 'approval', chatId: 'bot', worktreeId: 'r::w', worktree: 'w', agent: 'claude', approvalId: 'a1', tool: 'Bash', detail: 'pnpm test\n--all', at: 1 };
const view = (rooms, more) => ({ rooms, needs: [], worktrees: [{ id: 'r::main', name: 'main', repo: 'Shop', tabs: [] }], flows: { runs: [{ id: 'KV-2', steps: [{ id: 's1', chatId: 'bot' }] }] }, ...more });

// A computer from before the rooms sends none, which is no fault; the runs of its flows stay as they are. VI: Máy tính trước khi có phòng thì không gửi, và đó không phải lỗi; các lần chạy quy trình của nó giữ nguyên.
assert.deepEqual(roomsOf(undefined), []);
assert.deepEqual(roomsOf(view(undefined)), []);
assert.equal(roomOf(view(undefined), 'r::main'), undefined);
assert.equal(cardOf(view(undefined), need), undefined);
// The page of the flow is reached by the search, with a room or without, as the first screen has the PM in its place. VI: Trang Quy trình vào được bằng ô tìm, có phòng hay không, vì màn đầu đã đặt PM vào chỗ của nó.
for (const words of ['quy trinh', 'quy trình', 'flow']) {
   for (const rooms of [undefined, [room()]]) assert.equal(commandsFor(words, 'h', view(rooms)).filter(({ go }) => go.name === 'flow' && go.worktreeId === 'r::main').length, 1, words);
}

// A desk finds its room by any of its repositories, and no other's. VI: Bàn tìm được phòng theo bất kỳ repository nào của nó, và không lấy phòng của bàn khác.
const projects = [{ id: 'q::main', name: 'Shop', repos: [{ id: 'q' }, { id: 'r' }], tabs: [], tiles: [] }];
const one = view([room()], { projects });
assert.equal(roomOf(one, 'q::main').desk, 'r::main');
assert.equal(roomOf(one, 'x::main'), undefined);
assert.equal(roomsOf(one), roomsOf(one), 'made once for each answer, so what shows it is not drawn for nothing');
assert.deepEqual([isUsed(room()), isUsed(room({ pm: { agent: 'claude', state: 'new' } })), isUsed(room({ pm: { agent: 'claude', state: 'new' }, plans: [plan('p')] }))], [true, false, true]);

// A bot that asks to run a command makes its job wait for the person and come first, and the request has a card. VI: Bot xin chạy lệnh làm việc của nó thành đang chờ người dùng và đứng đầu, và yêu cầu có một thẻ.
const busy = view([room({ jobs: [job('KV-1', 'run'), job('KV-2', 'run', { now: { step: 's1', role: 'code', words: both('Reads'), since: 1 } }), job('KV-3', 'queue', { place: 1 })] })], { needs: [need, { ...need, approvalId: 'a2', chatId: 'another' }] });
const now = roomOf(busy, 'r::main');
assert.deepEqual(now.jobs.map(({ id }) => id), ['KV-2', 'KV-1', 'KV-3']);
assert.equal(standingOf(now.jobs[0], now).en, 'Code asks to run: pnpm test');
assert.equal(countsOf(now).en, '3 jobs, 1 running, 1 for you');
assert.deepEqual(cardOf(busy, need), { desk: 'r::main', job: 'KV-2', card: 'a1' });
assert.equal(cardOf(busy, busy.needs[1]), undefined, 'a chat that is no bot of the PM keeps its own way');
assert.equal(cardOn(now.jobs[0]), 'a1');
assert.deepEqual(feedOf(now, []).map(({ kind }) => kind), ['bot']);

// A question of a job has its card in the room; one of a run led by a chat of its own has not. VI: Câu hỏi của một việc có thẻ trong phòng; câu hỏi của lần chạy do chat riêng dẫn thì không.
const asked = { kind: 'flow', runId: 'KV-1', askId: 'q', worktreeId: 'r::w', worktree: 'w', task: '', detail: both(''), at: 1 };
const waits = (more) => view([room({ jobs: [job('KV-1', 'ask', { asks: [ask], ...more })] })]);
assert.equal(cardOf(waits(), asked).card, 'q');
assert.equal(cardOf(waits({ lead: 'own' }), asked), undefined);

// A plan, a bot's question and a job that could not begin wait for the person too, each once and each with its way in (DTD-2457); what the computer's room
// counts is the same number. VI: Kế hoạch, câu hỏi của bot và việc không bắt đầu được cũng đang chờ người dùng, mỗi thứ một lần và có lối vào riêng (DTD-2457);
// VI: phòng trên máy tính cũng đếm ra đúng số đó.
const choice = { ...code, state: 'ask', card: 'c9', question: 'Which port?' };
const needing = view([room({ plans: [plan('p')], jobs: [job('KV-1', 'ask', { steps: [choice] }), job('KV-2', 'ask', { steps: [{ ...code, state: 'ask', question: 'Why?' }] }), job('KV-3', 'queue', { problem: both('No commit') }), job('KV-4', 'run')] })]);
const all = roomNeeds(needing);
assert.deepEqual(all.map(({ detail }) => detail.en), ['The plan waits for your go-ahead', 'Code asks: Which port?', 'Code asks: Why?', 'Could not begin: No commit']);
assert.deepEqual(all.map((one) => cardOf(needing, one)), [{ desk: 'r::main', card: 'p' }, { desk: 'r::main', job: 'KV-1', card: 'c9' }, { desk: 'r::main', job: 'KV-2' }, { desk: 'r::main', job: 'KV-3' }]);
assert.match(countsOf(roomOf(needing, 'r::main')).en, /4 for you/);
assert.equal(new Set(all.map(({ askId }) => askId)).size, 4);
// The choice of how commands run makes a new version of the same card; words the PM changed are a card to tell of again. VI: Chọn cách chạy lệnh thì thành bản mới của cùng thẻ; PM đổi lời thì phải báo lại.
const keyOf = (more) => roomNeeds(view([room({ plans: [plan('p', more)] })]))[0].askId;
assert.equal(keyOf({ rev: 2, hash: 'i' }), keyOf());
assert.notEqual(keyOf({ rev: 2, goal: 'another' }), keyOf());
assert.deepEqual(roomNeeds(view(undefined)), []);

// A step that goes on by itself is in no list, count or bell, and its job has no button that says "Answer" (DTD-2473); the same question without a time still is.
// VI: Bước tự đi tiếp không nằm trong danh sách, số đếm hay chuông nào, và việc của nó không có nút "Trả lời" (DTD-2473); cũng câu hỏi đó mà không có giờ thì vẫn có.
const rests = { ...ask, id: 'q-rest', why: 'limit', until: 9e12 };
const alone = (asks, state) => view([room({ jobs: [job('KV-1', state, { asks })] })], { flows: { runs: [{ id: 'KV-1', task: task('KV-1'), worktreeId: 'r::w', asks, steps: [] }] } });
const marks = (asks, state) => [flowNeeds(alone(asks, state)).map(({ askId }) => askId), countsOf(roomOf(alone(asks, state), 'r::main')).en, cardOn(job('KV-1', state, { asks }))];
assert.deepEqual(marks([rests], 'run'), [[], '1 job, 1 running', undefined]);
assert.deepEqual(marks([rests, ask], 'ask'), [['q'], '1 job, 1 for you', 'q']);
assert.deepEqual(runsAt([{ id: 'a', worktreeId: 'r::w', asks: [rests], startedAt: 1 }, { id: 'b', worktreeId: 'r::w', asks: [], startedAt: 2 }, { id: 'c', worktreeId: 'r::w', asks: [ask], startedAt: 0 }], 'r::main').map(({ id }) => id), ['c', 'b', 'a']);
assert.deepEqual(feedOf(roomOf(alone([rests], 'run'), 'r::main'), []).map(({ kind, open }) => [kind, open]), [['ask', true]], 'its card is still there to go on sooner');

// A question with no answers to press is answered in the chat of the very bot that asks; once it is closed, or with a bot that has no chat, there is none.
// VI: Câu hỏi không có câu trả lời nào để bấm thì trả lời trong chat của đúng bot đang hỏi; đã đóng, hoặc bot không có chat, thì không có.
const direct = (chats, card = 'c9') => view([room({ jobs: [job('KV-1', 'run'), job('KV-2', 'ask', { steps: [code, { ...code, id: 's2', state: 'ask', card, question: 'Why?' }] })] })], { flows: { runs: [{ id: 'KV-1', steps: [{ id: 's2', chatId: 'other' }] }, { id: 'KV-2', steps: [{ id: 's1', chatId: 'bot' }, { id: 's2', ...chats }] }] } });
assert.deepEqual([chatOf(direct({ chatId: 'asker' }), 'KV-2', 'c9'), chatOf(direct({}), 'KV-2', 'c9'), chatOf(direct({ chatId: 'asker' }, 'c10'), 'KV-2', 'c9'), chatOf(undefined, 'KV-2', 'c9')], ['asker', undefined, undefined, undefined]);

// Three jobs, then a line; one while the person writes: the one that needs them. VI: Ba việc rồi tới một dòng; khi đang gõ thì một việc: việc cần người dùng.
const five = { ...now, jobs: [job('1', 'run'), job('2', 'ask', { asks: [ask] }), job('3', 'run'), job('4', 'queue'), job('5', 'queue'), job('6', 'done')] };
const ids = ({ jobs, rest }) => [jobs, rest].map((list) => list.map(({ id }) => id).join('')).join(' ');
assert.deepEqual([ids(stripOf(five, false, false)), ids(stripOf(five, true, false)), ids(stripOf(five, false, true)), ids(stripOf(room(), false, true))], ['123 45', '12345 ', '2 ', ' ']);

// Lines are read on from the last one; the same answer twice adds nothing and changes nothing. VI: Các dòng được đọc tiếp từ dòng cuối; cùng một câu trả lời tới hai lần thì không thêm và không đổi gì.
const had = [{ n: 1 }, { n: 2 }];
assert.deepEqual(readOn(undefined, had), had);
assert.deepEqual(readOn([], []), []);
assert.equal(readOn(had, [{ n: 2 }]), had);
assert.deepEqual(readOn(had, [{ n: 2 }, { n: 3 }]), [{ n: 1 }, { n: 2 }, { n: 3 }]);

// A plan keeps its buttons only while the computer has that very plan open. VI: Kế hoạch chỉ còn nút khi máy tính vẫn mở đúng kế hoạch đó.
const day = 86_400_000;
const noon = new Date(2027, 0, 2, 12).getTime();
const lines = [
   { n: 1, at: noon - day, kind: 'say', text: 'go on' },
   { n: 2, at: noon - day, kind: 'plan', plan: plan('p') },
   { n: 3, at: noon, kind: 'plan', plan: plan('p', { rev: 2, hash: 'i' }) },
   { n: 4, at: noon, kind: 'plan', plan: plan('old') },
   { n: 5, at: noon, kind: 'plan-end', plan: 'old', how: 'dropped' },
];
const open = roomOf(view([room({ plans: [plan('p', { rev: 2, hash: 'i' })] })]), 'r::main');
const feed = feedOf(open, lines);
assert.deepEqual(feed.map(({ kind, open: isOpen, how }) => [kind, isOpen, how].filter((part) => part !== undefined).join(' ')), ['day', 'me', 'plan false changed', 'day', 'plan true', 'plan false dropped']);
assert.deepEqual(feed.map(cardIn), [undefined, undefined, undefined, undefined, 'p', undefined]);
assert.deepEqual([dayWords(noon, noon), dayWords(noon - day, noon)], ['Today', 'Yesterday']);

// A bot's question with answers is a card while its job names it, then a line with what was pressed. An older computer sends none, and it stays a note.
// VI: Câu hỏi của bot kèm câu trả lời là thẻ khi việc của nó còn nêu thẻ đó, sau đó là một dòng nói đã bấm gì. Máy tính cũ không gửi câu trả lời, và nó vẫn là ghi chú.
const choices = { card: 'c1', by: both('Code'), text: 'Free above 500?', options: ['Go ahead', 'No'] };
const question = { n: 1, at: noon, kind: 'note', job: 'KV-1', words: both('Code asks'), choices };
const standing = roomOf(view([room({ jobs: [job('KV-1', 'ask', { steps: [{ ...code, card: 'c1' }] })] })]), 'r::main');
const [, card] = feedOf(standing, [question]);
assert.deepEqual([card.kind, card.open, card.line.text, card.line.options, card.line.task.identifier, cardIn(card)], ['choices', true, 'Free above 500?', ['Go ahead', 'No'], 'KV-1', 'c1']);
assert.equal(cardOn(standing.jobs[0]), 'c1', 'the button of the job leads to it');
const closed = roomOf(view([room({ jobs: [job('KV-1', 'run')] })]), 'r::main');
const [, pressed] = feedOf(closed, [question, { n: 2, at: noon, kind: 'say', text: 'No', card: 'c1' }]);
assert.deepEqual([pressed.open, pressed.chosen, cardIn(pressed)], [false, 'No', undefined]);
assert.deepEqual([feedOf(room(), [question])[1].open, feedOf(closed, [{ ...question, choices: undefined }])[1].kind], [false, 'note']);
// A tap takes the place of another suggestion and leaves the person's own words. VI: Chạm vào thì thay gợi ý khác và giữ chữ người dùng tự gõ.
assert.deepEqual(['', ' ', 'No', 'But only inland. '].map((draft) => withAnswer(draft, choices.options, 'Go ahead')), ['Go ahead', 'Go ahead', 'Go ahead', 'But only inland. Go ahead']);

// A message goes with a plan only when its card was in sight as it was begun and as it was sent, unchanged, and no other is open. VI: Tin nhắn chỉ đi kèm một kế hoạch khi thẻ của nó nằm trong tầm mắt cả lúc bắt đầu gõ
// VI: lẫn lúc gửi, không đổi, và không còn kế hoạch nào khác đang mở.
const sees = () => true;
const begun = cardInSight(open, sees);
assert.deepEqual(begun, { id: 'p', rev: 2, hash: 'i' });
assert.deepEqual(shownFor(open, begun, sees), begun);
assert.equal(shownFor(open, begun, () => false), undefined);
assert.equal(shownFor(open, undefined, sees), undefined);
assert.equal(shownFor(open, { ...begun, rev: 1 }, sees), undefined);
assert.equal(shownFor(roomOf(view([room({ plans: [plan('p', { rev: 2, hash: 'i' }), plan('other')] })]), 'r::main'), begun, sees), undefined);
// A card taller than the list is in sight when it fills half of it, at its end too; one of which less than half is seen is not.
// VI: Thẻ cao hơn danh sách vẫn là đang hiện khi chiếm nửa danh sách, kể cả ở phần cuối thẻ; thẻ thấy chưa tới nửa thì không.
const sized = (y, height, top, tall) => inView({ y, height }, { top, tall });
assert.deepEqual([sized(100, 700, 466, 348), sized(100, 700, 0, 800), sized(100, 300, 0, 260), sized(100, 300, 300, 600), sized(0, 700, 560, 348), sized(0, 100, 0, 0)], [true, true, true, false, false, false]);
// A yes tells of the task only when the plan makes one, by the button as by a message. VI: Lời đồng ý chỉ nói tới task khi kế hoạch có tạo task, bằng nút cũng như bằng tin nhắn.
const makes = plan('p', { rev: 2, hash: 'i', newTask: 'Shop' });
const yeses = [yesTo(makes), typedYes(roomOf(view([room({ plans: [makes] })]), 'r::main'), begun, sees)];
assert.deepEqual(yeses, [{ ...begun, taskShown: true }, { ...begun, taskShown: true }]);
assert.deepEqual([yesTo(plan('p', { rev: 2, hash: 'i' })), typedYes(open, begun, sees), typedYes(open, begun, () => false)], [begun, begun, undefined]);
// "Go ahead" tapped on the card of a bot's question is no yes to the plan in sight, and neither is it once edited. The person's own words in an emptied box are.
// VI: "Làm đi" chạm trên thẻ câu hỏi của bot không phải đồng ý kế hoạch đang hiện, và sửa rồi gửi cũng không. Chữ người dùng tự gõ vào ô đã xoá hết thì có.
const begins = (drawn, kept, from) => typedYes(open, begunWith(drawn, kept, from, () => cardInSight(open, sees)), sees);
assert.deepEqual([begins('Go ahead', 'Go ahead', undefined), begins('', 'Go ahead', undefined), begins('', '', undefined)], [undefined, undefined, begun]);
// A keyboard that corrects "lam" into "Lam" empties the box in between: the person's words keep the plan, and a suggestion still gets none.
// VI: Bàn phím sửa "lam" thành "Lam" thì xoá trắng ô ở giữa chừng: chữ người dùng tự gõ vẫn giữ kế hoạch, còn gợi ý vẫn không có.
assert.deepEqual([begins('lam', '', begun), begins('Yes', '', undefined)], [begun, undefined]);

// What a bot may do is said only once the project has chosen it. VI: Bot được làm gì chỉ được nói khi dự án đã chọn.
const step = plan('p').steps[0];
assert.deepEqual([rightsOf(step), rightsOf(step, true), rightsOf({ ...step, agent: 'codex', access: 'edit' }), rightsOf({ ...step, access: 'ask' }), rightsOf({ ...step, kind: 'rc', access: 'read' }, true)], ['runs commands by itself in its own branch', '', 'runs commands by itself in its own branch', 'ask first', 'read only']);

// The first screen has a card for a project whose PM was used or waits, though nothing is open there; a PM nobody wrote to gives none, and the
// project stays among those to open. VI: Màn đầu có thẻ cho dự án mà PM đã được dùng hoặc đang chờ, dù không mở gì; PM chưa ai nhắn thì không có thẻ, và dự án vẫn nằm trong nhóm để mở.
const fresh = { agent: 'claude', state: 'new' };
const bare = (pm, more) => view([room({ ...(pm && { pm }), ...more })], { projects: [{ id: 'r::main', name: 'Shop', repos: [{ id: 'r' }], tabs: [], tiles: [] }] });
const shownAt = (home) => [desksOf('h', home).filter(({ id }) => id === 'r::main').length, projectsOf(home).filter(({ id }) => id === 'r::main').length];
assert.deepEqual([bare(undefined), bare(fresh), bare(fresh, { plans: [plan('p')] })].map((home) => shownAt(home)), [[1, 0], [0, 1], [1, 0]]);
assert.deepEqual(shownAt({ ...bare(undefined), rooms: undefined }), [0, 1], 'an older computer has no PM');
assert.equal(countsOf(roomOf(bare(fresh, { plans: [plan('p')] }), 'r::main')).en, '1 for you');
assert.deepEqual(['claude-opus-5-6', 'claude-haiku-4-5-20251001', 'gpt-5.6-codex', undefined].map(modelWord), ['Opus 5.6', 'Haiku 4.5', 'gpt-5.6-codex', undefined]);
// The PM goes by the name the person gave it; a computer from before that sends none. VI: PM mang tên người dùng đặt; máy tính bản trước không gửi tên.
assert.deepEqual([botName(five).en, botName({ ...five, pm: { ...five.pm, name: { vi: 'Nam', en: 'Nam' } } }, 'nobody').en], ['PM', 'Nam']);
assert.equal(countsOf(five).en, '5 jobs, 2 running, 1 for you');
assert.deepEqual([routeName({ name: 'room', hostId: 'h', desk: 'r::main' }, busy).title, routeName({ name: 'room', hostId: 'h', desk: 'r::main', job: 'KV-2' }, busy).title], ['PM · Shop', 'KV-2']);

// The button of a job is the one the computer takes. VI: Nút của một việc đúng là nút mà máy tính nhận.
assert.deepEqual(['queue', 'run', 'ask', 'paused', 'broken', 'done', 'stopped'].map((state) => turnOf(job('1', state))), [undefined, 'pause', 'pause', 'on', 'again', undefined, undefined]);
assert.equal(turnOf(job('1', 'queue', { problem: { vi: 'x', en: 'x' } })), 'again');
assert.deepEqual([turnOf(job('1', 'run', { lead: 'own' })), turnOf(job('1', 'broken', { asks: [ask] }))], [undefined, 'pause']);
// Only a bot of the PM is held to one command at a time. VI: Chỉ bot của PM mới bị giới hạn từng lệnh một.
assert.deepEqual([isBotOfPm(busy, 'bot'), isBotOfPm(busy, 'own'), isBotOfPm(view(undefined), 'bot')], [true, false, false]);
// The PM and each role have their own row of the picture. VI: PM và mỗi vai có hàng riêng trong hình.
assert.deepEqual([botIn(room(), undefined, 'sleep'), botIn(room(), 'code', 'sleep')].map(([pose]) => pose), [0, 0]);
assert.notEqual(botIn(room(), undefined, 'sleep')[1], botIn(room(), 'code', 'sleep')[1]);
// Only a merge is pressed on the computer; another question on the same step keeps its answers. VI: Chỉ việc gộp mới bấm trên máy tính; câu hỏi khác ở cùng bước vẫn giữ câu trả lời.
assert.deepEqual(answersOf({ ...ask, step: 'merge', merge: true }), []);
assert.deepEqual(answersOf({ ...ask, step: 'merge' }), ask.options);

// A finished job has a card in place of its line; one given up with nothing merged, one led by its own chat, one without a goal and one that is gone have not.
// VI: Việc đã xong có thẻ thay cho dòng; việc bỏ mà chưa gộp gì, việc do chat riêng dẫn, việc không có mục tiêu và việc không còn trong phòng thì không.
const ends = (more, what = 'done') => resultOf({ ...room(), jobs: [job('KV-1', 'done', { goal: 'g', endedAt: 2, ...more })] }, { kind: 'job', job: 'KV-1', task: task('KV-1'), what })?.id;
const merged = { pull: { number: 1, url: 'u', state: 'merged' } };
assert.deepEqual([ends(), ends({ state: 'stopped' }, 'stopped'), ends({ lead: 'own' }), ends({ goal: undefined }), ends({ state: 'stopped', ...merged }, 'stopped')], ['KV-1', undefined, undefined, undefined, 'KV-1']);
assert.equal(resultOf(room(), { kind: 'job', job: 'KV-1', task: task('KV-1'), what: 'done' }), undefined);
// A new line stands with the one it took the place of; the first version of a plan marks nothing. VI: Dòng mới đứng cùng dòng nó thay; bản đầu của kế hoạch thì không đánh dấu gì.
assert.deepEqual(against(['a', 'b'], undefined), [{ text: 'a' }, { text: 'b' }]);
assert.deepEqual(against(['a', 'c'], ['a', 'b', 'd']), [{ text: 'a' }, { text: 'c', fresh: true, was: 'b' }, { was: 'd', fresh: true }]);
console.log('ok: room');
