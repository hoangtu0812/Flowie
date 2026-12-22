// A caller token proves one chat or terminal, from when it opens until it closes. VI: Token người gọi chứng minh một chat hay terminal, từ lúc mở tới lúc đóng.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { CallerTokens, masked } = createRequire(import.meta.url)('../dist/ai/caller-token.js');

test('a token proves only its own chat, and one from before a close is refused after the chat opens again', () => {
   const callers = new CallerTokens();
   const first = callers.of('chat:a');
   assert.equal(callers.of('chat:a'), first, 'the same through one opening');
   assert.ok(callers.proves(first, 'chat:a'));
   assert.ok(!callers.proves(first, 'chat:b'));
   assert.ok(!callers.proves(first, 'pty:a'));
   for (const wrong of ['', undefined, 1, `${first}0`]) assert.ok(!callers.proves(wrong, 'chat:a'));
   callers.revoke('chat:a');
   assert.ok(!callers.proves(first, 'chat:a'), 'closed');
   assert.ok(!callers.proves('', 'chat:a'), 'nothing proves a closed chat');
   const second = callers.of('chat:a');
   assert.notEqual(second, first);
   assert.ok(!callers.proves(first, 'chat:a'), 'opened again');
   assert.ok(callers.proves(second, 'chat:a'));
   assert.equal(masked(`A=${second};B=${first}`), 'A=flowie-caller-***;B=flowie-caller-***');
});
