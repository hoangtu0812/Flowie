// One desk for each project (DTD-2400), whatever worktree a chat works in. The desk has the id of the main folder of the project's
// repository, which every part of Flowie and every older version already takes for a worktree.
// VI: Mỗi dự án một bàn (DTD-2400), dù chat làm việc ở worktree nào. Bàn mang mã của thư mục chính của repository trong dự án, thứ mà mọi phần
// VI: của Flowie và mọi bản cũ đều đã hiểu là một worktree.
import type { RoomView } from '../ai/flow-rooms';
import type { Repo, RepoListing, Tab } from '../ai/types';
import { deskFor, deskOf, tabsByDesk } from './desk-of';
import { isEmpty, leaves, without, type Tiles } from './tiles';

// The desk of each repository. `project` names the repository a group goes by; one that is gone, or that goes by another itself, is not
// followed, so a damaged file never leaves a repository without a desk or in a circle.
// VI: Bàn của từng repository. `project` nêu repository đại diện cho nhóm; repository không còn, hoặc chính nó lại theo repository khác, thì
// VI: không được theo, nên file hỏng không bao giờ làm một repository mất bàn hay chạy vòng.
export function desksOfRepos(repos: Pick<Repo, 'id' | 'path' | 'project'>[]): Record<string, string> {
   const known = new Map(repos.map((repo) => [repo.id, repo]));
   return Object.fromEntries(
      repos.map((repo) => {
         const lead = known.get(repo.project ?? '');
         const of = lead && !known.has(lead.project ?? '') ? lead : repo;
         return [repo.id, `${of.id}::${of.path}`];
      })
   );
}

// The projects in the order their first repository was added, each with its repositories, the one it goes by first. `id` is its desk.
// The same array for the same listings, so it can be read inside `useApp`.
// VI: Các dự án theo thứ tự repository đầu tiên được thêm, mỗi dự án kèm các repository của nó, repository đại diện đứng đầu. `id` là bàn của
// VI: nó. Cùng một danh sách đầu vào thì trả về đúng mảng cũ, nên đọc được ngay trong `useApp`.
export type Project = { id: string; name: string; repos: RepoListing[] };
const listed = new WeakMap<RepoListing[], Project[]>();
export function projectsOf(listings: RepoListing[]): Project[] {
   let projects = listed.get(listings);
   if (!projects) {
      const desks = desksOfRepos(listings.map(({ repo }) => repo));
      projects = [...new Set(Object.values(desks))].map((id) => {
         const repos = listings.filter(({ repo }) => desks[repo.id] === id).toSorted((one, other) => Number(id.startsWith(`${other.repo.id}::`)) - Number(id.startsWith(`${one.repo.id}::`)));
         return { id, name: repos[0]!.repo.displayName, repos };
      });
      listed.set(listings, projects);
   }
   return projects;
}

type Saved = {
   tabsByWorktree: Record<string, Tab[]>;
   shownOn: Record<string, string>;
   tiles: Record<string, Tiles>;
   activeTabByWorktree: Record<string, string | null>;
   activeWorktreeId: string | null;
   deskOfRepo: Record<string, string>;
};

