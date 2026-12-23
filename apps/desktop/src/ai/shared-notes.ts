// Notes every bot of this computer shares (DTD-1816), beside the bots in ~/.flowie/shared-notes: owner.md (what the
// owner likes; only the owner writes it, in any editor), lessons/<name>.md and errors/<name>.md, and INDEX.md, which
// Flowie writes from them. `flowie notes add` is the one way a bot writes here: checked names, limits, no secrets.
// VI: Ghi chú mọi bot trên máy này dùng chung (DTD-1816), cạnh các bot trong ~/.flowie/shared-notes: owner.md (chủ thích
// VI: gì; chỉ chủ viết, bằng trình soạn thảo bất kỳ), lessons/<tên>.md và errors/<tên>.md, và INDEX.md do Flowie viết từ
// VI: chúng. `flowie notes add` là cách duy nhất bot ghi vào đây: tên được kiểm, có giới hạn, không có bí mật.
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { looksSecret } from './bot-memory';
import { Problem } from './git';
import { writeWhole } from './whole-file';

const KINDS = ['lessons', 'errors'];
export type SharedNote = { topic: string; title: string; day?: string; by?: string };
const TOPIC = /^(lessons|errors)\/[a-z0-9]+(-[a-z0-9]+)*$/;
const MOST_NAME = 60;
const MOST_TITLE = 120;
const MOST_FILE = 32_000;
const MOST_TOPICS = 200;
export const NOTES_PER_TURN = 2;
const HIDDEN = '[hidden: looks like a secret]';

const hideSecrets = (text: string) =>
   text
      .split(/\r?\n/)
      .map((line) => (looksSecret(line) ? HIDDEN : line))
      .join('\n');

export class SharedNotes {
   // Which turn of a chat wrote how many notes. VI: Lượt nào của chat đã ghi bao nhiêu ghi chú.
   private readonly written = new Map<string, { turn?: number; count: number }>();

   constructor(readonly root: string) {}

   // A plain file of the folder; a link is not followed. VI: File thường của thư mục; không đi theo liên kết.
   private text(topic: string) {
      const file = join(this.root, `${topic}.md`);
      const stat = lstatSync(file, { throwIfNoEntry: false });
      return stat?.isFile() && stat.size <= 4 * MOST_FILE ? readFileSync(file, 'utf8') : undefined;
   }

   private topics() {
      return KINDS.flatMap((kind) => {
         try {
            return readdirSync(join(this.root, kind))
               .filter((name) => name.endsWith('.md'))
               .map((name) => `${kind}/${name.slice(0, -3)}`)
               .filter((topic) => TOPIC.test(topic))
               .sort();
         } catch {
            return [];
         }
      });
   }

