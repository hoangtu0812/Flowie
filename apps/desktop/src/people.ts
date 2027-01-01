// Chat between people (DTD-2419): the one place that has the session. The window asks for named things and gets plain data; no cookie, address
// to ask or other way to the server leaves this file. Nothing here connects before the person signs in, and nothing does after they sign out.
// The server gives a refresh cookie that works once, so one refresh runs at a time and the new cookie is on the disk before anything goes on.
// No address, name or message is ever written to a log.
// VI: Chat giữa người với người (DTD-2419): nơi duy nhất giữ phiên. Cửa sổ xin những việc có tên và nhận dữ liệu thường; không cookie, địa chỉ để
// VI: hỏi hay đường nào khác tới máy chủ ra khỏi file này. Không có gì kết nối trước khi người dùng đăng nhập, và không còn gì sau khi họ đăng xuất.
// VI: Cookie refresh máy chủ cấp chỉ dùng được một lần, nên mỗi lúc chỉ làm mới một lần và cookie mới nằm trên đĩa rồi mọi việc mới đi tiếp. Không
// VI: bao giờ ghi địa chỉ, tên hay tin nhắn vào log.
import { appendFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, clipboard, dialog, net, Notification, powerMonitor, session, shell, type BaseWindow } from 'electron';
import { flowieAddress } from './ai/flowie';
import { Problem } from './ai/git';
import { NOTICES, quiet } from './ai/notices';
import { PICTURE, safeFileName, titleOf, type ChatFile, type Conversation, type Known, type PeopleAnswer, type PeopleEvent, type Person, type TaskPlace } from './ai/people-text';
import type { Store } from './ai/store';
import type { PeopleState } from './ai/types';
import { sameServer } from './people-pages';
import { cancelSignIn, showSignIn, signIn, signingIn, signInLoads } from './people-sign-in';

const PARTITION = 'persist:flowie-people';
const RETRY_MS = Number(process.env.FLOWIE_PEOPLE_RETRY_MS) || 1000;
const PATIENCE = 30_000;
// For a file of up to 10 MB on a slow line. VI: Cho một tệp tới 10 MB trên đường truyền chậm.
const FILE_PATIENCE = 300_000;
const FILE_MOST = 10 * 1024 * 1024;
const READ_MOST = 1024 * 1024;
const BEAT = Number(process.env.FLOWIE_PEOPLE_BEAT_MS) || 25_000;
// How long a sign-out or a quit waits for a refresh under way. VI: Đăng xuất hoặc thoát app chờ một lần làm mới đang chạy trong bao lâu.
const FAREWELL = 3000;
const CLOSED = -1;

type Host = { store: Store; tell: (channel: string, value?: unknown) => void; show: () => void; window: () => BaseWindow; lang: () => 'vi' | 'en' };
let host: Host;
// One sign-in, from the session given to its end. An answer that comes for an earlier one is dropped. VI: Một lần đăng nhập, từ lúc có phiên tới lúc kết thúc. Câu trả lời tới cho lần trước đó thì bỏ.
type Life = {
   me?: Person & { email?: string };
   workspace?: { id: string; slug: string; name: string };
   // Every workspace of the account, the one above first. VI: Mọi workspace của tài khoản, cái ở trên đứng đầu.
   places: string[];
   // The server lists one workspace only, as before DTD-2434: a conversation begun in another would not be in the list. VI: Máy chủ chỉ liệt kê một workspace, như trước DTD-2434: cuộc tạo ở workspace khác sẽ không có trong danh sách.
   single?: boolean;
   stop: AbortController;
   // The refresh has its own, since a sign-out lets it end. VI: Lần làm mới có cái riêng, vì đăng xuất để nó chạy xong.
   last: AbortController;
   renewing?: Promise<void>;
   renewed: number;
   socket?: InstanceType<typeof net.WebSocket>;
   // Gives up the socket, with the code it closed with. VI: Bỏ socket, kèm mã lúc nó đóng.
   lost?: (code: number) => void;
   timers: NodeJS.Timeout[];
   again?: NodeJS.Timeout;
   tries: number;
   // Times in a row the socket was refused for the session. VI: Số lần liên tiếp socket bị từ chối vì phiên.
   refused: number;
   notices: Set<Notification>;
   // The groups seen so far: most of their messages give no notice, and need no question to the server. VI: Các nhóm đã biết: phần lớn tin của chúng không ra thông báo, nên không cần hỏi máy chủ.
   groups: Set<string>;
};
let life: Life | undefined;
// The address requests may go to; undefined means none may. VI: Địa chỉ mà yêu cầu được đi tới; undefined nghĩa là không nơi nào.
let server: string | undefined;
let state: PeopleState = { stage: 'off', address: '', online: false };
let leaving: Promise<void> = Promise.resolve();
// The conversations in sight while the window has the keys. VI: Các cuộc trò chuyện đang thấy khi cửa sổ đang nhận bàn phím.
let watched: string[] = [];

