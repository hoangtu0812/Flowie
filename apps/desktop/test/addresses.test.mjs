import assert from 'node:assert/strict';
import { test } from 'node:test';
import addresses from '../dist/addresses.js';

test('only real Microsoft sign-in pages may open inside the app', () => {
   assert.ok(
      addresses.isSignInPage('https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize')
   );
   for (const url of [
      'http://login.microsoftonline.com/',
      'https://login.microsoftonline.com.example.com/',
      'https://login.microsoftonline.com@example.com/',
      'https://example.com/?next=https://login.microsoftonline.com/',
      'https://www.microsoft.com/',
      '',
   ]) {
      assert.equal(addresses.isSignInPage(url), false, url);
   }
});

test('a link from the pane opens at once only for a known host, asks for others, and refuses other schemes', () => {
   const flowie = new URL('https://server.example/flowie');
   const rule = (link, remembered = []) => addresses.linkRule(new URL(link), flowie, remembered);
   for (const link of [
      'https://server.example/other', 'https://github.com/a/b/pull/1', 'https://dev.azure.com/org',
      'http://localhost:3000/', 'http://127.0.0.1:8080/x', 'http://[::1]/',
   ]) assert.equal(rule(link), 'open', link);
   for (const link of ['https://example.com/?q=secret', 'https://github.com.example.com/', 'https://github.com:8443/', 'https://server.example:8443/']) {
      assert.deepEqual(rule(link), { keep: true }, link);
   }
   for (const link of ['http://example.com/', 'http://github.com/', 'http://localhost.example.com/', 'http://server.example/flowie']) {
      assert.deepEqual(rule(link, [new URL(link).host]), { keep: false }, link);
   }
   assert.equal(rule('https://example.com/a', ['example.com']), 'open');
   assert.deepEqual(rule('https://sub.example.com/a', ['example.com']), { keep: true });
   for (const link of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'mailto:a@example.com', 'vscode://file/x', 'ftp://github.com/']) {
      assert.equal(rule(link, ['github.com', '']), 'refuse', link);
   }
});

test('flowie:// links open Flowie pages and nothing else', () => {
   const flowie = new URL('https://server.example/flowie');
   const open = (link) => addresses.linkedPage(link, flowie);
   const pages = {
      'flowie://phong-a/issue/DTD-1': 'https://server.example/flowie/phong-a/issue/DTD-1',
      'FLOWIE://phong-a/': 'https://server.example/flowie/phong-a/',
      'flowie://phong-a/issues?q=a%2Fb#top':
         'https://server.example/flowie/phong-a/issues?q=a%2Fb#top',
      'flowie://phong-a/issues?from=https://example.com':
         'https://server.example/flowie/phong-a/issues?from=https://example.com',
   };
   for (const [link, page] of Object.entries(pages)) assert.equal(open(link), page, link);
   for (const link of [
      '',
      'flowie://',
      'flowie:phong-a',
      'https://server.example/flowie/phong-a',
      'flowie://https://example.com/',
      'flowie://example.com/',
      'flowie://example:443/',
      'flowie://user@example.com/',
      'flowie:///example.com/',
      'flowie:////example.com/',
      'flowie://\\\\example.com/',
      'flowie://../other-site',
      'flowie://phong-a/../../other-site',
      'flowie://phong-a/%2e%2e/%2E%2E/other-site',
      'flowie://phong-a/..\\..\\other-site',
      'flowie://phong-a/..%2f..%2fother-site',
      'flowie://phong-a/..%5C..%5Cother-site',
      'flowie://phong-a/\t../../other-site',
      'flowie://api',
      'flowie://api/v1/attachments/1/download',
      'flowie://phong-a/../api/v1/attachments/1/download',
      'flowie://javascript:alert(1)',
   ]) {
      assert.equal(open(link), undefined, link);
   }
});
