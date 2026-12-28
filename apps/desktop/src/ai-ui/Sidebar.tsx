// What the list on the left is made of (DeskList.tsx): a project's line, and what a worktree shows and
// can do. VI: Những phần làm nên danh sách bên trái (DeskList.tsx): dòng của một dự án, và những gì một worktree
// VI: hiện cũng như làm được.
import {
   ChevronRight,
   Ellipsis,
   Eraser,
   FolderGit2,
   FolderOpen,
   GitBranch,
   GitFork,
   GitMerge,
   GitPullRequest,
   Github,
   Globe,
   Link2,
   PackageCheck,
   Plus,
   Trash2,
   SlidersHorizontal,
   X,
} from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Repo, Tab, Worktree } from '../ai/types';
import { api } from './api';
import { usePrompts, useShells } from './commands';
import { settleEdits } from './edits';
import { tabsByDesk } from './desk-of';
import { addRepo, allWorktrees, closeTab, linkOf, refresh, selectWorktree, setListing, showProblem, toggleFolded, useApp, useSay } from './store';
import { CheckGlyph, checksSummary } from './RightPanels';
import {
   Button,
   cn,
   Dialog,
   IconButton,
   MenuItem,
   MenuLabel,
   Popover,
} from './ui';

// A project just added is where the person wants to be: its desk, empty, offers what to open first.
// VI: Dự án vừa thêm là nơi người dùng muốn tới: bàn của nó, còn trống, gợi ý mở gì trước.
// Reading a project can take a while: whoever went on to something else meanwhile, such as a half-filled form, stays there.
// VI: Đọc một dự án có thể lâu: ai đã sang việc khác trong lúc đó, như một form điền dở, thì ở nguyên đó.
const here = () => {
   const { view, activeWorktreeId } = useApp.getState();
   return document.querySelector('[aria-modal]') ? undefined : `${view} ${activeWorktreeId}`;
};
export const addProject = (from = here()) => addRepo().then((repo) => {
   if (!repo) return;
   const own = allWorktrees().filter(({ repoId }) => repoId === repo.id);
   const main = own.find(({ isMainWorktree }) => isMainWorktree) ?? own[0];
   if (main && from && from === here()) selectWorktree(main.id);
}).catch(showProblem);

// A section or project title that folds what is under it, as Orca's "Projects >": the
// chevron points right while folded and down while open, and the choice is kept with the listing.
// VI: Tiêu đề nhóm hoặc dự án thu gọn phần bên dưới, như "Projects >" của Orca: mũi tên chỉ
// VI: sang phải khi thu gọn, xuống khi mở, và lựa chọn được lưu cùng listing.
export function Fold({ id, folded, children }: { id: string; folded: boolean; children: React.ReactNode }) {
   return (
      <button
         type="button"
         data-fold={id}
         aria-expanded={!folded}
         onClick={() => toggleFolded(id)}
         className="flex min-w-0 flex-1 items-center gap-1 text-left hover:text-foreground"
      >
         {children}
         <ChevronRight className={cn('size-3 shrink-0', !folded && 'rotate-90')} />
      </button>
   );
}

// "Display options", as prototype v3's sliders button beside Projects: the order of worktrees and
// whether each project's main worktree shows. VI: "Tuỳ chọn hiển thị", như nút thanh trượt cạnh Projects của
// VI: prototype v3: thứ tự worktree và có hiện worktree chính của từng dự án không.
export function ListingOptions() {
   const say = useSay();
   const listing = useApp((state) => state.listing);
   const [open, setOpen] = useState(false);
   const sorts = [
      { value: 'default', vi: 'Mặc định', en: 'Default' },
      { value: 'recent', vi: 'Hoạt động gần nhất', en: 'Most recent' },
      { value: 'name', vi: 'Theo tên', en: 'By name' },
   ] as const;
   return (
      <span className="relative">
         <IconButton label={say({ vi: 'Tuỳ chọn hiển thị', en: 'Display options' })} onClick={() => setOpen(!open)}>
            <SlidersHorizontal />
         </IconButton>
         <Popover open={open} onClose={() => setOpen(false)} className="top-7 right-0">
            <MenuLabel>{say({ vi: 'Sắp xếp worktree', en: 'Sort worktrees' })}</MenuLabel>
            {sorts.map((sort) => (
               <MenuItem key={sort.value} onClick={() => setListing({ sort: sort.value })} hint={listing.sort === sort.value ? '✓' : undefined}>
                  {say(sort)}
               </MenuItem>
            ))}
            <MenuLabel>{say({ vi: 'Hiển thị', en: 'Show' })}</MenuLabel>
            <MenuItem onClick={() => setListing({ hideMain: !listing.hideMain })} hint={listing.hideMain ? undefined : '✓'}>
               {say({ vi: 'Worktree chính của dự án', en: 'Each project’s main worktree' })}
            </MenuItem>
         </Popover>
      </span>
   );
}

