// What an agent suggests the person's notes should say (DTD-2467). It only waits here: a line reaches a book (memory.ts) when the person presses
// save in the app's window, and everything is checked again then, on the words they leave in it. It is no card of askPerson, as a phone can
// answer those. Agents may have been told what to suggest by a page or a task they read, so nothing they send is taken on trust.
// VI: Những gì agent đề nghị ghi vào sổ nhớ của người dùng (DTD-2467). Ở đây đề nghị chỉ nằm chờ: một dòng chỉ vào sổ (memory.ts) khi người dùng bấm lưu
// VI: trong cửa sổ của app, và lúc đó mọi thứ được kiểm lại, trên đúng chữ họ để lại. Đây không phải thẻ của askPerson, vì điện thoại trả lời được thẻ đó.
// VI: Agent có thể bị trang web hay task nó đọc xúi đề nghị, nên không tin sẵn điều gì nó gửi.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { bare } from './flow-ask';
import { Problem } from './git';
import { clean, hidden, type Memory, type MemoryBook, type MemoryLine } from './memory';
import { setAside, writeWhole } from './whole-file';

export const LONGEST = 400;
// In one project at once, so a chat cannot bury the person in cards. VI: Cùng lúc trong một dự án, để một chat không dồn cho người dùng hàng loạt thẻ.
export const WAITING = 5;
const DROPPED = 200;
const LIKE = 0.6;

type Book = 'soul' | 'project';
// `old`: the line the agent says this one takes the place of. VI: `old`: dòng mà agent nói là câu này thay cho.
type Kept = { id: string; chatId: string; project?: string; book: Book; text: string; old?: string; at: number };
// `old` and `like` are read from the books as they are now. VI: `old` và `like` được đọc từ sổ ở thời điểm hiện tại.
// `full`: the book it is for has no room for it, unless it takes the place of `old`; the person may choose the other one. VI: `full`: sổ nó nhắm tới không còn chỗ, trừ khi nó thay cho `old`; người dùng có thể chọn sổ kia.
export type Suggestion = Omit<Kept, 'old'> & { old?: MemoryLine; like?: MemoryLine & { book: Book }; full?: true };
export type Accepted = { text: string; book: Book; old?: { id: string; text: string }; chat?: string };

// Where a chat works, and whether it may suggest at all: only one that is known to be the person's, or the PM. VI: Chat đang làm ở đâu, và nó có được đề nghị không: chỉ chat biết chắc là của người dùng, hoặc PM.
type Host = { chat(chatId: string): { project?: string; may: boolean } | undefined };

const words = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const same = (project: string, text: string) => createHash('sha256').update(`${project}\0${words(text.toLowerCase()).join(' ') || text}`).digest('hex').slice(0, 32);
function likeness(one: string, other: string) {
   const [a, b] = [new Set(words(bare(one))), new Set(words(bare(other)))];
   const both = [...a].filter((word) => b.has(word)).length;
   return both / (a.size + b.size - both || 1);
}

export class Suggestions {
   private waiting: Kept[] = [];
   // Only a hash of what the person said no to, the newest last. VI: Chỉ mã băm của những câu người dùng đã bỏ, mới nhất ở cuối.
   private dropped: string[] = [];

   constructor(
      private readonly memory: Memory,
      private readonly file: string,
      private readonly host: Host
   ) {
      try {
         const saved = JSON.parse(readFileSync(file, 'utf8')) as { waiting: Kept[]; dropped: string[] };
         this.waiting = saved.waiting.filter(({ id, text, book }) => typeof id === 'string' && typeof text === 'string' && (book === 'soul' || book === 'project'));
         this.dropped = saved.dropped.filter((one) => typeof one === 'string');
      } catch (cause) {
         const { code } = cause as NodeJS.ErrnoException;
         if (code === 'ENOENT') return;
         console.error(`[daemon] suggested notes could not be read: ${code ?? 'damaged'}`);
         if (code) return;
         [this.waiting, this.dropped] = [[], []];
         try {
            setAside(file);
         } catch {
            // It is then written over by the next one. VI: Khi đó đề nghị kế tiếp sẽ ghi đè lên.
         }
      }
   }

