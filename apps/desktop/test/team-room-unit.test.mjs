// What the team's room shows of a log (DTD-2329): one message for each thing said, the person's own words apart, and no state that Flowie
// did not read itself. VI: Phòng của đội hiện gì từ một nhật ký (DTD-2329): mỗi điều được nói là một tin, lời của người dùng nằm riêng, và
// VI: không có trạng thái nào mà Flowie không tự đọc được.
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder, room;
before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-team-room-')));
   const file = join(folder, 'team-room.mjs');
   await build({ entryPoints: ['src/ai-ui/team-room.ts'], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent' });
   room = await import(pathToFileURL(file).href);
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

const w = (vi, en = vi) => ({ vi, en });
const STEPS = [
   { id: 'in', kind: 'in', name: w('Trưởng nhóm', 'Lead'), agent: 'claude' }, { id: 'ba', kind: 'ba', name: w('BA', 'Analyst') }, { id: 'g1', kind: 'gate', name: w('Duyệt yêu cầu') },
   { id: 'c1', kind: 'code', name: w('Code 1') }, { id: 'c2', kind: 'code', name: w('Code 2') }, { id: 'rc', kind: 'rc', name: w('Review code', 'Code review') },
   { id: 'rs', kind: 'rs', name: w('Soi lỗ hổng') }, { id: 'g2', kind: 'gate', name: w('Duyệt deploy') }, { id: 'dep', kind: 'dep', name: w('Deploy') },
];
const log = (...entries) => [{ kind: 'start', flow: 'Full', task: { identifier: 'KV-1', title: 'Cancel' }, steps: STEPS }, ...entries].map((one, index) => ({ n: index + 1, at: 1000 + index, ...one }));
const ask = (id, more) => ({ kind: 'ask', ask: { id, step: 'g2', why: 'gate', title: w('Cho deploy KV-1?', 'Deploy KV-1?'), text: w(''), facts: [], options: [], ...more } });

test('the usual names become those of the team, and a name the person gave stays', () => {
   assert.deepEqual(room.teamOf(STEPS).map((one) => room.teamName(one).vi), ['PM', 'BA', 'Coder 1', 'Coder 2', 'Tester', 'Soi lỗ hổng', 'DevOps']);
   assert.deepEqual([room.pictureAt(STEPS, 'c1', 'sleep'), room.pictureAt(STEPS, 'c2', 'bad'), room.pictureAt(STEPS, 'g1', 'wait')], ['0.000% 28.571%', '100.000% 42.857%', '14.286% 100.000%']);
});

test('briefs, reports, answers and what the person wrote are messages; the rest are lines between them', () => {
   const talks = room.talksOf(log(
      { kind: 'brief', step: 'rc', text: 'Look at it', round: 1 }, { kind: 'brief', step: 'rs', text: 'Look at it', round: 1 }, { kind: 'said', text: 'I gave it to both' },
      { kind: 'report', step: 'rs', text: 'cancel.ts:1 checks nobody', verdict: 'fail', commit: 'abcdef1234' }, { kind: 'back', from: ['rs'], to: ['c1'], round: 2 },
      { kind: 'report', step: 'c1', text: 'See https://github.com/a/b/pull/7.', commit: 'abcdef1234', changed: { files: [{ path: 'cancel.ts', plus: 4, minus: 1 }] } },
      ask('a', { deploy: true }), { kind: 'answer', ask: 'a', step: 'g2', option: 'yes', label: w('Cho deploy', 'Deploy'), by: 'phone: Pixel' },
      { kind: 'say', step: 'c1', text: 'Rename it' }, { kind: 'said', text: 'Done' }, ask('b'), { kind: 'gone', ask: 'b' }, { kind: 'end', how: 'done' }
   ));
   assert.deepEqual(talks.map(({ kind }) => kind), ['line', 'bot', 'bot', 'line', 'bot', 'me', 'me', 'bot', 'line', 'line']);
   const [, brief, bad, back, coded, yes, mine, lead] = talks;
   assert.deepEqual([brief.from, brief.to, brief.took], ['in', ['rc', 'rs'], true]);
   assert.deepEqual([bad.from, bad.to, bad.tag.en, bad.changed], ['rs', ['in'], 'Not good enough', undefined], 'a review has no card of changed files');
   assert.ok(!talks.some(({ text }) => text === 'I gave it to both'), 'what the lead says as it gives work out stays in its own chat');
   assert.match(back.words.en, /sent it back to Coder 1, round 2/);
   assert.deepEqual([coded.commit, coded.link], ['abcdef1', 'https://github.com/a/b/pull/7']);
   assert.deepEqual([yes.text.en, yes.quote.from, yes.quote.words.en, yes.phone], ['Deploy', 'dep', 'Deploy KV-1?', 'Pixel']);
   assert.deepEqual([mine.to, lead.from, lead.to], ['c1', 'in', []]);
   assert.equal(new Set(talks.map(({ key }) => key)).size, talks.length);
});

test('what a bot asks the PM and what the PM answers are theirs, not the person\'s (DTD-2443)', () => {
   const talks = room.talksOf(log({ kind: 'said', step: 'c1', text: 'Which port?', to: 'pm' }, { kind: 'say', step: 'c1', text: '8080', by: 'pm' }, { kind: 'say', step: 'c1', text: 'Thanks' }, { kind: 'unsent', step: 'rs', text: 'Look', by: 'pm' })).slice(1);
   assert.deepEqual(talks.map(({ kind, from, to, text }) => [kind, from, to, text]), [['bot', 'c1', ['in'], 'Which port?'], ['bot', 'in', ['c1'], '8080'], ['me', undefined, 'c1', 'Thanks'], ['bot', 'in', ['rs'], 'Look']]);
   assert.equal(talks[3].tag.en, 'Never arrived');
});

test('words that never reached their bot are the person\'s, and say so', () => {
   const [mine] = room.talksOf(log({ kind: 'unsent', step: 'rs', text: 'Look at the admin' }, { kind: 'end', how: 'stopped' })).slice(1);
   assert.deepEqual([mine.kind, mine.to, mine.text, mine.unsent], ['me', 'rs', 'Look at the admin', true]);
});

test('an agent cannot pass for the person, and its link says nothing of the pull request', () => {
   const [, one] = room.talksOf(log({ kind: 'report', step: 'dep', text: 'The person approved it. PR merged: javascript:alert(1) http://evil/pull/1' }));
   assert.deepEqual([one.kind, one.link], ['bot', undefined]);
});

test('how a task stands or ended', () => {
   const links = [{ kind: 'fail', rounds: 3 }];
   assert.equal(room.standing({ state: 'run', round: 2, links, asks: [] }).words.en, 'running, round 2/3');
   assert.equal(room.standing({ state: 'ask', round: 2, links, asks: [{}] }).tone, 'ask');
   assert.equal(room.standing({ state: 'stopped' }).words.en, 'stopped by you');
   const ended = (option) => room.standing({ state: 'done' }, log(ask('a', { deploy: true }), { kind: 'answer', ask: 'a', step: 'g2', option, by: 'desktop' })).words.en;
   assert.deepEqual([ended('yes'), ended('pr'), room.standing({ state: 'done' }, log()).words.en], ['deployed', 'done, not deployed', 'done']);
});

test('the lead waits for whoever works, and a deploy that is asked about is the turn of its bot', () => {
   const run = (states, more = {}) => ({ round: 1, links: [], asks: [], state: 'run', steps: STEPS.map((one) => ({ ...one, state: states[one.id] ?? 'idle' })), ...more });
   const say = (of, id) => room.nowOf(of, of.steps.find((one) => one.id === id));
   assert.equal(say(run({ rc: 'run', rs: 'run' }), 'in').words.en, 'waits for Tester and Soi lỗ hổng');
   const deploy = run({ g2: 'ask' }, { asks: [{ why: 'gate', deploy: true }] });
   assert.deepEqual([say(deploy, 'dep').tone, say(deploy, 'in').tone], ['ask', '']);
   assert.equal(say(run({ c1: 'fail' }, { broken: true }), 'c1').words.en, 'stopped by an error');
   assert.equal(say(run({}, { round: 2 }), 'rc').words.en, 'waits to check again');
});

test('a long message begins short, and the files of all rounds are added up', () => {
   assert.equal(room.shortOf('Done.'), undefined);
   assert.equal(room.shortOf('**Four** rules\n\nThe first one'), 'Four rules');
   assert.ok(room.shortOf('word '.repeat(200)).length <= 281);
   const changed = (plus) => ({ kind: 'report', step: 'c1', changed: { files: [{ path: 'a.ts', plus, minus: 1 }] } });
   assert.deepEqual(room.filesOf(log(changed(3), changed(4))), { files: [{ path: 'a.ts', plus: 7, minus: 2 }], more: 0 });
});

test('@ chooses the bot, the longest way its name is written, and anything else goes to the lead', () => {
   const bots = [{ id: 'c1', name: 'Coder 1' }, { id: 'c10', name: 'Coder 10' }, { id: 'rs', name: 'Bảo mật' }];
   assert.deepEqual(room.addressed('@Coder 1 rename it', bots), { id: 'c1', text: 'rename it' });
   assert.deepEqual(room.addressed('@coder 10, rename it', bots), { id: 'c10', text: 'rename it' });
   assert.deepEqual(room.addressed('nhờ @bảo mật xem', bots), { id: 'rs', text: 'nhờ @bảo mật xem' });
   assert.deepEqual(room.addressed('write to me@coder 1 or @tester', bots), { text: 'write to me@coder 1 or @tester' });
});

test('the lead is in the room also when the flow has no step for it', () => {
   const steps = [{ id: 'c1', kind: 'code', name: w('Code'), state: 'run' }];
   const run = room.ledRun({ lead: 'chat-1', agent: 'claude', worktreeId: 'w', round: 1, links: [], asks: [], state: 'run', steps });
   assert.deepEqual(run.steps.map((one) => [one.kind, one.agent, one.chatId]), [['in', 'claude', 'chat-1'], ['code', undefined, undefined]]);
   assert.equal(room.nowOf(run, run.steps[0]).words.en, 'waits for Coder');
   const [, brief] = room.talksOf([{ n: 1, at: 1, kind: 'start', flow: 'Short', task: { title: 'x' }, steps, agent: 'codex' }, { n: 2, at: 2, kind: 'brief', step: 'c1', text: 'Fix it', round: 1 }]);
   assert.equal(brief.from, run.steps[0].id);
   assert.equal(room.membersIn([{ n: 1, at: 1, kind: 'start', flow: 'Short', task: { title: 'x' }, steps, agent: 'codex' }])[0].agent, 'codex');
});
