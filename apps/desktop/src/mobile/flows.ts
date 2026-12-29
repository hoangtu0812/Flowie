// Flows for a phone (DTD-2284): what it gets of each run, and how it starts one. The rules of a run are not here but in ai/flow-runs.ts,
// which looks at the commit again before it takes any answer.
// VI: Quy trình cho điện thoại (DTD-2284): nó nhận gì của mỗi lần chạy, và mở một lần chạy ra sao. Luật của lần chạy không nằm ở đây mà ở
// VI: ai/flow-runs.ts, nơi xem lại commit trước khi nhận mọi câu trả lời.
import { homedir } from 'node:os';
import { basename } from 'node:path';
import type { Flow } from '../ai/flow';
import type { RunView } from '../ai/flow-runs';
import { Problem } from '../ai/git';
import type { PhoneFlowRun } from './protocol';
import { unplaced as bare } from './server';

const MOST_ENDED = 10;
const IDS = new Set(['id', 'worktreeId', 'chatId', 'lead']);
const folderOf = (worktreeId = '') => worktreeId.slice(worktreeId.indexOf('::') + 2);

// Full paths in the words of an agent. A quoted one may hold spaces and goes to `bare`; outside quotes a path ends at a space, so no word
// after it is lost, and one from `/` counts only under a folder systems have, as `/api/v1/orders` is an address and stays.
// VI: Đường dẫn đầy đủ trong lời của agent. Đường dẫn trong ngoặc có thể có dấu cách và được giao cho `bare`; ngoài ngoặc thì nó hết ở dấu cách để không mất
// VI: chữ nào phía sau, và đường dẫn bắt đầu từ `/` chỉ tính khi nằm dưới thư mục mà hệ thống nào cũng có, vì `/api/v1/orders` là địa chỉ và được giữ.
const QUOTED = /(["'`])((?:[A-Za-z]:[\\/]|\\\\|\/(?:Users|home|root|srv|opt|var|tmp|mnt|media|Volumes|private|etc|usr|[c-e])\/)[^"'`\n]*)\1/g;
const PLAIN = /(?:(?<![A-Za-z\d])[A-Za-z]:[\\/]+|(?<![\w\\.])\\\\(?=\w)|(?<![\w/.~\\-])\/(?=(?:Users|home|root|srv|opt|var|tmp|mnt|media|Volumes|private|etc|usr|[c-e])\/))(?:[^\\/\s:'"`]+[\\/]+)*/g;
// The same value without the folders of this computer in its words: a worktree goes by its name, the home folder is `~`, and of any other
// full path only the last name stays. The rest stays whole, as the person decides by it. VI: Cùng giá trị đó, trong chữ không còn thư mục của máy này:
// VI: worktree còn tên của nó, thư mục nhà thành `~`, và đường dẫn đầy đủ khác chỉ còn tên cuối. Phần còn lại giữ nguyên vẹn, vì người dùng dựa vào đó để quyết định.
function unplaced<T>(value: T, folders: string[]): T {
   const known = [...new Set([...folders, homedir()])]
      .filter((folder) => folder.length > 3)
      .toSorted((one, other) => other.length - one.length)
      .map((folder) => {
         const parts = folder.split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
         return [new RegExp(`${parts.join('[\\\\/]+')}(?![\\p{L}\\p{N}_-])`, 'giu'), folder === homedir() ? '~' : basename(folder)] as const;
      });
   const plain = (one: unknown, key = ''): unknown => {
      if (typeof one === 'string') return IDS.has(key) ? one : known.reduce((text, [place, name]) => text.replace(place, () => name), one).replace(QUOTED, (_all, mark: string, path: string) => mark + bare(path) + mark).replace(PLAIN, '');
      if (Array.isArray(one)) return one.map((item) => plain(item));
      return one && typeof one === 'object' ? Object.fromEntries(Object.entries(one).map(([name, item]) => [name, plain(item, name)])) : one;
   };
   return plain(value) as T;
}

const phoneRun = ({ rev: _rev, desk: _desk, broken: _broken, steps, ...run }: RunView): PhoneFlowRun =>
   unplaced({ ...run, steps: steps.map(({ workerId: _worker, ...step }) => step) }, [run.worktreeId, ...steps.map(({ worktreeId }) => worktreeId)].map(folderOf));

// Every run that goes on, and the newest of those that ended. VI: Mọi lần chạy còn đang đi, và những lần kết thúc gần nhất.
export function phoneFlows(runs: RunView[]) {
   const ended = runs.filter(({ endedAt }) => endedAt).toSorted((one, other) => other.endedAt! - one.endedAt!).slice(0, MOST_ENDED);
   return [...runs.filter(({ endedAt }) => !endedAt), ...ended].map(phoneRun);
}

// Flows a phone sends, to be saved or to be shown to an agent, may take this many letters: the longest a project of thirty full ones needs in
// practice, far below a frame of the connection. VI: Quy trình điện thoại gửi, để lưu hoặc để cho agent xem, được tối đa chừng này ký tự: đủ cho dự án có ba
// VI: mươi quy trình đầy đủ trên thực tế, và nhỏ hơn nhiều so với một khung của kết nối.
const MOST_FLOWS = 1_000_000;
export function sized<T>(given: T): T {
   if ((JSON.stringify(given) ?? '').length > MOST_FLOWS) throw new Problem('Các quy trình này quá dài để gửi từ điện thoại. Hãy sửa trên máy tính.', 'These flows are too long to send from a phone. Change them on the computer.');
   return given;
}

// What starts a run from a phone. The flow is named by its place in the saved list, so a phone runs only what was saved, and only the list
// it was shown. VI: Những gì mở một lần chạy từ điện thoại. Quy trình được gọi theo vị trí trong danh sách đã lưu, nên điện thoại chỉ chạy được thứ
// VI: đã lưu, và đúng danh sách nó đã thấy.
export function phoneStart(worktreeId: string, given: unknown, saved: { flows: Flow[]; rev: number }) {
   const { flow, rev, task, fresh } = (given ?? {}) as { flow?: unknown; rev?: unknown; task?: { identifier?: unknown; title?: unknown }; fresh?: unknown };
   const chosen = rev === saved.rev ? saved.flows[Number(flow)] : undefined;
   if (!chosen) throw new Problem('Quy trình vừa được sửa. Hãy chọn lại.', 'The flows were just changed. Choose one again.');
   const words = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');
   const [identifier, title] = [words(task?.identifier, 40), words(task?.title, 300)];
   if (!identifier && !title) throw new Problem('Hãy viết việc cần làm.', 'Write what is to be done.');
   return { flow: chosen, task: { ...(identifier && { identifier }), title: title || identifier }, worktreeId, fresh: fresh === true };
}