class Failed extends Error {
   constructor(readonly status: number, message = '') {
      super(message);
   }
}

// Checked again, since agents can write the settings file. VI: Kiểm tra lại, vì agent ghi được file cài đặt.
function saved() {
   const people = host.store.get().settings.people;
   try {
      return people && { ...people, address: flowieAddress(people.address) };
   } catch {
      return undefined;
   }
}
const save = (change: Partial<NonNullable<ReturnType<typeof saved>>>) =>
   host.store.update(({ settings }) => void (settings.people = { address: '', ...settings.people, ...change }));

function set(change: Partial<PeopleState>) {
   state = { ...state, ...change };
   host.tell('ai:people:state', state);
}
export const peopleState = () => state;
const tellEvent = (event: PeopleEvent) => host.tell('ai:people:event', event);

let made: Electron.Session | undefined;
function pages() {
   if (made) return made;
   made = session.fromPartition(PARTITION);
   made.setPermissionCheckHandler(() => false);
   made.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
   made.on('will-download', (event) => event.preventDefault());
   made.webRequest.onBeforeRequest(({ url, resourceType }, answer) =>
      answer({ cancel: !/^(?:about|blob|data|devtools):/.test(url) && !(server && (signingIn() ? signInLoads(server, url, resourceType) : sameServer(server, url))) })
   );
   return made;
}

export function startPeople(given: Host) {
   host = given;
   const before = saved();
   state = { stage: 'off', address: before?.address ?? '', online: false };
   // Up to 0.59.0 the web's own chat page lived here and kept things of its own. Only the cookies are of use now, so the session goes on.
   // VI: Tới bản 0.59.0, trang chat của web nằm ở đây và lưu dữ liệu riêng của nó. Giờ chỉ còn cookie là có ích, nên phiên vẫn tiếp tục.
   void Promise.all([pages().clearStorageData({ storages: ['filesystem', 'indexdb', 'localstorage', 'shadercache', 'serviceworkers', 'cachestorage'] }), pages().clearCache()]).catch(() => {});
   // A line that was open before the computer slept is most likely dead, and says nothing of it. VI: Đường truyền mở từ trước khi máy ngủ nhiều khả năng đã chết, mà không báo gì.
   powerMonitor.on('resume', () => {
      if (!life) return;
      life.lost?.(0);
      comeBack(life);
   });
   if (before?.signedIn) begin(before.address);
}

function begin(address: string) {
   server = address;
   const one: Life = { stop: new AbortController(), last: new AbortController(), renewed: 0, timers: [], tries: 0, refused: 0, notices: new Set(), groups: new Set(), places: [] };
   life = one;
   save({ signedIn: true });
   set({ stage: 'opening', address, online: false, ended: undefined, host: undefined, wrong: undefined, me: undefined });
   void enter(one);
   // The person counts as online as on the web: a window in sight, and somebody at the computer. VI: Người dùng được tính là online như trên web: cửa sổ đang thấy, và có người ở máy.
   one.timers.push(setInterval(() => {
      const window = host.window();
      if (state.online && !window.isDestroyed() && window.isVisible() && !window.isMinimized() && powerMonitor.getSystemIdleTime() < 300) void ask(one, '/auth/presence', { method: 'POST' }).catch(() => {});
   }, 60_000));
}

const fetchFrom = (path: string, init: RequestInit) => pages().fetch(`${server}/api/v1${path}`, { ...init, credentials: 'include' });

// A 401 of this one request is the only sign that the session has ended: a server that is away or broken says nothing about it. What waits
// goes on once the new cookie is on the disk, so a quick quit cannot leave the old one there.
// VI: 401 của đúng yêu cầu này là dấu hiệu duy nhất cho thấy phiên đã hết: máy chủ mất hoặc lỗi thì không nói lên điều đó. Những gì đang chờ đi tiếp
// VI: khi cookie mới đã nằm trên đĩa, nên thoát nhanh không để lại cookie cũ ở đó.
const renew = (one: Life) =>
   (one.renewing ??= (async () => {
      const answer = await fetchFrom('/auth/refresh', { method: 'POST', signal: AbortSignal.any([one.last.signal, AbortSignal.timeout(PATIENCE)]) }).catch(() => {
         throw new Failed(0);
      });
      await answer.text().catch(() => {});
      if (answer.status === 401 && life === one) void leave(true);
      if (!answer.ok) throw new Failed(answer.status === 401 ? CLOSED : 0);
      one.renewed++;
      await pages().cookies.flushStore();
   })().finally(() => (one.renewing = undefined)));

