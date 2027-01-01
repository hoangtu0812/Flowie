// Chat between people as the window knows it (DTD-2419): the conversations, what is read of them, and what the person has written but the
// server has not taken. It holds no session and asks through named operations only (src/people.ts). The rules are Flowie web's
// (apps/web/features/chat/chat-store.ts), so both read and send alike.
// VI: Chat giữa người với người như cửa sổ biết (DTD-2419): các cuộc trò chuyện, phần đã đọc của chúng, và những gì người dùng đã viết mà máy chủ
// VI: chưa nhận. Nó không giữ phiên và chỉ xin qua các việc có tên (src/people.ts). Quy tắc theo Flowie web (apps/web/features/chat/chat-store.ts),
// VI: nên hai nơi đọc và gửi như nhau.
import { create } from 'zustand';
import { mentionsIn, mergeMessages, oneLine, titleOf, type ChatFile, type Conversation, type Known, type Message, type MessagePage, type PeopleEvent, type Quote, type SentFile, type TaskPlace, type IssueCard } from '../ai/people-text';
import type { Given } from '../ai/given';
import type { PeopleState } from '../ai/types';
import { api } from './api';
import { closeTab, openContentTab, patchTab, placeOf, say as sayNow, showFailure, showProblem, useApp } from './store';

export type Thread = {
   status: 'loading' | 'ready' | 'missing' | 'failed';
   conversation?: Conversation;
   messages: Message[];
   hasOlder: boolean;
   hasNewer: boolean;
   // Messages of others after this one get the "New messages" line. VI: Tin của người khác sau số này nằm dưới vạch "Tin mới".
   newAfter?: number;
   // The message a notice or a quote points at. VI: Tin mà thông báo hoặc phần trích dẫn trỏ tới.
   target?: string;
   // Changes each time the conversation is opened, so the page finds its place once. VI: Đổi mỗi lần mở, để trang chỉ tìm chỗ bắt đầu một lần.
   opened: number;
};
// A message the server has not confirmed; `error` once it refused. VI: Tin máy chủ chưa xác nhận; có `error` khi máy chủ đã từ chối.
export type Outgoing = { clientKey: string; conversationId: string; content: string; mentionIds: string[]; replyTo?: Message; files: ChatFile[]; createdAt: string; error?: string };
// `picked`: who was chosen from the list of names. A file is on its way to the server until it is `done`. VI: `picked`: những người được chọn từ danh sách tên. Tệp đang trên đường lên máy chủ cho tới khi có `done`.
export type Draft = { text: string; picked: string[]; replyTo?: Message; files: { key: string; file: File; done?: ChatFile }[] };
export const BLANK: Draft = { text: '', picked: [], files: [] };

const FRESH = { conversations: undefined, only: undefined, listFailed: false, unread: 0, threads: {}, typing: {} };
type Kept = {
   state: PeopleState;
   conversations?: Conversation[];
   // The one workspace an older server lists, when the account has more. VI: Workspace duy nhất mà máy chủ bản cũ liệt kê, khi tài khoản có nhiều hơn một.
   only?: string;
   listFailed: boolean;
   unread: number;
   threads: Record<string, Thread | undefined>;
   typing: Record<string, string[] | undefined>;
   outgoing: Outgoing[];
   drafts: Record<string, Draft | undefined>;
   // The conversation the Chat page shows. VI: Cuộc trò chuyện trang Chat đang hiện.
   chosen?: string;
   creating?: boolean;
   // The conversation that is searched. VI: Cuộc trò chuyện đang được tìm trong đó.
   finding?: string;
   // The column with the details: in a wide window it stands open until the person closes it, and that is kept (`beside`); in any other it opens on request.
   // VI: Cột thông tin: ở cửa sổ rộng nó mở sẵn tới khi người dùng đóng, và lựa chọn đó được nhớ (`beside`); ở cửa sổ khác thì chỉ mở khi được yêu cầu.
   wide: boolean;
   beside: boolean;
   details?: boolean;
   // The person has just opened it, so it slides in. VI: Người dùng vừa mở nó, nên nó trượt vào.
   slide?: boolean;
};
const WIDE = matchMedia('(min-width: 1760px)');
const CLOSED_KEY = 'flowie-people-details-closed';
WIDE.addEventListener('change', ({ matches }) => set({ wide: matches }));
export const detailsOpen = ({ wide, beside, details }: Kept) => (wide ? beside : !!details);
export function showDetails(open: boolean) {
   const { wide } = get();
   set({ slide: open, ...(wide ? { beside: open } : { details: open }) });
   if (wide) open ? localStorage.removeItem(CLOSED_KEY) : localStorage.setItem(CLOSED_KEY, '1');
}
export const usePeople = create<Kept>(() => ({ state: { stage: 'off', address: '', online: false }, outgoing: [], drafts: {}, wide: WIDE.matches, beside: !localStorage.getItem(CLOSED_KEY), ...FRESH }));
// The message the box of an agent's chat holds, by chat (DTD-2422): it goes with what the person sends there next, and never by itself.
// VI: Tin mà ô soạn của một chat agent đang giữ, theo chat (DTD-2422): nó đi cùng tin người dùng gửi kế tiếp ở đó, và không bao giờ tự đi.
export const useGiven = create<Record<string, Given | undefined>>(() => ({}));
const get = usePeople.getState;
const set = usePeople.setState;

