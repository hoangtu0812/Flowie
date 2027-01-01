// What Chat between people passes around, as the server sends it, and how it reads (DTD-2419). Shared by the main process and the window, so a
// notice and the list call a conversation the same. The rules are Flowie web's (apps/web/features/chat).
// VI: Dữ liệu của Chat giữa người với người, đúng như máy chủ gửi, và cách nó hiện thành chữ (DTD-2419). Dùng chung cho tiến trình chính và cửa
// VI: sổ, để thông báo và danh sách gọi cùng một tên. Quy tắc theo Flowie web (apps/web/features/chat).
export type Person = { id: string; name: string; title?: string | null };
export type Member = Person & { active: boolean; isOnline: boolean; lastReadSeq: number };
export type Conversation = {
   id: string;
   workspaceId: string;
   // For links to the web; older servers do not send it. VI: Cho liên kết tới web; máy chủ cũ không gửi.
   workspaceSlug?: string;
   // Set when it was asked for by the id of a chat merged into this one: its own id, which events carry. VI: Có khi được hỏi bằng id của một cuộc đã nhập vào cuộc này: id thật, là id mà sự kiện mang theo.
   mergedIntoId?: string | null;
   // A direct chat whose two people are no longer together in any workspace of it. VI: Chat riêng mà hai người không còn cùng ở workspace nào của nó.
   readOnly?: boolean;
   kind: 'direct' | 'group';
   ownerId?: string | null;
   name: string | null;
   lastMessageAt: string;
   lastReadSeq: number;
   unread: number;
   mentioned: boolean;
   muted: boolean;
   memberCount: number;
   onlineCount: number;
   // At most four others in the list, everyone in the detail. VI: Tối đa bốn người khác ở danh sách, đủ mọi người ở chi tiết.
   members: Member[];
   lastMessage: { id: string; authorId: string; authorName: string; excerpt: string; filename: string | null; deleted: boolean; createdAt: string } | null;
};
export type Quote = { id: string; authorId: string; authorName: string; excerpt: string; filename: string | null; deleted: boolean };
export const quoteOf = ({ id, author, content, attachments, deletedAt }: Message): Quote => ({ id, authorId: author.id, authorName: author.name, excerpt: content.slice(0, 200), filename: attachments[0]?.filename ?? null, deleted: !!deletedAt });
// `id` and `workspaceSlug` only when accessible; the workspace may be another than the conversation's. VI: `id` và `workspaceSlug` chỉ có khi được xem; workspace có thể khác của cuộc trò chuyện.
export type IssueCard = { id?: string; workspaceSlug?: string; identifier: string; accessible: boolean; title?: string; dueDate?: string | null; status?: { name: string; color: string }; assignee?: Person | null };
// `at`: the ids of the workspaces shared with this person, the one that is open first. VI: `at`: id các workspace cùng chung với người này, workspace đang mở đứng đầu.
export type Known = Person & { isOnline: boolean; at: string[] };
export type SentFile = ChatFile & { createdAt: string; messageId: string; uploadedBy: Person };
export type TaskPlace = { id: string; name: string; teamId: string; people: Person[] };
export type ChatFile = { id: string; filename: string; mimeType: string; size: number };
export type Message = {
   id: string;
   conversationId: string;
   seq: number;
   author: Person;
   content: string;
   mentionIds: string[];
   replyTo: Quote | null;
   reactions: { emoji: string; count: number; reacted: boolean; userIds: string[] }[];
   attachments: ChatFile[];
   issues: IssueCard[];
   clientKey: string | null;
   createdAt: string;
   editedAt: string | null;
   deletedAt: string | null;
};
export type MessagePage = { data: Message[]; meta: { hasOlder: boolean; hasNewer: boolean } };
// `again`: the connection is back after a gap, and what was sent meanwhile has to be read. The rest is the server's, and names only what changed.
// VI: `again`: kết nối đã trở lại sau một khoảng trống, và những gì được gửi trong lúc đó phải đọc lại. Phần còn lại là của máy chủ, chỉ nêu cái gì đã đổi.
export type PeopleEvent = { type: string; conversationId: string; messageId?: string; seq?: number; authorId?: string; userId?: string; muted?: boolean; mentioned?: boolean } | { type: 'again' };
// What an operation answers. `status` 0: the server was not reached, so nothing is known of what became of it.
// VI: Kết quả của một hành động. `status` 0: không tới được máy chủ, nên không biết việc đó đã ra sao.
export type PeopleAnswer<T = unknown> = { data: T; meta?: MessagePage['meta'] } | { status: number; message?: string };

// "@tu" finds "Từ": case and Vietnamese marks do not count. VI: "@tu" tìm được "Từ": không phân biệt hoa thường và dấu.
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

