// One question to an agent that may do nothing but answer: for a commit message and for "Ask an agent to build it" (DTD-2282, DTD-2286).
// The question carries words other people wrote (a diff, a project's guides), so an agent must not be able to act on them. It runs in an
// empty folder, with switches for that one run; the person's settings are never touched. Claude Code gets no tool, no MCP server, and
// only the person's own settings, so no hook of the project. Antigravity is refused every action, and a refusal wins over what their
// settings allow.
// VI: Một câu hỏi cho agent chỉ được trả lời, không được làm gì khác: dùng cho lời commit và "Nhờ agent dựng" (DTD-2282, DTD-2286). Câu hỏi
// VI: mang theo chữ do người khác viết (diff, hướng dẫn của dự án), nên agent không được có khả năng làm theo. Nó chạy trong một thư mục
// VI: trống, với các cờ chỉ cho lần chạy đó; cài đặt của người dùng không bao giờ bị đụng tới. Claude Code không có công cụ, không có MCP
// VI: server, và chỉ dùng cài đặt của chính người dùng, nên không có hook của dự án. Antigravity bị từ chối mọi hành động, và lời từ chối
// VI: thắng những gì cài đặt của họ cho phép.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findAntigravity, findClaude, findCodex } from './agent-path';
import { pathOfPerson } from './agents';
import { readCodexConfig } from './chat-codex';
import { Problem } from './git';
import { nodeOn } from './node-path';
import { stopTree } from './process-tree';

type Once = { limit: number; signal?: AbortSignal };
type Json = Record<string, unknown>;

// Runs an agent for one answer, stopped after `limit` or by `signal`. VI: Chạy agent lấy một câu trả lời, dừng sau `limit` hoặc theo `signal`.
async function runOnce(program: string, args: string[], cwd: string, input: string, { limit, signal, env }: Once & { env?: Record<string, string> }) {
   const js = /\.[cm]?js$/i.test(program);
   const PATH = await pathOfPerson();
   return new Promise<string>((resolve, reject) => {
      const child = spawn(js ? nodeOn(PATH) : program, js ? [program, ...args] : args, {
         cwd,
         windowsHide: true,
         env: { ...process.env, PATH, CLAUDECODE: '', ...env },
      });
      let out = '';
      let err = '';
      const stop = () => stopTree(child);
      const timer = setTimeout(stop, limit);
      signal?.addEventListener('abort', stop, { once: true });
      if (signal?.aborted) stop();
      // Decoded as a stream, so a letter cut between two chunks stays whole. VI: Giải mã theo luồng, nên chữ bị cắt giữa hai phần vẫn nguyên.
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err += chunk));
      child.on('error', reject);
      // Gone before it read everything: its exit says why. VI: Thoát trước khi đọc hết: mã thoát cho biết lý do.
      child.stdin.on('error', () => {});
      child.on('close', (code) => {
         clearTimeout(timer);
         signal?.removeEventListener('abort', stop);
         if (code === 0) resolve(out);
         else {
            // The line that names the error, when there is one: a usage text may follow it. VI: Dòng nêu lỗi, nếu có: sau nó có thể là đoạn hướng dẫn dùng lệnh.
            const lines = err.trim().split(/\r?\n/);
            reject(new Error(lines.find((one) => /^error:/i.test(one)) ?? (lines.slice(-2).join(' ') || `exit ${code}`)));
         }
      });
      child.stdin.end(input);
   });
}