// Messages that would be lost with this window: those that wait or were refused, and those half written. VI: Tin sẽ mất cùng cửa sổ này: tin đang chờ hoặc bị từ chối, và tin viết dở.
export const unsentIn = ({ outgoing, drafts }: Kept) => outgoing.length + Object.values(drafts).filter((draft) => draft && (draft.text.trim() || draft.files.length)).length;

const TYPING_MS = 5_000;
// From here on opening at the last message read beats the newest page. VI: Từ mức này, mở ở tin đã đọc cuối tốt hơn mở trang mới nhất.
const MANY_UNREAD = 40;
const NONE: Thread = { status: 'loading', messages: [], hasOlder: false, hasNewer: false, opened: 0 };

// Whose drafts these are: the account at its server. They outlast a session that ended, and nobody else sees them.
// VI: Các bản nháp này của ai: tài khoản ở máy chủ của nó. Chúng còn lại khi phiên hết, và không ai khác thấy.
let owner: string | undefined;
// Goes up when everything is forgotten; an answer asked for before that is dropped. VI: Tăng lên khi mọi thứ được quên đi; câu trả lời xin trước đó thì bỏ.
let era = 0;

// `status`: the server's own, 0 when it was not reached. VI: `status`: mã của máy chủ, 0 khi không tới được.
export class Refused extends Error {
   constructor(readonly status: number, message = '') {
      super(message);
   }
}
async function ask<T>(name: string, ...given: unknown[]): Promise<{ data: T; meta?: MessagePage['meta'] }> {
   const asked = era;
   const answer = await api.people.do<T>(name, ...given);
   if (asked !== era) throw new Refused(-1);
   if ('status' in answer) throw new Refused(answer.status, answer.message);
   return answer;
}

// Says why something did not work; nothing when the account has gone since. VI: Nói vì sao một việc không xong; không nói gì khi tài khoản đã đăng xuất từ lúc đó.
export function whyNot(cause: unknown) {
   if (!(cause instanceof Refused)) return showProblem(cause);
   const { status, message } = cause;
   if (status === 0) showFailure({ vi: 'Máy chủ không trả lời. Thử lại sau.', en: 'The server did not answer. Try again later.' });
   else if (status > 0) showFailure({ vi: message || 'Máy chủ không nhận việc này.', en: message || 'The server did not take it.' });
}

// One run at a time for each key. A call meanwhile asks for one more, so a burst of events costs two requests and every caller has seen the
// last state. VI: Mỗi khoá chỉ chạy một lần một lúc. Lời gọi tới trong lúc đó xin thêm một lần, nên một loạt sự kiện chỉ tốn hai yêu cầu và mọi nơi
// VI: gọi đều đã thấy trạng thái cuối.
function coalesced(work: (key: string) => Promise<void>) {
   const running = new Map<string, { again: boolean; done: Promise<void> }>();
   return (key = ''): Promise<void> => {
      const current = running.get(key);
      if (current) {
         current.again = true;
         return current.done;
      }
      const entry = { again: false, done: Promise.resolve() };
      running.set(key, entry);
      entry.done = (async () => {
         do {
            entry.again = false;
            // The next event or connection makes up for a failed read. VI: Sự kiện hoặc lần nối lại sau sẽ bù cho lần đọc lỗi.
            await work(key).catch(() => {});
         } while (entry.again);
         running.delete(key);
      })();
      return entry.done;
   };
}

const patch = (id: string, change: Partial<Thread>) => set(({ threads }) => ({ threads: { ...threads, [id]: { ...(threads[id] ?? NONE), ...change } } }));
function merge(id: string, incoming: Message[], change: Partial<Thread> = {}) {
   const thread = get().threads[id];
   if (thread) patch(id, { ...change, messages: mergeMessages(thread.messages, incoming) });
}
export const loadList = coalesced(async () => {
   try {
      const { data, meta } = await ask<Conversation[]>('list');
      set({ conversations: data, only: (meta as { only?: string } | undefined)?.only, listFailed: false });
   } catch (cause) {
      if ((cause as Refused).status !== -1) set({ listFailed: true });
   }
});
const loadUnread = coalesced(async () => set({ unread: (await ask<{ messages: number }>('unread')).data.messages }));
const loadConversation = coalesced(async (id) => {
   const { data } = await ask<Conversation>('conversation', id);
   if (data.mergedIntoId) follow(id, data.mergedIntoId);
   else if (get().threads[id]) patch(id, { conversation: data });
});
const catchUp = coalesced(async (id) => {
   for (let more = true; more; ) {
      const thread = get().threads[id];
      if (thread?.status !== 'ready' || thread.hasNewer) return;
      const after = thread.messages.at(-1)?.seq ?? 0;
      const page = await ask<Message[]>('messages', id, { after, limit: 100 });
      // Opened at another place meanwhile, as in `loadOlder`. VI: Trong lúc đó đã mở ở chỗ khác, như ở `loadOlder`.
      if ((get().threads[id]?.messages.at(-1)?.seq ?? 0) !== after) continue;
      merge(id, page.data);
      more = page.meta!.hasNewer;
   }
});
const refresh = () => (void loadUnread(), void loadList());
function missing(id: string) {
   if (get().threads[id]) patch(id, { ...NONE, status: 'missing' });
   set(({ outgoing }) => ({ outgoing: outgoing.filter((one) => one.conversationId !== id) }));
}