// The main worktree first, then the order the person chose. VI: Worktree chính trước, rồi theo thứ tự người dùng chọn.
export function inOrder(worktrees: Worktree[], { sort, hideMain }: { sort: 'default' | 'recent' | 'name'; hideMain: boolean }) {
   const label = (one: Worktree) => (one.displayName || one.name).toLowerCase();
   return worktrees
      .filter((one) => !(hideMain && one.isMainWorktree))
      .sort(
         (one, other) =>
            Number(other.isMainWorktree) - Number(one.isMainWorktree) ||
            (sort === 'recent' ? (other.lastActivityAt ?? 0) - (one.lastActivityAt ?? 0) : sort === 'name' ? label(one).localeCompare(label(other)) : 0)
      );
}

// A project's line: its picture, its name, which folds what is under it, a new worktree and the project's menu.
// VI: Dòng của một dự án: ảnh, tên (bấm để thu gọn phần bên dưới), tạo worktree mới và menu của dự án.
export function ProjectHead({ repo, worktrees, githubOwner, folded }: { repo: Repo; worktrees: Worktree[]; githubOwner?: string; folded: boolean }) {
   const say = useSay();
   const [menu, setMenu] = useState(false);
   const [avatarFailed, setAvatarFailed] = useState(false);
   const connection = useApp((state) => state.settings?.flowie);
   const link = linkOf(repo, connection);
   const mergedCount = useApp((state) => worktrees.filter(({ id }) => state.merged.includes(id)).length);
   return (
      <div className="group/project flex h-[30px] items-center gap-2 px-2.5 text-[13px] font-semibold">
         {githubOwner && !avatarFailed ? (
            // The owner's GitHub picture, as Orca shows it; the globe again when offline.
            // VI: Ảnh GitHub của owner, như Orca hiện; quay lại quả địa cầu khi offline.
            <img
               src={`https://avatars.githubusercontent.com/${githubOwner}?s=64`}
               alt=""
               className="size-[15px] rounded-[3px]"
               onError={() => setAvatarFailed(true)}
            />
         ) : repo.kind === 'git' ? (
            <Globe className="size-[15px]" style={{ color: repo.badgeColor }} />
         ) : (
            <FolderOpen className="size-[15px]" style={{ color: repo.badgeColor }} />
         )}
         <Fold id={repo.id} folded={folded}>
            <span className="min-w-0 truncate">{repo.displayName}</span>
         </Fold>
         <span className="relative flex opacity-0 group-hover/project:opacity-100">
            <IconButton
               label={say({ vi: 'Tạo worktree', en: 'New worktree' })}
               onClick={() => useApp.setState({ create: { open: true, repoId: repo.id } })}
            >
               <Plus />
            </IconButton>
            <IconButton label="Project actions" onClick={() => setMenu(true)}>
               <Ellipsis />
            </IconButton>
            <Popover open={menu} onClose={() => setMenu(false)} className="top-7 right-0 w-56">
               {connection && (
                  <MenuItem
                     onClick={() => {
                        setMenu(false);
                        useApp.setState({ linking: { repoId: repo.id } });
                     }}
                  >
                     <Link2 />
                     {link ? say({ vi: `Flowie: ${link.name}…`, en: `Flowie: ${link.name}…` }) : say({ vi: 'Liên kết dự án Flowie…', en: 'Link a Flowie project…' })}
                  </MenuItem>
               )}
               {repo.kind === 'git' && (
                  <MenuItem
                     onClick={() => {
                        setMenu(false);
                        useApp.setState({ preparing: repo.id });
                     }}
                     hint={repo.prepare ? '✓' : undefined}
                  >
                     <PackageCheck />
                     {say({ vi: 'Chuẩn bị worktree mới…', en: 'Set up new worktrees…' })}
                  </MenuItem>
               )}
               <MenuItem
                  disabled={!mergedCount}
                  hint={mergedCount || undefined}
                  onClick={() => {
                     setMenu(false);
                     useApp.setState({ cleaning: repo.id });
                  }}
               >
                  <Eraser />
                  {say({ vi: 'Dọn các worktree đã merge', en: 'Clean up merged worktrees' })}
               </MenuItem>
               <MenuItem
                  onClick={() => {
                     setMenu(false);
                     void api.repos.remove(repo.id).then(refresh, showProblem);
                  }}
               >
                  <Trash2 />
                  {say({ vi: 'Bỏ dự án khỏi danh sách', en: 'Remove project' })}
               </MenuItem>
            </Popover>
         </span>
      </div>
   );
}

