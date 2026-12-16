// The phone app keeps its own copy of the protocol (apps/mobile has its own install); both copies must
// stay the same, or pairing breaks without any error on either side.
// VI: App điện thoại giữ bản sao giao thức riêng (apps/mobile cài riêng); hai bản phải giống hệt, nếu không ghép
// VI: đôi hỏng mà không bên nào báo lỗi.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('the phone app and the desktop share the same protocol file', async () => {
   const desktop = await readFile(new URL('../src/mobile/protocol.ts', import.meta.url), 'utf8');
   const phone = await readFile(new URL('../../mobile/src/protocol.ts', import.meta.url), 'utf8');
   assert.equal(phone, desktop);
});
