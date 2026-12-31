// The phone side of the session daemon: a
// WebSocket server on port 6780 that is open only while the person has mobile turned on. A phone pairs
// once with a QR code and its own key; after that every frame is end-to-end encrypted (protocol.ts).
// A paired phone may do what the app does with chats and terminals, including typing into a terminal,
// as the person chose; every call is written to mobile-audit.log, and a device can be revoked at once.
// VI: Phía điện thoại của daemon phiên: máy chủ WebSocket cổng 6780 chỉ mở khi
// VI: người dùng bật mobile. Điện thoại ghép đôi một lần bằng mã QR và khoá riêng của nó; sau đó mọi khung tin
// VI: được mã hoá đầu cuối (protocol.ts). Điện thoại đã ghép đôi làm được những gì app làm với chat và terminal,
// VI: kể cả gõ vào terminal, theo lựa chọn của người dùng; mọi lời gọi được ghi vào mobile-audit.log, và thiết bị
// VI: có thể bị thu hồi ngay.
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, readFileSync } from 'node:fs';
import { homedir, hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Answering } from '../ai/flow-runs';
import { Problem } from '../ai/git';
import { writeWhole } from '../ai/whole-file';
import { PageAccess, pagePort } from './page';
import {
   Channel,
   deriveKeys,
   encodeOffer,
   fromBase64,
   isTailscale,
   MOST_ADDRESSES,
   MOST_FRAME,
   newKeyPair,
   PAIRING_LIFETIME,
   PROTOCOL_VERSION,
   type PhonePages,
   randomBytes,
   toBase64,
} from './protocol';

// Not 6768: the phone server of another agent app takes it, and both may run on one computer.
// VI: Không dùng 6768: server điện thoại của một app agent khác chiếm cổng đó, và hai app có thể cùng chạy trên một máy.
const USUAL_PORT = 6780;
export const MOBILE_PORT = Number(process.env.FLOWIE_MOBILE_PORT) || USUAL_PORT;
// A handshake that is not done by then is cut. VI: Bắt tay chưa xong sau chừng này thì bị cắt.
const HANDSHAKE_TIME = 10_000;
// The port listens on every network, so handshakes are limited: so many a minute from one address,
// and so many unfinished at once. VI: Cổng nghe trên mọi mạng nên số lần bắt tay bị giới hạn: chừng này mỗi phút
// VI: từ một địa chỉ, và chừng này lượt chưa xong cùng lúc.
const TRIES_A_MINUTE = Number(process.env.FLOWIE_MOBILE_TRIES) || 20;
const MOST_UNFINISHED = 50;
// Above this much unsent, a terminal's output or a chat's records wait for the phone to catch up; below
// the lower mark the phone is told to read them again. VI: Khi chưa gửi quá mức này, output terminal hay bản ghi chat
// VI: được bỏ qua chờ điện thoại theo kịp; dưới mức thấp, điện thoại được báo đọc lại.
const HIGH_WATER = 2 * 1024 * 1024;
const LOW_WATER = 256 * 1024;
const TAIL_MS = 1500;
// How often a phone that holds a terminal's size is asked whether it is still there: one that lost its network never says goodbye.
// VI: Bao lâu thì hỏi một lần xem điện thoại đang giữ cỡ terminal còn đó không: máy mất mạng không bao giờ chào tạm biệt.
const PING_MS = Number(process.env.FLOWIE_MOBILE_PING_MS) || 10_000;

// A frame is the sealed message in base64, a third larger than the message. A phone drops the connection on a frame over
// MOST_FRAME, then asks for the same again, so an answer never gets that large. A long chat is sent with its newest records.
// VI: Khung là tin đã niêm viết bằng base64, lớn hơn tin một phần ba. Điện thoại cắt kết nối khi khung vượt MOST_FRAME rồi
// VI: hỏi lại đúng câu đó, nên câu trả lời không bao giờ được lớn tới vậy. Chat dài thì gửi các bản ghi mới nhất.
const MOST_ANSWER = (MOST_FRAME / 4) * 3 - 64 * 1024;
const MOST_RECORDS = 3 * 1024 * 1024;
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? '');
export function newest<T>(records: T[], room = MOST_RECORDS) {
   let from = records.length;
   while (from > 0 && (room -= bytes(records[from - 1]) + 1) >= 0) from -= 1;
   return records.slice(from);
}

export type Device = { id: string; name: string; key: string; pairedAt: number; lastSeen?: number };
// `sealed` is the desktop's private key sealed with safeStorage; `secret` is the plain key an older version
// wrote. VI: `sealed` là khoá riêng của desktop đã niêm bằng safeStorage; `secret` là khoá dạng rõ do bản cũ ghi.
// `noPush`: phones may not push or merge; `noDeploy`: nor approve a deploy. VI: `noPush`: điện thoại không được push hay merge; `noDeploy`: không được duyệt deploy.
// `noPages`: they may see no web page of this computer. VI: `noPages`: không được xem trang web nào của máy này.
type Saved = { enabled: boolean; noPush?: boolean; noDeploy?: boolean; noPages?: boolean; mayStop?: boolean; secret?: string; sealed?: string; public: string; devices: Device[] };
// What a phone looks at: only those terminals and chats send it their stream. A phone that never said
// (an older app) gets everything, as before. VI: Điện thoại đang xem gì: chỉ các terminal và chat đó gửi luồng dữ liệu
// VI: cho nó. Điện thoại chưa từng báo (app cũ) nhận tất cả, như trước.
type Session = {
   socket: WebSocket;
   channel: Channel;
   device: Device;
   watch?: Set<string>;
   // The terminals whose last lines it shows on its first screen, with the lines it has. VI: Các terminal mà màn đầu tiên của nó hiện các dòng cuối, kèm các dòng nó đã có.
   tails: Map<string, string>;
   dropped: Set<string>;
   // The terminals it shows at its own size, and whether it still owes the answer to a ping. VI: Các terminal nó đang hiện ở cỡ của mình, và nó còn nợ câu trả lời cho lần ping hay không.
   id: string;
   fitted: Set<string>;
   pinged: boolean;
};
// Seals the private key with the system's keychain (Electron's safeStorage in the daemon). Both reject when the
// person does not allow it; `open` gives undefined for a key that can never be opened again.
// VI: Niêm khoá riêng bằng kho khoá của hệ thống (safeStorage của Electron trong daemon). Cả hai báo lỗi khi người dùng
// VI: không cho phép; `open` trả undefined khi khoá không bao giờ mở lại được nữa.
export type KeySeal = { seal(text: string): Promise<string>; open(sealed: string): Promise<string | undefined> };

