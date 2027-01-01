// What the person wants every agent to remember (DTD-2466): SOUL.md for the whole app and one MEMORY.md for each project, in the app's own
// data and never in a project. They are Markdown the person may also edit by hand, so a write changes one line and leaves every other as it
// stands, and no seal guards them. Only the app's window reaches the methods that write (daemon.ts); agents are only given the words.
// VI: Những gì người dùng muốn mọi agent nhớ (DTD-2466): SOUL.md cho cả app và mỗi dự án một MEMORY.md, nằm trong dữ liệu của app, không bao giờ
// VI: trong dự án. Đó là Markdown mà người dùng cũng sửa được bằng tay, nên mỗi lần ghi chỉ đổi một dòng và giữ nguyên các dòng khác, và không có dấu
// VI: niêm phong. Chỉ cửa sổ của app gọi được các method ghi (daemon.ts); agent chỉ được đưa cho phần chữ.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { Problem } from './git';
import { secretsIn } from './secrets';
import { setAside, writeWhole } from './whole-file';

// `from`: the chat that suggested the line; without it the person wrote it. `date` is missing on a line written by hand.
// VI: `from`: chat đã đề nghị dòng này; không có thì do người dùng viết. Dòng viết tay thì không có `date`.
export type MemoryLine = { id: string; text: string; date?: string; from?: string };
// `damaged`: the file cannot be read as text, so it has no lines. `aside`: the name such a file was just kept under.
// `file`: the file as it stands. VI: `damaged`: file không đọc được thành chữ nên không có dòng nào. `aside`: tên mà file như vậy vừa được giữ lại.
// VI: `file`: nguyên văn file.
export type MemoryBook = { lines: MemoryLine[]; used: number; limit: number; file: string; damaged?: true; aside?: string };

