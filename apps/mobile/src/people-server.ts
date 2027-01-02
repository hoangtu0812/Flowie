// The phone's own session with the Flowie server, for chat between people (DTD-2336): the one place that has it, as people.ts of Desktop. It goes to the
// server directly, never through a paired computer, so chat works while the computers are off. The person signs in on the page of the phone's own browser,
// and the app gets a code only its own verifier can turn into a session. Both tokens live in the phone's safe store, on this phone only. Nothing connects
// before the person signs in, and nothing is left after they sign out. No token, address, name or message is ever written to a log.
// VI: Phiên riêng của điện thoại với máy chủ Flowie, cho chat giữa người với người (DTD-2336): nơi duy nhất giữ phiên, như people.ts của Desktop. Nó đi
// VI: thẳng tới máy chủ, không bao giờ qua máy tính đã ghép, nên chat dùng được khi máy tính tắt. Người dùng đăng nhập trên trang của trình duyệt trong
// VI: máy, và app nhận một mã mà chỉ verifier của chính nó đổi được thành phiên. Hai token nằm trong kho an toàn, chỉ trên máy này. Không có gì kết nối
// VI: trước khi người dùng đăng nhập, và không còn gì sau khi họ đăng xuất. Không bao giờ ghi token, địa chỉ, tên hay tin nhắn vào log.
import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { openAuthSessionAsync } from 'expo-web-browser';
import { fetch } from 'expo/fetch';
import { AppState, Platform } from 'react-native';
import type { PeopleState } from './people-calls';
import { DOES, flowieAddress } from './people-does.generated';
import { PICTURE, safeFileName, type PeopleAnswer, type PeopleEvent, type Person } from './people-text.generated';
import { randomBytes, toBase64 } from './protocol';
import { language } from './words';

const KEY = 'flowie.people';
// `WHEN_UNLOCKED` would fail while the app goes on behind the lock screen. VI: `WHEN_UNLOCKED` sẽ hỏng khi app còn chạy sau màn hình khoá.
export const SAFE = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const BACK = 'flowie://signed-in';
const AGENT = `Flowie AI, ${Platform.OS === 'ios' ? 'iOS' : 'Android'}`;
const RETRY_MS = 1000;
const PATIENCE = 30_000;
// For a file of up to 10 MB on a slow line. VI: Cho một tệp tới 10 MB trên đường truyền chậm.
const FILE_PATIENCE = 300_000;
const FILE_MOST = 10 * 1024 * 1024;
const BEAT = 25_000;
// How long a sign-out waits for a refresh under way. VI: Đăng xuất chờ một lần làm mới đang chạy trong bao lâu.
const FAREWELL = 3000;
const CLOSED = -1;

// What went wrong, for the person, in both languages. VI: Chuyện gì đã xảy ra, nói với người dùng bằng cả hai ngôn ngữ.
export class Problem extends Error {
   constructor(readonly vi: string, readonly en: string) {
      super(en);
   }
}
export class Failed extends Error {
   constructor(readonly status: number, message = '') {
      super(message);
   }
}

// `attempt` names the one renewal that the refresh token is used for. VI: `attempt` là tên của lần làm mới duy nhất mà refresh token được dùng.
type Session = { access: string; refresh: string; attempt?: string };
type Saved = { address: string; session?: Session; workspace?: string };
// One sign-in, from the session given to its end. An answer that comes for an earlier one is dropped. VI: Một lần đăng nhập, từ lúc có phiên tới lúc kết thúc. Câu trả lời tới cho lần trước đó thì bỏ.
export type Life = {
   address: string;
   session: Session;
   me?: Person & { email?: string };
   workspace?: { id: string; slug: string; name: string };
   // Every workspace of the account, the one above first. VI: Mọi workspace của tài khoản, cái ở trên đứng đầu.
   places: string[];
   single?: boolean;
   groups: Set<string>;
   stop: AbortController;
   renewing?: Promise<void>;
   renewed: number;
   socket?: WebSocket;
   // Gives up the socket, with the code it closed with. VI: Bỏ socket, kèm mã lúc nó đóng.
   lost?: (code: number) => void;
   presence?: ReturnType<typeof setInterval>;
   again?: ReturnType<typeof setTimeout>;
   tries: number;
   // Times in a row the socket was refused for the session. VI: Số lần liên tiếp socket bị từ chối vì phiên.
   refused: number;
};
let life: Life | undefined;
let saved: Saved = { address: '' };
let state: PeopleState = { stage: 'off', address: '', online: false };
let leaving: Promise<unknown> = Promise.resolve();
let heard: { state: (state: PeopleState) => void; event: (event: PeopleEvent) => void } = { state: () => {}, event: () => {} };
// What the person wrote, kept over the end of the app by people-kept.ts. VI: Những gì người dùng đã viết, được people-kept.ts giữ lại khi app tắt.
export const kept = { open: async (_owner: string) => {}, clear: async () => {} };

