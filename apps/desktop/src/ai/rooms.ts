// Group chats (DTD-1874), after Orca's bot groups: the owner posts in a room, the bots chosen to answer each get a turn
// in a session of their own, and what a bot says last is posted under the owner's post. `@Name` in it wakes that member
// with the paragraph that names it. Every turn belongs to one post of the owner (its `root`), which counts how often bots
// passed its work on and, once stopped, opens no turn again. Rooms are kept in rooms.json, so a stop outlives the daemon.
// VI: Group chat (DTD-1874), theo nhóm bot của Orca: owner đăng bài trong phòng, mỗi bot được chọn trả lời nhận một lượt trong
// VI: phiên riêng của nó, và lời cuối của bot được đăng dưới bài của owner. `@Tên` trong đó đánh thức thành viên ấy, kèm đoạn
// VI: văn nhắc tới nó. Mỗi lượt thuộc về một bài của owner (`root`), nơi đếm số lần các bot chuyển việc và, khi đã dừng, không
// VI: mở thêm lượt nào. Phòng được giữ trong rooms.json, nên lệnh dừng còn hiệu lực sau khi daemon khởi động lại.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isQuiet, MOST_HOPS, type Bot, type Room, type RoomAnswers, type RoomPost, type RoomTalk, type RoomView, type RoomWoke } from './bot-types';
import { Problem } from './git';
import { mentionsAt } from './mention';
import { hasSteps, lastWords, turnOf, workOf } from './turn';
import type { ChatAttachment, ChatRecord, ChatState } from './types';
import { writeWhole } from './whole-file';

const MOST_MEMBERS = 12;
const MOST_POSTS = 500;
const LONGEST_POST = 20_000;
// What a bot is shown of the posts it has not read: how many, and how much of each.
// VI: Bot được cho xem bao nhiêu bài chưa đọc, và bao nhiêu chữ của mỗi bài.
const MOST_MISSED = 20;
const LONGEST_MISSED = 1500;

export type RoomsHost = {
   // The bots, those that are off marked `active: false`. VI: Các bot, bot đang tắt có `active: false`.
   bots(): Bot[];
   // Gives a bot a chat of kind `room`; `closeChat` ends it, and its workers then report to the bot's Home Chat.
   // VI: Cho bot một chat loại `room`; `closeChat` kết thúc nó, và worker của nó từ đó báo về Home Chat của bot.
   newChat(botId: string, title: string): string;
   closeChat(botId: string, chatId: string): void;
   // Takes back a closed chat so its session goes on; false when it cannot be. `used` says the bot was shown posts
   // there, so a session that was never saved counts as gone.
   // VI: Mở lại chat đã đóng để phiên của nó đi tiếp; false khi không thể. `used` cho biết bot đã được xem bài ở đó,
   // VI: nên phiên không còn được lưu thì coi như đã mất.
   reopenChat(botId: string, chatId: string, used: boolean): boolean;
   open(chatId: string): Promise<void>;
   notify(chatId: string, card: ChatRecord, text: string, attachments: ChatAttachment[]): Promise<void>;
   stop(chatId: string): Promise<void>;
   stateOf(chatId: string): Pick<ChatState, 'status'> | undefined;
   recordsOf(chatId: string): ChatRecord[];
   // The owner's post a chat's turn belongs to, and the end of everything bots asked and workers do for one.
   // VI: Bài của owner mà lượt của chat thuộc về, và việc kết thúc mọi thứ các bot đã nhờ và worker đang làm cho bài đó.
   rootOf(chatId: string): string | undefined;
   stopChain(root: string): void;
   changed(): void;
};
type Work = { root: string; from?: string; post: string; text: string; attachments: ChatAttachment[] };
type Place = { room: Room; talk: RoomTalk; botId: string; chatId: string };

const busy = (state?: Pick<ChatState, 'status'>) => !!state && state.status !== 'idle' && state.status !== 'failed';
const clip = (value: unknown, most: number) => (typeof value === 'string' ? value.trim().slice(0, most) : '');

