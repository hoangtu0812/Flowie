// The person's notes (memory.ts) for the agents Flowie opens in a terminal tile (DTD-2472), where there is no chat to put them in: Claude Code
// gets them as what its SessionStart hook prints, OpenCode as a file that an environment variable names. The words are never on a command line,
// in the project, in the person's settings or in a log, and nothing here writes to a book. Whatever goes wrong, the agent opens without them.
// VI: Sổ nhớ của người dùng (memory.ts) cho agent mà Flowie mở trong ô terminal (DTD-2472), nơi không có chat để đưa vào: Claude Code nhận qua những gì
// VI: hook SessionStart in ra, OpenCode nhận qua một file mà biến môi trường chỉ tới. Chữ không bao giờ nằm trên dòng lệnh, trong dự án, trong cài đặt của
// VI: người dùng hay trong log, và ở đây không ghi gì vào sổ. Có lỗi gì thì agent vẫn mở, chỉ là không có sổ.
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
import { DROPPED, markOf, type Memory } from './memory';
import { writeWhole } from './whole-file';

const SESSIONS = 500;
// A hook that asked longer ago than this may have given up waiting (cli.ts waits 3 s). VI: Hook đã hỏi lâu hơn mức này có thể đã thôi chờ (cli.ts chờ 3 giây).
const LATE_MS = 2000;
const UNSURE = '?';

export class TerminalNotes {
   private readonly given: string;
   // Which version of the notes each Claude Code session was given, the newest last. VI: Mỗi phiên Claude Code đã được đưa bản nào của sổ, mới nhất ở cuối.
   private marks = new Map<string, string>();
   // OpenCode's files and the project of each. VI: Các file của OpenCode và dự án của từng file.
   private readonly files = new Map<string, string | undefined>();

   // `bookOf` says whose notes a place has (daemon.ts). VI: `bookOf` cho biết một nơi dùng sổ nào (daemon.ts).
   constructor(
      private readonly memory: Memory,
      private readonly folder: string,
      private readonly bookOf: (place: string) => string | undefined
   ) {
      this.given = join(folder, 'given.json');
      this.safely(() => {
         mkdirSync(folder, { recursive: true, mode: 0o700 });
         // No terminal outlives its daemon, so the copies of the one before are of no use. VI: Không terminal nào sống lâu hơn daemon của nó, nên các bản chép của daemon trước không còn dùng.
         for (const name of readdirSync(folder)) if (name !== 'given.json') rmSync(join(folder, name), { force: true });
      });
      try {
         this.marks = new Map(JSON.parse(readFileSync(this.given, 'utf8')) as [string, string][]);
      } catch {
         // None yet, or unreadable: every session is then given the notes. VI: Chưa có, hoặc không đọc được: khi đó phiên nào cũng được đưa sổ.
      }
   }

   // What the hook of a Claude Code opened at `place` prints. Only a session that starts is given anything, and one that is resumed only when the
   // notes are not those it has. After compacting it gets them again, as the summary may have left them out.
   // VI: Những gì hook của Claude Code mở ở `place` in ra. Chỉ phiên đang bắt đầu mới được đưa, và phiên mở lại thì chỉ khi sổ khác bản nó đang có. Sau khi nén
   // VI: ngữ cảnh thì được đưa lại, vì bản tóm tắt có thể đã bỏ sót.
   claude(place: string, payload: Record<string, unknown>, askedAt: unknown): string {
      if (payload.hook_event_name !== 'SessionStart') return '';
      return this.safely(() => {
         const session = String(payload.session_id ?? '');
         const words = this.memory.words(this.bookOf(place));
         const had = this.marks.get(session);
         if (!words && !had) return '';
         if (payload.source === 'resume' && had === markOf(words)) return '';
         const onTime = Date.now() - Number(askedAt) < LATE_MS;
         if (session) this.keep(session, onTime ? markOf(words) : UNSURE);
         return words || DROPPED;
      }) ?? '';
   }

   private keep(session: string, mark: string) {
      this.marks.delete(session);
      if (mark) this.marks.set(session, mark);
      this.marks = new Map([...this.marks].slice(-SESSIONS));
      this.safely(() => writeWhole(this.given, JSON.stringify([...this.marks]), { mode: 0o600 }));
   }

   // The variables of a terminal opened for OpenCode: OpenCode adds the file to the instructions it has, and reads it again each turn. A person who set
   // the variable keeps theirs, as there can be only one.
   // VI: Biến của terminal mở cho OpenCode: OpenCode thêm file này vào các chỉ dẫn nó đã có, và đọc lại ở mỗi lượt. Người dùng đã tự đặt biến này thì giữ nguyên
   // VI: của họ, vì chỉ có được một giá trị.
   openCode(place: string): Record<string, string> {
      if (process.env.OPENCODE_CONFIG_CONTENT !== undefined) return {};
      return this.safely((): Record<string, string> => {
         const project = this.bookOf(place);
         const words = this.memory.words(project);
         if (!words) return {};
         const file = join(this.folder, `${markOf(project ?? 'every project')}.md`);
         writeWhole(file, words, { mode: 0o600 });
         this.files.set(file, project);
         return { OPENCODE_CONFIG_CONTENT: JSON.stringify({ instructions: [file.split(sep).join('/')] }) };
      }) ?? {};
   }

   // A book was changed in the app, so what was removed from it must not stay in a copy. VI: Sổ vừa được đổi trong app, nên điều đã xoá khỏi sổ không được còn trong bản chép.
   changed() {
      for (const [file, project] of this.files) this.safely(() => writeWhole(file, this.memory.words(project), { mode: 0o600 }));
   }

   private safely<T>(act: () => T): T | undefined {
      try {
         return act();
      } catch (cause) {
         console.error(`[daemon] notes for a terminal: ${(cause as NodeJS.ErrnoException).code ?? 'refused'}`);
         return undefined;
      }
   }
}
