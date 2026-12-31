// Which Git project a flow runs in, where none is at hand: those of the app, or a folder of this computer. In "Give a task" (DTD-2326)
// and on the card in a chat (DTD-2357).
// VI: Quy trình chạy trong dự án Git nào, khi chưa có sẵn dự án: các dự án của app, hoặc một thư mục trên máy. Dùng trong hộp "Giao task"
// VI: (DTD-2326) và trên thẻ trong chat (DTD-2357).
import { FolderGit2, FolderPlus } from 'lucide-react';
import type { Worktree } from '../ai/types';
import { useSay } from './store';
import { cn } from './ui';

const ROW = 'flex h-8 shrink-0 items-center gap-2 rounded-md px-1.5 text-left text-[13px] hover:bg-foreground/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50 aria-disabled:opacity-50';

export function PickProject({ projects, adding, disabled, onPick, onAdd }: { projects: Worktree[]; adding: boolean; disabled?: boolean; onPick: (id: string) => void; onAdd: () => void }) {
   const say = useSay();
   return (
      <div className="flex flex-col">
         {!!projects.length && (
            <div className="-mx-1.5 flex max-h-40 flex-col overflow-y-auto [scrollbar-width:thin]">
               {projects.map(({ id, displayName, name, path }) => (
                  <button key={id} type="button" title={path} disabled={disabled || adding} onClick={() => onPick(id)} className={ROW}>
                     <FolderGit2 className="size-4 shrink-0 text-muted-foreground" /><span className="truncate">{displayName || name}</span>
                  </button>
               ))}
            </div>
         )}
         {/* Not `disabled` while adding, which would drop the keys from it. VI: Không dùng `disabled` khi đang thêm, vì như vậy nút sẽ mất bàn phím. */}
         <button type="button" disabled={disabled} aria-disabled={adding} onClick={onAdd} className={cn(ROW, '-mx-1.5')}>
            <FolderPlus className="size-4 shrink-0 text-muted-foreground" />
            {adding ? say({ vi: 'Đang thêm…', en: 'Adding…' }) : say({ vi: 'Thêm dự án trên máy…', en: 'Add a project from this computer…' })}
         </button>
      </div>
   );
}
