// The files a file tile went through (DTD-2157), for Back and Forward: each with how it was seen and where it was read.
// Kept in this window only, by tab, so it is still there after the tile moves.
// VI: Các file mà một ô file đã đi qua (DTD-2157), cho Lùi và Tới: mỗi file kèm kiểu xem và chỗ đang đọc. Chỉ giữ trong cửa sổ này,
// VI: theo tab, nên ô đổi chỗ vẫn còn.
import { create } from 'zustand';
import type { Tab } from '../ai/types';
import type { Caret, Place } from './FileCode';
import { settleEdits } from './edits';
import { patchTab } from './store';

// `page` is how far the drawn Markdown was scrolled. VI: `page` là trang Markdown đã cuộn tới đâu.
export type Stop = { path: string; source: boolean; caret: Caret; place: Place; page: number };
type Trail = { back: Stop[]; ahead: Stop[]; here?: Stop };
const NONE: Trail = { back: [], ahead: [] };
const MOST = 100;

export const useVisits = create<Record<string, Trail>>(() => ({}));
export const trailOf = (id: string) => useVisits.getState()[id] ?? NONE;

const show = (tab: Tab, trail: Trail, path: string, location?: Tab['location']) => {
   useVisits.setState({ [tab.id]: trail });
   patchTab(tab.worktreeId, tab.id, { path, label: path.split('/').pop()!, location });
};

// Unsaved words are asked about first, as when the tab closes. VI: Chữ chưa lưu thì hỏi trước, như khi đóng tab.
export async function goTo(tab: Tab, from: Stop, { path, line, column }: { path: string; line?: number; column?: number }) {
   const location = line ? { line, column } : undefined;
   if (path === from.path) return location && patchTab(tab.worktreeId, tab.id, { location });
   if (!(await settleEdits([tab.id]))) return;
   show(tab, { back: [...trailOf(tab.id).back, from].slice(-MOST), ahead: [] }, path, location);
}

export async function goBack(tab: Tab, from: Stop, by: 'back' | 'ahead') {
   const trail = trailOf(tab.id);
   const here = trail[by].at(-1);
   if (!here || !(await settleEdits([tab.id]))) return;
   const other = by === 'back' ? 'ahead' : 'back';
   show(tab, { ...trail, [by]: trail[by].slice(0, -1), [other]: [...trail[other], from], here }, here.path);
}