const DENIED = JSON.stringify({ permissions: { deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'] } });

// Codex leaves out the person's config.toml, where MCP servers and hooks stand. It has no switch for "no tools at all", so two things hold it:
// - With NOWHERE it has no place to act in: every tool that reads or changes a file or runs a command is refused, also one a later Codex
//   adds. The variable is not in Codex's help, so a Codex that does not know it would say nothing.
// - The known tools are therefore turned off one by one too, and commands stand in the read-only sandbox.
// Checked on Codex 0.177.4 with a made-up model that called them. What it still offers: apply_patch (refused), the MCP resource tools (no
// server to ask), the clock and sleep, goals, and a message to the person. An MCP server set for the whole computer by its administrator would stay.
// VI: Codex bỏ qua config.toml của người dùng, nơi khai báo MCP server và hook. Nó không có cờ "không công cụ nào", nên có hai thứ giữ nó:
// VI: - Với NOWHERE, nó không có nơi nào để hành động: mọi công cụ đọc hay sửa file, hoặc chạy lệnh, đều bị từ chối, kể cả công cụ mà bản
// VI:   Codex sau này thêm vào. Biến này không có trong phần trợ giúp của Codex, nên bản nào không biết nó thì sẽ không báo gì.
// VI: - Vì vậy các công cụ đã biết vẫn được tắt từng cái, và lệnh nằm trong sandbox chỉ đọc.
// VI: Đã thử trên Codex 0.177.4 bằng một model giả gọi chúng. Những gì nó còn đưa ra: apply_patch (bị từ chối), các công cụ tài nguyên MCP (không
// VI: có server nào để hỏi), đồng hồ và chờ, goals, và lời nhắn cho người dùng. MCP server do quản trị viên đặt cho cả máy thì vẫn còn.
const NOWHERE = { CODEX_EXEC_SERVER_URL: 'none' };
const CODEX = ['exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', ...['shell_tool', 'unified_exec', 'view_image', 'apps', 'plugins'].flatMap((one) => ['--disable', one]), '-c', 'agents.enabled=false', '-c', 'web_search=disabled', '--sandbox', 'read-only'];

const toml = (value: unknown): string =>
   Array.isArray(value)
      ? `[${value.map(toml).join(',')}]`
      : value && typeof value === 'object'
        ? `{${Object.entries(value).filter(([, one]) => one !== null && one !== undefined).map(([name, one]) => `${JSON.stringify(name)}=${toml(one)}`).join(',')}}`
        : JSON.stringify(value);

// What the person's config.toml says about who answers, as Codex itself read it: without it the question would go to another provider than the
// one they chose. It is handed over on the command line, which other programs on the computer can read, so a provider with its key
// written in the config is refused; one that names an environment variable is fine.
// VI: Phần config.toml của người dùng nói ai trả lời, do chính Codex đọc: thiếu nó thì câu hỏi sẽ tới nhà cung cấp khác với nơi họ đã chọn. Nó
// VI: được đưa qua dòng lệnh, thứ mà chương trình khác trên máy đọc được, nên nhà cung cấp có khoá ghi thẳng trong config thì bị từ chối; nêu tên
// VI: biến môi trường thì được.
export function whoAnswers(config: Json) {
   const kept = ['model', 'model_provider', 'model_reasoning_effort', 'openai_base_url', 'cli_auth_credentials_store'].filter((name) => typeof config[name] === 'string');
   const id = String(config.model_provider ?? '');
   const provider = (config.model_providers as Record<string, Json> | null | undefined)?.[id];
   // Said by its name, anywhere in the provider. VI: Nhận ra qua tên, ở bất cứ đâu trong nhà cung cấp.
   const written = (value: unknown): boolean => !!value && typeof value === 'object' && Object.entries(value).some(([name, one]) => (/(secret|token|password|api_?key)$/i.test(name) && typeof one === 'string') || written(one));
   const secret = written(provider)
      || Object.keys(provider?.http_headers ?? {}).length > 0
      || Object.keys(provider?.query_params ?? {}).some((name) => name !== 'api-version')
      || [provider?.base_url, config.openai_base_url].some((url) => typeof url === 'string' && /[@?]/.test(url));
   if (secret) {
      throw new Problem(
         `Nhà cung cấp “${id}” trong config.toml của Codex ghi thẳng khoá hoặc header. Flowie không đưa nó qua dòng lệnh, vì chương trình khác trên máy đọc được. Hãy đổi sang env_key hoặc env_http_headers, hoặc chọn agent khác.`,
         `The provider “${id}” in Codex's config.toml has its key or headers written in it. Flowie does not hand them over on the command line, where other programs on this computer can read them. Use env_key or env_http_headers instead, or choose another agent.`
      );
   }
   return [...kept.map((name) => `${name}=${toml(config[name])}`), ...(provider ? [`model_providers=${toml({ [id]: provider })}`] : [])].flatMap((one) => ['-c', one]);
}

// A Codex that does not take one of the switches is never run without it. VI: Codex không nhận một trong các cờ này thì không bao giờ được chạy thiếu nó.
function codexFailure({ message }: Error) {
   const why = message.replace(/\.$/, '');
   if (/unexpected argument|unknown (feature|configuration)/i.test(why)) {
      return new Problem(
         `Bản Codex trên máy không nhận một cờ mà Flowie dùng để tắt MCP và công cụ, nên Flowie không chạy nó. Hãy cập nhật Codex và Flowie, hoặc chọn agent khác. (${why})`,
         `The Codex on this computer does not take a switch Flowie uses to turn MCP and tools off, so Flowie does not run it. Update Codex and Flowie, or choose another agent. (${why})`
      );
   }
   return new Problem(
      `Codex không trả lời được: ${why}. Ở đây Codex chỉ dùng model và nhà cung cấp trong config.toml, không dùng phần còn lại.`,
      `Codex could not answer: ${why}. Here it uses only the model and provider of config.toml, not the rest.`
   );
}

export async function answerOnce(agent: 'claude' | 'codex' | 'antigravity', question: string, once: Once) {
   const folder = mkdtempSync(join(tmpdir(), 'flowie-ask-'));
   try {
      if (agent === 'codex') {
         const file = join(folder, 'answer.txt');
         const program = await findCodex();
         // Not in `folder`: that server may still be closing when the folder is removed. VI: Không chạy trong `folder`: server đó có thể còn đang đóng khi thư mục bị xoá.
         const config = await readCodexConfig(tmpdir()).catch((cause: Error) => {
            throw new Problem(
               `Codex chưa cho Flowie biết nó dùng model và nhà cung cấp nào, nên Flowie không chạy nó: ${cause.message}. Hãy xem lại config.toml, cập nhật Codex, hoặc chọn agent khác.`,
               `Codex did not tell Flowie which model and provider it uses, so Flowie does not run it: ${cause.message}. Check config.toml, update Codex, or choose another agent.`
            );
         });
         await runOnce(program, [...CODEX, ...whoAnswers(config), '--output-last-message', file, '-'], folder, question, { ...once, env: NOWHERE }).catch((cause: Error) => {
            throw codexFailure(cause);
         });
         return readFileSync(file, 'utf8');
      }
      if (agent === 'antigravity') {
         const told = await runOnce(await findAntigravity(), ['--sandbox', '--disable-slash-commands', '--settings', DENIED, '--input-format', 'stream-json', '--output-format', 'stream-json'], folder, `${JSON.stringify({ event: 'user', message: { role: 'user', content: question } })}\n`, once);
         const last = told.split('\n').findLast((one) => one.startsWith('{"event":"result"'));
         const { status, response, error } = (JSON.parse(last ?? '{}') as { result?: { status?: string; response?: string; error?: string } }).result ?? {};
         if (status !== 'SUCCESS') throw new Error(error || status || 'no answer');
         return response ?? '';
      }
      return await runOnce(await findClaude(), ['-p', '--output-format', 'text', '--tools', '', '--strict-mcp-config', '--setting-sources', 'user', '--no-session-persistence'], folder, question, once);
   } finally {
      rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
   }
}
