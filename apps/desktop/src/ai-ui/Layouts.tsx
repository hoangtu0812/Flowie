// The three looks of the window (DTD-2158): loose tiles, joined tiles, and the sessions listed at the side in place of the tabs on
// top. Kept on this computer; which tiles there are, and where, is the same in all three.
// VI: Ba kiểu của cửa sổ (DTD-2158): ô rời, ô liền khối, và các phiên liệt kê ở bên cạnh thay cho hàng tab phía trên. Lưu trên máy
// VI: này; có những ô nào và nằm ở đâu thì giống nhau ở cả ba kiểu.
import { Grid2x2, LayoutGrid, PanelLeft } from 'lucide-react';
import { chooseLayout, useApp, useSay } from './store';
import { Views } from './Tile';
import type { Layout } from './tiles';

// Also for the search box of Settings. VI: Cũng dùng cho ô tìm của Settings.
export const LAYOUT_TEXT = {
   layout: { vi: 'Bố cục', en: 'Layout' },
   loose: { vi: 'Ô rời', en: 'Loose tiles' },
   joined: { vi: 'Liền khối', en: 'Joined' },
   side: { vi: 'Tab bên cạnh', en: 'Tabs at the side' },
};
export const LAYOUTS: { id: Layout; name: { vi: string; en: string }; about: { vi: string; en: string }; icon: typeof LayoutGrid }[] = [
   { id: 'loose', name: LAYOUT_TEXT.loose, about: { vi: 'Các ô có khoảng hở và bóng.', en: 'Tiles with gaps between them, and shadows.' }, icon: LayoutGrid },
   { id: 'joined', name: LAYOUT_TEXT.joined, about: { vi: 'Các ô sát nhau, thanh thấp hơn, thêm chỗ cho nội dung.', en: 'Tiles touch and bars are lower, so there is more room for what they show.' }, icon: Grid2x2 },
   { id: 'side', name: LAYOUT_TEXT.side, about: { vi: 'Bỏ hàng tab phía trên. Mỗi phiên là hai dòng ở danh sách bên trái: tên và việc đang làm.', en: 'No tabs on top. Each session is two lines in the list on the left: its name and what it is doing.' }, icon: PanelLeft },
];

export function LayoutChoice({ className }: { className: string }) {
   const say = useSay();
   const layout = useApp((state) => state.layout);
   return (
      <div className={className} data-layout-choice>
         <div className="min-w-[180px] flex-1">
            <b>{say(LAYOUT_TEXT.layout)}</b>
            <div className="text-xs text-muted-foreground">{say(LAYOUTS.find(({ id }) => id === layout)!.about)}</div>
         </div>
         <Views value={layout} options={LAYOUTS.map(({ id, name }) => [id, say(name)] as const)} onChange={chooseLayout} />
      </div>
   );
}