// One at a time, so an older record never lands on a newer one. VI: Ghi lần lượt, để bản ghi cũ không đè lên bản mới.
let saving: Promise<void> = Promise.resolve();
const save = (change: Partial<Saved>) => {
   saved = { ...saved, ...change };
   return (saving = saving.catch(() => {}).then(() => SecureStore.setItemAsync(KEY, JSON.stringify(saved), SAFE)));
};
function set(change: Partial<PeopleState>) {
   state = { ...state, ...change };
   heard.state(state);
}

// Bytes are read here as well, so the time it may take covers all of the answer. No cookie of the phone goes along or is kept, and a redirect is refused: the
// token would go with it. VI: Nội dung cũng được đọc tại đây, nên thời hạn tính cho cả câu trả lời. Không cookie nào của máy đi kèm hay được lưu, và việc bị
// VI: chuyển hướng thì từ chối: token sẽ đi theo.
type Sent = { method?: string; headers?: Record<string, string>; body?: string | Uint8Array<ArrayBuffer>; file?: boolean; ms?: number; stop?: AbortSignal };
type Got = { status: number; ok: boolean; text: string; bytes?: Uint8Array<ArrayBuffer>; type: string; name: string };
async function send(address: string, path: string, { method = 'GET', headers, body, file, ms = PATIENCE, stop }: Sent = {}): Promise<Got | undefined> {
   const abort = new AbortController();
   let end = () => {};
   const over = new Promise<undefined>((done) => (end = () => (abort.abort(), done(undefined))));
   const timer = setTimeout(end, ms);
   if (stop?.aborted) end();
   stop?.addEventListener('abort', end);
   const work = (async () => {
      const answer = await fetch(`${address}/api/v1${path}`, { method, body, credentials: 'omit', redirect: 'error', signal: abort.signal, headers: { 'user-agent': AGENT, ...headers } });
      const whole = file && answer.ok;
      return {
         status: answer.status,
         ok: answer.ok,
         text: whole ? '' : await answer.text(),
         bytes: whole ? new Uint8Array(await answer.arrayBuffer()) : undefined,
         type: answer.headers.get('content-type')?.split(';')[0]!.trim().toLowerCase() ?? '',
         name: /filename="([^"]*)"/.exec(answer.headers.get('content-disposition') ?? '')?.[1] ?? '',
      };
   })().catch(() => undefined);
   try {
      return await Promise.race([work, over]);
   } finally {
      clearTimeout(timer);
      stop?.removeEventListener('abort', end);
   }
}
const post = (address: string, path: string, given: unknown, ms?: number) => send(address, path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(given), ms });
const read = <T>(text: string): { data?: T; meta?: unknown; message?: unknown } | undefined => {
   try {
      return text ? JSON.parse(text) : {};
   } catch {
      return undefined;
   }
};
const sessionIn = (got?: Got): Session | undefined => {
   const data = got?.ok ? read<{ accessToken?: unknown; refreshToken?: unknown }>(got.text)?.data : undefined;
   return typeof data?.accessToken === 'string' && typeof data.refreshToken === 'string' ? { access: data.accessToken, refresh: data.refreshToken } : undefined;
};

