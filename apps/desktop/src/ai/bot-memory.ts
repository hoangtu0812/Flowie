// A bot's memory, after Orca's bot memory (src/main/bots/bot-memory-*.ts, shared/bots/bot-memory-history.ts):
// MEMORY.md is one dated line per fact, details live in memory/<topic>.md, and what leaves MEMORY.md is
// kept in memory/archive.md. The nightly tidy-up asks the agent, with no tools, for a new MEMORY.md; this
// file checks that answer against fixed limits before writing anything, and keeps every change so the
// person can undo it.
// VI: Trí nhớ của bot, theo bộ nhớ bot của Orca: MEMORY.md mỗi dòng một sự thật có ngày, chi tiết nằm ở
// VI: memory/<chủ đề>.md, và những gì rời MEMORY.md được giữ ở memory/archive.md. Lượt dọn hằng đêm nhờ agent,
// VI: không có tool, viết MEMORY.md mới; file này kiểm câu trả lời theo các giới hạn cố định trước khi ghi gì,
// VI: và giữ mọi thay đổi để người dùng hoàn tác được.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { writeWhole } from './whole-file';

export const MEMORY_HEADER = '# Memory\n\nOne line per fact, newest first. Longer notes go in memory/<topic>.md.\n';
// Limits of one tidy-up, as in Orca. VI: Giới hạn của một lượt dọn, như Orca.
export const TIDY_MOST_LINES = 100;
export const TIDY_MOST_ADDED = 20;
export const TIDY_MOST_LOSS = 0.25;
// Kept history, as in Orca. VI: Lịch sử giữ lại, như Orca.
const HISTORY_DAYS = 90;
const HISTORY_ROWS = 1000;

const DATED = /^- \d{4}-\d{2}-\d{2} \S/;
// The person's standing rules are never tidied away. VI: Luật lâu dài của người dùng không bao giờ bị dọn.
const RULE = /\b(always|never|from now on)\b|luôn luôn|không bao giờ|từ nay/i;
// What looks like a secret is never written or kept for undo. VI: Thứ giống bí mật không bao giờ được ghi hay giữ để hoàn tác.
const SECRET =
   /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,})\b|(password|passwd|secret|token)\s*[:=]\s*\S{6,}/i;
const TOPIC = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const looksSecret = (line: string) => SECRET.test(line);
// What a history row shows in place of a line that looks like a secret. VI: Thứ dòng lịch sử hiện thay cho dòng giống bí mật.
export const HIDDEN = '(hidden: looks like a secret)';
// A soul or memory file's version: the sha256 of its text. VI: Phiên bản của file linh hồn hay trí nhớ: sha256 của nội dung.
export const versionOf = (text: string) => createHash('sha256').update(text).digest('hex');
// The text as it is written: one kind of line break, no trailing spaces, one final line break.
// VI: Nội dung đúng như được ghi: một kiểu xuống dòng, không dấu cách cuối dòng, đúng một xuống dòng cuối.
export const normalDoc = (text: string) => `${linesOf(text).join('\n').trimEnd()}\n`;

export type MemoryChange = {
   id: string;
   botId: string;
   at: number;
   by: 'tidy-up' | 'undo' | 'forget' | 'owner';
   of?: string;
   // An edit by the owner names its file and keeps the text before and after, so undo puts the file back exactly,
   // and only while nothing else changed it since; created marks a file the edit made, which undo removes.
   // VI: Thay đổi của chủ ghi tên file và giữ nội dung trước và sau, để hoàn tác trả file về đúng như cũ, và chỉ khi chưa
   // VI: có gì khác đổi nó; created đánh dấu file do lần sửa tạo ra, hoàn tác thì xoá nó.
   file?: string;
   before?: string;
   after?: string;
   created?: boolean;
   added: string[];
   removed: string[];
   undoable: boolean;
};

export type TidyAnswer =
   | { unchanged: true }
   | { unchanged: false; memory: string; topics: Record<string, string[]> };

const linesOf = (text: string) =>
   text
      .replace(/\r/g, '')
      .split('\n')
      .map((line) => line.trimEnd());
