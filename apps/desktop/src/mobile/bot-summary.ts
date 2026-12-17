import { createHash } from 'node:crypto';
import type { BotView } from '../ai/bot-types';
import { isBotImage, type BotSummary } from './protocol';

// Project only public fields. The folder is the stable bot slug used in chat ids, never the home path.
// The phone asks for its home every time a chat changes state, so an image travels only when the phone
// asked for images and does not hold it yet (`held`), at most 1 MiB of them in one answer; the rest come
// with the next ones. Without a picture the bot gets Desktop's own default, so both show the same mascot.
// VI: Chỉ lấy trường công khai. Folder là mã bot dùng trong ID chat, không phải đường dẫn thư mục gốc.
// VI: Điện thoại hỏi lại trang chủ mỗi khi một chat đổi trạng thái, nên ảnh chỉ được gửi khi điện thoại có hỏi ảnh và
// VI: chưa có ảnh đó (`held`), tối đa 1 MiB mỗi lần trả lời; ảnh còn lại đi cùng các lần sau. Bot không có ảnh thì
// VI: dùng mặc định của Desktop, để hai bên hiện cùng một mascot.
export function mobileBots(bots: BotView[], held?: unknown): BotSummary[] {
   let remaining = 1024 * 1024;
   return bots.map((bot) => {
      const { id, name, folder, agent, homeChatId, needsYou, working, waiting, lastText, lastActivityAt, picture, pictureUrl } = bot;
      const summary: BotSummary = {
         id,
         name,
         folder,
         agent,
         homeChatId,
         needsYou,
         working,
         waiting,
         lastText,
         lastActivityAt,
         picture: { mascot: picture?.mascot ?? 0, color: picture?.color ?? '#cfe3f7' },
         suggestions: bot.suggestions.map(({ id, title, why }) => ({ id, title, why })),
      };
      if (Array.isArray(held) && isBotImage(pictureUrl)) {
         summary.pictureId = createHash('sha256').update(pictureUrl).digest('base64url').slice(0, 16);
         if (!held.includes(summary.pictureId) && pictureUrl.length <= remaining) {
            summary.pictureUrl = pictureUrl;
            remaining -= pictureUrl.length;
         }
      }
      return summary;
   });
}