// The methods a phone may call: the app's own for chats and terminals, plus the phone's own (mobile.*: overview,
// usage, agent sessions with reading and continuing one, bringing a tab to the front, files of an open worktree, a worktree's changes with staging and committing, its commits, opening, closing and renaming a tab, and making, changing, running or deleting an automation,
// each narrowed in phone.ts). Every call is in the audit log.
// VI: Các method điện thoại được gọi: chính các method của app cho chat và terminal, cộng các method riêng của điện
// VI: thoại (mobile.*: tổng quan, usage, phiên agent cùng việc đọc và làm tiếp một phiên, đưa một tab lên trước, file của worktree đang mở, thay đổi của worktree cùng stage và commit, các commit của nó, mở, đóng và đổi tên tab, và tạo, sửa, chạy hoặc xoá
// VI: automation, mỗi cái được thu hẹp trong phone.ts). Mọi lời gọi đều có trong nhật ký audit.
const ALLOWED = new Set([
   'mobile.overview',
   'mobile.home',
   'mobile.activity',
   'mobile.watch',
   'mobile.usage',
   'mobile.theme',
   'mobile.sessions',
   'mobile.session',
   'mobile.continue',
   'mobile.front',
   'mobile.files',
   'mobile.folder',
   'mobile.readFile',
   'mobile.search',
   'mobile.tasks',
   'mobile.task',
   'mobile.tellWorker',
   'mobile.stopWorker',
   'mobile.startWorker',
   'mobile.changes',
   'mobile.diff',
   'mobile.stage',
   'mobile.commit',
   'mobile.commits',
   'mobile.commitDetails',
   'mobile.commitDiff',
   'mobile.push',
   'mobile.pull',
   'mobile.writeCommit',
   'mobile.branches',
   'mobile.newWorktree',
   'mobile.moveLook',
   'mobile.pr',
   'mobile.prLog',
   'mobile.prNotes',
   'mobile.rerunChecks',
   'mobile.mergeWays',
   'mobile.mergePr',
   'mobile.runs',
   'mobile.runSteps',
   'mobile.runLog',
   'mobile.processes',
   'mobile.stopProcess',
   'mobile.openOptions',
   'mobile.openTab',
   'mobile.closeTab',
   'mobile.renameTab',
   'mobile.createAutomation',
   'mobile.setAutomation',
   'mobile.automation',
   'mobile.changeAutomation',
   'mobile.runAutomation',
   'mobile.removeAutomation',
   'chat.open',
   'chat.message',
   'chat.attach',
   'chat.attachment',
   'chat.unqueue',
   'chat.answer',
   'chat.stop',
   'chat.configure',
   'chat.move',
   'chat.moveCancel',
   'chat.moveUndo',
   'chat.moveRetry',
   'pty.attach',
   'pty.history',
   'pty.write',
   'mobile.fitTerminal',
   'mobile.answerFlow',
   'mobile.flows',
   'mobile.startFlow',
   'mobile.flowModels',
   'mobile.saveFlows',
   'mobile.buildFlow',
   'mobile.stopFlowBuild',
   'mobile.pages',
   'mobile.allowPage',
   'mobile.forbidPage',
]);
const PAGES = new Set(['mobile.pages', 'mobile.allowPage', 'mobile.forbidPage']);

// Refused here, before anything else hears of them, while phones may not push. VI: Bị từ chối ngay ở đây, trước khi phần nào khác nghe thấy, khi điện thoại không được push.
const PUSHING = new Set(['mobile.push', 'mobile.mergePr']);
// Calls whose id stands for exactly this answer or task: with other words it is refused, not taken for the first. A message sent again may
// name its images anew. VI: Các lệnh mà id chỉ ứng với đúng câu trả lời hay task đó: nội dung khác thì bị từ chối, không bị coi là lệnh đầu. Tin nhắn
// VI: gửi lại thì có thể mang id ảnh mới.
const BOUND = new Set(['mobile.answerFlow', 'mobile.startFlow', 'mobile.saveFlows', 'mobile.buildFlow']);
// How these ended is written down too. VI: Kết quả của những lời gọi này cũng được ghi lại.
const SETTLED = new Set(['chat.move', 'chat.moveUndo', 'mobile.push', 'mobile.pull', 'mobile.newWorktree', 'mobile.stopWorker', 'mobile.startWorker', 'mobile.rerunChecks', 'mobile.mergePr', 'mobile.stopProcess', 'mobile.answerFlow', 'mobile.startFlow', 'mobile.saveFlows', 'mobile.buildFlow']);

// Why these were refused may name a step or a flow in the person's own words, so the log says only that they were. VI: Lý do từ chối các lời gọi này có thể nêu tên bước
// VI: hay quy trình do người dùng gõ, nên nhật ký chỉ ghi là không thành công.
const UNSAID = new Set(['mobile.saveFlows', 'mobile.buildFlow']);

