// The phone side of the session daemon, after Orca's paired runtime (src/main/runtime/rpc/*): a
// WebSocket server on port 6780 that is open only while the person has mobile turned on. A phone pairs
// once with a QR code and its own key; after that every frame is end-to-end encrypted (protocol.ts).
// A paired phone may do what the app does with chats and terminals, including typing into a terminal,
// as the person chose; every call is written to mobile-audit.log, and a device can be revoked at once.
// VI: Phía điện thoại của daemon phiên, theo runtime ghép đôi của Orca: máy chủ WebSocket cổng 6780 chỉ mở khi
// VI: người dùng bật mobile. Điện thoại ghép đôi một lần bằng mã QR và khoá riêng của nó; sau đó mọi khung tin
// VI: được mã hoá đầu cuối (protocol.ts). Điện thoại đã ghép đôi làm được những gì app làm với chat và terminal,
// VI: kể cả gõ vào terminal, theo lựa chọn của người dùng; mọi lời gọi được ghi vào mobile-audit.log, và thiết bị
// VI: có thể bị thu hồi ngay.
import { appendFileSync, chmodSync, readFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { WebSocketServer, type WebSocket } from 'ws';
import { Problem } from '../ai/git';
import { writeWhole } from '../ai/whole-file';
import {
   Channel,
   deriveKeys,
   encodeOffer,
   fromBase64,
   MOST_FRAME,
   newKeyPair,
   PAIRING_LIFETIME,
   PROTOCOL_VERSION,
   randomBytes,
   toBase64,
} from './protocol';

// Orca's own phone server takes 6768, and both apps may run on one computer.
// VI: Server điện thoại của Orca chiếm 6768, và hai app có thể cùng chạy trên một máy.
export const MOBILE_PORT = Number(process.env.FLOWIE_MOBILE_PORT) || 6780;
// A handshake that is not done by then is cut. VI: Bắt tay chưa xong sau chừng này thì bị cắt.
const HANDSHAKE_TIME = 10_000;

export type Device = { id: string; name: string; key: string; pairedAt: number; lastSeen?: number };
type Saved = { enabled: boolean; secret: string; public: string; devices: Device[] };
type Session = { socket: WebSocket; channel: Channel; device: Device };

// The methods a phone may call: the app's own for chats and terminals, plus the overview.
// VI: Các method điện thoại được gọi: chính các method của app cho chat và terminal, cộng phần tổng quan.
const ALLOWED = new Set([
   'mobile.overview',
   'mobile.home',
   'mobile.activity',
   'bots.answer',
   'bots.startSuggestion',
   'bots.dismissSuggestion',
   'chat.open',
   'chat.message',
   'chat.unqueue',
   'chat.answer',
   'chat.stop',
   'chat.configure',
   'pty.history',
   'pty.write',
   'pty.resize',
]);

export type MobileHost = {
   call(method: string, args: unknown[]): Promise<unknown>;
};

// The addresses a phone can reach: Tailscale (100.64.0.0/10) first, then the local network.
// VI: Các địa chỉ điện thoại tới được: Tailscale (100.64.0.0/10) trước, rồi mạng nội bộ.
export function endpoints(port = MOBILE_PORT) {
   const found: { address: string; tailscale: boolean }[] = [];
   for (const list of Object.values(networkInterfaces())) {
      for (const one of list ?? []) {
         if (one.family !== 'IPv4' || one.internal) continue;
         const [a, b] = one.address.split('.').map(Number);
         found.push({ address: one.address, tailscale: a === 100 && b >= 64 && b < 128 });
      }
   }
   return found
      .sort((x, y) => Number(y.tailscale) - Number(x.tailscale))
      .map(({ address, tailscale }) => ({ url: `ws://${address}:${port}`, tailscale }));
}

export class MobileServer {
   private saved: Saved;
   private server?: WebSocketServer;
   private listening: Promise<void> = Promise.resolve();
   private failure?: string;
   private readonly sessions = new Set<Session>();
   private readonly tickets = new Map<string, number>();

   constructor(
      private readonly home: string,
      private readonly host: MobileHost
   ) {
      const file = join(home, 'mobile.json');
      try {
         this.saved = JSON.parse(readFileSync(file, 'utf8')) as Saved;
         fromBase64(this.saved.secret);
      } catch {
         const pair = newKeyPair();
         this.saved = {
            enabled: false,
            secret: toBase64(pair.secret),
            public: toBase64(pair.public),
            devices: [],
         };
         this.save();
      }
      if (this.saved.enabled) this.open();
   }

   // The desktop's private key lives here, readable only by the person. VI: Khoá riêng của desktop nằm đây, chỉ người dùng đọc được.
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
         port: MOBILE_PORT,
         endpoints: endpoints(),
         devices: this.saved.devices.map(({ key: _key, ...device }) => ({
            ...device,
            online: [...this.sessions].some((session) => session.device.id === device.id),
         })),
      };
   }

   // Answers once the port is listening, so a code is never shown for a closed port.
   // VI: Trả lời khi cổng đã lắng nghe, để không bao giờ hiện mã cho một cổng đang đóng.
   async enable(on: boolean) {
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
      if (!this.saved.enabled) await this.enable(true);
      // A port that failed earlier is tried again. VI: Cổng lỗi trước đó được thử lại.
      if (this.failure) this.shut();
      this.open();
      await this.listening;
      this.refuseIfShut();
      const ticket = toBase64(randomBytes(32));
      const expires = Date.now() + Math.min(Math.max(1, lifetime), PAIRING_LIFETIME);
      this.tickets.set(ticket, expires);
      const all = endpoints();
      const chosen = tailscale === undefined ? all : all.filter((one) => one.tailscale === tailscale);
      const url = encodeOffer({
         v: PROTOCOL_VERSION,
         name: hostname(),
         endpoints: (chosen.length ? chosen : all).map(({ url: address }) => address),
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
      this.save();
      for (const session of this.sessions) {
         if (session.device.id === deviceId) session.socket.close(4001, 'revoked');
      }
      this.audit(device, 'revoke');
      return this.status();
   }

   // Every daemon event reaches the phones, sealed. VI: Mọi sự kiện của daemon tới điện thoại, đã niêm.
   event(channel: string, values: unknown[]) {
      for (const session of this.sessions) {
         if (session.socket.readyState === session.socket.OPEN) {
            session.socket.send(session.channel.seal({ type: 'event', channel, values }));
         }
      }
   }

   private open() {
      if (this.server) return;
      const server = new WebSocketServer({ host: '0.0.0.0', port: MOBILE_PORT, maxPayload: MOST_FRAME });
      this.server = server;
      // A busy port is reported, not thrown, so the daemon keeps running. VI: Cổng bận thì báo, không ném lỗi, để daemon vẫn chạy.
      this.failure = undefined;
      this.listening = new Promise((resolve) => {
         server.once('listening', () => resolve());
         server.once('error', (error: NodeJS.ErrnoException) => {
            this.failure = error.code ?? error.message;
            resolve();
         });
      });
      this.server.on('connection', (socket, request) =>
         this.greet(socket, request.socket.remoteAddress ?? '')
      );
      this.server.on('error', (error) => this.audit(undefined, 'server-error', { error: error.message }));
   }

   private shut() {
      for (const session of this.sessions) session.socket.close(4002, 'mobile turned off');
      this.server?.close();
      this.server = undefined;
   }

   // The handshake, then sealed calls. Anything unexpected closes the connection.
   // VI: Bắt tay, rồi các lời gọi đã niêm. Gặp gì bất thường là đóng kết nối.
   private greet(socket: WebSocket, address: string) {
      let channel: Channel | undefined;
      let phoneKey: Uint8Array | undefined;
      let session: Session | undefined;
      const fail = (why: string) => {
         this.audit(session?.device, 'refused', { address, why });
         socket.close(4000, 'refused');
      };
      const timer = setTimeout(() => !session && fail('handshake timed out'), HANDSHAKE_TIME);
      socket.on('close', () => {
         clearTimeout(timer);
         if (session) this.sessions.delete(session);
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
                     ourStatic: fromBase64(this.saved.secret),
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
      if (message.t !== 'auth') return fail('no auth');
      const key = toBase64(phoneKey);
      let device = this.saved.devices.find((one) => one.key === key);
      if (!device) {
         // An unknown phone needs a live, unused ticket; the ticket is spent either way.
         // VI: Điện thoại lạ cần vé còn hạn, chưa dùng; vé bị huỷ dù đúng hay sai.
         const ticket = String(message.ticket ?? '');
         const expires = this.tickets.get(ticket);
         this.tickets.delete(ticket);
         if (!expires || expires < Date.now()) return fail('bad ticket');
         device = {
            id: toBase64(randomBytes(9)).replace(/[+/=]/g, 'x'),
            name: String(message.name ?? 'Phone').slice(0, 60),
            key,
            pairedAt: Date.now(),
         };
         this.saved.devices.push(device);
         this.audit(device, 'paired', { address });
      }
      device.lastSeen = Date.now();
      this.save();
      const session: Session = { socket, channel, device };
      this.sessions.add(session);
      done(session);
      this.audit(device, 'connected', { address });
      socket.send(channel.seal({ t: 'welcome', device: device.id, desktop: hostname() }));
   }

   private async call(session: Session, message: Record<string, unknown>) {
      const { id, method, args } = message;
      const { channel, socket, device } = session;
      const reply = (body: object) => {
         if (socket.readyState === socket.OPEN) socket.send(channel.seal({ id, ...body }));
      };
      if (message.type !== 'call' || typeof method !== 'string' || !ALLOWED.has(method) || !Array.isArray(args)) {
         return reply({ type: 'error', error: { message: 'Not allowed.' } });
      }
      // What was typed into a terminal is not kept, only its length. VI: Nội dung gõ vào terminal không lưu, chỉ độ dài.
      this.audit(device, 'call', {
         method,
         args: method === 'pty.write' ? [args[0], `${String(args[1] ?? '').length} chars`] : args.map((arg) => (typeof arg === 'string' ? arg.slice(0, 200) : arg)),
      });
      try {
         reply({ type: 'result', value: (await this.host.call(method, args)) ?? null });
      } catch (cause) {
         const error = cause as { vi?: string; en?: string; message?: string };
         reply({ type: 'error', error: { vi: error.vi, en: error.en, message: error.en ?? error.message } });
      }
   }

   close() {
      this.shut();
   }
}