const facts = (text: string) => linesOf(text).filter((line) => DATED.test(line));

// Reads the agent's reply: "MEMORY.md unchanged", or BEGIN/END blocks for MEMORY.md and topics.
// VI: Đọc câu trả lời của agent: "MEMORY.md unchanged", hoặc các khối BEGIN/END cho MEMORY.md và chủ đề.
export function readTidyAnswer(reply: string): TidyAnswer {
   const text = reply.replace(/\r/g, '');
   const blocks = new Map<string, string>();
   const pattern = /^BEGIN (\S+)\n([\s\S]*?)\nEND \1\s*$/gm;
   for (let match = pattern.exec(text); match; match = pattern.exec(text)) blocks.set(match[1], match[2]);
   if (!blocks.has('MEMORY.md')) {
      if (/^\s*MEMORY\.md unchanged\s*$/m.test(text)) return { unchanged: true };
      throw new Error('noAnswer');
   }
   const topics: Record<string, string[]> = {};
   for (const [name, body] of blocks) {
      if (name === 'MEMORY.md') continue;
      const topic = /^memory\/(.+)\.md$/.exec(name)?.[1];
      if (!topic || !TOPIC.test(topic) || topic === 'archive') throw new Error('badTopic');
      topics[topic] = linesOf(body).filter(Boolean);
   }
   return { unchanged: false, memory: blocks.get('MEMORY.md')!, topics };
}

// The rules a new MEMORY.md must keep; the name of the first one broken is the failure.
// VI: Các luật MEMORY.md mới phải giữ; tên luật đầu tiên bị vi phạm là lỗi.
export function checkTidy(before: string, answer: Extract<TidyAnswer, { unchanged: false }>, today: string) {
   const old = linesOf(before);
   const next = linesOf(answer.memory);
   if (next.filter(Boolean).length > TIDY_MOST_LINES) return 'tooLong';
   const kept = new Set(next);
   const removed = old.filter((line) => DATED.test(line) && !kept.has(line));
   const added = next.filter((line) => DATED.test(line) && !old.includes(line));
   // Undated lines and the person's rules stay word for word. VI: Dòng không ngày và luật của người dùng giữ nguyên văn.
   if (old.some((line) => line.trim() && !DATED.test(line) && !line.startsWith('#') && !kept.has(line))) return 'notCopied';
   if (removed.some((line) => RULE.test(line))) return 'removedRule';
   if (removed.length > Math.floor(facts(before).length * TIDY_MOST_LOSS)) return 'tooManyRemoved';
   if (added.length > TIDY_MOST_ADDED) return 'tooManyAdded';
   if (added.some((line) => !line.startsWith(`- ${today} `))) return 'badDate';
   if (next.some((line) => line.trim() && !DATED.test(line) && !line.startsWith('#') && !old.includes(line))) return 'notCopied';
   const filed = Object.values(answer.topics).flat();
   if ([...added, ...filed].some(looksSecret)) return 'secret';
   return undefined;
}

