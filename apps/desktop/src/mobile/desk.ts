// What a phone's first screen shows of this computer beyond its open tabs (DTD-2120): the last lines of a terminal, which folders
// are gone, and the agent sessions of this computer with how each can go on.
// VI: Những gì màn đầu tiên của điện thoại hiện về máy này ngoài các tab đang mở (DTD-2120): các dòng cuối của terminal, thư mục nào đã
// VI: mất, và các phiên agent của máy cùng cách làm tiếp từng phiên.
import { stat } from 'node:fs/promises';
import { basename, parse, resolve } from 'node:path';
import { desksOfRepos } from '../ai-ui/project-desks';
import type { HistorySession } from '../ai/session-history';
import { DESK, type ChatRecord, type Repo, type WorkspaceSession } from '../ai/types';
import { isAsleep } from '../ai/wsl-program';
import { plain as folded } from './phone';
import type { OverviewWorktree, PhoneProject, PhoneSaid, PhoneSession } from './protocol';

const MOST_READ = 20_000;
const WIDE = 200;
const TOKEN = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[([0-9;?<>=]*)[ -/]*([@-~])|\x1b[()*+#%].|\x1b.|[\r\n\b\t]|[^\x1b\r\n\b\t]+/g;

// The last lines with words on a terminal's screen, from what it printed: enough of a terminal to follow lines written over (a
// progress bar) and a cursor that moves, without colours. A program that took the whole screen, such as an editor, gives none.
// VI: Các dòng có chữ cuối cùng trên màn hình terminal, lấy từ những gì nó đã in: đủ để theo các dòng bị ghi đè (thanh tiến độ) và con
// VI: trỏ di chuyển, không kèm màu. Chương trình chiếm cả màn hình, như trình soạn thảo, thì không trả dòng nào.
export function lastLines(printed: string, rows = 24, most = 5): string[] {
   if (Math.max(printed.lastIndexOf('\x1b[?1049h'), printed.lastIndexOf('\x1b[?47h')) > Math.max(printed.lastIndexOf('\x1b[?1049l'), printed.lastIndexOf('\x1b[?47l'))) return [];
   const lines: string[] = [];
   let [row, column, top] = [0, 0, 0];
   const go = (to: number) => {
      row = Math.max(top, to);
      top = Math.max(top, row - rows + 1);
   };
   for (const [token, args = '', final] of printed.slice(-MOST_READ).matchAll(TOKEN)) {
      const [first = 0, second = 0] = args.split(';').map((one) => Number(one) || 0);
      const line = lines[row] ?? '';
      if (token === '\n') go(row + 1);
      else if (token === '\r') column = 0;
      else if (token === '\b') column = Math.max(0, column - 1);
      else if (token === '\t') column += 8 - (column % 8);
      else if (!token.startsWith('\x1b')) {
         lines[row] = line.padEnd(column).slice(0, column) + token + line.slice(column + token.length);
         column += token.length;
      } else if (final === 'A') go(row - (first || 1));
      else if (final === 'B') go(row + (first || 1));
      else if (final === 'C') column += first || 1;
      else if (final === 'D') column = Math.max(0, column - (first || 1));
      else if (final === 'G') column = Math.max(0, first - 1);
      else if (final === 'H' || final === 'f') {
         go(top + Math.max(0, first - 1));
         column = Math.max(0, second - 1);
      } else if (final === 'K') lines[row] = first === 1 ? ' '.repeat(column) + line.slice(column) : first === 2 ? '' : line.slice(0, column);
      else if (final === 'J') {
         if (first) lines.length = top;
         else {
            lines.length = Math.min(lines.length, row + 1);
            if (lines.length > row) lines[row] = line.slice(0, column);
         }
      }
   }
   // Read from the end, as the rows between may be missing. VI: Đọc từ cuối, vì các hàng ở giữa có thể không có.
   const found: string[] = [];
   for (let at = lines.length - 1; at >= 0 && found.length < most; at--) {
      const words = (lines[at] ?? '').replace(/[\x00-\x1f\x7f]/g, '').trimEnd();
      if (words) found.unshift(words.slice(0, WIDE));
   }
   return found;
}

// Which folders are no longer there, asked of the disk at most every half minute. A phone's home waits half a second for it at most, and a
// slower disk answers in the background. One whose drive is away as a whole is not gone, and one that comes back is found again.
// VI: Thư mục nào không còn, hỏi đĩa nhiều nhất nửa phút một lần. Trang chính của điện thoại chờ việc đó nhiều nhất nửa giây, ổ đĩa chậm hơn thì
// VI: trả lời ở nền. Thư mục mà cả ổ đĩa đang vắng thì không tính là đã mất, và thư mục trở lại thì được thấy lại.
const FRESH = 30_000;
const WAIT = 500;
export class GoneFolders {
   private readonly known = new Map<string, { gone: boolean; at: number }>();

   constructor(
      private readonly changed: () => void,
      // One inside a Linux that is off is taken to be there: a look at it would start that Linux. VI: Thư mục trong bản Linux đang tắt được coi là còn: nhìn vào nó sẽ làm Linux đó bật lên.
      private readonly there = async (path: string) => (await isAsleep(path)) || stat(path).then(() => true, (cause: NodeJS.ErrnoException) => cause.code !== 'ENOENT' && cause.code !== 'ENOTDIR')
   ) {}

   has(path: string) {
      return this.known.get(path)?.gone ?? false;
   }

   // A folder just made again is not gone, whatever the last look said. VI: Thư mục vừa được tạo lại thì không còn là đã mất, dù lần xem trước nói gì.
   back(path: string) {
      this.known.delete(path);
   }

   look(paths: string[]) {
      return Promise.race([this.ask(paths), new Promise<void>((done) => setTimeout(done, WAIT))]);
   }

   private async ask(paths: string[]) {
      const now = Date.now();
      const due = [...new Set(paths)].filter((path) => now - (this.known.get(path)?.at ?? 0) > FRESH);
      let changed = false;
      for (const path of due) this.known.set(path, { gone: this.has(path), at: now });
      await Promise.all(
         due.map(async (path) => {
            const gone = !(await this.there(path)) && (await this.there(parse(resolve(path)).root));
            changed ||= gone !== this.has(path);
            this.known.set(path, { gone, at: now });
         })
      );
      if (changed) this.changed();
   }
}

// ---- Projects. VI: Dự án.

type Desks = NonNullable<WorkspaceSession['desks']>;

// The tiles and the tile in front of a worktree, for a phone that shows a desk for each: those of its own tabs at the desk of its project.
// `desks` of a window from before that has a desk for each worktree; one of now names each worktree too, with nothing in it.
// VI: Các ô và ô ở trước của một worktree, cho điện thoại hiện mỗi worktree một bàn: lấy phần của các tab thuộc nó ở bàn của dự án. `desks` do cửa
// VI: sổ bản trước ghi thì mỗi worktree có một bàn; cửa sổ bản này cũng nêu từng worktree, nhưng để trống.
export function tilesOf(desks: Desks | undefined, desk: string, worktreeId: string, tabs: { id: string }[]): Pick<OverviewWorktree, 'tiles' | 'front'> {
   const shown = desks?.[worktreeId]?.tiles.length ? desks[worktreeId] : desks?.[desk];
   const own = (id: string) => tabs.some((tab) => tab.id === id);
   return { tiles: shown?.tiles.filter(own), front: shown && own(shown.front) ? shown.front : undefined };
}

// The desks as this computer has them (`HomeView.projects`): the shared one, then one for each project. Only tabs the phone is told of are named.
// VI: Các bàn đúng như trên máy tính (`HomeView.projects`): Bàn chung, rồi mỗi dự án một bàn. Chỉ nêu những tab mà điện thoại được biết.
export function phoneProjects(repos: Pick<Repo, 'id' | 'path' | 'project' | 'displayName'>[], desks: Desks | undefined, worktrees: OverviewWorktree[]): PhoneProject[] {
   const deskOf = desksOfRepos(repos);
   const known = new Set(worktrees.flatMap(({ tabs }) => tabs.map(({ id }) => id)));
   const at = (id: string) => (id === DESK ? DESK : deskOf[id.split('::')[0]!]);
   return [DESK, ...new Set(Object.values(deskOf))].map((id) => {
      const lead = repos.find((repo) => id === `${repo.id}::${repo.path}`);
      const own = repos.filter((repo) => deskOf[repo.id] === id).toSorted((one, other) => Number(other === lead) - Number(one === lead));
      const { tiles = [], front, tabs = worktrees.filter((one) => at(one.id) === id).flatMap((one) => one.tabs.map((tab) => tab.id)) } = desks?.[id] ?? {};
      return {
         id,
         name: lead?.displayName ?? 'Desk',
         repos: own.map((repo) => ({ id: repo.id, name: repo.displayName, main: `${repo.id}::${repo.path}` })),
         tabs: tabs.filter((tab) => known.has(tab)),
         tiles: tiles.filter((tab) => known.has(tab)),
         ...(front && known.has(front) && { front }),
      };
   });
}

// ---- Agent sessions. VI: Phiên agent.

export type Places = {
   // The worktrees Flowie knows, and the folder where chats of versions before 0.42.0 worked (old-bots.ts). VI: Các worktree mà Flowie biết, và thư mục nơi các chat của bản trước 0.42.0 từng làm việc (old-bots.ts).
   worktrees: { id: string; path: string; name: string }[];
   oldRoot: string;
   // What is open in Flowie now, and the chats it saved, both by the agent's session id. VI: Những gì đang mở trong Flowie, và các chat đã lưu, đều theo id phiên của agent.
   open: Map<string, NonNullable<PhoneSession['open']>>;
   chats: Map<string, { chatId: string; worktreeId: string; at: number }>;
};

// Written this lately by something else than Flowie's own chat, a session is probably still open in a terminal somewhere. No agent says so itself, so it is a guess, and the phone
// words it as one. VI: Vừa được ghi trong khoảng này, không phải bởi chat của chính Flowie, thì phiên có lẽ vẫn đang mở trong một terminal nào đó. Không agent nào tự báo, nên đây là
// VI: phỏng đoán, và điện thoại cũng nói như vậy.
const LIVE = 5 * 60_000;

const plain = (path: string) => {
   const whole = path.replaceAll('\\', '/').replace(/\/+$/, '');
   return /^[a-z]:/i.test(whole) || process.platform === 'win32' ? whole.toLowerCase() : whole;
};

// How a session goes on, and where:
// - `same`: the session itself, in the chat Flowie has of it or in a new one. Claude Code finds a session only from the very folder it ran in.
// - `copy`: it may still be open elsewhere, so the chat gets a copy of it; two writers of one session would each miss what the other adds.
// - `new`: a new chat that is given what was said, for any other folder and for a Codex session that may still be open.
// VI: Phiên được làm tiếp thế nào, và ở đâu:
// VI: - `same`: chính phiên đó, trong chat Flowie đang có của nó hoặc chat mới. Claude Code chỉ tìm được phiên từ đúng thư mục nó đã chạy.
// VI: - `copy`: phiên có thể vẫn đang mở ở nơi khác, nên chat nhận một bản sao; hai bên cùng ghi một phiên thì không bên nào thấy phần bên kia thêm.
// VI: - `new`: chat mới nhận nội dung đã nói, cho mọi thư mục khác và cho phiên Codex có thể vẫn đang mở.
export function continueOf({ agent, sessionId, cwd = '', updatedAt }: HistorySession, places: Places, now = Date.now()) {
   const folder = plain(cwd);
   const exact = places.worktrees.find(({ path }) => plain(path) === folder);
   const around = exact ?? places.worktrees.filter(({ path }) => folder.startsWith(`${plain(path)}/`)).sort((one, other) => other.path.length - one.path.length)[0];
   const chat = places.chats.get(sessionId);
   const kept = chat && (chat.worktreeId === DESK || places.worktrees.some(({ id }) => id === chat.worktreeId)) ? chat : undefined;
   const isOld = !around && folder.startsWith(`${plain(places.oldRoot)}/`);
   const live = now - updatedAt < LIVE && !(chat && chat.at > updatedAt - 10_000);
   const how: PhoneSession['how'] = kept && !live ? 'same' : exact ? (!live ? 'same' : agent === 'claude' ? 'copy' : 'new') : 'new';
   return {
      how,
      live,
      place: kept && how === 'same' ? kept.worktreeId : (around?.id ?? DESK),
      chatId: kept && how === 'same' ? kept.chatId : undefined,
      name: around?.name ?? (chat?.worktreeId === DESK && !isOld ? '' : basename(cwd.replaceAll('\\', '/'))),
      from: (chat || isOld ? 'flowie' : 'outside') as PhoneSession['from'],
      known: !!(around || chat || isOld),
   };
}

const MOST_SENT = 200;

// The sessions as a phone lists them, without any path: a folder Flowie does not know goes by its last name only, and `known` tells it
// apart. A search finds words with or without their Vietnamese accents, as the phone's own does.
// VI: Các phiên theo cách điện thoại liệt kê, không kèm đường dẫn: thư mục Flowie không biết chỉ mang tên cuối của nó, và `known`
// VI: cho biết điều đó. Tìm được chữ dù có hay không có dấu tiếng Việt, như phần tìm của chính điện thoại.
export function phoneSessions(all: (HistorySession & { search: string })[], places: Places, query: string): PhoneSession[] {
   const words = folded(query).split(/\s+/).filter(Boolean);
   return all.flatMap((session): PhoneSession[] => {
      const { how, live, name, from, known } = continueOf(session, places);
      const text = words.length ? folded(`${session.search}\n${name}`) : '';
      if (!words.every((word) => text.includes(word))) return [];
      const { key, agent, title, lastText, updatedAt } = session;
      return [{ key, agent, title, place: name, from, known, how, live, last: lastText.slice(0, 200), at: updatedAt, open: places.open.get(session.sessionId) }];
   }).slice(0, MOST_SENT);
}

// What was said, for reading: the end of it, and no message longer than a phone can draw. VI: Những gì đã nói, để đọc: phần cuối, và không tin nào dài hơn mức điện thoại vẽ được.
export const phoneSaid = (records: ChatRecord[]): PhoneSaid[] =>
   records.slice(-100).flatMap((record) => (record.kind === 'user' || record.kind === 'text' ? [{ me: record.kind === 'user', text: record.text.slice(0, 20_000) }] : []));
