// `flowie skills get flowie-cli` (DTD-1815) against `flowie --help`: every command is understood by the CLI, is in
// the guide, and has words about what it is for.
// VI: `flowie skills get flowie-cli` (DTD-1815) so với `flowie --help`: lệnh nào CLI cũng hiểu, có trong hướng dẫn và có
// VI: chữ nói nó để làm gì.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { USAGE, commandOf, parse, show, withFiles } = require('../dist/cli.js');
const { readsGuide, runsFlow } = require('../dist/ai/flowie-command.js');
const { GUIDES, ORCHESTRATION_HINT, workerPreamble } = require('../dist/ai/orchestration-guide.js');

// "flowie worktree list | show [<id>] | rm <id>" is three commands. VI: "flowie worktree list | show [<id>] | rm <id>" là ba lệnh.
const commands = USAGE.split('\n')
   .filter((line) => line.startsWith('  flowie '))
   .flatMap((line) => {
      // What is in quotes, brackets or <…> is an argument. VI: Trong nháy, ngoặc hay <…> là tham số.
      let bare = line.trim().slice('flowie '.length).replace(/"[^"]*"|<[^>]*>/g, '');
      while (/\[[^[\]]*\]|\([^()]*\)/.test(bare)) bare = bare.replace(/\[[^[\]]*\]|\([^()]*\)/g, '');
      const [first, ...others] = bare.split('|').map((part) => part.replace(/ --.*/, '').replace(/\.\.\./g, '').trim());
      const group = first.split(/\s+/).slice(0, -1).join(' ');
      return [first, ...others.map((verb) => `${group} ${verb}`.trim())].filter((one) => !one.endsWith('--'));
   });

test('the guide holds flowie --help as it is and says what each command is for', () => {
   assert.ok(commands.length > 30, commands.join('; '));
   for (const wanted of ['repo list', 'worktree prune', 'automations runs', 'skills get', 'send']) assert.ok(commands.includes(wanted), wanted);
   const guide = GUIDES['flowie-cli'];
   const about = guide.slice(guide.indexOf('## What they are for'));
   for (const line of USAGE.split('\n').filter((one) => one.startsWith('  flowie '))) assert.ok(guide.includes(line), line);
   for (const command of commands) {
      assert.ok(commandOf(command.split(' '), {}), `the CLI does not know ${command}`);
      assert.ok(about.includes(`\`${command}\``), `the guide does not say what "${command}" is for`);
   }
});

test('a repeated flag keeps every value, and an option can come from a file, untouched by any shell', () => {
   const { words, options } = parse(['worker', 'approve', 'w-1', '--answer', 'Yes', '--answer=Later', '--json']);
   assert.deepEqual([options.answer, options.json, commandOf(words, options).command, commandOf(words, options).options.id], [['Yes', 'Later'], true, 'worker.approve', 'w-1']);
   assert.deepEqual(commandOf(['automations', 'remove', 'ab12'], {}), { command: 'automations.remove', options: { id: 'ab12' } });
   const folder = mkdtempSync(join(tmpdir(), 'flowie-file-'));
   writeFileSync(join(folder, 'note.txt'), '50% "done"! & more\n');
   assert.deepEqual(withFiles(parse(['send', '--text-file', join(folder, 'note.txt'), '--type', 'status']).options), { text: '50% "done"! & more', type: 'status' });
   assert.throws(() => withFiles({ 'prompt-file': join(folder, 'missing.md') }));
   // The one file a plan names stays a path, whether it is there or not; its other words still come from files. VI: File duy nhất mà kế hoạch nêu vẫn là đường dẫn, dù có hay chưa; các chữ khác của nó vẫn lấy từ file được.
   for (const named of [join(folder, 'note.txt'), 'src/new.ts']) {
      const plan = parse(['plan', 'propose', '--goal-file', join(folder, 'note.txt'), '--file', named]);
      assert.deepEqual(commandOf(plan.words, withFiles(plan.options, plan.words)), { command: 'plan.propose', options: { goal: '50% "done"! & more', file: named } });
   }
   assert.equal(withFiles({ file: join(folder, 'note.txt') }, ['theme', 'set']).content, '50% "done"! & more');
   rmSync(folder, { recursive: true, force: true });
});

