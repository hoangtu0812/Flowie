// The tasks of the linked Flowie projects as last read (DTD-2132), kept while the app runs so a tile that comes back shows them at
// once, and what each project's tile remembers. Reading is asked for by the tile in sight (TasksView.tsx).
// VI: Task của các dự án Flowie đã liên kết như lần đọc gần nhất (DTD-2132), giữ khi app còn chạy để ô mở lại hiện ngay, và những gì
// VI: ô của mỗi dự án ghi nhớ. Ô đang hiện là nơi yêu cầu đọc (TasksView.tsx).
import { create } from 'zustand';
import type { FlowieTask, FlowieTeam, Repo } from '../ai/types';
import { api, RequestFailed, type Failure } from './api';
import type { TaskPrefs } from './task-view';

const PREFS: TaskPrefs = { view: 'board', zoom: 'month', mine: false, priority: '', done: false };

export type Board = {
   tasks: FlowieTask[];
   team: FlowieTeam;
   // When it was last read, and when last in full. VI: Lần đọc gần nhất, và lần đọc đầy đủ gần nhất.
   readAt?: number;
   fullAt?: number;
   hasDone?: boolean;
   loading?: boolean;
   problem?: Failure;
};
type Kept = { project?: string; views: Record<string, Partial<TaskPrefs>> };
const KEY = 'flowie.tasks';
function saved(): Kept {
   try {
      const { project, views } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept>;
      return { project, views: views && typeof views === 'object' ? views : {} };
   } catch {
      return { views: {} };
   }
}
export const useTasks = create<{ boards: Record<string, Board>; kept: Kept }>(() => ({ boards: {}, kept: saved() }));
const keep = (kept: Kept) => {
   localStorage.setItem(KEY, JSON.stringify(kept));
   useTasks.setState({ kept });
};
export const chooseProject = (project: string) => keep({ ...useTasks.getState().kept, project });
// Two repositories may be one Flowie project, one for the web and one for the phone: what each one's desk is narrowed to is its own.
// Until it is set there, a desk starts from what the project's tile was set to, without that.
// VI: Hai repository có thể cùng là một dự án Flowie, một cho web và một cho điện thoại: mỗi bàn lọc theo gì là của riêng bàn đó. Khi
// VI: chưa đặt gì, bàn bắt đầu từ thiết lập của ô ở dự án, trừ phần lọc này.
const deskKey = (projectId: string, repoId?: string) => (repoId ? `${projectId}@${repoId}` : projectId);
export const prefsOf = (kept: Kept, projectId: string, repoId?: string): TaskPrefs => ({
   ...PREFS, ...kept.views[projectId], ...(repoId && { subProject: undefined, label: undefined, ...kept.views[deskKey(projectId, repoId)] }),
});
export const setPrefs = (change: Partial<TaskPrefs>, project: string, repoId?: string) => {
   const projectId = deskKey(project, repoId);
   const { kept } = useTasks.getState();
   keep({ ...kept, views: { ...kept.views, [projectId]: { ...kept.views[projectId], ...change } } });
};

// A read in full also drops the tasks that were deleted or moved away, which a list of changes does not name.
// VI: Đọc đầy đủ còn bỏ được task đã xoá hoặc chuyển đi, thứ mà danh sách thay đổi không nêu.
const FULL_EVERY = 5 * 60_000;
// Coming back to the window right after a read reads nothing again. VI: Quay lại cửa sổ ngay sau một lần đọc thì không đọc lại.
const FRESH = 5_000;
const running = new Map<string, Promise<void>>();
const triedAt = new Map<string, number>();
// Another server, person or token starts from nothing, and an answer still on its way to the one before is dropped: what one
// may read, the other may not. VI: Server, người hay token khác thì bắt đầu lại từ đầu, và câu trả lời còn đang tới của kết nối trước
// VI: bị bỏ: thứ người này đọc được, người kia có thể không.
let era = 0;
export function forgetBoards() {
   era++;
   running.clear();
   triedAt.clear();
   useTasks.setState({ boards: {} });
}

const EMPTY: Board = { tasks: [], team: { statuses: [], members: [] } };
const patch = (projectId: string, change: Partial<Board>) =>
   useTasks.setState(({ boards }) => ({ boards: { ...boards, [projectId]: { ...EMPTY, ...boards[projectId], ...change } } }));

export function readTasks({ projectId, teamId }: Pick<NonNullable<Repo['flowie']>, 'projectId' | 'teamId'>, { done, full }: { done: boolean; full?: boolean }): Promise<void> {
   const known = running.get(projectId);
   const board = useTasks.getState().boards[projectId];
   // What is being read now may be less than what is asked for. VI: Lần đọc đang chạy có thể ít hơn điều vừa được yêu cầu.
   if (known) return full || (done && !board?.hasDone) ? known.then(() => readTasks({ projectId, teamId }, { done, full })) : known;
   const now = Date.now();
   const whole = full || !board?.fullAt || !!board.problem || now - board.fullAt > FULL_EVERY || (done && !board.hasDone);
   if (!full && !(done && !board?.hasDone && !board?.problem) && now - (triedAt.get(projectId) ?? 0) < FRESH) return Promise.resolve();
   triedAt.set(projectId, now);
   const mine = era;
   const put = (change: Partial<Board>) => mine === era && patch(projectId, change);
   const work = (async () => {
      put({ loading: true });
      try {
         if (whole) {
            const [open, ended] = await Promise.all([api.flowie.tasks(projectId), done ? api.flowie.tasks(projectId, { done: true }) : []]);
            // A project open to every team has the statuses of the teams its tasks are in. VI: Dự án mở cho mọi team thì có trạng thái của các team mà task của nó thuộc về.
            const teams = teamId ? [teamId] : [...new Set(open.map((task) => task.teamId))].slice(0, 5);
            const found = await Promise.all(teams.map((id) => api.flowie.team(id)));
            put({
               tasks: [...new Map([...open, ...ended].map((task) => [task.id, task])).values()],
               team: { statuses: found.flatMap(({ statuses }) => statuses), members: found.flatMap(({ members }) => members) },
               hasDone: done, fullAt: now, readAt: Date.now(), problem: undefined,
            });
         } else {
            const after = board.tasks.reduce((last, { updatedAt }) => (updatedAt > last ? updatedAt : last), '');
            const changed = await api.flowie.tasks(projectId, after ? { after } : {});
            put({ tasks: [...new Map([...board.tasks, ...changed].map((task) => [task.id, task])).values()], readAt: Date.now(), problem: undefined });
         }
      } catch (cause) {
         put({ problem: cause instanceof RequestFailed ? cause.failure : { detail: String(cause) } });
      } finally {
         if (mine === era) running.delete(projectId);
         put({ loading: false });
      }
   })();
   running.set(projectId, work);
   return work;
}
