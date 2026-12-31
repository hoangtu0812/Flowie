// Chat images for a phone. The phone never sends or receives a path of this computer: an image is named by
// a reference, its file name inside the folder of that chat, and every reference is checked here, in the
// daemon, because a phone's calls never pass the app's window (ai/ipc.ts).
// VI: Ảnh trong chat cho điện thoại. Điện thoại không bao giờ gửi hay nhận đường dẫn của máy này: ảnh được gọi bằng
// VI: mã tham chiếu, tức tên file trong thư mục của chat đó, và mọi mã đều được kiểm tra tại đây, trong daemon, vì lời
// VI: gọi của điện thoại không đi qua cửa sổ app (ai/ipc.ts).
import { rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { quoteForShell } from '../ai/agents';
import { Attachments, imageTypeOf, MOST_ATTACHMENTS, MOST_IMAGE_BYTES } from '../ai/attachments';
import { Problem } from '../ai/git';
import type { Ptys } from '../ai/pty';
import type { ChatAttachment, ChatState } from '../ai/types';
import { isSecret } from './phone';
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
      return named(this.kept.save(chat, typeof name === 'string' ? name : `photo.${mime.slice('image/'.length)}`, mime, data));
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

// Images for the program that runs in a terminal. A terminal takes text only, so this computer keeps the image and puts its
// path where the person types, without Enter; the phone learns neither the path nor the name. Each terminal has a folder of
// its own, which goes when the terminal ends; a daemon that starts has no terminal yet, so what is left there is swept.
// VI: Ảnh cho chương trình chạy trong terminal. Terminal chỉ nhận chữ, nên máy này giữ ảnh và đặt đường dẫn vào chỗ người dùng
// VI: đang gõ, không nhấn Enter; điện thoại không biết đường dẫn hay tên file. Mỗi terminal có thư mục riêng, mất khi terminal kết
// VI: thúc; daemon vừa khởi động chưa có terminal nào, nên những gì còn sót ở đó được dọn.
export class TerminalImages {
   private readonly images: PhoneImages;

   constructor(
      private readonly root: string,
      private readonly ptys: Pick<Ptys, 'isAlive' | 'paste'>,
      // Whether an agent has the terminal, not the shell. VI: Terminal đang do agent dùng, không phải shell.
      private readonly hasAgent: (ptyId: string) => boolean
   ) {
      this.sweep();
      this.images = new PhoneImages(new Attachments(root), () => true, async () => undefined);
   }

   // Without the hyphens: `abcd-1234` inside an id would be read as a task that was pasted (terminal-agents.ts).
   // VI: Bỏ dấu gạch: `abcd-1234` nằm trong id sẽ bị đọc thành một task vừa được dán (terminal-agents.ts).
   private folder = (ptyId: string) => ptyId.replaceAll('-', '');

   // One part of an image; after the last one its path is in the terminal. VI: Một phần của ảnh; sau phần cuối, đường dẫn đã ở trong terminal.
   add(ptyId: unknown, upload: unknown, part: unknown, last: unknown) {
      const closed = () => new Problem('Terminal này đã đóng, nên ảnh không được gửi.', 'This terminal is closed, so the image was not sent.');
      if (typeof ptyId !== 'string' || !this.ptys.isAlive(ptyId)) throw closed();
      const folder = this.folder(ptyId);
      const kept = this.images.save(folder, undefined, upload, part, last);
      if (!kept) return null;
      const [{ path }] = this.images.take(folder, [kept.ref]);
      // An agent takes off the quotes around a path, but does not read a shell's way of writing a quote inside them.
      // VI: Agent bỏ dấu nháy bao quanh đường dẫn, nhưng không hiểu cách shell viết dấu nháy nằm bên trong.
      const quoted = path.includes("'") && this.hasAgent(ptyId) ? `"${path}"` : quoteForShell(path);
      if (!this.ptys.paste(ptyId, `${quoted} `)) throw closed();
      return null;
   }

   forget(ptyId: string) {
      this.sweep(this.folder(ptyId));
   }

   // A file still open in another program stays until the next sweep. VI: File đang được chương trình khác mở thì ở lại tới lần dọn sau.
   private sweep(folder = '') {
      try {
         rmSync(join(this.root, folder), { recursive: true, force: true });
      } catch (cause) {
         console.error('[mobile] terminal images not removed:', (cause as NodeJS.ErrnoException).code);
      }
   }
}

// A chat's record, state or snapshot as a phone gets it: attachments carry a reference instead of a path, and what a move says of its files leaves
// out the names of those that may hold secrets, as `mobile.moveLook` does. When only such files stopped a move, `said` tells that instead.
// VI: Bản ghi, trạng thái hay toàn bộ chat khi gửi cho điện thoại: đính kèm mang mã tham chiếu thay cho đường dẫn, và phần nói về file của lần
// VI: chuyển chat không nêu tên file có thể chứa bí mật, như `mobile.moveLook`. Khi chỉ các file đó cản việc chuyển thì `said` nói điều đó thay vào.
const SECRETS_STOPPED = 'File có thể chứa bí mật không sang đó được. Hãy chọn lại trên máy tính.\nFiles that may hold secrets cannot go there. Choose again on the computer.';
export function withoutPaths<T>(value: T): T {
   const one = value as { attachments?: ChatAttachment[]; records?: unknown[]; queued?: unknown[]; moved?: { files?: string[] } } & Partial<Pick<ChatState, 'next' | 'stuck'>> | undefined;
   if (!one || typeof one !== 'object' || !(one.attachments || one.records || one.queued || one.moved || one.next || one.stuck)) return value;
   const told = (files: string[]) => files.filter((path) => !isSecret(path));
   const files = one.stuck?.files?.filter(({ path }) => !isSecret(path));
   return {
      ...one,
      ...(one.moved?.files && { moved: { ...one.moved, files: told(one.moved.files) } }),
      ...(one.next && { next: { ...one.next, files: told(one.next.files), ...(one.next.seen && { seen: told(one.next.seen) }) } }),
      ...(files && { stuck: { ...one.stuck, files, ...(!files.length && { said: SECRETS_STOPPED }) } }),
      ...(one.attachments && { attachments: one.attachments.map(named) }),
      ...(one.records && { records: one.records.map((record) => withoutPaths(record)) }),
      ...(one.queued && { queued: one.queued.map((item) => withoutPaths(item)) }),
   } as T;
}
