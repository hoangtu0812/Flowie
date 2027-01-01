// The room of each desk (DTD-2329): the tasks given to it that wait for their turn, how many of them run at once, and those it had
// before. Only the app reaches it, as with the runs themselves (flow-runs.ts). The file is sealed: an entry of the queue starts agents
// with the access the person chose, so one an agent wrote there itself must never run.
// VI: Phòng của từng bàn (DTD-2329): các task đã giao còn chờ tới lượt, số task chạy cùng lúc, và các task trước đây. Chỉ app gọi được, như với
// VI: chính các lần chạy (flow-runs.ts). File được niêm: mỗi mục trong hàng chờ mở agent với quyền người dùng đã chọn, nên mục do agent tự
// VI: ghi vào đó không bao giờ được chạy.
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { ACCESS, checkFlow, KINDS, type StepKind, type Words } from './flow';
import type { Agreed, Commands, RoleId, RoleSet, Team } from './flow-plan';
import type { RunView } from './flow-runs';
import { Problem } from './git';
import { HIDDEN, homeless, piecesOf } from './secrets';
import { sealHolds, sealOf } from './sealed';
import type { AgentId } from './types';
import { writeWhole } from './whole-file';

const MOST_AT_ONCE = 3;
const MOST_WAITING = 50;
const MOST_DONE = 50;
export type DoneTask = { id: string; task: RunView['task']; flow: string; worktreeId: string; branch?: string; lead: string; state: 'done' | 'stopped'; startedAt: number; endedAt: number };
// `given.agreed` is there for a job that Flowie leads, as the person agreed to its plan (DTD-2427). VI: `given.agreed` có mặt với việc do Flowie dẫn, vì người dùng đã đồng ý kế hoạch của nó (DTD-2427).
export type Waiting = { id: string; at: number; given: Record<string, unknown> & { agreed?: Pick<Agreed, 'plan' | 'consent'> }; problem?: Words };
// `seen`: the runs that stopped or failed which the person has gone past. `first`: the job they want before all others, till it has a place.
// VI: `seen`: các lần chạy đã dừng hoặc lỗi mà người dùng đã cho qua. `first`: việc họ muốn chạy trước mọi việc khác, tới khi nó có chỗ.
type Room = { most: number; queue: Waiting[]; seen: string[]; done: DoneTask[]; team?: Team; commands?: Commands; first?: string };
const AGENTS = ['claude', 'codex', 'antigravity', 'opencode'];
export type RoomView = {
   desk: string;
   most: number;
   // Why the queue does not go on by itself. VI: Vì sao hàng chờ không tự đi tiếp.
   held?: 'stopped' | 'broken' | 'problem';
   queue: { id: string; at: number; task: RunView['task']; flow: string; worktreeId: string; starting?: true; problem?: Words }[];
   done: DoneTask[];
};
export interface RoomHost {
   // Each with the desk of its project now, whatever desk it was given at. VI: Mỗi lần chạy kèm bàn hiện nay của dự án nó, dù trước đây được giao ở bàn nào.
   runs(): RunView[];
   deskOf(desk: string): string;
   // Whether this entry of a queue became a run. VI: Mục này của hàng chờ đã thành lần chạy chưa.
   cameFrom(id: string): boolean;
   start(given: Record<string, unknown>): Promise<RunView>;
   // Stops a job that Flowie leads for a while, and lets it go on; without `now` it waits for a place. VI: Tạm dừng một việc do Flowie dẫn, và cho nó chạy tiếp; không có `now` thì nó chờ chỗ.
   pause?(runId: string, by: 'person' | 'room'): Promise<void>;
   resume?(runId: string, now?: boolean): Promise<void>;
   open(): boolean;
   // A task is gone from its room for good. VI: Một task không còn trong phòng nữa.
   forget(runId: string): void;
   changed(): void;
   // A job the person agreed to could not begin. VI: Việc người dùng đã đồng ý không bắt đầu được.
   failed?(desk: string, job: string, task: RunView['task'], why: Words): void;
}
const CUT: Words = { vi: 'Flowie đóng lại đúng lúc đang mở task này.', en: 'Flowie closed just as it was starting this task.' };
// Why something failed, in the words of git or an agent when Flowie has none of its own: what looks secret is hidden and the home folder is not named.
// VI: Vì sao không được, bằng lời của git hoặc agent khi Flowie không có lời riêng: chỗ giống bí mật bị che và thư mục nhà không được nêu.
export const wordsOf = (cause: unknown): Words => {
   if (cause instanceof Problem) return { vi: cause.vi, en: cause.en };
   const text = homeless(String((cause as Error)?.message ?? cause), homedir());
   const shown = (mark: string) => piecesOf(text, [], mark).map((one) => one.text).join('').slice(0, 300);
   return { vi: shown(HIDDEN.vi), en: shown(HIDDEN.en) };
};
const taskOf = ({ task }: Record<string, unknown>) => (task ?? {}) as RunView['task'];