// ---- Writing a bot's soul and memory files safely. VI: Ghi file linh hồn và trí nhớ của bot an toàn.
// The folder has been checked by the caller (Bots.docTarget). Every write refuses a destination that is a link, not a
// regular file, or a file with more than one hard link; writes the new text to a fresh, exclusive temporary file in the
// same folder; reads the current file again and compares it with what the caller expected right before the rename; and
// renames the temporary file over it, which replaces it atomically, so a crash leaves the old or the new file, never
// none (a temporary file left by a crash is removed on start, cleanTemps).
// shortcut: a write by another program between the last comparison and the rename is replaced; a file lock would close
// that window if it ever matters.
// VI: Thư mục đã được nơi gọi kiểm (Bots.docTarget). Mọi lần ghi từ chối đích là liên kết, không phải file thường, hay
// VI: file có hơn một hard link; ghi nội dung mới vào file tạm mới, độc quyền trong cùng thư mục; đọc lại file hiện tại và
// VI: so với điều nơi gọi mong đợi ngay trước khi đổi tên; rồi đổi tên file tạm đè lên, việc này thay thế nguyên tử, nên
// VI: có sập thì còn file cũ hoặc file mới, không bao giờ mất cả hai (file tạm do sập để lại được xoá khi khởi động, cleanTemps).
const pause = new Int32Array(new SharedArrayBuffer(4));
const TEMP = /^\.[0-9a-f-]{36}\.tmp$/;
const plainFile = (file: string) => {
   const found = lstatSync(file, { throwIfNoEntry: false });
   if (found && (found.isSymbolicLink() || !found.isFile() || found.nlink > 1)) throw new Error(`${basename(file)} is not a plain file.`);
   return found;
};
// The file's text now, or undefined when there is none. VI: Nội dung file lúc này, hoặc undefined khi không có.
const current = (file: string) => (plainFile(file) ? readFileSync(file, 'utf8') : undefined);
// Writes text over a file whose current text must be `expected` (undefined: the file must not exist yet).
// VI: Ghi đè file mà nội dung hiện tại phải là `expected` (undefined: file chưa được tồn tại).
export function safeWrite(file: string, text: string, expected: string | undefined) {
   plainFile(file);
   const temporary = join(dirname(file), `.${randomUUID()}.tmp`);
   writeFileSync(temporary, text, { flag: 'wx' });
   try {
      if (current(file) !== expected) throw new Error('conflict');
      // Windows refuses a rename for a moment while another process has the file open. VI: Windows từ chối đổi tên trong chốc lát khi tiến trình khác đang mở file.
      for (let turn = 0; ; turn += 1) {
         try {
            renameSync(temporary, file);
            break;
         } catch (cause) {
            const code = (cause as NodeJS.ErrnoException).code;
            if (turn >= 5 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw cause;
            Atomics.wait(pause, 0, 0, 25 * (turn + 1));
         }
      }
   } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
   }
}
// Removes a file whose text must be `expected`. VI: Xoá file mà nội dung phải là `expected`.
export function safeRemove(file: string, expected: string) {
   if (current(file) !== expected) throw new Error('conflict');
   unlinkSync(file);
}
// Adds lines at the end of a file, through the same checked write. VI: Thêm dòng vào cuối file, qua cùng lần ghi đã kiểm.
export function safeAppend(file: string, text: string) {
   const before = current(file);
   safeWrite(file, `${before ?? ''}${text}`, before);
}
// Removes temporary files a crash left in a folder (only plain files named as safeWrite names them).
// VI: Xoá file tạm do sập để lại trong một thư mục (chỉ file thường mang tên đúng như safeWrite đặt).
export function cleanTemps(folder: string) {
   let names: string[] = [];
   try {
      names = readdirSync(folder);
   } catch {
      return;
   }
   for (const name of names.filter((one) => TEMP.test(one))) {
      const found = lstatSync(join(folder, name), { throwIfNoEntry: false });
      if (found?.isFile() && !found.isSymbolicLink()) unlinkSync(join(folder, name));
   }
}

// A history row with lines that look like secrets hidden, and its kept texts dropped when they hold one (no undo then).
// VI: Một dòng lịch sử với các dòng giống bí mật được che, và nội dung giữ lại bị bỏ khi có bí mật (khi đó không hoàn tác).
const sanitized = (row: MemoryChange): MemoryChange => {
   const hide = (lines: string[]) => lines.map((line) => (looksSecret(line) ? HIDDEN : line));
   const leaks = [row.before, row.after].some((text) => text !== undefined && linesOf(text).some(looksSecret));
   const { before, after, ...rest } = row;
   return {
      ...rest,
      added: hide(row.added ?? []),
      removed: hide(row.removed ?? []),
      ...(leaks ? { undoable: false } : before !== undefined || after !== undefined ? { before, after } : {}),
   };
};

export class BotMemory {
   private history: MemoryChange[];

