// Bots and group chats were taken out (DTD-2124). This is the one place that still knows of them: it reads what they left and turns it into what Flowie has now. `bots.json`, `rooms.json` and
// `~/.flowie/bots` are never written, moved or deleted. A chat with a bot goes on as an ordinary chat in that bot's folder
// (chat.ts opens it so), and a group chat becomes one chat that holds what everybody said in it.
// VI: Bot và group chat đã được bỏ (DTD-2124). Đây là nơi duy nhất còn biết về chúng: nó đọc những gì chúng để lại và đổi thành thứ Flowie đang có. `bots.json`, `rooms.json` và `~/.flowie/bots` không
// VI: bao giờ bị ghi, dời hay xoá. Chat với bot đi tiếp như một chat thường trong thư mục của bot đó (chat.ts mở nó như vậy), còn
// VI: group chat thành một chat chứa mọi điều đã nói trong đó.
import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AutomationStart } from './automations';
import { defaultEffort, isChatAgent } from './custom-agent';
import type { Automation } from './schedule';
import type { HistorySession } from './session-history';
import { hasRecords } from './whole-file';
import { DESK, type AgentId, type ChatAttachment, type ChatPermissionMode, type ChatRecord, type Tab, type WorkspaceSession } from './types';

// The folder with the homes of the bots. VI: Thư mục chứa nhà của các bot.
export const botsRoot = () => process.env.FLOWIE_BOTS_DIR || join(homedir(), '.flowie', 'bots');

// The parts of a bot in bots.json that its automations need. VI: Các phần của một bot trong bots.json mà automation của nó cần.
type RunBot = { id: string; name: string; folder: string; agent: AgentId; model?: string; effort?: string; permissionMode?: ChatPermissionMode; project?: string; active?: boolean };

// How a bot's automation runs without the bot: in its home folder, where its instructions and memory stay, with what it
// ran with. Nothing set on the bot means the agent's own defaults and Ask, not what Settings › Agents says.
// VI: Automation của bot chạy thế nào khi không còn bot: trong thư mục nhà của bot, nơi vẫn còn hướng dẫn và trí nhớ, với
// VI: đúng những gì bot đã chạy. Bot không đặt gì nghĩa là mặc định của chính agent và quyền Ask, không phải Settings › Agents.
const startOfBot = (bot: RunBot): AutomationStart => ({
   agent: bot.agent,
   model: bot.model || 'default',
   effort: bot.effort || defaultEffort(bot.agent),
   permissionMode: bot.permissionMode ?? 'default',
   project: bot.project || undefined,
   folder: join(botsRoot(), bot.folder),
   owner: bot.name,
});

// The automations bots.json holds, each standing on its own; undefined when that file cannot be read, so it is tried
// again at the next start. Their next and past runs come along, so none runs twice or is lost. One that was not running,
// because its bot was paused or bots were off in Settings (`off`), comes turned off.
// VI: Các automation trong bots.json, mỗi cái tự đứng được; undefined khi không đọc được file, để lần khởi động sau thử
// VI: lại. Lần chạy tới và các lần đã chạy đi theo, nên không cái nào chạy hai lần hay bị mất. Automation đang không chạy,
// VI: vì bot tạm dừng hoặc bot bị tắt trong Settings (`off`), thì được chuyển ở trạng thái tắt.
export function automationsOfBots(file: string, off: boolean): Automation[] | undefined {
   try {
      const { bots, automations } = JSON.parse(readFileSync(file, 'utf8')) as { bots?: RunBot[]; automations?: (Automation & { botId?: string; runsIn?: string })[] };
      return (automations ?? []).flatMap(({ runsIn: _, botId, ...automation }) => {
         const bot = bots?.find(({ id }) => id === botId);
         if (!bot) return [];
         return [{ ...automation, ...startOfBot(bot), enabled: automation.enabled && !off && bot.active !== false }];
      });
   } catch {
      return undefined;
   }
}