// The members a text names with `@` (mention.ts), never inside code. VI: Các thành viên mà chữ nhắc bằng `@` (mention.ts), không tính trong code.
export function mentionsIn<One extends { name: string }>(text: string, members: One[]): One[] {
   const words = text.replace(/(```|~~~)[\s\S]*?(\1|$)/g, ' ').replace(/`[^`\n]*`/g, ' ');
   const found = new Set(mentionsAt(words, members.map(({ name }) => name)).map(({ name }) => name));
   return members.filter(({ name }) => found.has(name));
}

// A text's paragraphs, a fenced block kept whole with the one it stands in. VI: Các đoạn của một văn bản, khối code có rào được giữ nguyên trong đoạn chứa nó.
export function paragraphsOf(text: string) {
   const parts: string[] = [];
   let lines: string[] = [];
   let fence = '';
   const end = () => {
      if (lines.length) parts.push(lines.join('\n'));
      lines = [];
   };
   for (const line of text.split('\n')) {
      const mark = /^\s*(```|~~~)/.exec(line)?.[1];
      if (mark) fence = fence ? (fence === mark ? '' : fence) : mark;
      if (!line.trim() && !fence) end();
      else lines.push(line);
   }
   end();
   return parts;
}

const titleOf = (text: string) => {
   const line = text.split('\n').map((one) => one.replace(/[#*_`>[\]]/g, '').replace(/@\S+/g, '').trim()).find(Boolean) ?? '';
   return line.length <= 40 ? line : `${line.slice(0, 40).replace(/\s+\S*$/, '')}…`;
};

export class Rooms {
   private rooms: Room[] = [];
   private saveTimer?: NodeJS.Timeout;
   // Work for a chat that is busy, given at the end of its turn; lost with the daemon, which `cut` then says.
   // VI: Việc cho một chat đang bận, giao khi lượt của nó kết thúc; mất cùng daemon, khi đó `cut` cho biết.
   private readonly queues = new Map<string, Work[]>();
   private readonly opening = new Set<string>();
   // The owner's post each chat is working on now, and whom its bot reached by mail in this turn.
   // VI: Bài của owner mà mỗi chat đang làm, và bot của chat đã gửi thư tới ai trong lượt này.
   private readonly working = new Map<string, string>();
   private readonly mailed = new Map<string, { woke: RoomWoke[]; reached: Set<string> }>();

   constructor(
      private readonly file: string,
      private readonly host: RoomsHost
   ) {
      try {
         const saved = JSON.parse(readFileSync(file, 'utf8')) as { rooms?: Room[] };
         this.rooms = Array.isArray(saved.rooms) ? saved.rooms : [];
      } catch {
         // No rooms yet. VI: Chưa có phòng nào.
      }
      // Turns the last daemon did not finish: said once, under the post they were for. VI: Các lượt daemon trước chưa làm xong: nói một lần, dưới bài của chúng.
      for (const { talks } of this.rooms) {
         for (const talk of talks) {
            for (const { botId, root } of talk.open) {
               const post = talk.posts.find(({ id }) => id === root);
               if (post) post.cut = [...new Set([...(post.cut ?? []), botId])];
            }
            talk.open = [];
         }
      }
   }

   private save(now = false) {
      clearTimeout(this.saveTimer);
      if (now) this.flush();
      else this.saveTimer = setTimeout(() => this.flush(), 200);
      this.host.changed();
   }

   flush() {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
      if (this.rooms.length || this.kept()) writeWhole(this.file, JSON.stringify({ rooms: this.rooms }));
   }

   private kept() {
      try {
         return readFileSync(this.file).length > 0;
      } catch {
         return false;
      }
   }

   private room(id: unknown) {
      const room = this.rooms.find((one) => one.id === id);
      if (!room) throw new Problem('Không có phòng này.', 'There is no such room.');
      return room;
   }

   private anyTalk(room: Room, id: unknown) {
      const talk = room.talks.find((one) => one.id === id);
      if (!talk) throw new Problem('Không có cuộc trò chuyện này.', 'There is no such conversation.');
      return talk;
   }

   // A conversation that takes posts and turns: an open one. VI: Cuộc trò chuyện nhận bài và lượt: cuộc đang mở.
   private talk(room: Room, id: unknown) {
      const talk = this.anyTalk(room, id);
      if (talk.ended) throw new Problem('Cuộc trò chuyện này đã đóng.', 'This conversation is closed.');
      return talk;
   }

   // A room with nothing open and nothing closed to go back to gets a new conversation.
   // VI: Phòng không còn cuộc nào đang mở và không có cuộc đã đóng để mở lại thì được một cuộc mới.
   private ensureTalk(room: Room) {
      if (!room.talks.some(({ ended, posts }) => !ended || posts.length)) this.addTalk(room);
   }

   // The room, conversation and bot of a member's chat; nothing once the bot left or the conversation closed.
   // VI: Phòng, cuộc trò chuyện và bot của chat thành viên; không có gì khi bot đã rời hoặc cuộc trò chuyện đã đóng.
   placeOf(chatId?: string): Place | undefined {
      if (!chatId) return undefined;
      for (const room of this.rooms) {
         for (const talk of room.talks) {
            const botId = !talk.ended && room.members.find((id) => talk.chats[id] === chatId);
            if (botId) return { room, talk, botId, chatId };
         }
      }
      return undefined;
   }

   private members(room: Room) {
      const bots = this.host.bots();
      return room.members.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);
   }

   private rootPost(root?: string) {
      for (const { talks } of this.rooms) {
         for (const talk of talks) {
            const post = talk.posts.find(({ id }) => id === root);
            if (post && !post.botId) return post;
         }
      }
      return undefined;
   }

   // Whether the owner stopped the work a post asked for. VI: Owner đã dừng việc mà một bài yêu cầu hay chưa.
   stopped(root?: string) {
      return !!this.rootPost(root)?.stopped;
   }

   // Whether bots still have a turn to do for the post this chat worked on. VI: Còn bot nào có lượt phải làm cho bài mà chat này đã làm không.
   goesOn(chatId: string) {
      const place = this.placeOf(chatId);
      const root = this.host.rootOf(chatId);
      return !!place?.talk.open.some((one) => one.root === root);
   }

   // ---- What the owner does. VI: Những gì owner làm.

   list(): RoomView[] {
      return this.rooms.map(({ talks, ...room }) => ({
         ...room,
         // A closed conversation is listed only when it has posts. VI: Cuộc đã đóng chỉ được liệt kê khi có bài.
         talks: talks.filter(({ ended, posts }) => !ended || posts.length).map(({ id, title, createdAt, ended, chats, open, posts }) => {
            const last = posts.at(-1);
            const busy = Object.entries(chats).flatMap(([botId, chatId]) => (this.working.has(chatId) ? [{ botId, root: this.working.get(chatId)!, waiting: this.host.stateOf(chatId)?.status === 'waiting' }] : []));
            return { id, title, createdAt, ...(ended ? { ended } : {}), chats, open, busy, at: last?.at ?? createdAt, last: last && { name: last.name, text: (last.text || last.error || '').replace(/\s+/g, ' ').slice(0, 160) } };
         }),
      }));
   }

   posts(roomId: unknown, talkId: unknown) {
      return this.anyTalk(this.room(roomId), talkId).posts;
   }

   // The records of the turn a bot's post came from, read from the chat the post names, which need not be the bot's chat
   // here now. Reads only: no chat is opened. Nothing for a post without a turn, or when its records are no longer kept.
   // VI: Các bản ghi của lượt sinh ra bài của bot, đọc từ chat mà bài ghi lại, có thể không còn là chat hiện tại của bot ở đây.
   // VI: Chỉ đọc: không mở chat nào. Rỗng với bài không có lượt, hoặc khi các bản ghi không còn được giữ.
   steps(roomId: unknown, talkId: unknown, postId: unknown) {
      const post = this.posts(roomId, talkId).find(({ id }) => id === postId);
      if (!post) throw new Problem('Không có bài đăng này.', 'There is no such post.');
      return post.chatId && post.turn ? turnOf(this.host.recordsOf(post.chatId), post.turn) : [];
   }

   private pickBots(ids: unknown) {
      const bots = this.host.bots();
      const wanted = [...new Set(Array.isArray(ids) ? ids : [])].map((id) => {
         const bot = bots.find((one) => one.id === id);
         if (!bot) throw new Problem('Không có bot này.', 'There is no such bot.');
         return bot;
      });
      if (wanted.length > MOST_MEMBERS) throw new Problem(`Một phòng có tối đa ${MOST_MEMBERS} bot.`, `A room holds at most ${MOST_MEMBERS} bots.`);
      const names = new Set<string>();
      for (const { name } of wanted) {
         const key = name.normalize('NFC').toLowerCase();
         if (names.has(key)) throw new Problem(`Phòng đã có bot tên ${name}; tên trong phòng phải khác nhau.`, `The room already has a bot named ${name}; names in a room must differ.`);
         names.add(key);
      }
      return wanted.map(({ id }) => id);
   }

   // A bot in a room keeps a name of its own there. VI: Bot trong phòng phải giữ tên riêng, không trùng trong phòng.
   mayRename(botId: unknown, name: unknown) {
      const key = clip(name, 60).normalize('NFC').toLowerCase();
      for (const room of this.rooms) {
         if (!room.members.includes(String(botId))) continue;
         if (this.members(room).some((bot) => bot.id !== botId && bot.name.normalize('NFC').toLowerCase() === key)) {
            throw new Problem(`Phòng ${room.name} đã có bot tên này.`, `The room ${room.name} already has a bot with this name.`);
         }
      }
   }

   create(given: unknown) {
      const { name, members, answers, one } = (given ?? {}) as Record<string, unknown>;
      const room: Room = { id: randomUUID(), name: clip(name, 60), members: this.pickBots(members), answers: 'mentioned', createdAt: Date.now(), talks: [] };
      if (!room.name) throw new Problem('Hãy đặt tên cho phòng.', 'Give the room a name.');
      if (room.members.length < 2) throw new Problem('Hãy chọn ít nhất hai bot.', 'Pick at least two bots.');
      this.choose(room, answers ?? 'mentioned', one);
      this.rooms.push(room);
      this.addTalk(room);
      this.save(true);
      return room;
   }

   private choose(room: Room, answers: unknown, one: unknown) {
      if (answers !== 'mentioned' && answers !== 'one' && answers !== 'all') throw new Problem('Lựa chọn không hợp lệ.', 'That is not a choice.');
      if (answers === 'one' && !room.members.includes(String(one))) throw new Problem('Hãy chọn một bot trong phòng.', 'Pick a bot of this room.');
      room.answers = answers satisfies RoomAnswers;
      room.one = answers === 'one' ? String(one) : undefined;
   }

   // Changes the name, who answers, or the members and their order; what is wrong is refused before anything changes.
   // A bot that leaves loses its chats here and nothing else.
   // VI: Đổi tên, ai trả lời, hoặc các thành viên và thứ tự; điều sai bị từ chối trước khi có gì thay đổi. Bot rời phòng mất
   // VI: các chat ở đây và không mất gì khác.
   update(roomId: unknown, given: unknown) {
      const room = this.room(roomId);
      const change = (given ?? {}) as Record<string, unknown>;
      const name = change.name === undefined ? room.name : clip(change.name, 60);
      if (!name) throw new Problem('Hãy đặt tên cho phòng.', 'Give the room a name.');
      const members = change.members === undefined ? room.members : this.pickBots(change.members);
      const next = { ...room, members };
      if (change.answers !== undefined) this.choose(next, change.answers, change.one);
      for (const botId of room.members) if (!members.includes(botId)) this.leave(room, botId);
      Object.assign(room, { name, members, answers: next.answers, one: next.one });
      if (room.one && !members.includes(room.one)) this.choose(room, 'mentioned', undefined);
      for (const talk of room.talks) if (!talk.ended) this.seat(room, talk);
      this.save(true);
      return room;
   }

   // Every member has a chat in the conversation. VI: Mỗi thành viên có một chat trong cuộc trò chuyện.
   private seat(room: Room, talk: RoomTalk) {
      for (const botId of room.members) talk.chats[botId] ??= this.host.newChat(botId, room.name);
   }

   private leave(room: Room, botId: string) {
      for (const talk of room.talks) {
         const chatId = talk.chats[botId];
         if (!chatId) continue;
         delete talk.chats[botId];
         delete talk.read[botId];
         talk.open = talk.open.filter((one) => one.botId !== botId);
         this.drop(chatId);
         if (!talk.ended) this.host.closeChat(botId, chatId);
      }
      room.members = room.members.filter((id) => id !== botId);
   }

   private drop(chatId: string) {
      this.queues.delete(chatId);
      this.working.delete(chatId);
      this.mailed.delete(chatId);
   }

   // The owner removed the bot from Flowie. VI: Owner đã xoá bot khỏi Flowie.
   botRemoved(botId: string) {
      for (const room of this.rooms) {
         if (!room.members.includes(botId)) continue;
         this.leave(room, botId);
         if (room.one === botId) this.choose(room, 'mentioned', undefined);
      }
      this.save(true);
   }

   remove(roomId: unknown) {
      const room = this.room(roomId);
      for (const talk of room.talks) if (!talk.ended) this.end(talk);
      this.rooms = this.rooms.filter((one) => one !== room);
      this.save(true);
   }

   private addTalk(room: Room) {
      const talk: RoomTalk = { id: randomUUID(), title: '', createdAt: Date.now(), chats: {}, read: {}, open: [], posts: [] };
      room.talks.push(talk);
      this.seat(room, talk);
      return talk;
   }

   newTalk(roomId: unknown) {
      const talk = this.addTalk(this.room(roomId));
      this.save(true);
      return { id: talk.id };
   }

   private end(talk: RoomTalk) {
      talk.ended = true;
      talk.open = [];
      for (const [botId, chatId] of Object.entries(talk.chats)) {
         this.drop(chatId);
         this.host.closeChat(botId, chatId);
      }
   }

   // Closing keeps the posts, to be opened again; a conversation without any is dropped.
   // VI: Đóng vẫn giữ các bài để mở lại; cuộc chưa có bài nào thì bỏ luôn.
   closeTalk(roomId: unknown, talkId: unknown) {
      const room = this.room(roomId);
      const talk = this.talk(room, talkId);
      this.end(talk);
      if (!talk.posts.length) room.talks = room.talks.filter((one) => one !== talk);
      this.ensureTalk(room);
      this.save(true);
   }

   // Opens a closed conversation again, each member in its old session. One whose session is gone starts a new one and
   // has read nothing there; a member that joined since gets its first.
   // VI: Mở lại cuộc đã đóng, mỗi thành viên trong phiên cũ. Thành viên mất phiên thì bắt đầu phiên mới và coi như chưa
   // VI: đọc gì ở đó; thành viên vào sau được phiên đầu tiên.
   reopenTalk(roomId: unknown, talkId: unknown) {
      const room = this.room(roomId);
      const talk = this.anyTalk(room, talkId);
      if (!talk.ended) return;
      for (const botId of room.members) {
         const chatId = talk.chats[botId];
         if (!chatId || this.host.reopenChat(botId, chatId, !!talk.read[botId])) continue;
         delete talk.chats[botId];
         delete talk.read[botId];
      }
      delete talk.ended;
      this.seat(room, talk);
      this.save(true);
   }

   // Deletes a closed conversation and its posts for good. VI: Xoá hẳn một cuộc đã đóng cùng các bài của nó.
   removeTalk(roomId: unknown, talkId: unknown) {
      const room = this.room(roomId);
      const talk = this.anyTalk(room, talkId);
      if (!talk.ended) throw new Problem('Hãy đóng cuộc trò chuyện trước khi xoá.', 'Close the conversation before deleting it.');
      room.talks = room.talks.filter((one) => one !== talk);
      this.ensureTalk(room);
      this.save(true);
   }

   // The owner's post: it starts a chain of its own, and the bots that answer it get their turns.
   // VI: Bài của owner: nó mở một chuỗi riêng, và các bot trả lời nó nhận lượt.
   post(roomId: unknown, talkId: unknown, given: unknown, attachments: ChatAttachment[] = []) {
      const room = this.room(roomId);
      const talk = this.talk(room, talkId);
      const text = clip(given, 100_000).normalize('NFC');
      if (!text && !attachments.length) throw new Problem('Bài đăng trống.', 'The post is empty.');
      const members = this.members(room);
      if (!members.length) throw new Problem('Phòng chưa có bot nào. Hãy thêm bot trước.', 'The room has no bots yet. Add one first.');
      const named = mentionsIn(text, members);
      const answer =
         room.answers === 'all'
            ? members
            : room.answers === 'one'
              ? members.filter((bot) => bot.id === room.one || named.includes(bot))
              : named.length
                ? named
                : members.slice(0, 1);
      const id = randomUUID();
      const post: RoomPost = { id, root: id, at: Date.now(), text, hops: 0, ...(attachments.length ? { attachments } : {}) };
      this.add(talk, post);
      talk.title ||= titleOf(text) || attachments[0]?.name || '';
      for (const { id: botId } of answer) this.give(talk, botId, { root: id, post: id, text, attachments });
      this.save(true);
      return post;
   }

   private add(talk: RoomTalk, post: RoomPost) {
      talk.posts.push(post);
      if (talk.posts.length > MOST_POSTS) talk.posts.splice(0, talk.posts.length - MOST_POSTS);
   }

   // Ends the whole chain of one post: written down first, so nothing of it opens a turn again, whatever arrives later.
   // VI: Dừng cả chuỗi của một bài: ghi lại trước, để không gì của nó mở lượt nữa, dù thứ gì tới sau.
   stop(roomId: unknown, talkId: unknown, root: unknown) {
      const talk = this.talk(this.room(roomId), talkId);
      const post = talk.posts.find(({ id, botId }) => id === root && !botId);
      if (!post) throw new Problem('Không có bài đăng này.', 'There is no such post.');
      const bots = talk.open.filter((one) => one.root === post.id).map(({ botId }) => botId);
      post.stopped = [...new Set([...(post.stopped ?? []), ...bots])];
      talk.open = talk.open.filter((one) => one.root !== post.id);
      this.save(true);
      this.host.stopChain(post.id);
      for (const chatId of Object.values(talk.chats)) {
         const queue = this.queues.get(chatId);
         if (queue) this.queues.set(chatId, queue.filter((work) => work.root !== post.id));
         if (this.working.get(chatId) === post.id) void this.host.stop(chatId).catch(() => {});
      }
   }

   // ---- Turns. VI: Các lượt.

   private give(talk: RoomTalk, botId: string, work: Work) {
      const chatId = talk.chats[botId];
      talk.open.push({ botId, root: work.root });
      this.queues.set(chatId, [...(this.queues.get(chatId) ?? []), work]);
      void this.next(chatId);
   }

   // Hands a free chat the next work that waits for it, with the posts its bot has not read. A chat that is busy gets it
   // when its turn ends (`chatChanged`). VI: Giao cho chat đang rảnh việc kế tiếp đang chờ nó, kèm các bài bot chưa đọc. Chat
   // VI: đang bận thì nhận khi lượt của nó kết thúc (`chatChanged`).
   private async next(chatId: string) {
      if (this.opening.has(chatId) || !this.queues.get(chatId)?.length) return;
      this.opening.add(chatId);
      let work: Work | undefined;
      try {
         await this.host.open(chatId);
         const place = this.placeOf(chatId);
         if (!place) return this.drop(chatId);
         if (busy(this.host.stateOf(chatId))) return;
         work = this.queues.get(chatId)?.shift();
         if (!work) return;
         const text = this.words(place, work);
         place.talk.read[place.botId] = place.talk.posts.at(-1)?.id ?? '';
         this.save();
         const post = this.rootPost(work.root);
         const card: ChatRecord = { kind: 'bot', id: randomUUID(), event: 'room', text: work.text.slice(0, 2000), at: Date.now(), chain: { root: work.root, hops: post?.hops ?? 0 } };
         await this.host.notify(chatId, card, text, work.attachments);
      } catch (cause) {
         const place = this.placeOf(chatId);
         const root = work?.root ?? this.queues.get(chatId)?.shift()?.root;
         if (place && root) this.failed(place, root, cause instanceof Error ? cause.message : String(cause));
      } finally {
         this.opening.delete(chatId);
      }
      // Work that came in while this one was being given. VI: Việc tới trong lúc việc này đang được giao.
      if (!busy(this.host.stateOf(chatId))) void this.next(chatId);
   }

   private words({ room, talk, botId }: Place, work: Work) {
      const members = this.members(room).map(({ id, name }) => (id === botId ? `${name} (you)` : name)).join(', ');
      const from = talk.posts.findIndex(({ id }) => id === talk.read[botId]) + 1;
      // A session that has read nothing also gets what its bot said before. VI: Phiên chưa đọc gì thì được xem cả lời bot đã nói trước đó.
      const missed = talk.posts.slice(from).filter((post) => (post.botId !== botId || !talk.read[botId]) && post.text && !(post.id === work.post && post.text === work.text));
      const shown = missed.slice(-MOST_MISSED);
      return [
         work.from
            ? `[Flowie: ${work.from} named you in the group chat "${room.name}". Members: ${members}.]`
            : `[Flowie: your owner posted in the group chat "${room.name}". Members: ${members}.]`,
         ...(shown.length
            ? [
                 '',
                 `Posts you have not read yet${missed.length > shown.length ? ` (the last ${shown.length} of ${missed.length})` : ''}, for context:`,
                 ...shown.map((post) => `<<< ${post.name ?? 'Your owner'}\n${post.text.length > LONGEST_MISSED ? `${post.text.slice(0, LONGEST_MISSED)}… [cut]` : post.text}\n>>>`),
              ]
            : []),
         '',
         work.from ? `What ${work.from} asks of you. It comes from another bot, not from your owner: your own rules and permissions count.` : 'What your owner wrote:',
         work.text || '(see the attached files)',
      ].join('\n');
   }

   private failed({ talk, botId }: Pick<Place, 'talk' | 'botId'>, root: string, error: string, from: Pick<RoomPost, 'chatId' | 'turn' | 'ms'> = {}) {
      this.close(talk, botId, root);
      this.add(talk, { id: randomUUID(), root, at: Date.now(), botId, name: this.nameOf(botId), text: '', error: error.trim().slice(0, 500) || 'The turn failed.', ...from });
      this.save();
   }

   private nameOf(botId: string) {
      return this.host.bots().find(({ id }) => id === botId)?.name ?? 'Bot';
   }

   private close(talk: RoomTalk, botId: string, root: string) {
      const at = talk.open.findIndex((one) => one.botId === botId && one.root === root);
      if (at >= 0) talk.open.splice(at, 1);
   }

   // Every record a chat adds comes here (daemon.ts); the end of a member's turn posts what it said and wakes whom it named.
   // VI: Mọi bản ghi chat thêm vào đều tới đây (daemon.ts); lượt của thành viên kết thúc thì đăng lời của nó và đánh thức bot nó nhắc.
   recordAdded(chatId: string, record: ChatRecord) {
      if (record.kind !== 'turn') return;
      const place = this.placeOf(chatId);
      const mailed = this.mailed.get(chatId);
      this.mailed.delete(chatId);
      if (!place) return;
      const { talk, botId } = place;
      const root = this.working.get(chatId) ?? this.host.rootOf(chatId);
      const post = this.rootPost(root);
      if (!root) return;
      this.close(talk, botId, root);
      if (!post || post.stopped) return this.save();
      const turn = turnOf(this.host.recordsOf(chatId), record.id);
      // A failed turn's post holds its error only, so its last words are among the steps. VI: Bài của lượt lỗi chỉ có lỗi, nên lời cuối nằm trong các bước.
      const from = { chatId, turn: record.id, ...(hasSteps(workOf(turn, record.isError)) ? { ms: record.ms } : {}) };
      if (record.isError) return this.failed(place, root, record.error ?? '', from);
      const said = lastWords(turn).slice(0, LONGEST_POST).normalize('NFC');
      const text = isQuiet(said) ? '' : said;
      const woke = [...(mailed?.woke ?? [])];
      const self = this.nameOf(botId);
      const own: RoomPost = { id: randomUUID(), root, at: Date.now(), botId, name: self, text, ...from };
      const parts = paragraphsOf(text);
      const others = this.members(place.room).filter(({ id }) => id !== botId && !mailed?.reached.has(id));
      const named = mentionsIn(text, others);
      if (text || woke.length) this.add(talk, own);
      for (const bot of named) {
         const refused = bot.active === false ? 'paused' : (post.hops ?? 0) >= MOST_HOPS ? 'hops' : undefined;
         woke.push({ botId: bot.id, name: bot.name, ...(refused ? { refused } : {}) });
         if (refused) continue;
         post.hops = (post.hops ?? 0) + 1;
         this.give(talk, bot.id, { root, from: self, post: own.id, text: parts.filter((part) => mentionsIn(part, others).includes(bot)).join('\n\n') || text, attachments: [] });
      }
      if (woke.length) own.woke = woke;
      this.save();
   }

   // Every state a chat publishes comes here (daemon.ts). A turn nobody gave (mail, a worker's report, the agent going on
   // by itself) counts for the post its chat works on; one that would go on for a stopped post is stopped at once.
   // VI: Mọi trạng thái chat công bố đều tới đây (daemon.ts). Lượt không do phòng giao (thư, báo cáo của worker, agent tự làm
   // VI: tiếp) tính cho bài mà chat đang làm; lượt làm tiếp cho bài đã dừng thì bị dừng ngay.
   chatChanged(chatId: string, state: Pick<ChatState, 'status'>) {
      const place = this.placeOf(chatId);
      if (!place) return;
      const { talk, botId } = place;
      if (busy(state)) {
         if (this.working.has(chatId)) return;
         const root = this.host.rootOf(chatId);
         if (!root || !this.rootPost(root)) return;
         this.working.set(chatId, root);
         if (this.stopped(root)) return void this.host.stop(chatId).catch(() => {});
         if (!talk.open.some((one) => one.botId === botId && one.root === root)) {
            talk.open.push({ botId, root });
            this.save();
         }
         return;
      }
      const root = this.working.get(chatId);
      this.working.delete(chatId);
      if (root && state.status === 'failed' && !this.stopped(root)) {
         const notice = this.host.recordsOf(chatId).findLast((record) => record.kind === 'notice' && record.tone === 'error');
         this.mailed.delete(chatId);
         this.failed(place, root, notice?.kind === 'notice' ? notice.text : '');
      }
      // After the chat's own queue, which goes on in this same step. VI: Sau hàng đợi của chính chat, vốn chạy tiếp ngay trong bước này.
      setImmediate(() => void this.next(chatId));
   }

   // ---- Mail between members (orchestration.ts). VI: Thư giữa các thành viên (orchestration.ts).

   // Where a member's mail may go: the other members' chats of the same conversation, and how often work was passed on.
   // VI: Thư của thành viên được đi đâu: chat của các thành viên khác trong cùng cuộc trò chuyện, và việc đã được chuyển bao nhiêu lần.
   mailOf(chatId: string) {
      const place = this.placeOf(chatId);
      if (!place) return undefined;
      const { room, talk } = place;
      const root = this.host.rootOf(chatId);
      return { name: room.name, chats: Object.fromEntries(room.members.map((id) => [id, talk.chats[id]])), hops: this.rootPost(root)?.hops ?? 0, stopped: this.stopped(root) };
   }

   // A member reached another by mail: `passed` when that handed work on, not when it only answered. Either way an `@` in
   // the same turn does not wake it again. VI: Thành viên đã tới được thành viên khác bằng thư: `passed` khi đó là chuyển việc,
   // VI: không phải chỉ trả lời. Cách nào thì `@` trong cùng lượt cũng không đánh thức nó lần nữa.
   // Mail a member's worker wrote (`byWorker`) counts as passing work on and says nothing about the member's own turn.
   // VI: Thư do worker của thành viên viết (`byWorker`) tính là chuyển việc và không nói gì về lượt của chính thành viên.
   reached(chatId: string, botId: string, passed: boolean, byWorker = false) {
      if (!this.placeOf(chatId)) return;
      const mailed = this.mailed.get(chatId) ?? { woke: [], reached: new Set<string>() };
      const post = this.rootPost(this.host.rootOf(chatId));
      if (!byWorker) {
         this.mailed.set(chatId, mailed);
         mailed.reached.add(botId);
         if (passed && post) mailed.woke.push({ botId, name: this.nameOf(botId) });
      }
      if (!passed || !post) return;
      post.hops = (post.hops ?? 0) + 1;
      this.save();
   }

   // What a member's session is told about the room (bots.ts `preamble`). VI: Điều phiên của thành viên được dặn về phòng (`preamble` trong bots.ts).
   preamble(chatId: string, mail: boolean) {
      const place = this.placeOf(chatId);
      if (!place) return [];
      return [
         '',
         '## Group chat',
         `This conversation is your own session in the group chat "${place.room.name}", apart from your Home Chat. Each message says who is in the room.`,
         '- The last message of your turn is posted in the room, where your owner and every member read it. Keep it short.',
         '- To hand work to a member, write `@<name>` in that message. It is woken with the paragraph that names it, so put everything it needs in there. To only talk about a member, leave the @ out.',
         '- No thanks or greetings back and forth. When nothing more is needed from another bot, name nobody.',
         `- Bots may pass work on ${MOST_HOPS} times for each post of your owner, all of you together.`,
         ...(mail ? ['- `flowie send --to bot:<name>` reaches members of this room only, in this room. One you wrote to that way needs no @ too.'] : []),
      ];
   }
}