// Worktrees made by other tools, kept out of the list until asked for. VI: Worktree do công cụ khác tạo, không nằm trong danh sách cho tới khi được yêu cầu.
export function Found({ repoId, count, open, onToggle }: { repoId: string; count: number; open: boolean; onToggle: () => void }) {
   const say = useSay();
   return (
      <div className="flex items-center gap-1 px-2.5 py-1 text-xs text-muted-foreground">
         <button type="button" aria-expanded={open} className="flex flex-1 items-center gap-1 text-left hover:text-foreground" onClick={onToggle}>
            {say({ vi: `Đang ẩn ${count} worktree tìm thấy`, en: `Hiding ${count} discovered worktree${count > 1 ? 's' : ''}` })}
            <ChevronRight className={cn('size-3', open && 'rotate-90')} />
         </button>
         <IconButton label={say({ vi: 'Giữ ẩn', en: 'Keep hidden' })} className="size-5" onClick={() => void api.repos.hideFound(repoId).then(refresh, showProblem)}>
            <X />
         </IconButton>
      </div>
   );
}

// The open pull request of a worktree and how its checks stand. VI: Pull request đang mở của worktree và tình trạng check của nó.
export function PullBadge({ worktreeId }: { worktreeId: string }) {
   const pull = useApp((state) => state.pullRequests[worktreeId]);
   const summary = checksSummary(pull);
   return (
      <>
         {pull?.pr && pull.pr.state !== 'closed' && pull.pr.state !== 'merged' && (
            <span
               data-card-pr={pull.pr.number}
               title={`${pull.pr.title}${summary.text ? ` · ${summary.text}` : ''}`}
               className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[5px] border border-border px-1.5 text-2xs text-muted-foreground"
            >
               #{pull.pr.number}
               {summary.state !== 'none' && <CheckGlyph state={summary.state} />}
            </span>
         )}
      </>
   );
}

// Closes every tab of a desk, unless the person keeps an edit they have not saved. VI: Đóng mọi tab của một bàn, trừ khi người dùng giữ lại phần sửa chưa lưu.
const closeAll = async (tabs: Tab[]) => {
   if (await settleEdits(tabs.map(({ id }) => id))) for (const tab of tabs) closeTab(tab);
};
// The tabs that closing would stop: agents in a terminal, chats at work, and terminals whose command runs or whose shell does not
// say. A command counts from its first moment here; `usePrompts` learns of it half a second later.
// VI: Các tab mà việc đóng sẽ làm dừng: agent trong terminal, chat đang làm, và terminal đang chạy lệnh hoặc shell không báo. Ở đây
// VI: lệnh được tính ngay từ lúc bắt đầu; `usePrompts` nửa giây sau mới biết.
export const running = (tabs: Tab[]) => {
   const { agentStatus } = useApp.getState();
   return tabs.filter(({ id, contentType, launchAgent }) =>
      contentType === 'terminal'
         ? launchAgent || agentStatus[`${id}:main`] || !usePrompts.getState()[id] || useShells.getState()[id]?.state === 'working'
         : contentType === 'agent-session' && ['working', 'blocked', 'waiting'].includes(agentStatus[`${id}:main`]?.state ?? '')
   );
};

