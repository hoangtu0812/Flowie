// The app's own connection to Flowie (DTD-2132): the address it takes, what each failure is called, that the token goes to its
// own address only and never into the settings, and which addresses are one repository.
// VI: Kết nối của chính app tới Flowie (DTD-2132): địa chỉ nào được nhận, mỗi lỗi gọi là gì, token chỉ tới đúng địa chỉ của nó và
// VI: không bao giờ nằm trong cài đặt, và những địa chỉ nào là cùng một repository.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import flowie from '../dist/ai/flowie.js';
import link from '../dist/ai/flowie-link.js';
import stores from '../dist/ai/store.js';

const { FlowieServer, flowieAddress, repositoryKey } = flowie;
const folder = mkdtempSync(join(tmpdir(), 'flowie-link-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const said = (value, isError = false) => json({ jsonrpc: '2.0', id: 1, result: { isError, structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] } });
const failed = (statusCode, message = 'No') => said({ error: 'x', message, statusCode }, true);

test('an address keeps its path, loses its last slash, and must be HTTPS away from this computer', () => {
   assert.equal(flowieAddress(' https://Server.example/flowie/ '), 'https://server.example/flowie');
   assert.equal(flowieAddress('https://server.example'), 'https://server.example');
   assert.equal(flowieAddress('http://localhost:3000/flowie//'), 'http://localhost:3000/flowie');
   assert.equal(flowieAddress('http://127.0.0.1:8/'), 'http://127.0.0.1:8');
   for (const wrong of ['', 'server.example/flowie', 'ftp://server.example', 'https://me:secret@server.example', 'https://server.example/?token=1', 'https://server.example/#x']) assert.throws(() => flowieAddress(wrong), /not valid/, wrong);
   for (const plain of ['http://server.example/flowie', 'http://localhost.example.com']) assert.throws(() => flowieAddress(plain), /HTTPS/, plain);
});

test('a tool is asked once at the MCP endpoint, with the token, no cookies and no redirect', async () => {
   const asked = [];
   const server = new FlowieServer(async (url, init) => (asked.push([url, init]), said({ items: [1], nextCursor: null })), 'https://server.example/flowie', 'secret');
   assert.deepEqual(await server.call('list_projects', { limit: 1 }), { items: [1], nextCursor: null });
   const [[url, init]] = asked;
   assert.equal(url, 'https://server.example/flowie/mcp/');
   assert.equal(init.headers.authorization, 'Bearer secret');
   assert.deepEqual([init.redirect, init.credentials], ['error', 'omit']);
   assert.deepEqual(JSON.parse(init.body).params, { name: 'list_projects', arguments: { limit: 1 } });
});

test('every page of a list is read', async () => {
   const cursors = [];
   const server = new FlowieServer(async (_url, { body }) => {
      const { cursor } = JSON.parse(body).params.arguments;
      cursors.push(cursor);
      return said(cursor ? { items: [3], nextCursor: null } : { items: [1, 2], nextCursor: 'next' });
   }, 'https://server.example', 'secret');
   assert.deepEqual(await server.all('list_projects'), [1, 2, 3]);
   assert.deepEqual(cursors, [undefined, 'next']);
});

test('each failure has its own name', async () => {
   const cases = {
      offline: [() => Promise.reject(new TypeError('net::ERR_CONNECTION_REFUSED')), () => Promise.reject(new DOMException('late', 'TimeoutError'))],
      address: [
         async () => new Response('<title>Some site</title>'), async () => new Response('no', { status: 404 }), async () => json({ hello: 1 }), async () => json(null),
         () => Promise.reject(new Error('net::ERR_UNEXPECTED_REDIRECT')), async () => json({ jsonrpc: '2.0', id: 1, result: {} }),
      ],
      token: [async () => json({ error: 'expired' }, 401), async () => failed(401)],
      scope: [async () => failed(403)],
      busy: [async () => json({ error: 'slow down' }, 429), async () => failed(429)],
      server: [async () => new Response('bad gateway', { status: 502 }), async () => failed(500)],
      old: [async () => failed(404, 'Tool not found.'), async () => json({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'Method not found' } })],
   };
   for (const [kind, answers] of Object.entries(cases)) {
      for (const ask of answers) await assert.rejects(new FlowieServer(ask, 'https://server.example', 't').call('get_issue'), (cause) => cause.kind === kind && !!cause.vi && !!cause.en, kind);
   }
   await assert.rejects(new FlowieServer(async () => failed(404, 'Issue not found.'), 'https://server.example', 't').call('get_issue'), /Issue not found/);
});

test('one repository is known by any of its addresses', () => {
   const same = [
      ['https://github.com/acme/App.git', 'git@github.com:acme/app.git', 'ssh://git@github.com/acme/app', 'https://user:key@github.com/acme/app/', 'ssh://git@github.com:22/acme/app.git'],
      ['https://dev.azure.com/org/My%20Project/_git/repo', 'https://org@dev.azure.com/org/My%20Project/_git/repo', 'git@ssh.dev.azure.com:v3/org/My%20Project/repo', 'https://org.visualstudio.com/DefaultCollection/My%20Project/_git/repo', 'https://org.visualstudio.com/My%20Project/_git/repo'],
   ];
   for (const group of same) assert.equal(new Set(group.map(repositoryKey)).size, 1, JSON.stringify(group.map(repositoryKey)));
   assert.notEqual(repositoryKey(same[0][0]), repositoryKey('https://github.com/acme/app2'));
   for (const none of ['', 'C:\\work\\app', 'C:/work/app', '/srv/app', '../app', 'file:///srv/app', 'https://github.com/']) assert.equal(repositoryKey(none), undefined, none);
});

// A keeper on a store of its own; sealing is a visible stand-in. VI: Phần giữ kết nối trên store riêng; việc niêm là bản giả nhìn thấy được.
function keeper(name, answers, seal = async (text) => Buffer.from(`sealed:${Buffer.from(text).toString('base64')}`)) {
   const store = new stores.Store(join(folder, `${name}.json`));
   const asked = [];
   const file = join(folder, `${name}-token`);
   const make = () =>
      new link.FlowieLink(
         store, file,
         async (url, { headers, body }) => {
            const { name: tool, arguments: args } = JSON.parse(body).params;
            asked.push({ url, token: headers.authorization, tool, args });
            const answer = answers[tool];
            return typeof answer === 'function' ? answer(args) : answer ? said(answer) : failed(404, 'Tool not found.');
         },
         { seal, open: async (sealed) => Buffer.from(sealed.toString().slice(7), 'base64').toString() }
      );
   return { store, asked, file, make, one: make(), settings: join(folder, `${name}.json`) };
}
const SCOPES = ['context:read', 'projects:read', 'issues:read'];
const WORKING = {
   get_my_access: { workspaceId: 'w1', scopes: SCOPES, userId: 'u1', userName: 'Minh' },
   list_workspaces: { items: [{ id: 'w1', name: 'Team', slug: 'team' }] },
};

test('a connection is kept only when it works, with the token sealed apart from the settings', async () => {
   const { one, make, asked, file, settings, store } = keeper('works', WORKING);
   assert.equal(await one.server(), undefined);
   await assert.rejects(one.connect('https://server.example', ''), /Paste the token/);
   assert.deepEqual(asked, []);
   const { connection, sealed } = await one.connect('https://server.example/flowie/', ' tok-1 ');
   assert.equal(sealed, true);
   assert.deepEqual(connection, { address: 'https://server.example/flowie', workspace: { id: 'w1', name: 'Team', slug: 'team' }, person: { id: 'u1', name: 'Minh' } });
   assert.ok(!readFileSync(settings, 'utf8').includes('tok-1') && !readFileSync(file, 'utf8').includes('tok-1'));
   // After a restart the sealed token is used; checking again needs no new paste. VI: Sau khi mở lại, token đã niêm được dùng; kiểm tra lại không cần dán.
   const again = make();
   await again.connect('https://server.example/flowie', '');
   assert.ok(asked.every(({ token }) => token === 'Bearer tok-1'));
   // Another server gets no old token, also when the settings file was changed. VI: Server khác không nhận token cũ, kể cả khi file cài đặt bị sửa.
   await assert.rejects(again.connect('https://other.example', ''), /Paste the token/);
   store.update((state) => void (state.settings.flowie = { ...connection, address: 'https://other.example' }));
   await assert.rejects(make().server(), (cause) => cause.kind === 'token');
   assert.ok(asked.every(({ url }) => url.startsWith('https://server.example/flowie/')));
   again.disconnect();
   assert.equal(existsSync(file), false);
   assert.equal(await make().server(), undefined);
});

test('a connection that fails leaves the one in use as it was', async () => {
   const answers = { ...WORKING };
   const { one } = keeper('fails', answers);
   await one.connect('https://server.example', 'good');
   answers.get_my_access = { workspaceId: 'w1', scopes: ['context:read'] };
   await assert.rejects(one.connect('https://second.example', 'weak'), (cause) => cause.kind === 'scope');
   assert.equal(one.connection.address, 'https://server.example');
   assert.equal((await one.server()).address, 'https://server.example');
});

test('a token the system will not seal lasts only while the app runs', async () => {
   const { one, make, file } = keeper('unsealed', WORKING, async () => Promise.reject(new Error('denied')));
   assert.equal((await one.connect('https://server.example', 'tok')).sealed, false);
   assert.equal(existsSync(file), false);
   assert.ok(await one.server());
   await assert.rejects(make().server(), (cause) => cause.kind === 'token');
});

test('a folder is matched by its repository, linked by the person, and its link waits while another server is connected', async () => {
   const path = join(folder, 'repo');
   execFileSync('git', ['init', '-q', path]);
   execFileSync('git', ['-C', path, 'remote', 'add', 'origin', 'git@github.com:acme/app.git']);
   const { one, store } = keeper('links', {
      ...WORKING,
      list_projects: { items: [{ id: 'p1', name: 'App', identifier: 'APP', teamId: 't1', description: 'x' }, { id: 'p2', name: 'Other', identifier: 'OTH', teamId: null }, { id: 'p3', name: 'Third', identifier: 'THI', teamId: null }], nextCursor: null },
      get_project_repositories: ({ projectId }) => said({ items: projectId === 'p1' ? [{ repositoryUrl: 'https://github.com/acme/App' }] : projectId === 'p2' ? [{ repositoryUrl: 'https://github.com/acme/else' }] : [] }),
   });
   store.update((state) => void state.repos.push({ id: 'r1', path, displayName: 'repo' }));
   await one.connect('https://server.example', 'tok');
   assert.throws(() => one.link('r1', 'p1'), /no longer listed/);
   await one.listProjects();
   assert.deepEqual(await one.repositoriesFor('r1'), { p1: 'same', p2: 'other', p3: 'none' });
   assert.equal(store.get().repos[0].flowie, undefined);
   one.link('r1', 'p1');
   const linked = { address: 'https://server.example', projectId: 'p1', name: 'App', identifier: 'APP', teamId: 't1' };
   assert.deepEqual(store.get().repos[0].flowie, linked);
   one.disconnect();
   assert.deepEqual(store.get().repos[0].flowie, linked);
   one.link('r1', null);
   assert.equal(store.get().repos[0].flowie, undefined);
   store.flush();
});

test('the task of a plan is made in the project it names; it is said when none was made for certain', async () => {
   const answers = { ...WORKING, create_issue: () => said({ data: { id: 'i1', identifier: 'APP-9' } }) };
   const { one, store, asked } = keeper('of-plan', answers);
   store.update((state) => void state.repos.push({ id: 'r1', path: folder, displayName: 'repo', flowie: { address: 'https://server.example', projectId: 'p1', name: 'App', identifier: 'APP', teamId: 't1' } }));
   const wanted = (id) => one.createFor('r1', { title: 'x', description: 'y', project: { id, name: 'Shop' } }, 'key-1');
   assert.match((await wanted('p1')).refused.en, /no longer linked/);
   await one.connect('https://server.example', 'tok');
   assert.match((await wanted('p2')).refused.en, /linked to “App” now, not to “Shop”/);
   assert.equal(asked.filter(({ tool }) => tool === 'create_issue').length, 0);
   assert.equal(await wanted('p1'), 'APP-9');
   assert.deepEqual(asked.at(-1).args, { projectId: 'p1', teamId: 't1', title: 'x', description: 'y', priority: 'NONE', assigneeId: null, dueDate: null, idempotencyKey: 'key-1' });
   answers.create_issue = () => failed(403, 'No');
   assert.match((await wanted('p1')).refused.en, /does not let this account write/);
   answers.create_issue = () => failed(400, 'The title is too long');
   assert.deepEqual((await wanted('p1')).refused.en, 'The title is too long');
   // Here it may be there already. VI: Ở đây có thể task đã được tạo.
   answers.create_issue = () => Promise.reject(new Error('socket hang up'));
   await assert.rejects(wanted('p1'), (cause) => cause.kind === 'offline');
   answers.create_issue = () => failed(502);
   await assert.rejects(wanted('p1'), (cause) => cause.kind === 'server');
   store.flush();
});

test('a phone gets the linked project’s tasks as the Tasks tile shows them, and no task of another project', async () => {
   const task = (number, title, statusName, category, more = {}) => ({ id: `i${number}`, identifier: `APP-${number}`, title, priority: 'NONE', projectId: 'p1', teamId: 't1', assigneeId: null, statusName, category, dueDate: null, updatedAt: '2026-12-01', ...more });
   const all = [task(1, 'Later', 'Todo', 'UNSTARTED'), task(2, 'First', 'Todo', 'UNSTARTED', { priority: 'URGENT', assigneeId: 'u1', dueDate: '2026-12-30T00:00:00', labels: [{ id: 'l1', name: 'Web' }] }), task(3, 'Going', 'In Progress', 'STARTED', { assigneeId: 'u2' }), task(4, 'Over', 'Done', 'COMPLETED')];
   const { one, store } = keeper('phone', {
      ...WORKING,
      search_issues: ({ category }) => said({ items: all.filter((each) => each.category === category), nextCursor: null }),
      list_issue_options: { statuses: [{ id: 's1', name: 'Todo', category: 'UNSTARTED' }, { id: 's2', name: 'In Progress', category: 'STARTED' }, { id: 's3', name: 'Done', category: 'COMPLETED' }], members: [{ id: 'u1', name: 'Minh' }, { id: 'u2', name: 'Lan' }] },
      get_issue_context: ({ issueId }) => said({ issue: { identifier: issueId, title: 'A task', projectId: issueId === 'APP-1' ? 'p1' : 'p2', statusId: 's1', teamId: 't1', description: 'Words' }, documents: { items: [{ id: 'd1', title: 'FDS' }] } }),
   });
   store.update((state) => void state.repos.push({ id: 'r1', path: folder, displayName: 'app' }));
   await assert.rejects(one.phoneTasks('r1', false), /Settings › Flowie and enter the address/);
   await one.connect('https://server.example', 'tok');
   await assert.rejects(one.phoneTasks('r1', false), /app is not linked/);
   store.update((state) => void (state.repos.at(-1).flowie = { address: 'https://server.example', projectId: 'p1', name: 'App', identifier: 'APP', teamId: 't1' }));
   const { project, person, columns } = await one.phoneTasks('r1', false);
   assert.deepEqual([project, person], ['App', true]);
   assert.deepEqual(columns.map(({ name, color, tasks }) => [name, color, tasks.map(({ id }) => id)]), [['Todo', undefined, ['APP-2', 'APP-1']], ['In Progress', '#facc15', ['APP-3']]]);
   assert.deepEqual(columns[0].tasks[0], { id: 'APP-2', title: 'First', priority: 'URGENT', mine: true, who: 'Minh', due: '2026-12-30', tags: ['Web'] });
   assert.deepEqual((await one.phoneTasks('r1', true)).columns.at(-1).tasks.map(({ id }) => id), ['APP-4']);
   const page = await one.phoneTask('r1', 'APP-1');
   assert.deepEqual([page.status, page.text, page.documents, page.link], ['Todo', 'Words', ['FDS'], 'https://server.example/team/issue/APP-1']);
   await assert.rejects(one.phoneTask('r1', 'OTH-9'), /not in the project App/);
   store.flush();
});

test('a change goes with its key, and why it was refused is told apart from a read that was', async () => {
   const asked = [];
   const answers = [said({ data: { id: 'x' }, correlationId: 'c' }), failed(403, 'This connection does not have the required scope.'), failed(403, 'Your role in this workspace is read-only.'), failed(409, 'The record changed.')];
   const server = new FlowieServer(async (_url, { body }) => (asked.push(JSON.parse(body).params), answers.shift()), 'https://server.example', 'secret');
   assert.deepEqual(await server.write('add_comment', 'key-12345', { issueId: 'i1' }), { id: 'x' });
   assert.deepEqual(asked[0], { name: 'add_comment', arguments: { issueId: 'i1', idempotencyKey: 'key-12345' } });
   for (const kind of ['write', 'role', 'changed']) await assert.rejects(server.write('add_comment', 'key-12345', {}), { kind });
});