export class FlowRooms {
   private rooms: Record<string, Room> = {};
   private key = '';
   readonly ready: Promise<void>;
   // Entries whose run is being made, by desk: each takes a place already. VI: Các mục đang được mở thành lần chạy, theo bàn: mỗi mục đã tính là chiếm một chỗ.
   private readonly starting = new Map<string, string>();

   constructor(
      private readonly file: string,
      key: Promise<string>,
      private readonly host: RoomHost
   ) {
      this.ready = key.then((known) => {
         this.key = known;
         try {
            const { rooms, seal, v } = JSON.parse(readFileSync(file, 'utf8')) as { rooms: string; seal: string; v?: number };
            // As the version before this one left it, kept once (flow-runs.ts). VI: Đúng như bản trước để lại, giữ một lần (flow-runs.ts).
            if (!v && !existsSync(`${file}.before-pm`)) copyFileSync(file, `${file}.before-pm`);
            if (sealHolds(seal, known, 'flow-rooms', String(rooms))) this.rooms = JSON.parse(rooms) as Record<string, Room>;
            else throw new Error('the file was changed outside Flowie, so its queue is left out.');
         } catch (cause) {
            if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return;
            console.error('[daemon] flow rooms:', cause);
            // Kept beside the new one, as the person may want what waited there. VI: Giữ lại bên cạnh file mới, vì người dùng có thể cần những gì đã chờ ở đó.
            copyFileSync(file, `${file}.damaged-${Date.now()}`);
         }
      });
      this.ready.catch(() => {});
   }

   private save() {
      const rooms = JSON.stringify(this.rooms);
      writeWhole(this.file, JSON.stringify({ rooms, seal: sealOf(this.key, 'flow-rooms', rooms), v: 2 }), { mode: 0o600 });
      this.host.changed();
   }
   private room = (desk: string): Room => (Object.hasOwn(this.rooms, desk) ? this.rooms[desk]! : { most: 2, queue: [], seen: [], done: [] });
   private async change(desk: string, work: (room: Room) => void) {
      // Refused, like the runs, while the system does not hand out the key. VI: Bị từ chối, như với các lần chạy, khi hệ thống chưa đưa khoá.
      await this.ready.catch(() => {
         throw new Problem('Hệ thống chưa cho Flowie đọc khoá của nó (Flowie Safe Storage), nên quy trình tạm dừng. Hãy thoát rồi mở lại Flowie và cho phép.', 'The system did not let Flowie read its key (Flowie Safe Storage), so flows are on hold. Quit Flowie, open it again and allow it.');
      });
      const room = this.room(desk);
      work(room);
      this.rooms[desk] = room;
      this.save();
   }

   // Rooms of desks that are one now (DTD-2400) become one: what waits goes on in the order it was given, with what went wrong kept, so
   // nothing begins again by itself, and as many run at once as the room that was there for the project says. The file as it was is kept once.
   // VI: Phòng của các bàn nay đã là một (DTD-2400) thì gộp thành một: việc đang chờ đi tiếp theo thứ tự đã giao, lỗi đã ghi vẫn giữ nên không gì
   // VI: tự chạy lại, và số task cùng lúc theo phòng sẵn có của dự án. File trước khi gộp được giữ lại một lần.
   private join() {
      const old = Object.keys(this.rooms).filter((desk) => this.host.deskOf(desk) !== desk);
      if (!old.length || this.starting.size) return;
      const kept = `${this.file}.before-projects`;
      if (!existsSync(kept)) copyFileSync(this.file, kept);
      for (const desk of old) {
         const [{ queue, seen, done, team, commands }, to] = [this.rooms[desk]!, this.host.deskOf(desk)];
         const room = this.room(to);
         room.queue = [...room.queue, ...queue].toSorted((one, other) => one.at - other.at);
         room.seen = [...room.seen, ...seen];
         room.team = { ...team, ...room.team };
         room.commands ??= commands;
         room.done = [...room.done, ...done].toSorted((one, other) => other.endedAt - one.endedAt);
         this.rooms[to] = room;
         delete this.rooms[desk];
      }
      this.save();
   }

