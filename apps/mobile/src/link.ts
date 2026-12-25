// The phone's link to one paired computer: the handshake of protocol.ts over a WebSocket, each address
// of the pairing tried in turn (Tailscale first), sealed calls with answers, the computer's events, and
// reconnecting after a drop unless the computer refused or revoked this phone.
// VI: Kết nối của điện thoại tới một máy tính đã ghép đôi: bắt tay theo protocol.ts qua WebSocket, thử lần lượt
// VI: từng địa chỉ (Tailscale trước), lời gọi đã niêm có trả lời, sự kiện của máy tính, và tự kết nối lại khi rớt
// VI: mạng trừ khi máy tính từ chối hoặc thu hồi điện thoại này.
import {
   Channel,
   decodeOffer,
   deriveKeys,
   fromBase64,
   newKeyPair,
   PROTOCOL_VERSION,
   randomBytes,
   toBase64,
} from './protocol';
import { t } from './words';

export type Pairing = {
   id: string;
   // The name the person gave it; the computer's own name otherwise. VI: Tên người dùng đặt; nếu không thì tên máy.
   label?: string;
   name: string;
   endpoints: string[];
   desktopKey: string;
   secret: string;
   public: string;
   pairedAt: number;
   lastSeen?: number;
};

// A new pairing from a scanned or pasted code, with fresh keys for this phone.
// VI: Lần ghép đôi mới từ mã đã quét hay dán, kèm khoá mới cho điện thoại này.
export function pairingFrom(code: string) {
   const offer = decodeOffer(code.trim());
   const keys = newKeyPair();
   const pairing: Pairing = {
      id: toBase64(randomBytes(9)).replace(/[+/=]/g, 'x'),
      name: offer.name,
      endpoints: offer.endpoints,
      desktopKey: offer.key,
      secret: toBase64(keys.secret),
      public: toBase64(keys.public),
      pairedAt: Date.now(),
   };
   return { pairing, ticket: offer.ticket };
}

const SILENCE_MS = 5000;

export type LinkStatus = 'connecting' | 'online' | 'offline' | 'refused';
export type Outcome = 'welcome' | 'refused' | 'unreachable';
type Waiting = { done: (value: unknown) => void; fail: (error: Error) => void };

export class Link {
   private socket?: WebSocket;
   private channel?: Channel;
   private next = 1;
   private readonly waiting = new Map<number, Waiting>();
   private retry?: ReturnType<typeof setTimeout>;
   private stopped = false;
   // When the computer last said anything, and the look at whether it still does. VI: Lúc máy tính nói gần nhất, và lần xem nó còn trả lời không.
   private heard = 0;
   private checking?: ReturnType<typeof setTimeout>;
   status: LinkStatus = 'offline';

   constructor(
      private readonly pairing: Pairing,
      private readonly onEvent: (channel: string, values: unknown[]) => void,
      private readonly onStatus: (status: LinkStatus) => void
   ) {}

   // A closed link says nothing more: another one may already speak for the same computer.
   // VI: Kết nối đã đóng thì không báo gì nữa: có thể một kết nối khác đã thay nó cho cùng máy tính đó.
   private set(status: LinkStatus) {
      if (this.stopped) return;
      this.status = status;
      this.onStatus(status);
   }

   // Tries each address until one welcomes this phone. VI: Thử từng địa chỉ tới khi có địa chỉ chào điện thoại này.
   async connect(ticket?: string): Promise<Outcome> {
      this.stopped = false;
      clearTimeout(this.retry);
      this.set('connecting');
      for (const endpoint of this.pairing.endpoints) {
         const outcome = await this.attempt(endpoint, ticket);
         if (outcome === 'welcome' || this.stopped) return outcome;
         if (outcome === 'refused') {
            this.set('refused');
            return outcome;
         }
      }
      this.set('offline');
      this.later();
      return 'unreachable';
   }

   private later() {
      clearTimeout(this.retry);
      if (!this.stopped) this.retry = setTimeout(() => void this.connect(), 5000);
   }