// The refresh token works for one renewal, so one runs at a time and the new token is in the safe store before anything goes on. When the answer is lost, the same
// token with the same `attempt` gets the same new token, however late; with another `attempt` the server takes it for a stolen one and ends the session. So the
// attempt is stored before it is sent, each time, as the write before may have failed. A 401 of this one request is the only sign that the session has ended: a
// server that is away or broken says nothing about it.
// VI: Refresh token chỉ dùng cho một lần làm mới, nên mỗi lúc chỉ làm mới một lần và token mới nằm trong kho an toàn rồi mọi việc mới đi tiếp. Mất câu trả lời
// VI: thì gửi lại đúng token đó với đúng `attempt` đó sẽ nhận lại đúng token mới, dù muộn bao lâu; `attempt` khác thì máy chủ coi là token bị trộm và kết thúc
// VI: phiên. Vì vậy `attempt` được lưu trước mỗi lần gửi, do lần ghi trước có thể đã hỏng. 401 của đúng yêu cầu này là dấu hiệu duy nhất cho thấy phiên đã hết:
// VI: máy chủ mất hoặc lỗi thì không nói lên điều đó.
const renew = (one: Life) =>
   (one.renewing ??= (async () => {
      if (life !== one) throw new Failed(CLOSED);
      one.session = { ...one.session, attempt: one.session.attempt ?? urlSafe(randomBytes(32)) };
      const { refresh: refreshToken, attempt } = one.session;
      await save({ session: one.session }).catch(() => {
         throw new Failed(0);
      });
      const got = await post(one.address, '/auth/refresh', { refreshToken, attempt });
      const session = sessionIn(got);
      if (session) {
         one.session = session;
         one.renewed++;
         if (life === one) await save({ session });
         return;
      }
      if (got?.status === 401 && life === one) void leave(true);
      throw new Failed(got?.status === 401 ? CLOSED : 0);
   })().finally(() => (one.renewing = undefined)));

