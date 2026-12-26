// Bots and group chats were taken out (DTD-2124). What they left on this computer is only ever read here: `bots.json`,
// `rooms.json` and `~/.flowie/bots` are never written, moved or deleted. A chat with a bot goes on as an ordinary chat in
// that bot's folder (chat.ts opens it so), and a group chat becomes one chat that holds what everybody said in it.
// VI: Bot và group chat đã được bỏ (DTD-2124). Những gì chúng để lại trên máy chỉ được đọc ở đây: `bots.json`, `rooms.json` và
// VI: `~/.flowie/bots` không bao giờ bị ghi, dời hay xoá. Chat với bot đi tiếp như một chat thường trong thư mục của bot đó
// VI: (chat.ts mở nó như vậy), còn group chat thành một chat chứa mọi điều đã nói trong đó.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { botsRoot } from './automations';
import { isChatAgent } from './chat';
import { DESK, type AgentId, type ChatAttachment, type ChatRecord, type Tab, type WorkspaceSession } from './types';

type Post = { id: string; at: number; botId?: string; name?: string; text: string; error?: string; attachments?: ChatAttachment[] };
type Talk = { id: string; title?: string; createdAt: number; posts: Post[] };
type Kept = {
   bots: { id: string; name: string; folder: string; agent: AgentId; homeChatId: string; chats: { chatId: string; title: string; kind: string }[] }[];
   rooms: { id: string; name: string; members: string[]; talks: Talk[] }[];
};
// `name` is the bot's or the group's; `at` is when something was last said. VI: `name` là tên bot hay nhóm; `at` là lúc có lời nói gần nhất.
export type OldChat = { chatId: string; agent: AgentId; name: string; title: string; group: boolean; at: number };
export type OldBots = { chats: OldChat[]; folder: string; bots: number };

const parsed = (file: string): Record<string, unknown> => {
   try {
      return (JSON.parse(readFileSync(file, 'utf8')) ?? {}) as Record<string, unknown>;
   } catch {
      // None were made, or the file is damaged. VI: Chưa từng tạo, hoặc file hỏng.
      return {};
   }
};
const list = (value: unknown) => (Array.isArray(value) ? value.filter((one) => one && typeof one === 'object') : []);

function kept(home: string): Kept {
   const bots = list(parsed(join(home, 'bots.json')).bots) as Kept['bots'];
   const rooms = list(parsed(join(home, 'rooms.json')).rooms) as Kept['rooms'];
   return {
      bots: bots.map((bot) => ({ ...bot, agent: isChatAgent(bot.agent) ? bot.agent : 'claude', chats: list(bot.chats) as Kept['bots'][number]['chats'] })),
      rooms: rooms.map((room) => ({
         ...room,
         members: Array.isArray(room.members) ? room.members : [],
         talks: (list(room.talks) as Talk[]).map((talk) => ({ ...talk, posts: list(talk.posts) as Post[] })).filter(({ posts }) => posts.length),
      })),
   };
}

// When the chat last changed, or nothing when no conversation of it is kept. VI: Lúc chat thay đổi gần nhất, hoặc không có gì khi không còn giữ cuộc trò chuyện nào.
function changedAt(home: string, chatId: string) {
   try {
      return statSync(join(home, 'ai-chats', `${chatId}.json`)).mtimeMs;
   } catch {
      return undefined;
   }
}
// The agent of the bot that spoke last in a talk goes on with it. VI: Agent của bot nói sau cùng trong cuộc trò chuyện sẽ đi tiếp.
const agentOf = ({ bots }: Kept, members: string[], { posts }: Talk) => bots.find(({ id }) => id === (posts.findLast(({ botId }) => botId)?.botId ?? members[0]))?.agent ?? 'claude';
const lastAt = ({ posts, createdAt }: Talk) => posts.at(-1)?.at ?? createdAt;

// Every old chat that still holds something, newest first. A bot's own sessions in a group are left out: the group has them.
// VI: Mọi chat cũ còn nội dung, mới nhất trước. Phiên riêng của bot trong một nhóm không có ở đây: nhóm đã có chúng.
export function oldBots(home: string): OldBots {
   const all = kept(home);
   const chats = all.bots.flatMap(({ name, agent, chats }) =>
      chats.flatMap(({ chatId, title, kind }): OldChat[] => {
         const at = ['home', 'chat', 'automation'].includes(kind) ? changedAt(home, chatId) : undefined;
         return at === undefined ? [] : [{ chatId, agent, name, title: kind === 'home' ? '' : title, group: false, at }];
      })
   );
   const talks = all.rooms.flatMap((room) =>
      room.talks.map((talk): OldChat => ({ chatId: talk.id, agent: agentOf(all, room.members, talk), name: room.name, title: talk.title ?? '', group: true, at: Math.max(lastAt(talk), changedAt(home, talk.id) ?? 0) }))
   );
   return { chats: [...chats, ...talks].sort((one, other) => other.at - one.at), folder: botsRoot(), bots: all.bots.length };
}

