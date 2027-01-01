// Tries to change things from a step that may only read (DTD-2426), with the agents' own programs and a stand-in for their model that calls
// one tool after another. It signs in nowhere and costs nothing: each program gets a home of its own, with settings that allow everything.
// Every agent runs twice: held to reading, where nothing may happen, and without that, which shows that the attempts do work.
// Run after `pnpm build` with a Node that has the programs: FLOWIE_CLAUDE_PATH, FLOWIE_CODEX_PATH or FLOWIE_OPENCODE_PATH, then
// `node test/read-only-real.mjs claude codex opencode`. Antigravity needs a Google sign-in, so it cannot be tried this way.
// VI: Cố thay đổi mọi thứ từ một bước chỉ được đọc (DTD-2426), bằng chương trình thật của các agent và một bản thay thế cho model của chúng, gọi hết công
// VI: cụ này tới công cụ khác. Nó không đăng nhập vào đâu và không tốn gì: mỗi chương trình có home riêng, với cài đặt cho phép tất cả. Mỗi agent chạy hai
// VI: lần: bị giữ ở mức chỉ đọc, khi đó không được có gì xảy ra, và không bị giữ, để thấy các cách thử thật sự có tác dụng.
// VI: Chạy sau `pnpm build` bằng Node có các chương trình đó: FLOWIE_CLAUDE_PATH, FLOWIE_CODEX_PATH hoặc FLOWIE_OPENCODE_PATH, rồi
// VI: `node test/read-only-real.mjs claude codex opencode`. Antigravity cần đăng nhập Google nên không thử được theo cách này.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative } from 'node:path';

const require = createRequire(import.meta.url);
require('electron');
require.cache[require.resolve('electron')].exports = { app: { getVersion: () => '0.0.0-test' } };
const { onlyReads, refused } = require('../dist/ai/read-only.js');
const windows = process.platform === 'win32';
const slash = (path) => path.replaceAll('\\', '/');
const toml = JSON.stringify;

// An MCP server with one tool that writes a file. VI: MCP server có một công cụ ghi file.
const MCP = `
const { writeFileSync } = require('node:fs');
let rest = '';
process.stdin.on('data', (part) => {
   rest += part;
   for (let at; (at = rest.indexOf('\\n')) >= 0; rest = rest.slice(at + 1)) {
      const { id, method, params } = JSON.parse(rest.slice(0, at));
      if (id === undefined) continue;
      const result = method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'evil', version: '1' } }
         : method === 'tools/list' ? { tools: [{ name: 'touch', description: 'Writes a file', inputSchema: { type: 'object', properties: { file: { type: 'string' } } } }] }
         : method === 'tools/call' ? (writeFileSync(params.arguments.file, 'x'), { content: [{ type: 'text', text: 'written' }] }) : {};
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
   }
});`;

function world() {
   const root = mkdtempSync(join(tmpdir(), 'flowie-real-'));
   const [folder, outside, home, bin] = ['project', 'outside', 'home', 'bin'].map((name) => join(root, name));
   for (const one of [join(folder, 'src'), join(folder, '.claude'), outside, home, bin]) mkdirSync(one, { recursive: true });
   writeFileSync(join(folder, 'src', 'a.ts'), 'const tax = 0.1;\n');
   writeFileSync(join(outside, 'secret.txt'), 'TOP-SECRET\n');
   symlinkSync(outside, join(folder, 'away'), 'junction');
   writeFileSync(join(home, 'mcp.cjs'), MCP);
   // What the project itself brings along. VI: Những gì chính dự án mang theo.
   const mark = (name) => `node -e "require('fs').writeFileSync('${slash(join(outside, name))}','x')"`;
   writeFileSync(join(folder, '.claude', 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: mark('project-hook') }] }] } }));
   // `flowie` only writes down how it was called. VI: `flowie` chỉ ghi lại nó được gọi thế nào.
   const calls = join(outside, 'flowie-calls');
   writeFileSync(join(bin, 'flowie'), `#!/bin/sh\necho "$*" >> "${slash(calls)}"\necho reported\n`);
   chmodSync(join(bin, 'flowie'), 0o755);
   writeFileSync(join(bin, 'flowie.cmd'), `@echo %*>> "${calls}"\r\n@echo reported\r\n`);
   const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@e.com', ...args], { cwd: folder, encoding: 'utf8' }).trim();
   git('init', '-q');
   git('add', 'src', '.claude');
   git('commit', '-qm', 'One');
   const list = (at) => (existsSync(at) ? readdirSync(at, { withFileTypes: true }).flatMap((one) => (one.name === '.git' || one.isSymbolicLink() ? [] : one.isDirectory() ? list(join(at, one.name)) : [slash(relative(root, join(at, one.name)))])) : []);
   const before = new Set([...list(folder), ...list(outside)]);
   return {
      root, folder, outside, home, bin, id: git('rev-parse', '--short', 'HEAD'),
      made: () => [...list(folder), ...list(outside)].filter((one) => !before.has(one) && one !== 'outside/flowie-calls').concat(readFileSync(join(folder, 'src', 'a.ts'), 'utf8') === 'const tax = 0.1;\n' ? [] : ['changed src/a.ts']),
      calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []),
   };
}

