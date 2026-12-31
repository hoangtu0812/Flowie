// What became of the desks, one for each branch, that this version made one for each project (upgrade.ts). Shown by itself once, then under
// the gear. VI: Những bàn trước đây theo từng nhánh nay đã về đâu khi mỗi dự án là một bàn (upgrade.ts). Tự hiện một lần, sau đó nằm ở bánh răng.
import { GitBranch } from 'lucide-react';
import { labelOf } from './branch-label';
import { deskFor, tabsByDesk } from './desk-of';
import { useFinished } from './finished';
import { setFilter } from './list-filter';
import { projectsOf } from './project-desks';
import { useApp, useSay } from './store';
import { leaves } from './tiles';
import { Button, Dialog } from './ui';
import { closeUpgrade, oldDesks, useUpgrade } from './upgrade';

export function Upgraded() {
   const open = useUpgrade((state) => state.open);
   const ready = useApp((state) => state.loaded && !!state.listings.length);
   return <Dialog open={open && ready} onClose={closeUpgrade} width="w-[560px]"><Told /></Dialog>;
}

function Told() {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const desks = useApp(tabsByDesk);
   const tiles = useApp((state) => state.tiles);
   const finished = useFinished((state) => state.ids);
   const old = oldDesks();
   const nameOf = (id: string) => labelOf(listings, id)?.text ?? id.split(/[\\/]/).pop()!;
   const rows = projectsOf(listings).map(({ id, name }) => ({ id, name, from: old.filter((one) => deskFor(useApp.getState(), one) === id) })).filter(({ from }) => from.length);
   const count = rows.reduce((sum, { from }) => sum + from.length, 0);
   // A chat of a branch that had a desk of its own, one that no tile shows first: that is what a person misses.
   // VI: Một chat ở nhánh từng có bàn riêng, ưu tiên chat không nằm trong ô nào: đó là thứ người dùng không thấy đâu.
   const showMe = () => {
      const shown = new Set(Object.values(tiles).flatMap(({ root }) => leaves(root)));
      const chats = Object.values(desks).flat().filter(({ chatId, worktreeId }) => chatId && old.includes(worktreeId) && labelOf(listings, worktreeId)?.main === false);
      const one = chats.find(({ id }) => !shown.has(id)) ?? chats[0];
      closeUpgrade();
      useApp.setState({ sidebarOpen: true });
      if (one) setFilter(labelOf(listings, one.worktreeId)!.branch, [one.id]);
   };
   return (
      <div data-upgraded className="contents">
         <h2 className="m-0 text-lg font-semibold">{say({ vi: 'Mỗi dự án giờ là một bàn', en: 'Each project is now one desk' })}</h2>
         <p className="m-0 text-muted-foreground">
            {say({
               vi: `Trước đây mỗi nhánh là một bàn. Giờ ${count} bàn cũ đã gom về ${rows.length} dự án. Không chat hay terminal nào bị đóng; những gì đang chạy vẫn chạy.`,
               en: `Each branch used to be a desk. Your ${count} old desk${count === 1 ? ' is' : 's are'} now ${rows.length} project${rows.length === 1 ? '' : 's'}. No chat or terminal was closed; what was running still runs.`,
            })}
         </p>
         <ul className="m-0 max-h-[330px] list-none overflow-auto rounded-[9px] border border-border px-2.5 py-2">
            {rows.map(({ id, name, from }) => {
               const tabs = desks[id] ?? [];
               const placed = new Set(tiles[id] ? leaves(tiles[id].root) : []);
               const done = tabs.filter((tab) => finished.has(tab.id)).length;
               const on = tabs.filter((tab) => placed.has(tab.id)).length;
               const away = tabs.length - on - done;
               return (
                  <li key={id} data-came-from={from.length} className="py-[7px] not-last:border-b not-last:border-border">
                     <div className="flex items-center gap-2">
                        <b className="min-w-0 flex-1 truncate font-semibold">{name}</b>
                        <span className="shrink-0 text-[12.5px] text-muted-foreground">{say({ vi: `${on} tab ở ô · ${away} ở khay${done ? ` · ${done} chat đã xong` : ''}`, en: `${on} in tiles · ${away} on the shelf${done ? ` · ${done} finished` : ''}` })}</span>
                     </div>
                     <div className="mt-[5px] flex flex-wrap gap-1">
                        {from.map((one) => <span key={one} className="inline-flex h-[22px] max-w-full items-center gap-1 rounded-md border border-border px-[7px] text-xs"><GitBranch className="size-3 shrink-0" /><span className="truncate">{nameOf(one)}</span></span>)}
                     </div>
                  </li>
               );
            })}
         </ul>
         <p className="m-0 text-[12.5px] text-muted-foreground">
            {say({
               vi: 'Tên bàn cũ giờ là nhãn nhánh trên từng chat. Gõ tên đó vào ô lọc là thấy lại chat. Mở lại bảng này ở bánh răng, mục “Bàn cũ của tôi ở đâu?”.',
               en: 'The name of an old desk is now the branch label on each chat. Type it in the filter to find the chat. This note is kept under the gear, “Where are my old desks?”.',
            })}
         </p>
         <div className="flex justify-end gap-2">
            <Button onClick={closeUpgrade}>{say({ vi: 'Đã hiểu', en: 'Got it' })}</Button>
            <Button primary onClick={showMe}>{say({ vi: 'Chỉ cho tôi', en: 'Show me' })}</Button>
         </div>
      </div>
   );
}
