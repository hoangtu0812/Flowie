// Chat images for a phone. The phone never sends or receives a path of this computer: an image is named by
// a reference, its file name inside the folder of that chat, and every reference is checked here, in the
// daemon, because a phone's calls never pass the app's window (ai/ipc.ts).
// VI: Ảnh trong chat cho điện thoại. Điện thoại không bao giờ gửi hay nhận đường dẫn của máy này: ảnh được gọi bằng
// VI: mã tham chiếu, tức tên file trong thư mục của chat đó, và mọi mã đều được kiểm tra tại đây, trong daemon, vì lời
// VI: gọi của điện thoại không đi qua cửa sổ app (ai/ipc.ts).
import { basename } from 'node:path';
import { imageTypeOf, MOST_ATTACHMENTS, MOST_IMAGE_BYTES, type Attachments } from '../ai/attachments';
import { Problem } from '../ai/git';
import type { ChatAttachment } from '../ai/types';
import type { PhoneAttachment } from './protocol';

// An image goes to the phone whole only up to this size when no thumbnail could be made.
// VI: Khi không tạo được ảnh thu nhỏ, ảnh chỉ được gửi nguyên cho điện thoại tới cỡ này.
const MOST_WHOLE = 512 * 1024;
// Uploads that may be unfinished at once; a phone that went away leaves its own, and the oldest is dropped.
// VI: Số lượt tải lên được dở dang cùng lúc; điện thoại mất kết nối để lại lượt của nó, và lượt cũ nhất bị bỏ.
const MOST_UPLOADS = 10;

const named = ({ name, mime, size, path }: ChatAttachment): PhoneAttachment => ({ name, mime, size, ref: basename(path) });

export class PhoneImages {
   private readonly uploads = new Map<string, string>();

   constructor(
      private readonly kept: Attachments,
      private readonly isOpen: (chatId: string) => boolean,
      // A small JPEG of the image, or nothing when the system cannot make one.
      // VI: Bản JPEG nhỏ của ảnh, hoặc không có gì khi hệ thống không tạo được.
      private readonly shrink: (path: string, bytes: Buffer) => Promise<Buffer | undefined>
   ) {}

   private chat(chatId: unknown) {
      if (typeof chatId !== 'string' || !this.isOpen(chatId)) throw new Problem('Cuộc chat này chưa mở.', 'This chat is not open.');
      return chatId;
   }

   // One part of an image; the last one keeps it. VI: Một phần của ảnh; phần cuối thì giữ ảnh lại.
   save(chatId: unknown, name: unknown, upload: unknown, part: unknown, last: unknown): PhoneAttachment | null {
      const chat = this.chat(chatId);
      const key = `${chat}:${String(upload)}`;
      const data = (this.uploads.get(key) ?? '') + (typeof part === 'string' ? part : '');
      this.uploads.delete(key);
      if (data.length > Math.ceil(MOST_IMAGE_BYTES / 3) * 4) throw new Problem('Ảnh tối đa 5 MB.', 'An image may be at most 5 MB.');
      if (last !== true) {
         this.uploads.set(key, data);
         if (this.uploads.size > MOST_UPLOADS) this.uploads.delete(this.uploads.keys().next().value!);
         return null;
      }
      const mime = imageTypeOf(Buffer.from(data.slice(0, 64), 'base64'));
      if (!mime) throw new Problem('Chỉ gửi được ảnh PNG, JPEG, GIF hoặc WebP.', 'Only PNG, JPEG, GIF or WebP images can be sent.');
      return named(this.kept.save(chat, typeof name === 'string' ? name : 'photo', mime, data));
   }

   async thumbnail(chatId: unknown, ref: unknown) {
      const found = this.kept.image(this.chat(chatId), ref);
      if (!found) return '';
      const small = await this.shrink(found.file.path, found.bytes).catch(() => undefined);
      if (small?.length) return `data:image/jpeg;base64,${small.toString('base64')}`;
      return found.bytes.length <= MOST_WHOLE ? `data:${found.file.mime};base64,${found.bytes.toString('base64')}` : '';
   }

   // The files of a phone's message. One that is not an image of this chat stops the message, so nothing is
   // left out without the person noticing. An older phone app sends no list.
   // VI: File của một tin nhắn từ điện thoại. Chỉ cần một file không phải ảnh của chat này là tin không được gửi, để
   // VI: không có gì bị gửi thiếu mà người dùng không biết. App điện thoại cũ không gửi danh sách.
   take(chatId: unknown, refs: unknown): ChatAttachment[] {
      if (refs === undefined || refs === null) return [];
      if (!Array.isArray(refs) || refs.length > MOST_ATTACHMENTS) {
         throw new Problem('Tối đa 5 ảnh mỗi tin nhắn.', 'At most 5 images a message.');
      }
      const chat = this.chat(chatId);
      return refs.map((ref) => {
         const found = this.kept.image(chat, ref);
         if (!found) throw new Problem('Máy tính không có ảnh này trong cuộc chat.', 'The computer does not have this image in this chat.');
         return found.file;
      });
   }
}

// A chat's record, state or snapshot as a phone gets it: attachments carry a reference instead of a path.
// VI: Bản ghi, trạng thái hay toàn bộ chat khi gửi cho điện thoại: đính kèm mang mã tham chiếu thay cho đường dẫn.
export function withoutPaths<T>(value: T): T {
   const one = value as { kind?: string; attachments?: ChatAttachment[]; records?: unknown[]; queued?: unknown[] } | undefined;
   // The phone app knows such a line by its old name, until DTD-2163. VI: App điện thoại biết loại dòng này bằng tên cũ, tới DTD-2163.
   if (one?.kind === 'note') return { ...one, kind: 'bot' } as T;
   if (!one || typeof one !== 'object' || !(one.attachments || one.records || one.queued)) return value;
   return {
      ...one,
      ...(one.attachments && { attachments: one.attachments.map(named) }),
      ...(one.records && { records: one.records.map((record) => withoutPaths(record)) }),
      ...(one.queued && { queued: one.queued.map((item) => withoutPaths(item)) }),
   } as T;
}
