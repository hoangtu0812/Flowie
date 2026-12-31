// The room of each desk (DTD-2329): the tasks given to it that wait for their turn, how many of them run at once, and those it had
// before. Only the app reaches it, as with the runs themselves (flow-runs.ts). The file is sealed: an entry of the queue starts agents
// with the access the person chose, so one an agent wrote there itself must never run.
// VI: Phòng của từng bàn (DTD-2329): các task đã giao còn chờ tới lượt, số task chạy cùng lúc, và các task trước đây. Chỉ app gọi được, như với
// VI: chính các lần chạy (flow-runs.ts). File được niêm: mỗi mục trong hàng chờ mở agent với quyền người dùng đã chọn, nên mục do agent tự
// VI: ghi vào đó không bao giờ được chạy.
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { checkFlow, type Words } from './flow';
import type { RunView } from './flow-runs';
import { Problem } from './git';
import { sealHolds, sealOf } from './sealed';
import { writeWhole } from './whole-file';

const MOST_AT_ONCE = 3;
const MOST_WAITING = 50;
const MOST_DONE = 50;
export type DoneTask = { id: string; task: RunView['task']; flow: string; worktreeId: string; branch?: string; lead: string; state: 'done' | 'stopped'; startedAt: number; endedAt: number };
type Waiting = { id: string; at: number; given: Record<string, unknown>; problem?: Words };
// `seen`: the runs that stopped or failed which the person has gone past. VI: `seen`: các lần chạy đã dừng hoặc lỗi mà người dùng đã cho qua.
type Room = { most: number; queue: Waiting[]; seen: string[]; done: DoneTask[] };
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
   open(): boolean;
   // A task is gone from its room for good. VI: Một task không còn trong phòng nữa.
   forget(runId: string): void;
   changed(): void;
}
const CUT: Words = { vi: 'Flowie đóng lại đúng lúc đang mở task này.', en: 'Flowie closed just as it was starting this task.' };
const wordsOf = (cause: unknown): Words => {
   const plain = cause instanceof Error ? cause.message : String(cause);
   return cause instanceof Problem ? { vi: cause.vi, en: cause.en } : { vi: plain, en: plain };
};
const taskOf = ({ task }: Record<string, unknown>) => (task ?? {}) as RunView['task'];

export class FlowRooms {
   private rooms: Record<string, Room> = {};
   private key = '';
   private readonly ready: Promise<void>;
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
            const { rooms, seal } = JSON.parse(readFileSync(file, 'utf8')) as { rooms: string; seal: string };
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
      writeWhole(this.file, JSON.stringify({ rooms, seal: sealOf(this.key, 'flow-rooms', rooms) }), { mode: 0o600 });
      this.host.changed();
   }
   private room = (desk: string): Room => (Object.hasOwn(this.rooms, desk) ? this.rooms[desk]! : { most: 1, queue: [], seen: [], done: [] });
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
         const [{ queue, seen, done }, to] = [this.rooms[desk]!, this.host.deskOf(desk)];
         const room = this.room(to);
         room.queue = [...room.queue, ...queue].toSorted((one, other) => one.at - other.at);
         room.seen = [...room.seen, ...seen];
         room.done = [...room.done, ...done].toSorted((one, other) => other.endedAt - one.endedAt);
         this.rooms[to] = room;
         delete this.rooms[desk];
      }
      this.save();
   }

   private at = (desk: string) => this.host.runs().filter((run) => run.desk === desk);
   private bad = (desk: string) => this.at(desk).filter(({ state, broken }) => state === 'stopped' || broken);
   // A run that failed takes no place: the person may let the next one begin beside it. VI: Lần chạy bị lỗi không chiếm chỗ: người dùng được cho task kế bắt đầu cạnh nó.
   private free = (desk: string) => this.room(desk).most - this.at(desk).filter(({ endedAt, broken }) => !endedAt && !broken).length - [...this.starting].filter(([id, one]) => one === desk && !this.host.cameFrom(id)).length;
   private heldBy(desk: string): RoomView['held'] {
      const { queue, seen } = this.room(desk);
      if (queue.some(({ id, problem }) => problem && !this.starting.has(id))) return 'problem';
      const bad = queue.length ? this.bad(desk).find(({ id }) => !seen.includes(id)) : undefined;
      return bad ? (bad.broken ? 'broken' : 'stopped') : undefined;
   }

   // Gives a task to a desk: it begins at once when nothing waits and there is a place, else it waits at the end of the queue.
   // VI: Giao một task cho bàn: bắt đầu ngay khi không có gì chờ và còn chỗ, không thì đứng cuối hàng chờ.
   async give(desk: string, given: Record<string, unknown>): Promise<{ run?: RunView; waiting?: string }> {
      const checked = checkFlow(given.flow);
      if ('problem' in checked) throw new Problem(checked.problem.vi, checked.problem.en);
      const { identifier, title } = taskOf(given);
      if (typeof title !== 'string' || !title.trim()) throw new Problem('Chưa nói task cần làm.', 'Say what is to be done.');
      const item: Waiting = { id: randomUUID(), at: Date.now(), given: { ...given, flow: checked.flow, task: { ...(typeof identifier === 'string' && identifier && { identifier: identifier.slice(0, 40) }), title: title.trim().slice(0, 300) } } };
      let now = false;
      await this.change(desk, (room) => {
         if (room.queue.length >= MOST_WAITING) throw new Problem(`Hàng chờ đã đủ ${MOST_WAITING} task.`, `The queue already has ${MOST_WAITING} tasks.`);
         // Nothing waited when an earlier one stopped or failed, so that holds nothing up. VI: Khi task trước dừng hoặc lỗi thì chưa có gì chờ, nên nó không giữ ai lại.
         if (!room.queue.length) room.seen = this.bad(desk).map(({ id }) => id);
         now = !room.queue.length && this.free(desk) > 0;
         if (now) this.starting.set(item.id, desk);
         room.queue.push(item);
      });
      if (!now) return { waiting: item.id };
      try {
         return { run: await this.launch(desk, item) };
      } catch (cause) {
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
         for (const [desk, room] of Object.entries(this.rooms)) {
            for (let next; (next = room.queue.find(({ id }) => !this.starting.has(id))) && this.host.open() && !this.heldBy(desk) && this.free(desk) > 0; ) {
               this.launch(desk, next).catch((cause: unknown) => console.error('[daemon] flow rooms:', cause));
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
      for (const room of Object.values(this.rooms)) {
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
