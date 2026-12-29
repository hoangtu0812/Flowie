// The notice that stays while agents work (DTD-2161): what it says, and when it comes, goes quiet and ends. Android keeps the app's connection only
// as long as it stands there, so it is up while an agent works and a little longer, never all day. Free of React Native, so the check scripts can read it
// in Node; live-watch.ts does what is decided here.
// VI: Thông báo ở lại trong lúc agent làm việc (DTD-2161): nó nói gì, khi nào hiện, khi nào dừng. Android chỉ giữ kết nối của app khi thông báo còn đó,
// VI: nên nó hiện trong lúc agent làm và thêm một lát, không bao giờ cả ngày. Không phụ thuộc React Native để các script kiểm tra đọc được bằng Node;
// VI: live-watch.ts làm điều được quyết định ở đây.
import { AGENT_NAMES, desksOf, groupOf, isCommand, isEdit, rowsOf, runningOf } from './places.ts';
import type { HomeView } from './protocol.ts';
import { many, t, w } from './words.ts';

const MINUTE = 60_000;
// After the last agent stopped; while only the person is waited for; and for a computer that does not answer.
// VI: Sau khi agent cuối dừng; trong lúc chỉ còn chờ người dùng; và với máy tính không trả lời.
export const IDLE_MS = 3 * MINUTE;
export const WAIT_MS = 30 * MINUTE;
export const LOST_MS = 10 * MINUTE;

export type Computer = { id: string; name: string; status?: string; home?: HomeView; started?: { [chatId: string]: number | undefined } };
// When an agent was last at work, and since when each computer is out of reach. VI: Lần cuối có agent làm việc, và từng máy tính mất liên lạc từ lúc nào.
export type Past = { workAt?: number; lostAt: { [id: string]: number } };
// `asks`: something waits for the person. VI: `asks`: có việc đang chờ người dùng.
export type Notice = { open: string; text: string; asks: boolean };

// The kind of step only: a command, a path or a search would be read by whoever looks at the locked phone.
// VI: Chỉ nói loại việc: lệnh, đường dẫn hay từ tìm kiếm sẽ bị người nhìn vào điện thoại đang khoá đọc được.
function stepOf(tool = '') {
   if (isCommand(tool)) return t('Running a command');
   if (isEdit(tool)) return t('Editing files');
   if (['Read', 'Grep', 'Glob'].includes(tool)) return t('Reading files');
   if (['WebFetch', 'WebSearch'].includes(tool)) return t('Reading the web');
   return t('Working');
}

// The project alone: a branch or a worktree's folder is often named after the task. VI: Chỉ tên dự án: nhánh hay thư mục worktree thường mang tên của việc.
const projectOf = ({ worktrees }: HomeView, id = '') => (worktrees.find((tree) => tree.id === id) ?? worktrees.find((tree) => tree.id.split('::')[0] === id.split('::')[0]))?.repo;

// No name of a chat goes in, as it is what the person wrote first. VI: Không đưa tên chat vào, vì đó là câu đầu tiên người dùng đã viết.
export function noticeOf(computers: Computer[], past: Past, now: number): { past: Past; notice?: Notice } {
   const lostAt: Past['lostAt'] = {};
   let { workAt } = past;
   let needs = 0;
   let lost = '';
   const work: { at: number; text: string }[] = [];
   for (const { id, status } of computers) if (status !== 'online') lostAt[id] = past.lostAt[id] ?? now;
   // A computer that took this phone off its list, or was forgotten here, leaves nothing to wait for. VI: Máy tính đã gỡ điện thoại này, hoặc đã bị quên ở đây, thì không còn gì để chờ.
   const known = computers.filter(({ home, status }) => home && status !== 'refused');
   if (!known.length) return { past: { lostAt } };
   for (const { id, name, status, home, started } of known) {
      if (!home) continue;
      const rows = [...rowsOf(desksOf(id, home)), ...runningOf(id, home)].filter(({ state }) => groupOf(state) === 'working');
      if (status !== 'online') {
         // A request still waits there after a short drop, as long as it would have with the connection. VI: Sau khi rớt mạng thoáng qua, yêu cầu ở đó vẫn đang chờ, trong đúng khoảng thời gian như khi còn kết nối.
         const waits = home.needs.length > 0 && now - (past.workAt ?? -Infinity) < WAIT_MS;
         if ((rows.length || waits) && now - lostAt[id] < LOST_MS) lost ||= name;
         continue;
      }
      needs += home.needs.length;
      for (const { chatId = '', agent = '', tree, route } of rows) work.push({ at: started?.[chatId] ?? 0, text: [AGENT_NAMES[agent] ?? t('Agent'), projectOf(home, tree ?? ('worktreeId' in route ? route.worktreeId : undefined)), stepOf(home.doing?.[chatId]?.tool)].filter(Boolean).join(' · ') });
   }
   if (work.length) workAt = now;
   const quiet = workAt === undefined ? Infinity : now - workAt;
   const next = { workAt, lostAt };
   const asks = needs ? t(needs === 1 ? w('{0} needs you') : w('{0} need you'), needs) : '';
   if (work.length) return { past: next, notice: { asks: !!needs, open: [t('{0} at work', many(work.length, 'agent')), asks].filter(Boolean).join(', '), text: work.reduce((newest, one) => (one.at > newest.at ? one : newest)).text } };
   if (lost) return { past: next, notice: { asks: !!needs, open: t('Computer not reached'), text: t('Trying {0} again', lost) } };
   if (needs && quiet < WAIT_MS) return { past: next, notice: { asks: !!needs, open: asks, text: t('Open the app to answer') } };
   if (quiet < IDLE_MS) return { past: next, notice: { asks: !!needs, open: t('No agent at work'), text: t('This notice goes away in a few minutes') } };
   return { past: next };
}
