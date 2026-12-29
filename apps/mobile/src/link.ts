// The phone's link to one paired computer: the handshake of protocol.ts over a WebSocket, each address
// of the pairing tried in turn (the last that worked first), sealed calls with answers, the computer's events, and
// reconnecting after a drop unless the computer refused or revoked this phone.
// VI: Kết nối của điện thoại tới một máy tính đã ghép đôi: bắt tay theo protocol.ts qua WebSocket, thử lần lượt
// VI: từng địa chỉ (địa chỉ vào được lần trước đứng đầu), lời gọi đã niêm có trả lời, sự kiện của máy tính, và tự kết nối lại khi rớt
// VI: mạng trừ khi máy tính từ chối hoặc thu hồi điện thoại này.
import {
   Channel,
   CLOSED,
   decodeOffer,
   deriveKeys,
   fromBase64,
   isTailscale,
   MOST_ADDRESSES,
   newKeyPair,
   PROTOCOL_VERSION,
   randomBytes,
   toBase64,
} from './protocol.ts';
import { language, t } from './words.ts';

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
   // How many requests waited there when it was last heard. VI: Có bao nhiêu yêu cầu đang chờ ở đó khi nghe tin lần cuối.
   waiting?: number;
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

// The addresses to try next time: the one that just worked, then those the computer has now. Its Tailscale address stays known while
// Tailscale is off there. Anything but `ws://<IPv4>:<port>` is dropped, as some make Android throw; an older Flowie Desktop sends no list.
// VI: Các địa chỉ để thử lần sau: địa chỉ vừa vào được, rồi các địa chỉ máy tính đang có. Địa chỉ Tailscale vẫn được nhớ khi Tailscale ở đó
// VI: đang tắt. Bỏ mọi thứ không phải `ws://<IPv4>:<cổng>`, vì có dạng làm Android ném lỗi; Flowie Desktop cũ không gửi danh sách.
export function addressesFrom(given: unknown, reached: string, known: string[]) {
   const now = (Array.isArray(given) ? given : [])
      .filter((one): one is string => {
         const [, port, ...bytes] = (typeof one === 'string' && /^ws:\/\/(?=[\d.]+:(\d{1,5})$)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):/.exec(one)) || [];
         return +port > 0 && +port < 65536 && bytes.every((byte) => +byte < 256);
      })
      .slice(0, MOST_ADDRESSES);
   const others = !now.length ? known : now.some(isTailscale) ? now : [...now, ...known.filter(isTailscale)];
   return [...new Set([reached, ...others])];
}

const SILENCE_MS = 5000;
const LONGEST_MS = 60_000;
const FORGET_MS = 10 * 60_000;
// How long `pulse` lets one round over the addresses go on; Android gives up an address after ten seconds by itself. VI: `pulse` để một vòng thử các địa chỉ chạy bao lâu; Android tự bỏ một địa chỉ sau mười giây.
const TRY_MS = 90_000;

// The connection dropped before a call was answered: the computer may have done it. VI: Kết nối rớt trước khi lệnh có câu trả lời: máy tính có thể đã làm nó.
export class LostAnswer extends Error {}

// Why the computer did not do something, in the app's language; the words the app acts on (CLOSED) stay as they are.
// VI: Vì sao máy tính không làm một việc, theo ngôn ngữ của app; câu mà app dựa vào để xử lý (CLOSED) thì giữ nguyên.
const said = ({ vi, message = 'Refused.' }: { vi?: string; message?: string } = {}) => (vi && language() === 'vi' && message !== CLOSED ? vi : message);