   private at = (desk: string) => this.host.runs().filter((run) => run.desk === desk);
   // One that Flowie leads holds nobody up: the person stopped just that one. VI: Việc do Flowie dẫn không giữ ai lại: người dùng chỉ dừng đúng việc đó.
   private bad = (desk: string) => this.at(desk).filter(({ state, broken, led }) => !led && (state === 'stopped' || broken));
   // A run that failed takes no place: the person may let the next one begin beside it. VI: Lần chạy bị lỗi không chiếm chỗ: người dùng được cho task kế bắt đầu cạnh nó.
   // Nor does one that is paused, or that only waits for the person or for the deploy of another job: once that is over it goes on, even beside as many as are allowed.
   // VI: Việc đang tạm dừng, hay chỉ chờ người dùng hoặc chờ việc khác deploy xong, cũng không chiếm chỗ: hết chờ thì nó đi tiếp, kể cả khi đã đủ số cho phép.
   private free = (desk: string) => this.room(desk).most - this.at(desk).filter(({ id, endedAt, broken, paused, rests }) => !endedAt && !broken && (this.waking.has(id) || (!paused && !rests))).length - [...this.starting].filter(([id, one]) => one === desk && !this.host.cameFrom(id)).length;
   private heldBy(desk: string): RoomView['held'] {
      const { queue: all, seen } = this.room(desk);
      const queue = all.filter(({ given }) => !given.agreed);
      if (queue.some(({ id, problem }) => problem && !this.starting.has(id))) return 'problem';
      const bad = queue.length ? this.bad(desk).find(({ id }) => !seen.includes(id)) : undefined;
      return bad ? (bad.broken ? 'broken' : 'stopped') : undefined;
   }

   // Whether this entry may begin once there is a place. VI: Mục này có được bắt đầu khi còn chỗ không.
   private mayGo(desk: string, { id, given, problem }: Waiting) {
      if (this.starting.has(id) || this.host.cameFrom(id)) return false;
      if (!given.agreed) return !this.heldBy(desk);
      const { after } = given.agreed.plan;
      return !problem && !(after && (this.room(desk).queue.some((one) => one.id === after) || this.at(desk).some((run) => run.id === after && !run.endedAt)));
   }
   private readonly waking = new Set<string>();
   // The next to take a place: the one the person put first, then those that made room for it, then the queue. VI: Việc kế tiếp nhận chỗ: việc người dùng ưu tiên, rồi các việc đã nhường chỗ, rồi hàng chờ.
   private nextOf(desk: string): { run: RunView } | { item: Waiting } | undefined {
      const { queue, first } = this.room(desk);
      const back = this.at(desk).filter(({ id, endedAt, paused }) => !endedAt && paused === 'room' && !this.waking.has(id)).toSorted((one, other) => one.startedAt - other.startedAt);
      const items = queue.filter((item) => this.mayGo(desk, item));
      const [run, item] = [back.find(({ id }) => id === first), items.find(({ id }) => id === first)];
      if (run) return { run };
      if (item) return { item };
      return back[0] ? { run: back[0] } : items[0] && { item: items[0] };
   }

   // The app made the task of a job that still waits here. VI: App vừa tạo task cho một việc còn đang chờ ở đây.
   async named(desk: string, id: string, identifier: string) {
      if (!this.room(desk).queue.some((one) => one.id === id)) return;
      await this.change(desk, ({ queue }) => {
         const item = queue.find((one) => one.id === id);
         if (item) item.given = { ...item.given, task: { identifier, title: taskOf(item.given).title } };
      });
   }