let runs = 0;
const lastRun = new Map<string, number>();
export async function openThread(id: string, messageId?: string) {
   // Only the last opening of a conversation counts. VI: Chỉ lần mở cuối của mỗi cuộc trò chuyện có hiệu lực.
   const run = ++runs;
   lastRun.set(id, run);
   if (get().threads[id]?.status !== 'ready') patch(id, NONE);
   try {
      const [{ data: conversation }, target] = await Promise.all([ask<Conversation>('conversation', id), messageId ? ask<Message>('message', messageId).then(({ data }) => data, () => undefined) : undefined]);
      if (conversation.mergedIntoId) return follow(id, conversation.mergedIntoId, messageId);
      const at = target?.conversationId === id ? target : undefined;
      const around = at ? at.seq : conversation.unread > MANY_UNREAD ? conversation.lastReadSeq : undefined;
      const page = await ask<Message[]>('messages', id, around === undefined ? {} : { around });
      if (run !== lastRun.get(id)) return;
      patch(id, { status: 'ready', conversation, messages: page.data, ...page.meta, newAfter: conversation.unread ? conversation.lastReadSeq : undefined, target: at?.id, opened: run });
      void catchUp(id);
   } catch (cause) {
      const { status } = cause as Refused;
      if (status === -1 || run !== lastRun.get(id)) return;
      // What is open stays; a message that was asked for and cannot be led to is said. VI: Phần đang mở vẫn giữ; không đưa tới được tin đã hỏi thì báo.
      if (get().threads[id]?.status === 'ready') return messageId ? whyNot(cause) : undefined;
      patch(id, { ...NONE, status: status === 403 || status === 404 ? 'missing' : 'failed' });
   }
}
// By the id it had: the chat that one was merged into. What is on its way under the old id, such as a file, still finds its draft.
// VI: Theo id cũ: cuộc mà nó đã được nhập vào. Thứ đang trên đường dưới id cũ, như một tệp, vẫn tìm thấy bản nháp của nó.
const moved = new Map<string, string>();
const nowAt = (id: string) => moved.get(id) ?? id;
// The server joined this direct chat with another of the same two people. It still answers to the old id, but events carry the real one only:
// what is kept under the old id goes on under the real one, a tile and what was written and not sent included.
// VI: Máy chủ đã nhập cuộc chat riêng này với một cuộc khác của cùng hai người. Nó vẫn trả lời id cũ, nhưng sự kiện chỉ mang id thật:
// VI: những gì đang giữ dưới id cũ chuyển sang id thật, kể cả ô và phần đã viết mà chưa gửi.
function follow(id: string, real: string, messageId?: string) {
   moved.set(id, real);
   set(({ threads: { [id]: _, ...threads }, drafts: { [id]: draft, ...drafts }, outgoing, chosen, finding }) => {
      const there = drafts[real];
      const both = draft && there && { text: [there.text, draft.text].filter((text) => text.trim()).join('\n'), picked: [...there.picked, ...draft.picked], files: [...there.files, ...draft.files], replyTo: there.replyTo ?? draft.replyTo };
      return {
         threads,
         drafts: draft ? { ...drafts, [real]: both || draft } : drafts,
         outgoing: outgoing.map((one) => (one.conversationId === id ? { ...one, conversationId: real } : one)),
         chosen: chosen === id ? real : chosen,
         finding: finding === id ? real : finding,
      };
   });
   for (const tab of peopleTabs().filter(({ path }) => path === id)) {
      // One tile for a conversation at a desk. VI: Mỗi bàn một ô cho một cuộc trò chuyện.
      if (peopleTabs().some(({ worktreeId, path }) => worktreeId === tab.worktreeId && path === real)) closeTab(tab, false);
      else patchTab(tab.worktreeId, tab.id, { path: real });
   }
   void openThread(real, messageId);
}
export function jumpTo(id: string, messageId: string) {
   if (get().threads[id]?.messages.some((message) => message.id === messageId)) patch(id, { target: messageId, opened: ++runs });
   else void openThread(id, messageId);
}
// A page goes only where it was asked for: the conversation can be opened at another place meanwhile, and messages would be missing between the two.
// VI: Một trang chỉ vào đúng chỗ đã xin nó: trong lúc đó cuộc trò chuyện có thể được mở ở chỗ khác, và giữa hai phần sẽ thiếu tin.
export async function loadOlder(id: string) {
   const first = get().threads[id]?.messages[0]?.seq;
   if (!first) return;
   const page = await ask<Message[]>('messages', id, { before: first });
   if (get().threads[id]?.messages[0]?.seq === first) merge(id, page.data, { hasOlder: page.meta!.hasOlder });
}
export async function loadNewer(id: string) {
   const last = get().threads[id]?.messages.at(-1)?.seq;
   if (!last) return;
   const page = await ask<Message[]>('messages', id, { after: last });
   if (get().threads[id]?.messages.at(-1)?.seq === last) merge(id, page.data, { hasNewer: page.meta!.hasNewer });
}
export async function markRead(id: string) {
   const thread = get().threads[id];
   const last = thread?.messages.at(-1)?.seq ?? 0;
   const { conversation } = thread ?? {};
   if (!conversation || last <= conversation.lastReadSeq) return;
   // Set first, so scrolling does not send the same number again. VI: Đặt trước, để cuộn trang không gửi lại cùng một số.
   patch(id, { conversation: { ...conversation, lastReadSeq: last, unread: 0, mentioned: false } });
   try {
      await ask('read', id, last);
      refresh();
   } catch {
      const now = get().threads[id]?.conversation;
      if (now?.lastReadSeq === last) patch(id, { conversation: { ...now, lastReadSeq: conversation.lastReadSeq } });
   }
}