   // One line per topic, its title and last change; INDEX.md is brought up to date with it. Empty when there are no notes.
   // VI: Mỗi chủ đề một dòng, gồm tiêu đề và lần đổi cuối; INDEX.md được cập nhật theo. Rỗng khi chưa có ghi chú.
   index() {
      const lines = this.topics().flatMap((topic) => {
         const text = this.text(topic);
         if (text === undefined) return [];
         const title = text.split(/\r?\n/).find((line) => line.trim())?.replace(/^#+\s*/, '').trim().slice(0, MOST_TITLE) ?? '';
         const last = [...text.matchAll(/^## (\d{4}-\d{2}-\d{2}) /gm)].at(-1)?.[1];
         return [`- ${topic}: ${title}${last ? ` (${last})` : ''}`];
      });
      if (this.text('owner')?.trim()) lines.unshift('- owner: what the owner likes and asks for');
      if (!lines.length) return '';
      const index = hideSecrets(lines.join('\n'));
      const whole = `# Shared notes\n\nWritten by Flowie from the files here; edit those, not this one.\n\n${index}\n`;
      if (this.text('INDEX') !== whole) writeWhole(join(this.root, 'INDEX.md'), whole);
      return index;
   }

   // The topics for Settings › Bots: title, who wrote last and when. VI: Các chủ đề cho Settings › Bot: tiêu đề, ai ghi lần cuối và khi nào.
   list(): SharedNote[] {
      return this.topics().flatMap((topic) => {
         const text = this.text(topic);
         if (text === undefined) return [];
         const title = text.split(/\r?\n/).find((line) => line.trim())?.replace(/^#+\s*/, '').trim().slice(0, MOST_TITLE) || topic;
         const last = [...text.matchAll(/^## (\d{4}-\d{2}-\d{2}) (.*)$/gm)].at(-1);
         return [{ topic, title: hideSecrets(title), day: last?.[1], by: last?.[2].trim() }];
      });
   }

   // Deletes one topic, at the owner's word only. VI: Xóa một chủ đề, chỉ theo lời của chủ.
   remove(topic: string) {
      if (!TOPIC.test(topic) || this.text(topic) === undefined) throw new Problem('Không có ghi chú này.', 'There is no such note.');
      unlinkSync(join(this.root, `${topic}.md`));
      if (!this.index()) rmSync(join(this.root, 'INDEX.md'), { force: true });
   }

   // The owner's own file, made empty when it is not there. VI: File của chính chủ, tạo rỗng khi chưa có.
   ownerFile() {
      mkdirSync(this.root, { recursive: true });
      const file = join(this.root, 'owner.md');
      try {
         writeFileSync(file, '', { flag: 'wx' });
      } catch {
         // It is there. VI: Đã có.
      }
      return file;
   }

   read(topic: string) {
      const text = topic === 'owner' || TOPIC.test(topic) ? this.text(topic) : undefined;
      if (text === undefined) throw new Problem('Không có ghi chú này.', 'There is no such note; see `flowie notes index`.');
      return hideSecrets(text);
   }

   // Adds one dated entry to a topic, making the topic when it is new. VI: Thêm một mục có ngày vào chủ đề, tạo chủ đề khi chưa có.
   add(topic: string, note: string, by: { name: string; chatId: string; turn?: number }) {
      if (!TOPIC.test(topic) || topic.length > MOST_NAME) {
         throw new Problem(
            'Chủ đề có dạng lessons/<tên> hoặc errors/<tên>, tên gồm a-z, 0-9 và "-". owner.md do chủ bot tự viết.',
            `A topic is lessons/<name> or errors/<name>, at most ${MOST_NAME} characters, the name in a-z, 0-9 and "-". owner.md is written by the owner only.`
         );
      }
      const secret = note.split(/\r?\n/).findIndex(looksSecret);
      if (secret >= 0) {
         throw new Problem(`Dòng ${secret + 1} giống bí mật, không ghi gì.`, `Line ${secret + 1} looks like a secret; nothing was written.`);
      }
      const before = this.written.get(by.chatId);
      const count = before && before.turn === by.turn ? before.count : 0;
      if (count >= NOTES_PER_TURN) {
         throw new Problem('Mỗi lượt chỉ ghi được 2 ghi chú.', `A turn may add ${NOTES_PER_TURN} notes; keep what other bots will need most.`);
      }
      const old = this.text(topic);
      if (old === undefined && lstatSync(join(this.root, `${topic}.md`), { throwIfNoEntry: false })) {
         throw new Problem('Không ghi được vào chủ đề này.', 'This topic cannot be written; tell your owner.');
      }
      if (old === undefined && this.topics().length >= MOST_TOPICS) {
         throw new Problem('Đã đủ 200 chủ đề.', `There are already ${MOST_TOPICS} topics; add to one of them.`);
      }
      const day = new Date().toLocaleDateString('sv');
      const title = note.split(/\r?\n/).find((line) => line.trim())!.replace(/^#+\s*/, '').trim().slice(0, MOST_TITLE);
      const next = `${(old ?? `# ${title}`).trimEnd()}\n\n## ${day} ${by.name}\n\n${note}\n`;
      if (Buffer.byteLength(next) > MOST_FILE) {
         throw new Problem('Chủ đề này đã đầy.', 'This topic is full; use another name.');
      }
      for (const kind of KINDS) mkdirSync(join(this.root, kind), { recursive: true });
      this.ownerFile();
      writeWhole(join(this.root, `${topic}.md`), next);
      this.written.set(by.chatId, { turn: by.turn, count: count + 1 });
      this.index();
      return topic;
   }
}