   // Gives a task to a desk: it begins at once when nothing waits and there is a place, else it waits at the end of the queue.
   // VI: Giao một task cho bàn: bắt đầu ngay khi không có gì chờ và còn chỗ, không thì đứng cuối hàng chờ.
   async give(desk: string, given: Record<string, unknown>): Promise<{ run?: RunView; waiting?: string }> {
      const checked = checkFlow(given.flow);
      if ('problem' in checked) throw new Problem(checked.problem.vi, checked.problem.en);
      const { identifier, title } = taskOf(given);
      if (typeof title !== 'string' || !title.trim()) throw new Problem('Chưa nói task cần làm.', 'Say what is to be done.');
      const agreed = given.agreed as Waiting['given']['agreed'];
      // Given twice with one id, it is one job. VI: Giao hai lần với một mã thì vẫn là một việc.
      const id = agreed?.plan.job ?? randomUUID();
      if (this.room(desk).queue.some((one) => one.id === id) || this.host.cameFrom(id)) return { waiting: id };
      const item: Waiting = { id, at: Date.now(), given: { ...given, flow: agreed ? given.flow : checked.flow, task: { ...(typeof identifier === 'string' && identifier && { identifier: identifier.slice(0, 40) }), title: title.trim().slice(0, 300) } } };
      let now = false;
      await this.change(desk, (room) => {
         if (room.queue.length >= MOST_WAITING) throw new Problem(`Hàng chờ đã đủ ${MOST_WAITING} task.`, `The queue already has ${MOST_WAITING} tasks.`);
         // Nothing waited when an earlier one stopped or failed, so that holds nothing up. VI: Khi task trước dừng hoặc lỗi thì chưa có gì chờ, nên nó không giữ ai lại.
         if (!room.queue.length) room.seen = this.bad(desk).map(({ id }) => id);
         now = this.free(desk) > 0 && (agreed ? this.host.open() && this.mayGo(desk, item) && !this.nextOf(desk) : !room.queue.length);
         if (now) this.starting.set(item.id, desk);
         room.queue.push(item);
      });
      if (!now) return { waiting: item.id };
      try {
         return { run: await this.launch(desk, item) };
      } catch (cause) {
         // What the person agreed to stays, with the reason, and holds nobody up. VI: Việc người dùng đã đồng ý thì ở lại, kèm lý do, và không giữ ai lại.
         if (agreed) return { waiting: item.id };
         // The person is there and is told; a task that never began is not left waiting. VI: Người dùng đang ở đó và được báo; task chưa hề bắt đầu thì không nằm lại hàng chờ.
         await this.remove(desk, item.id);
         throw cause;
      }
   }

   private async launch(desk: string, item: Waiting) {
      this.starting.set(item.id, desk);
      try {
         // Written before it begins: when Flowie ends half way, the entry says so and is not started again by itself.
         // VI: Ghi trước khi bắt đầu: nếu Flowie tắt giữa chừng thì mục này nói rõ và không tự chạy lại.
         item.problem = CUT;
         this.save();
         const run = await this.host.start({ ...item.given, queued: item.id });
         const room = this.room(desk);
         room.queue = room.queue.filter(({ id }) => id !== item.id);
         return run;
      } catch (cause) {
         item.problem = wordsOf(cause);
         if (item.given.agreed) this.host.failed?.(desk, item.id, taskOf(item.given), item.problem);
         throw cause;
      } finally {
         this.starting.delete(item.id);
         this.save();
         this.look();
      }
   }