   private attempt(endpoint: string, ticket?: string) {
      return new Promise<Outcome>((resolve) => {
         const socket = new WebSocket(endpoint);
         const ephemeral = newKeyPair();
         const nonce = randomBytes(16);
         let welcomed = false;
         let channel: Channel | undefined;
         const timer = setTimeout(() => socket.close(), 6000);
         socket.onopen = () =>
            socket.send(
               JSON.stringify({
                  t: 'hello',
                  v: PROTOCOL_VERSION,
                  key: this.pairing.public,
                  eph: toBase64(ephemeral.public),
                  nonce: toBase64(nonce),
               })
            );
         socket.onclose = (event) => {
            clearTimeout(timer);
            if (!welcomed) return resolve(event.code === 4000 || event.code === 4001 ? 'refused' : 'unreachable');
            this.drop(socket, event.code === 4001);
         };
         socket.onmessage = (event) => {
            this.heard = Date.now();
            const text = String(event.data);
            try {
               if (!channel) {
                  const challenge = JSON.parse(text) as { t: string; eph: string; nonce: string };
                  if (challenge.t !== 'challenge') return socket.close();
                  channel = new Channel(
                     deriveKeys({
                        side: 'phone',
                        ourStatic: fromBase64(this.pairing.secret),
                        theirStatic: fromBase64(this.pairing.desktopKey),
                        ourEphemeral: ephemeral.secret,
                        theirEphemeral: fromBase64(challenge.eph),
                        phoneNonce: nonce,
                        desktopNonce: fromBase64(challenge.nonce),
                     })
                  );
                  socket.send(channel.seal({ t: 'auth', ticket: ticket ?? '', name: 'Flowie AI phone' }));
                  return;
               }
               const message = channel.open(text) as Record<string, unknown>;
               if (message.t === 'welcome') {
                  if (this.stopped) return socket.close();
                  welcomed = true;
                  clearTimeout(timer);
                  this.socket = socket;
                  this.channel = channel;
                  this.set('online');
                  return resolve('welcome');
               }
               if (message.type === 'event') {
                  this.onEvent(String(message.channel), (message.values as unknown[]) ?? []);
               } else if (typeof message.id === 'number' && this.waiting.has(message.id)) {
                  const wait = this.waiting.get(message.id)!;
                  this.waiting.delete(message.id);
                  if (message.type === 'result') wait.done(message.value);
                  else wait.fail(new Error(String((message.error as { message?: string })?.message ?? 'Refused.')));
               }
            } catch {
               // A frame that does not open ends the connection. VI: Khung không mở được thì cắt kết nối.
               socket.close();
            }
         };
      });
   }

   // With `once` a computer that has done this call already answers as it did then; an older Flowie Desktop does it
   // again. VI: Có `once` thì máy tính đã làm lệnh này rồi sẽ trả lời như lần đó; Flowie Desktop cũ hơn thì làm lại.
   call<T = unknown>(method: string, args: unknown[], once?: string) {
      const { socket, channel } = this;
      if (!socket || !channel) return Promise.reject(new Error(t('Not connected.')));
      const id = this.next++;
      return new Promise<T>((done, fail) => {
         this.waiting.set(id, { done: done as (value: unknown) => void, fail });
         socket.send(channel.seal({ type: 'call', id, method, args, once }));
         this.check();
      });
   }

   private drop(socket: WebSocket, refused = false) {
      if (this.socket !== socket) return;
      this.socket = undefined;
      for (const [, wait] of this.waiting) wait.fail(new Error(t('Disconnected.')));
      this.waiting.clear();
      this.set(refused ? 'refused' : 'offline');
      if (!refused) this.later();
   }

   // A network that goes away, from Wi-Fi to mobile data for example, does not close the connection, and calls would wait on it
   // for minutes. While one waits in silence the computer is asked something it answers at once, with a refusal; no answer
   // to that either means connecting again.
   // VI: Mạng mất đi, ví dụ khi chuyển từ Wi-Fi sang dữ liệu di động, không đóng kết nối, và các lệnh sẽ chờ trên đó hàng phút.
   // VI: Khi có lệnh chờ trong im lặng, máy tính được hỏi một câu mà nó trả lời ngay, bằng lời từ chối; vẫn không có câu trả lời
   // VI: thì kết nối lại.
   private check() {
      const { socket, channel } = this;
      if (this.checking || this.stopped || !socket || !channel) return;
      const asked = Date.now();
      const next = (step: () => void) => {
         this.checking = setTimeout(() => {
            this.checking = undefined;
            if (this.socket === socket && this.heard < asked) step();
            else if (this.waiting.size) this.check();
         }, SILENCE_MS);
      };
      next(() => {
         socket.send(channel.seal({ type: 'call', id: this.next++, method: 'ping', args: [] }));
         next(() => {
            this.drop(socket);
            socket.close();
            void this.connect();
         });
      });
   }

   close() {
      this.stopped = true;
      clearTimeout(this.retry);
      clearTimeout(this.checking);
      this.socket?.close();
   }
}