// How a call is written to the audit log: what a person typed, and an image's data, only by its length, and the answers to an
// agent's questions only by their number, so the log never holds private words or a secret an agent asked for. TYPED says which
// argument that is, WORDS which fields of an object; other text, such as an id or a path, is cut to 200 letters. A method that
// takes typed words must be added here.
// VI: Cách lời gọi được ghi vào nhật ký audit: những gì người dùng gõ, và dữ liệu ảnh, chỉ ghi độ dài, còn câu trả lời cho câu hỏi
// VI: của agent chỉ ghi số lượng, để nhật ký không bao giờ chứa lời riêng tư hay thông tin bí mật mà agent hỏi. TYPED cho biết đó là
// VI: đối số nào, WORDS là những trường nào của object; chữ khác, như id hay đường dẫn, cắt còn 200 ký tự. Method nhận chữ người dùng
// VI: gõ thì phải thêm vào đây.
const TYPED: Record<string, number> = { 'pty.write': 1, 'chat.message': 1, 'mobile.sessions': 0, 'mobile.files': 1, 'mobile.search': 1, 'mobile.commit': 1, 'mobile.tellWorker': 2, 'mobile.startWorker': 1, 'mobile.renameTab': 2 };
const WORDS = new Set(['prompt', 'name', 'message', 'answer', 'title']);
const lengthOf = (value: unknown) => (value == null || typeof value === 'string' ? `${value?.length ?? 0} chars` : 'not text');
// What went wrong, in words that may leave this computer: of each full path only its last name stays, and the home folder, whose name is
// the person's, is `~`. Addresses and paths inside a project stay as they are.
// VI: Lỗi bằng những lời được phép rời máy này: mỗi đường dẫn đầy đủ chỉ còn tên cuối cùng, và thư mục nhà, vốn mang tên người dùng, thành
// VI: `~`. Địa chỉ web và đường dẫn bên trong dự án giữ nguyên.
const HOME = new RegExp(`${homedir().split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+')}(?![\\p{L}\\p{N}_-])`, 'giu');
const FOLDERS = /(?:(?<![A-Za-z\d])[A-Za-z]:[\\/]+|(?<![\w\\.])\\\\(?=\w)|~[\\/]+|(?<![\w/.~\\-])\/(?=[^\\/\s:'"`]+\/))(?:[^\\/\n:'"`]+[\\/]+)*/g;
export const unplaced = (text: string) => text.replace(HOME, '~').replace(FOLDERS, '');
// A call nested deeper than any real one is cut there, so writing it down never fails. VI: Lời gọi lồng sâu hơn mọi lời gọi thật thì bị cắt ở đó, để việc ghi lại không bao giờ hỏng.
const DEEPEST = 8;
export function audited(arg: unknown, depth = 0): unknown {
   if (depth > DEEPEST) return '…';
   if (typeof arg === 'string') return arg.slice(0, 200);
   if (Array.isArray(arg)) return arg.map((one) => audited(one, depth + 1));
   if (!arg || typeof arg !== 'object') return arg;
   return Object.fromEntries(
      Object.entries(arg).map(([key, value]) => [
         key,
         WORDS.has(key) ? lengthOf(value) : key === 'answers' ? `${Object.keys(value ?? {}).length} answers` : audited(value, depth + 1),
      ])
   );
}
export const logged = (method: string, args: unknown[]) => {
   if (method === 'chat.attach') return [args[0], lengthOf(args[3])];
   // Of a page only its port is written down, so an address sent by mistake is not. VI: Về một trang chỉ ghi số cổng, nên địa chỉ gửi nhầm không bị ghi lại.
   if (PAGES.has(method)) return method === 'mobile.pages' ? [] : [pagePort(args[0]) ?? 'not a port'];
   if (method === 'pty.attach') return [args[0], lengthOf(args[2])];
   // The steps of a flow hold the person's words all through: how many flows, and which agent is asked, is what the log says.
   // VI: Các bước của một quy trình chỗ nào cũng có chữ của người dùng: nhật ký chỉ ghi bao nhiêu quy trình, và nhờ agent nào.
   if (method === 'mobile.saveFlows') return [audited(args[0]), `${Array.isArray(args[1]) ? args[1].length : 0} flows`, audited(args[2])];
   if (method === 'mobile.buildFlow') {
      const { agent, guides, words } = (args[2] ?? {}) as { agent?: unknown; guides?: unknown; words?: unknown };
      return [audited(args[0]), audited(args[1]), { agent: audited(agent), guides: guides === true, words: lengthOf(words) }];
   }
   return args.map((arg, at) => (at === TYPED[method] ? lengthOf(arg) : audited(arg)));
};

export type MobileHost = {
   // `by` is the phone that calls. VI: `by` là điện thoại đang gọi.
   call(method: string, args: unknown[], by: Answering): Promise<unknown>;
   // A phone not known before was paired. VI: Một điện thoại chưa từng biết vừa được ghép.
   paired?(name: string): void;
   tail?(ptyId: string): string[];
   // Shows a terminal at the phone's size; with no size the phone gives it back. VI: Hiện terminal ở cỡ của điện thoại; không có cỡ là điện thoại trả lại.
   fit?(ptyId: string, by: { id: string; name: string }, size?: { cols: unknown; rows: unknown }): boolean;
   // The ports Flowie listens on besides the phones' own. VI: Các cổng Flowie đang nghe, ngoài cổng dành cho điện thoại.
   ownPorts?(): number[];
};

// The addresses a phone can reach: Tailscale first, then the local network, and last a network inside this computer (Hyper-V, WSL), known by
// the hardware addresses only Hyper-V gives out. That one is not left out: in a virtual machine it is the only one there is. 169.254.x is what a
// card gives itself without a network. VI: Các địa chỉ điện thoại tới được: Tailscale trước, rồi mạng nội bộ, cuối cùng là mạng nằm trong máy này
// VI: (Hyper-V, WSL), nhận ra nhờ dải địa chỉ phần cứng chỉ Hyper-V cấp. Không bỏ hẳn loại đó: trong máy ảo, đó là địa chỉ duy nhất. 169.254.x là địa
// VI: chỉ card tự đặt khi không có mạng.
export function endpoints(port = MOBILE_PORT) {
   const found: { address: string; tailscale: boolean; virtual: boolean }[] = [];
   for (const list of Object.values(networkInterfaces())) {
      for (const one of list ?? []) {
         if (one.family !== 'IPv4' || one.internal || one.address.startsWith('169.254.')) continue;
         found.push({ address: one.address, tailscale: isTailscale(one.address), virtual: one.mac.toLowerCase().startsWith('00:15:5d') });
      }
   }
   return found
      .sort((x, y) => Number(x.virtual) - Number(y.virtual) || Number(y.tailscale) - Number(x.tailscale))
      .map(({ address, ...kind }) => ({ url: `ws://${address}:${port}`, ...kind }));
}

export class MobileServer {
   private saved: Saved;
   private server?: WebSocketServer;
   private listening: Promise<void> = Promise.resolve();
   private failure?: string;
   private readonly sessions = new Set<Session>();
   private readonly tickets = new Map<string, number>();
   private readonly tries = new Map<string, number[]>();
   private readonly refusals = new Map<string, number>();
   private unfinished = 0;
   private secret = '';
   private unlocking?: Promise<void>;
   private paused?: Problem;
   private readonly pages = new PageAccess(() => [USUAL_PORT, MOBILE_PORT, ...(this.host.ownPorts?.() ?? [])]);
   // The keychain has not answered yet. VI: Kho khoá chưa trả lời.
   asking = false;
   // The newest calls that must not be done twice, by phone and id (`doOnce`). VI: Các lệnh gần nhất không được làm hai lần, theo điện thoại và id (`doOnce`).
   private readonly done = new Map<string, { said?: string; work: Promise<unknown> }>();

   constructor(
      private readonly home: string,
      private readonly host: MobileHost,
      private readonly keys: KeySeal
   ) {
      this.saved = { enabled: false, public: '', devices: [] };
      try {
         this.saved = { ...this.saved, ...(JSON.parse(readFileSync(join(home, 'mobile.json'), 'utf8')) as Saved) };
      } catch {
         // Never turned on, or not readable. VI: Chưa từng bật, hoặc không đọc được.
      }
      // The keychain is asked only for a phone's sake, and never waited for: the daemon goes on meanwhile. A key kept
      // plain by an older version is sealed now.
      // VI: Chỉ hỏi kho khoá khi có điện thoại cần, và không bao giờ đứng chờ: daemon vẫn chạy tiếp. Khoá do bản cũ giữ dạng
      // VI: rõ được niêm ngay.
      if (this.saved.enabled || this.saved.secret) {
         void this.unlock().then(() => this.saved.enabled && this.open(), () => {});
      }
   }

   private unlock() {
      if (this.unlocking) return this.unlocking;
      this.asking = true;
      this.unlocking = this.readSecret().finally(() => (this.asking = false)).then(
         () => void (this.paused = undefined),
         (cause: unknown) => {
            this.unlocking = undefined;
            this.paused = new Problem(
               'Hệ thống chưa cho Flowie dùng khoá của mình (Flowie Safe Storage) nên kết nối điện thoại đang tạm ngắt. Các điện thoại đã ghép vẫn còn. Thoát Flowie, chọn dừng hết, rồi mở lại và chọn cho phép.',
               'The system did not let Flowie use its key (Flowie Safe Storage), so phone access is paused. Your paired phones are kept. Quit Flowie, stop all, then open it again and choose to allow it.'
            );
            this.audit(undefined, 'paused', { error: String((cause as Error)?.message ?? cause) });
            throw this.paused;
         }
      );
      return this.unlocking;
   }

   // A refusal leaves the file as it is, so nothing is lost; only a key that can never be opened again is replaced,
   // and then the phones, which know the old one, must pair again.
   // VI: Bị từ chối thì file giữ nguyên nên không mất gì; chỉ khoá không bao giờ mở lại được mới bị thay, và khi đó điện
   // VI: thoại, vốn chỉ biết khoá cũ, phải ghép lại.
   private async readSecret() {
      const { sealed, secret } = this.saved;
      const own = sealed ? await this.keys.open(sealed) : secret;
      if (own && fromBase64(own).length === 32) {
         this.secret = own;
         if (sealed) return;
         const now = await this.keys.seal(own);
         this.saved = { ...this.saved, sealed: now, secret: undefined };
         return this.save();
      }
      const pair = newKeyPair();
      const made = toBase64(pair.secret);
      this.saved = { enabled: false, noPush: this.saved.noPush, noDeploy: this.saved.noDeploy, noPages: this.saved.noPages, sealed: await this.keys.seal(made), public: toBase64(pair.public), devices: [] };
      this.secret = made;
      this.save();
   }

   // The file is the person's alone. VI: File chỉ của người dùng.
   private save() {
      const file = join(this.home, 'mobile.json');
      writeWhole(file, JSON.stringify(this.saved));
      try {
         chmodSync(file, 0o600);
      } catch {
         // Windows keeps the profile folder private to the person. VI: Windows giữ thư mục hồ sơ riêng cho người dùng.
      }
   }

   private audit(device: Device | undefined, event: string, detail: Record<string, unknown> = {}) {
      const line = { at: new Date().toISOString(), device: device?.id, name: device?.name, event, ...detail };
      try {
         appendFileSync(join(this.home, 'mobile-audit.log'), `${JSON.stringify(line)}\n`);
      } catch {
         // A full disk must not stop the session. VI: Ổ đầy không được làm dừng phiên.
      }
   }

   status() {
      return {
         enabled: this.saved.enabled,
         paused: this.saved.enabled && this.paused ? { vi: this.paused.vi, en: this.paused.en } : undefined,
         port: MOBILE_PORT,
         push: this.mayPush,
         deploy: this.mayDeploy,
         stop: this.mayStop,
         pages: this.mayPages,
         endpoints: endpoints(),
         devices: this.saved.devices.map(({ key: _key, ...device }) => ({
            ...device,
            online: [...this.sessions].some((session) => session.device.id === device.id),
            ports: this.pages.ports(device.id),
         })),
      };
   }

   get mayPush() {
      return !this.saved.noPush;
   }

   allowPush(on: boolean) {
      this.saved.noPush = on ? undefined : true;
      this.save();
      this.audit(undefined, 'push', { allowed: on });
      return this.status();
   }

   get mayDeploy() {
      return !this.saved.noDeploy;
   }

   allowDeploy(on: boolean) {
      this.saved.noDeploy = on ? undefined : true;
      this.save();
      this.audit(undefined, 'deploy', { allowed: on });
      return this.status();
   }

   // Off until the person allows it: stopping a program from afar is a right phones did not have (DTD-2306).
   // VI: Tắt cho tới khi người dùng cho phép: dừng chương trình từ xa là quyền mà điện thoại trước đây không có (DTD-2306).
   get mayStop() {
      return this.saved.mayStop === true;
   }

   allowStop(on: boolean) {
      this.saved.mayStop = on || undefined;
      this.save();
      this.audit(undefined, 'stop', { allowed: on });
      return this.status();
   }

   get mayPages() {
      return !this.saved.noPages;
   }

   // Turned off, every port is forgotten: on again, each is asked for anew. VI: Tắt thì quên mọi cổng: bật lại thì từng cổng được hỏi lại từ đầu.
   allowPages(on: boolean) {
      this.saved.noPages = on ? undefined : true;
      if (!on) this.pages.forget();
      this.save();
      this.audit(undefined, 'pages', { allowed: on });
      return this.status();
   }

   // Taken back at the computer. Nothing here allows a port: only the person does, on a paired phone.
   // VI: Tắt từ máy tính. Ở đây không có cách cho phép một cổng: chỉ người dùng làm được, trên điện thoại đã ghép.
   forbidPage(deviceId: string, port: unknown) {
      this.pages.forbid(deviceId, port);
      this.audit(this.saved.devices.find(({ id }) => id === deviceId), 'page', { port: pagePort(port), allowed: false });
      return this.status();
   }

   // Asked anew each time a phone opens a connection to a page. VI: Được hỏi lại mỗi lần điện thoại mở một kết nối tới trang.
   mayOpenPage(deviceId: string, port: number) {
      return this.saved.enabled && this.mayPages && this.saved.devices.some(({ id }) => id === deviceId) && this.pages.ports(deviceId).includes(port);
   }

   private page(device: Device, method: string, value: unknown): PhonePages {
      const port = pagePort(value);
      if (method === 'mobile.allowPage') {
         try {
            if (!this.mayPages) throw new Problem('Máy tính này không cho điện thoại xem trang web của nó. Bật lại ở trang Mobile của Flowie Desktop.', 'This computer does not let phones see its web pages. Turn it on in the Mobile page of Flowie Desktop.');
            this.pages.allow(device.id, value);
         } catch (cause) {
            this.audit(device, 'refused', { method, port, why: (cause as Error).message });
            throw cause;
         }
         this.audit(device, 'page', { port, allowed: true });
      } else if (method === 'mobile.forbidPage') {
         this.pages.forbid(device.id, value);
         this.audit(device, 'page', { port, allowed: false });
      }
      return { may: this.mayPages, ports: this.pages.ports(device.id) };
   }

   // Answers once the port is listening, so a code is never shown for a closed port.
   // VI: Trả lời khi cổng đã lắng nghe, để không bao giờ hiện mã cho một cổng đang đóng.
   async enable(on: boolean) {
      if (on) await this.unlock();
      this.saved.enabled = on;
      this.save();
      if (on) this.open();
      else this.shut();
      await this.listening;
      if (on) this.refuseIfShut();
      return this.status();
   }

   // A port another program holds is said plainly instead of showing a code no phone can use.
   // VI: Cổng bị chương trình khác giữ thì báo rõ, thay vì hiện mã mà điện thoại không dùng được.
   private refuseIfShut() {
      if (!this.failure) return;
      throw new Problem(
         this.failure === 'EADDRINUSE'
            ? `Cổng ${MOBILE_PORT} cho điện thoại đang bị chương trình khác dùng. Hãy đóng chương trình đó rồi thử lại.`
            : `Không mở được cổng ${MOBILE_PORT} cho điện thoại (${this.failure}).`,
         this.failure === 'EADDRINUSE'
            ? `Port ${MOBILE_PORT} for phones is in use by another program. Close it and try again.`
            : `Could not open port ${MOBILE_PORT} for phones (${this.failure}).`
      );
   }

   // A one-time pairing code for the QR, ending after ten minutes. VI: Mã ghép đôi dùng một lần cho QR, hết hạn sau mười phút.
   // The app may ask for a shorter life (tests do), never a longer one. VI: App có thể xin thời hạn ngắn hơn (test làm vậy), không bao giờ dài hơn.
   async offer(tailscale?: boolean, lifetime = PAIRING_LIFETIME) {
      await this.unlock();
      if (!this.saved.enabled) await this.enable(true);
      // A port that failed earlier is tried again. VI: Cổng lỗi trước đó được thử lại.
      if (this.failure) this.shut();
      this.open();
      await this.listening;
      this.refuseIfShut();
      const ticket = toBase64(randomBytes(32));
      const expires = Date.now() + Math.min(Math.max(1, lifetime), PAIRING_LIFETIME);
      // Only the newest code counts. VI: Chỉ mã mới nhất có hiệu lực.
      this.tickets.clear();
      this.tickets.set(ticket, expires);
      // Every address goes in, the chosen kind first: a phone that got only one kind is lost once it leaves that network.
      // VI: Mọi địa chỉ đều có trong mã, loại được chọn đứng trước: điện thoại chỉ có một loại thì mất kết nối khi rời mạng đó.
      const chosen = (one: { tailscale: boolean; virtual: boolean }) => Number(one.tailscale === tailscale && !one.virtual);
      const url = encodeOffer({
         v: PROTOCOL_VERSION,
         name: hostname(),
         endpoints: endpoints().sort((x, y) => chosen(y) - chosen(x)).slice(0, MOST_ADDRESSES).map(({ url: address }) => address),
         key: this.saved.public,
         ticket,
         expires,
      });
      this.audit(undefined, 'offer', { expires });
      return { url, qr: await QRCode.toDataURL(url, { margin: 1, width: 280 }), expires };
   }

   revoke(deviceId: string) {
      const device = this.saved.devices.find(({ id }) => id === deviceId);
      this.saved.devices = this.saved.devices.filter(({ id }) => id !== deviceId);
      this.pages.forget(deviceId);
      this.save();
      for (const session of this.sessions) {
         if (session.device.id === deviceId) this.end(session, 4001, 'revoked');
      }
      this.audit(device, 'revoke');
      return this.status();
   }

   // A stream a phone sees only while it looks: a terminal's output, a chat's records other than a
   // permission request. VI: Luồng điện thoại chỉ nhận khi đang xem: output terminal, bản ghi chat trừ yêu cầu cấp quyền.
   private static streamOf(channel: string, values: unknown[]) {
      if (channel === 'ai:pty:data' || channel === 'ai:pty:size') return `pty:${String(values[0])}`;
      if (channel === 'ai:chat:record' && (values[1] as { kind?: string })?.kind !== 'approval') {
         return `chat:${String(values[0])}`;
      }
      return undefined;
   }

   // Daemon events reach the phones, sealed: small ones to every phone, a stream to those that look at
   // it, and nothing more while a phone's connection is behind.
   // VI: Sự kiện của daemon tới điện thoại, đã niêm: sự kiện nhỏ tới mọi điện thoại, luồng dữ liệu tới điện thoại đang
   // VI: xem nó, và không gửi thêm khi kết nối của điện thoại đang tụt lại.
   event(channel: string, values: unknown[]) {
      if (channel === 'ai:pty:data') this.tellTails(String(values[0]));
      const stream = MobileServer.streamOf(channel, values);
      for (const session of this.sessions) {
         const { socket } = session;
         if (socket.readyState !== socket.OPEN) continue;
         if (session.dropped.size && socket.bufferedAmount < LOW_WATER) {
            socket.send(session.channel.seal({ type: 'event', channel: 'mobile:resync', values: [[...session.dropped]] }));
            session.dropped.clear();
         }
         if (stream && session.watch && !session.watch.has(stream)) continue;
         if (stream && socket.bufferedAmount > HIGH_WATER) {
            session.dropped.add(stream);
            continue;
         }
         socket.send(session.channel.seal({ type: 'event', channel, values }));
      }
   }

   // The last lines of a terminal, to each phone that shows them, a moment after it printed: however much it prints, a phone hears of it at
   // most every TAIL_MS, and only when the lines differ. VI: Các dòng cuối của một terminal, tới từng điện thoại đang hiện chúng, một lúc sau khi nó in:
   // VI: dù in nhiều tới đâu, điện thoại chỉ được báo nhiều nhất mỗi TAIL_MS một lần, và chỉ khi các dòng đã khác.
   private readonly tailTimers = new Map<string, NodeJS.Timeout>();
   private tellTails(ptyId: string, wait = TAIL_MS) {
      if (this.tailTimers.has(ptyId) || ![...this.sessions].some(({ tails }) => tails.has(ptyId))) return;
      const tell = () => {
         this.tailTimers.delete(ptyId);
         const lines = this.host.tail?.(ptyId) ?? [];
         const now = JSON.stringify(lines);
         for (const { socket, channel, tails } of this.sessions) {
            if (!tails.has(ptyId) || tails.get(ptyId) === now || socket.readyState !== socket.OPEN || socket.bufferedAmount > HIGH_WATER) continue;
            tails.set(ptyId, now);
            socket.send(channel.seal({ type: 'event', channel: 'mobile:tail', values: [ptyId, lines] }));
         }
      };
      this.tailTimers.set(ptyId, setTimeout(tell, wait).unref());
   }

   // Too many handshakes from one address in a minute, or too many unfinished, are turned away.
   // VI: Quá nhiều lần bắt tay từ một địa chỉ trong một phút, hay quá nhiều lượt chưa xong, đều bị từ chối.
   private turnedAway(address: string) {
      const now = Date.now();
      const recent = (this.tries.get(address) ?? []).filter((at) => now - at < 60_000);
      recent.push(now);
      this.tries.set(address, recent);
      if (this.tries.size > 1000) this.tries.delete(this.tries.keys().next().value!);
      if (recent.length === TRIES_A_MINUTE + 1) this.audit(undefined, 'throttled', { address });
      return recent.length > TRIES_A_MINUTE || this.unfinished >= MOST_UNFINISHED;
   }

   private open() {
      if (this.server) return;
      const server = new WebSocketServer({ host: '0.0.0.0', port: MOBILE_PORT, maxPayload: MOST_FRAME });
      this.server = server;
      // A busy port is reported, not thrown, so the daemon keeps running. VI: Cổng bận thì báo, không ném lỗi, để daemon vẫn chạy.
      this.failure = undefined;
      this.listening = new Promise((resolve) => {
         server.once('listening', () => resolve());
         // Turned off again before it listened. VI: Bị tắt lại trước khi kịp nghe.
         server.once('close', () => resolve());
         server.once('error', (error: NodeJS.ErrnoException) => {
            this.failure = error.code ?? error.message;
            resolve();
         });
      });
      this.server.on('connection', (socket, request) => {
         const address = request.socket.remoteAddress ?? '';
         if (this.turnedAway(address)) return socket.close(4003, 'too many tries');
         this.greet(socket, address);
      });
      this.server.on('error', (error) => this.audit(undefined, 'server-error', { error: error.message }));
   }

   // From here nothing the phone sends is carried out and it hears nothing more. It is told why, and cut off if it does not
   // go by itself. VI: Từ đây không gì điện thoại gửi được thực hiện và nó không nhận thêm gì. Nó được báo lý do, và bị ngắt hẳn nếu
   // VI: không tự đóng.
   private end(session: Session, code: number, why: string) {
      this.left(session);
      session.socket.close(code, why);
      setTimeout(() => session.socket.terminate(), 1000).unref();
   }

   // A phone that is gone holds no terminal's size any more. VI: Điện thoại đã đi thì không còn giữ cỡ của terminal nào.
   private left(session: Session) {
      this.sessions.delete(session);
      for (const ptyId of session.fitted) this.host.fit?.(ptyId, { id: session.id, name: session.device.name });
      session.fitted.clear();
   }

   private pinging?: NodeJS.Timeout;
   private ping() {
      const holding = [...this.sessions].filter(({ fitted }) => fitted.size);
      for (const session of holding) {
         if (session.pinged) {
            session.socket.terminate();
            continue;
         }
         session.pinged = true;
         session.socket.ping();
      }
      if (!holding.length) this.pinging = void clearInterval(this.pinging);
   }

   private shut() {
      for (const session of this.sessions) this.end(session, 4002, 'mobile turned off');
      this.pages.forget();
      this.tickets.clear();
      this.server?.close();
      this.server = undefined;
   }

   // The handshake, then sealed calls. Anything unexpected closes the connection.
   // VI: Bắt tay, rồi các lời gọi đã niêm. Gặp gì bất thường là đóng kết nối.
   private greet(socket: WebSocket, address: string) {
      let channel: Channel | undefined;
      let phoneKey: Uint8Array | undefined;
      let session: Session | undefined;
      let finished = false;
      this.unfinished += 1;
      const finish = () => {
         if (!finished) this.unfinished -= 1;
         finished = true;
      };
      // A phone taken off the list may go on calling every few seconds, so before it is known a refusal for the same reason is written down once
      // an hour for each address. VI: Điện thoại đã bị gỡ có thể vẫn gọi vài giây một lần, nên khi chưa biết đó là ai, một lần từ chối vì cùng lý do
      // VI: chỉ được ghi mỗi giờ một lần cho mỗi địa chỉ.
      const fail = (why: string) => {
         const same = `${address} ${why}`;
         if (session || Date.now() - (this.refusals.get(same) ?? 0) > 3_600_000) {
            this.audit(session?.device, 'refused', { address, why });
            this.refusals.set(same, Date.now());
            if (this.refusals.size > 1000) this.refusals.delete(this.refusals.keys().next().value!);
         }
         socket.close(4000, 'refused');
      };
      const timer = setTimeout(() => !session && fail('handshake timed out'), HANDSHAKE_TIME);
      socket.on('close', () => {
         clearTimeout(timer);
         finish();
         if (session) this.left(session);
      });
      socket.on('message', (data) => {
         const frame = data.toString();
         try {
            if (!channel) {
               const hello = JSON.parse(frame) as Record<string, string | number>;
               if (hello.t !== 'hello' || hello.v !== PROTOCOL_VERSION) return fail('bad hello');
               phoneKey = fromBase64(String(hello.key));
               const phoneEphemeral = fromBase64(String(hello.eph));
               const phoneNonce = fromBase64(String(hello.nonce));
               if (phoneKey.length !== 32 || phoneEphemeral.length !== 32 || phoneNonce.length !== 16) {
                  return fail('bad keys');
               }
               const ephemeral = newKeyPair();
               const desktopNonce = randomBytes(16);
               channel = new Channel(
                  deriveKeys({
                     side: 'desktop',
                     ourStatic: fromBase64(this.secret),
                     theirStatic: phoneKey,
                     ourEphemeral: ephemeral.secret,
                     theirEphemeral: phoneEphemeral,
                     phoneNonce,
                     desktopNonce,
                  })
               );
               socket.send(
                  JSON.stringify({
                     t: 'challenge',
                     eph: toBase64(ephemeral.public),
                     nonce: toBase64(desktopNonce),
                  })
               );
               return;
            }
            const message = channel.open(frame) as Record<string, unknown>;
            if (!session) return this.authenticate(socket, channel, phoneKey!, message, address, (made) => {
               session = made;
               clearTimeout(timer);
               finish();
            }, fail);
            void this.call(session, message);
         } catch {
            fail('bad frame');
         }
      });
   }

   private authenticate(
      socket: WebSocket,
      channel: Channel,
      phoneKey: Uint8Array,
      message: Record<string, unknown>,
      address: string,
      done: (session: Session) => void,
      fail: (why: string) => void
   ) {
      // Turned off while this phone was still introducing itself. VI: Bị tắt trong lúc điện thoại này còn đang chào.
      if (message.t !== 'auth' || !this.server) return fail('no auth');
      const key = toBase64(phoneKey);
      let device = this.saved.devices.find((one) => one.key === key);
      if (!device) {
         // An unknown phone needs a live, unused ticket; the ticket is spent either way.
         // VI: Điện thoại lạ cần vé còn hạn, chưa dùng; vé bị huỷ dù đúng hay sai.
         const ticket = String(message.ticket ?? '');
         const expires = this.tickets.get(ticket);
         this.tickets.delete(ticket);
         if (!expires || expires < Date.now()) {
            // Said for this reason only, as it makes the phone stop calling; the others may pass. VI: Chỉ nói câu này vì đúng lý do này, vì nó làm điện thoại thôi gọi; các lý do khác có thể chỉ là tạm thời.
            socket.send(channel.seal({ t: 'refused' }));
            return fail('bad ticket');
         }
         device = {
            id: toBase64(randomBytes(9)).replace(/[+/=]/g, 'x'),
            // Without line breaks or marks that turn text around. VI: Bỏ xuống dòng và các dấu đảo chiều chữ.
            name: String(message.name ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim().slice(0, 60) || 'Phone',
            key,
            pairedAt: Date.now(),
         };
         this.saved.devices.push(device);
         this.audit(device, 'paired', { address });
         this.host.paired?.(device.name);
      }
      device.lastSeen = Date.now();
      this.save();
      const session: Session = { socket, channel, device, tails: new Map(), dropped: new Set(), id: toBase64(randomBytes(9)), fitted: new Set(), pinged: false };
      socket.on('pong', () => (session.pinged = false));
      this.sessions.add(session);
      done(session);
      this.audit(device, 'connected', { address });
      socket.send(channel.seal({ t: 'welcome', device: device.id, desktop: hostname(), endpoints: endpoints().slice(0, MOST_ADDRESSES).map(({ url }) => url) }));
   }

   // A phone whose connection died before the answer came sends the same message again with the same id, and gets the answer of
   // the first time. One that failed was not done, so it runs again.
   // VI: Điện thoại bị rớt mạng trước khi nhận câu trả lời sẽ gửi lại đúng tin đó với cùng id, và nhận câu trả lời của lần đầu.
   // VI: Lần bị lỗi thì chưa làm gì, nên được chạy lại.
   // `said` is the hash of what the call asks for, where one id may stand for one thing only (`BOUND`). VI: `said` là mã băm nội dung của lệnh, với các lệnh mà một id chỉ được ứng với một việc (`BOUND`).
   private async doOnce(key: string, said: string | undefined, run: () => Promise<unknown>) {
      const known = this.done.get(key);
      if (known) {
         if (known.said !== said) throw new Problem('Lệnh này đã dùng mã của một lệnh khác. Hãy thử lại.', 'This call carries the id of another one. Try again.');
         return known.work;
      }
      const work = run();
      this.done.set(key, { said, work });
      work.catch(() => this.done.delete(key));
      if (this.done.size > 200) this.done.delete(this.done.keys().next().value!);
      return work;
   }

   private async call(session: Session, message: Record<string, unknown>) {
      if (!this.sessions.has(session)) return;
      const { id, method, args, once } = message;
      const { channel, socket, device } = session;
      const reply = (body: object) => {
         if (socket.readyState !== socket.OPEN) return;
         const vi = 'Nội dung này quá lớn để gửi sang điện thoại. Hãy xem trên máy tính.';
         const en = 'This is too large to send to the phone. Open it on the computer.';
         socket.send(channel.seal({ id, ...(bytes(body) > MOST_ANSWER ? { type: 'error', error: { vi, en, message: en } } : body) }));
      };
      if (message.type !== 'call' || typeof method !== 'string' || !ALLOWED.has(method) || !Array.isArray(args)) {
         return reply({ type: 'error', error: { message: 'Not allowed.' } });
      }
      // What the phone looks at now: at most 50 terminals and 50 chats. VI: Những gì điện thoại đang xem: tối đa 50 terminal và 50 chat.
      if (method === 'mobile.watch') {
         const given = (args[0] ?? {}) as { ptys?: unknown; chats?: unknown; tails?: unknown };
         const ids = (list: unknown) => (Array.isArray(list) ? list : []).filter((id) => typeof id === 'string').slice(0, 50) as string[];
         session.watch = new Set([...ids(given.ptys).map((id) => `pty:${id}`), ...ids(given.chats).map((id) => `chat:${id}`)]);
         // The last lines are part of the terminal, so seeing them is written down as opening it is.
         // VI: Các dòng cuối là một phần của terminal, nên việc xem chúng được ghi lại như khi mở terminal.
         const tails = ids(given.tails);
         const more = tails.filter((id) => !session.tails.has(id));
         session.tails = new Map(tails.map((id) => [id, session.tails.get(id) ?? '']));
         if (more.length) this.audit(device, 'call', { method, args: [{ tails: more }] });
         for (const id of more) this.tellTails(id, 0);
         return reply({ type: 'result', value: null });
      }
      this.audit(device, 'call', { method, args: logged(method, args) });
      // Kept with the connection, so its end gives the size back. VI: Gắn với kết nối, nên kết nối hết thì cỡ được trả lại.
      if (method === 'mobile.fitTerminal') {
         const [ptyId, cols, rows] = args;
         const by = { id: session.id, name: device.name };
         const on = typeof ptyId === 'string' && cols != null && (session.fitted.has(ptyId) || session.fitted.size < 50) && !!this.host.fit?.(ptyId, by, { cols, rows });
         if (on) {
            session.fitted.add(ptyId);
            session.pinged = false;
            this.pinging ??= setInterval(() => this.ping(), PING_MS).unref();
         } else if (cols == null && session.fitted.delete(String(ptyId))) this.host.fit?.(String(ptyId), by);
         return reply({ type: 'result', value: on });
      }
      if (PUSHING.has(method) && !this.mayPush) {
         this.audit(device, 'refused', { method, why: 'phones may not push' });
         const vi = 'Máy tính này không cho điện thoại push và merge. Bật lại ở trang Mobile của Flowie Desktop.';
         const en = 'This computer does not let phones push or merge. Turn it on in the Mobile page of Flowie Desktop.';
         return reply({ type: 'error', error: { vi, en, message: en } });
      }
      if (method === 'mobile.stopProcess' && !this.mayStop) {
         this.audit(device, 'refused', { method, why: 'phones may not stop programs' });
         const vi = 'Máy tính này không cho điện thoại dừng chương trình. Bật ở trang Mobile của Flowie Desktop.';
         const en = 'This computer does not let phones stop programs. Turn it on in the Mobile page of Flowie Desktop.';
         return reply({ type: 'error', error: { vi, en, message: en } });
      }
      const settled = (failed?: string) => SETTLED.has(method) && this.audit(device, 'result', { method, args: logged(method, args), ...(failed ? { failed: UNSAID.has(method) ? 'not done' : failed.slice(0, 500) } : { done: true }) });
      try {
         if (PAGES.has(method)) return reply({ type: 'result', value: this.page(device, method, args[0]) });
         const run = () => this.host.call(method, args, { id: device.id, name: device.name, paired: () => this.saved.devices.some((one) => one.id === device.id), mayDeploy: () => this.mayDeploy });
         let value = await (typeof once === 'string' && once.length <= 64 ? this.doOnce(`${device.id}:${once}`, BOUND.has(method) ? createHash('sha256').update(JSON.stringify([method, args])).digest('base64') : undefined, run) : run());
         settled();
         const records = method === 'chat.open' ? (value as { records?: unknown[] } | undefined)?.records : undefined;
         if (records) value = { ...(value as object), records: newest(records) };
         reply({ type: 'result', value: value ?? null });
      } catch (cause) {
         const error = cause as { vi?: string; en?: string; message?: string; code?: string; syscall?: string };
         // The system's own words name the full path of a file here; its code says enough. VI: Lời báo của hệ thống nêu cả đường dẫn file trên máy này; mã lỗi là đủ.
         const { vi, en } = error.syscall ? { vi: `Máy tính không làm được việc này (${error.code}).`, en: `The computer could not do this (${error.code}).` } : error;
         const message = unplaced(en ?? error.message ?? 'failed');
         settled(message);
         reply({ type: 'error', error: { vi: vi && unplaced(vi), en: en && message, message } });
      }
   }

   close() {
      this.shut();
   }
}