   constructor(private readonly historyFile: string) {
      // Loaded as it is, never rewritten here: rows from before lines were hidden are hidden when they are shown.
      // VI: Nạp nguyên trạng, không bao giờ ghi lại ở đây: dòng từ trước khi che được che khi hiện ra.
      try {
         const saved = JSON.parse(readFileSync(historyFile, 'utf8')) as MemoryChange[];
         this.history = Array.isArray(saved) ? saved : [];
      } catch {
         this.history = [];
      }
   }

   private keep(given: MemoryChange) {
      // A new row never carries a line that looks like a secret. VI: Dòng lịch sử mới không bao giờ mang dòng giống bí mật.
      const change = sanitized(given);
      const oldest = Date.now() - HISTORY_DAYS * 86_400_000;
      this.history = [...this.history.filter(({ at }) => at > oldest), change].slice(-HISTORY_ROWS);
      writeWhole(this.historyFile, JSON.stringify(this.history));
   }

   changes(botId: string) {
      return this.history.filter((change) => change.botId === botId).reverse().map(sanitized);
   }

   // Writes MEMORY.md, keeps what left in archive.md and the change for undo.
   // VI: Ghi MEMORY.md, giữ những gì rời đi trong archive.md và thay đổi để hoàn tác.
   private write(
      botId: string,
      home: string,
      next: string,
      by: MemoryChange['by'],
      of?: string
   ) {
      const file = join(home, 'MEMORY.md');
      const archive = join(home, 'memory', 'archive.md');
      const found = current(file);
      const before = found ?? MEMORY_HEADER;
      const old = linesOf(before);
      const lines = linesOf(next);
      const removed = old.filter((line) => line.trim() && !lines.includes(line));
      const added = lines.filter((line) => line.trim() && !old.includes(line));
      if (!removed.length && !added.length) return undefined;
      plainFile(archive);
      safeWrite(file, `${lines.join('\n').trimEnd()}\n`, found);
      if (removed.length) {
         mkdirSync(join(home, 'memory'), { recursive: true });
         const stamp = new Date().toISOString().slice(0, 10);
         safeAppend(archive, removed.map((line) => `${line}  (archived ${stamp}, ${by})`).join('\n') + '\n');
      }
      const change: MemoryChange = {
         id: randomUUID(),
         botId,
         at: Date.now(),
         by,
         of,
         added,
         removed,
         undoable: ![...added, ...removed].some(looksSecret),
      };
      this.keep(change);
      return change;
   }

   // Applies a checked tidy-up: the new MEMORY.md, and filed lines appended to their topic files.
   // VI: Áp dụng lượt dọn đã kiểm: MEMORY.md mới, và các dòng chuyển chỗ được nối vào file chủ đề.
   applyTidy(botId: string, home: string, answer: Extract<TidyAnswer, { unchanged: false }>) {
      // Every file this tidy-up will touch is checked before the first write. VI: Mọi file lượt dọn này sẽ chạm được kiểm trước lần ghi đầu tiên.
      const topics = Object.entries(answer.topics).filter(([, lines]) => lines.length);
      for (const file of ['MEMORY.md', 'memory/archive.md', ...topics.map(([topic]) => `memory/${topic}.md`)]) plainFile(join(home, file));
      for (const [topic, lines] of topics) {
         mkdirSync(join(home, 'memory'), { recursive: true });
         safeAppend(join(home, 'memory', `${topic}.md`), `${lines.join('\n')}\n`);
      }
      return this.write(botId, home, answer.memory, 'tidy-up');
   }

   // Takes one line out of MEMORY.md by its words. VI: Bỏ một dòng khỏi MEMORY.md theo nội dung.
   forget(botId: string, home: string, fact: string) {
      const before = current(join(home, 'MEMORY.md')) ?? MEMORY_HEADER;
      const wanted = fact.trim().toLowerCase();
      const lines = linesOf(before);
      const match = lines.filter((line) => DATED.test(line) && line.toLowerCase().includes(wanted));
      if (!wanted || match.length !== 1) {
         throw new Error(match.length ? 'More than one line matches; give more of its words.' : 'No line in MEMORY.md matches.');
      }
      return this.write(botId, home, lines.filter((line) => line !== match[0]).join('\n'), 'forget');
   }

