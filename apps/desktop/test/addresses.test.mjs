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
