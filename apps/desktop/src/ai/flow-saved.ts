// The flows each project keeps (DTD-2282), in the app's own data and never in the project: a copy of a project cannot bring a flow
// along, and an agent that writes to the file is not believed (sealed.ts). A project that saved none has the samples.
// VI: Các quy trình mỗi dự án giữ (DTD-2282), nằm trong dữ liệu của app chứ không trong dự án: bản sao của một dự án không mang theo
// VI: quy trình nào, và agent tự ghi vào file thì không được tin (sealed.ts). Dự án chưa lưu gì thì có các quy trình mẫu.
import { copyFileSync, readFileSync } from 'node:fs';
import { checkFlow, inLang, sampleFlows, SMALL, type Flow, type Words } from './flow';
import { Problem } from './git';
import { sealHolds, sealOf } from './sealed';
import type { AgentId, ChatPermissionMode } from './types';
import { writeWhole } from './whole-file';

const MOST = 30;
// What the PM of a new task is filled in with where a task is given; the person still sees it there and may change it. It grants nothing itself.
// VI: PM của một task mới được điền sẵn thế nào ở nơi giao task; người dùng vẫn thấy ở đó và đổi được. Tự nó không cấp quyền gì.
export type Pm = { agent: AgentId; model?: string; permission: ChatPermissionMode };
const PM_AGENTS = ['claude', 'codex', 'antigravity', 'opencode'];
const PM_MODES = ['default', 'acceptEdits', 'bypassPermissions'];
function checkPm(given: unknown): Pm {
   const { agent, model, permission } = (given ?? {}) as Record<string, unknown>;
   const fits = PM_MODES.includes(String(permission)) || (permission === 'auto' && agent === 'claude');
   if (!PM_AGENTS.includes(String(agent)) || !fits) throw new Problem('Agent hoặc quyền của PM không dùng được.', 'The agent or the access of the PM cannot be used.');
   return { agent: agent as AgentId, permission: permission as ChatPermissionMode, ...(typeof model === 'string' && model.trim() && { model: model.trim().slice(0, 200) }) };
}
// `rev` goes up with each save; 0 is a project that saved none. VI: `rev` tăng sau mỗi lần lưu; 0 là dự án chưa lưu gì.
// `small`: saved since the flow for small jobs is there (DTD-2444), so without one it was taken out. VI: `small`: được lưu từ khi đã có quy trình Việc nhỏ (DTD-2444), nên không có nó nghĩa là đã bị bỏ.
export type SavedFlows = { flows: Flow[]; rev: number; note?: Words; pm?: Pm; small?: true };
const failure = (cause: unknown) => (cause as NodeJS.ErrnoException).code;

export class FlowShelf {
   constructor(
      private readonly file: string,
      private readonly key: Promise<string>
   ) {}

   private unlocked() {
      return this.key.catch(() => {
         throw new Problem('Hệ thống chưa cho Flowie đọc khoá của nó, nên chưa mở được quy trình đã lưu. Hãy thoát rồi mở lại Flowie và cho phép.', 'The system did not let Flowie read its key, so the saved flows cannot be opened. Quit Flowie, open it again and allow it.');
      });
   }
   // Read each time: it is small, and only the setup screen and the dialog ask. VI: Đọc lại mỗi lần: file nhỏ, và chỉ màn thiết lập cùng hộp giao task hỏi tới.
   private read(key: string): { all: Record<string, SavedFlows>; broken?: true } {
      try {
         const { flows, seal } = JSON.parse(readFileSync(this.file, 'utf8')) as { flows: string; seal: string };
         if (sealHolds(seal, key, 'flows', flows)) return { all: JSON.parse(flows) as Record<string, SavedFlows> };
         console.error('[daemon] flows: the file was changed outside Flowie, so it is left out.');
      } catch (cause) {
         if (failure(cause) === 'ENOENT') return { all: {} };
         console.error('[daemon] flows: the file could not be read:', cause);
      }
      return { all: {}, broken: true };
   }

   async of(repoId: string, lang: keyof Words, installed: AgentId[]): Promise<SavedFlows> {
      const { all, broken } = this.read(await this.unlocked());
      const own = Object.hasOwn(all, repoId) ? all[repoId] : undefined;
      if (own) {
         const has = own.small || own.flows.length >= MOST || own.flows.some(({ name }) => Object.values(SMALL).includes(name));
         return { ...own, flows: [...own.flows.map((one) => inLang(one, lang)), ...(has ? [] : sampleFlows(lang, installed).filter(({ name }) => name === SMALL[lang]))] };
      }
      return {
         flows: sampleFlows(lang, installed),
         rev: 0,
         ...(broken && { note: { vi: 'File quy trình đã lưu bị hỏng hoặc bị sửa ngoài Flowie nên không được dùng. Đây là các quy trình mẫu. Khi bạn lưu, file cũ được giữ lại bên cạnh.', en: 'The file with the saved flows is damaged or was changed outside Flowie, so it is not used. These are the samples. When you save, the old file is kept beside the new one.' } }),
      };
   }

   // Every flow is checked again here, whoever sends it. VI: Mọi quy trình được kiểm tra lại ở đây, dù ai gửi tới.
   // A phone sends no `pm`, and the one that is there stays. VI: Điện thoại không gửi `pm`, và cái đang có được giữ nguyên.
   async save(repoId: string, given: unknown, rev: unknown, givenPm?: unknown): Promise<SavedFlows> {
      if (!Array.isArray(given) || !given.length) throw new Problem('Dự án cần ít nhất một quy trình.', 'A project needs one flow at least.');
      if (given.length > MOST) throw new Problem(`Mỗi dự án có tối đa ${MOST} quy trình.`, `A project has ${MOST} flows at most.`);
      const flows = given.map((one) => {
         const checked = checkFlow(one);
         if ('flow' in checked) return checked.flow;
         const name = String((one as Flow | null)?.name ?? '').slice(0, 60);
         throw new Problem(`Chưa lưu được “${name}”: ${checked.problem.vi}`, `“${name}” was not saved: ${checked.problem.en}`);
      });
      const chosen = givenPm === undefined ? undefined : checkPm(givenPm);
      const main = Math.max(0, flows.findIndex((one) => one.main));
      const key = await this.unlocked();
      // Nothing waits from here to the write, so of two saves at once the later one sees the earlier. VI: Từ đây tới lúc ghi không chờ gì, nên hai lần lưu cùng lúc thì lần sau thấy được lần trước.
      const { all, broken } = this.read(key);
      const now = Object.hasOwn(all, repoId) ? all[repoId]!.rev : 0;
      if (now !== rev) throw new Problem('Quy trình của dự án này vừa được lưu ở nơi khác. Bấm Bỏ thay đổi để tải bản mới nhất.', 'The flows of this project were just saved elsewhere. Press Discard to load the latest.');
      const pm = chosen ?? (now ? all[repoId]!.pm : undefined);
      const own = { flows: flows.map(({ main: _, ...one }, index) => (index === main ? { ...one, main: true } : one)), rev: now + 1, small: true as const, ...(pm && { pm }) };
      // Never written over: the person may still want what it held. VI: Không ghi đè: người dùng có thể vẫn cần những gì nó chứa.
      if (broken) copyFileSync(this.file, `${this.file}.damaged-${Date.now()}`);
      const text = JSON.stringify({ ...all, [repoId]: own });
      writeWhole(this.file, JSON.stringify({ flows: text, seal: sealOf(key, 'flows', text) }));
      return own;
   }
}