   // From the agent of a chat. The answer is for the agent, and no refusal repeats its words, as an error may end in a log.
   // VI: Từ agent của một chat. Câu trả lời là cho agent, và lời từ chối nào cũng không lặp lại chữ của nó, vì lỗi có thể vào log.
   suggest(chatId: string, given: { text?: unknown; book?: unknown; old?: unknown }): string {
      const chat = this.host.chat(chatId);
      if (!chat?.may) throw new Problem('Chat này không đề nghị ghi nhớ được.', 'This chat cannot suggest notes. Tell your coordinator what is worth remembering.');
      const { project } = chat;
      const book = given.book === 'soul' || given.book === 'project' ? given.book : undefined;
      if (!book) throw new Problem('Chưa nói sổ nào.', 'Say which book: soul, for every project, or project, for this one.');
      const raw = String(given.text ?? '');
      if (hidden(raw)) throw new Problem('Dòng này có ký tự ẩn.', 'This line has hidden characters. Write it again in plain text.');
      const text = clean(raw);
      if (text.length > LONGEST) throw new Problem('Dòng này quá dài.', `One line of at most ${LONGEST} characters, please.`);
      const into = this.bookOf(project, book);
      const old = given.old ? this.lineOf(into, String(given.old)) : undefined;
      if (given.old && !old) throw new Problem('Dòng cũ không có trong sổ.', 'The line to replace is not in that book. Give its words exactly as they stand in your notes.');
      // A full book is for the person to see on the card, so it refuses nothing yet. VI: Sổ đầy là điều để người dùng thấy trên thẻ, nên lúc này chưa từ chối.
      this.memory.checked(into, text, old, false);
      if (old && clean(old.text) === text) throw new Problem('Dòng này đã có trong sổ.', 'This line is already in the book.');
      if (this.dropped.includes(same(project ?? '', text)) || this.dropped.includes(same('', text))) throw new Problem('Người dùng đã bỏ câu này.', 'The user has said no to this line before. Do not suggest it again.');
      const near = this.waiting.filter((one) => one.project === project);
      if (near.some((one) => same('', one.text) === same('', text))) throw new Problem('Câu này đang chờ người dùng.', 'This line already waits for the user.');
      if (near.length >= WAITING) throw new Problem('Đã có quá nhiều đề nghị đang chờ.', `${WAITING} suggestions already wait for the user. Suggest no more until they have answered.`);
      this.save([...this.waiting, { id: randomUUID(), chatId, ...(project && { project }), book, text, ...(old && { old: old.text }), at: Date.now() }], this.dropped);
      return 'Suggested. Nothing is saved unless the user presses save on the card.';
   }

   list(): Suggestion[] {
      return this.waiting.map(({ old, ...one }) => {
         const into = one.book === 'soul' ? undefined : one.project;
         const line = old === undefined ? undefined : this.lineOf(into, old);
         const like = (['soul', 'project'] as const)
            .flatMap((book) => (book === 'project' && !one.project ? [] : this.memory.book(book === 'soul' ? undefined : one.project).lines.map((of) => ({ ...of, book, score: likeness(of.text, one.text) }))))
            .filter(({ id, score }) => score >= LIKE && id !== line?.id)
            .sort((a, b) => b.score - a.score)[0];
         const { score: _, ...found } = like ?? { score: 0 };
         const { used, limit } = this.memory.book(into);
         const more = one.text.length - (line?.text.length ?? 0);
         const full = more > 0 && used + more > limit;
         return { ...one, ...(full && { full }), ...(line && { old: line }), ...(like && { like: found as NonNullable<Suggestion['like']> }) };
      });
   }

   // The person pressed save. Whatever does not hold any more throws, and the suggestion goes on waiting.
   // VI: Người dùng đã bấm lưu. Điều gì không còn đúng thì ném lỗi, và đề nghị vẫn chờ.
   accept(id: string, { text, book, old, chat }: Accepted): MemoryBook {
      const one = this.one(id);
      if (book !== 'soul' && book !== 'project') throw new Problem('Chưa chọn sổ nào.', 'No book was chosen.');
      const into = this.bookOf(one.project, book);
      if (old && this.memory.book(into).lines.find((line) => line.id === old.id)?.text !== old.text) throw new Problem('Dòng cũ đã đổi hoặc không còn trong sổ. Hãy xem lại rồi lưu.', 'The old line has changed or is no longer in the book. Look again, then save.');
      const saved = old ? this.memory.edit(into, old.id, String(text ?? ''), chat) : this.memory.add(into, String(text ?? ''), chat);
      this.settled(one);
      return saved;
   }

   // The person said no: for SOUL.md no project asks it again. VI: Người dùng đã bỏ: với SOUL.md thì không dự án nào hỏi lại câu đó.
   dismiss(id: string) {
      const one = this.one(id);
      this.settled(one, same(one.book === 'soul' ? '' : (one.project ?? ''), one.text));
   }

   private one(id: string) {
      const one = this.waiting.find((kept) => kept.id === id);
      if (!one) throw new Problem('Đề nghị này không còn chờ nữa.', 'This suggestion no longer waits.');
      return one;
   }

   private bookOf(project: string | undefined, book: Book) {
      if (book === 'project' && !project) throw new Problem('Chat này không ở trong dự án nào nên chỉ có SOUL.md.', 'This chat is in no project, so there is only the book soul.');
      return book === 'soul' ? undefined : project;
   }

   private lineOf(project: string | undefined, text: string) {
      return this.memory.book(project).lines.find((line) => clean(line.text) === clean(text));
   }

   private settled(one: Kept, drop?: string) {
      this.save(this.waiting.filter((kept) => kept !== one), drop ? [...this.dropped, drop].slice(-DROPPED) : this.dropped);
   }

   private save(waiting: Kept[], dropped: string[]) {
      mkdirSync(dirname(this.file), { recursive: true });
      writeWhole(this.file, JSON.stringify({ waiting, dropped }), { mode: 0o600 });
      [this.waiting, this.dropped] = [waiting, dropped];
   }
}
