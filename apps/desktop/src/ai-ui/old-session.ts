// Up to 0.39.0 the tabs of a worktree stood in groups laid out as a split tree, and a session on disk may still say so. Each
// group becomes the tile of the tab it had in front, in the same place, and the newest of the other tabs take the room left; the
// rest stay open on the shelf. Tiles the person already has are kept. No tab is made or closed, so what runs in one goes on.
// VI: Tới bản 0.39.0, tab của một worktree nằm trong các nhóm xếp thành cây chia khung, và phiên lưu trên đĩa có thể vẫn như vậy. Mỗi
// VI: nhóm thành ô của tab đang ở trước trong nhóm, đúng vị trí cũ, còn tab mới nhất trong số còn lại chiếm chỗ trống; các tab khác
// VI: vẫn mở trong khay. Ô người dùng đã có thì giữ nguyên. Không tab nào được tạo hay đóng, nên thứ đang chạy trong đó vẫn chạy tiếp.
// The file may be damaged. What cannot be read is left out and the rest opens: a window that throws here would be empty at every start.
// VI: File có thể bị hỏng. Phần không đọc được thì bỏ và phần còn lại vẫn mở: ném lỗi ở đây thì cửa sổ sẽ trống mỗi lần mở app.
import type { Tab, WorkspaceSession } from '../ai/types';
import { across, dropLeaf, isEmpty, leaves, MOST_TILES, readTree, renameLeaves, show, type LayoutNode, type Tiles } from './tiles';

type Read = WorkspaceSession & { tiles: Record<string, Tiles> };
const record = (saved: unknown) => (saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}) as Record<string, unknown>;
const list = (saved: unknown) => (Array.isArray(saved) ? saved.map(record) : []);
const strings = (saved: unknown) => Object.fromEntries(Object.entries(record(saved)).filter((one): one is [string, string] => typeof one[1] === 'string'));

function readTabs(saved: unknown): Record<string, Tab[]> {
   const seen = new Set<unknown>();
   return Object.fromEntries(
      Object.entries(record(saved)).map(([worktreeId, tabs]) => [
         worktreeId,
         list(tabs).flatMap((tab) => {
            const { id, contentType, path, label, createdAt } = tab;
            if (typeof id !== 'string' || seen.has(id) || typeof contentType !== 'string' || ((contentType === 'file' || contentType === 'diff') && typeof path !== 'string')) return [];
            seen.add(id);
            // What a terminal was at when the app closed is cut off, until its agent says otherwise. VI: Việc terminal đang làm lúc đóng app là bị ngắt, tới khi agent của nó báo khác.
            const task = tab.task as Tab['task'];
            const held = task && (task.state === 'working' || task.state === 'asks') ? { ...task, state: 'stopped' } : task;
            return { ...tab, ...(held && { task: held }), worktreeId, label: typeof label === 'string' ? label : contentType, createdAt: Number(createdAt) || 0 } as Tab;
         }),
      ])
   );
}
// Only the shape of the room matters here: which side of a tile is cut in two. It is what a window of 1280 px leaves beside the
// list, where three tiles fit abreast; a fourth would close the list, so a tab that needs one stays on the shelf.
// VI: Ở đây chỉ cần hình dạng của chỗ trống: để biết ô bị chia theo chiều nào. Đó là chỗ còn lại cạnh danh sách trong cửa sổ 1280 px,
// VI: đủ cho ba ô nằm ngang; ô thứ tư sẽ làm danh sách đóng lại, nên tab cần tới nó thì ở trong khay.
const ABREAST = 3;
const box = { left: 0, top: 0, width: 1000, height: 700 };

export function readSession(saved: unknown, kept: Record<string, Tiles>): Read {
   const { activeWorktreeId, tabsByWorktree: savedTabs, activeTabByWorktree: fronts, pendingStartupByTabId, ptyIdByTabId, ...old } = record(saved);
   const tabsByWorktree = readTabs(savedTabs);
   const [layouts, activeGroups] = [record(old.layoutByWorktree), record(old.activeGroupIdByWorktree)];
   const tiles = { ...kept };
   const activeTabByWorktree: Read['activeTabByWorktree'] = Object.fromEntries(Object.entries(record(fronts)).map(([id, one]) => [id, typeof one === 'string' ? one : null]));
   for (const [id, given] of Object.entries(record(old.groupsByWorktree))) {
      const tabs = tabsByWorktree[id] ?? [];
      const groups = list(given);
      const inFront = (groupId: unknown) => tabs.find((tab) => tab.id === groups.find((group) => group.id === groupId)?.activeTabId)?.id;
      const front = inFront(activeGroups[id]) ?? inFront(groups[0]?.id);
      const layout = readTree(layouts[id]);
      activeTabByWorktree[id] = front ?? null;
      if (!tabs.length) continue;
      tiles[id] ??= laidOut(tabs.toSorted((a, b) => b.createdAt - a.createdAt).map((tab) => tab.id), layout && renameLeaves(layout, inFront), front);
      activeTabByWorktree[id] = isEmpty(tiles[id].active) ? null : tiles[id].active;
   }
   return {
      activeWorktreeId: typeof activeWorktreeId === 'string' ? activeWorktreeId : null,
      tabsByWorktree,
      activeTabByWorktree,
      pendingStartupByTabId: Object.fromEntries(Object.entries(record(pendingStartupByTabId)).filter(([, one]) => one && typeof one === 'object')) as Read['pendingStartupByTabId'],
      ptyIdByTabId: strings(ptyIdByTabId),
      tiles,
   };
}

const even = (node: LayoutNode): LayoutNode =>
   node.type === 'leaf' ? node : { ...node, first: even(node.first), second: even(node.second), ...(node.direction === 'horizontal' && { ratio: across(node.first) / across(node) }) };

function laidOut(newest: string[], split: LayoutNode | undefined, front: string | undefined): Tiles {
   let root: LayoutNode = split ?? { type: 'leaf', id: front ?? newest[0]! };
   const active = front ?? leaves(root)[0]!;
   for (const id of leaves(root).reverse()) if (leaves(root).length > MOST_TILES && id !== active) root = dropLeaf(root, id)!;
   // Groups could be narrow; tiles abreast are not. Those beyond three go to the shelf, and the others share the width.
   // VI: Nhóm tab có thể hẹp, còn các ô nằm ngang thì không. Phần quá ba ô vào khay, và các ô còn lại chia đều bề rộng.
   if (across(root) > ABREAST) {
      while (across(root) > ABREAST) {
         const others = leaves(root).reverse().filter((id) => id !== active);
         root = dropLeaf(root, others.find((id) => across(dropLeaf(root, id)!) < across(root)) ?? others[0]!)!;
      }
      root = even(root);
   }
   for (const id of newest) {
      if (leaves(root).length >= MOST_TILES) break;
      const next = show({ root, active }, id, { isDocument: () => false, box }).root;
      if (leaves(next).length > leaves(root).length) root = next;
   }
   return { root, active };
}
