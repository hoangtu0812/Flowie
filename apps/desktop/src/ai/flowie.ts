// Flowie's server, asked by the app itself through the same MCP endpoint agents use (DTD-2132): one POST with a JSON-RPC
// `tools/call` and the connection's token. Nothing here runs until the person has saved an address and a token. Free of
// Electron, so tests drive it with a `fetch` of their own.
// VI: Server Flowie, do chính app hỏi qua endpoint MCP mà agent vẫn dùng (DTD-2132): một POST mang JSON-RPC `tools/call` và
// VI: token của kết nối. Không gì ở đây chạy trước khi người dùng lưu địa chỉ và token. Không dính Electron, để test chạy nó
// VI: với `fetch` riêng.
import { Problem } from './git';

// `address`: something answers, but not Flowie. `offline`: nothing answers. `server`: Flowie is failing. `token`: wrong, ended or
// taken back. `scope`: the token may not read this. `old`: the server lacks a tool the app needs. `busy`: asked too often. `write`: the
// token may only read. `role`: the person may not change this. `changed`: somebody else changed it first.
// VI: `address`: có trả lời nhưng không phải Flowie. `offline`: không gì trả lời. `server`: Flowie đang lỗi. `token`: sai, hết hạn
// VI: hoặc đã thu hồi. `scope`: token không được đọc mục này. `old`: server thiếu tool app cần. `busy`: hỏi quá dày. `write`: token chỉ
// VI: được đọc. `role`: người dùng không được sửa mục này. `changed`: người khác đã sửa trước.
export type FlowieTrouble = 'address' | 'offline' | 'server' | 'token' | 'scope' | 'old' | 'busy' | 'write' | 'role' | 'changed';

const WORDS: Record<FlowieTrouble, [vi: string, en: string]> = {
   address: ['Địa chỉ này trả lời nhưng không phải Flowie. Kiểm tra phần sau tên miền, ví dụ /flowie.', 'This address answers, but it is not Flowie. Check the part after the host name, such as /flowie.'],
   offline: ['Không tới được server. Kiểm tra mạng hoặc VPN rồi thử lại.', 'The server cannot be reached. Check the network or the VPN, then try again.'],
   server: ['Server Flowie đang gặp lỗi. Thử lại sau ít phút.', 'The Flowie server has a problem. Try again in a few minutes.'],
   token: ['Token sai hoặc đã hết hạn. Tạo token mới trên web rồi dán lại.', 'The token is wrong or has expired. Create a new one on the web and paste it here.'],
   scope: ['Token chưa có quyền đọc task. Tạo kết nối có quyền đọc dự án và task.', 'The token may not read tasks. Create a connection that can read projects and tasks.'],
   old: ['Server chưa có phần Desktop cần. Nhờ người quản trị cập nhật Flowie.', 'The server lacks a part Desktop needs. Ask your administrator to update Flowie.'],
   write: ['Token đang dùng chưa có quyền làm việc này. Tạo kết nối có quyền tạo và sửa task, đổi trạng thái và viết bình luận, rồi dán token mới.', 'The token in use may not do this. Create a connection that can create and edit tasks, change their status and write comments, then paste its token.'],
   role: ['Flowie không cho tài khoản này ghi. Nhờ người quản trị kiểm tra quyền của bạn.', 'Flowie does not let this account write. Ask your administrator to check your role.'],
   changed: ['Task vừa được sửa ở nơi khác nên chưa đổi gì. Task đã được đọc lại: xem rồi thử lại.', 'The task was just changed elsewhere, so nothing was changed here. It has been read again: look, then try again.'],
   busy: ['Flowie đang giới hạn số lần đọc. Chờ một phút rồi thử lại.', 'Flowie is limiting how often it is read. Wait a minute, then try again.'],
};

export class FlowieProblem extends Problem {
   constructor(readonly kind: FlowieTrouble) {
      super(...WORDS[kind]);
   }
}

const HERE = ['localhost', '127.0.0.1', '[::1]'];

// The address as it is kept: the path of a server under one (`/flowie`) stays, the last slash goes. A token is sent there, so
// plain HTTP is for this computer only, and an address that carries a sign-in or a query is refused.
// VI: Địa chỉ như khi được lưu: giữ đường dẫn của server nằm dưới một đường dẫn (`/flowie`), bỏ dấu gạch chéo cuối. Token được gửi
// VI: tới đó nên HTTP thường chỉ dành cho máy này, và địa chỉ có kèm đăng nhập hay query thì bị từ chối.
export function flowieAddress(typed: string) {
   const text = typed.trim();
   const url = URL.canParse(text) ? new URL(text) : undefined;
   if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Problem('Địa chỉ chưa đúng. Ví dụ: https://ten-mien/flowie', 'This address is not valid. For example: https://host/flowie');
   }
   if (url.protocol === 'http:' && !HERE.includes(url.hostname)) {
      throw new Problem('Chỉ nhận địa chỉ HTTPS. HTTP chỉ dùng được với máy này.', 'Only HTTPS addresses are accepted. HTTP works for this computer only.');
   }
   return url.href.replace(/\/+$/, '');
}

// How long an answer may take. VI: Một câu trả lời được phép mất bao lâu.
const PATIENCE = 20_000;

type Ask = (url: string, init: RequestInit) => Promise<Response>;
type ToolAnswer = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text?: string }[] };

export class FlowieServer {
   private asked = 0;

