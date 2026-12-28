// The looks of the window (DTD-2158, DTD-2278): loose tiles, joined tiles, the sessions listed at the side in place of the tabs on top, and
// one bar at the foot in place of the one on top. Kept on this computer; which tiles there are, and where, is the same in all of them.
// VI: Các kiểu của cửa sổ (DTD-2158, DTD-2278): ô rời, ô liền khối, các phiên liệt kê ở bên cạnh thay cho hàng tab phía trên, và một thanh ở
// VI: đáy thay cho thanh trên. Lưu trên máy này; có những ô nào và nằm ở đâu thì giống nhau ở mọi kiểu.
import { Grid2x2, LayoutGrid, PanelBottom, PanelLeft } from 'lucide-react';
import { chooseLayout, useApp, useSay } from './store';
import type { Layout } from './tiles';
import { cn } from './ui';

// Also for the search box of Settings. VI: Cũng dùng cho ô tìm của Settings.
export const LAYOUT_TEXT = {
   layout: { vi: 'Bố cục', en: 'Layout' },
   loose: { vi: 'Ô rời', en: 'Loose tiles' },
   joined: { vi: 'Liền khối', en: 'Joined' },
   side: { vi: 'Tab bên cạnh', en: 'Tabs at the side' },
   dock: { vi: 'Dock', en: 'Dock' },
};
export const LAYOUTS: { id: Layout; name: { vi: string; en: string }; about: { vi: string; en: string }; icon: typeof LayoutGrid }[] = [
   { id: 'loose', name: LAYOUT_TEXT.loose, about: { vi: 'Các ô có khoảng hở và bóng.', en: 'Tiles with gaps between them, and shadows.' }, icon: LayoutGrid },
   { id: 'joined', name: LAYOUT_TEXT.joined, about: { vi: 'Các ô sát nhau, thanh thấp hơn, thêm chỗ cho nội dung.', en: 'Tiles touch and bars are lower, so there is more room for what they show.' }, icon: Grid2x2 },
   { id: 'side', name: LAYOUT_TEXT.side, about: { vi: 'Bỏ hàng tab phía trên. Mỗi phiên là hai dòng ở danh sách bên trái: tên và việc đang làm.', en: 'No tabs on top. Each session is two lines in the list on the left: its name and what it is doing.' }, icon: PanelLeft },
   { id: 'dock', name: LAYOUT_TEXT.dock, about: { vi: 'Không còn thanh phía trên. Bàn, tab, ô lệnh và việc cần bạn nằm ở một thanh dưới đáy.', en: 'No bar on top. Desks, tabs, the command field and what needs you are in one bar at the foot.' }, icon: PanelBottom },
];
// Each look in small: x, y, width, height, corner, and how strong it is drawn. VI: Mỗi kiểu thu nhỏ: x, y, rộng, cao, góc bo và độ đậm.
const SMALL: Record<Layout, [number, number, number, number, number, number][]> = {
   loose: [[4, 4, 92, 5, 2, 0.35], [4, 12, 45, 40, 3, 0.22], [51, 12, 45, 19, 3, 0.22], [51, 33, 45, 19, 3, 0.22]],
   joined: [[0, 0, 100, 7, 0, 0.35], [0, 8, 49.5, 48, 0, 0.22], [50.5, 8, 49.5, 23.5, 0, 0.22], [50.5, 32.5, 49.5, 23.5, 0, 0.22]],
   side: [[4, 4, 22, 48, 2, 0.35], [29, 4, 33, 48, 3, 0.22], [64, 4, 32, 48, 3, 0.22]],
   dock: [[3, 3, 46, 42, 3, 0.22], [51, 3, 46, 20, 3, 0.22], [51, 25, 46, 20, 3, 0.22], [20, 47.5, 60, 6, 2.5, 0.55]],
};

export function LayoutChoice({ className }: { className: string }) {
   const say = useSay();
   const layout = useApp((state) => state.layout);
   return (
      <div className={className} data-layout-choice>
         <div className="min-w-[180px] flex-1">
            <b>{say(LAYOUT_TEXT.layout)}</b>
            <div className="text-xs text-muted-foreground">{say(LAYOUTS.find(({ id }) => id === layout)!.about)}</div>
         </div>
         <div className="grid basis-full grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2.5">
            {LAYOUTS.map(({ id, name }) => (
               <button key={id} type="button" data-layout-pick={id} aria-pressed={id === layout} onClick={() => chooseLayout(id)} className={cn('rounded-[10px] border p-2 text-left focus-visible:outline-2 focus-visible:outline-ring', id === layout ? 'border-hot shadow-[0_0_0_1px_var(--hot)]' : 'border-border hover:border-muted-foreground')}>
                  <svg viewBox="0 0 100 56" fill="currentColor" aria-hidden className="mb-[7px] block w-full rounded-[5px] bg-shell-frame">
                     {SMALL[id].map(([x, y, width, height, rx, opacity], index) => <rect key={index} {...{ x, y, width, height, rx, opacity }} />)}
                  </svg>
                  {say(name)}
               </button>
            ))}
         </div>
      </div>
   );
}