// shortcut: the phone's network sends a request a second time by itself when a connection it used before dies without an answer. So what the server did just
// before it died may be done twice; use a key of the request once the server takes one for more than messages.
// VI: shortcut: phần mạng của điện thoại tự gửi lại yêu cầu khi một kết nối dùng lại đứt mà chưa có câu trả lời. Nên việc máy chủ vừa làm xong ngay trước lúc
// VI: đứt có thể bị làm hai lần; dùng khoá của yêu cầu khi máy chủ nhận khoá cho cả việc khác ngoài gửi tin.
type Given = { method?: string; body?: unknown; form?: { type: string; bytes: Uint8Array<ArrayBuffer> }; file?: boolean };
export type Fetched = { bytes: Uint8Array<ArrayBuffer>; type: string; name: string };
export async function ask<T>(one: Life, path: string, { method, body, form, file }: Given = {}): Promise<{ data: T; meta?: unknown }> {
   const here = () => {
      if (life !== one) throw new Failed(CLOSED);
   };
   for (let first = true; ; first = false) {
      await one.renewing?.catch(() => {});
      here();
      const { renewed } = one;
      const got = await send(one.address, path, {
         method,
         file,
         stop: one.stop.signal,
         ms: form || file ? FILE_PATIENCE : PATIENCE,
         headers: { cookie: `flowie_access=${one.session.access}`, ...(form ? { 'content-type': form.type } : body !== undefined && { 'content-type': 'application/json' }) },
         body: form?.bytes ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
      here();
      if (!got) throw new Failed(0);
      if (got.status === 401 && first) {
         // Another request may have renewed it meanwhile. VI: Trong lúc đó có thể yêu cầu khác đã làm mới phiên.
         if (renewed === one.renewed) await renew(one);
         continue;
      }
      if (got.bytes) return { data: { bytes: got.bytes, type: got.type, name: got.name } satisfies Fetched as T };
      const said = read<T>(got.text);
      // A page of something on the way, like a proxy, is no answer of the server. VI: Trang của thứ gì đó ở giữa đường, như proxy, không phải câu trả lời của máy chủ.
      if (!said) throw new Failed(0);
      if (!got.ok) throw new Failed([502, 503, 504].includes(got.status) ? 0 : got.status, typeof said.message === 'string' ? said.message.slice(0, 300) : '');
      return said as { data: T };
   }
}

// Whether a Flowie server answers there, and lets a phone sign in; it is asked nothing about the person. VI: Ở đó có máy chủ Flowie trả lời không, và có cho điện thoại đăng nhập không; không hỏi gì về người dùng.
async function reach(address: string) {
   const got = await send(address, '/auth/providers', { ms: PATIENCE / 2 });
   if (!got) return 'lost';
   const data = read<{ password?: { enabled?: unknown }; app?: { enabled?: unknown } }>(got.text)?.data;
   if (typeof data?.password?.enabled !== 'boolean') return got.status >= 500 ? 'lost' : 'other';
   return data.app?.enabled === true ? 'there' : 'old';
}

function begin(address: string, session: Session) {
   const one: Life = { address, session, stop: new AbortController(), renewed: 0, tries: 0, refused: 0, groups: new Set(), places: [] };
   life = one;
   set({ stage: 'opening', address, online: false, ended: undefined, wrong: undefined, me: undefined });
   void enter(one);
   // The person counts as online while the app is in front. VI: Người dùng được tính là online khi app đang ở phía trước.
   one.presence = setInterval(() => state.online && AppState.currentState === 'active' && void ask(one, '/auth/presence', { method: 'POST' }).catch(() => {}), 60_000);
}

// Opens Chat, and opens it again after any loss: who the person is, their workspace, then the socket. VI: Mở Chat, và mở lại sau mọi lần mất kết nối: người dùng là ai, workspace của họ, rồi tới socket.
async function enter(one: Life) {
   try {
      if (one.refused > 1) {
         one.refused = 0;
         await renew(one);
      }
      const [{ data: me }, { data: memberships }] = await Promise.all([ask<Person & { email?: string }>(one, '/users/me'), ask<{ workspace: { id: string; slug: string; name: string } }[]>(one, '/workspaces/me')]);
      const places = memberships.map(({ workspace }) => workspace);
      const place = places.find(({ slug }) => slug === saved.workspace) ?? places[0];
      one.me = { id: me.id, name: me.name, email: me.email };
      one.workspace = place && { id: place.id, slug: place.slug, name: place.name };
      one.places = [...new Set([place, ...places].flatMap((one) => one?.id ?? []))];
      await kept.open(`${one.address} ${me.id}`);
      if (life !== one) return;
      void save({ workspace: place?.slug }).catch(() => {});
      set({ stage: place ? 'open' : 'empty', online: true, me: one.me });
      if (!place) return later(one);
      // A network that lets requests through but no socket still gets the news here, only slower. VI: Mạng cho yêu cầu đi qua mà chặn socket thì vẫn có tin mới ở đây, chỉ chậm hơn.
      heard.event({ type: 'again' });
      listen(one);
   } catch (cause) {
      if (life !== one || (cause instanceof Failed && cause.status === CLOSED)) return;
      set({ online: false, ...(state.stage !== 'open' && { stage: 'failed' }) });
      later(one);
   }
}
// Growing pauses with some chance in them, so a server that comes back is not asked by everyone at once. VI: Khoảng chờ tăng dần và có phần ngẫu nhiên, để máy chủ vừa trở lại không bị mọi máy hỏi cùng lúc.
function later(one: Life) {
   clearTimeout(one.again);
   one.again = setTimeout(() => void enter(one), Math.min(RETRY_MS * 30, RETRY_MS * 2 ** one.tries++) * (1 + Math.random() / 2));
}
function comeBack(one: Life) {
   clearTimeout(one.again);
   one.tries = 0;
   void enter(one);
}
export const reopen = () => void (life && !life.socket && comeBack(life));
// A line that was open before the phone put the app to sleep is most likely dead, and says nothing of it. VI: Đường truyền mở từ trước khi điện thoại cho app ngủ nhiều khả năng đã chết, mà không báo gì.
let away = false;
AppState.addEventListener('change', (now) => {
   if (now === 'background') away = true;
   if (now !== 'active' || !away) return;
   away = false;
   if (!life) return;
   life.lost?.(0);
   comeBack(life);
});

function listen(one: Life) {
   if (one.socket) return;
   // React Native's own third value, which the web's has not. VI: Tham số thứ ba riêng của React Native, bản của web không có.
   const Socket = WebSocket as unknown as new (url: string, protocols: string[], options: { headers: Record<string, string> }) => WebSocket;
   const socket = (one.socket = new Socket(`${one.address.replace(/^http/, 'ws')}/api/v1/notifications/stream?${new URLSearchParams({ workspaceId: one.workspace!.id })}`, [], { headers: { Cookie: `flowie_access=${one.session.access}`, 'User-Agent': AGENT } }));
   const { renewed } = one;
   let beat: ReturnType<typeof setInterval> | undefined;
   let since = 0;
   let alive = true;
   socket.onopen = () => {
      since = Date.now();
      beat = setInterval(() => {
         // Not even the last ping was answered. VI: Ngay cả lần ping trước cũng không có trả lời.
         if (!alive) return one.lost!(0);
         alive = false;
         socket.send('ping');
      }, BEAT);
      // Sent between the reading above and now, it would be missed. VI: Tin được gửi giữa lần đọc ở trên và lúc này sẽ bị lỡ.
      if (life === one) heard.event({ type: 'again' });
   };
   socket.onmessage = ({ data }: { data: unknown }) => {
      alive = true;
      if (life !== one || typeof data !== 'string') return;
      const event = read(data) as Exclude<PeopleEvent, { type: 'again' }> | undefined;
      // The same channel carries the notices of the Inbox, with their words; they are not for here. VI: Cùng kênh này còn mang thông báo Inbox kèm nội dung; chúng không dành cho nơi này.
      if (typeof event?.type !== 'string' || !event.type.startsWith('chat.') || typeof event.conversationId !== 'string') return;
      const { type, conversationId, messageId, seq, authorId, userId, muted, mentioned } = event;
      heard.event({ type, conversationId, messageId, seq, authorId, userId, muted, mentioned });
   };
   const lost = (one.lost = (code: number) => {
      clearInterval(beat);
      if (life !== one || one.socket !== socket) return;
      one.socket = one.lost = undefined;
      socket.close();
      if (since && Date.now() - since > 10_000) one.tries = one.refused = 0;
      // The session the socket was opened with ran out, which happens every quarter of an hour: renewed, it opens again at once. The server also closes
      // every socket of a person who signs out on one device, so it does not say that this session is over.
      // VI: Phiên dùng để mở socket đã quá hạn, việc này xảy ra mỗi mười lăm phút: làm mới rồi mở lại ngay. Máy chủ cũng đóng mọi socket của một người khi họ
      // VI: đăng xuất ở một thiết bị, nên điều này không nói là phiên này đã hết.
      if (code === 4401 && since && !one.refused && renewed === one.renewed) {
         one.refused = 1;
         return void renew(one).then(() => life === one && comeBack(one), () => life === one && (set({ online: false }), later(one)));
      }
      one.refused = code === 4401 ? one.refused + 1 : 0;
      // No right in that workspace: asked again at the slowest pace. VI: Không có quyền ở workspace đó: hỏi lại theo nhịp chậm nhất.
      if (code === 4403) one.tries = 5;
      set({ online: false });
      later(one);
   });
   socket.onclose = ({ code }) => lost(code ?? 0);
   socket.onerror = () => lost(0);
}

// ---- Signing in. VI: Đăng nhập.

const urlSafe = (bytes: Uint8Array) => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// What only this app knows of the sign-in under way. It is never saved, so a code that comes after Android ended the app is of no use to anyone.
// VI: Những gì chỉ app này biết về lần đăng nhập đang diễn ra. Không bao giờ được lưu, nên mã tới sau khi Android đã tắt app thì không ai dùng được.
let pending: { address: string; verifier: string; state: string } | undefined;
let taken: string | undefined;
let dropped: string | undefined;
let connecting = false;
const INTERRUPTED = { vi: 'Lần đăng nhập vừa rồi bị ngắt vì điện thoại đã đóng app. Hãy đăng nhập lại.', en: 'The last sign-in was cut off because the phone closed the app. Sign in again.' };

// Asks the server who it is before the browser opens, so a wrong address is told where it was typed. What was written before stays: people-kept.ts gives it to
// nobody but the account it belongs to. `still`: whether the person is still on the page; the browser does not open over another one.
// VI: Hỏi máy chủ là ai trước khi mở trình duyệt, để địa chỉ sai được báo ngay chỗ vừa gõ. Những gì đã viết trước đó vẫn giữ: people-kept.ts chỉ trả nó cho
// VI: đúng tài khoản. `still`: người dùng còn ở trang này không; trình duyệt không mở đè lên trang khác.
export async function connect(typed: string, still = () => true) {
   if (connecting || life) return;
   connecting = true;
   try {
      const address = flowieAddress(typed);
      await leaving;
      const found = await reach(address);
      if (found === 'lost') throw new Problem('Không kết nối được máy chủ này.', 'This server cannot be reached.');
      if (found === 'other') throw new Problem('Địa chỉ này không phải máy chủ Flowie.', 'This address is not a Flowie server.');
      if (found === 'old') throw new Problem('Máy chủ này cần được cập nhật thì điện thoại mới đăng nhập được.', 'This server has to be updated before a phone can sign in.');
      if (!still()) return;
      await save({ address });
      const verifier = urlSafe(randomBytes(32));
      const mine = (pending = { address, verifier, state: urlSafe(randomBytes(32)) });
      const challenge = urlSafe(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, new TextEncoder().encode(verifier))));
      // `ended` stays until someone is signed in: without it, giving up here reads as a sign-out, and what was not sent would go.
      // VI: `ended` còn đó tới khi có người đăng nhập: thiếu nó thì bỏ cuộc ở đây bị hiểu là đăng xuất, và những gì chưa gửi sẽ mất.
      set({ stage: 'signing', address, wrong: undefined });
      void openAuthSessionAsync(`${address}/auth/app?${new URLSearchParams({ challenge, state: mine.state, lang: language() })}`, BACK).then(
         (how) => {
            if (how.type === 'success') return signedIn(how.url);
            // Android also says so when the app merely comes to the front, and the code may still be on its way; it is taken later as well.
            // VI: Android cũng báo như vậy khi app chỉ vừa ra phía trước, và mã có thể còn đang tới; tới muộn hơn thì vẫn nhận.
            setTimeout(() => pending === mine && state.stage === 'signing' && set({ stage: 'off' }), 700);
         },
         () => pending === mine && ((pending = undefined), set({ stage: 'off', wrong: { vi: 'Không mở được trình duyệt trên điện thoại này.', en: 'No browser opened on this phone.' } }))
      );
   } finally {
      connecting = false;
   }
}
// Nobody waits for it any more; the page of the browser may stay open, and its code is then refused. VI: Không còn chờ nữa; trang trong trình duyệt có thể vẫn mở, và mã của nó khi đó bị từ chối.
export function cancel() {
   dropped = pending?.state;
   pending = undefined;
   if (state.stage === 'signing') set({ stage: 'off' });
}