let flushing = false;
let again: ReturnType<typeof setTimeout> | undefined;
// Sends what waits, in order. A lost connection or session keeps it waiting; a refusal is shown, and the person decides. The key of each message
// makes the server take it once, however often it is sent.
// VI: Gửi những gì đang chờ, theo thứ tự. Mất kết nối hay hết phiên thì tin tiếp tục chờ; bị từ chối thì hiện ra và người dùng quyết định. Khoá của mỗi
// VI: tin khiến máy chủ chỉ nhận nó một lần, dù được gửi bao nhiêu lần.
async function flush() {
   if (flushing) return;
   flushing = true;
   clearTimeout(again);
   try {
      for (let next; (next = get().outgoing.find(({ error }) => error === undefined)); ) {
         const { clientKey, conversationId, content, mentionIds, replyTo, files } = next;
         try {
            const { data } = await ask<Message>('send', conversationId, { content, clientKey, mentionIds, replyToId: replyTo?.id, attachmentIds: files.map(({ id }) => id) });
            if (!get().threads[conversationId]?.hasNewer) await catchUp(conversationId);
            // On an older page, or when what came before it could not be read, the new message would leave a gap; the newest page is opened instead.
            // Until that is here the conversation has newer messages, so nothing counts as read.
            // VI: Đang ở trang cũ, hoặc không đọc được phần tới trước đó, thì tin mới sẽ tạo khoảng trống; mở trang mới nhất thay vào đó.
            // VI: Khi trang đó chưa về, cuộc trò chuyện còn tin mới hơn, nên không gì bị coi là đã đọc.
            const thread = get().threads[conversationId];
            if (thread?.status === 'ready' && (thread.hasNewer || data.seq > (thread.messages.at(-1)?.seq ?? 0) + 1)) {
               patch(conversationId, { hasNewer: true });
               void openThread(conversationId);
            } else merge(conversationId, [data]);
            dropMessage(clientKey);
            refresh();
         } catch (cause) {
            const { status = 0, message } = cause as Refused;
            if (status <= 0 || status === 429) {
               if (status !== -1) again = setTimeout(() => void flush(), 5000);
               return;
            }
            set(({ outgoing }) => ({ outgoing: outgoing.map((one) => (one.clientKey === clientKey ? { ...one, error: message } : one)) }));
         }
      }
   } finally {
      flushing = false;
   }
}
const membersOf = (id: string) => get().threads[id]?.conversation?.members ?? [];
export const toMention = (id: string) => membersOf(id).filter((one) => one.active && one.id !== get().state.me?.id);
export function sendMessage(conversationId: string) {
   const { text, picked, replyTo, files } = get().drafts[conversationId] ?? BLANK;
   const one: Outgoing = {
      clientKey: crypto.randomUUID(), conversationId, content: text.trim(), mentionIds: mentionsIn(text, toMention(conversationId), picked), replyTo,
      files: files.flatMap(({ done }) => done ?? []), createdAt: new Date().toISOString(),
   };
   set(({ outgoing, drafts }) => ({ outgoing: [...outgoing, one], drafts: { ...drafts, [conversationId]: undefined } }));
   void flush();
}
export function retryMessage(clientKey: string) {
   // Somebody named in it may have left since, which the server refuses. VI: Người được nhắc có thể đã rời đi từ đó, và máy chủ sẽ từ chối.
   set(({ outgoing }) => ({ outgoing: outgoing.map((one) => (one.clientKey === clientKey ? { ...one, error: undefined, mentionIds: one.mentionIds.filter((id) => membersOf(one.conversationId).some((member) => member.id === id)) } : one)) }));
   void flush();
}
export const dropMessage = (clientKey: string) => set(({ outgoing }) => ({ outgoing: outgoing.filter((one) => one.clientKey !== clientKey) }));

