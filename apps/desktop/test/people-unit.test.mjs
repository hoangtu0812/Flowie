import assert from 'node:assert/strict';
import { test } from 'node:test';
import pages from '../dist/people-pages.js';

const SERVER = 'https://server.example/flowie';
const at = (path) => `${SERVER}${path}`;

test('an address is told apart as chat, sign-in, another page, the API, Microsoft or outside', () => {
   const places = {
      [at('/team-a/chat?embed=1')]: 'chat',
      [at('/team-a/chat/c1?message=m1')]: 'chat',
      [at('/auth/login?next=/x')]: 'sign-in',
      [at('/api/v1/auth/microsoft/callback?code=1')]: 'api',
      [at('')]: 'page',
      [at('/')]: 'page',
      [at('/team-a/inbox')]: 'page',
      [at('/auth/chat')]: 'sign-in',
      [at('/admin/chat')]: 'page',
      [at('/team-a/chats')]: 'page',
      'https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize': 'microsoft',
      'https://server.example/': 'outside',
      'https://server.example/flowie-other/team-a/chat': 'outside',
      'https://server.example/flowie/../other': 'outside',
      'https://server.example/flowie/..%2fother': 'outside',
      'http://server.example/flowie/team-a/chat': 'outside',
      'https://server.example:8443/flowie/team-a/chat': 'outside',
      'https://server.example@evil.example/flowie/': 'outside',
      'https://me@server.example/flowie/team-a/chat': 'outside',
      'http://login.microsoftonline.com/': 'outside',
      'https://login.microsoftonline.com.evil.example/': 'outside',
      'https://login.microsoftonline.com:444/': 'outside',
      'https://sts.company.example/adfs/ls': 'outside',
      'file:///etc/passwd': 'outside',
      'javascript:alert(1)': 'outside',
      nonsense: 'outside',
   };
   for (const [url, where] of Object.entries(places)) assert.equal(pages.whereIs(SERVER, url), where, url);
   assert.equal(pages.whereIs('https://server.example', 'https://server.example/team-a/chat'), 'chat', 'a server at the root of its host');
   assert.equal(pages.workspaceIn(SERVER, at('/team-a/inbox')), 'team-a');
   for (const path of ['/%zz/chat', '/%E0%A4/chat', '/favicon.ico', '/_next/x']) assert.equal(pages.whereIs(SERVER, at(path)), 'page', `${path} is no workspace, and breaks nothing`);
   for (const path of ['/', '/admin', '/auth/login', '/invitations', '/servicedesk']) assert.equal(pages.workspaceIn(SERVER, at(path)), undefined, path);
});

test('the page stays under its server, reaches Microsoft only while signing in there, and what a link leads out to opens in the browser', () => {
   const step = (from, to, how = {}) => pages.steer(SERVER, at(from), to, { redirect: false, microsoft: false, ...how });
   const MS = 'https://login.microsoftonline.com/x';
   const OUT = 'https://sts.company.example/adfs';
   assert.equal(step('/team-a/chat', at('/team-a/chat/c1')), 'go');
   assert.equal(step('/auth/login', at('/team-a/inbox')), 'go', 'after a sign-in');
   assert.equal(step('/team-a/chat', at('/auth/login')), 'go');
   assert.equal(step('/team-a/chat', at('/team-a/issue/A-1')), 'browser', 'no way back from there');
   assert.equal(step('/team-a/chat', at('/team-a/x'), { redirect: true }), 'go');
   assert.equal(step('/auth/login', MS), 'browser');
   assert.equal(step('/auth/login', MS, { redirect: true }), 'stop', 'nobody asked for a Microsoft sign-in');
   assert.equal(step('/auth/login', MS, { redirect: true, microsoft: true }), 'go');
   assert.equal(step('/team-a/chat', OUT), 'browser');
   assert.equal(step('/team-a/chat', OUT, { redirect: true }), 'stop');
   for (const redirect of [true, false]) assert.equal(step('/auth/login', OUT, { redirect, microsoft: true }), 'stop', 'the list does not grow');
   assert.equal(pages.startsMicrosoft(SERVER, at('/api/v1/auth/microsoft/start?next=/x')), true);
   assert.equal(pages.startsMicrosoft(SERVER, 'https://other.example/flowie/api/v1/auth/microsoft/start'), false);
});

test('sockets count as the server, and the number comes from the front of the title only', () => {
   assert.equal(pages.sameServer(SERVER, 'wss://server.example/flowie/api/v1/notifications/stream'), true);
   assert.equal(pages.sameServer(SERVER, 'ws://server.example/x'), false);
   assert.equal(pages.sameServer(SERVER, 'https://cdn.example/x.js'), false);
   assert.deepEqual(['(3) Chat · Flowie', 'Chat · Flowie', 'Chat (3) x', '(12) Lan'].map(pages.unreadIn), [3, 0, 0, 12]);
});
