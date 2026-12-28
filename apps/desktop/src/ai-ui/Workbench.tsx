// The tiles of a worktree over its shelf, and every pane they show. VI: Các ô của một worktree nằm trên khay của nó, và mọi pane mà chúng hiện.
import { Shelf } from './Desks';
import { Panes } from './Panes';
import { PrepareBar } from './Prepare';
import { useApp } from './store';
import { TileBoard } from './TileBoard';

// `desk` is the desk in sight, if any. VI: `desk` là bàn đang thấy, nếu có.
export function Workbench({ worktreeId, desk }: { worktreeId: string; desk?: string }) {
   const visible = desk === worktreeId;
   // The Dock has the tabs of its desk itself. VI: Thanh Dock tự có các tab của bàn.
   const docked = useApp((state) => state.layout === 'dock');
   return (
      <>
         <div className="absolute inset-0 flex flex-col" style={{ visibility: visible ? 'visible' : 'hidden' }}>
            <div className="relative min-h-0 flex-1">
               <TileBoard worktreeId={worktreeId} visible={visible} />
            </div>
            <PrepareBar worktreeId={worktreeId} />
            {!docked && <Shelf worktreeId={worktreeId} />}
         </div>
         {/* After the tiles, so each pane finds its place on the first draw. VI: Đặt sau các ô, để mỗi pane có chỗ ngay từ lần vẽ đầu. */}
         <Panes worktreeId={worktreeId} desk={desk} />
      </>
   );
}
