// Files attached to a chat message, after Orca's agent-session attachments: the pane hands over a
// picked, dropped or pasted file; it is kept under userData/ai-attachments/<chat>/ so the message can
// name it after a restart; images go to the agent as images, other files by their path. Only files in
// that folder are ever read back, and sizes are capped (an image must fit the models' 5 MB limit).
// VI: File đính kèm vào tin nhắn chat, theo đính kèm phiên agent của Orca: pane đưa file đã chọn, kéo thả hay dán;
// VI: file được giữ ở userData/ai-attachments/<chat>/ để tin nhắn vẫn nêu được sau khi khởi động lại; ảnh gửi cho
// VI: agent dưới dạng ảnh, file khác gửi bằng đường dẫn. Chỉ file trong thư mục đó mới được đọc lại, và kích thước
// VI: bị giới hạn (ảnh phải vừa giới hạn 5 MB của model).
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import type { ChatAttachment } from './types';

export const MOST_ATTACHMENTS = 5;
export const MOST_IMAGE_BYTES = 5 * 1024 * 1024;
export const MOST_FILE_BYTES = 10 * 1024 * 1024;
const IMAGE = /^image\/(png|jpeg|gif|webp)$/;

export const isImage = (attachment: Pick<ChatAttachment, 'mime'>) => IMAGE.test(attachment.mime);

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

   // Only attachments Flowie kept, each still on disk. VI: Chỉ những đính kèm Flowie đã giữ, và file vẫn còn trên đĩa.
   check(list: unknown): ChatAttachment[] {
      if (!Array.isArray(list)) return [];
      return list.slice(0, MOST_ATTACHMENTS).flatMap((item) => {
         const one = item as Partial<ChatAttachment>;
         if (typeof one?.path !== 'string' || !this.inside(one.path)) return [];
         try {
            const size = statSync(one.path).size;
            return [{ name: String(one.name ?? basename(one.path)).slice(0, 120), mime: String(one.mime ?? ''), path: one.path, size }];
         } catch {
            return [];
         }
      });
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

export function base64Of(attachment: ChatAttachment) {
   return readFileSync(attachment.path).toString('base64');
}