export type LinkStatus = 'connecting' | 'online' | 'offline' | 'refused';
export type Outcome = 'welcome' | 'refused' | 'unreachable';
// 'turned away' is a connection closed as a refusal without the sealed word for it. VI: 'turned away' là kết nối bị đóng như từ chối mà không có lời đã niêm.
type Tried = Outcome | 'turned away';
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
   // How often `check` cut the connection lately, and when it last did. VI: Gần đây `check` đã cắt kết nối mấy lần, và lần cuối là lúc nào.
   private cuts = 0;
   private cutAt = 0;
   // When `pulse` last asked for a sign of life, and when these addresses began to be tried. VI: Lần cuối `pulse` hỏi xem còn sống không, và lúc bắt đầu thử các địa chỉ này.
   private askedAt = 0;
   private triedAt = 0;
   status: LinkStatus = 'offline';

   constructor(
      private pairing: Pairing,
      private readonly onEvent: (channel: string, values: unknown[]) => void,
      private readonly onStatus: (status: LinkStatus) => void,
      // Told before the status turns online. VI: Được báo trước khi trạng thái thành online.
      private readonly onAddresses: (endpoints: string[]) => void
   ) {}

   // A closed link says nothing more: another one may already speak for the same computer.
   // VI: Kết nối đã đóng thì không báo gì nữa: có thể một kết nối khác đã thay nó cho cùng máy tính đó.
   private set(status: LinkStatus) {
      if (this.stopped) return;
      this.status = status;
      this.onStatus(status);
   }

   // Tries each address until one welcomes this phone, or the paired computer says, sealed, that it is not on the list. Being turned away without
   // that word proves nothing: on another network the address may be someone else's Flowie Desktop, and an older one of ours only closes. So it
   // counts as refused when every address does it, or while pairing, where it means the code is spent.
   // VI: Thử từng địa chỉ tới khi có địa chỉ chào điện thoại này, hoặc máy tính đã ghép nói, trong khung đã niêm, rằng nó không có trong danh sách.
   // VI: Bị đóng kết nối mà không có lời đó thì chưa chứng minh gì: ở mạng khác, địa chỉ đó có thể là Flowie Desktop của người khác, còn bản cũ của
   // VI: máy mình thì chỉ đóng. Vì vậy chỉ coi là bị từ chối khi mọi địa chỉ đều như vậy, hoặc khi đang ghép đôi, lúc mà nó nghĩa là mã đã dùng.
   async connect(ticket?: string): Promise<Outcome> {
      this.stopped = false;
      this.triedAt = Date.now();
      clearTimeout(this.retry);
      this.set('connecting');
      const tried: Tried[] = [];
      for (const endpoint of this.pairing.endpoints) {
         const outcome = await this.attempt(endpoint, ticket);
         if (outcome === 'welcome') return outcome;
         if (this.stopped) return 'unreachable';
         tried.push(outcome);
         if (outcome === 'refused') break;
      }
      if (tried.includes('refused') || (tried.includes('turned away') && (ticket || !tried.includes('unreachable')))) {
         this.set('refused');
         return 'refused';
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
      return new Promise<Tried>((resolve) => {
         const socket = new WebSocket(endpoint);
         const ephemeral = newKeyPair();
         const nonce = randomBytes(16);
         let welcomed = false;
         let channel: Channel | undefined;
         // On a network that is gone, closing waits for an answer too, so the attempt ends here.
         // VI: Khi mạng đã mất, việc đóng cũng chờ câu trả lời, nên lần thử kết thúc ngay tại đây.
         const timer = setTimeout(() => {
            socket.onmessage = null;
            socket.close();
            resolve('unreachable');
         }, 6000);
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
            if (!welcomed) return resolve(event.code === 4000 || event.code === 4001 ? 'turned away' : 'unreachable');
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
               if (message.t === 'refused' && !welcomed) {
                  clearTimeout(timer);
                  socket.close();
                  return resolve('refused');
               }
               if (message.t === 'welcome') {
                  if (this.stopped) return socket.close();
                  welcomed = true;
                  clearTimeout(timer);
                  this.socket = socket;
                  this.channel = channel;
                  // Sealed with the key this phone pinned, so only the paired computer can say this. VI: Được niêm bằng khoá điện thoại đã ghim, nên chỉ máy đã ghép mới nói được điều này.
                  this.pairing = { ...this.pairing, endpoints: addressesFrom(message.endpoints, endpoint, this.pairing.endpoints) };
                  this.onAddresses(this.pairing.endpoints);
                  this.set('online');
                  return resolve('welcome');
               }
               if (message.type === 'event') {
                  this.onEvent(String(message.channel), (message.values as unknown[]) ?? []);
               } else if (typeof message.id === 'number' && this.waiting.has(message.id)) {
                  const wait = this.waiting.get(message.id)!;
                  this.waiting.delete(message.id);
                  if (message.type === 'result') wait.done(message.value);
                  else wait.fail(new Error(said(message.error as { vi?: string; message?: string } | undefined)));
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
      for (const [, wait] of this.waiting) wait.fail(new LostAnswer(t('Disconnected.')));
      this.waiting.clear();
      this.set(refused ? 'refused' : 'offline');
      if (!refused) this.later();
   }

   // A network that goes away, from Wi-Fi to mobile data for example, does not close the connection, and calls would wait on it
   // for minutes. An answer is one frame, so on a slow network a long one is silent too until all of it is here, and cutting
   // it would only start it again. So while a call waits in silence, a second connection is tried: if the computer cannot be
   // reached either, the first one is dead. If it can, the wait goes on up to LONGEST_MS, and the computer is asked something it
   // answers at once, with a refusal, so a call that takes long there is not cut. A cut soon after another gives both more time.
   // VI: Mạng mất đi, ví dụ khi chuyển từ Wi-Fi sang dữ liệu di động, không đóng kết nối, và các lệnh sẽ chờ trên đó hàng phút.
   // VI: Một câu trả lời là một khung, nên khi mạng chậm, câu dài cũng im lặng tới khi về đủ, và cắt đi thì chỉ phải tải lại từ
   // VI: đầu. Vì vậy khi có lệnh chờ trong im lặng, điện thoại thử một kết nối thứ hai: cũng không tới được máy tính thì kết nối
   // VI: đầu đã chết. Nếu tới được thì chờ tiếp, tối đa LONGEST_MS, và máy tính được hỏi một câu mà nó trả lời ngay, bằng lời từ
   // VI: chối, để không cắt một lệnh chạy lâu ở đó. Vừa cắt xong mà lại phải cắt thì cả hai được thêm thời gian.
   private check(since = Date.now()) {
      const { socket, channel } = this;
      if (this.checking || this.stopped || !socket || !channel) return;
      if (since - this.cutAt > FORGET_MS) this.cuts = 0;
      const patience = 2 ** this.cuts;
      const after = (time: number, silent: () => void) => {
         this.checking = setTimeout(() => {
            this.checking = undefined;
            if (this.socket === socket && this.heard < since) silent();
            else if (this.waiting.size) this.check();
         }, time);
      };
      after(SILENCE_MS, () => {
         socket.send(channel.seal({ type: 'call', id: this.next++, method: 'ping', args: [] }));
         let reached = false;
         const second = new WebSocket(socket.url);
         second.onopen = () => {
            reached = true;
            second.close();
         };
         after(SILENCE_MS * patience, () => {
            second.close();
            if (reached && Date.now() - since < LONGEST_MS * patience) return this.check(since);
            this.cuts = Math.min(this.cuts + 1, 3);
            this.cutAt = Date.now();
            this.drop(socket);
            socket.close();
            void this.connect();
         });
      });
   }

   // For an app that is away, where no timer of this class runs: asked now and then from outside, it says whether to go on with this
   // connection. A computer that was silent since the last time is asked for any word; one still silent the time after is gone.
   // VI: Dành cho app đang ở nền, nơi không hẹn giờ nào của lớp này chạy: được hỏi từ ngoài theo từng đợt, nó cho biết có tiếp tục kết nối này
   // VI: không. Máy tính im lặng từ lần trước thì được hỏi một lời bất kỳ; tới lần sau vẫn im thì coi như đã mất.
   pulse(): boolean {
      if (this.status === 'refused') return true;
      if (this.status === 'connecting') return Date.now() - this.triedAt < TRY_MS;
      const { socket, channel, askedAt } = this;
      if (!socket || !channel || (askedAt && this.heard < askedAt)) return false;
      this.askedAt = Date.now();
      if (this.askedAt - this.heard > SILENCE_MS) socket.send(channel.seal({ type: 'call', id: this.next++, method: 'ping', args: [] }));
      else this.askedAt = 0;
      return true;
   }

   close() {
      this.stopped = true;
      clearTimeout(this.retry);
      clearTimeout(this.checking);
      this.socket?.close();
   }
}