// What was said in a group chat, for the chat that takes its place: the person's posts, and each bot's words led by its name.
// VI: Những gì đã nói trong group chat, cho chat thay chỗ nó: bài của người dùng, và lời của từng bot có tên đứng đầu.
export function oldTalk(home: string, chatId: string) {
   const all = kept(home);
   for (const room of all.rooms) {
      const talk = room.talks.find(({ id }) => id === chatId);
      if (!talk) continue;
      const records = talk.posts.flatMap(({ id, at, botId, name, text, error, attachments }): ChatRecord[] =>
         botId
            ? [
                 ...(text ? [{ kind: 'text' as const, id, text: `**${name ?? 'Bot'}**\n\n${text}`, done: true }] : []),
                 ...(error ? [{ kind: 'notice' as const, id: `${id}-error`, text: `${name ?? 'Bot'}: ${error}`, tone: 'error' as const }] : []),
              ]
            : [{ kind: 'user', id, text, at, ...(attachments?.length ? { attachments } : {}) }]
      );
      return { agent: agentOf(all, room.members, talk), records, note: `Đây từng là group chat ${room.name}. Tin nhắn ở đây gửi tới một agent, và nó đọc những gì đã nói.\nThis was the group chat ${room.name}. A message here goes to one agent, which reads what was said.` };
   }
   return undefined;
}

// The saved tabs without the kinds that are gone. A bot's tab becomes the chat it showed, in the same place on the desk; so does
// a group chat's; a board, and a bot or group with nothing kept, close. The terminals of a bot's page move to the shared desk.
// VI: Các tab đã lưu, không còn những loại đã bỏ. Tab của bot thành chat nó đang hiện, đúng chỗ cũ trên bàn; tab group chat cũng
// VI: vậy; board, và bot hay nhóm không còn gì được giữ, thì đóng. Terminal trong trang của bot chuyển sang Bàn chung.
export function withoutBots<Session extends Partial<WorkspaceSession>>(home: string, session: Session): Session {
   const tabs = session.tabsByWorktree;
   const gone = (tab: Tab) => ['bot', 'room', 'board'].includes(tab?.contentType as string);
   if (!tabs || !Object.entries(tabs).some(([id, all]) => id.startsWith('bot::') || (Array.isArray(all) && all.some(gone)))) return session;
   const all = kept(home);
   const asChat = (tab: Tab, chatId: string, launchAgent: AgentId, label: string): Tab => ({
      id: tab.id, worktreeId: tab.worktreeId, contentType: 'agent-session', label, customLabel: tab.customLabel ?? label, launchAgent, chatId, createdAt: tab.createdAt,
   });
   const convert = (tab: Tab): Tab[] => {
      if (!gone(tab)) return [tab];
      if ((tab.contentType as string) === 'board') return [];
      const { shown } = tab as Tab & { shown?: string };
      const bot = all.bots.find(({ id }) => id === tab.path);
      if (bot) {
         const chatId = [shown, bot.homeChatId].find((id) => id && changedAt(home, id) !== undefined);
         return chatId ? [asChat(tab, chatId, bot.agent, bot.name)] : [];
      }
      const room = all.rooms.find(({ id }) => id === tab.path);
      const talk = room?.talks.find(({ id }) => id === shown) ?? room?.talks.toSorted((one, other) => lastAt(other) - lastAt(one))[0];
      return room && talk ? [asChat(tab, talk.id, agentOf(all, room.members, talk), room.name)] : [];
   };
   const kepts = Object.fromEntries(Object.entries(tabs).filter(([id]) => !id.startsWith('bot::')).map(([id, some]) => [id, Array.isArray(some) ? some.flatMap(convert) : some]));
   const moved = Object.entries(tabs).flatMap(([id, some]) => (id.startsWith('bot::') && Array.isArray(some) ? some.filter((tab) => tab?.contentType === 'terminal').map((tab) => ({ ...tab, worktreeId: DESK })) : []));
   return {
      ...session,
      tabsByWorktree: moved.length ? { ...kepts, [DESK]: [...(kepts[DESK] ?? []), ...moved] } : kepts,
      activeWorktreeId: session.activeWorktreeId?.startsWith('bot::') ? DESK : session.activeWorktreeId,
   };
}