// What can be done with a desk: with its worktree, when it has one, and with its open tabs.
// VI: Những việc làm được với một bàn: với worktree của nó, khi có, và với các tab đang mở.
export function DeskMenu({ id, name, worktree }: { id: string; name: string; worktree?: Worktree }) {
   const [menu, setMenu] = useState(false);
   const [ask, setAsk] = useState<DeskAsk>();
   return (
      <>
         <IconButton
            label={worktree ? 'Worktree actions' : 'Desk actions'}
            className="size-5"
            onClick={() => setMenu(true)}
         >
            <Ellipsis />
         </IconButton>
         <Popover
            open={menu}
            onClose={() => setMenu(false)}
            className="top-6 right-0 w-56"
         >
            <DeskItems id={id} worktree={worktree} onPick={() => setMenu(false)} onAsk={setAsk} />
         </Popover>
         <DeskQuestion name={name} worktree={worktree} ask={ask} onClose={() => setAsk(undefined)} />
      </>
   );
}

// What a desk's menu asks before it acts; asked outside the menu, which is closed by then.
// VI: Điều menu của bàn hỏi trước khi làm; hỏi bên ngoài menu, vì lúc đó menu đã đóng.
export type DeskAsk = 'parent' | { tabs: Tab[]; running: number };
export function DeskItems({ id, worktree, onPick, onAsk }: { id: string; worktree?: Worktree; onPick: () => void; onAsk: (ask: DeskAsk) => void }) {
   const say = useSay();
   const tabs = useApp((state) => tabsByDesk(state)[id]);
   return (
      <>
         {!!tabs?.length && (
            <MenuItem
               hint={tabs.length}
               onClick={() => {
                  onPick();
                  const stops = running(tabs).length;
                  if (stops) onAsk({ tabs, running: stops });
                  else void closeAll(tabs);
               }}
            >
               <X />
               {say({ vi: 'Đóng mọi tab của bàn này', en: 'Close all tabs of this desk' })}
            </MenuItem>
         )}
         {worktree && <WorktreeItems worktree={worktree} onPick={onPick} onChoose={() => onAsk('parent')} />}
      </>
   );
}

export function DeskQuestion({ name, worktree, ask, onClose }: { name: string; worktree?: Worktree; ask?: DeskAsk; onClose: () => void }) {
   const say = useSay();
   const closing = ask === 'parent' ? undefined : ask;
   return (
      <>
         {/* On the page itself: the row that holds this menu fades out when the pointer leaves it. VI: Đặt ngay trên trang: dòng chứa menu này mờ đi khi con trỏ rời khỏi nó. */}
         {worktree && ask === 'parent' && createPortal(<ChooseParent worktree={worktree} onClose={onClose} />, document.body)}
         {closing && createPortal(
            <Dialog open onClose={onClose} width="w-[420px]">
               <h2 className="m-0 text-lg font-semibold">{say({ vi: `Đóng ${closing.tabs.length} tab của ${name}?`, en: `Close ${closing.tabs.length} tab${closing.tabs.length === 1 ? '' : 's'} of ${name}?` })}</h2>
               <p className="m-0 text-muted-foreground">
                  {say({
                     vi: `${closing.running} terminal hoặc chat ở đây còn đang chạy và sẽ bị dừng.`,
                     en: closing.running === 1 ? 'A terminal or chat here is still running and will be stopped.' : `${closing.running} terminals or chats here are still running and will be stopped.`,
                  })}
               </p>
               <div className="flex justify-end gap-2">
                  <Button onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
                  <Button
                     primary
                     onClick={() => {
                        onClose();
                        void closeAll(closing.tabs);
                     }}
                     className="bg-destructive! text-background hover:bg-destructive/90!"
                  >
                     {say({ vi: 'Dừng và đóng hết', en: 'Stop and close all' })}
                  </Button>
               </div>
            </Dialog>,
            document.body
         )}
      </>
   );
}

