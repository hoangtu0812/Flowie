// Puts another branch in a worktree's folder (DTD-2133). It never happens by itself: agents and terminals may be at work in that
// folder, and its files change under them, so the person is told how many run there. Git keeps a branch in one folder only; one
// that stands in another worktree leads there.
// VI: Đưa nhánh khác vào thư mục của một worktree (DTD-2133). Không bao giờ tự xảy ra: agent và terminal có thể đang làm việc trong
// VI: thư mục đó và file sẽ đổi ngay lúc chúng làm, nên người dùng được báo có bao nhiêu thứ đang chạy. Git chỉ giữ một nhánh ở một
// VI: thư mục; nhánh đang ở worktree khác thì dẫn tới đó.
import { ArrowUpRight, Check, GitBranch, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Branches } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { goTo } from './Desks';
import { editsIn, settleEdits } from './edits';
import { running } from './Sidebar';
import { refresh, useApp, useSay } from './store';
import { Where } from './Tile';
import { cn, Dialog } from './ui';

export function SwitchBranch() {
   const worktreeId = useApp((state) => state.switching);
   return worktreeId ? <Chooser key={worktreeId} worktreeId={worktreeId} /> : null;
}

function Chooser({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const listing = useApp((state) => state.listings.find(({ worktrees }) => worktrees.some(({ id }) => id === worktreeId)));
   const atWork = useApp((state) => running(state.tabsByWorktree[worktreeId] ?? []).length);
   const [branches, setBranches] = useState<Branches>();
   const [typed, setTyped] = useState('');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   useEffect(() => void api.git.branches(worktreeId).then(setBranches, (cause) => setProblem(reasonOf(cause))), [worktreeId]);

   const now = listing?.worktrees.find(({ id }) => id === worktreeId)?.branch;
   const close = () => !busy && useApp.setState({ switching: undefined });
   const go = async (name: string, create: boolean) => {
      if (busy) return;
      setBusy(true);
      setProblem('');
      try {
         if (!(await settleEdits(editsIn([worktreeId])))) return;
         await api.git.switchBranch(worktreeId, name, create);
         useApp.setState({ switching: undefined });
      } catch (cause) {
         setProblem(reasonOf(cause));
      } finally {
         // Also after a problem: the branch may have changed before it. VI: Cả khi có lỗi: nhánh có thể đã đổi trước đó.
         await refresh();
         setBusy(false);
      }
   };

   const name = typed.trim();
   const all = branches ? [branches.main, ...branches.names.filter((one) => one !== branches.main)].filter((one) => one !== 'HEAD') : [];
   const rows = all
      .filter((one) => one.toLowerCase().includes(name.toLowerCase()))
      .map((one) => {
         const other = listing?.worktrees.find(({ id, branch }) => branch === one && id !== worktreeId);
         return {
            name: one,
            icon: one === now ? <Check /> : other ? <ArrowUpRight /> : <GitBranch />,
            about: one === now
               ? say({ vi: 'đang ở đây', en: 'here now' })
               : other
                 ? say({ vi: `đang mở ở worktree ${other.displayName || other.name}`, en: `open in worktree ${other.displayName || other.name}` })
                 : one === branches!.main ? say({ vi: 'bản mới nhất', en: 'its newest' }) : '',
            run: one === now ? undefined : other ? () => (close(), goTo(other.id)) : () => void go(one, false),
         };
      });
   if (branches && name && !all.includes(name)) {
      rows.push({ name: say({ vi: `Tạo nhánh ${name}`, en: `New branch ${name}` }), icon: <Plus />, about: say({ vi: `từ ${branches.base} mới nhất`, en: `from the newest ${branches.base}` }), run: () => void go(name, true) });
   }
   return (
      <Dialog open onClose={close} width="w-[480px]">
         <h2 className="m-0 text-lg font-semibold">{say({ vi: 'Chuyển nhánh', en: 'Switch branch' })}</h2>
         <Where worktreeId={worktreeId} />
         {!!atWork && (
            <p data-at-work={atWork} className="m-0 text-agent-question">
               {say({
                  vi: `${atWork} terminal hoặc chat đang chạy ở bàn này. File trong thư mục sẽ đổi ngay lúc chúng đang làm.`,
                  en: `${atWork} ${atWork === 1 ? 'terminal or chat is' : 'terminals or chats are'} running on this desk. The files in the folder change while they work.`,
               })}
            </p>
         )}
         <input
            autoFocus
            value={typed}
            disabled={busy}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && name && rows.find(({ run }) => run)?.run!()}
            aria-label={say({ vi: 'Tìm nhánh hoặc tên nhánh mới', en: 'Find a branch, or a new name' })}
            placeholder={say({ vi: 'Tìm nhánh, hoặc gõ tên nhánh mới', en: 'Find a branch, or type a new name' })}
            className="h-9 rounded-md border border-border bg-transparent px-3 text-[13px] outline-none focus:border-ring"
         />
         {problem && <p role="alert" className="m-0 whitespace-pre-wrap text-destructive">{problem}</p>}
         <ul data-branches className="m-0 flex max-h-72 list-none flex-col overflow-auto p-0">
            {rows.map((one) => (
               <li key={one.name}>
                  <button type="button" disabled={busy || !one.run} onClick={one.run} title={one.name} className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] not-disabled:hover:bg-foreground/8 [&_svg]:size-3.5 [&_svg]:shrink-0', busy && 'opacity-60')}>
                     {one.icon}
                     <span className="min-w-0 flex-1 truncate">{one.name}</span>
                     <span className="max-w-[55%] shrink-0 truncate text-xs text-muted-foreground">{one.about}</span>
                  </button>
               </li>
            ))}
         </ul>
         {!branches && !problem && <p className="m-0 text-muted-foreground">…</p>}
      </Dialog>
   );
}