let typedAt = 0;
export function setDraft(id: string, change: Partial<Draft>) {
   set(({ drafts }) => ({ drafts: { ...drafts, [id]: { ...(drafts[id] ?? BLANK), ...change } } }));
   if (!change.text?.trim() || Date.now() - typedAt < 3000) return;
   typedAt = Date.now();
   void ask('typing', id).catch(() => {});
}

// What the server allows. VI: Mức máy chủ cho phép.
export const MOST_FILES = 10;
export const FILE_MOST = 10 * 1024 * 1024;
// Files the person chose, dropped or pasted. Each goes to the server at once, where only this person can open it until a message carries it.
// VI: Các tệp người dùng chọn, kéo thả hoặc dán. Mỗi tệp lên máy chủ ngay, nơi chỉ người này mở được cho tới khi có tin nhắn mang nó.
export function attachFiles(id: string, chosen: File[]) {
   const files = () => get().drafts[nowAt(id)]?.files ?? [];
   const room = MOST_FILES - files().length;
   if (chosen.length > room) showFailure({ vi: `Mỗi tin mang tối đa ${MOST_FILES} tệp.`, en: `A message can carry up to ${MOST_FILES} files.` });
   for (const file of chosen.slice(0, room)) {
      if (!file.size || file.size > FILE_MOST) {
         showFailure(file.size ? { vi: `${file.name} lớn hơn 10 MB.`, en: `${file.name} is over 10 MB.` } : { vi: `${file.name} trống, hoặc là một thư mục.`, en: `${file.name} is empty, or is a folder.` });
         continue;
      }
      const key = crypto.randomUUID();
      setDraft(id, { files: [...files(), { key, file }] });
      const waiting = () => files().some((one) => one.key === key);
      void file.arrayBuffer()
         .then((bytes) => ask<ChatFile>('upload', id, { name: file.name, type: file.type, bytes: new Uint8Array(bytes) }))
         .then(
            // Taken out of the message meanwhile. VI: Trong lúc đó đã bị bỏ khỏi tin.
            ({ data }) => (waiting() ? setDraft(nowAt(id), { files: files().map((one) => (one.key === key ? { ...one, done: data } : one)) }) : void ask('takeBack', data.id).catch(() => {})),
            (cause) => {
               if (!waiting()) return;
               setDraft(nowAt(id), { files: files().filter((one) => one.key !== key) });
               const message = cause instanceof Refused ? cause.message : '';
               showFailure({ vi: `Chưa tải lên được ${file.name}. ${message}`, en: `${file.name} was not uploaded. ${message}` });
            }
         );
   }
}
export function detachFile(id: string, key: string) {
   const files = get().drafts[id]?.files ?? [];
   const done = files.find((one) => one.key === key)?.done;
   setDraft(id, { files: files.filter((one) => one.key !== key) });
   if (done) void ask('takeBack', done.id).catch(() => {});
}
export const readPicture = (id: string) => ask<{ bytes: Uint8Array<ArrayBuffer>; type: string }>('picture', id).then(({ data }) => new Blob([data.bytes], { type: data.type }));
// Words of this computer as a file, with a message (DTD-2422). Called by the button of the review and by nothing else. It is sent only when it is still
// wanted once it is up; false when not. VI: Nội dung của máy này dưới dạng tệp, kèm lời nhắn (DTD-2422). Chỉ nút của bước xem lại gọi. Tải lên xong mà vẫn
// VI: cần thì mới gửi; không cần nữa thì trả false.
export async function sendShared(conversationId: string, { name, text, note }: { name: string; text: string; note: string }, wanted: () => boolean) {
   const { data } = await ask<ChatFile>('upload', conversationId, { name, type: 'text/plain', bytes: new TextEncoder().encode(text) });
   if (!wanted()) {
      void ask('takeBack', data.id).catch(() => {});
      return false;
   }
   set(({ outgoing }) => ({ outgoing: [...outgoing, { clientKey: crypto.randomUUID(), conversationId: nowAt(conversationId), content: note.trim(), mentionIds: [], files: [data], createdAt: new Date().toISOString() }] }));
   void flush();
   return true;
}
export const readWords = (id: string) => ask<string>('words', id).then(({ data }) => data);
export const saveFile = (id: string) => void ask('save', id).catch(whyNot);
// The workspace of a conversation: tasks, people and pages of the web are looked for there. VI: Workspace của một cuộc trò chuyện: task, người và trang web được tìm ở đó.
const homeOf = (id?: string) => (id === undefined ? undefined : (get().threads[id]?.conversation ?? get().conversations?.find((one) => one.id === id)));
export const findTasks = (words: string, from: string) => ask<{ id: string; identifier: string; title: string }[]>('tasks', words, homeOf(from)?.workspaceId).then(({ data }) => data);