// What was saved by desk, with one desk for each project. The tiles of one of its desks are kept as they are; the tabs of the others stay
// open on the shelf, and what runs in them goes on. `again`: this was done before, so the project's own desk is the one the person laid
// out, and a desk an older version made since then gives way; the first time it is the desk in sight that stays as it was.
// `marked`: `shownOn` came from a version that knows projects, so a tab named there at its own desk was sent to it by the person.
// Doing it twice changes nothing: `changed` is then false.
// VI: Những gì đã lưu theo bàn, nay mỗi dự án một bàn. Ô của một trong các bàn được giữ nguyên; tab của các bàn còn lại vẫn mở trong khay và thứ
// VI: đang chạy trong đó chạy tiếp. `again`: việc này đã làm trước đây, nên bàn của dự án là bàn người dùng đã sắp, còn bàn do bản cũ tạo ra từ đó
// VI: thì nhường; lần đầu thì bàn đang xem được giữ nguyên. `marked`: `shownOn` do một bản đã biết dự án ghi, nên tab được nêu ở chính bàn của nó
// VI: là do người dùng đưa về. Làm hai lần không đổi gì: khi đó `changed` là false.
export function toProjectDesks(saved: Saved, { again = false, marked = false } = {}): Saved & { changed: boolean } {
   const desk = (id: string) => deskFor(saved, id);
   const all = Object.values(saved.tabsByWorktree).flat();
   const home = new Map(all.map((tab) => [tab.id, tab.worktreeId]));
   const teams = all.filter(({ contentType }) => contentType === 'flow');
   const old = new Set([...Object.keys(saved.tiles), ...Object.keys(saved.activeTabByWorktree), ...Object.values(saved.shownOn), ...teams.map(({ worktreeId }) => worktreeId), ...(saved.activeWorktreeId ? [saved.activeWorktreeId] : [])]);
   // Also when there is nothing to join: an older version that was here in between leaves such an entry for every tab of another branch, and it
   // would hold the tab at this desk after its repository has left the project.
   // VI: Kể cả khi không có gì để gộp: bản cũ chạy xen giữa để lại mục như vậy cho mọi tab của nhánh khác, và nó sẽ giữ tab ở bàn này cả sau khi
   // VI: repository của tab đã rời dự án.
   const shownOn = Object.fromEntries(
      Object.entries(saved.shownOn).flatMap(([id, at]) => {
         const own = home.get(id);
         return !marked && own !== undefined && own !== at && desk(at) === desk(own) ? [] : [[id, desk(at)]];
      })
   );
   if (![...old].some((id) => desk(id) !== id)) return { ...saved, shownOn, changed: false };

   const openAt = (id: string) => all.filter((tab) => (saved.shownOn[tab.id] ?? tab.worktreeId) === id || deskOf({ ...saved, shownOn }, tab) === id);
   const newest = (id: string) => Math.max(0, ...openAt(id).map(({ createdAt }) => createdAt));
   const rank = (id: string) => (id === (again ? desk(id) : saved.activeWorktreeId) ? 2 : id === desk(id) ? 1 : 0);
   const [tiles, activeTabByWorktree]: [Saved['tiles'], Saved['activeTabByWorktree']] = [{}, {}];
   for (const id of [...old].sort((one, other) => rank(other) - rank(one) || newest(other) - newest(one))) {
      const now = saved.tiles[id] && without(saved.tiles[id], new Set(openAt(id).map((tab) => tab.id)));
      if (now && !tiles[desk(id)] && leaves(now.root).some((one) => !isEmpty(one))) tiles[desk(id)] = now;
      activeTabByWorktree[desk(id)] ??= saved.activeTabByWorktree[id] ?? null;
   }

   // A project has one room of its team, so one of the tabs that showed it stays: the one in a tile, otherwise the newest.
   // VI: Mỗi dự án có một phòng Đội, nên chỉ một trong các tab từng hiện nó ở lại: tab đang nằm trong ô, không thì tab mới nhất.
   const tabsByWorktree = { ...saved.tabsByWorktree };
   const seen = new Set(Object.values(tiles).flatMap(({ root }) => leaves(root)));
   for (const at of new Set(teams.map(({ worktreeId }) => desk(worktreeId)))) {
      const [kept, ...rest] = teams.filter(({ worktreeId }) => desk(worktreeId) === at).toSorted((one, other) => Number(seen.has(other.id)) - Number(seen.has(one.id)) || other.createdAt - one.createdAt);
      const gone = new Set([kept!, ...rest].map(({ id }) => id));
      for (const [id, tabs] of Object.entries(tabsByWorktree)) if (tabs.some((tab) => gone.has(tab.id))) tabsByWorktree[id] = tabs.filter((tab) => !gone.has(tab.id));
      tabsByWorktree[at] = [...(tabsByWorktree[at] ?? []), { ...kept!, worktreeId: at }];
      for (const id of gone) if (shownOn[id] === at || id !== kept!.id) delete shownOn[id];
   }
   // A tile of a tab that went closes up. VI: Ô của tab vừa bỏ thì khép lại.
   const desks = tabsByDesk({ ...saved, tabsByWorktree, shownOn });
   for (const [id, one] of Object.entries(tiles)) {
      const left = without(one, new Set((desks[id] ?? []).map((tab) => tab.id)));
      if (left) tiles[id] = left;
      else delete tiles[id];
      activeTabByWorktree[id] = left && !isEmpty(left.active) ? left.active : null;
   }
   return { ...saved, tabsByWorktree, shownOn, tiles, activeTabByWorktree, activeWorktreeId: saved.activeWorktreeId && desk(saved.activeWorktreeId), changed: true };
}