// What a Vietnamese full name is called by: its last word, or two when the last is "Anh", which alone reads as a pronoun. A suffix in brackets, as
// company accounts have, is left out. VI: Tên gọi của một họ tên tiếng Việt: chữ cuối, hoặc hai chữ khi chữ cuối là "Anh" vì đứng một mình dễ hiểu
// VI: thành đại từ. Bỏ phần trong ngoặc ở cuối, thường gặp ở tài khoản công ty.
export function shortName(name: string) {
   const words = name.replace(/\s*[([].*$/, '').trim().split(/\s+/);
   return words.slice(words.length > 2 && words.at(-1) === 'Anh' ? -2 : -1).join(' ') || name;
}

// A person as a round mark: the first letters of the first and the last word of the name, in a colour of their own.
// VI: Một người thành dấu tròn: chữ đầu của từ đầu và từ cuối trong tên, với một màu riêng.
const FACES = ['#2280a0', '#d0336f', '#1f8468', '#6d5fe0', '#b45f14', '#4a6fd4'];
export const initials = (name: string) => {
   const words = name.trim().split(/\s+/);
   return `${words[0]?.[0] ?? '?'}${words.length > 1 ? words.at(-1)![0] : (words[0]?.[1] ?? '')}`.toUpperCase();
};
export const faceOf = (name: string) => FACES[[...name].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) >>> 0, 0) % FACES.length];

export const othersIn = ({ members }: Conversation, me?: string) => members.filter(({ id }) => id !== me);
export function titleOf(conversation: Conversation, me?: string) {
   if (conversation.name) return conversation.name;
   const others = othersIn(conversation, me);
   if (conversation.kind === 'direct') return others[0]?.name ?? 'Chat';
   const shown = others.slice(0, 4).map(({ name }) => shortName(name));
   const hidden = conversation.memberCount - 1 - shown.length;
   return [...shown, ...(hidden > 0 ? [`+${hidden}`] : [])].join(', ') || 'Chat';
}

