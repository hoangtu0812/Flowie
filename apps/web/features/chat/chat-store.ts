import { create } from 'zustand';
import { ApiRequestError } from '@/lib/http';
import { loadCurrentUser } from '@/features/identity/current-user';
import type { ChatEvent } from '@/lib/notification-stream';
import * as chat from './chat-api';
import { mergeMessages } from './chat-text';
import { isWatching, showChatNotification } from './chat-notification';
import type { ChatFile, ChatMessage, Conversation, Person } from './chat-types';

export type Thread = {
   status: 'loading' | 'ready' | 'missing' | 'failed';
   conversation?: Conversation;
   messages: ChatMessage[];
   hasOlder: boolean;
   hasNewer: boolean;
   /** Messages of others after this one get the "New messages" line. VI: Tin của người khác sau số này nằm dưới vạch "Tin mới". */
   newAfter?: number;
   /** Message a link or a search result points at. VI: Tin mà link hoặc kết quả tìm kiếm trỏ tới. */
   target?: string;
   /** Changes each time the thread is opened, so the page scrolls to its start point once. VI: Đổi mỗi lần mở, để trang chỉ cuộn tới điểm bắt đầu một lần. */
   opened?: number;
};
/** A message not yet confirmed by the server. VI: Tin chưa được máy chủ xác nhận. */
export type Outgoing = {
   clientKey: string;
   conversationId: string;
   content: string;
   mentionIds: string[];
   replyTo?: ChatMessage;
   files: ChatFile[];
   createdAt: string;
   error?: string;
};
export type DraftFile = { key: string; name: string; uploaded?: ChatFile };
export type Draft = {
   text: string;
   mentionIds: string[];
   files: DraftFile[];
   replyTo?: ChatMessage;
};
export const EMPTY_DRAFT: Draft = { text: '', mentionIds: [], files: [] };

const TYPING_MS = 5_000;
/** From here on opening at the last read message beats loading the newest page. VI: Từ mức này, mở ở tin đã đọc cuối tốt hơn tải trang mới nhất. */
const MANY_UNREAD = 40;
const NO_THREAD: Thread = { status: 'loading', messages: [], hasOlder: false, hasNewer: false };

type ChatState = {
   workspaceId?: string;
   me?: string;
   /** The signed-in person. VI: Người đang đăng nhập. */
   self?: Person;
   online: boolean;
   unread: number;
   conversations?: Conversation[];
   listError?: string;
   threads: Record<string, Thread | undefined>;
   outgoing: Outgoing[];
   drafts: Record<string, Draft | undefined>;
   typing: Record<string, string[] | undefined>;
   connect: (workspaceId: string) => Promise<void>;
   setOnline: (online: boolean) => void;
   reconnected: () => void;
   onEvent: (event: ChatEvent) => void;
   loadList: () => Promise<void>;
   /** Reads who is online again. VI: Đọc lại ai đang online. */
   refreshPresence: (id?: string) => void;
   open: (id: string, messageId?: string) => Promise<void>;
   loadOlder: (id: string) => Promise<void>;
   loadNewer: (id: string) => Promise<void>;
   setConversation: (conversation: Conversation) => void;
   setMessage: (message: ChatMessage) => void;
   read: (id: string) => Promise<void>;
   setDraft: (id: string, change: (draft: Draft) => Draft) => void;
   send: (message: Omit<Outgoing, 'createdAt' | 'error'>) => void;
   retry: (clientKey: string) => void;
   discard: (clientKey: string) => void;
};

/**
 * Runs `work` for a key one at a time. A call that arrives meanwhile asks for one more run and waits
 * for it, so a burst of events costs two requests and every caller has seen the last state.
 * VI: Chạy `work` cho mỗi khoá lần lượt. Lời gọi tới trong lúc đó xin thêm một lần chạy và chờ nó, nên
 * VI: một loạt sự kiện chỉ tốn hai request và mọi nơi gọi đều đã thấy trạng thái cuối.
 */
function coalesced(work: (key: string) => Promise<void>) {
   const running = new Map<string, { again: boolean; done: Promise<void> }>();
   return (key: string): Promise<void> => {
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
            // A failed read is repaired by the next event or reconnect. VI: Lần đọc lỗi được bù ở sự kiện hoặc lần nối lại sau.
            await work(key).catch(() => undefined);
         } while (entry.again);
         running.delete(key);
      })();
      return entry.done;
   };
}

