// Files attached to a chat message: the pane hands over a
// picked, dropped or pasted file; it is kept under userData/ai-attachments/<chat>/ so the message can
// name it after a restart; images go to the agent as images, other files by their path. Only files in
// that folder are ever read back, and sizes are capped (an image must fit the models' 5 MB limit).
// VI: File đính kèm vào tin nhắn chat: pane đưa file đã chọn, kéo thả hay dán;
// VI: file được giữ ở userData/ai-attachments/<chat>/ để tin nhắn vẫn nêu được sau khi khởi động lại; ảnh gửi cho
// VI: agent dưới dạng ảnh, file khác gửi bằng đường dẫn. Chỉ file trong thư mục đó mới được đọc lại, và kích thước
// VI: bị giới hạn (ảnh phải vừa giới hạn 5 MB của model).
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { ChatAttachment } from './types';

export const MOST_ATTACHMENTS = 5;
export const MOST_IMAGE_BYTES = 5 * 1024 * 1024;
export const MOST_FILE_BYTES = 10 * 1024 * 1024;
const IMAGE = /^image\/(png|jpeg|gif|webp)$/;

export const isImage = (attachment: Pick<ChatAttachment, 'mime'>) => IMAGE.test(attachment.mime);

// The image type the bytes themselves show, whatever the name or the stated type says.
// VI: Loại ảnh mà chính nội dung file cho thấy, bất kể tên hay loại được khai báo.
export function imageTypeOf(bytes: Buffer) {
   const head = bytes.toString('latin1', 0, 12);
   if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
   if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
   if (/^GIF8[79]a/.test(head)) return 'image/gif';
   if (/^RIFF[^]{4}WEBP/.test(head)) return 'image/webp';
   return undefined;
}

export class Attachments {
   constructor(private readonly root: string) {}

   private inside(path: string) {
      const within = relative(resolve(this.root), resolve(path));
      return !!within && !within.startsWith('..') && !within.includes(':');
   }

   // Keeps one file; the name is only a label, never a path. VI: Giữ một file; tên chỉ là nhãn, không bao giờ là đường dẫn.
   save(chatId: string, name: string, mime: string, base64: string): ChatAttachment {
      const bytes = Buffer.from(base64, 'base64');
      const image = IMAGE.test(mime);
      if (bytes.length > (image ? MOST_IMAGE_BYTES : MOST_FILE_BYTES)) {
         throw new Error(image ? 'An image may be at most 5 MB.' : 'A file may be at most 10 MB.');
      }
      const label = basename(name).replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 120) || 'file';
      const folder = join(this.root, chatId.replace(/[^\w-]/g, ''));
      mkdirSync(folder, { recursive: true });
      const path = join(folder, `${randomUUID().slice(0, 8)}-${label}`);
      writeFileSync(path, bytes);
      return { name: label, mime: mime.slice(0, 100) || 'application/octet-stream', path, size: bytes.length };
   }

   // Only attachments Flowie kept, each still on disk, and in the folder of the chat they go to: one picked before the person chose
   // another bot (DTD-2329) is copied there, so it lives as long as that chat and a phone finds it.
   // VI: Chỉ những đính kèm Flowie đã giữ, file vẫn còn trên đĩa, và nằm trong thư mục của chat nhận: file được chọn trước khi người dùng
   // VI: đổi sang bot khác (DTD-2329) thì được chép sang đó, để nó còn lâu bằng chat ấy và điện thoại tìm thấy nó.
   check(list: unknown, chatId: string): ChatAttachment[] {
      const folder = join(this.root, chatId.replace(/[^\w-]/g, ''));
      if (!Array.isArray(list)) return [];
      return list.slice(0, MOST_ATTACHMENTS).flatMap((item) => {
         const one = item as Partial<ChatAttachment>;
         if (typeof one?.path !== 'string' || !this.inside(one.path)) return [];
         try {
            const size = statSync(one.path).size;
            const path = join(folder, basename(one.path));
            if (resolve(path) !== resolve(one.path)) {
               mkdirSync(folder, { recursive: true });
               copyFileSync(one.path, path);
            }
            return [{ name: String(one.name ?? basename(one.path)).slice(0, 120), mime: String(one.mime ?? ''), path, size }];
         } catch {
            return [];
         }
      });
   }

   // The image a phone names by its reference: the file's own name, as `save` made it, in the folder of
   // exactly that chat. The real path must be that very file, so `..`, a link to elsewhere and another
   // chat's image are refused.
   // VI: Ảnh mà điện thoại gọi bằng mã tham chiếu: chính tên file do `save` đặt, trong thư mục của đúng chat đó. Đường
   // VI: dẫn thật phải là đúng file ấy, nên `..`, liên kết trỏ đi nơi khác và ảnh của chat khác đều bị từ chối.
   image(chatId: string, ref: unknown): { file: ChatAttachment; bytes: Buffer } | undefined {
      if (typeof ref !== 'string' || !/^[\da-f]{8}-[\p{L}\p{N}._ -]+$/u.test(ref) || !/^[\w-]+$/.test(chatId)) return undefined;
      try {
         const path = join(this.root, chatId, ref);
         if (realpathSync.native(path) !== join(realpathSync.native(this.root), chatId, ref)) return undefined;
         const { size } = statSync(path);
         if (size > MOST_IMAGE_BYTES) return undefined;
         const bytes = readFileSync(path);
         const mime = imageTypeOf(bytes);
         return mime && { file: { name: ref.slice(9), mime, path, size }, bytes };
      } catch {
         return undefined;
      }
   }

   // An image as a data URL for the pane's thumbnails. VI: Ảnh dạng data URL cho ảnh thu nhỏ của pane.
   dataUrl(path: string, mime: string) {
      if (!this.inside(path) || !IMAGE.test(mime)) return '';
      try {
         return `data:${mime};base64,${readFileSync(path).toString('base64')}`;
      } catch {
         return '';
      }
   }
}

// What a message says about its files when the agent cannot take them as images.
// VI: Những gì tin nhắn nói về file khi agent không nhận được chúng dưới dạng ảnh.
export function filesNote(files: ChatAttachment[]) {
   if (!files.length) return '';
   return `\n\nAttached files (read them from these paths):\n${files.map(({ name, path }) => `- ${name}: ${path}`).join('\n')}`;
}

// Whether a path an agent names is one of these files, and still that very file: one put there later as a link to elsewhere is refused. A path
// that is none of them is refused by its letters, before the disk is touched. VI: Đường dẫn agent nêu có phải một trong các file này không, và vẫn là
// VI: đúng file đó: file bị thay bằng liên kết trỏ đi nơi khác thì bị từ chối. Đường dẫn không thuộc danh sách bị từ chối ngay theo chữ, trước khi chạm đĩa.
export function isOneOf(files: Pick<ChatAttachment, 'path'>[], named: unknown) {
   if (typeof named !== 'string' || !isAbsolute(named)) return false;
   const file = files.map(({ path }) => resolve(path)).find((path) => path === resolve(named));
   try {
      return !!file && realpathSync.native(file) === join(realpathSync.native(dirname(file)), basename(file));
   } catch {
      return false;
   }
}

// The words of a file that is plain text; undefined for any other, such as a PDF. VI: Chữ của một file văn bản thường; file khác, như PDF, thì undefined.
export function textOf(path: string) {
   try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
      return text.includes('\0') ? undefined : text;
   } catch {
      return undefined;
   }
}

export function base64Of(attachment: ChatAttachment) {
   return readFileSync(attachment.path).toString('base64');
}