// The address the browser comes back with, from whichever way it reaches the app first. Any app or page can open such an address, so only the one that has the
// state of this sign-in counts. VI: Địa chỉ trình duyệt mang về, tới app theo đường nào trước cũng được. App hay trang nào cũng mở được địa chỉ như vậy, nên
// VI: chỉ tính địa chỉ mang đúng state của lần đăng nhập này.
// True when the sign-in it belongs to was lost with the app, so the page can say so. VI: Trả true khi lần đăng nhập của nó đã mất cùng app, để trang nói rõ điều đó.
export function signedIn(url: string): true | void {
   if (!url.startsWith(`${BACK}?`) || url === taken) return;
   const given = new URLSearchParams(url.slice(BACK.length + 1));
   const code = given.get('code');
   if (!pending) {
      if (life || state.stage !== 'off' || !code || given.get('state') === dropped) return;
      set({ wrong: INTERRUPTED });
      return true;
   }
   if (!code || given.get('state') !== pending.state) return;
   taken = url;
   const { address, verifier } = pending;
   pending = undefined;
   set({ stage: 'opening', address });
   void (async () => {
      const mine = leaving;
      const got = await post(address, '/auth/app/token', { code, verifier });
      const session = sessionIn(got);
      // Another way was taken meanwhile. VI: Trong lúc đó đã đi hướng khác.
      if (life || mine !== leaving || state.stage !== 'opening') return void (session && post(address, '/auth/logout', { refreshToken: session.refresh }, 5000));
      if (!session) return set({ stage: 'off', wrong: got && got.status < 500 ? { vi: 'Lần đăng nhập này không còn hiệu lực. Hãy đăng nhập lại.', en: 'This sign-in is no longer valid. Sign in again.' } : { vi: 'Máy chủ không trả lời. Thử lại sau.', en: 'The server did not answer. Try again later.' } });
      await save({ address, session, workspace: undefined });
      begin(address, session);
   })();
}