// Changes a message that is there. When no answer comes nobody knows whether it was done, and doing a reaction twice undoes it: so the message is
// read again and never changed a second time by itself. VI: Đổi một tin đã có. Không nhận được câu trả lời thì không biết việc đã xong chưa, và thả
// VI: cảm xúc hai lần là bỏ đi: nên đọc lại tin chứ không bao giờ tự làm lần thứ hai.
async function change({ id, conversationId }: Message, name: string, ...given: unknown[]) {
   try {
      merge(conversationId, [(await ask<Message>(name, id, ...given)).data]);
   } catch (cause) {
      if ((cause as Refused).status === 0) void ask<Message>('message', id).then(({ data }) => merge(conversationId, [data])).catch(() => {});
      throw cause;
   }
}
export const react = (message: Message, emoji: string) => void change(message, 'react', emoji).catch(whyNot);
export const removeMessage = (message: Message) => change(message, 'remove');
export function editMessage(message: Message, content: string, picked: string[]) {
   const { conversationId, mentionIds } = message;
   const members = membersOf(conversationId);
   // Those who have left since stay named. VI: Người đã rời đi từ đó vẫn được giữ tên.
   const left = mentionIds.filter((id) => !members.some((one) => one.id === id));
   return change(message, 'edit', { content: content.trim(), mentionIds: [...left, ...mentionsIn(content, toMention(conversationId), [...mentionIds, ...picked])] });
}
export const openTask = ({ identifier, workspaceSlug }: Pick<IssueCard, 'identifier' | 'workspaceSlug'>) => void ask('openTask', identifier, workspaceSlug).catch(whyNot);
export const copyLink = ({ conversationId, id }: Message) => void ask('copyLink', conversationId, id, homeOf(conversationId)?.workspaceSlug).catch(whyNot);

export const findChat = (words: string, id?: string) => ask<{ conversations: Conversation[]; messages: Message[] }>('search', words, id, homeOf(id)?.workspaceId).then(({ data, meta }) => ({ messages: data.messages, more: !!(meta as { hasMore?: boolean } | undefined)?.hasMore }));
export const knownPeople = (from?: string) => ask<Known[]>('people', homeOf(from)?.workspaceId).then(({ data, meta }) => ({ people: data.sort((one, other) => one.name.localeCompare(other.name, 'vi')), missing: !!(meta as { missing?: boolean } | undefined)?.missing }));
export const sentFiles = (id: string, before?: string) => ask<SentFile[]>('files', id, before).then(({ data, meta }) => ({ files: data, more: !!(meta as { hasMore?: boolean } | undefined)?.hasMore }));
export const linkedTasks = (id: string) => ask<IssueCard[]>('linked', id).then(({ data }) => data);
export const inCommon = (person: string, from: string) => ask<Conversation[]>('common', person, homeOf(from)?.workspaceId).then(({ data }) => data);
export const openProfile = (person: string, from: string) => void ask('openProfile', person, homeOf(from)?.workspaceSlug).catch(whyNot);
export const taskPlaces = (from: string) => ask<TaskPlace[]>('taskPlaces', homeOf(from)?.workspaceId).then(({ data }) => data);
export const createTask = (from: string, given: { projectId: string; teamId: string; title: string; description: string; assigneeId?: string; dueDate?: string }) => ask<{ id: string; identifier: string }>('createTask', given, homeOf(from)?.workspaceId).then(({ data }) => data);
export const linkTask = (message: Message, task: string) => change(message, 'link', task);
export function toggleFind() {
   const { chosen, finding } = get();
   set({ finding: finding === chosen ? undefined : chosen });
}
// A change of the conversation itself: its name, its people, its notices. It is read again after, also when no answer came. VI: Thay đổi của chính cuộc trò chuyện: tên, người, thông báo. Sau đó luôn đọc lại, kể cả khi không có câu trả lời.
export async function manage(id: string, name: 'rename' | 'mute' | 'add' | 'takeOut', given: unknown) {
   try {
      await ask(name, id, given);
   } finally {
      void loadConversation(id);
      void loadList();
   }
}
export async function leaveGroup(id: string) {
   await ask('takeOut', id, get().state.me!.id);
   missing(id);
   set({ chosen: undefined, details: false });
   void loadList();
}
// The server gives the conversation of two back when there is one already; a new one is made in the workspace `home`.
// VI: Đã có cuộc trò chuyện riêng thì máy chủ trả lại cuộc đó; cuộc mới được tạo ở workspace `home`.
export async function writeTo(person: string, home?: string) {
   // One that can only be read opens for writing again when it is begun anew in a workspace they share. VI: Cuộc chỉ đọc được mở lại để viết khi bắt đầu từ một workspace mà hai người cùng chung.
   const known = get().conversations?.find(({ kind, readOnly, members }) => kind === 'direct' && !readOnly && members.some(({ id }) => id === person));
   if (known) return choose(known.id);
   try {
      begun((await ask<Conversation>('create', [person], '', home)).data);
   } catch (cause) {
      whyNot(cause);
   }
}