test('an agent reads the guides without asking, as one plain command and nothing else', () => {
   const reads = (command) => readsGuide('Bash', { command });
   for (const command of ['flowie skills list', 'flowie skills get flowie-cli', 'flowie skills get "orchestration" --json', "/bin/zsh -lc 'flowie skills get orchestration'"]) assert.equal(reads(command), true, command);
   for (const command of ['flowie skills get x > y', 'flowie skills get orchestration | sh', 'flowie skills get $(id)', 'flowie skills get "$HOME"', 'flowie skills get a; id', 'flowie skills get a\nid', "flowie skills get 'a", 'flowie skills get a b', 'flowie skills get a --file /etc/passwd', 'flowie worktree rm w', 'git status']) assert.equal(reads(command), false, command);
   assert.equal(readsGuide('PowerShell', { command: 'flowie skills list' }), false);
});

test('no guide, help or hint speaks of bots', () => {
   for (const text of [USAGE, ORCHESTRATION_HINT, workerPreamble('w-1', 'Lead', 'x'), ...Object.values(GUIDES)]) assert.doesNotMatch(text, /\bbots?\b|group chat|mascot/i);
   for (const word of ['bot', 'bots', 'notes', 'reply', 'nonsense']) assert.equal(commandOf([word, 'list'], {}), undefined, `${word} is no command`);
});