// ---- Signing out. VI: Đăng xuất.

const FILES = () => new Directory(Paths.cache, 'people-files');
const within = (work: Promise<unknown> | undefined, ms: number) => Promise.race([Promise.resolve(work).catch(() => {}), new Promise((done) => setTimeout(done, ms))]);
// `ended`: the server ended the session; what was not sent is kept for the same person. Otherwise nothing of it stays on the phone, and the server is told to end
// it, with the newest token, so a refresh under way is waited for; the phone forgets the session even when the server does not answer.
// VI: `ended`: máy chủ đã kết thúc phiên; những gì chưa gửi được giữ cho đúng người đó. Còn lại thì không để gì của phiên trên điện thoại, và báo máy chủ kết
// VI: thúc phiên bằng token mới nhất, nên chờ lần làm mới đang chạy; điện thoại vẫn quên phiên kể cả khi máy chủ không trả lời.
function leave(ended?: boolean) {
   const one = life;
   life = pending = undefined;
   if (one) {
      clearTimeout(one.again);
      clearInterval(one.presence);
      one.stop.abort();
      one.socket?.close();
   }
   set({ stage: 'off', online: false, wrong: undefined, me: undefined, ended });
   return (leaving = (async () => {
      await save({ session: undefined, workspace: undefined }).catch(() => {});
      files.clear();
      try {
         if (FILES().exists) FILES().delete();
      } catch {
         // Emptied by the phone itself in time. VI: Điện thoại sẽ tự dọn khi tới lúc.
      }
      if (ended) return;
      await kept.clear().catch(() => {});
      if (!one) return;
      await within(one.renewing, FAREWELL);
      await post(one.address, '/auth/logout', { refreshToken: one.session.refresh }, 5000);
   })());
}
export const signOut = () => leave();

