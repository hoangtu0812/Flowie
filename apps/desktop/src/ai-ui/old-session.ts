// Up to 0.39.0 the tabs of a worktree stood in groups laid out as a split tree, and a session on disk may still say so. Each
// group becomes the tile of the tab it had in front, in the same place, and the newest of the other tabs take the room left; the
// rest stay open on the shelf. Tiles the person already has are kept. No tab is made or closed, so what runs in one goes on.
// VI: Tới bản 0.39.0, tab của một worktree nằm trong các nhóm xếp thành cây chia khung, và phiên lưu trên đĩa có thể vẫn như vậy. Mỗi
// VI: nhóm thành ô của tab đang ở trước trong nhóm, đúng vị trí cũ, còn tab mới nhất trong số còn lại chiếm chỗ trống; các tab khác
// VI: vẫn mở trong khay. Ô người dùng đã có thì giữ nguyên. Không tab nào được tạo hay đóng, nên thứ đang chạy trong đó vẫn chạy tiếp.
import type { WorkspaceSession } from '../ai/types';
import { across, dropLeaf, isEmpty, leaves, MOST_TILES, renameLeaves, show, type LayoutNode, type Tiles } from './tiles';

type Groups = {
   groupsByWorktree?: Record<string, { id: string; activeTabId: string | null }[]>;
   layoutByWorktree?: Record<string, LayoutNode>;
   activeGroupIdByWorktree?: Record<string, string>;
};
// Only the shape of the room matters here: which side of a tile is cut in two. It is what a window of 1280 px leaves beside the
// list, where three tiles fit abreast; a fourth would close the list, so a tab that needs one stays on the shelf.
// VI: Ở đây chỉ cần hình dạng của chỗ trống: để biết ô bị chia theo chiều nào. Đó là chỗ còn lại cạnh danh sách trong cửa sổ 1280 px,
// VI: đủ cho ba ô nằm ngang; ô thứ tư sẽ làm danh sách đóng lại, nên tab cần tới nó thì ở trong khay.
const ABREAST = 3;
const box = { left: 0, top: 0, width: 1000, height: 700 };

export function readSession(saved: WorkspaceSession & Groups, kept: Record<string, Tiles>): WorkspaceSession & { tiles: Record<string, Tiles> } {
   const { groupsByWorktree = {}, layoutByWorktree = {}, activeGroupIdByWorktree = {}, ...session } = saved;
   const tiles = { ...kept };
   const activeTabByWorktree = { ...session.activeTabByWorktree };
   for (const [id, groups] of Object.entries(groupsByWorktree)) {
      const tabs = session.tabsByWorktree[id] ?? [];
      const inFront = (groupId?: string) => tabs.find((tab) => tab.id === groups.find((group) => group.id === groupId)?.activeTabId)?.id;
      const front = inFront(activeGroupIdByWorktree[id]) ?? inFront(groups[0]?.id);
      activeTabByWorktree[id] = front ?? null;
      // A bot's own terminals have no tiles: its page shows them. VI: Terminal riêng của bot không có ô: trang của bot hiện chúng.
      if (id.startsWith('bot::') || !tabs.length) continue;
      tiles[id] ??= laidOut(tabs.toSorted((a, b) => b.createdAt - a.createdAt).map((tab) => tab.id), layoutByWorktree[id] && renameLeaves(layoutByWorktree[id], inFront), front);
      activeTabByWorktree[id] = isEmpty(tiles[id].active) ? null : tiles[id].active;
   }
   return { ...session, ptyIdByTabId: session.ptyIdByTabId ?? {}, activeTabByWorktree, tiles };
}

function laidOut(newest: string[], split: LayoutNode | undefined, front: string | undefined): Tiles {
   let root: LayoutNode = split ?? { type: 'leaf', id: front ?? newest[0]! };
   const active = front ?? leaves(root)[0]!;
   for (const id of leaves(root).reverse()) if (leaves(root).length > MOST_TILES && id !== active) root = dropLeaf(root, id)!;
   for (const id of newest) {
      if (leaves(root).length >= MOST_TILES) break;
      const next = show({ root, active }, id, { isDocument: () => false, box }).root;
      if (across(next) <= Math.max(ABREAST, across(root))) root = next;
   }
   return { root, active };
}