// What was laid out once repositories left the project they shared, or the one it went by was removed: each takes the tiles of its own tabs
// along, and what belonged to the desk that is gone goes to the repository that took its place. `before` is `deskOfRepo` as it was.
// VI: Bố cục sau khi các repository rời dự án chung, hoặc repository đại diện bị gỡ: mỗi dự án mang theo ô của các tab của mình, còn những gì
// VI: thuộc bàn không còn nữa thì sang repository lên thay. `before` là `deskOfRepo` lúc trước.
export function leftProject(saved: Saved, before: Record<string, string>): Saved {
   const left = Object.entries(saved.deskOfRepo).flatMap(([repo, now]) => (before[repo] && before[repo] !== now && !before[repo].startsWith(`${repo}::`) ? [{ old: before[repo], now }] : []));
   if (!left.length) return saved;
   const still = new Set(Object.values(saved.deskOfRepo));
   const heir = Object.fromEntries(left.toReversed().filter(({ old }) => !still.has(old)).map(({ old, now }) => [old, now]));
   const to = (desk: string) => heir[desk] ?? desk;
   const shownOn = Object.fromEntries(Object.entries(saved.shownOn).map(([id, desk]) => [id, to(desk)]));
   const tabs = tabsByDesk({ ...saved, shownOn });
   const [tiles, activeTabByWorktree] = [{ ...saved.tiles }, { ...saved.activeTabByWorktree }];
   for (const { old, now } of [...left, ...left.map(({ old }) => ({ old, now: old }))]) {
      if (now !== old && saved.tiles[now]) continue;
      const own = saved.tiles[old] && still.has(now) ? without(saved.tiles[old], new Set((tabs[now] ?? []).map(({ id }) => id))) : undefined;
      if (own && leaves(own.root).some((one) => !isEmpty(one))) [tiles[now], activeTabByWorktree[now]] = [own, isEmpty(own.active) ? null : own.active];
      else [delete tiles[now], delete activeTabByWorktree[now]];
   }
   return { ...saved, shownOn, tiles, activeTabByWorktree, activeWorktreeId: saved.activeWorktreeId && to(saved.activeWorktreeId) };
}

// `shownOn` for a version that has a desk for each worktree: every tab shown elsewhere than there is named, the latest to come last.
// VI: `shownOn` cho một bản còn mỗi worktree một bàn: mọi tab hiện ở nơi khác bàn đó đều được nêu, tab tới sau cùng đứng cuối.
export const forOlder = (state: Pick<Saved, 'tabsByWorktree' | 'shownOn' | 'deskOfRepo'>): Record<string, string> => ({
   ...Object.fromEntries(Object.values(state.tabsByWorktree).flat().filter((tab) => !state.shownOn[tab.id] && deskOf(state, tab) !== tab.worktreeId).map((tab) => [tab.id, deskOf(state, tab)])),
   ...state.shownOn,
});

// The one room of a project, from the rooms the daemon has. One left at work by an older version goes on with a room for each worktree until
// it ends, for hours perhaps, and what waits in those must not be out of sight. `heldAt` and each task's `desk` say which room to ask.
// VI: Phòng duy nhất của một dự án, ghép từ các phòng daemon đang có. Daemon của bản cũ được giữ lại để làm tiếp vẫn có mỗi worktree một phòng
// VI: cho tới khi nó dừng, có khi nhiều giờ, và những gì chờ ở đó không được khuất mắt. `heldAt` và `desk` của từng task cho biết phải hỏi phòng nào.
export type DeskRoom = Omit<RoomView, 'desk' | 'queue'> & { queue: (RoomView['queue'][number] & { desk: string })[]; rooms: string[]; heldAt: string[] };
export function roomOfDesk(all: RoomView[], desk: string, deskOf: (id: string) => string): DeskRoom {
   const own = all.filter((room) => deskOf(room.desk) === desk);
   const held = own.filter((room) => room.held && room.queue.length);
   return {
      most: own.find((room) => room.desk === desk)?.most ?? 1,
      held: held[0]?.held,
      queue: own.flatMap((room) => room.queue.map((one) => ({ ...one, desk: room.desk }))).toSorted((one, other) => one.at - other.at),
      done: own.length === 1 ? own[0]!.done : own.flatMap((room) => room.done).toSorted((one, other) => other.endedAt - one.endedAt),
      rooms: own.map((room) => room.desk),
      heldAt: held.map((room) => room.desk),
   };
}