// Whether bots were turned off in the saved settings. VI: Bot có bị tắt trong cài đặt đã lưu không.
export const botsWereOff = (settings: unknown) => (settings as { bots?: { enabled?: boolean } } | undefined)?.bots?.enabled === false;

// An automation as automations.json of 0.42.0 to 0.46.0 kept it: `owner` had another name. VI: Automation như automations.json của
// VI: 0.42.0 tới 0.46.0 đã giữ: `owner` khi đó mang tên khác.
export function currentAutomation({ botId: _, botName, ...automation }: Automation & { botId?: string; botName?: string }): Automation {
   return botName ? { owner: botName, ...automation } : automation;
}

// ---- Where a bot's chats stood. VI: Nơi các chat của bot từng đứng.

// What stood in a bot's home stands on the shared desk, and works in that bot's folder.
// VI: Thứ từng ở nhà của bot thì ở Bàn chung, và làm việc trong thư mục của bot đó.
const HOME = 'bot::';
export const currentPlace = (worktreeId: string) => (worktreeId.startsWith(HOME) ? DESK : worktreeId);
export const folderOfOld = (worktreeId?: string) => (worktreeId?.startsWith(HOME) ? join(botsRoot(), worktreeId.slice(HOME.length)) : undefined);

// ---- What versions up to 0.46.0 call by another name, in journals and in a daemon that still runs from before an update.
// VI: Những gì các bản tới 0.46.0 gọi bằng tên khác, trong journal và trong daemon còn chạy từ trước bản cập nhật.

export const OLD_METHODS: Record<string, string> = { 'agents.models': 'bots.models' };
export const currentEvent = (channel: string) => (channel === 'ai:bots:changed' ? 'ai:automations:changed' : channel);
export const keepsAutomations = (state: { ownAutomations?: true }) => !!(state.ownAutomations || (state as { noBots?: true }).noBots);
// A line in a chat that is no message. Anything else is given back as it is. VI: Một dòng trong chat không phải tin nhắn. Thứ khác thì trả lại nguyên vẹn.
export function currentRecord<T>(record: T): T {
   return (record as { kind?: string } | undefined)?.kind === 'bot' ? { ...record, kind: 'note' } : record;
}

// shortcut: phone apps 0.17.0 to 0.18.1 read this list whenever a chat opens and fail without it; delete it once nobody has those.
// VI: app điện thoại 0.17.0 tới 0.18.1 đọc danh sách này mỗi lần mở chat và lỗi nếu thiếu; xoá khi không còn ai dùng các bản đó.
export const forOldPhones = { bots: [] };

// ---- Mail between bots in orchestration.json. VI: Thư giữa các bot trong orchestration.json.

export type OldAsked = { chat: string; toName: string; toChat: string };
// The workers that wait for a bot's answer, which will not come. Mail that was only for a bot is marked read, so it opens no
// turn; an answer on its way to a worker still goes.
// VI: Các worker đang chờ bot trả lời, và câu trả lời đó sẽ không tới. Thư chỉ dành cho bot được đánh dấu đã đọc nên không mở lượt
// VI: nào; câu trả lời đang tới một worker thì vẫn đi.
export function settleBotMail(saved: unknown, mail: { to: string; read?: boolean }[], workers: { chatId: string }[]): OldAsked[] {
   for (const one of mail as (typeof mail[number] & { request?: string })[]) {
      if (one.request && !workers.some(({ chatId }) => one.to === `chat:${chatId}`)) one.read = true;
   }
   const { asked } = saved as { asked?: (OldAsked & { status: string })[] };
   return (Array.isArray(asked) ? asked : []).filter(({ status }) => status === 'open');
}

// ---- Old chats. VI: Chat cũ.