// shortcut: Chromium sends a request a second time by itself when a connection it used before dies without an answer, and has no switch for it. So what
// the server did just before it died may be done twice; use a key of the request once the server takes one for more than messages.
// VI: shortcut: Chromium tự gửi lại yêu cầu khi một kết nối dùng lại đứt mà chưa có câu trả lời, và không có công tắc tắt. Nên việc máy chủ vừa làm xong
// VI: ngay trước lúc đứt có thể bị làm hai lần; dùng khoá của yêu cầu khi máy chủ nhận khoá cho cả việc khác ngoài gửi tin.
// `file`: the answer is a file and comes back as one. VI: `file`: câu trả lời là một tệp và được trả về như tệp.
type Given = { method?: string; body?: unknown; form?: FormData; file?: boolean };
type Fetched = { bytes: Uint8Array; type: string; name: string };
async function ask<T>(one: Life, path: string, { method = 'GET', body, form, file }: Given = {}): Promise<{ data: T; meta?: unknown }> {
   const here = () => {
      if (life !== one) throw new Failed(CLOSED);
   };
   for (let first = true; ; first = false) {
      await one.renewing?.catch(() => {});
      here();
      const { renewed } = one;
      const answer = await fetchFrom(path, {
         method,
         signal: AbortSignal.any([one.stop.signal, AbortSignal.timeout(form || file ? FILE_PATIENCE : PATIENCE)]),
         ...(form && { body: form }),
         ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      }).catch(() => (here(), undefined));
      if (!answer) throw new Failed(0);
      if (answer.status === 401 && first) {
         // Another request may have renewed it meanwhile. VI: Trong lúc đó có thể yêu cầu khác đã làm mới phiên.
         if (renewed === one.renewed) await renew(one);
         continue;
      }
      if (file && answer.ok) {
         const bytes = await answer.arrayBuffer().catch(() => undefined);
         here();
         if (!bytes) throw new Failed(0);
         const { headers } = answer;
         const fetched: Fetched = { bytes: new Uint8Array(bytes), type: headers.get('content-type')?.split(';')[0]!.trim().toLowerCase() ?? '', name: /filename="([^"]*)"/.exec(headers.get('content-disposition') ?? '')?.[1] ?? '' };
         return { data: fetched as T };
      }
      const text = await answer.text().catch(() => undefined);
      here();
      if (text === undefined) throw new Failed(0);
      let said: { data?: T; meta?: unknown; message?: unknown } = {};
      try {
         said = text ? JSON.parse(text) : {};
      } catch {
         // A page of something on the way, like a proxy, is no answer of the server. VI: Trang của thứ gì đó ở giữa đường, như proxy, không phải câu trả lời của máy chủ.
         throw new Failed(0);
      }
      if (!answer.ok) throw new Failed([502, 503, 504].includes(answer.status) ? 0 : answer.status, typeof said.message === 'string' ? said.message.slice(0, 300) : '');
      return said as { data: T };
   }
}

// Whether a Flowie server answers there; it is asked nothing about the person. VI: Ở đó có máy chủ Flowie trả lời không; không hỏi gì về người dùng.
async function reach() {
   const answer = await fetchFrom('/auth/providers', { signal: AbortSignal.timeout(PATIENCE / 2) }).catch(() => undefined);
   if (!answer) return 'lost';
   const { data } = ((await answer.json().catch(() => ({}))) ?? {}) as { data?: { password?: { enabled?: unknown } } };
   return typeof data?.password?.enabled === 'boolean' ? 'there' : answer.status >= 500 ? 'lost' : 'other';
}

