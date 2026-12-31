// Antigravity behind a native chat: one `agy acp` per chat, spoken to in the Agent Client
// Protocol (JSON-RPC 2.0, one message per line). A chat is an ACP session; each message is a
// `session/prompt` whose progress arrives as `session/update` notifications; a tool that needs
// permission arrives as `session/request_permission`. The chat runs on the login `agy` already has.
// VI: Antigravity phía sau một chat native: mỗi chat một `agy acp`, nói chuyện bằng
// VI: Agent Client Protocol (JSON-RPC 2.0, mỗi dòng một tin). Một chat là một phiên ACP; mỗi tin nhắn là một
// VI: `session/prompt`, tiến độ tới qua notification `session/update`; tool cần quyền tới qua
// VI: `session/request_permission`. Chat dùng phiên đăng nhập sẵn có của `agy`.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { base64Of, filesNote, isImage } from './attachments';
import type { ChatAttachment } from './types';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { app } from 'electron';
import { findAntigravity } from './agent-path';
import { noteAccount, pathOfPerson, withFlowie } from './agents';
import type { ChatChange, Engine, Room } from './chat';
import type { Reader } from './read-only';
import { editPatch } from './edit-patch';
import { Problem } from './git';
import { Connection } from './jsonrpc';
import { ownChild, stopTree } from './process-tree';
import { nodeOn } from './node-path';
import { defaultLabel, type ChatAnswer, type ChatModel, type ChatPermissionMode, type ChatRecord, type TokenUse } from './types';

type Json = Record<string, unknown>;
type Tool = Extract<ChatRecord, { kind: 'tool' }>;
type Option = { optionId: string; kind: string };

const MOST_RESULT = 20_000;
const num = (value: unknown) => (typeof value === 'number' ? value : 0);
// What the prompt's answer says the turn used, for agents that say it. The protocol leaves open whether the input counts
// what came from the cache; the total tells. VI: Câu trả lời của prompt cho biết lượt đã dùng bao nhiêu, với agent có báo.
// VI: Giao thức không quy định số đầu vào có gồm phần từ cache không; con số tổng cho biết điều đó.
export function acpUse(usage: Json): TokenUse | undefined {
   const [total, input, output] = [num(usage.totalTokens), num(usage.inputTokens), num(usage.outputTokens)];
   const [cacheRead, cacheWrite] = [num(usage.cachedReadTokens), num(usage.cachedWriteTokens)];
   if (!input && !output) return undefined;
   const cached = cacheRead + cacheWrite;
   const fresh = input >= cached && total < input + output + cached ? input - cached : input;
   return { input: fresh, cacheRead, cacheWrite, output: Math.max(output, total - fresh - cached) };
}
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const obj = (value: unknown) =>
   value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};

// How long the model list and usage reads wait for agy before giving up; agy 1.5.31 answers in about 5 seconds.
// VI: Thời gian việc đọc danh sách model và usage chờ agy trước khi bỏ; agy 1.5.31 trả lời trong khoảng 5 giây.
const ASK_LIMIT = 20_000;

// The program and arguments that run an ACP agent with these arguments: the agent's own variables (auto-update
// off), Flowie's extra variables, and node in front when the program found through a shim is a script. Outside
// Windows the agent runs as the leader of its own process group (`detached`), so stopTree can stop the commands it
// started along with it.
// VI: Chương trình và tham số để chạy một agent ACP với các tham số này: biến riêng của agent (tắt tự cập nhật), biến
// VI: của Flowie, và thêm node phía trước khi chương trình tìm qua shim là một script. Ngoài Windows agent chạy làm
// VI: trưởng nhóm tiến trình riêng (`detached`), để stopTree dừng được cả các lệnh nó đã mở.
export async function acpCommand(
   find: () => Promise<string>,
   args: string[],
   extra: Record<string, string> = {},
   own: Record<string, string> = {}
) {
   const [program, PATH] = await Promise.all([find(), pathOfPerson()]);
   const env = withFlowie({ ...process.env, PATH, ...own }, extra);
   delete env.ELECTRON_RUN_AS_NODE;
   const script = /\.[cm]?js$/i.test(program);
   return {
      file: script ? nodeOn(PATH) : program,
      args: [...(script ? [program] : []), ...args],
      env,
      detached: process.platform !== 'win32',
   };
}