// ---- What the pages ask for. VI: Những gì các trang xin.

const files = new Map<string, Promise<File>>();
const place = (value: unknown) => {
   if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new Error('Not an id');
   return value;
};
// A file of a message in the app's own room for files that may go, read once in each run. VI: Tệp của một tin trong chỗ chứa tạm riêng của app, mỗi lần chạy chỉ tải một lần.
function fileOf(one: Life, id: unknown, what: 'preview' | 'download') {
   const key = `${place(id)}-${what}`;
   const there = files.get(key);
   if (there) return there;
   // What an earlier run left may be half a file. VI: Thứ lần chạy trước để lại có thể chỉ là nửa tệp.
   if (!files.size && FILES().exists) FILES().delete();
   const work = bring(one, id, what, new Directory(FILES(), key));
   files.set(key, work);
   work.catch(() => files.delete(key));
   return work;
}
async function bring(one: Life, id: unknown, what: 'preview' | 'download', room: Directory) {
   const { data } = await ask<Fetched>(one, `/attachments/${place(id)}/${what}`, { file: true });
   if (what === 'preview' && !PICTURE.test(data.type)) throw new Failed(415);
   room.create({ intermediates: true, idempotent: true });
   const file = new File(room, what === 'preview' ? 'picture' : safeFileName(data.name));
   await file.write(data.bytes);
   return file;
}
const OWN: typeof DOES = {
   upload: (one, id, file) => {
      if (!(file?.bytes instanceof Uint8Array) || !file.bytes.length || file.bytes.length > FILE_MOST) throw new Error('Not a file that can be sent');
      // Put together here: React Native makes no Blob of bytes. VI: Tự ghép ở đây: React Native không tạo Blob từ byte được.
      const line = `flowie-${urlSafe(randomBytes(18))}`;
      const clean = (words: unknown, most: number) => String(words ?? '').slice(0, most).replace(/[\r\n"]/g, (one) => encodeURIComponent(one));
      const parts = [new TextEncoder().encode(`--${line}\r\nContent-Disposition: form-data; name="file"; filename="${clean(file.name, 200) || 'file'}"\r\nContent-Type: ${clean(file.type, 100) || 'application/octet-stream'}\r\n\r\n`), file.bytes, new TextEncoder().encode(`\r\n--${line}--\r\n`)];
      const bytes = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
      parts.reduce((at, part) => (bytes.set(part, at), at + part.length), 0);
      return ask(one, `/chat/conversations/${place(id)}/files`, { method: 'POST', form: { type: `multipart/form-data; boundary=${line}`, bytes } });
   },
   picture: async (one, id) => ({ data: (await fileOf(one, id, 'preview')).uri }),
   // Shown by another app of the phone, or put in a folder the person chooses when none shows it. What could be installed is only ever saved.
   // VI: Do một app khác trên máy hiện ra, hoặc lưu vào thư mục người dùng chọn khi không app nào hiện được. Thứ cài đặt được thì chỉ được lưu.
   save: async (one, id) => {
      const file = await fileOf(one, id, 'download');
      if (life !== one) return { data: false };
      if (!/\.(apk|apks|xapk|aab)$/i.test(file.name) && (await File.canPreview(file).catch(() => false))) {
         await File.preview(file);
         return { data: true };
      }
      const folder = await Directory.pickDirectoryAsync().catch(() => undefined);
      if (!folder || life !== one) return { data: false };
      await folder.createFile(file.name, file.type || null).write(await file.bytes());
      return { data: true };
   },
};
const ALL = { ...DOES, ...OWN };

export const server = {
   do: async <T>(name: string, ...given: unknown[]): Promise<PeopleAnswer<T>> => {
      const one = life;
      if (!Object.hasOwn(ALL, name)) throw new Error(`Unknown operation ${name}`);
      if (!one?.workspace) return { status: CLOSED };
      try {
         return (await ALL[name]!(one, ...given)) as PeopleAnswer<T>;
      } catch (cause) {
         if (cause instanceof Failed) return { status: cause.status, ...(cause.message && { message: cause.message }) };
         throw cause;
      }
   },
   // The session of the last time goes on. VI: Phiên của lần trước đi tiếp.
   state: async (): Promise<PeopleState> => {
      const text = await SecureStore.getItemAsync(KEY, SAFE).catch(() => null);
      const before = text ? (read(text) as Saved | undefined) : undefined;
      if (before && !life && state.stage === 'off') {
         saved = before;
         state = { ...state, address: before.address };
         if (before.session) begin(before.address, before.session);
      }
      return state;
   },
   watch: async (_ids: string[]) => {},
   onState: (told: (state: PeopleState) => void) => void (heard.state = told),
   onEvent: (told: (event: PeopleEvent) => void) => void (heard.event = told),
   onShow: (_heard: (where: { conversationId: string; messageId?: string }) => void) => {},
};