// Opens Chat, and opens it again after any loss: who the person is, their workspace, then the socket. VI: Mở Chat, và mở lại sau mọi lần mất kết nối: người dùng là ai, workspace của họ, rồi tới socket.
async function enter(one: Life) {
   try {
      if ((await reach()) !== 'there') throw new Failed(0);
      if (life !== one) return;
      if (one.refused > 1) {
         one.refused = 0;
         await renew(one);
      }
      const [{ data: me }, { data: memberships }] = await Promise.all([ask<Person & { email?: string }>(one, '/users/me'), ask<{ workspace: { id: string; slug: string; name: string } }[]>(one, '/workspaces/me')]);
      const places = memberships.map(({ workspace }) => workspace);
      const place = places.find(({ slug }) => slug === saved()?.workspace) ?? places[0];
      // The address tells two accounts of one person apart: for the window only, never for a log or a notice. VI: Email để phân biệt hai tài khoản của một người: chỉ cho cửa sổ, không vào nhật ký hay thông báo.
      one.me = { id: me.id, name: me.name, email: me.email };
      one.workspace = place && { id: place.id, slug: place.slug, name: place.name };
      one.places = [...new Set([place, ...places].flatMap((one) => one?.id ?? []))];
      save({ workspace: place?.slug });
      set({ stage: place ? 'open' : 'empty', online: true, me: one.me });
      if (!place) return later(one);
      // A network that lets requests through but no socket still gets the news here, only slower. VI: Mạng cho yêu cầu đi qua mà chặn socket thì vẫn có tin mới ở đây, chỉ chậm hơn.
      tellEvent({ type: 'again' });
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
export function reopenPeople() {
   if (state.stage === 'stopped') set({ stage: 'off', host: undefined });
   else if (life && !life.socket) comeBack(life);
}

function listen(one: Life) {
   if (one.socket) return;
   const socket = (one.socket = new net.WebSocket(`${server!.replace(/^http/, 'ws')}/api/v1/notifications/stream?${new URLSearchParams({ workspaceId: one.workspace!.id })}`, { session: pages(), useSessionCookies: true }));
   let beat: NodeJS.Timeout | undefined;
   let since = 0;
   let heard = true;
   socket.onopen = () => {
      since = Date.now();
      beat = setInterval(() => {
         // Not even the last ping was answered. VI: Ngay cả lần ping trước cũng không có trả lời.
         if (!heard) return one.lost!(0);
         heard = false;
         socket.send('ping');
      }, BEAT);
      // Sent between the reading above and now, it would be missed. VI: Tin được gửi giữa lần đọc ở trên và lúc này sẽ bị lỡ.
      tellEvent({ type: 'again' });
   };
   socket.onmessage = ({ data }: { data: unknown }) => {
      heard = true;
      if (life !== one || typeof data !== 'string') return;
      let event: Exclude<PeopleEvent, { type: 'again' }>;
      try {
         event = JSON.parse(data);
      } catch {
         return;
      }
      // The same channel carries the notices of the Inbox, with their words; they are not for here. VI: Cùng kênh này còn mang thông báo Inbox kèm nội dung; chúng không dành cho nơi này.
      if (typeof event?.type !== 'string' || !event.type.startsWith('chat.') || typeof event.conversationId !== 'string') return;
      const { type, conversationId, messageId, seq, authorId, userId, muted, mentioned } = event;
      tellEvent({ type, conversationId, messageId, seq, authorId, userId, muted, mentioned });
      if (type === 'chat.message.created') void notify(one, event).catch(() => {});
   };
   const lost = (one.lost = (code) => {
      clearInterval(beat);
      if (life !== one || one.socket !== socket) return;
      one.socket = one.lost = undefined;
      socket.close();
      if (since && Date.now() - since > 10_000) one.tries = one.refused = 0;
      // It does not say the session is over: the server closes every socket of a person who signs out on one computer.
      // VI: Mã này không nói phiên đã hết: máy chủ đóng mọi socket của một người khi họ đăng xuất ở một máy.
      one.refused = code === 4401 ? one.refused + 1 : 0;
      set({ online: false });
      later(one);
   });
   socket.onclose = ({ code }: { code: number }) => lost(code);
}

// For a direct message or a mention, when nobody is looking at that conversation. It names the conversation and the person, never the words.
// VI: Cho tin riêng hoặc khi được nhắc, lúc không ai nhìn vào cuộc đó. Nó nêu cuộc trò chuyện và người gửi, không bao giờ có nội dung.
async function notify(one: Life, { conversationId, messageId, authorId, muted, mentioned }: Exclude<PeopleEvent, { type: 'again' }>) {
   const settings = { ...NOTICES, ...host.store.get().settings.notifications };
   const may = () => life === one && !watched.includes(conversationId) && settings.people && !quiet(settings) && Notification.isSupported();
   if (authorId === one.me?.id || (!mentioned && (muted || one.groups.has(conversationId))) || !may()) return;
   const { data } = await ask<Conversation>(one, `/chat/conversations/${encodeURIComponent(conversationId)}`);
   if (data.kind === 'group') one.groups.add(conversationId);
   if ((data.kind === 'group' && !mentioned) || !may()) return;
   const vi = host.lang() === 'vi';
   const author = data.members.find(({ id }) => id === authorId)?.name ?? '';
   const notice = new Notification({ title: titleOf(data, one.me?.id), body: data.kind === 'direct' ? (vi ? 'Đã nhắn cho bạn' : 'Sent you a message') : vi ? `${author} nhắc bạn` : `${author} mentioned you` });
   // For tests, as in ai/notices.ts. VI: Cho bài thử, như trong ai/notices.ts.
   if (process.env.FLOWIE_NOTIFY_LOG) appendFileSync(process.env.FLOWIE_NOTIFY_LOG, `${JSON.stringify({ title: notice.title, body: notice.body })}\n`);
   one.notices.add(notice);
   notice.on('close', () => one.notices.delete(notice));
   notice.on('click', () => {
      one.notices.delete(notice);
      if (life !== one) return;
      host.show();
      host.tell('ai:people:show', { conversationId, messageId });
   });
   notice.show();
}

// Asks the server who it is before anything is kept, so a wrong address is told where it was typed.
// VI: Hỏi máy chủ là ai trước khi lưu gì, để địa chỉ sai được báo ngay chỗ vừa gõ.
let connecting = false;
export async function connectPeople(typed: string) {
   if (signingIn()) return showSignIn();
   if (connecting) return;
   connecting = true;
   try {
      const address = flowieAddress(typed);
      if (life || saved()?.address !== address) void leave();
      await leaving;
      server = address;
      const found = await reach();
      if (found !== 'there') {
         server = undefined;
         throw found === 'lost' ? new Problem('Không kết nối được máy chủ này.', 'This server cannot be reached.') : new Problem('Địa chỉ này không phải máy chủ Flowie.', 'This address is not a Flowie server.');
      }
      save({ address });
      set({ stage: 'signing', address, host: undefined, wrong: undefined });
      void signIn({ server: address, pages: pages(), parent: host.window(), lang: host.lang() }).then((how) => {
         if (how === 'in') return begin(address);
         leaving = wipe();
         if (typeof how === 'object') set({ stage: 'stopped', host: how.host });
         else set({ stage: 'off', ...(how === 'lost' && { wrong: { vi: 'Không tải được trang đăng nhập.', en: 'The sign-in page did not load.' } }) });
      });
   } finally {
      connecting = false;
   }
}
export const cancelPeople = cancelSignIn;

// Forgets the session and everything the partition kept. VI: Quên phiên và mọi thứ partition đã lưu.
async function wipe() {
   server = undefined;
   const kept = pages();
   await Promise.all([kept.clearStorageData(), kept.clearCache(), kept.closeAllConnections()]).catch(() => {});
   await kept.cookies.flushStore().catch(() => {});
}
const within = (work: Promise<unknown> | undefined, ms: number) => Promise.race([Promise.resolve(work).catch(() => {}), new Promise((done) => setTimeout(done, ms))]);

// `ended`: the server ended the session; the window keeps what was not sent for the same person. Otherwise the server is told to end it, with the
// newest cookie, so a refresh under way is waited for; the computer forgets the session even when the server does not answer.
// VI: `ended`: máy chủ đã kết thúc phiên; cửa sổ giữ những gì chưa gửi cho đúng người đó. Còn lại thì báo máy chủ kết thúc phiên, bằng cookie mới
// VI: nhất, nên chờ lần làm mới đang chạy; máy vẫn quên phiên kể cả khi máy chủ không trả lời.
function leave(ended?: boolean) {
   const one = life;
   life = undefined;
   if (one) {
      clearTimeout(one.again);
      one.timers.forEach(clearInterval);
      one.stop.abort();
      one.socket?.close();
      one.notices.forEach((notice) => notice.close());
   }
   save({ signedIn: false, workspace: undefined });
   set({ stage: 'off', online: false, host: undefined, wrong: undefined, me: undefined, ended });
   return (leaving = (async () => {
      if (one && !ended) {
         await within(one.renewing, FAREWELL);
         one.last.abort();
         await fetchFrom('/auth/logout', { method: 'POST', signal: AbortSignal.timeout(5000) }).catch(() => {});
      }
      await wipe();
   })());
}
export const signOutPeople = () => leave();
// Before the app quits: the cookie of a refresh under way has to reach the disk. VI: Trước khi app thoát: cookie của lần làm mới đang chạy phải xuống tới đĩa.
export const peopleAtRest = () => within(Promise.all([life?.renewing?.catch(() => {}), leaving]), FAREWELL);

export const watchPeople = (ids: unknown) => void (watched = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string').slice(0, 20) : []);

const place = (value: unknown) => {
   if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new Error('Not an id');
   return value;
};
const at = (conversation: unknown, more = '') => `/chat/conversations/${place(conversation)}${more}`;
const text = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : '');
const places = (values: unknown, most: number) => (Array.isArray(values) ? values.slice(0, most).map(place) : []);
const message = (id: unknown, more = '') => `/chat/messages/${place(id)}${more}`;
const written = (given: { content?: unknown; mentionIds?: unknown } | undefined) => ({ content: text(given?.content, 10_000), mentionIds: places(given?.mentionIds, 100) });
// Where something is asked for: the workspace of the conversation it is asked from, which may be another than the one this account opens. Without it,
// or from a server that does not name it, the one the account opens. The server checks who may read it.
// VI: Nơi xin việc: workspace của cuộc trò chuyện mà từ đó xin, có thể khác workspace tài khoản này mở. Không có, hoặc máy chủ không nêu tên,
// VI: thì là workspace tài khoản mở. Máy chủ kiểm tra ai được đọc.
const homeIn = (one: Life, id: unknown) => (id === undefined ? one.workspace!.id : place(id));
// A page of Flowie web. VI: Một trang của Flowie web.
const onWeb = (one: Life, slug: unknown, path: string) => `${server}/${encodeURIComponent(text(slug, 200) || one.workspace!.slug)}/${path}`;
// Everything the window may ask for. VI: Mọi thứ cửa sổ được phép xin.
const DOES: Record<string, (one: Life, ...given: any[]) => Promise<{ data: unknown; meta?: unknown }>> = {
   list: async (one) => {
      const from = (id: string) => ask<Conversation[]>(one, `/chat/conversations?workspaceId=${id}`);
      const { data } = await from(one.workspace!.id);
      data.forEach(({ id, kind }) => kind === 'group' && one.groups.add(id));
      // Nothing here tells nothing about the server. One that lists every workspace gives the same nothing for each of them, so a chat found
      // by another is the proof. VI: Danh sách trống không cho biết gì về máy chủ. Máy chủ liệt kê mọi workspace thì hỏi workspace nào cũng trống
      // VI: như nhau, nên tìm thấy chat khi hỏi một workspace khác là bằng chứng.
      one.single = data.length
         ? data.some(({ workspaceSlug }) => !workspaceSlug)
         : (await Promise.allSettled(one.places.slice(1).map(from))).some((answer) => answer.status === 'fulfilled' && answer.value.data.length > 0);
      return { data, meta: { only: one.single && one.places.length > 1 ? one.workspace!.name : undefined } };
   },
   unread: (one) => ask(one, `/chat/unread?workspaceId=${one.workspace!.id}`),
   conversation: (one, id) => ask(one, at(id)),
   messages: (one, id, from: Record<string, unknown> = {}) =>
      ask(one, at(id, `/messages?${new URLSearchParams(['before', 'after', 'around', 'limit'].flatMap((key) => (Number.isInteger(from[key]) ? [[key, String(from[key])]] : [])))}`)),
   message: (one, id) => ask(one, message(id)),
   send: (one, id, given) =>
      ask(one, at(id, '/messages'), { method: 'POST', body: { ...written(given), ...(given?.replyToId && { replyToId: place(given.replyToId) }), attachmentIds: places(given?.attachmentIds, 10), clientKey: place(given?.clientKey) } }),
   edit: (one, id, given) => ask(one, message(id), { method: 'PATCH', body: written(given) }),
   remove: (one, id) => ask(one, message(id), { method: 'DELETE' }),
   react: (one, id, emoji) => ask(one, message(id, '/reactions/toggle'), { method: 'POST', body: { emoji: text(emoji, 32) } }),
   // What the file is and what is in it, never where it lies: this process reads no file for the window. VI: Tệp là gì và có gì trong đó, không bao giờ là nó nằm đâu: tiến trình này không đọc tệp nào hộ cửa sổ.
   upload: (one, id, file) => {
      if (!(file?.bytes instanceof Uint8Array) || !file.bytes.length || file.bytes.length > FILE_MOST) throw new Error('Not a file that can be sent');
      const form = new FormData();
      form.append('file', new Blob([file.bytes], { type: text(file.type, 100) }), text(file.name, 200) || 'file');
      return ask<ChatFile>(one, at(id, '/files'), { method: 'POST', form });
   },
   takeBack: (one, id) => ask(one, `/attachments/${place(id)}`, { method: 'DELETE' }),
   picture: async (one, id) => {
      const { data } = await ask<Fetched>(one, `/attachments/${place(id)}/preview`, { file: true });
      if (!PICTURE.test(data.type)) throw new Failed(415);
      return { data: { bytes: data.bytes, type: data.type } };
   },
   // A small file as words, for the card in the message; one that is no text is refused, and stands there as a file.
   // VI: Tệp nhỏ dưới dạng chữ, cho thẻ trong tin; tệp không phải chữ thì bị từ chối, và hiện như một tệp.
   words: async (one, id) => {
      const { data } = await ask<Fetched>(one, `/attachments/${place(id)}/download`, { file: true });
      if (data.bytes.length > READ_MOST) throw new Failed(413);
      try {
         const words = new TextDecoder('utf-8', { fatal: true }).decode(data.bytes);
         if (!words.includes('\0')) return { data: words };
      } catch {
         // Not UTF-8. VI: Không phải UTF-8.
      }
      throw new Failed(415);
   },
   // The person says where it goes; it is never opened from here. VI: Người dùng chọn chỗ lưu; tệp không bao giờ được mở từ đây.
   save: async (one, id) => {
      const { data } = await ask<Fetched>(one, `/attachments/${place(id)}/download`, { file: true });
      const { filePath } = await dialog.showSaveDialog(host.window(), { defaultPath: join(app.getPath('downloads'), safeFileName(data.name)) });
      if (!filePath || life !== one) return { data: false };
      await writeFile(filePath, data.bytes).catch(() => {
         throw new Problem('Không ghi được tệp vào chỗ đã chọn.', 'The file could not be written there.');
      });
      // So Windows asks before it runs what came from somebody else, as with a browser's downloads. Some disks cannot keep the mark.
      // VI: Để Windows hỏi trước khi chạy thứ người khác gửi, như với tệp trình duyệt tải về. Có ổ đĩa không giữ được dấu này.
      if (process.platform === 'win32') await writeFile(`${filePath}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {});
      return { data: true };
   },
   // The search gives the newest, so a whole code is looked up as well. VI: Tìm kiếm trả kết quả mới nhất, nên mã đầy đủ còn được tra riêng.
   tasks: async (one, words, home) => {
      type Hit = { id: string; identifier: string; title: string };
      const query = text(words, 200).trim();
      if (!query) return { data: [] };
      const workspaceId = homeIn(one, home);
      const [exact, found] = await Promise.all([
         /^[a-z0-9][a-z0-9_-]*-\d+$/i.test(query) ? ask<Hit>(one, `/issues/lookup/${encodeURIComponent(query.toUpperCase())}?${new URLSearchParams({ workspaceId })}`).then(({ data }) => [data], () => []) : [],
         ask<{ id: string; title: string; subtitle: string }[]>(one, `/search?${new URLSearchParams({ workspaceId, query, kind: 'issue', limit: '6' })}`),
      ]);
      const all = [...exact, ...found.data.map(({ id, title, subtitle }) => ({ id, title, identifier: subtitle }))];
      return { data: [...new Map(all.map(({ id, identifier, title }) => [id, { id, identifier, title }])).values()] };
   },
   openTask: async (one, identifier, slug) => ({ data: await shell.openExternal(onWeb(one, slug, `issue/${place(identifier)}`)) }),
   copyLink: async (one, id, messageId, slug) => ({ data: clipboard.writeText(onWeb(one, slug, `chat/${place(id)}?message=${place(messageId)}`)) }),
   openProfile: async (one, id, slug) => ({ data: await shell.openExternal(onWeb(one, slug, `profiles/${place(id)}`)) }),
   // Without `id` in every conversation of the person. VI: Không có `id` thì tìm trong mọi cuộc trò chuyện của người dùng.
   search: async (one, words, id, home) => {
      const q = text(words, 200).trim();
      return q ? ask(one, `/chat/search?${new URLSearchParams({ workspaceId: homeIn(one, home), q, limit: '50', ...(id !== undefined && { conversationId: place(id) }) })}`) : { data: { conversations: [], messages: [] } };
   },
   files: (one, id, before) => ask(one, at(id, `/files?${new URLSearchParams({ limit: '30', ...(before !== undefined && { before: place(before) }) })}`)),
   linked: (one, id) => ask(one, at(id, '/issues')),
   common: (one, person, home) => ask(one, `/chat/conversations?${new URLSearchParams({ workspaceId: homeIn(one, home), withUserId: place(person) })}`),
   rename: (one, id, name) => ask(one, at(id), { method: 'PATCH', body: { name: text(name, 80).trim() || null } }),
   mute: (one, id, muted) => ask(one, at(id, '/mute'), { method: 'PUT', body: { muted: muted === true } }),
   add: (one, id, ids) => ask(one, at(id, '/members'), { method: 'POST', body: { userIds: places(ids, 100) } }),
   // The person themselves is a leaving. VI: Chính người dùng thì là rời nhóm.
   takeOut: (one, id, person) => ask(one, at(id, `/members/${place(person)}`), { method: 'DELETE' }),
   // Where this person may make a task, and who may do it there: a viewer or guest of a team can do neither. VI: Nơi người dùng tạo được task, và ai làm được ở đó: người chỉ xem hoặc khách của một nhóm thì không.
   taskPlaces: async (one, home) => {
      type Options = { projects: { id: string; name: string; teamId: string | null }[]; members: (Person & { teamRoles?: Record<string, string> })[] };
      const { data } = await ask<Options>(one, `/issues/options?${new URLSearchParams({ workspaceId: homeIn(one, home), allProjects: 'true' })}`);
      const works = (role?: string) => role !== 'VIEWER' && role !== 'GUEST';
      const mine = data.members.find(({ id }) => id === one.me!.id)?.teamRoles;
      return {
         data: data.projects.flatMap(({ id, name, teamId }): TaskPlace[] =>
            teamId && works(mine?.[teamId]) ? [{ id, name, teamId, people: data.members.filter(({ teamRoles }) => teamRoles?.[teamId] && works(teamRoles[teamId])).map((person) => ({ id: person.id, name: person.name })) }] : []
         ),
      };
   },
   createTask: async (one, given, home) => {
      const { data } = await ask<{ id: string; identifier: string }>(one, '/issues', {
         method: 'POST',
         body: {
            workspaceId: homeIn(one, home), teamId: place(given?.teamId), projectId: place(given?.projectId), title: text(given?.title, 500).trim(), description: text(given?.description, 20_000),
            ...(given?.assigneeId && { assigneeId: place(given.assigneeId) }), ...(/^\d{4}-\d\d-\d\d$/.test(given?.dueDate) && { dueDate: given.dueDate }),
         },
      });
      return { data: { id: data.id, identifier: data.identifier } };
   },
   link: (one, id, task) => ask(one, message(id, '/issues'), { method: 'POST', body: { issueId: place(task) } }),
   read: (one, id, seq) => ask(one, at(id, '/read'), { method: 'POST', body: { seq: Number(seq) } }),
   typing: (one, id) => ask(one, at(id, '/typing'), { method: 'POST' }),
   create: (one, ids, name, home) => ask(one, '/chat/conversations', { method: 'POST', body: { workspaceId: homeIn(one, home), userIds: places(ids, 100), name: text(name, 80).trim() || null } }),
   // The people of one workspace, or of all of this account's: each once, and `missing` when some workspaces did not answer.
   // Names only: the server's list has addresses and roles as well.
   // VI: Người của một workspace, hoặc của mọi workspace của tài khoản này: mỗi người một lần, và `missing` khi có workspace không trả lời.
   // VI: Chỉ lấy tên: danh sách của máy chủ còn có email và vai trò.
   people: async (one, home) => {
      const asked = home === undefined && !one.single ? one.places : [homeIn(one, home)];
      const answers = await Promise.allSettled(asked.map((id) => ask<(Omit<Known, 'at'> & { teams?: { role: string }[] })[]>(one, `/users?workspaceId=${id}`)));
      const all = new Map<string, Known>();
      answers.forEach((answer, index) => {
         if (answer.status === 'rejected') return;
         for (const { id, name, title, isOnline, teams } of answer.value.data) {
            if (id === one.me!.id || teams?.some(({ role }) => role === 'BOT')) continue;
            const known = all.get(id);
            if (known) known.at.push(asked[index]!);
            else all.set(id, { id, name, title: title ?? null, isOnline: !!isOnline, at: [asked[index]!] });
         }
      });
      const failed = answers.filter((answer) => answer.status === 'rejected');
      if (failed.length === answers.length) throw failed[0]!.reason;
      return { data: [...all.values()], meta: { missing: failed.length > 0 } };
   },
};
export async function doPeople(name: string, ...given: unknown[]): Promise<PeopleAnswer> {
   const one = life;
   if (!Object.hasOwn(DOES, name)) throw new Error(`Unknown operation ${name}`);
   if (!one?.workspace) return { status: CLOSED };
   try {
      return (await DOES[name]!(one, ...given)) as PeopleAnswer;
   } catch (cause) {
      if (cause instanceof Failed) return { status: cause.status, ...(cause.message && { message: cause.message }) };
      throw cause;
   }
}
