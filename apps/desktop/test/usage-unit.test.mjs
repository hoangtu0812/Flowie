// Claude's sign-in as the usage bar finds it, and the silent [quiet] answer, with no app and no window: fake
// credentials files and a fake `security` command stand in for the real Keychain, so no real token is read.
// VI: Đăng nhập Claude mà thanh usage tìm thấy, và câu trả lời im lặng [quiet], không cần app hay cửa sổ: file
// VI: credentials giả và lệnh `security` giả thay Keychain thật, nên không đọc token thật nào.
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const { claudeCredentials } = require('../dist/ai/usage.js');
const { isQuiet } = require('../dist/ai/bot-types.js');

const root = mkdtempSync(join(tmpdir(), 'flowie-usage-'));
after(() => rmSync(root, { recursive: true, force: true }));
const saved = { PATH: process.env.PATH, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
after(() => {
   process.env.PATH = saved.PATH;
   if (saved.CLAUDE_CONFIG_DIR === undefined) delete process.env.CLAUDE_CONFIG_DIR;
   else process.env.CLAUDE_CONFIG_DIR = saved.CLAUDE_CONFIG_DIR;
});

const sign = (token, expiresAt) =>
   JSON.stringify({ claudeAiOauth: { accessToken: token, expiresAt, subscriptionType: 'max' } });

// A computer with an optional credentials file and an optional Keychain item. VI: Máy có hoặc không file credentials và mục Keychain.
let n = 0;
function computer({ file, keychain }) {
   const home = join(root, `case-${(n += 1)}`);
   const bin = join(home, 'bin');
   mkdirSync(bin, { recursive: true });
   if (file) writeFileSync(join(home, '.credentials.json'), file);
   const body = keychain === undefined ? 'exit 44' : `printf '%s' '${keychain}'`;
   writeFileSync(join(bin, 'security'), `#!/bin/sh\n${body}\n`);
   chmodSync(join(bin, 'security'), 0o755);
   process.env.CLAUDE_CONFIG_DIR = home;
   process.env.PATH = `${bin}${delimiter}${saved.PATH}`;
}

const NOW = Date.now();
const macOnly = { skip: process.platform !== 'darwin' && 'the Keychain exists only on macOS' };

test('an expired file and a current Keychain item: the Keychain token is used', macOnly, async () => {
   computer({ file: sign('file-token', NOW - 1000), keychain: sign('keychain-token', NOW + 3_600_000) });
   assert.equal((await claudeCredentials())?.accessToken, 'keychain-token');
});

test('a current file and an older Keychain item: the file token is used', macOnly, async () => {
   computer({ file: sign('file-token', NOW + 7_200_000), keychain: sign('keychain-token', NOW + 3_600_000) });
   assert.equal((await claudeCredentials())?.accessToken, 'file-token');
});

test('both expired: the later one is returned and still reads as expired', macOnly, async () => {
   computer({ file: sign('file-token', NOW - 5000), keychain: sign('keychain-token', NOW - 1000) });
   const found = await claudeCredentials();
   assert.equal(found?.accessToken, 'keychain-token');
   assert.ok(found.expiresAt < Date.now());
});

test('only the Keychain, or only the file, or a broken Keychain item, still sign in', macOnly, async () => {
   computer({ keychain: sign('keychain-token', NOW + 1000) });
   assert.equal((await claudeCredentials())?.accessToken, 'keychain-token');
   computer({ file: sign('file-token', NOW + 1000) });
   assert.equal((await claudeCredentials())?.accessToken, 'file-token');
   computer({ file: sign('file-token', NOW + 1000), keychain: 'not json' });
   assert.equal((await claudeCredentials())?.accessToken, 'file-token');
});

test('neither place has a sign-in: nothing', macOnly, async () => {
   computer({});
   assert.equal(await claudeCredentials(), undefined);
});

test('[quiet] alone is silence; text that only contains it is an ordinary answer', () => {
   assert.equal(isQuiet('[quiet]'), true);
   assert.equal(isQuiet('  [quiet]\n'), true);
   assert.equal(isQuiet('Nothing new. [quiet]'), false);
   assert.equal(isQuiet('The [quiet] marker is for bots'), false);
   assert.equal(isQuiet(''), false);
});
