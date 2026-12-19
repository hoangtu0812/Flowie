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
      'flowie://api/v1/attachments/1/download',
      'flowie://javascript:alert(1)',
   ]) {
      assert.equal(open(link), undefined, link);
   }
});

test('only Flowie task pages open beside the workspace', () => {
   const flowie = new URL('https://server.example/flowie');
   const task = (link) => addresses.taskPage(link, flowie);
   assert.deepEqual(task('https://server.example/flowie/phong-a/issue/dtd-12'), {
      url: 'https://server.example/flowie/phong-a/issue/dtd-12',
      code: 'DTD-12',
   });
   assert.deepEqual(task('https://server.example/flowie/phong-a/issue/DTD-12/?tab=x#c-1'), {
      url: 'https://server.example/flowie/phong-a/issue/DTD-12/?tab=x#c-1',
      code: 'DTD-12',
   });
   // A task named by its id has no code to show. VI: Task gọi bằng id thì không có mã để hiện.
   assert.deepEqual(task('https://server.example/flowie/phong-a/issue/cmvajhurf2rbvmrvlhlqncahe'), {
      url: 'https://server.example/flowie/phong-a/issue/cmvajhurf2rbvmrvlhlqncahe',
      code: undefined,
   });
   for (const link of [
      '',
      'not a link',
      'https://server.example/flowie/phong-a/inbox',
      'https://server.example/flowie/phong-a/issue',
      'https://server.example/flowie/phong-a/issue/DTD-12/activity',
      'https://server.example/flowie/issue/DTD-12',
      'https://server.example/other/phong-a/issue/DTD-12',
      'https://server.example/flowie/../other/phong-a/issue/DTD-12',
      'https://server.example/flowie/phong-a/issue/..%2f..%2fapi',
      'https://server.example/flowie/a%2fb/issue/DTD-12',
      'https://example.com/flowie/phong-a/issue/DTD-12',
      'http://server.example/flowie/phong-a/issue/DTD-12',
      'blob:https://server.example/flowie/phong-a/issue/DTD-12',
   ]) {
      assert.equal(task(link), undefined, link);
   }
});

test('the gear menu finds the workspace of the Flowie page shown', () => {
   const flowie = new URL('https://server.example/flowie');
   const slug = (url) => addresses.workspaceSlug(url, flowie);
   assert.equal(slug('https://server.example/flowie/phong-a/inbox'), 'phong-a');
   assert.equal(slug('https://server.example/flowie/phong-a'), 'phong-a');
   for (const url of [
      'https://server.example/flowie',
      'https://server.example/flowie/auth/login',
      'https://server.example/flowie/admin/users',
      'https://server.example/other/phong-a/inbox',
      'https://example.com/flowie/phong-a/inbox',
      'blob:https://server.example/1234',
      '',
   ]) {
      assert.equal(slug(url), undefined, url);
   }
});