function WorktreeItems({ worktree, onPick, onChoose }: { worktree: Worktree; onPick: () => void; onChoose: () => void }) {
   const say = useSay();
   return (
      <>
         <MenuItem
            onClick={() => {
               onPick();
               void api.worktrees.openFolder(worktree.id).catch(showProblem);
            }}
         >
            <FolderGit2 />
            {say({ vi: 'Mở thư mục', en: 'Open folder' })}
         </MenuItem>
         <MenuItem
            onClick={() => {
               onPick();
               useApp.setState({
                  create: {
                     open: true,
                     repoId: worktree.repoId,
                     parentWorktreeId: worktree.id,
                  },
               });
            }}
         >
            <GitFork />
            {say({ vi: 'Tạo worktree con…', en: 'New child worktree…' })}
         </MenuItem>
         <MenuItem
            onClick={() => {
               onPick();
               onChoose();
            }}
         >
            <GitFork />
            {say({ vi: 'Đặt worktree cha…', en: 'Set Parent Worktree…' })}
         </MenuItem>
         {worktree.parentWorktreeId && (
            <MenuItem
               onClick={() => {
                  onPick();
                  void api.worktrees
                     .setParent(worktree.id, null)
                     .then(refresh, showProblem);
               }}
            >
               <GitFork />
               {say({ vi: 'Bỏ khỏi worktree cha', en: 'Remove from Parent' })}
            </MenuItem>
         )}
         {worktree.parentWorktreeId && (
            <MenuItem
               onClick={() => {
                  onPick();
                  selectWorktree(worktree.parentWorktreeId!);
               }}
            >
               <FolderGit2 />
               {say({ vi: 'Mở worktree cha', en: 'Open Parent Worktree' })}
            </MenuItem>
         )}
         <MenuItem
            disabled={worktree.isMainWorktree}
            onClick={() => {
               onPick();
               useApp.setState({ removing: worktree.id });
            }}
         >
            <Trash2 />
            {say({ vi: 'Xoá worktree…', en: 'Delete worktree…' })}
         </MenuItem>
      </>
   );
}