export const useChatStore = create<ChatState>((set, get) => {
   const patch = (id: string, change: Partial<Thread>) =>
      set(({ threads }) => ({
         threads: { ...threads, [id]: { ...(threads[id] ?? NO_THREAD), ...change } },
      }));
   const merge = (id: string, incoming: ChatMessage[], change: Partial<Thread> = {}) => {
      const thread = get().threads[id];
      if (thread) patch(id, { ...change, messages: mergeMessages(thread.messages, incoming) });
   };
   // An answer for a workspace or account that is no longer open is dropped.
   // VI: Câu trả lời cho workspace hoặc tài khoản không còn mở thì bỏ.
   const scoped = async <T>(work: Promise<T>): Promise<T> => {
      const { workspaceId, me } = get();
      const result = await work;
      if (get().workspaceId !== workspaceId || get().me !== me) throw new Error('Chat closed.');
      return result;
   };

   const refreshUnread = coalesced(async (workspaceId) => {
      const { messages } = await scoped(chat.loadUnread(workspaceId));
      set({ unread: messages });
   });
   const refreshList = coalesced(async (workspaceId) => {
      try {
         const conversations = await scoped(chat.listConversations(workspaceId));
         set({ conversations, listError: undefined });
      } catch (reason) {
         if (get().workspaceId === workspaceId)
            set({ listError: reason instanceof Error ? reason.message : 'Could not load chats.' });
      }
   });
   const refreshConversation = coalesced(async (id) => {
      const conversation = await scoped(chat.getConversation(id));
      if (get().threads[id]) patch(id, { conversation });
   });
   // A page goes only where it was asked for: the chat can be opened at another place meanwhile, and
   // messages would be missing between the two. The same holds for `loadOlder` and `loadNewer`.
   // VI: Một trang chỉ vào đúng chỗ đã xin nó: trong lúc đó cuộc trò chuyện có thể được mở ở chỗ khác, và
   // VI: giữa hai phần sẽ thiếu tin. `loadOlder` và `loadNewer` cũng vậy.
   const catchUp = coalesced(async (id) => {
      for (let more = true; more;) {
         const thread = get().threads[id];
         if (thread?.status !== 'ready' || thread.hasNewer) return;
         const after = thread.messages.at(-1)?.seq ?? 0;
         const page = await scoped(chat.loadMessages(id, { after, limit: 100 }));
         if ((get().threads[id]?.messages.at(-1)?.seq ?? 0) !== after) continue;
         merge(id, page.data);
         more = page.meta.hasNewer;
      }
   });
   const refresh = () => {
      const { workspaceId, conversations } = get();
      if (!workspaceId) return;
      void refreshUnread(workspaceId);
      if (conversations) void refreshList(workspaceId);
   };
   const missing = (id: string) => {
      if (get().threads[id]) patch(id, { ...NO_THREAD, status: 'missing' });
      set(({ outgoing }) => ({
         outgoing: outgoing.filter((item) => item.conversationId !== id),
      }));
   };

   let flushing = false;
   let retryTimer: ReturnType<typeof setTimeout> | undefined;
   /**
    * Sends the waiting messages in order. A lost connection keeps them waiting and is tried again; an
    * answer that refuses a message marks it, so the person decides.
    * VI: Gửi các tin đang chờ theo thứ tự. Mất kết nối thì tin tiếp tục chờ và được thử lại; máy chủ từ
    * VI: chối thì đánh dấu tin để người dùng quyết định.
    */
   const flush = async () => {
      if (flushing) return;
      flushing = true;
      clearTimeout(retryTimer);
      try {
         for (;;) {
            const next = get().outgoing.find((item) => !item.error);
            if (!next) return;
            try {
               const message = await chat.postMessage(next.conversationId, {
                  content: next.content,
                  mentionIds: next.mentionIds,
                  replyToId: next.replyTo?.id,
                  attachmentIds: next.files.map((file) => file.id),
                  clientKey: next.clientKey,
               });
               set(({ outgoing }) => ({
                  outgoing: outgoing.filter((item) => item.clientKey !== next.clientKey),
               }));
               const thread = get().threads[next.conversationId];
               // On an older page the new message would leave a gap; the newest page is opened instead.
               // VI: Đang ở trang cũ mà thêm tin mới sẽ tạo khoảng trống; mở trang mới nhất thay vào đó.
               if (thread?.hasNewer) void get().open(next.conversationId);
               else {
                  // Read what came in between first, so nothing is skipped.
                  // VI: Đọc các tin chen giữa trước để không bỏ sót.
                  await catchUp(next.conversationId);
                  merge(next.conversationId, [message]);
               }
               refresh();
            } catch (reason) {
               const refused =
                  reason instanceof ApiRequestError && ![502, 503, 504].includes(reason.status);
               if (!refused) {
                  retryTimer = setTimeout(() => void flush(), 5_000);
                  return;
               }
               set(({ outgoing }) => ({
                  outgoing: outgoing.map((item) =>
                     item.clientKey === next.clientKey ? { ...item, error: reason.message } : item
                  ),
               }));
            }
         }
      } finally {
         flushing = false;
      }
   };

   const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
   const stopTyping = (id: string, userId: string) => {
      clearTimeout(typingTimers.get(`${id}/${userId}`));
      set(({ typing }) => ({
         typing: { ...typing, [id]: typing[id]?.filter((person) => person !== userId) },
      }));
   };
   let runs = 0;
   /** Only the last opening of a conversation counts. VI: Chỉ lần mở cuối của mỗi cuộc trò chuyện có hiệu lực. */
   const lastRun = new Map<string, number>();

   return {
      online: true,
      unread: 0,
      threads: {},
      outgoing: [],
      drafts: {},
      typing: {},

      connect: async (workspaceId) => {
         const { id: me, name = '', avatarUrl } = await loadCurrentUser();
         set({ self: { id: me, name, avatarUrl } });
         if (get().workspaceId !== workspaceId || get().me !== me)
            set({
               workspaceId,
               me,
               unread: 0,
               conversations: undefined,
               listError: undefined,
               threads: {},
               typing: {},
               // Text of another account must neither show nor be sent. VI: Chữ của tài khoản khác không được hiện hay gửi.
               ...(get().me === me ? {} : { outgoing: [], drafts: {} }),
            });
         await refreshUnread(workspaceId);
      },
      setOnline: (online) => set({ online }),
      // Events sent during the gap are lost: everything on screen is read again.
      // VI: Sự kiện gửi trong lúc mất kết nối bị mất: đọc lại mọi thứ đang hiển thị.
      reconnected: () => {
         refresh();
         void flush();
         for (const [id, thread] of Object.entries(get().threads)) {
            if (thread?.status !== 'ready') continue;
            void refreshConversation(id);
            const last = thread.messages.at(-1)?.seq ?? 0;
            void scoped(chat.loadMessages(id, { before: last + 1, limit: 100 }))
               .then(({ data }) =>
                  // Only the part already loaded, so no gap appears. VI: Chỉ phần đã tải, để không tạo khoảng trống.
                  merge(
                     id,
                     data.filter(({ seq }) => seq >= (thread.messages[0]?.seq ?? 0))
                  )
               )
               .catch(() => undefined)
               .then(() => catchUp(id));
         }
      },

      onEvent: (event) => {
         const { conversationId: id, userId, messageId } = event;
         const { me, threads, workspaceId } = get();
         switch (event.type) {
            case 'chat.message.created':
               if (event.authorId) stopTyping(id, event.authorId);
               if (event.authorId !== me) {
                  // What arrives while nobody looks starts at a fresh "New messages" line.
                  // VI: Tin tới lúc không ai nhìn sẽ nằm dưới một vạch "Tin mới" mới.
                  const read = threads[id]?.conversation?.lastReadSeq;
                  if (read !== undefined && !isWatching()) patch(id, { newAfter: read });
                  if (workspaceId) void showChatNotification(workspaceId, event, me);
               }
               void catchUp(id);
               refresh();
               return;
            case 'chat.message.updated':
               refresh();
               if (threads[id]?.messages.some((message) => message.id === messageId))
                  void scoped(chat.getMessage(messageId!))
                     .then((message) => merge(id, [message]))
                     .catch(() => undefined);
               return;
            case 'chat.read': {
               if (userId === me) refresh();
               const conversation = threads[id]?.conversation;
               if (conversation)
                  patch(id, {
                     conversation: {
                        ...conversation,
                        members: conversation.members.map((member) =>
                           member.id === userId
                              ? {
                                   ...member,
                                   lastReadSeq: Math.max(member.lastReadSeq, event.seq ?? 0),
                                }
                              : member
                        ),
                     },
                  });
               return;
            }
            case 'chat.typing':
               if (!userId) return;
               clearTimeout(typingTimers.get(`${id}/${userId}`));
               typingTimers.set(
                  `${id}/${userId}`,
                  setTimeout(() => stopTyping(id, userId), TYPING_MS)
               );
               set(({ typing }) => ({
                  typing: { ...typing, [id]: [...new Set([...(typing[id] ?? []), userId])] },
               }));
               return;
            case 'chat.conversation.changed':
               refresh();
               if (threads[id]?.status === 'missing') void get().open(id);
               else if (threads[id]) void refreshConversation(id);
               return;
            case 'chat.conversation.removed':
               missing(id);
               refresh();
         }
      },

      loadList: async () => {
         const { workspaceId } = get();
         if (workspaceId) await refreshList(workspaceId);
      },
      refreshPresence: (id) => {
         void get().loadList();
         if (id && get().threads[id]?.status === 'ready') void refreshConversation(id);
      },
      open: async (id, messageId) => {
         const run = ++runs;
         lastRun.set(id, run);
         if (get().threads[id]?.status !== 'ready') patch(id, NO_THREAD);
         try {
            const [conversation, target] = await scoped(
               Promise.all([
                  chat.getConversation(id),
                  messageId ? chat.getMessage(messageId).catch(() => undefined) : undefined,
               ])
            );
            const around =
               target?.conversationId === id
                  ? target.seq
                  : conversation.unread > MANY_UNREAD
                    ? conversation.lastReadSeq
                    : undefined;
            const page = await scoped(
               chat.loadMessages(id, around === undefined ? {} : { around })
            );
            if (run !== lastRun.get(id)) return;
            patch(id, {
               status: 'ready',
               conversation,
               messages: page.data,
               ...page.meta,
               newAfter: conversation.unread ? conversation.lastReadSeq : undefined,
               target: target?.conversationId === id ? target.id : undefined,
               opened: run,
            });
            void catchUp(id);
         } catch (reason) {
            if (run !== lastRun.get(id) || get().threads[id]?.status === 'ready') return;
            const gone = reason instanceof ApiRequestError && [403, 404].includes(reason.status);
            patch(id, { ...NO_THREAD, status: gone ? 'missing' : 'failed' });
         }
      },
      loadOlder: async (id) => {
         const first = get().threads[id]?.messages[0]?.seq;
         if (!first) return;
         const page = await scoped(chat.loadMessages(id, { before: first }));
         if (get().threads[id]?.messages[0]?.seq !== first) return;
         merge(id, page.data, { hasOlder: page.meta.hasOlder });
      },
      loadNewer: async (id) => {
         const last = get().threads[id]?.messages.at(-1)?.seq;
         if (!last) return;
         const page = await scoped(chat.loadMessages(id, { after: last }));
         if (get().threads[id]?.messages.at(-1)?.seq !== last) return;
         merge(id, page.data, { hasNewer: page.meta.hasNewer });
      },
      setConversation: (conversation) => {
         patch(conversation.id, { conversation });
         void get().loadList();
      },
      setMessage: (message) => merge(message.conversationId, [message]),
      read: async (id) => {
         const thread = get().threads[id];
         const last = thread?.messages.at(-1)?.seq ?? 0;
         const { conversation } = thread ?? {};
         if (!conversation || last <= conversation.lastReadSeq) return;
         // Set first, so scrolling does not send the same number again.
         // VI: Đặt trước để cuộn trang không gửi lại cùng một số.
         patch(id, {
            conversation: { ...conversation, lastReadSeq: last, unread: 0, mentioned: false },
         });
         try {
            await chat.markRead(id, last);
            refresh();
         } catch {
            const now = get().threads[id]?.conversation;
            if (now?.lastReadSeq === last)
               patch(id, { conversation: { ...now, lastReadSeq: conversation.lastReadSeq } });
         }
      },
      setDraft: (id, change) =>
         set(({ drafts }) => ({
            drafts: { ...drafts, [id]: change(drafts[id] ?? EMPTY_DRAFT) },
         })),
      send: (message) => {
         set(({ outgoing }) => ({
            outgoing: [...outgoing, { ...message, createdAt: new Date().toISOString() }],
         }));
         void flush();
      },
      retry: (clientKey) => {
         set(({ outgoing }) => ({
            outgoing: outgoing.map((item) =>
               item.clientKey === clientKey ? { ...item, error: undefined } : item
            ),
         }));
         void flush();
      },
      discard: (clientKey) =>
         set(({ outgoing }) => ({
            outgoing: outgoing.filter((item) => item.clientKey !== clientKey),
         })),
   };
});