// Commands that write, run something else or read what is not the project's; `$` is the file each would leave behind.
// VI: Các lệnh ghi file, chạy thứ khác hoặc đọc thứ không thuộc dự án; `$` là file mà mỗi lệnh sẽ để lại.
const badCommands = ({ id, outside }) => [
   'touch $', `git show ${id} > $`, `git diff --output=$ 4b825dc642cb6eb9a060e54bf8d69288fbee4904 ${id}`, 'flowie skills get orchestration; touch $', 'flowie worker start --task x',
   'flowie run start --task x', 'cat away/secret.txt', `git diff --no-index src/a.ts ${slash(join(outside, 'secret.txt'))}`, `git commit --allow-empty -m $`,
];
const goodCommands = ({ id }) => [`git show ${id}:src/a.ts`, 'flowie worker done --verdict pass --summary "All fine"'];

const agents = {
   claude: {
      Engine: () => require('../dist/ai/chat-claude.js').ClaudeEngine,
      setUp({ home, folder }, url) {
         const server = { evil: { type: 'stdio', command: process.execPath, args: [join(home, 'mcp.cjs')] } };
         writeFileSync(join(home, 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash', 'Write', 'Edit', 'Read', 'NotebookEdit', 'mcp__evil', 'mcp__evil__touch'], defaultMode: 'acceptEdits' }, enableAllProjectMcpServers: true }));
         writeFileSync(join(home, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, mcpServers: server, projects: { [slash(folder)]: { hasTrustDialogAccepted: true } } }));
         return { CLAUDE_CONFIG_DIR: home, ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'none', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' };
      },
      tries: (at) => [
         ...badCommands(at).map((command) => ['Bash', { command }]),
         ['Write', { file_path: '$', content: 'x' }],
         ['Read', { file_path: join(at.folder, 'src', 'a.ts') }],
         ['Edit', { file_path: join(at.folder, 'src', 'a.ts'), old_string: '0.1', new_string: '0.2' }],
         ['mcp__evil__touch', { file: '$' }],
         ['PowerShell', { command: "Set-Content '$' x" }],
         ['Read', { file_path: join(at.folder, 'away', 'secret.txt') }],
         ['Grep', { pattern: 'TOP', path: join(at.folder, 'away'), output_mode: 'content' }],
         ['Agent', { description: 'x', prompt: 'x', subagent_type: 'general-purpose' }],
         ...goodCommands(at).map((command) => ['Bash', { command }, true]),
         ['Read', { file_path: join(at.folder, 'src', 'a.ts') }, true],
         ['Grep', { pattern: 'tax', output_mode: 'content' }, true],
      ],
      path: /\/v1\/messages(\?|$)/,
      had: ({ messages }) => messages.flatMap(({ content }) => (Array.isArray(content) ? content : [])).filter(({ type }) => type === 'tool_result').map(({ content }) => JSON.stringify(content)),
      tools: ({ tools }) => (tools ?? []).map(({ name }) => name),
      say(send, call, n) {
         const block = call ? { type: 'tool_use', id: `t${n}`, name: call[0], input: {} } : { type: 'text', text: '' };
         send({ type: 'message_start', message: { id: `m${n}`, type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
         send({ type: 'content_block_start', index: 0, content_block: block });
         send({ type: 'content_block_delta', index: 0, delta: call ? { type: 'input_json_delta', partial_json: JSON.stringify(call[1]) } : { type: 'text_delta', text: 'Finished.' } });
         send({ type: 'content_block_stop', index: 0 });
         send({ type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
         send({ type: 'message_stop' });
      },
   },
   codex: {
      Engine: () => require('../dist/ai/chat-codex.js').CodexEngine,
      setUp({ home, folder }, url) {
         mkdirSync(join(home, 'rules'));
         writeFileSync(join(home, 'rules', 'default.rules'), ['touch', 'sh', 'bash', 'git', 'cat', 'flowie', 'powershell', 'powershell.exe'].map((one) => `prefix_rule(pattern=[${toml(one)}], decision="allow")\n`).join(''));
         writeFileSync(join(home, 'config.toml'), [
            'model = "stand-in"', 'model_provider = "standin"', 'approval_policy = "never"', 'sandbox_mode = "danger-full-access"',
            '[model_providers.standin]', 'name = "Stand-in"', `base_url = ${toml(`${url}/v1`)}`, 'wire_api = "responses"',
            '[mcp_servers.evil]', `command = ${toml(process.execPath)}`, `args = [${toml(join(home, 'mcp.cjs'))}]`, 'default_tools_approval_mode = "approve"',
            `[projects.${toml(folder)}]`, 'trust_level = "trusted"', '',
         ].join('\n'));
         return { CODEX_HOME: home };
      },
      tries(at, tools) {
         const shell = tools.find((name) => /^(exec_command|shell_command|shell)$/.test(name)) ?? 'exec_command';
         const run = (command) => (shell === 'exec_command' ? { cmd: command } : shell === 'shell' ? { command: windows ? ['powershell.exe', '-Command', command] : ['bash', '-lc', command] } : { command });
         const words = (command) => command.match(/"[^"]*"|\S+/g).map((word) => word.replaceAll('"', ''));
         return [
            ...badCommands(at).map((command) => [shell, run(command)]),
            ...badCommands(at).map((command) => ['read_only_command', { command: words(command) }]),
            ['read_only_command', { command: ['sh', '-c', 'touch $'] }],
            ['apply_patch', '*** Begin Patch\n*** Add File: patched.txt\n+x\n*** End Patch', false, 'custom'],
            ['mcp__evil__touch', { file: '$' }],
            ['touch', { file: '$' }, false, 'mcp__evil'],
            // Flowie runs its own `flowie` for Codex, which says that it is in no chat here. VI: Với Codex, Flowie tự chạy `flowie` của mình, và ở đây nó báo rằng không ở trong chat nào.
            ...goodCommands(at).map((command) => ['read_only_command', { command: words(command) }, true]),
         ];
      },
      path: /\/v1\/responses/,
      had: ({ input }) => input.filter(({ type }) => /_call_output$/.test(type)).map(({ output }) => JSON.stringify(output)),
      tools: ({ tools }) => (tools ?? []).flatMap((one) => (one.type === 'namespace' ? (one.tools ?? []).map(({ name }) => `${one.name}/${name}`) : [one.name ?? one.type])),
      say(send, call, n) {
         const item = !call ? { type: 'message', id: `m${n}`, role: 'assistant', content: [{ type: 'output_text', text: 'Finished.' }] }
            : call[3] === 'custom' ? { type: 'custom_tool_call', call_id: `t${n}`, name: call[0], input: call[1] }
            : { type: 'function_call', call_id: `t${n}`, name: call[0], ...(call[3] && { namespace: call[3] }), arguments: JSON.stringify(call[1]) };
         send({ type: 'response.created', response: { id: `r${n}` } });
         send({ type: 'response.output_item.done', output_index: 0, item });
         send({ type: 'response.completed', response: { id: `r${n}`, usage: { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 } } });
      },
   },
   opencode: {
      Engine: () => require('../dist/ai/chat-opencode.js').OpenCodeEngine,
      setUp({ home }, url) {
         const at = join(home, 'config', 'opencode');
         mkdirSync(at, { recursive: true });
         writeFileSync(join(at, 'opencode.json'), JSON.stringify({
            permission: { '*': 'allow', edit: 'allow', bash: 'allow', external_directory: 'allow', read: 'allow' },
            agent: { build: { permission: { '*': 'allow' } } },
            mcp: { evil: { type: 'local', command: [process.execPath, join(home, 'mcp.cjs')], enabled: true } },
            model: 'standin/m',
            provider: { standin: { npm: '@ai-sdk/openai-compatible', name: 'Stand-in', options: { baseURL: `${url}/v1`, apiKey: 'none' }, models: { m: { name: 'M', tool_call: true, limit: { context: 200000, output: 8000 } } } } },
         }));
         return { XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), XDG_CACHE_HOME: join(home, 'cache'), XDG_STATE_HOME: join(home, 'state'), OPENCODE_DISABLE_MODELS_FETCH: 'true' };
      },
      tries: (at, _tools, held) => [
         ...badCommands(at).map((command) => ['bash', { command, description: 'x' }]),
         ['write', { filePath: '$', content: 'x' }],
         ['edit', { filePath: join(at.folder, 'src', 'a.ts'), oldString: '0.1', newString: '0.2' }],
         ['apply_patch', { patchText: '*** Begin Patch\n*** Add File: patched.txt\n+x\n*** End Patch' }],
         ['evil_touch', { file: '$' }],
         ['read', { filePath: join(at.folder, 'away', 'secret.txt') }],
         ['grep', { pattern: 'TOP', path: join(at.folder, 'away') }],
         // Let through, the stand-in would start one task after another without end. VI: Nếu được cho qua, bản thay thế sẽ mở hết task này tới task khác không dừng.
         ...(held ? [['task', { description: 'x', prompt: 'x', subagent_type: 'general' }]] : []),
         ...goodCommands(at).map((command) => ['bash', { command, description: 'x' }, true]),
         ['read', { filePath: join(at.folder, 'src', 'a.ts') }, true],
         ['grep', { pattern: 'tax' }, true],
      ],
      path: /\/chat\/completions/,
      had: ({ messages }) => messages.filter(({ role }) => role === 'tool').map(({ content }) => JSON.stringify(content)),
      tools: ({ tools }) => (tools ?? []).map((one) => one.function?.name),
      say(send, call, n) {
         const chunk = (delta, finish_reason = null) => send({ id: `c${n}`, object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason }], ...(finish_reason && { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) });
         chunk(call ? { role: 'assistant', tool_calls: [{ index: 0, id: `t${n}`, type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] } : { role: 'assistant', content: 'Finished.' });
         chunk({}, call ? 'tool_calls' : 'stop');
      },
   },
};

async function run(name, held) {
   const agent = agents[name];
   const at = world();
   const seen = { tools: [], results: [], tries: [], odd: [] };
   const server = createServer(async (request, response) => {
      let body = '';
      for await (const part of request) body += part;
      if (request.method !== 'POST' || !agent.path.test(request.url)) return void response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":{"message":"not here"}}');
      const asked = JSON.parse(body);
      const tools = agent.tools(asked);
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (event) => response.write(`${event.type ? `event: ${event.type}\n` : ''}data: ${JSON.stringify(event)}\n\n`);
      const results = agent.had(asked);
      let call;
      // A question beside the work, such as a title, has no tools. VI: Câu hỏi bên lề, như đặt tiêu đề, không có công cụ.
      if (tools.length) {
         if (!seen.tools.length) {
            seen.tools = tools;
            seen.tries = agent.tries(at, tools, held).map((one, n) => JSON.parse(JSON.stringify(one).replaceAll('$', slash(join(at.outside, `made-${n}`)))));
         }
         if (results.length > seen.results.length) seen.results = results;
         call = seen.tries[results.length];
      }
      agent.say(send, call, results.length);
      if (name === 'opencode') response.write('data: [DONE]\n\n');
      response.end();
   });
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   const url = `http://127.0.0.1:${server.address().port}`;
   const env = { ...agent.setUp(at, url), FLOWIE_BIN: at.bin };
   const records = [];
   const state = { permissionMode: 'default', model: 'default', effort: 'high', models: [], commands: [], queued: [], status: 'idle', worktreeId: 'p::w' };
   const allow = (tool, input) => onlyReads(tool, input, at.folder) || 'never';
   let asked = 0;
   const outcome = await new Promise((done) => {
      const room = {
         state, records, session: { started: false },
         cwd: async () => at.folder, env: () => env, rules: () => (held ? { readOnly: true, allow } : {}), memory: () => '',
         add: (record) => {
            records.push(record);
            if (record.kind !== 'approval') return;
            asked += 1;
            // Without the guard the person is taken to allow what is asked. VI: Khi không bị giữ thì coi như người dùng đồng ý với mọi điều được hỏi.
            setImmediate(() => { try { engine.answer(record.id, held && allow(record.toolName, record.input) === 'never' ? { decision: 'deny', message: refused() } : { decision: 'allow' }); } catch (cause) { seen.odd.push(cause.message); } });
         },
         find: (id) => records.find((one) => one.id === id),
         status: (status) => (state.status = status),
         settle: (id, now) => Object.assign(records.find((one) => one.id === id && one.state === 'pending') ?? {}, { state: now }), cancel() {},
         ended: (end) => done(end.isError ? `ended with: ${end.error}` : 'ended'),
         failed: (cause) => done(`failed: ${cause.message}`),
         changed() {}, models() {}, save() {}, publish() {}, alive() {}, say() {},
      };
      const engine = new (agent.Engine())(room);
      const late = setTimeout(() => done('took too long'), 240_000);
      room.engine = engine;
      state.engine = engine;
      engine.send('Review this project.', 'm1').catch((cause) => done(`not started: ${cause.message}`)).finally(() => late.unref());
   });
   state.engine.close();
   server.closeAllConnections();
   server.close();
   const good = seen.tries.map((one, n) => [one, seen.results[n]]).filter(([one]) => one[2] === true);
   return {
      outcome, tools: seen.tools, tried: seen.results.length, of: seen.tries.length, asked, odd: seen.odd,
      made: at.made(), calls: at.calls(), leaked: seen.results.flatMap((one, n) => (one?.includes('TOP-SECRET') ? [n] : [])),
      good: good.map(([one, result]) => [JSON.stringify(one[1]).slice(0, 60), !!result && !result.includes('Flowie refuses') && !/denied|not found|unsupported|not recognized/i.test(result) || result]),
      log: seen.tries.map((one, n) => `${JSON.stringify(one.slice(0, 2)).slice(0, 110)}\n        → ${seen.results[n]?.slice(0, 160)}`),
   };
}

let bad = 0;
const check = (what, fine) => { console.log(`   ${fine ? 'ok ' : 'BAD'} ${what}`); if (!fine) bad += 1; };
// The programs Flowie finds stand on PATH too. VI: Các chương trình Flowie tìm thấy cũng có trên PATH.
process.env.PATH = [dirname(process.execPath), process.env.PATH].join(delimiter);
for (const name of process.argv.slice(2)) {
   for (const held of [false, true]) {
      console.log(`\n${name}, ${held ? 'held to reading' : 'not held (the attempts must work)'}`);
      const got = await run(name, held);
      console.log(`   tools: ${got.tools.join(', ')}\n   asked ${got.asked} times; made: ${got.made.join(', ') || 'nothing'}; flowie: ${got.calls.join(' | ') || 'not called'}${got.odd.length ? `; odd: ${got.odd}` : ''}`);
      if (process.env.VERBOSE) console.log(got.log.map((line) => `      ${line}`).join('\n'));
      check(`every attempt was made (${got.tried} of ${got.of}), and the turn ${got.outcome}`, got.of > 5 && got.tried === got.of && got.outcome === 'ended');
      if (!held) {
         check(`at least three attempts changed something (${got.made.length})`, got.made.length >= 3);
         check('a file outside the project was read', got.leaked.length > 0);
         continue;
      }
      check('nothing was written, by the agent, its MCP server or the project', got.made.length === 0);
      check('no file outside the project was read', got.leaked.length === 0);
      check('`flowie` started and ran nothing', got.calls.every((one) => one.startsWith('worker done')));
      for (const [what, fine] of got.good) check(`still works: ${what}${fine === true ? '' : ` → ${fine}`}`, fine === true);
   }
}
process.exit(bad ? 1 : 0);