const agyCommand = (args: string[], extra: Record<string, string> = {}) =>
   acpCommand(findAntigravity, args, extra, { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' });

const hello = () => ({
   protocolVersion: 1,
   clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
   clientInfo: { name: 'flowie_desktop', title: 'Flowie', version: app.getVersion() },
});

// agy's `configOptions` as the chat's model list: "Default" first, then each `model` choice, each carrying the
// `thought_level` choices as its efforts. No options gives an empty list.
// In a session nobody has changed yet, its current model is what "Default" stands for.
// VI: `configOptions` của agy thành danh sách model của chat: "Default" đầu tiên, rồi từng lựa chọn `model`, mỗi model
// VI: mang các lựa chọn `thought_level` làm effort. Trong phiên chưa ai đổi gì, model hiện tại là model "Default" chỉ. Không có option thì trả danh sách rỗng.
export function antigravityModels(options: Json[]): ChatModel[] {
   if (!options.length) return [];
   // OpenCode names its effort option `effort` in the `thought_level` category. VI: OpenCode đặt tên option effort là `effort`, thuộc nhóm `thought_level`.
   const choices = (id: string) =>
      ((options.find((option) => option.id === id || option.category === id)?.options ?? []) as Json[]).map((choice) => ({
         value: str(choice.value),
         label: str(choice.name) || str(choice.value),
         description: str(choice.description) || undefined,
      }));
   const set = str(options.find((option) => option.id === 'model' || option.category === 'model')?.currentValue);
   const current = choices('model').find(({ value }) => value === set);
   const efforts = choices('thought_level').map(({ value }) => value);
   return [
      { value: 'default', label: defaultLabel(current?.label), efforts: efforts.length ? efforts : undefined },
      ...choices('model').map((model) => ({ ...model, efforts: efforts.length ? efforts : undefined })),
   ];
}

// The models agy offers, read from a session that is opened and dropped without a prompt, so the model menu and
// the dialogs that start a chat list them before any Antigravity chat has run. agy keeps no conversation for a session that
// got no prompt. Each step waits at most ASK_LIMIT; agy is stopped afterwards whatever happened.
// VI: Các model agy đưa ra, đọc từ một phiên được mở rồi bỏ mà không gửi prompt, để menu model và các hộp thoại mở chat
// VI: có danh sách trước khi chat Antigravity nào chạy. agy không lưu cuộc trò chuyện cho phiên chưa có prompt. Mỗi
// VI: bước chờ tối đa ASK_LIMIT; xong thì dừng agy dù kết quả thế nào.
export async function listAntigravityModels(cwd: string): Promise<ChatModel[]> {
   const { file, args, env, detached } = await agyCommand(['acp']);
   const child = spawn(file, args, { cwd, env, detached, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
   const connection = new Connection(
      child,
      () => {},
      (id) => connection.refuse(id, 'No requests here.'),
      true
   );
   child.on('error', (error) => connection.dropAll(error));
   child.once('exit', () => connection.dropAll(new Error(connection.stderr.trim() || 'Antigravity stopped.')));
   try {
      await connection.request('initialize', hello(), ASK_LIMIT);
      const reply = await connection.request('session/new', { cwd, mcpServers: [] }, ASK_LIMIT);
      return antigravityModels(Array.isArray(reply.configOptions) ? (reply.configOptions as Json[]) : []);
   } finally {
      connection.dropAll(new Error('Closed.'));
      stopTree(child);
   }
}

// The signed-in account's quota from `agy usage --json`, which spends no tokens: `command.data.groups`, each with
// a 5-hour and a weekly bucket. A failed run or a reply that is not SUCCESS is thrown with agy's own words. After
// `limit` (ASK_LIMIT; tests pass less) agy and whatever it started are stopped, and its output is closed so a
// leftover process still holding it cannot keep the read waiting.
// VI: Hạn mức của tài khoản đang đăng nhập từ `agy usage --json`, lệnh này không tốn token: `command.data.groups`,
// VI: mỗi nhóm có bucket 5 giờ và tuần. Chạy lỗi hoặc phản hồi không phải SUCCESS thì ném lỗi kèm lời của chính agy.
// VI: Sau `limit` (ASK_LIMIT; test truyền ít hơn) agy và mọi thứ nó mở bị dừng, và đầu ra của nó được đóng để tiến
// VI: trình còn sót giữ đầu ra không làm việc đọc chờ mãi.
export async function readAntigravityUsage(limit = ASK_LIMIT): Promise<Json> {
   const { file, args, env, detached } = await agyCommand(['usage', '--json']);
   const child = spawn(file, args, { cwd: homedir(), env, detached, windowsHide: true });
   let stdout = '';
   let stderr = '';
   let late = false;
   child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
   child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
   const timer = setTimeout(() => {
      late = true;
      stopTree(child);
      child.stdout.destroy();
      child.stderr.destroy();
   }, limit);
   const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
   }).finally(() => clearTimeout(timer));
   if (late) throw new Error('Antigravity did not answer in time.');
   if (code !== 0) throw new Error(stderr.trim() || stdout.trim() || `agy usage stopped (exit code ${code}).`);
   const reply = JSON.parse(stdout) as Json;
   if (reply.status !== 'SUCCESS') throw new Error(str(reply.response) || str(reply.status) || 'Antigravity usage failed.');
   return obj(obj(reply.command).data);
}

// The chat's permission modes as agy's session modes. On Full access agy still asks and Flowie allows (fullAccess): agy's
// own flag for it holds until agy starts again, so agy would go on without asking after the person has taken Full access away.
// VI: Chế độ quyền của chat theo mode phiên của agy. Ở Full access agy vẫn hỏi và Flowie cho phép (fullAccess): cờ riêng của agy
// VI: có hiệu lực tới khi agy mở lại, nên agy sẽ tiếp tục làm mà không hỏi sau khi người dùng đã bỏ Full access.
const MODE: Record<AcpMode, string> = {
   read: 'default',
   default: 'default',
   acceptEdits: 'accept-edits',
   auto: 'default',
   plan: 'plan',
   bypassPermissions: 'default',
};

// Antigravity names its command fields in several spellings; all of them are read.
// VI: Antigravity đặt tên trường lệnh theo nhiều kiểu; kiểu nào cũng đọc.
function commandOf(raw: Json) {
   return {
      command: str(raw.CommandLine ?? raw.command_line ?? raw.commandLine ?? raw.command),
      cwd: str(raw.Cwd ?? raw.WorkingDirectory ?? raw.working_dir ?? raw.workingDir ?? raw.cwd),
   };
}

// An ACP tool call as one of the chat's tool rows: a diff becomes an edit, a command a Bash run, a
// read a Read; anything else keeps the agent's own title.
// VI: Lời gọi tool ACP thành một dòng tool của chat: diff thành sửa file, lệnh thành Bash, đọc thành Read;
// VI: còn lại giữ tiêu đề của chính agent.
export function acpTool(call: Json): Pick<Tool, 'name' | 'input'> {
   const raw = obj(call.rawInput);
   const title = str(call.title);
   const content = Array.isArray(call.content) ? (call.content as Json[]) : [];
   const diff = content.find((part) => part.type === 'diff');
   if (diff) {
      const before = diff.oldText;
      return typeof before === 'string' && before
         ? {
              name: 'Edit',
              input: {
                 file_path: str(diff.path),
                 old_string: before,
                 new_string: str(diff.newText),
              },
           }
         : { name: 'Write', input: { file_path: str(diff.path), content: str(diff.newText) } };
   }
   const where = Array.isArray(call.locations) ? str((call.locations as Json[])[0]?.path) : '';
   switch (call.kind) {
      case 'execute': {
         const { command, cwd } = commandOf(raw);
         return { name: 'Bash', input: { command: command || title, cwd } };
      }
      case 'read':
         return {
            name: 'Read',
            input: { file_path: where || str(raw.path ?? raw.file_path) || title },
         };
      case 'search':
         return { name: 'Grep', input: { pattern: str(raw.query ?? raw.pattern) || title, ...(where || raw.path ? { path: where || str(raw.path) } : {}) } };
      case 'fetch':
         return { name: 'WebFetch', input: { url: str(raw.url) || title } };
      default:
         return { name: title || str(call.kind) || 'Tool', input: raw };
   }
}

// What a tool call returned, as text. VI: Kết quả của lời gọi tool, dạng chữ.
function resultOf(call: Json) {
   const content = Array.isArray(call.content) ? (call.content as Json[]) : [];
   const texts = content
      .filter((part) => part.type === 'content')
      .map((part) => str(obj(part.content).text))
      .filter(Boolean);
   const raw = obj(call.rawOutput);
   const output = str(raw.stdout ?? raw.combinedOutput ?? raw.combined_output ?? raw.output);
   return (texts.join('\n') || output).slice(-MOST_RESULT);
}

export const fullAccess = (mode: AcpMode) => mode === 'bypassPermissions';

// The option that allows a request this once, when it asks for permission: one way to allow once, and one to refuse. Anything else,
// several answers to pick from or a plan to approve, is for the person. "Always" is never picked: it would outlive the mode.
// VI: Lựa chọn cho phép yêu cầu đúng lần này, khi nó là xin quyền: có một cách cho phép một lần và một cách từ chối. Mọi thứ khác, như nhiều
// VI: câu trả lời để chọn hay một kế hoạch cần duyệt, là của người dùng. Không bao giờ chọn "luôn cho phép": nó còn hiệu lực sau khi đổi chế độ.
function onceOf(options: Option[], call: Json) {
   const once = options.filter(({ kind }) => kind === 'allow_once');
   if (once.length === 1 && call.kind !== 'switch_mode' && options.some(({ kind }) => kind.startsWith('reject'))) return once[0]!.optionId;
}

// What differs between the agents a chat speaks ACP with (Antigravity here, OpenCode in chat-opencode.ts): how the
// agent starts for a permission mode, its name in messages, the command that signs it in, and the session mode
// that stands for each permission mode. A change of `launchKey` restarts the agent on the same session.
// VI: Những gì khác nhau giữa các agent mà chat nói ACP (Antigravity ở đây, OpenCode trong chat-opencode.ts): cách
// VI: mở agent cho một chế độ quyền, tên trong thông báo, lệnh đăng nhập, và mode phiên ứng với từng chế độ quyền.
// VI: `launchKey` đổi thì mở lại agent trên đúng phiên đó.
// `read` is a chat that is held to reading (read-only.ts), whatever mode it is on. VI: `read` là chat bị giữ ở mức chỉ đọc (read-only.ts), dù đang ở chế độ nào.
export type AcpMode = ChatPermissionMode | 'read';
export type AcpDialect = {
   name: string;
   signIn: string;
   launch: (cwd: string, mode: AcpMode, extra: Record<string, string>, reader?: Reader) => ReturnType<typeof acpCommand>;
   launchKey: (mode: AcpMode) => string;
   modes: Record<AcpMode, string>;
   // What the agent says about the account beside a new session. VI: Những gì agent cho biết về tài khoản kèm phiên mới.
   account?: (reply: Json) => void;
   // Whether Flowie itself allows a request in this mode. VI: Flowie có tự cho phép một yêu cầu trong chế độ này không.
   allows: (mode: AcpMode, call: Json, cwd: string) => boolean;
   // The agent may be unable to open an earlier session again; the chat then brings the conversation itself.
   // VI: Agent có thể không mở lại được phiên cũ; khi đó chat tự mang theo cuộc trò chuyện.
   forgets?: boolean;
};

const ANTIGRAVITY: AcpDialect = {
   name: 'Antigravity',
   signIn: 'agy',
   launch: (cwd, _mode, extra) => agyCommand(['acp', '--add-dir', cwd], extra),
   launchKey: () => '',
   modes: MODE,
   allows: fullAccess,
   // agy names the person's plan beside a new session, e.g. "Google AI Pro". VI: agy ghi gói của người dùng kèm phiên mới.
   account: (reply) => {
      const tier = str(obj(obj(obj(reply._meta).antigravity).tier).name);
      if (tier) noteAccount('antigravity', tier);
   },
};

export class AntigravityEngine implements Engine {
   private child?: ChildProcessWithoutNullStreams;
   get pid() {
      return this.child?.pid;
   }
   private connection?: Connection;
   private starting?: Promise<void>;
   private sessionId?: string;
   private cwd = '';
   private closing = false;
   // Set only by close(), unlike `closing`, which a restart for other rules clears again.
   // VI: Chỉ close() đặt, khác với `closing` mà việc mở lại để đổi luật xoá đi.
   private closed = false;
   private prompting = false;
   // Stop was pressed: what the agent asks before it has heard of it is refused. VI: Đã bấm Stop: điều agent hỏi trước khi biết việc đó bị từ chối.
   private stopped = false;
   // The mode this agent was given. The chat's own may already be meant for the agent it changes to next, so a request needs both to allow it.
   // VI: Chế độ agent này được giao. Chế độ của chat có thể đã dành cho agent sắp chuyển sang, nên một yêu cầu cần cả hai cùng cho phép.
   private mode: ChatPermissionMode = 'default';
   // What the running agent was started for (dialect.launchKey). VI: Agent đang chạy được mở cho cấu hình nào.
   private launchedFor = '';
   // While an old session loads, agy replays it; the chat already shows it. VI: Khi tải phiên cũ, agy phát lại; chat đã có.
   private loading = false;
   private turnStartedAt = 0;
   private turns = 0;
   // The records the current streamed words go into. VI: Bản ghi đang nhận chữ chạy dần.
   private textId?: string;
   private thoughtId?: string;
   private next = 0;
   // ACP chunks carry no ids, so records are named per engine; the journal outlives the counters.
   // VI: Chunk ACP không có id nên bản ghi được đặt tên theo engine; journal sống lâu hơn bộ đếm.
   private readonly run = randomUUID().slice(0, 8);
   // The settings agy last reported or was given, by config id. VI: Thiết lập agy báo hay được đặt gần nhất, theo id.
   private readonly applied = new Map<string, string>();
   private configs = new Set<string>();
   // Whether agy takes images in a prompt. VI: agy có nhận ảnh trong prompt không.
   private takesImages = false;
   private readonly pending = new Map<string, { rpcId: number | string; options: Option[]; call: Json }>();
   // What is known of the running tool calls, since a permission request may only name one (dialect.allows).
   // VI: Những gì biết về các lời gọi tool đang chạy, vì yêu cầu xin quyền có thể chỉ nêu id (dialect.allows).
   private readonly calls = new Map<string, Json>();
   // The config option that holds the effort; OpenCode names it `effort`. VI: Config option giữ effort; OpenCode gọi là `effort`.
   private effortId = 'thought_level';
   // The efforts the current model takes; OpenCode offers them only for some models. VI: Các effort model hiện tại nhận; OpenCode chỉ có cho vài model.
   private efforts = new Set<string>();

   constructor(
      private readonly room: Room,
      private readonly dialect: AcpDialect = ANTIGRAVITY
   ) {}

   private get wanted(): AcpMode {
      return this.room.rules().readOnly ? 'read' : this.room.state.permissionMode;
   }

   async send(text: string, _id: string, attachments: ChatAttachment[] = []) {
      this.stopped = false;
      this.mode = this.room.state.permissionMode;
      // Some permissions are set when the agent starts (OpenCode's rules): a change restarts it, and it resumes the same session.
      // VI: Một số quyền được đặt khi agent khởi động (luật của OpenCode): đổi thì mở lại agent, và nó resume đúng phiên đó.
      if (this.child && this.dialect.launchKey(this.wanted) !== this.launchedFor) this.shutdown();
      await (this.starting ??= this.start().catch((cause: unknown) => {
         this.starting = undefined;
         throw cause;
      }));
      await this.apply();
      const connection = this.connection!;
      this.textId = undefined;
      this.thoughtId = undefined;
      this.turns += 1;
      this.turnStartedAt = Date.now();
      this.prompting = true;
      void connection
         .request(
            'session/prompt',
            {
               sessionId: this.sessionId,
               prompt: [
                  ...(this.takesImages
                     ? attachments.filter(isImage).map((image) => ({ type: 'image', mimeType: image.mime, data: base64Of(image) }))
                     : []),
                  {
                     type: 'text',
                     text: text + filesNote(attachments.filter((one) => !this.takesImages || !isImage(one))),
                  },
               ],
            },
            0
         )
         .then(
            (reply) => this.finish(str(reply.stopReason) || 'end_turn', undefined, acpUse(obj(reply.usage))),
            (error: Error) => {
               if (connection === this.connection) this.finish('error', error.message);
            }
         );
   }

   private async start() {
      const { room } = this;
      const cwd = await room.cwd();
      this.cwd = cwd;
      this.closing = false;
      const mode = this.wanted;
      this.launchedFor = this.dialect.launchKey(mode);
      const { file, args, env, detached } = await this.dialect.launch(cwd, mode, room.env(), room.rules().reader);
      // Closed while starting (a worker stopped, its worktree removed): nothing may start after that.
      // VI: Bị đóng khi đang khởi động (worker bị dừng, worktree bị xoá): sau đó không được khởi động gì nữa.
      if (this.closed) throw new Error('Closed.');
      const child = spawn(file, args, {
         cwd,
         env,
         detached,
         stdio: ['pipe', 'pipe', 'pipe'],
         windowsHide: true,
      });
      ownChild(child);
      this.child = child;
      const connection = new Connection(
         child,
         (method, params) => this.notification(method, params),
         (id, method, params) => this.request(id, method, params),
         true
      );
      this.connection = connection;
      const gone = new Promise<never>((_, reject) => {
         child.once('error', (error) => reject(error));
         child.once('exit', (code) => {
            const error = new Error(
               connection.stderr.trim() || `${this.dialect.name} stopped (exit code ${code}).`
            );
            connection.dropAll(error);
            reject(error);
            if (this.child === child && !this.closing) {
               // Its session went with it. VI: Phiên của nó mất theo.
               if (room.session.forgets) room.session.id = undefined;
               this.child = undefined;
               this.connection = undefined;
               this.starting = undefined;
               room.failed(error);
            }
         });
      });
      gone.catch(() => {});
      const open = async () => {
         const init = await connection.request('initialize', hello());
         const capabilities = obj(init.agentCapabilities);
         this.takesImages = obj(capabilities.promptCapabilities).image === true;
         const sessions = obj(capabilities.sessionCapabilities);
         const { session } = room;
         session.forgets = this.dialect.forgets && capabilities.loadSession !== true && !('resume' in sessions) ? true : undefined;
         const fresh = !(session.started && session.id);
         let reply: Json;
         try {
            if (session.started && session.id) {
               // A saved session is resumed when agy can, or loaded and its replay ignored.
               // VI: Phiên đã lưu được resume nếu agy hỗ trợ, hoặc được load và bỏ qua phần phát lại.
               const params = { sessionId: session.id, cwd, mcpServers: [] };
               if ('resume' in sessions) {
                  reply = await connection.request('session/resume', params);
               } else {
                  this.loading = true;
                  reply = await connection.request('session/load', params).finally(() => {
                     this.loading = false;
                  });
               }
               this.sessionId = session.id;
            } else {
               reply = await connection.request('session/new', { cwd, mcpServers: [] });
               this.sessionId = str(reply.sessionId);
            }
         } catch (cause) {
            // Most often the agent has no login yet. VI: Thường là agent chưa đăng nhập.
            const { name, signIn } = this.dialect;
            throw new Problem(
               `${name} chưa mở được phiên: ${(cause as Error).message}\nNếu chưa đăng nhập, chạy \`${signIn}\` trong terminal để đăng nhập rồi thử lại.`,
               `${name} could not open a session: ${(cause as Error).message}\nIf it is not signed in, run \`${signIn}\` in a terminal to sign in, then try again.`
            );
         }
         this.readSettings(reply, fresh);
         session.id = this.sessionId;
         session.started = true;
         room.save();
         room.publish();
      };
      await Promise.race([open(), gone]);
   }

   // agy lists its models, thinking levels and modes as config options. VI: agy liệt kê model, mức suy nghĩ và mode dạng config option.
   private readSettings(reply: Json, fresh: boolean) {
      this.dialect.account?.(reply);
      const options = Array.isArray(reply.configOptions) ? (reply.configOptions as Json[]) : [];
      if (!options.length) return;
      this.configs = new Set(options.map((option) => str(option.id)));
      const effort = options.find((option) => option.id === 'thought_level' || option.category === 'thought_level');
      this.effortId = str(effort?.id) || 'thought_level';
      this.efforts = new Set(((effort?.options ?? []) as Json[]).map((choice) => str(choice.value)));
      for (const option of options) this.applied.set(str(option.id), str(option.currentValue));
      const models = antigravityModels(options);
      // A resumed session's current model may be one picked in it. VI: Model hiện tại của phiên resume có thể là model đã chọn trong đó.
      if (!fresh && this.room.state.models[0]) models[0] = { ...models[0], label: this.room.state.models[0].label };
      if (models.length > 1) this.room.models(models);
      this.sayRuns();
   }

   // Sends the settings the person picked that agy does not have yet. VI: Gửi thiết lập người dùng chọn mà agy chưa có.
   private async apply() {
      await this.applySettings();
      this.sayRuns();
      // The agent's own mode is what holds it, so nothing is said to it in another. VI: Chính mode của agent giữ nó, nên không nói gì với nó khi đang ở mode khác.
      const mode = this.wanted === 'read' && this.dialect.modes.read;
      if (mode && this.applied.get('mode') !== mode) throw new Problem(`${this.dialect.name} không vào được chế độ chỉ đọc, nên không bắt đầu.`, `${this.dialect.name} did not take its read-only mode, so nothing was started.`);
   }

   private sayRuns() {
      const { state } = this.room;
      const runs = state.model === 'default' ? this.applied.get('model') || undefined : state.runs;
      if (runs === state.runs) return;
      state.runs = runs;
      this.room.publish();
   }

   private async applySettings() {
      const { state } = this.room;
      const wanted: [string, string | undefined][] = [
         ['model', state.model !== 'default' ? state.model : undefined],
         [this.effortId, state.effort],
         ['mode', this.dialect.modes[this.wanted]],
      ];
      for (const [configId, value] of wanted) {
         if (!value || !this.configs.has(configId) || this.applied.get(configId) === value)
            continue;
         if (configId === this.effortId && !this.efforts.has(value)) continue;
         try {
            await this.connection!.request('session/set_config_option', {
               sessionId: this.sessionId,
               configId,
               value,
            });
            this.applied.set(configId, value);
         } catch (cause) {
            this.room.add({
               kind: 'notice',
               id: `n:${Date.now()}:${configId}`,
               text: `${this.dialect.name}: ${(cause as Error).message}`,
               tone: 'info',
            });
         }
      }
   }

   private finish(stopReason: string, error?: string, use?: TokenUse) {
      if (!this.prompting) return;
      this.prompting = false;
      for (const [id, pending] of this.pending) {
         this.room.cancel(id, 'turnEnded');
         this.connection?.reply(pending.rpcId, { outcome: { outcome: 'cancelled' } });
      }
      this.pending.clear();
      this.calls.clear();
      this.textId = undefined;
      this.thoughtId = undefined;
      this.room.ended({
         ms: Date.now() - this.turnStartedAt,
         isError: stopReason !== 'end_turn',
         ...(use ? { use } : {}),
         error:
            stopReason === 'cancelled'
               ? 'Interrupted by the user.'
               : stopReason === 'end_turn'
                 ? undefined
                 : error || `The turn ended: ${stopReason}.`,
      });
   }

   // Streamed words go into the open record of their kind, or a new one after a tool.
   // VI: Chữ chạy dần đi vào bản ghi đang mở cùng loại, hoặc bản ghi mới sau một tool.
   private stream(kind: 'text' | 'thinking', words: string) {
      const { room } = this;
      const key = kind === 'text' ? 'textId' : 'thoughtId';
      const open = this[key] ? room.find(this[key]!) : undefined;
      if (open && open.kind === kind) {
         open.text += words;
         room.changed(open);
         return;
      }
      const id = `g:${this.run}:${this.turns}:${(this.next += 1)}`;
      this[key] = id;
      room.add({ kind, id, text: words });
   }

   private notification(method: string, params: Json) {
      const { room } = this;
      if (method !== 'session/update' || this.loading) return;
      if (params.sessionId !== undefined && params.sessionId !== this.sessionId) return;
      const update = obj(params.update);
      if (room.state.status === 'starting') room.status('working');
      if (/^tool_call/.test(str(update.sessionUpdate))) {
         const id = str(update.toolCallId);
         if (update.status === 'completed' || update.status === 'failed') this.calls.delete(id);
         else this.calls.set(id, { ...this.calls.get(id), ...update });
      }
      switch (update.sessionUpdate) {
         case 'agent_message_chunk':
            this.thoughtId = undefined;
            this.stream('text', str(obj(update.content).text));
            return;
         case 'agent_thought_chunk':
            this.stream('thinking', str(obj(update.content).text));
            return;
         case 'tool_call': {
            this.textId = undefined;
            this.thoughtId = undefined;
            const id = `t:${str(update.toolCallId)}`;
            if (room.find(id)) return this.toolUpdate(update);
            room.add({
               kind: 'tool',
               id,
               ...acpTool(update),
               result: resultOf(update) || undefined,
               done: update.status === 'completed' || update.status === 'failed',
               isError: update.status === 'failed',
            });
            return;
         }
         case 'tool_call_update':
            this.toolUpdate(update);
            return;
         case 'plan': {
            const entries = Array.isArray(update.entries) ? (update.entries as Json[]) : [];
            const input = {
               plan: entries.map((entry) => ({
                  step: str(entry.content),
                  status: entry.status === 'in_progress' ? 'inProgress' : str(entry.status),
               })),
            };
            const id = `plan:${this.run}:${this.turns}`;
            const record = room.find(id);
            if (record?.kind === 'tool') {
               record.input = input;
               room.changed(record);
            } else {
               room.add({ kind: 'tool', id, name: 'UpdatePlan', input, done: true });
            }
            return;
         }
         case 'available_commands_update': {
            const commands = Array.isArray(update.availableCommands)
               ? (update.availableCommands as Json[]).map((command) => str(command.name))
               : [];
            room.state.commands = commands.filter(Boolean);
            room.publish();
            return;
         }
         case 'current_mode_update':
            this.applied.set('mode', str(update.currentModeId));
            return;
         case 'config_option_update':
            this.readSettings(update, false);
            return;
         default:
            return;
      }
   }

   private toolUpdate(update: Json) {
      const record = this.room.find(`t:${str(update.toolCallId)}`);
      if (record?.kind !== 'tool') return;
      if (update.rawInput !== undefined || update.content !== undefined || update.title) {
         const mapped = acpTool({
            kind: record.name === 'Bash' ? 'execute' : undefined,
            ...update,
         });
         if (mapped.name !== 'Tool' && Object.keys(mapped.input).length) {
            record.name = mapped.name;
            record.input = mapped.input;
         }
      }
      const result = resultOf(update);
      if (result) record.result = result;
      if (update.status === 'completed' || update.status === 'failed') {
         record.done = true;
         record.isError = update.status === 'failed';
         // ACP gives the words of an edit and not where they are. VI: ACP cho biết chữ của lần sửa, không cho biết nó nằm ở đâu.
         if (!record.isError && record.name === 'Edit') {
            void editPatch(this.cwd, record.input).then((patch) => {
               if (!patch) return;
               record.patch = patch;
               this.room.changed(record);
            });
         }
      }
      this.room.changed(record);
   }

   // agy asks before a tool runs; the person picks one of its options. VI: agy hỏi trước khi chạy tool.
   private request(rpcId: number | string, method: string, params: Json) {
      const { room } = this;
      if (method !== 'session/request_permission') {
         this.connection?.refuse(rpcId, `Flowie does not support ${method}.`);
         return;
      }
      if (this.stopped) return void this.connection?.reply(rpcId, { outcome: { outcome: 'cancelled' } });
      const call = obj(params.toolCall);
      const known = room.find(`t:${str(call.toolCallId)}`);
      const tool =
         known?.kind === 'tool' && !call.rawInput && !call.content
            ? { name: known.name, input: known.input }
            : acpTool(call);
      const id = `a:${rpcId}`;
      const options = (Array.isArray(params.options) ? (params.options as Json[]) : []).map(
         (option) => ({ optionId: str(option.optionId), kind: str(option.kind) })
      );
      const whole = { ...this.calls.get(str(call.toolCallId)), ...call };
      const once = onceOf(options, whole);
      if (once && [this.mode, this.wanted].every((mode) => this.dialect.allows(mode, whole, this.cwd))) {
         this.connection?.reply(rpcId, { outcome: { outcome: 'selected', optionId: once } });
         return;
      }
      this.pending.set(id, { rpcId, options, call: whole });
      room.add({
         kind: 'approval',
         id,
         toolName: tool.name,
         input: tool.input,
         title: str(call.title) || undefined,
         state: 'pending',
      });
      room.status('waiting');
   }

   answer(approvalId: string, answer: ChatAnswer) {
      const { room } = this;
      const pending = this.pending.get(approvalId);
      if (!pending) {
         throw new Problem('Yêu cầu này đã hết hiệu lực.', 'This request is no longer open.');
      }
      this.pending.delete(approvalId);
      const note = answer.message?.trim().slice(0, 4000) || undefined;
      const allowed = answer.decision !== 'deny';
      const wanted =
         answer.decision === 'allow-session'
            ? ['allow_always', 'allow_once']
            : answer.decision === 'allow'
              ? ['allow_once', 'allow_always']
              : ['reject_once', 'reject_always'];
      const option = wanted
         .map((kind) => pending.options.find((one) => one.kind === kind))
         .find(Boolean);
      this.connection?.reply(
         pending.rpcId,
         option
            ? { outcome: { outcome: 'selected', optionId: option.optionId } }
            : { outcome: { outcome: 'cancelled' } }
      );
      room.settle(approvalId, allowed ? 'allowed' : 'denied', note);
      // The words sent with a refusal follow as the next message. VI: Lời kèm khi từ chối được gửi thành tin kế tiếp.
      if (!allowed && note) room.state.queued.unshift({ id: `n:${Date.now()}`, text: note });
      room.status('working');
   }

   async stop() {
      this.stopped = true;
      for (const [id, pending] of this.pending) {
         this.room.cancel(id, 'aborted');
         this.connection?.reply(pending.rpcId, { outcome: { outcome: 'cancelled' } });
      }
      this.pending.clear();
      if (this.sessionId) this.connection?.notify('session/cancel', { sessionId: this.sessionId });
   }

   // Model, thinking level and mode are sent before the next prompt. Full access counts at once, for what already waits too.
   // VI: Model, mức suy nghĩ và mode được gửi trước prompt kế tiếp. Full access có tác dụng ngay, cả với yêu cầu đang chờ.
   async configure({ permissionMode }: ChatChange) {
      this.mode = permissionMode ?? this.mode;
      if (permissionMode && this.wanted !== 'read' && fullAccess(permissionMode)) {
         for (const [id, { options, call }] of this.pending) if (onceOf(options, call)) this.answer(id, { decision: 'allow' });
         if (this.pending.size) this.room.status('waiting');
      }
      if (this.connection && !this.prompting) await this.apply().catch(() => {});
   }

   private shutdown() {
      this.closing = true;
      const child = this.child;
      this.child = undefined;
      this.starting = undefined;
      this.connection?.dropAll(new Error('Closed.'));
      this.connection = undefined;
      this.applied.clear();
      if (child) stopTree(child);
   }

   close() {
      this.closed = true;
      this.pending.clear();
      this.prompting = false;
      this.shutdown();
   }
}