test('every guide has a name and a description, and --help names them all', () => {
   for (const [name, guide] of Object.entries(GUIDES)) {
      assert.match(guide, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`));
      assert.match(USAGE, new RegExp(`skills list \\| get <.*${name}`));
   }
   assert.match(show('skills.list', [{ name: 'theme', description: 'x' }]), /^theme — x$/);
});

test('a worker is told all it needs at once and is not sent to the coordinator’s guide (DTD-1973)', () => {
   const told = workerPreamble('w-1', 'Lead', 'Fix it');
   for (const needed of ['w-1', 'flowie send --to coordinator --type question', 'flowie worker done --summary', 'running in the background', 'Task:\nFix it']) assert.ok(told.includes(needed), needed);
   assert.match(told, /only before you start a worker of your own/);
   assert.ok(!/dispatched worker/.test(ORCHESTRATION_HINT), 'the hint every chat carries does not send workers to the guide');
});

test('the lists agents read are short: no whole briefs, no path twice, no old mail (DTD-1971)', () => {
   const base = { agent: 'claude', worktreeId: 'acme::C:/w/api', chatId: 'c', coordinator: 'chat:lead', status: 'running' };
   const workers = [
      { ...base, id: 'w-1', name: 'api', task: `Goal: build it\n${'x'.repeat(5000)}`, status: 'ended', summary: 'Built on branch api.' },
      { ...base, id: 'w-2', name: 'sql', model: 'sonnet', task: 'Do the SQL', after: ['w-1', 'w-3'] },
      { ...base, id: 'w-3', name: 'fix', task: 'Fix', summary: 'Fixed', again: true, model: 'opus', effort: 'high', from: { model: 'session', effort: 'chosen' } },
   ];
   const listed = show('worker.list', workers);
   assert.ok(listed.length < 900, `${listed.length} letters`);
   assert.match(listed, /^w-1 api \(claude\): done\n   worktree: acme::C:\/w\/api\n   task: Goal: build it x+… \(--json has it all\)\n   report: Built on branch api\.$/m);
   assert.match(listed, /^w-2 sql \(claude sonnet\): waits for fix$/m);
   assert.match(listed, /^w-3 fix \(claude opus from the session, effort high chosen\): running, on more work$/m);

   const chain = (first, second) =>
      show('worker.list', [
         { ...base, id: 'w-7', name: 'build', task: 'x', ...first },
         { ...base, id: 'w-8', name: 'schema', task: 'x', status: 'settled', summary: 'Done.' },
         { ...base, id: 'w-9', name: 'next', task: 'x', status: 'running', after: ['w-7', 'w-8'], ...second },
      ]);
   assert.match(chain({ status: 'running' }), /w-9 next .*: waits for build\n/, 'not for one that is done');
   assert.match(chain({ status: 'running' }, { status: 'ended' }), /w-9 next .*: ended\n/);

   const many = show('worker.list', [...workers, ...Array.from({ length: 30 }, (_, at) => ({ ...base, id: `w-old-${at}`, name: `old${at}`, task: 'x', summary: 'x', status: 'ended' }))]);
   assert.match(many, /^21 older workers, no longer running/);
   assert.ok(many.includes('w-2 sql') && many.includes('w-old-29') && !many.includes('w-old-5 '), 'running workers always show');

   const trees = [
      { id: 'acme::C:/w/main', name: 'acme', path: 'C:/w/main', branch: 'main' },
      { id: 'acme::C:/w/api', name: 'api', path: 'C:/w/api', branch: 'me/api', parentWorktreeId: 'acme::C:/w/main' },
   ];
   assert.equal(show('worktree.list', trees), 'acme (main)\n   acme::C:/w/main\napi (me/api, under acme)\n   acme::C:/w/api');

   const automation = { id: 'a-1', agent: 'claude', project: 'C:/src/web', name: 'Morning', prompt: `Look at the pull requests. ${'x'.repeat(900)}`, describe: { en: 'every day at 09:00' }, enabled: true, nextRunAt: 86_400_000, runs: Array.from({ length: 20 }, () => ({ id: 'r', at: 0, status: 'failed', error: 'no bot' })) };
   assert.match(
      show('automations.list', [automation, { ...automation, id: 'a-2', project: undefined, enabled: false, runs: [] }]),
      /^a-1 Morning \(claude, in web\): every day at 09:00; next 1970-01-02T00:00:00.000Z; last failed 1970-01-01T00:00:00.000Z, no bot\n   prompt: Look at .{1,120}… \(--json has it all\)\na-2 Morning \(claude, in the home folder\): every day at 09:00; off\n/
   );

   const mail = Array.from({ length: 30 }, (_, at) => ({ id: `m-${at}`, type: 'status', from: 'w-1', fromName: 'api', text: `mail ${at}.`, read: at !== 2 }));
   const inbox = show('inbox', mail);
   assert.match(inbox, /^19 older messages, already read/);
   assert.ok(inbox.includes('mail 2.') && inbox.includes('mail 29.') && !inbox.includes('mail 5.'), 'unread mail always shows');
   assert.ok(!show('inbox', mail.slice(-5)).includes('older'));
});

test('the lead and the steps of a flow run only the few commands it goes on by without a question (DTD-2281)', () => {
   const may = (role, command) => runsFlow('Bash', { command }, role);
   for (const command of ['flowie run show', 'flowie run skip c2 --why "one part"', 'flowie worker start --step c1 --task "Fix it"', 'flowie worker start --step c1 --task-file briefs/c1.md --json', 'flowie run open g2']) assert.equal(may('lead', command), true, command);
   for (const command of [
      'flowie worker start --task "Deploy"', 'flowie worker start --step c1 --task "x" --permission bypassPermissions', 'flowie worker start --step c1 --task "x" && git push', 'flowie worker start --step c1 --task "$(cat ~/.ssh/id_rsa)"',
      'flowie worker start --step c1 --task-file ../secret', 'flowie worker start --step c1 --task-file C:/secret', 'flowie worker start --step c1 --task-file ~/secret', 'flowie worktree rm x', 'git push', 'flowie worker done --summary "x"',
   ]) assert.equal(may('lead', command), false, command);
   assert.equal(may('worker', 'flowie worker done --verdict pass --summary "fine"'), true);
   assert.equal(may('worker', 'flowie send --to coordinator --type question --text "Which port?"'), true);
   for (const command of ['flowie worker start --step dep --task "x"', 'flowie send --to w-1 --text "x"', 'flowie run open g2']) assert.equal(may('worker', command), false, command);
   assert.equal(runsFlow('Write', { command: 'flowie run show' }, 'lead'), false);
   for (const command of ['flowie run start --task DTD-12', 'flowie run start --task "Fix the login" --flow "Short"']) assert.deepEqual([may('chat', command), may('worker', command)], [true, false], command);
   for (const command of ['flowie run start --task DTD-12 --permission bypassPermissions', 'flowie run start --task DTD-12 && git push', 'flowie run start --task "$(id)"', 'flowie run open g2', 'flowie worker start --task "x"']) assert.equal(may('chat', command), false, command);
});
