// What a project is made of (DTD-2401): its repositories, which can be brought together or taken apart, and the branches that have a
// worktree. Neither touches a folder on the computer by itself: deleting a worktree goes through the question Flowie always asks.
// VI: Một dự án gồm những gì (DTD-2401): các repository, gom vào hoặc tách ra được, và các nhánh đang có worktree. Không hộp nào tự đụng tới thư mục
// VI: trên máy: xoá worktree vẫn đi qua đúng câu hỏi mà Flowie luôn hỏi.
import { ChevronRight, Ellipsis, FolderGit2, GitBranch, Plus, SquareTerminal, Unlink, X } from 'lucide-react';
import { useState } from 'react';
import type { RepoListing, Worktree } from '../ai/types';
import { api } from './api';
import { labelOf } from './branch-label';
import { chatIn } from './NewChat';
import { projectsOf, type Project } from './project-desks';
import { ChooseParent, MergedMark, PullBadge, WorktreeItems } from './Sidebar';
import { linkOf, newTab, refresh, selectWorktree, showProblem, useApp, useSay } from './store';
import { Button, Dialog, IconButton, Popover } from './ui';

const close = () => useApp.setState({ project: undefined });
const LINE = 'flex min-w-0 items-center gap-2 px-2.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground';

export function ProjectDialogs() {
   const show = useApp((state) => state.project?.show);
   const project = useApp((state) => projectsOf(state.listings).find(({ id, repos }) => id === state.project?.id || repos.some(({ repo }) => state.project?.id.startsWith(`${repo.id}::`))));
   // Another question of Flowie lies over this one, and Escape answers that one only. VI: Một câu hỏi khác của Flowie nằm trên hộp này, và Escape chỉ trả lời câu hỏi đó.
   const asked = useApp((state) => !!(state.removing || state.create.open || state.switching));
   return (
      <Dialog open={!!project} onClose={() => asked || close()} width="w-[560px]">
         {project && (show === 'repos' ? <Repos project={project} /> : <Branches project={project} />)}
      </Dialog>
   );
}

function Repos({ project }: { project: Project }) {
   const say = useSay();
   const projects = useApp((state) => projectsOf(state.listings));
   const connection = useApp((state) => state.settings?.flowie);
   const [busy, setBusy] = useState(false);
   // Those that are the same Flowie project come first; being so never brings them together by itself.
   // VI: Repo cùng dự án Flowie đứng trước; riêng điều đó không bao giờ tự gom chúng lại.
   const linked = new Set(project.repos.flatMap(({ repo }) => linkOf(repo, connection)?.projectId ?? []));
   const near = ({ repos }: Project) => linked.has(linkOf(repos[0]!.repo, connection)?.projectId ?? '');
   const free = projects.filter(({ id, repos }) => id !== project.id && repos.length === 1).toSorted((one, other) => Number(near(other)) - Number(near(one)));
   const change = async (repoId: string, of?: string) => {
      if (busy) return;
      setBusy(true);
      try {
         await api.repos.project(repoId, of);
         await refresh();
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
      }
   };
   return (
      <div data-repos-of={project.id} className="contents">
         <h2 className="m-0 text-lg font-semibold">{say({ vi: `Các repo của ${project.name}`, en: `Repos of ${project.name}` })}</h2>
         <ul className="m-0 max-h-[220px] list-none overflow-auto rounded-[9px] border border-border p-0">
            {project.repos.map(({ repo }) => (
               <li key={repo.id} data-repo={repo.id} className={`${LINE} h-[38px] not-last:border-b not-last:border-border`}>
                  <FolderGit2 />
                  <span className="min-w-0 flex-1 truncate" title={repo.path}>{repo.displayName}</span>
                  {project.repos.length > 1 && <Button className="h-7!" disabled={busy} onClick={() => void change(repo.id)}><Unlink className="size-3.5" />{say({ vi: 'Tách ra', en: 'Take out' })}</Button>}
               </li>
            ))}
         </ul>
         <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{say({ vi: 'Gom thêm repo vào dự án này', en: 'Bring another repo into this project' })}</span>
            <div className="flex max-h-40 flex-wrap gap-[7px] overflow-auto">
               {free.map((one) => <Button key={one.id} className="h-7!" disabled={busy} onClick={() => void change(one.repos[0]!.repo.id, project.repos[0]!.repo.id)}><Plus className="size-3.5" />{one.name}</Button>)}
               {!free.length && <span className="text-[13px] text-muted-foreground">{say({ vi: 'Không còn dự án một repo nào khác.', en: 'There is no other project with one repo.' })}</span>}
            </div>
         </div>
         <p className="m-0 text-[12.5px] text-muted-foreground">{say({ vi: 'Chat và ô đi theo repo của chúng. Thư mục trên máy không đổi.', en: 'Chats and tiles go with their repo. No folder on the computer changes.' })}</p>
         <div className="flex justify-end"><Button primary onClick={close}>{say({ vi: 'Xong', en: 'Done' })}</Button></div>
      </div>
   );
}