type Post = { id: string; at: number; botId?: string; name?: string; text: string; error?: string; attachments?: ChatAttachment[] };
type Talk = { id: string; title?: string; createdAt: number; posts: Post[] };
type Kept = {
   bots: { id: string; name: string; folder: string; agent: AgentId; homeChatId: string; chats: { chatId: string; title: string; kind: string }[] }[];
   rooms: { id: string; name: string; members: string[]; talks: Talk[] }[];
};
// `name` is the bot's or the group's with the chat's own; `at` is when something was last said. VI: `name` là tên bot hay nhóm kèm tên riêng của chat; `at` là lúc có lời nói gần nhất.
// `folder` is where it works, none for a group's. VI: `folder` là nơi nó làm việc, group chat thì không có.
export type OldChat = { chatId: string; agent: AgentId; name: string; at: number; folder?: string; posts?: Post[] };
const nameOf = (owner: string, title?: string) => [owner, title].filter(Boolean).join(' · ');
const botChat = ({ name, homeChatId, chats }: Kept['bots'][number], chatId: string) => nameOf(name, chatId === homeChatId ? '' : chats.find((one) => one.chatId === chatId)?.title);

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
export function oldChats(home: string): OldChat[] {
   const all = kept(home);
   const chats = all.bots.flatMap((bot) =>
      bot.chats.flatMap(({ chatId, kind }): OldChat[] => {
         const at = ['home', 'chat', 'automation'].includes(kind) ? changedAt(home, chatId) : undefined;
         return at === undefined ? [] : [{ chatId, agent: bot.agent, name: botChat(bot, chatId), at, folder: join(botsRoot(), bot.folder) }];
      })
   );
   const talks = all.rooms.flatMap((room) =>
      room.talks.map((talk): OldChat => ({ chatId: talk.id, agent: agentOf(all, room.members, talk), name: nameOf(room.name, talk.title), posts: talk.posts, at: Math.max(lastAt(talk), changedAt(home, talk.id) ?? 0) }))
   );
   return [...chats, ...talks].sort((one, other) => other.at - one.at);
}

// The agent's own session of a chat, from the start of its journal: `flush` (chat.ts) writes it before the records, which can be
// megabytes. A journal without one is from when Claude's session had the chat's id.
// VI: Phiên riêng của agent trong một chat, đọc ở đầu journal: `flush` (chat.ts) ghi nó trước các bản ghi, vốn có thể nặng hàng
// VI: megabyte. Journal không có trường này là từ hồi phiên Claude mang id của chat.
function sessionOf(home: string, chatId: string) {
   const buffer = Buffer.alloc(4096);
   try {
      const file = openSync(join(home, 'ai-chats', `${chatId}.json`), 'r');
      try {
         return /"sessionId":"([^"\\]+)"/.exec(buffer.toString('utf8', 0, readSync(file, buffer, 0, buffer.length, 0)))?.[1] ?? chatId;
      } finally {
         closeSync(file);
      }
   } catch {
      return chatId;
   }
}

// The agents' sessions with the old chats among them, each once: a chat takes the place of its own session and keeps its name.
// `chatId` marks one that is opened as it is instead of resumed in a new chat.
// VI: Các phiên của agent cùng với chat cũ, mỗi cuộc một lần: chat thay chỗ phiên của chính nó và giữ tên của mình. `chatId` đánh
// VI: dấu cuộc được mở lại nguyên vẹn, thay vì resume trong chat mới.
type Session = HistorySession & { search: string };
export type HistoryEntry = Omit<Session, 'agent'> & { agent: AgentId; chatId?: string };
export function withOldChats(home: string, sessions: Session[]): HistoryEntry[] {
   const own = new Set<string>();
   const chats = oldChats(home).map(({ chatId, agent, name, at, folder, posts = [] }): HistoryEntry => {
      const id = sessionOf(home, chatId);
      const session = sessions.find(({ sessionId }) => sessionId === id);
      own.add(id);
      const first = posts.find(({ botId }) => !botId)?.text ?? '';
      const latest = posts.filter(({ botId, text }) => botId && text).slice(-3).map(({ text }) => text.slice(0, 600));
      return {
         sessionId: chatId, file: '', cwd: folder, firstPrompt: first.slice(0, 2000), lastText: (latest.at(-1) ?? '').replace(/\s+/g, ' ').slice(0, 300), latest, messages: posts.length, subagents: 0, startedAt: posts[0]?.at ?? at,
         ...session,
         key: `chat:${chatId}`, chatId, agent, title: name, updatedAt: Math.max(at, session?.updatedAt ?? 0),
         search: [name, ...posts.map(({ text }) => text), session?.search].join('\n').toLowerCase(),
      };
   });
   return [...chats, ...sessions.filter(({ sessionId }) => !own.has(sessionId))];
}