const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
function stopTyping(id: string, person: string) {
   clearTimeout(typingTimers.get(`${id}/${person}`));
   if (get().typing[id]?.includes(person)) set(({ typing }) => ({ typing: { ...typing, [id]: typing[id]!.filter((one) => one !== person) } }));
}

// The tiles and the page that show a conversation, while the window has the keys. Told to the main process, which gives no notice of them.
// VI: Các ô và trang đang hiện một cuộc trò chuyện, khi cửa sổ đang nhận bàn phím. Tiến trình chính được báo để không ra thông báo về chúng.
const inSight = new Map<symbol, string>();
export const looking = () => document.hasFocus() && document.visibilityState === 'visible';
const isSeen = (id: string) => [...inSight.values()].includes(id);
const tellWatched = () => void api.people.watch(looking() ? [...inSight.values()] : []).catch(() => {});
export function seeThread(id: string) {
   const one = Symbol(id);
   inSight.set(one, id);
   tellWatched();
   return () => {
      inSight.delete(one);
      tellWatched();
      // Out of sight, it begins anew the next time: at what is not read yet, or at its end. An older page is kept, and `choose` opens the newest.
      // VI: Khuất rồi thì lần sau nó bắt đầu lại: ở phần chưa đọc, hoặc ở cuối. Trang cũ thì được giữ, và `choose` mở trang mới nhất.
      const thread = get().threads[id];
      if (isSeen(id) || thread?.status !== 'ready' || thread.hasNewer) return;
      const read = thread.conversation!.lastReadSeq;
      patch(id, { target: undefined, newAfter: thread.messages.some(({ seq, author }) => seq > read && author.id !== get().state.me?.id) ? read : undefined });
   };
}

function onEvent(event: PeopleEvent) {
   if (event.type === 'again') {
      refresh();
      void flush();
      // Written before the session ended and not opened since. VI: Viết trước khi phiên hết và từ đó chưa mở lại.
      for (const id of Object.keys(get().drafts)) if (get().drafts[id] && !get().threads[id]) void loadConversation(id);
      for (const [id, thread] of Object.entries(get().threads)) {
         if (thread?.status === 'failed') void openThread(id);
         if (thread?.status !== 'ready') continue;
         void loadConversation(id);
         // What was edited or deleted during the gap, as far back as the last hundred. VI: Những gì được sửa hoặc xoá trong khoảng trống, trong phạm vi một trăm tin gần nhất.
         void ask<Message[]>('messages', id, { before: (thread.messages.at(-1)?.seq ?? 0) + 1, limit: 100 })
            .then(({ data }) => {
               // Another chat was merged into it, and its messages are numbered anew. VI: Một cuộc khác đã được nhập vào, và các tin được đánh số lại.
               if (data.some(({ id: one, seq }) => thread.messages.some((known) => known.id === one && known.seq !== seq))) return openThread(id);
               merge(id, data.filter(({ seq }) => seq >= (thread.messages[0]?.seq ?? 0)));
            })
            .catch(() => {})
            .then(() => catchUp(id));
      }
      return;
   }
   const { conversationId: id, userId, messageId, authorId } = event as Exclude<PeopleEvent, { type: 'again' }>;
   const { threads, state } = get();
   const me = state.me?.id;
   switch (event.type) {
      case 'chat.message.created':
         if (authorId) stopTyping(id, authorId);
         if (authorId !== me && !(looking() && isSeen(id))) {
            // What arrives while nobody looks at it starts under a new "New messages" line. VI: Tin tới lúc không ai nhìn vào đó nằm dưới một vạch "Tin mới" mới.
            const read = threads[id]?.conversation?.lastReadSeq;
            if (read !== undefined) patch(id, { newAfter: read });
         }
         void catchUp(id);
         return refresh();
      case 'chat.message.updated':
         refresh();
         if (threads[id]?.messages.some((message) => message.id === messageId)) void ask<Message>('message', messageId).then(({ data }) => merge(id, [data])).catch(() => {});
         return;
      case 'chat.read': {
         if (userId === me) refresh();
         const conversation = threads[id]?.conversation;
         // The person may have read it on another device. VI: Người dùng có thể đã đọc ở thiết bị khác.
         if (conversation) patch(id, { conversation: { ...conversation, ...(userId === me && { lastReadSeq: Math.max(conversation.lastReadSeq, event.seq ?? 0) }), members: conversation.members.map((one) => (one.id === userId ? { ...one, lastReadSeq: Math.max(one.lastReadSeq, event.seq ?? 0) } : one)) } });
         return;
      }
      case 'chat.typing':
         if (!userId || userId === me) return;
         clearTimeout(typingTimers.get(`${id}/${userId}`));
         typingTimers.set(`${id}/${userId}`, setTimeout(() => stopTyping(id, userId), TYPING_MS));
         if (!get().typing[id]?.includes(userId)) set(({ typing }) => ({ typing: { ...typing, [id]: [...(typing[id] ?? []), userId] } }));
         return;
      case 'chat.conversation.changed':
         refresh();
         if (threads[id]?.status === 'missing') void openThread(id);
         else if (threads[id]) void loadConversation(id);
         return;
      case 'chat.conversation.removed':
         missing(id);
         refresh();
   }
}