function Branches({ project }: { project: Project }) {
   const say = useSay();
   return (
      <div data-branches-of={project.id} className="contents">
         <h2 className="m-0 text-lg font-semibold">{say({ vi: `Các nhánh của ${project.name}`, en: `Branches of ${project.name}` })}</h2>
         <div className="flex max-h-[min(460px,60vh)] flex-col gap-3 overflow-auto">
            {project.repos.map((one) => <RepoBranches key={one.repo.id} listing={one} named={project.repos.length > 1} />)}
         </div>
         <div className="flex justify-end"><Button primary onClick={close}>{say({ vi: 'Xong', en: 'Done' })}</Button></div>
      </div>
   );
}

function RepoBranches({ listing: { repo, worktrees }, named }: { listing: RepoListing; named: boolean }) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const found = worktrees.filter(({ discovered }) => discovered);
   const own = worktrees.filter(({ discovered }) => !discovered).toSorted((one, other) => Number(other.isMainWorktree) - Number(one.isMainWorktree));
   return (
      <section aria-label={repo.displayName} className="flex flex-col gap-1.5">
         {named && <h3 className="m-0 text-[13px] font-semibold">{repo.displayName}</h3>}
         <ul className="m-0 list-none rounded-[9px] border border-border p-0">
            {[...own, ...(open ? found : [])].map((one) => <Branch key={one.id} worktree={one} />)}
         </ul>
         <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {!!found.length && (
               <>
                  <button type="button" aria-expanded={open} className="flex items-center gap-1 hover:text-foreground" onClick={() => setOpen(!open)}>
                     <ChevronRight className={`size-3 ${open ? 'rotate-90' : ''}`} />
                     {say({ vi: `${found.length} worktree do công cụ khác tạo`, en: `${found.length} worktree${found.length === 1 ? '' : 's'} made by other tools` })}
                  </button>
                  <IconButton label={say({ vi: 'Giữ ẩn', en: 'Keep hidden' })} className="size-5" onClick={() => void api.repos.hideFound(repo.id).then(refresh, showProblem)}><X /></IconButton>
               </>
            )}
            <span className="flex-1" />
            {repo.kind === 'git' && <Button className="h-7!" onClick={() => useApp.setState({ create: { open: true, repoId: repo.id } })}><Plus className="size-3.5" />{say({ vi: 'Tạo worktree', en: 'New worktree' })}</Button>}
         </div>
      </section>
   );
}

function Branch({ worktree }: { worktree: Worktree }) {
   const say = useSay();
   const { id, isMainWorktree, displayName, name } = worktree;
   const label = useApp((state) => labelOf(state.listings, id));
   const tabs = useApp((state) => state.tabsByWorktree[id]?.length ?? 0);
   const safe = useApp((state) => state.merged.includes(id));
   const merged = useApp((state) => state.pullRequests[id]?.pr?.state === 'merged');
   const [menu, setMenu] = useState(false);
   const [parent, setParent] = useState(false);
   const branch = label?.branch || displayName || name;
   const go = (act: () => void) => () => {
      close();
      act();
   };
   return (
      <li data-branch-row={id} className={`${LINE} min-h-10 py-1 not-last:border-b not-last:border-border`}>
         <GitBranch />
         <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-mono text-[12.5px]">{branch}</span>
            <span className="truncate text-xs text-muted-foreground">{[isMainWorktree ? say({ vi: 'Thư mục chính', en: 'The main folder' }) : (displayName || name) !== branch && (displayName || name), !!tabs && say({ vi: `${tabs} tab đang mở`, en: `${tabs} tab${tabs === 1 ? '' : 's'} open` })].filter(Boolean).join(' · ')}</span>
         </span>
         <PullBadge worktreeId={id} />
         {!isMainWorktree && (safe || merged) && <MergedMark worktreeId={id} safe={safe} />}
         <IconButton label={say({ vi: `Chat mới ở ${branch}`, en: `New chat on ${branch}` })} className="size-6" onClick={go(() => chatIn(id))}><Plus /></IconButton>
         <IconButton label={say({ vi: `Terminal mới ở ${branch}`, en: `New terminal on ${branch}` })} className="size-6" onClick={go(() => (selectWorktree(id), void newTab(id).catch(showProblem)))}><SquareTerminal /></IconButton>
         <span className="relative">
            <IconButton label={say({ vi: `Thao tác với ${branch}`, en: `Actions for ${branch}` })} className="size-6" onClick={() => setMenu(true)}><Ellipsis /></IconButton>
            <Popover open={menu} onClose={() => setMenu(false)} className="top-6 right-0 w-56">
               <WorktreeItems worktree={worktree} onPick={() => setMenu(false)} onChoose={() => setParent(true)} />
            </Popover>
         </span>
         {parent && <ChooseParent worktree={worktree} onClose={() => setParent(false)} />}
      </li>
   );
}