   // Called whenever a run changed and with every tick: puts ended runs on the list of their desk, and lets the next task begin.
   // VI: Được gọi mỗi khi một lần chạy đổi và ở mỗi nhịp: đưa lần chạy đã kết thúc vào danh sách của bàn, và cho task kế bắt đầu.
   private looking = false;
   look() {
      // What it writes tells the window, which must not bring it here again. VI: Việc ghi ở đây báo cho cửa sổ, và không được dẫn trở lại đây.
      if (!this.key || this.looking) return;
      this.looking = true;
      try {
         this.join();
         this.settle();
         const failed = (cause: unknown) => console.error('[daemon] flow rooms:', cause);
         for (const desk of Object.keys(this.rooms)) {
            for (let next; this.host.open() && this.free(desk) > 0 && (next = this.nextOf(desk)); ) {
               if ('item' in next) {
                  this.launch(desk, next.item).catch(failed);
                  continue;
               }
               const { id } = next.run;
               this.waking.add(id);
               // One that failed is tried again at the next look, not at once. VI: Lần không được thì thử lại ở lần xem kế tiếp, không thử ngay.
               this.host.resume!(id).then(() => (this.waking.delete(id), this.look()), (cause) => (this.waking.delete(id), failed(cause)));
            }
         }
      } finally {
         this.looking = false;
      }
   }
   private settle() {
      let changed = false;
      for (const { id, task, flow, worktreeId, branch, lead, state, startedAt, endedAt, desk } of this.host.runs()) {
         const room = this.room(desk);
         if (!endedAt || room.done.some((one) => one.id === id)) continue;
         room.done = [...room.done, { id, task, flow: flow.name, worktreeId, branch, lead, state: state === 'stopped' ? 'stopped' as const : 'done' as const, startedAt, endedAt }].toSorted((one, other) => other.endedAt - one.endedAt);
         for (const { id: old } of room.done.splice(MOST_DONE)) this.host.forget(old);
         this.rooms[desk] = room;
         changed = true;
      }
      const runs = this.host.runs();
      for (const room of Object.values(this.rooms)) {
         // One that was over and goes on again is told anew when it ends. VI: Việc đã xong mà chạy lại thì được ghi lại khi nó kết thúc.
         const over = room.done.filter(({ id }) => !runs.some((run) => run.id === id && !run.endedAt));
         changed ||= over.length !== room.done.length;
         room.done = over;
         // It has its place, or is gone. VI: Nó đã có chỗ, hoặc không còn.
         if (room.first && !room.queue.some(({ id }) => id === room.first && !this.host.cameFrom(id)) && !runs.some(({ id, paused }) => id === room.first && paused)) {
            room.first = undefined;
            changed = true;
         }
         const waits = room.queue.filter(({ id }) => this.starting.has(id) || !this.host.cameFrom(id));
         changed ||= waits.length !== room.queue.length;
         room.queue = waits;
      }
      if (changed) this.save();
   }

   // The person lets the queue go on after a stop or a failure. VI: Người dùng cho hàng chờ đi tiếp sau khi dừng hoặc lỗi.
   async next(desk: string) {
      if (this.room(desk).queue.length && this.free(desk) <= 0) throw new Problem('Chưa còn chỗ cho task kế: các task đang chạy đã đủ số cho phép.', 'There is no place for the next task yet: as many run as you allow at once.');
      await this.change(desk, (room) => {
         room.seen = this.bad(desk).map(({ id }) => id);
         for (const item of room.queue) if (!this.starting.has(item.id)) item.problem = undefined;
      });
      this.look();
   }
   async remove(desk: string, id: string) {
      if (this.starting.has(id)) throw new Problem('Task này đang được mở. Hãy bấm Dừng khi nó đã chạy.', 'This task is just being started. Press Stop once it runs.');
      await this.change(desk, (room) => (room.queue = room.queue.filter((one) => one.id !== id)));
      this.look();
   }
   async setMost(desk: string, most: number) {
      if (!Number.isInteger(most) || most < 1 || most > MOST_AT_ONCE) throw new Problem(`Chọn từ 1 tới ${MOST_AT_ONCE} task.`, `Choose 1 to ${MOST_AT_ONCE} tasks.`);
      await this.change(desk, (room) => (room.most = most));
      this.look();
   }
   /* ---- jobs that Flowie leads (DTD-2427) ---- */
   // One that is being started has CUT on disk only for a close of Flowie half way, so that is not said of it now. VI: Việc đang được mở mang câu CUT trên đĩa chỉ để phòng khi Flowie đóng giữa chừng, nên lúc này không nói câu đó.
   waiting = (desk: string): (Waiting & { starting?: true })[] => this.room(desk).queue.filter(({ id }) => !this.host.cameFrom(id)).map((item) => (this.starting.has(item.id) ? { ...item, problem: undefined, starting: true } : item));
   mostOf = (desk: string) => this.room(desk).most;
   // Lets a job go on: one that waits with a problem is tried again, one that is paused takes a place or waits for the next. VI: Cho một việc chạy tiếp: việc đang chờ vì lỗi được thử lại, việc đang tạm dừng nhận chỗ hoặc đợi chỗ kế tiếp.
   async resume(desk: string, id: string) {
      if (this.room(desk).queue.some((one) => one.id === id)) await this.change(desk, (room) => (room.queue.find((one) => one.id === id)!.problem = undefined));
      else {
         const run = this.at(desk).find((one) => one.id === id);
         await this.host.resume!(id, !run?.paused || this.free(desk) > 0);
      }
      this.look();
   }
   // Puts a job before all others. When no place is left, the job that began last makes room and goes on by itself later.
   // VI: Đưa một việc lên trước mọi việc khác. Khi hết chỗ thì việc bắt đầu sau cùng nhường chỗ, rồi tự chạy tiếp sau.
   async first(desk: string, id: string) {
      const item = this.room(desk).queue.find((one) => one.id === id);
      const run = this.at(desk).find((one) => one.id === id && !one.endedAt);
      if (item ? !item.given.agreed : !run?.led) throw new Problem('Không ưu tiên được việc này.', 'This job cannot be put first.');
      if (run && !run.paused) return;
      await this.change(desk, (room) => {
         room.first = id;
         if (item) item.problem = undefined;
      });
      if (run) await this.host.resume!(id, false);
      if (this.free(desk) <= 0) {
         const busy = this.at(desk).filter((one) => one.led && !one.endedAt && !one.paused && !one.rests && !one.steps.some(({ kind, state }) => kind === 'dep' && state === 'run'));
         const last = busy.toSorted((one, other) => other.startedAt - one.startedAt)[0];
         if (last) await this.host.pause!(last.id, 'room');
      }
      this.look();
   }