const peopleTabs = () => Object.values(useApp.getState().tabsByWorktree).flat().filter(({ contentType }) => contentType === 'people');
// Everything of the account goes: what was read, and unless the session only ended, what was written and the tiles as well.
// VI: Mọi thứ của tài khoản được bỏ đi: những gì đã đọc, và trừ khi phiên chỉ hết hạn, cả những gì đã viết và các ô.
function forget(all: boolean) {
   era++;
   clearTimeout(again);
   set({ ...FRESH, ...(all && { outgoing: [], drafts: {}, chosen: undefined }), creating: false });
   if (!all) return;
   owner = undefined;
   useGiven.setState({}, true);
   peopleTabs().forEach((tab) => closeTab(tab, false));
   useApp.setState(({ closedTabs }) => ({ closedTabs: closedTabs.filter(({ contentType }) => contentType !== 'people') }));
}
function onState(state: PeopleState) {
   const before = get().state;
   if (state.stage === 'off' && before.me) forget(!state.ended);
   // Signed out with a session that had ended before. VI: Đăng xuất khi phiên đã hết từ trước.
   else if (state.stage === 'off' && owner && !state.ended) forget(true);
   const now = state.me && `${state.address} ${state.me.id}`;
   if (now && owner && owner !== now) forget(true);
   if (now) owner = now;
   set({ state });
   // Tiles kept from before open now that there is someone to open them for. VI: Các ô còn từ trước mở ra khi đã có người để mở cho.
   if (state.stage === 'open' && before.stage !== 'open') Object.keys(get().threads).forEach((id) => void openThread(id));
}

// A message on one line. VI: Một tin trên một dòng.
export const briefOf = (quote: Pick<Quote, 'deleted' | 'excerpt' | 'filename'>, say = sayNow) => (quote.deleted ? say({ vi: 'Tin nhắn đã bị xoá.', en: 'Message deleted.' }) : oneLine(quote.excerpt) || quote.filename || '');

export const openPeople = () => useApp.setState({ view: 'people' });
export function choose(id: string | undefined, messageId?: string) {
   set({ chosen: id });
   const thread = id ? get().threads[id] : undefined;
   // Left at an old message that was looked for, it opens at its newest again. VI: Đã rời đi khi đang ở một tin cũ tìm được thì mở lại ở tin mới nhất.
   if (id && (messageId || thread?.status !== 'ready' || thread.hasNewer)) void openThread(id, messageId);
}
// As the server gave it: one that could only be read may be on the screen already. VI: Theo câu trả lời của máy chủ: cuộc vốn chỉ đọc có thể đang hiện sẵn.
export function begun(conversation: Conversation) {
   if (get().threads[conversation.id]) patch(conversation.id, { conversation });
   choose(conversation.id);
   void loadList();
}
// Beside an agent's chat or a terminal, at the desk in front. VI: Nằm cạnh chat của agent hoặc terminal, ở bàn đang mở.
export function openBeside(id: string) {
   useApp.setState({ view: 'workspace' });
   openContentTab(placeOf(useApp.getState()), { contentType: 'people', path: id, label: 'Chat' });
}

export function listenToPeople() {
   api.people.onState(onState);
   api.people.onEvent(onEvent);
   api.people.onShow(({ conversationId, messageId }) => {
      openPeople();
      choose(conversationId, messageId);
   });
   addEventListener('focus', tellWatched);
   addEventListener('blur', tellWatched);
   document.addEventListener('visibilitychange', tellWatched);
   void api.people.state().then((state) => {
      onState(state);
      // The window may have come after the news that the connection is there. VI: Cửa sổ có thể tới sau khi đã báo là có kết nối.
      if (state.online) onEvent({ type: 'again' });
   });
}

// The name of a conversation for its tile; none is saved with the tile. VI: Tên cuộc trò chuyện cho ô của nó; không lưu tên cùng ô.
export function peopleTitle(id?: string) {
   const { threads, conversations, state } = get();
   const one = id ? (threads[id]?.conversation ?? conversations?.find((conversation) => conversation.id === id)) : undefined;
   return one ? titleOf(one, state.me?.id) : 'Chat';
}
