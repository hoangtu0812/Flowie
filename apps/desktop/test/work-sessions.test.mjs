import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import sessions from '../dist/sessions.js';

let home;
before(async () => {
   home = await mkdtemp(join(tmpdir(), 'flowie-sessions-'));
   for (const name of ['app', 'A-1', 'B-2', 'notes']) await mkdir(join(home, name));
});
after(() => rm(home, { recursive: true, force: true }));

test('a session takes only what the agent and the app know', () => {
   const made = sessions.makeSession({
      name: 'Review\u0007 the \u202esidebar',
      folders: ['/a'],
      agent: 'claude',
      model: 'opus',
      task: 'DTD-1663',
   });
   assert.equal(made.agent, 'claude');
   assert.equal(made.model, 'opus');
   assert.equal(made.task, 'DTD-1663');
   assert.equal(made.name, 'Review  the  sidebar');
   assert.match(made.id, /^[0-9a-f-]{36}$/);

   // A model the agent does not name, or a task that is not a code, is left out.
   // VI: Model mà agent không có, hay task không đúng dạng mã, đều bị bỏ.
   const loose = sessions.makeSession({
      folders: ['/a'],
      agent: 'codex',
      model: '--dangerously-bypass-approvals-and-sandbox',
      task: '../../etc',
   });
   assert.deepEqual([loose.model, loose.task, loose.name], [undefined, undefined, '']);

   assert.throws(() => sessions.makeSession({ folders: ['/a'], agent: 'rm -rf' }));
   assert.throws(() => sessions.makeSession({ folders: [], agent: 'claude' }));
   assert.throws(() =>
      sessions.makeSession({ folders: ['/a', '/b', '/c', '/d', '/e', '/f'], agent: 'claude' })
   );
});

test('a folder that a shell would read differently never reaches the command line', () => {
   assert.ok(sessions.sessionsOk(['C:\\Users\\Hoang Tu\\Flowie', '/home/tu/app']));
   for (const folder of ['C:\\a"b', '/a$(id)', '/a`id`', 'C:\\%PATH%', '/a\nb']) {
      assert.equal(sessions.sessionsOk([folder]), false, folder);
   }
   assert.equal(sessions.sessionsOk(['/a', '/a']), false);
   assert.equal(sessions.sessionsOk([]), false);
});

test('sessions sit under the folder they run in, and older branch folders stay', () => {
   const app = join(home, 'app');
   const [a, b] = [join(home, 'A-1'), join(home, 'B-2')];
   const repositories = [
      {
         path: app,
         branch: 'main',
         workspaces: [
            { path: a, branch: 'a-1' },
            { path: b, branch: 'b-2' },
         ],
      },
      { path: join(home, 'notes'), plain: true, workspaces: [] },
   ];
   const here = {
      id: 's1',
      name: 'Here',
      folders: [app, join(home, 'notes')],
      agent: 'claude',
      created: 1,
   };
   const branch = { id: 's2', name: '', folders: [a], agent: 'codex', task: 'A-1', created: 2 };
   const gone = {
      id: 's3',
      name: '',
      folders: [join(home, 'missing')],
      agent: 'claude',
      created: 3,
   };
   const elsewhere = {
      id: 's4',
      name: '',
      folders: [app, join(home, 'gone')],
      agent: 'claude',
      created: 4,
   };
   const plain = {
      id: 's5',
      name: 'Notes',
      folders: [join(home, 'notes')],
      agent: 'terminal',
      created: 5,
   };
   const [first, second] = sessions.withSessions(repositories, [
      here,
      branch,
      gone,
      elsewhere,
      plain,
   ]);

   assert.deepEqual(
      first.workspaces.map(({ key, path, branch: on }) => [key, path, on]),
      [
         ['s1', app, 'main'],
         ['s2', a, 'a-1'],
         [b, b, 'b-2'],
      ]
   );
   assert.deepEqual(first.workspaces[0].session.folders, [app, join(home, 'notes')]);
   assert.equal(first.workspaces[0].session.id, undefined);
   assert.deepEqual(
      second.workspaces.map(({ key }) => key),
      ['s5']
   );
});
