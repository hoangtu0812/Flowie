// What an agent is given of a command, and which commands may run again. VI: Agent nhận được gì từ một lệnh, và lệnh nào được chạy lại.
import assert from 'node:assert/strict';
import { canRunAgain, forAgent } from '../src/commands.ts';
import { setLanguage } from '../src/words.ts';

setLanguage('en');
const ran = { text: 'npm test', output: '1 failed', ended: 'failed', code: '1', time: '4s', idle: true };
assert.equal(forAgent(ran), 'Terminal command (failed with code 1):\n```\n$ npm test\n1 failed\n```\n');
assert.match(forAgent({ ...ran, output: '```' }), /^````$/m);
// Too long, it keeps the start and more of the end, and says how much is gone. VI: Quá dài thì giữ phần đầu, giữ nhiều hơn ở phần cuối, và nói đã bỏ bao nhiêu.
const long = forAgent({ ...ran, output: `first${'x'.repeat(20_000)}last` });
assert.match(long, /\$ npm test\nfirstx+\n\[… 8009 characters left out here …\]\nx+last\n/);
assert.ok(long.length < 12_200);
assert.deepEqual([ran, { ...ran, text: 'a\nb' }, { ...ran, text: 'x'.repeat(300) }, { ...ran, text: '' }].map(canRunAgain), [true, false, false, false]);
console.log('ok check-commands');
