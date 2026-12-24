// A bot's memory, after Orca's bot memory (src/main/bots/bot-memory-*.ts, shared/bots/bot-memory-history.ts):
// MEMORY.md is one dated line per fact, details live in memory/<topic>.md, and what leaves MEMORY.md is
// kept in memory/archive.md. The nightly tidy-up asks the agent, with no tools, for a new MEMORY.md; this
// file checks that answer against fixed limits before writing anything, and keeps every change so the
// person can undo it.
// VI: Trí nhớ của bot, theo bộ nhớ bot của Orca: MEMORY.md mỗi dòng một sự thật có ngày, chi tiết nằm ở
// VI: memory/<chủ đề>.md, và những gì rời MEMORY.md được giữ ở memory/archive.md. Lượt dọn hằng đêm nhờ agent,
// VI: không có tool, viết MEMORY.md mới; file này kiểm câu trả lời theo các giới hạn cố định trước khi ghi gì,
// VI: và giữ mọi thay đổi để người dùng hoàn tác được.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readBotFile, realHome, replaceBotFile, type BotFile } from './bot-files';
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
export const HIDDEN = '[hidden: looks like a secret]';
const hide = (lines: string[]) => lines.map((line) => (looksSecret(line) ? HIDDEN : line));
const hidden = (change: MemoryChange): MemoryChange => ({ ...change, added: hide(change.added), removed: hide(change.removed) });

// Adds the lines the file does not have yet, so a tidy-up done again files nothing twice.
// VI: Thêm những dòng file chưa có, để lượt dọn làm lại không cất gì hai lần.
function append(home: string, topic: string, lines: string[]) {
   const name = `memory/${topic}.md`;
   const { text, version } = readBotFile(home, name);
   const had = new Set(linesOf(text));
   const fresh = lines.filter((line) => !had.has(line));
   if (fresh.length) replaceBotFile(home, name, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${fresh.join('\n')}\n`, version);
}
// MEMORY.md as it is now, or a new one's header. VI: MEMORY.md hiện giờ, hoặc phần đầu của file mới.
function memoryOf(home: string): BotFile {
   const now = readBotFile(home, 'MEMORY.md');
   return { text: now.text || MEMORY_HEADER, version: now.version };
}

export type MemoryChange = {
   id: string;
   botId: string;
   at: number;
   by: 'tidy-up' | 'undo' | 'forget' | 'owner';
   of?: string;
   added: string[];
   removed: string[];
   undoable: boolean;
   // The owner's own edit: the file and how many lines, never the words, so a secret taken out is gone (DTD-1803).
   // VI: Bản sửa của chủ bot: file nào và bao nhiêu dòng, không bao giờ lưu chữ, để bí mật đã bỏ là mất hẳn (DTD-1803).
   edit?: { file: string; added: number; removed: number };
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

export class BotMemory {
   private history: MemoryChange[];

   constructor(private readonly historyFile: string) {
      try {
         // Older versions kept secrets here; the next change writes the file without them.
         // VI: Bản cũ từng giữ bí mật ở đây; thay đổi kế tiếp ghi lại file không còn chúng.
         this.history = (JSON.parse(readFileSync(historyFile, 'utf8')) as MemoryChange[]).map(hidden);
      } catch {
         this.history = [];
      }
   }

   private keep(change: MemoryChange) {
      const oldest = Date.now() - HISTORY_DAYS * 86_400_000;
      this.history = [...this.history.filter(({ at }) => at > oldest), change].slice(-HISTORY_ROWS);
      writeWhole(this.historyFile, JSON.stringify(this.history));
   }

   changes(botId: string) {
      return this.history.filter((change) => change.botId === botId).reverse();
   }

   // The owner saved a file: its new version. Nothing that left goes to archive.md.
   // VI: Chủ bot đã lưu một file: phiên bản mới của nó. Không gì bị bỏ được đưa vào archive.md.
   edit(botId: string, home: string, file: string, text: string, expected: string) {
      const before = readBotFile(home, file);
      replaceBotFile(home, file, text, expected);
      const old = linesOf(before.text);
      const lines = linesOf(text);
      const count = (some: string[], others: string[]) => some.filter((line) => line && !others.includes(line)).length;
      if (before.text !== text) {
         this.keep({
            id: randomUUID(),
            botId,
            at: Date.now(),
            by: 'owner',
            added: [],
            removed: [],
            undoable: false,
            edit: { file, added: count(lines, old), removed: count(old, lines) },
         });
      }
      return readBotFile(home, file).version;
   }

   // Writes MEMORY.md over the version `now` says, keeps the change for undo and what left in archive.md.
   // VI: Ghi MEMORY.md đè lên phiên bản `now`, giữ thay đổi để hoàn tác và những gì rời đi trong archive.md.
   private write(
      botId: string,
      home: string,
      now: BotFile,
      next: string,
      by: MemoryChange['by'],
      of?: string
   ) {
      const old = linesOf(now.text);
      const lines = linesOf(next);
      const removed = old.filter((line) => line.trim() && !lines.includes(line));
      const added = lines.filter((line) => line.trim() && !old.includes(line));
      if (!removed.length && !added.length) return undefined;
      replaceBotFile(home, 'MEMORY.md', `${lines.join('\n').trimEnd()}\n`, now.version);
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
      this.keep(hidden(change));
      if (removed.length) {
         const stamp = new Date().toISOString().slice(0, 10);
         append(home, 'archive', hide(removed).map((line) => `${line}  (archived ${stamp}, ${by})`));
      }
      return change;
   }

   // Applies a checked tidy-up: the new MEMORY.md, and filed lines appended to their topic files.
   // VI: Áp dụng lượt dọn đã kiểm: MEMORY.md mới, và các dòng chuyển chỗ được nối vào file chủ đề.
   applyTidy(botId: string, home: string, answer: Extract<TidyAnswer, { unchanged: false }>) {
      realHome(home);
      const now = memoryOf(home);
      for (const [topic, lines] of Object.entries(answer.topics)) append(home, topic, lines);
      return this.write(botId, home, now, answer.memory, 'tidy-up');
   }

   // Takes one line out of MEMORY.md by its words. VI: Bỏ một dòng khỏi MEMORY.md theo nội dung.
   forget(botId: string, home: string, fact: string) {
      const now = memoryOf(home);
      const wanted = fact.trim().toLowerCase();
      const lines = linesOf(now.text);
      const match = lines.filter((line) => DATED.test(line) && line.toLowerCase().includes(wanted));
      if (!wanted || match.length !== 1) {
         throw new Error(match.length ? 'More than one line matches; give more of its words.' : 'No line in MEMORY.md matches.');
      }
      return this.write(botId, home, now, lines.filter((line) => line !== match[0]).join('\n'), 'forget');
   }

   // Puts back what a change removed and takes out what it added. VI: Trả lại những gì thay đổi đã bỏ và bỏ những gì nó thêm.
   undo(botId: string, home: string, changeId: string) {
      const change = this.history.find((one) => one.id === changeId && one.botId === botId);
      if (!change?.undoable) throw new Error('This change cannot be undone.');
      if (this.history.some((one) => one.of === changeId)) throw new Error('This change was already undone.');
      const now = memoryOf(home);
      const lines = linesOf(now.text).filter(
         (line) => !change.added.includes(line)
      );
      const at = lines.findIndex((line) => DATED.test(line));
      lines.splice(at < 0 ? lines.length : at, 0, ...change.removed);
      return this.write(botId, home, now, lines.join('\n'), 'undo', changeId);
   }
}
