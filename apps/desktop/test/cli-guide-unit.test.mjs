// `flowie skills get flowie-cli` (DTD-1815) against `flowie --help`: every command is understood by the CLI, is in
// the guide, and has words about what it is for.
// VI: `flowie skills get flowie-cli` (DTD-1815) so với `flowie --help`: lệnh nào CLI cũng hiểu, có trong hướng dẫn và có
// VI: chữ nói nó để làm gì.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { USAGE, commandOf, show } = require('../dist/cli.js');
const { GUIDES } = require('../dist/ai/orchestration-guide.js');

// "flowie worktree list | show [<id>] | rm <id>" is three commands. VI: "flowie worktree list | show [<id>] | rm <id>" là ba lệnh.
const commands = USAGE.split('\n')
   .filter((line) => line.startsWith('  flowie '))
   .flatMap((line) => {
      // What is in quotes, brackets or <…> is an argument. VI: Trong nháy, ngoặc hay <…> là tham số.
      let bare = line.trim().slice('flowie '.length).replace(/\(Look around only\)/, '').replace(/"[^"]*"|<[^>]*>/g, '');
      while (/\[[^[\]]*\]|\([^()]*\)/.test(bare)) bare = bare.replace(/\[[^[\]]*\]|\([^()]*\)/g, '');
      const [first, ...others] = bare.split('|').map((part) => part.replace(/ --.*/, '').replace(/\.\.\./g, '').trim());
      const group = first.split(/\s+/).slice(0, -1).join(' ');
      return [first, ...others.map((verb) => `${group} ${verb}`.trim())].filter((one) => !one.endsWith('--'));
   });

test('the guide holds flowie --help as it is and says what each command is for', () => {
   assert.ok(commands.length > 40, commands.join('; '));
   for (const wanted of ['repo list', 'worktree prune', 'bot item cancel', 'automations runs', 'skills get', 'send']) assert.ok(commands.includes(wanted), wanted);
   const guide = GUIDES['flowie-cli'];
   const about = guide.slice(guide.indexOf('## What they are for'));
   for (const line of USAGE.split('\n').filter((one) => one.startsWith('  flowie '))) assert.ok(guide.includes(line), line);
   for (const command of commands) {
      assert.ok(commandOf(command.split(' '), {}), `the CLI does not know ${command}`);
      assert.ok(about.includes(`\`${command}\``), `the guide does not say what "${command}" is for`);
   }
});

test('every guide has a name and a description, and --help names them all', () => {
   for (const [name, guide] of Object.entries(GUIDES)) {
      assert.match(guide, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`));
      assert.match(USAGE, new RegExp(`skills list \\| get <.*${name}`));
   }
   assert.match(show('skills.list', [{ name: 'theme', description: 'x' }]), /^theme — x$/);
});
