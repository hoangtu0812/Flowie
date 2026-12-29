import { splitMentions } from '../issues/mention-text';
import { dayIn, formatDay } from '../shared/date-format';
import { parseInstant } from '../../lib/time';
import type { ChatMessage, Conversation } from './chat-types';

export type TextPart = { kind: 'text' | 'bold' | 'code' | 'link' | 'mention'; text: string };

const INLINE = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|(https?:\/\/[^\s<>"]+)/g;

/**
 * Splits the plain text of a message into the few formats Chat shows: **bold**, `code`, web links and
 * the mentions of `names`. The parts are rendered as React text, so nothing in a message becomes HTML.
 * VI: Tách chữ thuần của tin nhắn thành vài định dạng Chat hiển thị: **đậm**, `mã`, link web và phần
 * VI: nhắc các tên trong `names`. Các phần được render như chữ của React nên không gì trong tin thành HTML.
 */
export function messageParts(content: string, names: string[]): TextPart[] {
   const parts: TextPart[] = [];
   const add = (kind: TextPart['kind'], text: string) => {
      if (text) parts.push({ kind, text });
   };
   const plain = (text: string) => {
      for (const part of splitMentions(text, names))
         if (typeof part === 'string') add('text', part);
         else add('mention', part.mention);
   };
   let last = 0;
   for (const match of content.matchAll(INLINE)) {
      plain(content.slice(last, match.index));
      const [whole, bold, code, link] = match;
      last = match.index + whole.length;
      if (bold) add('bold', bold);
      else if (code) add('code', code);
      else {
         // Punctuation after a link belongs to the sentence. VI: Dấu câu sau link thuộc về câu văn.
         const url = link.replace(/[.,;:!?)\]}'"]+$/, '');
         add('link', url);
         last -= link.length - url.length;
      }
   }
   plain(content.slice(last));
   return parts;
}

/** A message on one line, without format marks. VI: Tin nhắn trên một dòng, bỏ dấu định dạng. */
export const oneLine = (content: string) =>
   content
      .replace(/\*\*([^*\n]+)\*\*|`([^`\n]+)`/g, '$1$2')
      .replace(/\s+/g, ' ')
      .trim();

/**
 * The given name of a Vietnamese full name: its last word, or the last two when the last is "Anh",
 * which alone reads as a pronoun. A suffix in brackets, common in Microsoft accounts, is ignored.
 * VI: Tên gọi của một họ tên tiếng Việt: chữ cuối, hoặc hai chữ cuối khi chữ cuối là "Anh" vì đứng một
 * VI: mình dễ hiểu thành đại từ. Bỏ phần trong ngoặc ở cuối, thường gặp ở tài khoản Microsoft.
 */
export function shortName(name: string): string {
   const words = name
      .replace(/\s*[([].*$/, '')
      .trim()
      .split(/\s+/);
   return words.slice(words.length > 2 && words.at(-1) === 'Anh' ? -2 : -1).join(' ') || name;
}

export const otherMembers = (conversation: Conversation, me?: string) =>
   conversation.members.filter((member) => member.id !== me);

/** Label of a person's state; someone who left the workspace keeps their name in old chats. VI: Nhãn trạng thái của một người; người đã rời workspace vẫn còn tên trong chat cũ. */
export const presence = (member?: { active: boolean; isOnline: boolean }) =>
   member && !member.active ? 'No longer active' : member?.isOnline ? 'Online' : 'Offline';

/** Name shown for a conversation: its own, or its people. VI: Tên hiển thị của cuộc trò chuyện: tên riêng, hoặc tên người tham gia. */
export function conversationTitle(conversation: Conversation, me?: string): string {
   if (conversation.name) return conversation.name;
   const others = otherMembers(conversation, me);
   if (conversation.kind === 'direct') return others[0]?.name ?? 'Chat';
   const shown = others.slice(0, 4).map((member) => shortName(member.name));
   const hidden = conversation.memberCount - 1 - shown.length;
   return [...shown, ...(hidden > 0 ? [`+${hidden}`] : [])].join(', ') || 'Chat';
}

export function fileSize(bytes: number): string {
   if (bytes < 1024) return `${bytes} B`;
   if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
   return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type TimeLabels = { today: string; yesterday: string };

/** `HH:MM` of an instant in the account's time zone. VI: `HH:MM` của một thời điểm theo múi giờ tài khoản. */
export const clock = (value: string, timezone: string) =>
   new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: timezone,
   }).format(parseInstant(value));

const DAY = 86_400_000;
const daysAgo = (value: string, timezone: string, now: Date) =>
   (Date.parse(dayIn(timezone, now)) - Date.parse(dayIn(timezone, parseInstant(value)))) / DAY;

/** The day of a message as a separator. VI: Ngày của tin nhắn làm vạch chia. */
export function dayLabel(
   value: string,
   { timezone, locale, today, yesterday }: { timezone: string; locale: string } & TimeLabels,
   now = new Date()
): string {
   const days = daysAgo(value, timezone, now);
   if (days === 0) return today;
   if (days === 1) return yesterday;
   return formatDay(dayIn(timezone, parseInstant(value)), locale);
}

/**
 * When something happened, as short as a list allows: the hour today, then "Yesterday", the weekday
 * within a week, and the date.
 * VI: Thời điểm viết gọn cho danh sách: giờ nếu là hôm nay, rồi "Hôm qua", thứ trong tuần, và ngày.
 */
export function listTime(
   value: string,
   options: { timezone: string; locale: string; yesterday: string },
   now = new Date()
): string {
   const { timezone, locale, yesterday } = options;
   const days = daysAgo(value, timezone, now);
   if (days <= 0) return clock(value, timezone);
   if (days === 1) return yesterday;
   if (days < 7)
      return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: timezone }).format(
         parseInstant(value)
      );
   return formatDay(dayIn(timezone, parseInstant(value)), locale, true);
}

/**
 * Adds or replaces messages by id, in reading order, and brings the quotes of the changed ones up to
 * date, because the server reports an edited or deleted message once and not each reply to it.
 * VI: Thêm hoặc thay tin theo id, theo thứ tự đọc, và cập nhật phần trích dẫn các tin vừa đổi, vì máy
 * VI: chủ báo tin bị sửa hoặc xoá một lần chứ không báo từng tin trả lời nó.
 */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
   if (!incoming.length) return current;
   const changed = new Map(incoming.map((message) => [message.id, message]));
   const merged = new Map([...current, ...incoming].map((message) => [message.id, message]));
   return [...merged.values()]
      .map((message) => {
         const quoted = message.replyTo && changed.get(message.replyTo.id);
         if (!quoted || !message.replyTo) return message;
         return {
            ...message,
            replyTo: {
               ...message.replyTo,
               excerpt: quoted.content.slice(0, 200),
               filename: quoted.attachments[0]?.filename ?? null,
               deleted: Boolean(quoted.deletedAt),
            },
         };
      })
      .sort((left, right) => left.seq - right.seq);
}
