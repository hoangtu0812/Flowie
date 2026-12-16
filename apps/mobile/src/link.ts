// The phone's link to Flowie on the computer: the handshake of protocol.ts over a WebSocket, each
// address of the pairing tried in turn (Tailscale first), sealed calls with answers, the desktop's
// events, and reconnecting after a drop unless the desktop refused or revoked this phone.
// VI: Kết nối của điện thoại tới Flowie trên máy tính: bắt tay theo protocol.ts qua WebSocket, thử lần lượt
// VI: từng địa chỉ của lần ghép đôi (Tailscale trước), lời gọi đã niêm có trả lời, sự kiện của desktop, và tự
// VI: kết nối lại khi rớt mạng trừ khi desktop từ chối hoặc thu hồi điện thoại này.
import * as SecureStore from 'expo-secure-store';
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

export type Pairing = {
   name: string;
   endpoints: string[];
   desktopKey: string;
   secret: string;
   public: string;
   device?: string;
};

const STORE_KEY = 'flowie.pairing';

// The phone's keys live in the system keystore. VI: Khoá của điện thoại nằm trong kho khoá của hệ thống.
export async function loadPairing(): Promise<Pairing | undefined> {
   const saved = await SecureStore.getItemAsync(STORE_KEY);
   return saved ? (JSON.parse(saved) as Pairing) : undefined;
}

export const savePairing = (pairing: Pairing) =>
   SecureStore.setItemAsync(STORE_KEY, JSON.stringify(pairing));
export const forgetPairing = () => SecureStore.deleteItemAsync(STORE_KEY);

// A new pairing from a scanned or pasted code, with fresh keys for this phone.
// VI: Lần ghép đôi mới từ mã đã quét hay dán, kèm khoá mới cho điện thoại này.
export function pairingFrom(code: string) {
   const offer = decodeOffer(code);
   const keys = newKeyPair();
   const pairing: Pairing = {
      name: offer.name,
      endpoints: offer.endpoints,
      desktopKey: offer.key,
      secret: toBase64(keys.secret),
      public: toBase64(keys.public),
   };
   return { pairing, ticket: offer.ticket };
}

export type LinkStatus = 'connecting' | 'online' | 'offline' | 'refused';
type Waiting = { done: (value: unknown) => void; fail: (error: Error) => void };

export class Link {
   private socket?: WebSocket;
   private channel?: Channel;
   private next = 1;
   private readonly waiting = new Map<number, Waiting>();
   private retry?: ReturnType<typeof setTimeout>;
   private stopped = false;
   status: LinkStatus = 'offline';

   constructor(
      private readonly pairing: Pairing,
      private readonly onEvent: (channel: string, values: unknown[]) => void,
      private readonly onStatus: (status: LinkStatus, device?: string) => void
   ) {}

   private set(status: LinkStatus, device?: string) {
      this.status = status;
      this.onStatus(status, device);
   }

   // Tries each address until one welcomes this phone. VI: Thử từng địa chỉ tới khi có địa chỉ chào điện thoại này.
   async connect(ticket?: string) {
      this.stopped = false;
      this.set('connecting');
      for (const endpoint of this.pairing.endpoints) {
         const outcome = await this.attempt(endpoint, ticket);
         if (outcome === 'welcome') return true;
         if (outcome === 'refused') {
            this.set('refused');
            return false;
         }
      }
      this.set('offline');
      this.later();
      return false;
   }

   private later() {
      clearTimeout(this.retry);
      if (!this.stopped) this.retry = setTimeout(() => void this.connect(), 5000);
   }

   private attempt(endpoint: string, ticket?: string) {
      return new Promise<'welcome' | 'refused' | 'unreachable'>((resolve) => {
         const socket = new WebSocket(endpoint);
         const ephemeral = newKeyPair();
         const nonce = randomBytes(16);
         let welcomed = false;
         let channel: Channel | undefined;
         const timer = setTimeout(() => socket.close(), 8000);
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
            if (this.socket !== socket) return;
            this.socket = undefined;
            for (const [, wait] of this.waiting) wait.fail(new Error('Disconnected.'));
            this.waiting.clear();
            if (event.code === 4001) this.set('refused');
            else {
               this.set('offline');
               this.later();
            }
         };
         socket.onmessage = (event) => {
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
                  socket.send(channel.seal({ t: 'auth', ticket: ticket ?? '', name: 'Phone' }));
                  return;
               }
               const message = channel.open(text) as Record<string, unknown>;
               if (message.t === 'welcome') {
                  welcomed = true;
                  clearTimeout(timer);
                  this.socket = socket;
                  this.channel = channel;
                  this.set('online', String(message.device));
                  return resolve('welcome');
               }
               if (message.type === 'event') {
                  this.onEvent(String(message.channel), (message.values as unknown[]) ?? []);
               } else if (typeof message.id === 'number' && this.waiting.has(message.id)) {
                  const wait = this.waiting.get(message.id)!;
                  this.waiting.delete(message.id);
                  if (message.type === 'result') wait.done(message.value);
                  else
                     wait.fail(
                        new Error(String((message.error as { message?: string })?.message ?? 'Refused.'))
                     );
               }
            } catch {
               // A frame that does not open ends the connection. VI: Khung không mở được thì cắt kết nối.
               socket.close();
            }
         };
      });
   }

   call<T = unknown>(method: string, ...args: unknown[]) {
      const { socket, channel } = this;
      if (!socket || !channel) return Promise.reject(new Error('Not connected.'));
      const id = this.next++;
      return new Promise<T>((done, fail) => {
         this.waiting.set(id, { done: done as (value: unknown) => void, fail });
         socket.send(channel.seal({ type: 'call', id, method, args }));
      });
   }

   close() {
      this.stopped = true;
      clearTimeout(this.retry);
      this.socket?.close();
   }
}
