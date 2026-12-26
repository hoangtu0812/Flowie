import { createHash } from 'node:crypto';
import { botMood, type BotMood } from '../ai-ui/bot-mood';
import { workersUnder } from '../ai-ui/bot-workers';
import type { BotView } from '../ai/bot-types';
import type { Worker } from '../ai/orchestration';
import { placeName, type AutomationView } from '../ai/schedule';
import { isBotImage, type AutomationSummary, type BotItemSummary, type BotSummary } from './protocol';

// Project only public fields. The folder is the stable bot slug used in chat ids, never the home path.
// The phone asks for its home every time a chat changes state, so an image travels only when the phone
// asked for images and does not hold it yet (`held`), at most 1 MiB of them in one answer; the rest come
// with the next ones. Without a picture the bot gets Desktop's own default, so both show the same mascot.
// VI: Chỉ lấy trường công khai. Folder là mã bot dùng trong ID chat, không phải đường dẫn thư mục gốc.
// VI: Điện thoại hỏi lại trang chủ mỗi khi một chat đổi trạng thái, nên ảnh chỉ được gửi khi điện thoại có hỏi ảnh và
// VI: chưa có ảnh đó (`held`), tối đa 1 MiB mỗi lần trả lời; ảnh còn lại đi cùng các lần sau. Bot không có ảnh thì
// VI: dùng mặc định của Desktop, để hai bên hiện cùng một mascot.
// `moodOf` reads the mood of a chat. A bot that waits or works in any chat shows that first; otherwise its
// Home Chat tells whether it is done or failed.
// VI: `moodOf` đọc trạng thái của một chat. Bot đang chờ hay đang làm ở bất kỳ chat nào thì hiện điều đó trước; nếu không,
// VI: Home Chat cho biết nó đã xong hay gặp lỗi.
// `sessions` are the bot's open chats and the workers each one started (`workersUnder`): the Home Chat's workers,
// then its other open chats, the newest twenty, so a chat just made from the phone is always there. The Home Chat
// is the bot's own row, so only its workers are listed.
// VI: `sessions` là các chat đang mở của bot và các worker mỗi chat đã mở (`workersUnder`): worker của Home Chat, rồi
// VI: các chat đang mở khác, hai mươi chat mới nhất, để chat vừa tạo từ điện thoại luôn có mặt. Home Chat là chính dòng
// VI: của bot, nên chỉ liệt kê worker của nó.
// Every open item, then the twenty that closed last, so the phone's Closed list stays short.
// VI: Mọi item đang mở, rồi hai mươi item đóng gần nhất, để danh sách Closed trên điện thoại ngắn gọn.
const OPEN = new Set(['planned', 'working', 'waiting', 'needs_you']);
function phoneItems(items: BotView['items']): BotItemSummary[] {
   const open = items.filter(({ status }) => OPEN.has(status));
   const closed = items
      .filter(({ status }) => !OPEN.has(status))
      .sort((a, b) => (b.closedAt ?? b.updatedAt) - (a.closedAt ?? a.updatedAt))
      .slice(0, 20);
   return [...open, ...closed].map(({ number, title, status, updatedAt, closedAt }) => ({
      number,
      title,
      status,
      at: closedAt ?? updatedAt,
   }));
}

// Automations without their prompts. VI: Các automation, không kèm prompt.
export const phoneAutomations = (automations: AutomationView[]): AutomationSummary[] =>
   automations.map((automation) => {
      const { id, name, describe, enabled, nextRunAt, lastRunAt, agent } = automation;
      return { id, name, describe: describe.en, enabled, nextRunAt, lastRunAt, agent, place: placeName(automation) };
   });

export function mobileBots(
   bots: BotView[],
   held?: unknown,
   moodOf: (chatId: string) => BotMood = () => 'idle',
   workers: Worker[] = []
): BotSummary[] {
   let remaining = 1024 * 1024;
   return bots.map((bot) => {
      const { id, name, folder, agent, homeChatId, needsYou, working, waiting, lastText, lastActivityAt, picture, pictureUrl } = bot;
      const counted = botMood(bot);
      const home = counted === 'waiting' ? counted : moodOf(homeChatId);
      const summary: BotSummary = {
         mood: counted === 'working' && home !== 'thinking' ? 'working' : home,
         id,
         name,
         folder,
         agent,
         homeChatId,
         // Offered bots are decided on the computer, so the phone counts only what it can answer. VI: Bot được đề xuất được quyết định trên máy, nên điện thoại chỉ đếm việc nó trả lời được.
         needsYou: needsYou - (bot.offers ?? []).filter(({ status }) => status === 'open').length,
         working,
         waiting,
         lastText,
         lastActivityAt,
         picture: { mascot: picture?.mascot ?? 0, color: picture?.color ?? '#cfe3f7' },
         suggestions: bot.suggestions.map(({ id, title, why, link }) => ({ id, title, why, link })),
         items: phoneItems(bot.items ?? []),
         automations: phoneAutomations(bot.automations ?? []),
         lookedAt: bot.look?.lastRunAt,
         sessions: [
            ...bot.chats.filter(({ ended, kind }) => !ended && kind === 'home'),
            ...bot.chats.filter(({ ended, kind }) => !ended && kind === 'chat').slice(-20),
         ]
            .flatMap((chat) => [
               ...(chat.kind === 'home'
                  ? []
                  : [{ chatId: chat.chatId, worktreeId: `bot::${folder}`, title: chat.title, agent, state: moodOf(chat.chatId), at: chat.createdAt }]),
               ...workersUnder(workers, chat.chatId).map((worker) => ({
                  chatId: worker.chatId,
                  worktreeId: worker.worktreeId,
                  title: worker.name,
                  agent: worker.agent,
                  state: worker.status === 'settled' ? 'done' : moodOf(worker.chatId),
                  at: worker.doneAt ?? worker.startedAt,
                  worker: true,
               })),
            ]),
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