   constructor(
      private readonly ask: Ask,
      readonly address: string,
      private readonly token: string
   ) {}

   // Changes something. `key` names this one change: sent again with the same key after a lost answer, the server does it once.
   // VI: Thay đổi dữ liệu. `key` là tên của đúng thay đổi này: gửi lại với cùng key sau khi mất câu trả lời thì server chỉ làm một lần.
   async write<T>(tool: string, key: string, args: Record<string, unknown>) {
      return (await this.call<{ data: T }>(tool, { ...args, idempotencyKey: key }, true)).data;
   }

   // Calls one tool. A failure is a FlowieProblem when its cause is known, else what the server said.
   // VI: Gọi một tool. Lỗi là FlowieProblem khi biết nguyên nhân, không thì là lời của server.
   async call<T>(tool: string, args: Record<string, unknown> = {}, writes = false): Promise<T> {
      const answer = await this.ask(`${this.address}/mcp/`, {
         method: 'POST',
         headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${this.token}` },
         body: JSON.stringify({ jsonrpc: '2.0', id: (this.asked += 1), method: 'tools/call', params: { name: tool, arguments: args } }),
         // The token goes to this address and nowhere a redirect leads. VI: Token chỉ tới địa chỉ này, không theo redirect đi nơi khác.
         redirect: 'error',
         credentials: 'omit',
         signal: AbortSignal.timeout(PATIENCE),
      }).catch((cause: unknown) => {
         throw new FlowieProblem(/redirect/i.test(String(cause)) ? 'address' : 'offline');
      });
      if (answer.status === 401) throw new FlowieProblem('token');
      if (answer.status === 429) throw new FlowieProblem('busy');
      if (answer.status >= 500) throw new FlowieProblem('server');
      const said = (await answer.json().catch((cause: unknown) => {
         throw new FlowieProblem(cause instanceof SyntaxError ? 'address' : 'offline');
      })) as { jsonrpc?: string; result?: ToolAnswer; error?: { code?: number; message?: string } } | null;
      if (said?.jsonrpc !== '2.0') throw new FlowieProblem('address');
      if (said.error) throw said.error.code === -32601 ? new FlowieProblem('old') : new Error(said.error.message ?? 'Flowie');
      const { isError, structuredContent, content } = said.result ?? {};
      const value = structuredContent ?? parsed(content?.[0]?.text);
      if (!value) throw new FlowieProblem('address');
      if (isError) {
         const { statusCode, message } = value as { statusCode?: number; message?: string };
         if (statusCode === 401) throw new FlowieProblem('token');
         if (statusCode === 403) throw new FlowieProblem(!writes ? 'scope' : /scope/.test(message ?? '') ? 'write' : 'role');
         if (statusCode === 409 && writes) throw new FlowieProblem('changed');
         if (statusCode === 429) throw new FlowieProblem('busy');
         if (statusCode === 404 && message === 'Tool not found.') throw new FlowieProblem('old');
         if (statusCode && statusCode >= 500) throw new FlowieProblem('server');
         throw new Error(message ?? 'Flowie');
      }
      return value as T;
   }

   // Every page of a list. VI: Mọi trang của một danh sách.
   async all<T>(tool: string, args: Record<string, unknown> = {}): Promise<T[]> {
      const items: T[] = [];
      let cursor: string | null | undefined;
      do {
         const page: { items: T[]; nextCursor?: string | null } = await this.call(tool, { ...args, limit: 100, ...(cursor ? { cursor } : {}) });
         items.push(...page.items);
         cursor = page.nextCursor;
      } while (cursor);
      return items;
   }
}

function parsed(text = '') {
   try {
      const value = JSON.parse(text) as unknown;
      return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
   } catch {
      return undefined;
   }
}

// One repository by any of its addresses: HTTPS or SSH, with or without a sign-in and `.git`, and the three forms of Azure
// DevOps. Undefined for what is no remote address, such as a folder.
// VI: Một repository theo bất kỳ địa chỉ nào của nó: HTTPS hay SSH, có hay không có đăng nhập và `.git`, và ba dạng của Azure
// VI: DevOps. Undefined cho thứ không phải địa chỉ remote, như một thư mục.
export function repositoryKey(address: string) {
   const text = address.trim();
   const short = /^(?:[^@/\s]+@)?([\w.-]{2,}):(?!\/\/|\\)(.+)$/.exec(text);
   const url = !short && URL.canParse(text) ? new URL(text) : undefined;
   if (!short && (!url || !/^(https?|ssh|git):$/.test(url.protocol))) return undefined;
   let [host, path] = short ? [short[1], short[2]] : [url!.hostname, url!.pathname];
   try {
      path = decodeURIComponent(path);
   } catch {
      // Kept as written. VI: Giữ nguyên như đã viết.
   }
   host = host.toLowerCase();
   path = path.toLowerCase().replace(/^\/+|\/+$/g, '').replace(/\.git$/, '');
   const old = /^([\w-]+)\.visualstudio\.com$/.exec(host);
   if (old) [host, path] = ['dev.azure.com', `${old[1]}/${path.replace(/^defaultcollection\//, '')}`];
   if (host === 'ssh.dev.azure.com') [host, path] = ['dev.azure.com', path.replace(/^v3\//, '')];
   if (host === 'dev.azure.com') path = path.replace('/_git/', '/');
   return path ? `${host}/${path}` : undefined;
}