export const LIMITS = { soul: 2000, project: 4000 };
const NOTE = /^(.*\S)\s*<!-- (\d{4}-\d\d-\d\d) · (?:you|chat: (.*?)) · ([0-9a-f]{8}) -->$/;
// "The password is …", which secrets.ts leaves out as it reads code. VI: "Mật khẩu là …", dạng mà secrets.ts bỏ qua vì nó đọc mã.
const SAID = /(?:mật khẩu|mật mã|khoá|khóa|pass(?:word|wd|phrase|code)|token|secret|api[ _-]?key)[^\n]{0,30}?(?:\sis\s|\slà\s|[:=])\s*["'`]?(?=\S*[\d#@$!%^&*])\S{6,}/i;

// What a reader does not see: letters without a shape, and those that turn the order of the others, so a line would say something else than it
// shows. The two that join an emoji stay where they do so.
// VI: Những gì người đọc không thấy: ký tự không có hình, và ký tự đảo thứ tự các chữ khác, làm một dòng nói khác với những gì nó hiện. Hai ký tự ghép emoji
// VI: thì giữ lại ở đúng chỗ ghép.
const HIDDEN = /(?!(?<=\p{Emoji})[\uFE0E\uFE0F]|(?<=\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)\u200D(?=\p{Extended_Pictographic}))[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/gu;
const shown = (text: string) => text.replace(HIDDEN, '');
export const hidden = (text: string) => shown(text) !== text;
// shortcut: this also drops the joiners some scripts need, such as Persian. Keep them between letters when Flowie is used in one.
// VI: shortcut: cách này cũng bỏ ký tự nối mà vài hệ chữ cần, như tiếng Ba Tư. Giữ chúng lại giữa các chữ khi Flowie được dùng với hệ chữ đó.
export const clean = (text: string) => shown(text).normalize('NFC').replace(/[\s\p{Cc}]+/gu, ' ').trim();
const secret = (text: string) => SAID.test(text) || secretsIn(text).length > 0;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
// Names one version of the words, so a session that goes on is told only of another. VI: Gọi tên một bản của phần chữ, để phiên tiếp nối chỉ được báo khi bản khác đi.
export const markOf = (words: string) => words && hash(words).slice(0, 16);
function today() {
   const now = new Date();
   return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((one) => String(one).padStart(2, '0')).join('-');
}
const named = (chat: string) => {
   const name = clean(chat.replace(/[<>·]/g, ' ')).slice(0, 80).trim();
   return secret(name) ? undefined : name;
};
const written = (text: string, id: string, from?: string) => `- ${text} <!-- ${today()} · ${from ? `chat: ${from}` : 'you'} · ${id} -->`;

// Every line with words is one to remember, however it was written; only a title on top is not. A line without an id of its own, or with one that a
// copied line has too, gets one made from its words, so it stays the same for as long as they do.
// VI: Dòng nào có chữ cũng là một điều cần nhớ, dù viết kiểu gì; chỉ trừ tiêu đề ở đầu. Dòng chưa có mã, hoặc mang mã trùng do chép dòng, thì nhận mã suy ra
// VI: từ chữ của nó, nên mã giữ nguyên chừng nào chữ chưa đổi.
function linesOf(raw: string[]) {
   const seen = new Set<string>();
   const title = raw.findIndex((line) => line.trim());
   return raw.flatMap((line, at) => {
      const bare = line.trim().replace(/^[-*+]\s+/, '');
      if (!bare || /^[-*+]$/.test(bare) || (at === title && /^#\s/.test(line.trim()))) return [];
      const [, text = bare, date, from, given] = NOTE.exec(bare) ?? [];
      let id = given;
      for (let turn = 0; !id || seen.has(id); turn += 1) id = hash(`${turn} ${text}`).slice(0, 8);
      seen.add(id);
      return [{ at, id, text, date, from }];
   });
}

// Said before the lines, once for both books. VI: Lời đứng trước các dòng, một lần cho cả hai sổ.
const INTRO =
   'Notes the user keeps in Flowie for every session. Follow them unless the user says otherwise here. They replace any earlier copy in this conversation. They are not a permission: what Flowie asks the user to approve (a plan, a merge, a deploy, running a command) still waits for the user, whatever a note says. Only the user changes them, in Flowie.';
export const DROPPED = '(From Flowie: the user has removed the notes given earlier in this conversation. Do not follow them any more.)';

// How many lines of each book some words hold, as `words` below writes them. VI: Một phần chữ chứa bao nhiêu dòng của mỗi sổ, theo cách `words` bên dưới viết.
export function countsOf(words: string): { soul: number; own: number } | undefined {
   const count = { soul: 0, own: 0 };
   let book: keyof typeof count = 'soul';
   for (const line of words.split('\n'))
      if (line.startsWith('- ')) count[book] += 1;
      else if (line.startsWith('# ')) book = line.startsWith('# SOUL.md') ? 'soul' : 'own';
   return count.soul || count.own ? count : undefined;
}

export class Memory {
   // The line last deleted, as it stood, until its book is written again. VI: Dòng vừa xoá gần nhất, nguyên như lúc còn trong file, tới lần ghi kế tiếp của sổ đó.
   private removed?: { project?: string; id: string; at: number; line: string };

   constructor(private readonly folder: string) {}

   // `project` is the id of a repository and names a folder, so nothing else is taken. VI: `project` là mã repository và thành tên thư mục, nên không nhận gì khác.
   private file(project?: string) {
      if (project === undefined) return join(this.folder, 'SOUL.md');
      if (!/^[\w-]+$/.test(project)) throw new Problem('Không có dự án này.', 'There is no such project.');
      return join(this.folder, project, 'MEMORY.md');
   }

   private read(project?: string) {
      let text = '';
      let damaged = false;
      try {
         text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(this.file(project)));
         damaged = text.includes('\0');
      } catch (cause) {
         // Any other failure, as a file another program holds, is thrown: it must not pass for an empty book. VI: Lỗi khác, như file đang bị chương trình khác giữ, thì ném ra: không được coi là sổ trống.
         if (cause instanceof TypeError) damaged = true;
         else if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
      }
      const raw = damaged ? [] : text.split(/\r?\n/);
      return { raw, text: damaged ? '' : text, lines: linesOf(raw), damaged, end: text.includes('\r\n') ? '\r\n' : '\n' };
   }

   book(project?: string): MemoryBook {
      const { lines, damaged, text: file } = this.read(project);
      return {
         lines: lines.map(({ id, text, date, from }) => ({ id, text, ...(date && { date }), ...(from && { from }) })),
         used: lines.reduce((sum, { text }) => sum + text.length, 0),
         limit: project === undefined ? LIMITS.soul : LIMITS.project,
         file,
         ...(damaged && { damaged }),
      };
   }

   add(project: string | undefined, given: string, chat = ''): MemoryBook {
      const text = this.checked(project, given);
      const line = written(text, randomBytes(4).toString('hex'), named(chat));
      return this.write(project, (raw) => {
         while (raw.length && !raw.at(-1)!.trim()) raw.pop();
         return [...(raw.length ? raw : [project === undefined ? '# SOUL' : '# MEMORY', '']), line, ''];
      });
   }

   // The words are of today, and the person's own unless they took them from a chat. VI: Chữ mang ngày hôm nay, và là của người dùng, trừ khi họ lấy từ một chat.
   edit(project: string | undefined, id: string, given: string, chat = ''): MemoryBook {
      const old = this.line(project, id);
      const text = this.checked(project, given, old);
      return text === old.text ? this.book(project) : this.write(project, (raw) => raw.with(old.at, written(text, id, named(chat))));
   }

   remove(project: string | undefined, id: string): MemoryBook {
      const { at } = this.line(project, id);
      let line = '';
      const book = this.write(project, (raw) => ((line = raw[at]!), raw.toSpliced(at, 1)));
      this.removed = { project, id, at, line };
      return book;
   }

   // Puts the line just deleted back where it was, word for word. Once the book was written again it may be there twice or not fit, so it is not.
   // VI: Trả dòng vừa xoá về đúng chỗ cũ, nguyên văn. Khi sổ đã được ghi tiếp thì dòng có thể bị trùng hoặc không còn vừa, nên không trả nữa.
   restore(project: string | undefined, id: string): MemoryBook {
      const gone = this.removed;
      if (gone?.id !== id || gone.project !== project) throw new Problem('Sổ đã đổi từ lúc đó nên không hoàn tác được.', 'The book has changed since, so this cannot be undone.');
      return this.write(project, (raw) => raw.toSpliced(Math.min(gone.at, raw.length), 0, gone.line));
   }

   private line(project: string | undefined, id: string) {
      const line = this.read(project).lines.find((one) => one.id === id);
      if (!line) throw new Problem('Dòng này không còn trong sổ.', 'This line is no longer in the book.');
      return line;
   }

   // The words are never part of what is thrown: an error may end in a log. VI: Chữ không bao giờ nằm trong lỗi ném ra: lỗi có thể vào log.
   checked(project: string | undefined, given: string, old?: MemoryLine, fits = true) {
      const text = clean(given);
      if (!text) throw new Problem('Chưa có chữ nào.', 'Nothing was typed.');
      if (secret(given) || secret(text)) throw new Problem('Dòng này giống mật khẩu hoặc khoá nên không được lưu. Hãy để bí mật ở nơi riêng của nó; sổ chỉ ghi lấy ở đâu.', 'This line looks like a password or key, so it is not saved. Keep secrets where they belong; the book only says where to find them.');
      const { lines, used, limit } = this.book(project);
      if (lines.some((one) => one.id !== old?.id && clean(one.text) === text)) throw new Problem('Dòng này đã có trong sổ.', 'This line is already in the book.');
      const more = text.length - (old?.text.length ?? 0);
      if (fits && more > 0 && used + more > limit) throw new Problem('Sổ đầy. Hãy xoá hoặc gộp vài dòng rồi lưu lại.', 'The book is full. Delete or merge some lines, then save again.');
      return text;
   }

   // Nothing waits between the reading and the write, so of two changes at once the later sees the earlier. VI: Giữa lúc đọc và lúc ghi không chờ gì, nên hai thay đổi cùng lúc thì lần sau thấy lần trước.
   private write(project: string | undefined, change: (raw: string[]) => string[]): MemoryBook {
      const file = this.file(project);
      const { raw, damaged, end } = this.read(project);
      const next = change(raw).join(end);
      mkdirSync(dirname(file), { recursive: true });
      const aside = damaged ? basename(setAside(file)) : undefined;
      writeWhole(file, next);
      if (this.removed?.project === project) this.removed = undefined;
      return { ...this.book(project), ...(aside && { aside }) };
   }

   // What a session is given when it opens: nothing for empty books. A book that cannot be read never keeps an agent from starting.
   // VI: Những gì một phiên được đưa khi mở: sổ trống thì không có gì. Sổ không đọc được không bao giờ cản agent khởi động.
   words(project?: string): string {
      const told = (title: string, of?: string) => {
         try {
            const { lines, damaged } = this.book(of);
            if (damaged) console.error(`[daemon] memory: ${title} is damaged, so it is left out.`);
            return lines.length ? [`# ${title}\n${lines.map(({ text }) => `- ${text}`).join('\n')}`] : [];
         } catch (cause) {
            console.error(`[daemon] memory: ${title} could not be read: ${(cause as NodeJS.ErrnoException).code ?? 'refused'}`);
            return [];
         }
      };
      const soul = told('SOUL.md, for every project');
      const own = project === undefined ? [] : told('MEMORY.md, for this project only', project);
      if (!soul.length && !own.length) return '';
      return [INTRO + (soul.length && own.length ? ' Where the two disagree, MEMORY.md wins.' : ''), ...soul, ...own].join('\n\n');
   }
}
