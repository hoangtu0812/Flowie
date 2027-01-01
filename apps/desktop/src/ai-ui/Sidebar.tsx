// What a project of the list on the left can do (DeskList.tsx), and what a worktree of it shows and can do (ProjectDialogs.tsx).
// VI: Những việc làm được với một dự án trong danh sách bên trái (DeskList.tsx), và những gì một worktree của nó hiện cũng như làm được
// VI: (ProjectDialogs.tsx).
import { Brain, Ellipsis, FolderGit2, GitBranch, GitFork, GitMerge, GitPullRequest, Github, Link2, PackageCheck, Plus, SquareTerminal, Trash2, Workflow, X } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { DESK, type Tab, type Worktree } from '../ai/types';
import { api } from './api';
import { usePrompts, useShells } from './commands';
import { settleEdits } from './edits';
import { tabsByDesk } from './desk-of';
import { giveTask } from './flows';
import { chatIn } from './NewChat';
import { openMemory } from './SettingsMemory';
import type { Project } from './project-desks';
import { addRepo, allWorktrees, closeDrawer, closeTab, linkOf, newTab, refresh, selectWorktree, showProblem, useApp, useSay } from './store';
import { CheckGlyph, checksSummary } from './RightPanels';
import {
   Button,
   cn,
   Dialog,
   IconButton,
   MenuItem,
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

// What can be done with a project, for its line in the list and its menu in the Dock. What is asked for one repository is offered for each.
// VI: Những việc làm được với một dự án, dùng cho dòng của nó trong danh sách và menu của nó trong Dock. Việc hỏi theo từng repository thì có một
// VI: mục cho mỗi repository.
export function ProjectItems({ project: { id, repos }, onPick, onAsk }: { project: Project; onPick: () => void; onAsk: (ask: DeskAsk) => void }) {
   const say = useSay();
   const connection = useApp((state) => state.settings?.flowie);
   const merged = useApp((state) => repos.flatMap(({ worktrees }) => worktrees).filter((one) => state.merged.includes(one.id)).length);
   const git = repos.filter(({ repo }) => repo.kind === 'git');
   const act = (run: () => void) => () => {
      onPick();
      run();
   };
   // The repository's name, when there are several to tell apart. VI: Tên repository, khi có nhiều cái cần phân biệt.
   const which = (name: string) => (repos.length > 1 ? <span className="block max-w-28 truncate">{name}</span> : undefined);
   // The one the project goes by last: its desk is the project's until then. VI: Repo đại diện đi sau cùng: tới lúc đó bàn của nó vẫn là bàn của dự án.
   const remove = async () => {
      for (const { repo } of repos.toReversed()) await api.repos.remove(repo.id);
      await refresh();
   };
   return (
      <>
         <MenuItem onClick={act(() => (chatIn(id), closeDrawer()))}><Plus />{say({ vi: 'Chat mới', en: 'New chat' })}</MenuItem>
         <MenuItem onClick={act(() => (selectWorktree(id), closeDrawer(), void newTab(id).catch(showProblem)))}><SquareTerminal />{say({ vi: 'Terminal mới', en: 'New terminal' })}</MenuItem>
         {!!git.length && <MenuItem onClick={act(() => giveTask({ place: id }))}><Workflow />{say({ vi: 'Giao task…', en: 'Give a task…' })}</MenuItem>}
         <Rule />
         <MenuItem onClick={act(() => (openMemory(id), closeDrawer()))}><Brain />{say({ vi: 'Sổ nhớ của dự án…', en: 'This project’s memory…' })}</MenuItem>
         <MenuItem hint={repos.length} onClick={act(() => useApp.setState({ project: { id, show: 'repos' } }))}><FolderGit2 />{say({ vi: 'Các repo của dự án…', en: 'Repos of this project…' })}</MenuItem>
         {!!git.length && (
            <>
               <MenuItem hint={git.reduce((sum, { worktrees }) => sum + worktrees.filter(({ discovered }) => !discovered).length, 0)} onClick={act(() => useApp.setState({ project: { id, show: 'branches' } }))}><GitBranch />{say({ vi: 'Các nhánh của dự án…', en: 'Branches of this project…' })}</MenuItem>
               <MenuItem disabled={!merged} hint={merged || say({ vi: 'chưa có', en: 'none' })} onClick={act(() => useApp.setState({ cleaning: id }))}><GitMerge />{say({ vi: 'Dọn nhánh đã gộp…', en: 'Tidy merged branches…' })}</MenuItem>
            </>
         )}
         {git.map(({ repo }) => <MenuItem key={repo.id} hint={which(repo.displayName) ?? (repo.prepare ? '✓' : undefined)} onClick={act(() => useApp.setState({ preparing: repo.id }))}><PackageCheck />{say({ vi: 'Chuẩn bị worktree mới…', en: 'Set up new worktrees…' })}</MenuItem>)}
         {connection && repos.map(({ repo }) => {
            const link = linkOf(repo, connection);
            return <MenuItem key={repo.id} hint={which(repo.displayName)} onClick={act(() => useApp.setState({ linking: { repoId: repo.id } }))}><Link2 /><span className="min-w-0 truncate">{link ? `Flowie: ${link.name}…` : say({ vi: 'Liên kết dự án Flowie…', en: 'Link a Flowie project…' })}</span></MenuItem>;
         })}
         <Rule />
         <CloseAll id={id} onPick={onPick} onAsk={onAsk} />
         <MenuItem onClick={act(() => void remove().catch((cause) => (showProblem(cause), refresh())).catch(showProblem))}><Trash2 />{say({ vi: 'Bỏ dự án khỏi danh sách', en: 'Remove project' })}</MenuItem>
      </>
   );
}
const Rule = () => <hr className="my-1 border-border" />;

export function ProjectMenu({ project }: { project: Project }) {
   const say = useSay();
   return <Menu label={say({ vi: 'Thao tác dự án', en: 'Project actions' })} name={project.name}>{(pick, ask) => <ProjectItems project={project} onPick={pick} onAsk={ask} />}</Menu>;
}
// The shared desk has only its open tabs to act on. VI: Bàn chung chỉ có các tab đang mở để thao tác.
export function SharedMenu() {
   const say = useSay();
   const some = useApp((state) => !!tabsByDesk(state)[DESK]?.length);
   const name = say({ vi: 'Bàn chung', en: 'Shared desk' });
   return some ? <Menu label={say({ vi: 'Thao tác với Bàn chung', en: 'Shared desk actions' })} name={name} className="opacity-0 group-hover/desk:opacity-100 focus-visible:opacity-100">{(pick, ask) => <CloseAll id={DESK} onPick={pick} onAsk={ask} />}</Menu> : null;
}
function Menu({ label, name, className, children }: { label: string; name: string; className?: string; children: (pick: () => void, ask: (ask: DeskAsk) => void) => React.ReactNode }) {
   const [open, setOpen] = useState(false);
   const [ask, setAsk] = useState<DeskAsk>();
   return (
      // Of its own, so Escape gives the keys back to this button and not to the one before it. VI: Đứng riêng, để Escape trả bàn phím về nút này chứ không về nút trước nó.
      <span className="contents">
         <IconButton label={label} expanded={open} className={cn('size-6 [&_svg]:size-3.5', className)} onClick={() => setOpen(true)}><Ellipsis /></IconButton>
         <Popover open={open} onClose={() => setOpen(false)} className="top-7 right-0 w-64">{children(() => setOpen(false), setAsk)}</Popover>
         <DeskQuestion name={name} ask={ask} onClose={() => setAsk(undefined)} />
      </span>
   );
}

// What a desk's menu asks before it acts; asked outside the menu, which is closed by then.
// VI: Điều menu của bàn hỏi trước khi làm; hỏi bên ngoài menu, vì lúc đó menu đã đóng.
export type DeskAsk = { tabs: Tab[]; running: number };
export function CloseAll({ id, onPick, onAsk }: { id: string; onPick: () => void; onAsk: (ask: DeskAsk) => void }) {
   const say = useSay();
   const tabs = useApp((state) => tabsByDesk(state)[id]);
   return tabs?.length ? (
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
   ) : null;
}

export function DeskQuestion({ name, ask: closing, onClose }: { name: string; ask?: DeskAsk; onClose: () => void }) {
   const say = useSay();
   return (
      <>
         {/* On the page itself: the row that holds this menu fades out when the pointer leaves it. VI: Đặt ngay trên trang: dòng chứa menu này mờ đi khi con trỏ rời khỏi nó. */}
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

export function WorktreeItems({ worktree, onPick, onChoose }: { worktree: Worktree; onPick: () => void; onChoose: () => void }) {
   const say = useSay();
   const isGitWorktree = useApp((state) => state.listings.some(({ repo }) => repo.id === worktree.repoId && repo.kind === 'git'));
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
         {isGitWorktree && (
            <MenuItem onClick={() => (onPick(), useApp.setState({ switching: worktree.id }))}>
               <GitBranch />
               {say({ vi: 'Chuyển nhánh…', en: 'Switch branch…' })}
            </MenuItem>
         )}
         {!worktree.isMainWorktree && (
            <MenuItem
               onClick={() => {
                  onPick();
                  useApp.setState({ removing: worktree.id });
               }}
            >
               <Trash2 />
               {say({ vi: 'Xoá worktree…', en: 'Delete worktree…' })}
            </MenuItem>
         )}
      </>
   );
}

// The merged mark: a purple merge icon when the worktree's pull request is merged
// or its branch is in the default branch with nothing to lose (`safe`, which "Clean up merged worktrees"
// offers). It opens "Reviews": the pull request's title, linking to it, and "PR #n · owner/repo"; a merged
// branch without a pull request says so instead.
// VI: Dấu đã merge: icon merge màu tím khi pull request của worktree đã merge hoặc nhánh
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
   // Hovering opens it; leaving the icon and its popover closes it unless its menu is open.
   // VI: Rê chuột vào thì mở; rời icon và popover thì đóng, trừ khi menu của nó đang mở.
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
export function ChooseParent({ worktree, onClose }: { worktree: Worktree; onClose: () => void }) {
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