   // What the person set for a bot in the Team panel; what is left out goes back to its default. Only the window reaches this (daemon.ts).
   // VI: Những gì người dùng đặt cho một bot ở bảng Đội; phần không gửi thì về mặc định. Chỉ cửa sổ gọi được (daemon.ts).
   teamOf = (desk: string): { team: Team; commands?: Commands } => {
      const { team = {}, commands } = this.room(desk);
      return { team, commands };
   };
   async setCommands(desk: string, choice: unknown) {
      if (choice !== 'ask' && choice !== 'alone') throw new Problem('Lựa chọn không hợp lệ.', 'There is no such choice.');
      await this.change(desk, (room) => (room.commands = choice));
   }
   async setRole(desk: string, role: RoleId, given: unknown) {
      const [, kind] = /^([a-z]+)(-[1-9]\d?)?$/.exec(role) ?? [];
      const { agent, model, access } = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
      if (!kind || !Object.hasOwn(KINDS, kind) || !KINDS[kind as StepKind].agent) throw new Problem('Không có bot này.', 'There is no such bot.');
      if ((agent !== undefined && !AGENTS.includes(String(agent))) || (access !== undefined && !ACCESS.some((one) => one === access))) throw new Problem('Agent hoặc quyền không dùng được.', 'The agent or the access cannot be used.');
      const set: RoleSet = { ...(agent !== undefined && { agent: agent as AgentId }), ...(typeof model === 'string' && model.trim() && { model: model.trim().slice(0, 200) }), ...(access !== undefined && { access: access as RoleSet['access'] }) };
      await this.change(desk, (room) => {
         const { [role]: _, ...others } = room.team ?? {};
         room.team = Object.keys(set).length ? { ...others, [role]: set } : others;
      });
   }

   // Takes an ended task off its desk with what was said in it. VI: Bỏ một task đã kết thúc khỏi bàn, cùng những gì đã nói trong đó.
   forget(runId: string) {
      const room = Object.values(this.rooms).find(({ done }) => done.some(({ id }) => id === runId));
      if (!room) return false;
      room.done = room.done.filter(({ id }) => id !== runId);
      this.host.forget(runId);
      this.save();
      return true;
   }

   views = (): RoomView[] =>
      Object.entries(this.rooms).map(([desk, { most, queue, done }]) => ({
         desk,
         most,
         held: this.heldBy(desk),
         // Not what it runs with: only the task and the flow's name are shown. VI: Không kèm cách nó chạy: chỉ hiện task và tên quy trình.
         // One whose run is there already is shown as that run only. VI: Mục đã có lần chạy thì chỉ hiện dưới dạng lần chạy đó.
         queue: queue.filter(({ id }) => !this.host.cameFrom(id)).map(({ id, at, given, problem }) => ({ id, at, task: taskOf(given), flow: (given.flow as { name: string }).name, worktreeId: String(given.worktreeId ?? desk), ...(this.starting.has(id) ? { starting: true as const } : problem && { problem }) })),
         done,
      }));
}