export type Part = { kind: 'text' | 'bold' | 'code' | 'link' | 'mention'; text: string };
// A link ends before a character that is not seen or turns the writing round, so it opens what it shows. VI: Link kết thúc trước ký tự không nhìn thấy hoặc làm đảo chiều chữ, để nơi mở ra đúng như chữ hiện ra.
const INLINE = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|(https?:\/\/[^\s<>"\p{Cc}\p{Cf}]+)/gu;
// The few formats a message has; each part is drawn as text, so nothing in a message ever becomes HTML. A name counts as a mention only
// with no letter or digit against it, and a longer name wins over one it begins with.
// VI: Vài định dạng mà một tin có; mỗi phần được vẽ như chữ, nên không gì trong tin thành HTML. Tên chỉ được coi là nhắc khi không dính chữ hay
// VI: số nào, và tên dài thắng tên ngắn là phần đầu của nó.
export function partsOf(content: string, names: string[]): Part[] {
   const parts: Part[] = [];
   const add = (kind: Part['kind'], text: string) => text && parts.push({ kind, text });
   const known = [...new Set(names.filter(Boolean))].sort((one, other) => other.length - one.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
   const mentions = known.length ? new RegExp(`(?<![\\p{L}\\p{N}_@])(@(?:${known.join('|')}))(?![\\p{L}\\p{N}_])`, 'u') : undefined;
   const words = (text: string) => (mentions ? text.split(mentions) : [text]).forEach((one, at) => add(at % 2 ? 'mention' : 'text', one));
   let last = 0;
   for (const match of content.matchAll(INLINE)) {
      words(content.slice(last, match.index));
      const [whole, bold, code, link] = match;
      last = match.index + whole.length;
      if (bold) add('bold', bold);
      else if (code) add('code', code);
      else {
         // Punctuation after a link belongs to the sentence. VI: Dấu câu sau link thuộc về câu văn.
         const url = link!.replace(/[.,;:!?)\]}'"]+$/, '');
         add('link', url);
         last -= link!.length - url.length;
      }
   }
   words(content.slice(last));
   return parts;
}
// Who a message is told to: those picked from the list and still named in it, and those whose full name was typed when nobody else has it.
// VI: Tin được báo cho ai: người đã chọn trong danh sách mà tên còn trong tin, và người có họ tên được gõ đủ khi không ai khác trùng tên.
export function mentionsIn(content: string, members: Person[], picked: string[]) {
   const named = new Set(partsOf(content, members.map(({ name }) => name)).flatMap(({ kind, text }) => (kind === 'mention' ? text.slice(1) : [])));
   return members
      .filter(({ id, name }) => (picked.includes(id) ? content.includes(`@${name}`) : named.has(name) && members.filter((one) => one.name === name).length === 1))
      .map(({ id }) => id);
}

export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
// The kinds the server shows as pictures. SVG is not one: it can carry a script. VI: Các loại máy chủ cho hiện như ảnh. Không có SVG vì nó mang được mã lệnh.
export const PICTURE = /^image\/(?:png|jpeg|gif|webp|avif)$/;
// A name from the server that can stand for one new file in a folder, and nothing else: no path, no mark that hides the real ending (the ones that
// turn the writing round), nothing Windows reads as a device or a stream. The end is kept when it is too long, since it says what the file is.
// VI: Tên từ máy chủ, làm thành tên của đúng một tệp mới trong thư mục và không gì khác: không đường dẫn, không ký tự che đuôi thật (loại đảo chiều
// VI: chữ), không gì Windows hiểu là thiết bị hay luồng phụ. Quá dài thì giữ phần cuối, vì nó cho biết tệp là gì.
export function safeFileName(name: string) {
   const clean = name.split(/[\\/]/).pop()!.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>:"|?*]/gu, '_').slice(-180).replace(/^[. ]+|[. ]+$/g, '');
   return !clean ? 'file' : /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(clean) ? `_${clean}` : clean;
}
// The day of a date without an hour, which no time zone may move. VI: Ngày của một mốc không có giờ, múi giờ nào cũng không được làm lệch.
export const dayMonth = (date: string) => date.slice(5, 10).split('-').reverse().map(Number).join('/');

export const oneLine = (content: string) => content.replace(/\*\*([^*\n]+)\*\*|`([^`\n]+)`/g, '$1$2').replace(/\s+/g, ' ').trim();

// The server writes UTC, with or without its mark. VI: Máy chủ ghi giờ UTC, có hoặc không có ký hiệu.
export const instant = (value: string) => new Date(/(?:z|[+-]\d\d:?\d\d)$/i.test(value) ? value : `${value}Z`);
export const clock = (value: string) => instant(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const daysAgo = (value: string, now: Date) => Math.round((midnight(now) - midnight(instant(value))) / 86_400_000);
const ago = (days: number, lang: 'vi' | 'en') => (days === 0 ? { vi: 'Hôm nay', en: 'Today' } : { vi: 'Hôm qua', en: 'Yesterday' })[lang];
const day = (value: string, lang: 'vi' | 'en', more: Intl.DateTimeFormatOptions) => instant(value).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB', more).replaceAll('-', '/');
// The weekday helps within a week; before it the year does. VI: Trong vòng một tuần thì có thứ; cũ hơn thì có năm.
export function dayLabel(value: string, lang: 'vi' | 'en', now = new Date()) {
   const days = daysAgo(value, now);
   return days === 0 || days === 1 ? ago(days, lang) : day(value, lang, { day: '2-digit', month: '2-digit', ...(days > 1 && days < 7 ? { weekday: 'long' } : { year: 'numeric' }) });
}
// As short as a list allows: the hour today, then "Yesterday", the weekday within a week, and the date. VI: Ngắn vừa cho danh sách: giờ nếu là hôm nay, rồi "Hôm qua", thứ trong tuần, và ngày.
export function listTime(value: string, lang: 'vi' | 'en', now = new Date()) {
   const days = daysAgo(value, now);
   return days <= 0 ? clock(value) : days === 1 ? ago(1, lang) : day(value, lang, days < 7 ? { weekday: 'short' } : { day: '2-digit', month: '2-digit' });
}

// Messages of one person that follow each other within ten minutes are one group: one face, one name, even gaps (DTD-2437).
// VI: Các tin liền nhau của một người, cách nhau trong mười phút, là một cụm: một mặt, một tên, khoảng cách đều (DTD-2437).
export const together = (before: string, after: string) => Math.abs(Date.parse(after) - Date.parse(before)) <= 600_000;
// One to three emoji and nothing else are drawn large. VI: Chỉ có từ một tới ba biểu tượng cảm xúc thì vẽ lớn.
export const onlyEmoji = (text: string) => /^(?:\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\ufe0f]*(?:\u200d\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\ufe0f]*)*\s*){1,3}$/u.test(text);

// Adds or replaces messages, in reading order. The quotes of the changed ones follow, since the server tells of an edited message once and not
// of each reply to it. VI: Thêm hoặc thay tin, theo thứ tự đọc. Phần trích dẫn các tin vừa đổi được cập nhật theo, vì máy chủ báo tin bị sửa một
// VI: lần chứ không báo từng tin trả lời nó.
export function mergeMessages(current: Message[], incoming: Message[]) {
   if (!incoming.length) return current;
   const changed = new Map(incoming.map((message) => [message.id, message]));
   return [...new Map([...current, ...incoming].map((message) => [message.id, message])).values()]
      .map((message) => {
         const quoted = message.replyTo && changed.get(message.replyTo.id);
         return quoted ? { ...message, replyTo: quoteOf(quoted) } : message;
      })
      .sort((one, other) => one.seq - other.seq);
}
