// The first time each project has one desk (DTD-2401): which old desks went where, read from the copy the store keeps of what was laid
// out before (store.ts). VI: Lần đầu mỗi dự án có một bàn (DTD-2401): bàn cũ nào đi về đâu, đọc từ bản sao mà store giữ của bố cục trước đó
// VI: (store.ts).
import { create } from 'zustand';
import { DESK } from '../ai/types';
import { deskFor } from './desk-of';
import { BEFORE_PROJECTS, useApp } from './store';

const SEEN = 'flowie.developer.before-projects.seen';
const read = (key: string) => {
   try {
      return localStorage.getItem(key);
   } catch {
      return null;
   }
};
// The desks there were before, each a worktree; none when this computer never had them. VI: Các bàn từng có, mỗi bàn là một worktree; không có gì nếu máy này chưa từng có.
export function oldDesks(): string[] {
   try {
      const { tiles, activeTabByWorktree } = JSON.parse(read(BEFORE_PROJECTS) ?? '{}') as { tiles?: object; activeTabByWorktree?: object };
      return [...new Set([...Object.keys(tiles ?? {}), ...Object.keys(activeTabByWorktree ?? {})])].filter((id) => id !== DESK && useApp.getState().deskOfRepo[id.split('::')[0]!]);
   } catch {
      return [];
   }
}

// `moved`: the desks tabs of others came to, said on their shelf until the app closes. VI: `moved`: các bàn vừa nhận tab của bàn khác, được nói trên khay của chúng tới khi đóng app.
export const useUpgrade = create<{ open: boolean; moved: Set<string> }>(() => ({ open: false, moved: new Set() }));
export function tellUpgrade() {
   const state = useApp.getState();
   const moved = new Set(oldDesks().map((id) => [id, deskFor(state, id)] as const).filter(([id, desk]) => desk !== id).map(([, desk]) => desk));
   // Nothing to tell a person whose desks were all main folders: those are where they were. VI: Người chỉ có bàn ở thư mục chính thì không có gì để báo: các bàn đó vẫn ở chỗ cũ.
   if (moved.size && !read(SEEN)) useUpgrade.setState({ open: true, moved });
}
export function closeUpgrade() {
   useUpgrade.setState({ open: false });
   try {
      localStorage.setItem(SEEN, '1');
   } catch {
      // Told again next time. VI: Lần sau sẽ báo lại.
   }
}
