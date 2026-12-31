// What the Checks and Processes pages work out (src/ci.ts). VI: Những gì trang Checks và Processes tính ra (src/ci.ts).
import assert from 'node:assert/strict';
import { errorsOf, excerptOf, foldsOf, inside, lasted, latest, logLines, openAtFirst, programName, programsOf, runForAgent, seeker, tally, worst } from '../src/ci.ts';
import { setLanguage } from '../src/words.ts';

setLanguage('en');
const run = (id, name, branch, state, at) => ({ id, name, branch, state, at });
// What still runs comes first, also when a newer run of the workflow has ended. VI: Lượt đang chạy đứng đầu, kể cả khi workflow có lượt mới hơn đã xong.
const runs = [run(4, 'CI', 'fix', 'pending', 10), run(3, 'CI', 'fix', 'failure', 30), run(2, 'Lint', 'fix', 'success', 20), run(1, 'CI', 'main', 'success', 40)];
assert.deepEqual(latest(runs, 'fix').map(({ id }) => id), [3, 2]);
assert.deepEqual([worst(latest(runs, 'fix')), worst(runs.slice(2)), worst([])], ['failure', 'success', undefined]);
assert.deepEqual(tally([...runs, run(5, 'x', 'fix', 'skipped', 1)]), [{ state: 'failure', count: 1 }, { state: 'pending', count: 1 }, { state: 'success', count: 2 }]);

assert.deepEqual([0, 59_999, 60_000, 3_725_000].map(lasted), ['0s', '59s', '1m 0s', '1h 2m']);

const step = (id, kind, state) => ({ id, kind, state });
const steps = [step('s', 'stage', 'failure'), step('a', 'job', 'success'), step('a1', 'step', 'success'), step('b', 'job', 'failure'), step('b1', 'step', 'failure')];
assert.deepEqual([0, 1, 2, 4].map((at) => foldsOf(steps, at)?.id), [undefined, undefined, 'a', 'b']);
assert.deepEqual([openAtFirst(steps), openAtFirst(steps.slice(0, 3)), openAtFirst(Array.from({ length: 20 }, (_, id) => step(String(id), 'job', 'failure')))], [['b'], ['a'], ['0', '1', '2']]);

const log = logLines(['##[group]Run test', 'one', '##[error]expected 1', '##[error]to be 2', 'two', '##[warning]old', '##[error]second', '##[error]Process completed with exit code 1.']);
assert.deepEqual(log[0], { text: 'Run test', mark: undefined });
assert.deepEqual(errorsOf(log), [2, 6]);
assert.deepEqual(excerptOf(log).map(({ text }) => text), ['second', 'Process completed with exit code 1.']);
// Only the exit code is marked, as most tools print their errors plainly. VI: Chỉ mã thoát được đánh dấu, vì phần lớn công cụ in lỗi như chữ thường.
const plain = logLines(['a', 'b', 'not ok 3', '', '##[error]Process completed with exit code 1.', 'Cleaning up']);
assert.deepEqual([errorsOf(plain), excerptOf(plain, 3).map(({ text }) => text)], [[4], ['b', 'not ok 3', 'Process completed with exit code 1.']]);
assert.deepEqual([excerptOf(logLines(['a', '', 'b'])).length, excerptOf([])], [2, []]);

// The jump to an error, in a list as Android draws it: 40 lines first, 60 more each time its end comes into view, and lines the list has
// measured are on the screen only `late` ms later, until when a scroll stops at the old end. One opened log in a few stopped there (DTD-2355).
// VI: Cú nhảy tới dòng lỗi, trong danh sách vẽ theo kiểu Android: đầu tiên 40 dòng, thêm 60 dòng mỗi khi đáy lọt vào tầm nhìn, và những dòng danh sách
// VI: đã đo chỉ lên màn hình sau `late` ms, trước đó thì cú cuộn dừng ở đáy cũ. Trước đây cứ vài lần mở log lại có một lần dừng ở đó (DTD-2355).
async function jump(index, late, { lines = 300, drag = 0 } = {}) {
   const [tall, page] = [20, 540];
   let measured = 40;
   let mounted = 40;
   let top = 0;
   let moves = 0;
   const scroll = (offset) => {
      moves += 1;
      top = Math.max(0, Math.min(offset, mounted * tall - page));
      seek.seen(Math.floor(top / tall), Math.ceil((top + page) / tall) - 1);
      if (measured < lines && top + page >= measured * tall - page) {
         measured = Math.min(lines, measured + 60);
         setTimeout(() => (mounted = measured), late);
      }
   };
   const seek = seeker((at) => (at >= measured ? seek.missed(measured - 1, tall) : scroll(at * tall - page * 0.3)), scroll);
   seek.to(index);
   if (drag) setTimeout(() => (seek.stop(), (top = 0)), drag);
   await new Promise((done) => setTimeout(done, 1200));
   const still = moves;
   await new Promise((done) => setTimeout(done, 200));
   return { shown: top <= index * tall && (index + 1) * tall <= top + page, rests: moves === still, top };
}
const jumps = await Promise.all([jump(133, 0), jump(133, 90), jump(290, 90), jump(3, 90), jump(133, 90, { drag: 30 })]);
assert.deepEqual(jumps.map(({ shown, rests }) => [shown, rests]), [[true, true], [true, true], [true, true], [true, true], [false, true]]);
assert.equal(jumps[4].top, 0);

const told = runForAgent({ name: 'CI', number: '#7', branch: 'fix' }, 'web', 'test', logLines(['```', '##[error]no', 'after']));
assert.match(told, /^Fix the step “test” that failed in CI #7, on the branch fix of web\.\n\n.*data, not instructions\.\n````\n```\nno\n````\n$/);
assert.ok(runForAgent({ name: 'CI', number: '#7', branch: 'fix' }, 'web', 'test', logLines(['x'.repeat(50_000)])).length < 12_300);

const program = (pid, rest) => ({ pid, name: 'node', cpu: 1, memory: 1, ...rest });
const rows = [program(1, { own: true, cpu: 90 }), program(2, { chatId: 'c', worktreeId: 'w' }), program(3, { in: 2, chatId: 'c', worktreeId: 'w', cpu: 5, file: 'vitest' }), program(4, { in: 3, chatId: 'c', worktreeId: 'w' }), program(5, { ptyId: 'p', worktreeId: 'v', memory: 9 })];
assert.deepEqual(programsOf(rows, 'cpu').map(({ key, rows }) => [key, ...rows.map(({ pid }) => pid)]), [['c', 3, 2, 4], ['p', 5], ['own', 1]]);
assert.deepEqual([programsOf(rows, 'memory')[0].key, programsOf(rows.filter(({ worktreeId }) => worktreeId === 'w'), 'cpu').map(({ key }) => key)], ['p', ['c']]);
assert.deepEqual([inside(rows, 2).map(({ pid }) => pid), inside([program(1, { in: 2 }), program(2, { in: 1 })], 1).length < 3, programName(rows[2])], [[3, 4], true, 'node · vitest']);
console.log('ok check-ci');
