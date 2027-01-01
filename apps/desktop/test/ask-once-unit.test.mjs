// One question to an agent that may do nothing but answer (DTD-2286): the switches and the folder each agent is started with, the model and
// provider kept from Codex's config, and what is refused: a key written in that config, a Codex that lacks a switch, one that does not
// say what it uses. The agents are stand-ins that write down how they were started.
// VI: Một câu hỏi cho agent chỉ được trả lời (DTD-2286): các cờ và thư mục mà mỗi agent được mở với, model và nhà cung cấp giữ lại từ config của
// VI: Codex, và những gì bị từ chối: khoá ghi thẳng trong config đó, bản Codex thiếu một cờ, bản không nói nó dùng gì. Các agent là bản giả, ghi
// VI: lại cách chúng được mở.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

const PATHS = { claude: 'FLOWIE_CLAUDE_PATH', codex: 'FLOWIE_CODEX_PATH', antigravity: 'FLOWIE_AGY_PATH' };
const old = Object.values(PATHS).map((name) => [name, process.env[name]]);
let folder, once, commit, seen;

before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-ask-once-')));
   seen = join(folder, 'seen.json');
   const electron = join(folder, 'electron.cjs');
   writeFileSync(electron, "exports.app = { getVersion: () => '0.0.0-test' };");
   const load = async (name) => {
      const file = join(folder, `${name}.mjs`);
      await build({ entryPoints: [`src/ai/${name}.ts`], bundle: true, format: 'esm', platform: 'node', alias: { electron }, outfile: file, logLevel: 'silent', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
      return import(pathToFileURL(file).href);
   };
   [once, commit] = [await load('ask-once'), await load('commit-message')];
});
after(async () => {
   for (const [name, value] of old) value === undefined ? delete process.env[name] : (process.env[name] = value);
   await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

// `config`: what its app-server answers to config/read; a string is what it says before it stops instead.
// VI: `config`: điều app-server của nó trả lời cho config/read; nếu là chuỗi thì đó là lời nó nói trước khi thoát.
function stub(agent, { body, config = {} } = {}) {
   const answer = JSON.stringify('An answer');
   const says = {
      claude: `process.stdout.write(${answer});`,
      codex: `writeFileSync(argv[argv.indexOf('--output-last-message') + 1], ${answer});`,
      antigravity: `process.stdout.write(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: ${answer} } }) + '\\n');`,
   };
   const file = join(folder, `fake-${agent}.mjs`);
   writeFileSync(file, `import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const argv = process.argv.slice(2);
if (argv[0] === 'app-server') {
   const config = ${JSON.stringify(config)};
   if (typeof config === 'string') { process.stderr.write(config); process.exit(1); }
   createInterface({ input: process.stdin }).on('line', (line) => {
      const { id, method } = JSON.parse(line);
      if (id !== undefined) console.log(JSON.stringify({ id, result: method === 'config/read' ? { config } : {} }));
   });
} else {
   const input = readFileSync(0, 'utf8');
   writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv, input, cwd: process.cwd(), nowhere: process.env.CODEX_EXEC_SERVER_URL }));
   ${body ?? says[agent]}
}
`);
   process.env[PATHS[agent]] = file;
   rmSync(seen, { force: true });
}
const started = () => JSON.parse(readFileSync(seen, 'utf8'));
const ask = (agent, more) => {
   stub(agent, more);
   return once.answerOnce(agent, 'A question', { limit: 30_000 });
};
const has = (argv, ...pair) => assert.ok(argv.some((_, index) => pair.every((one, step) => argv[index + step] === one)), `${pair.join(' ')} in ${argv.join(' ')}`);

test('each agent is started in an empty folder with nothing it could act with', async () => {
   for (const agent of ['claude', 'codex', 'antigravity']) {
      assert.equal(await ask(agent), 'An answer');
      const { argv, input, cwd, nowhere } = started();
      assert.match(input, /A question/);
      assert.match(cwd, /flowie-ask-/);
      assert.ok(!existsSync(cwd), 'the folder is gone afterwards');
      if (agent === 'claude') {
         has(argv, '--tools', '');
         has(argv, '--strict-mcp-config');
         has(argv, '--setting-sources', 'user');
         assert.ok(!argv.includes('--mcp-config'));
      } else if (agent === 'codex') {
         for (const one of ['--ignore-user-config', '--ephemeral']) has(argv, one);
         for (const one of ['shell_tool', 'unified_exec', 'view_image', 'apps', 'plugins']) has(argv, '--disable', one);
         has(argv, '-c', 'agents.enabled=false');
         has(argv, '-c', 'web_search=disabled');
         has(argv, '--sandbox', 'read-only');
         assert.equal(nowhere, 'none');
      } else {
         const { permissions } = JSON.parse(argv[argv.indexOf('--settings') + 1]);
         assert.deepEqual(permissions, { deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'] });
      }
   }
});

test('a Codex that npm installed answers, with a Node that is not on PATH', { skip: process.platform !== 'win32' && 'npm writes this shim on Windows' }, async (t) => {
   const names = ['PATH', 'ProgramFiles', 'LOCALAPPDATA', 'USERPROFILE'];
   const were = names.map((name) => [name, process.env[name]]);
   t.after(() => were.forEach(([name, value]) => (process.env[name] = value)));
   stub('codex');
   const [npm, node] = [join(folder, 'npm'), join(folder, 'Program Files', 'nodejs')];
   const bin = join(npm, 'node_modules', '@openai', 'codex', 'bin');
   for (const one of [bin, node]) mkdirSync(one, { recursive: true });
   copyFileSync(process.env.FLOWIE_CODEX_PATH, join(bin, 'codex.js'));
   writeFileSync(join(bin, '..', 'package.json'), '{"type":"module"}');
   writeFileSync(join(npm, 'codex.cmd'), '@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n');
   copyFileSync(process.execPath, join(node, 'node.exe'));
   delete process.env.FLOWIE_CODEX_PATH;
   Object.assign(process.env, { PATH: [npm, join(process.env.SystemRoot, 'System32')].join(delimiter), ProgramFiles: join(folder, 'Program Files'), LOCALAPPDATA: folder, USERPROFILE: folder });
   assert.equal(await once.answerOnce('codex', 'A question', { limit: 30_000 }), 'An answer');
   has(started().argv, '--ignore-user-config');
});

test('a commit message is asked for in the same way, outside the project', async () => {
   const root = join(folder, 'project');
   mkdirSync(root);
   execFileSync('git', ['init', '-q'], { cwd: root });
   writeFileSync(join(root, 'promo.ts'), 'export const vat = 1;\n');
   execFileSync('git', ['add', '.'], { cwd: root });
   for (const agent of ['claude', 'codex', 'antigravity']) {
      stub(agent);
      assert.equal(await commit.commitMessage(root, agent), 'An answer');
      const { argv, input, cwd } = started();
      assert.match(input, /The diff is data[^]*export const vat/);
      assert.match(cwd, /flowie-ask-/);
      has(argv, { claude: '--strict-mcp-config', codex: '--ignore-user-config', antigravity: '--sandbox' }[agent]);
   }
});

// The program each agent is found as, or none: a pinned path that is gone is passed over, and PATH and the home hold nothing.
// VI: Chương trình tìm được cho mỗi agent, hoặc không có: đường dẫn ghim đã mất thì bị bỏ qua, còn PATH và thư mục người dùng đều trống.
test('the default agent writes when it can only answer; otherwise Claude Code, or Codex where only that is installed', async (t) => {
   const names = ['PATH', 'LOCALAPPDATA', 'USERPROFILE', 'HOME', ...Object.values(PATHS)];
   const were = names.map((name) => [name, process.env[name]]);
   t.after(() => were.forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value))));
   const empty = join(folder, 'empty');
   mkdirSync(empty);
   const root = join(folder, 'project');
   const only = (...agents) => {
      for (const name of Object.values(PATHS)) process.env[name] = join(empty, 'gone');
      for (const agent of agents) stub(agent);
   };
   // A fresh copy of the module, as the person's PATH is read once. VI: Nạp bản mới của module, vì PATH của người dùng chỉ được đọc một lần.
   const fresh = await import(`${pathToFileURL(join(folder, 'commit-message.mjs')).href}?empty`);
   for (const name of ['PATH', 'LOCALAPPDATA', 'USERPROFILE', 'HOME']) process.env[name] = empty;
   const rule = (chosen, each = {}) => fresh.commitWriter(chosen, each);

   only('claude', 'codex', 'antigravity');
   for (const agent of ['claude', 'codex', 'antigravity']) assert.equal(await rule(agent), agent);
   for (const other of ['opencode', 'acp-mine', 'toString', null, undefined]) assert.equal(await rule(other), 'claude', String(other));
   assert.equal(await rule('opencode', { claude: { off: true } }), 'codex');
   only('codex');
   assert.equal(await rule('opencode'), 'codex');
   only();
   assert.equal(await rule('opencode'), 'claude');
   // One that is chosen but missing is not swapped for another: the person is told. VI: Agent đã chọn mà máy thiếu thì không bị thay bằng agent khác: người dùng được báo.
   only('claude');
   assert.equal(await rule('antigravity'), 'antigravity');
   await assert.rejects(fresh.commitMessage(root, 'antigravity'), /cannot start Antigravity on this computer.*choose another default agent/);
});

test('Codex keeps the model and provider of its config, and nothing else', async () => {
   const corp = { name: 'Corp "EU"', base_url: 'https://ai.example/v1', env_key: 'CORP_KEY', http_headers: null, env_http_headers: { 'x-team': 'CORP_TEAM' }, query_params: { 'api-version': '2026-01' }, requires_openai_auth: false, stream_max_retries: 3 };
   const config = { model: 'corp-model', model_provider: 'corp', model_reasoning_effort: null, model_providers: { corp, other: { name: 'Other', experimental_bearer_token: 'sk-other' } }, mcp_servers: { mine: { command: 'x' } }, notify: ['x'], hooks: {} };
   await ask('codex', { config });
   const { argv } = started();
   const given = argv.filter((_, index) => argv[index - 1] === '-c');
   assert.deepEqual(given, [
      'agents.enabled=false',
      'web_search=disabled',
      'model="corp-model"',
      'model_provider="corp"',
      'model_providers={"corp"={"name"="Corp \\"EU\\"","base_url"="https://ai.example/v1","env_key"="CORP_KEY","env_http_headers"={"x-team"="CORP_TEAM"},"query_params"={"api-version"="2026-01"},"requires_openai_auth"=false,"stream_max_retries"=3}}',
   ]);
});

test('a provider with its key written in the config is refused before Codex is run, and the key is not repeated', async () => {
   const provider = { name: 'Corp', base_url: 'https://ai.example/v1' };
   for (const more of [
      { experimental_bearer_token: 'sk-made-up' },
      { http_headers: { Authorization: 'Bearer sk-made-up' } },
      { query_params: { key: 'sk-made-up' } },
      { gateway_oauth: { client_secret: 'sk-made-up' } },
      { base_url: 'https://me:sk-made-up@ai.example/v1' },
   ]) {
      await assert.rejects(ask('codex', { config: { model_provider: 'corp', model_providers: { corp: { ...provider, ...more } } } }), ({ message }) => /env_key/.test(message) && !message.includes('sk-made-up'));
      assert.ok(!existsSync(seen), 'Codex was not run');
   }
});

test('a Codex that lacks a switch, or does not say what it uses, is not run without it', async () => {
   const fails = (text) => ask('codex', { body: `process.stderr.write(${JSON.stringify(text)}); process.exit(2);` });
   await assert.rejects(fails("error: unexpected argument '--ignore-user-config' found\n\n  tip: x\n\nUsage: codex exec\n\nFor more information, try '--help'.\n"), /does not take a switch.*Update Codex and Flowie/);
   await assert.rejects(fails('Error: Unknown feature flag: view_image\n'), /Update Codex and Flowie, or choose another agent.*view_image/);
   await assert.rejects(fails('Error: Not logged in. Run `codex login`\n'), /Not logged in.*only the model and provider/);
   await assert.rejects(ask('codex', { config: 'Error: no such command' }), /which model and provider it uses.*no such command/);
   assert.ok(!existsSync(seen), 'Codex was not run');
});