// What was said in a group chat, for the chat that takes its place: the person's posts, and each bot's words led by its name.
// Nothing once that chat holds something. An empty one does not count: an older daemon may have saved it so. Nor does one that
// cannot be understood: `Chats.adopt` keeps that file aside.
// VI: Những gì đã nói trong group chat, cho chat thay chỗ nó: bài của người dùng, và lời của từng bot có tên đứng đầu. Không có gì
// VI: khi chat đó đã có nội dung. Chat trống thì không tính: daemon cũ có thể đã lưu nó như vậy. File không hiểu được cũng không tính: `Chats.adopt` cất file đó sang bên.
export function oldTalk(home: string, chatId: string) {
   const all = kept(home);
   for (const room of all.rooms) {
      const talk = room.talks.find(({ id }) => id === chatId);
      if (!talk) continue;
      if (hasRecords(join(home, 'ai-chats', `${chatId}.json`))) return undefined;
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
   if (!tabs || !Object.entries(tabs).some(([id, all]) => id.startsWith(HOME) || (Array.isArray(all) && all.some(gone)))) return session;
   const all = kept(home);
   const asChat = (tab: Tab, chatId: string, launchAgent: AgentId, label: string): Tab => ({
      id: tab.id, worktreeId: tab.worktreeId, contentType: 'agent-session', label, customLabel: tab.customLabel ?? label, launchAgent, chatId, createdAt: tab.createdAt,
   });
   // A chat that has a tab already, after going back to an older version for a while, gets no second one.
   // VI: Chat đã có tab sẵn, sau khi quay về bản cũ một thời gian, thì không có thêm tab thứ hai.
   const shownIn = new Set(Object.values(tabs).flatMap((some) => (Array.isArray(some) ? some.map((tab) => tab?.chatId) : [])));
   const convert = (tab: Tab): Tab[] => {
      if (!gone(tab)) return [tab];
      const [chat] = converted(tab);
      if (!chat || shownIn.has(chat.chatId)) return [];
      shownIn.add(chat.chatId);
      return [chat];
   };
   const converted = (tab: Tab): Tab[] => {
      if ((tab.contentType as string) === 'board') return [];
      const { shown } = tab as Tab & { shown?: string };
      const bot = all.bots.find(({ id }) => id === tab.path);
      if (bot) {
         const chatId = [shown, bot.homeChatId].find((id) => id && changedAt(home, id) !== undefined);
         return chatId ? [asChat(tab, chatId, bot.agent, botChat(bot, chatId))] : [];
      }
      const room = all.rooms.find(({ id }) => id === tab.path);
      const talk = room?.talks.find(({ id }) => id === shown) ?? room?.talks.toSorted((one, other) => lastAt(other) - lastAt(one))[0];
      return room && talk ? [asChat(tab, talk.id, agentOf(all, room.members, talk), nameOf(room.name, talk.title))] : [];
   };
   const kepts = Object.fromEntries(Object.entries(tabs).filter(([id]) => !id.startsWith(HOME)).map(([id, some]) => [id, Array.isArray(some) ? some.flatMap(convert) : some]));
   const moved = Object.entries(tabs).flatMap(([id, some]) => (id.startsWith(HOME) && Array.isArray(some) ? some.filter((tab) => tab?.contentType === 'terminal').map((tab) => ({ ...tab, worktreeId: DESK })) : []));
   return {
      ...session,
      tabsByWorktree: moved.length ? { ...kepts, [DESK]: [...(kepts[DESK] ?? []), ...moved] } : kepts,
      activeWorktreeId: session.activeWorktreeId && currentPlace(session.activeWorktreeId),
   };
}