// Orca's merged mark: a purple merge icon when the worktree's pull request is merged
// or its branch is in the default branch with nothing to lose (`safe`, which "Clean up merged worktrees"
// offers). It opens "Reviews": the pull request's title, linking to it, and "PR #n · owner/repo"; a merged
// branch without a pull request says so instead.
// VI: Dấu đã merge của Orca: icon merge màu tím khi pull request của worktree đã merge hoặc nhánh
// VI: đã nằm trong nhánh mặc định mà không có gì để mất (`safe`, thứ "Dọn các worktree đã merge" đề xuất). Bấm mở "Reviews":
// VI: tiêu đề pull request, dẫn tới nó, và "PR #n · owner/repo"; nhánh đã merge mà không có pull request thì nói vậy.
export function MergedMark({ worktreeId, safe }: { worktreeId: string; safe: boolean }) {
   const say = useSay();
   const view = useApp((state) => state.pullRequests[worktreeId]);
   const [open, setOpen] = useState(false);
   const [menu, setMenu] = useState(false);
   const pr = view?.pr?.state === 'merged' ? view.pr : undefined;
   const repo = pr && /github\.com\/([^/]+\/[^/]+)\/pull\//i.exec(pr.url)?.[1];
   const label = say({ vi: 'Đã merge', en: 'Merged' });
   // Hovering opens it as Orca does; leaving the icon and its popover closes it unless its menu is open.
   // VI: Rê chuột vào thì mở như Orca; rời icon và popover thì đóng, trừ khi menu của nó đang mở.
   return (
      <span
         className="relative shrink-0"
         onClick={(event) => event.stopPropagation()}
         onMouseEnter={() => setOpen(true)}
         onMouseLeave={() => !menu && setOpen(false)}
      >
         <button
            type="button"
            data-card-merged={safe ? '' : undefined}
            aria-label={label}
            title={label}
            onClick={() => setOpen(true)}
            className="flex size-5 items-center justify-center rounded-md bg-foreground/6 text-[#a371f7] hover:bg-foreground/12"
         >
            <GitMerge className="size-3.5" />
         </button>
         <Popover open={open} onClose={() => setOpen(false)} className="top-5 right-0 w-60 p-2">
            <div className="flex items-center gap-1.5 px-1 pb-1.5 text-2xs font-semibold tracking-wide text-muted-foreground uppercase">
               <GitPullRequest className="size-3" />
               Reviews · {pr ? 1 : 0}
            </div>
            {pr ? (
               <div data-merged-pr={pr.number} className="flex gap-2 rounded-md px-1 py-1 hover:bg-foreground/5">
                  <GitMerge className="mt-0.5 size-3.5 shrink-0 text-[#a371f7]" />
                  <div className="min-w-0 flex-1">
                     <button
                        type="button"
                        title={pr.title}
                        onClick={() => api.app.openLink(pr.url)}
                        className="block w-full truncate text-left text-[13px] font-medium underline"
                     >
                        {pr.title}
                     </button>
                     <div className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Github className="size-3" />
                        PR #{pr.number}
                        {repo ? ` · ${repo}` : ''}
                     </div>
                  </div>
                  <span className="relative self-center">
                     <IconButton label={say({ vi: 'Thao tác pull request', en: 'Pull request actions' })} className="size-5" onClick={() => setMenu(true)}>
                        <Ellipsis />
                     </IconButton>
                     <Popover open={menu} onClose={() => setMenu(false)} className="top-6 right-0 w-48">
                        <MenuItem
                           onClick={() => {
                              setMenu(false);
                              api.app.openLink(pr.url);
                           }}
                        >
                           <Github />
                           {say({ vi: 'Mở trên GitHub', en: 'Open on GitHub' })}
                        </MenuItem>
                        <MenuItem
                           onClick={() => {
                              setMenu(false);
                              void navigator.clipboard.writeText(pr.url);
                           }}
                        >
                           <GitPullRequest />
                           {say({ vi: 'Sao chép link', en: 'Copy link' })}
                        </MenuItem>
                     </Popover>
                  </span>
               </div>
            ) : (
               <p className="m-0 px-1 text-xs text-muted-foreground">
                  {say({
                     vi: 'Nhánh đã merge vào nhánh mặc định; không tìm thấy pull request.',
                     en: 'The branch is merged into the default branch; no pull request was found.',
                  })}
               </p>
            )}
            {safe && (
               <p className="m-0 px-1 pt-1.5 text-xs text-muted-foreground">
                  {say({
                     vi: 'Không còn gì chưa lưu: có thể dọn trong menu … của dự án.',
                     en: "Nothing unsaved: it can be cleaned up from the project's … menu.",
                  })}
               </p>
            )}
            <MenuItem onClick={() => (setOpen(false), useApp.setState({ switching: worktreeId }))}>
               <GitBranch />
               {say({ vi: 'Chuyển nhánh…', en: 'Switch branch…' })}
            </MenuItem>
         </Popover>
      </span>
   );
}

// Picks another worktree of the same project as this one's parent. VI: Chọn worktree khác cùng dự án làm cha.
function ChooseParent({ worktree, onClose }: { worktree: Worktree; onClose: () => void }) {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const others = (
      listings.find(({ repo }) => repo.id === worktree.repoId)?.worktrees ?? []
   ).filter(({ id }) => id !== worktree.id);
   const [parent, setParent] = useState(worktree.parentWorktreeId ?? others[0]?.id ?? '');
   return (
      <Dialog open onClose={onClose} width="w-[420px]">
         <h2 className="m-0 text-lg font-semibold">
            {say({ vi: 'Đặt worktree cha', en: 'Set Parent Worktree' })}
         </h2>
         <select
            aria-label={say({ vi: 'Worktree cha', en: 'Parent worktree' })}
            value={parent}
            onChange={(event) => setParent(event.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2"
         >
            {others.map(({ id, displayName, name }) => (
               <option key={id} value={id}>
                  {displayName || name}
               </option>
            ))}
         </select>
         <div className="flex justify-end gap-2">
            <Button onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button
               primary
               disabled={!parent}
               onClick={() =>
                  void api.worktrees
                     .setParent(worktree.id, parent)
                     .then(refresh)
                     .then(onClose, showProblem)
               }
            >
               {say({ vi: 'Đặt', en: 'Set' })}
            </Button>
         </div>
      </Dialog>
   );
}