   // The owner's own edit of SOUL.md, MEMORY.md or a memory/<topic>.md, which the caller has checked: the whole new
   // text, kept with the old one for undo unless either looks like a secret; lines leaving MEMORY.md go to archive.md.
   // VI: Chủ tự sửa SOUL.md, MEMORY.md hay memory/<chủ đề>.md, nơi gọi đã kiểm: toàn bộ nội dung mới, giữ cùng nội dung cũ
   // VI: để hoàn tác trừ khi một trong hai giống bí mật; dòng rời MEMORY.md vào archive.md.
   // The write happens only if the file on disk still has the version the editor read (compare and write with nothing
   // in between); otherwise a conflict, and the bot's text stays. VI: Chỉ ghi nếu file trên đĩa vẫn có phiên bản trình sửa đã
   // VI: đọc (so và ghi liền nhau); nếu không thì xung đột, và nội dung của bot được giữ nguyên.
   edit(botId: string, home: string, file: string, text: string, expected: string) {
      const full = join(home, file);
      const archive = join(home, 'memory', 'archive.md');
      const found = current(full);
      const existed = found !== undefined;
      const before = found ?? '';
      if (versionOf(before) !== expected) throw new Error('conflict');
      const after = normalDoc(text);
      if (after === before) return undefined;
      const old = linesOf(before);
      const lines = linesOf(after);
      const removed = old.filter((line) => line.trim() && !lines.includes(line));
      const added = lines.filter((line) => line.trim() && !old.includes(line));
      plainFile(archive);
      mkdirSync(join(home, 'memory'), { recursive: true });
      safeWrite(full, after, found);
      if (file === 'MEMORY.md' && removed.length) {
         const stamp = new Date().toISOString().slice(0, 10);
         safeAppend(archive, removed.map((line) => `${line}  (archived ${stamp}, owner)`).join('\n') + '\n');
      }
      const undoable = ![...linesOf(before), ...lines].some(looksSecret);
      const change: MemoryChange = {
         id: randomUUID(),
         botId,
         at: Date.now(),
         by: 'owner',
         file,
         ...(undoable ? { before, after } : {}),
         ...(existed ? {} : { created: true }),
         added,
         removed,
         undoable,
      };
      this.keep(change);
      return change;
   }

   // Puts back what a change removed and takes out what it added. VI: Trả lại những gì thay đổi đã bỏ và bỏ những gì nó thêm.
   undo(botId: string, home: string, changeId: string) {
      const change = this.history.find((one) => one.id === changeId && one.botId === botId);
      if (!change?.undoable) throw new Error('This change cannot be undone.');
      if (this.history.some((one) => one.of === changeId)) throw new Error('This change was already undone.');
      if (change.file && change.before !== undefined) {
         // An owner's edit goes back whole, only if the file is still as that edit left it.
         // VI: Thay đổi của chủ quay lại nguyên vẹn, chỉ khi file vẫn như thay đổi đó để lại.
         const full = join(home, change.file);
         if (current(full) !== change.after) throw new Error(`${change.file} changed after this edit; undo the later change first.`);
         try {
            if (change.created) safeRemove(full, change.after!);
            else safeWrite(full, change.before, change.after);
         } catch (cause) {
            if ((cause as Error).message !== 'conflict') throw cause;
            throw new Error(`${change.file} changed after this edit; undo the later change first.`);
         }
         const back: MemoryChange = {
            id: randomUUID(),
            botId,
            at: Date.now(),
            by: 'undo',
            of: changeId,
            file: change.file,
            added: change.removed,
            removed: change.added,
            undoable: false,
         };
         this.keep(back);
         return back;
      }
      const lines = linesOf(current(join(home, 'MEMORY.md')) ?? MEMORY_HEADER).filter(
         (line) => !change.added.includes(line)
      );
      const at = lines.findIndex((line) => DATED.test(line));
      lines.splice(at < 0 ? lines.length : at, 0, ...change.removed);
      return this.write(botId, home, lines.join('\n'), 'undo', changeId);
   }
}
