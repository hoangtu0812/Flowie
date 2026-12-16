// The right sidebar's panels, as Orca's: Source Control (staged and unstaged changes, commit, push,
// commits on the branch) and Explorer (the worktree's files). A row opens its diff or file as a tab.
// VI: Các panel của cột phải, như của Orca: Source Control (thay đổi đã và chưa stage, commit, push, commit
// VI: trên nhánh) và Explorer (file của worktree). Bấm một dòng để mở diff hay file thành tab.
import {
   ChevronDown,
   ChevronRight,
   File,
   Folder,
   GitBranch,
   GitCommitHorizontal,
   Minus,
   Plus,
   RefreshCw,
   Undo2,
   Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Change, SourceStatus } from '../ai/types';
import { api } from './api';
import { openContentTab, showProblem, useSay } from './store';
import { Button, cn, IconButton } from './ui';

const STATUS_COLOUR: Record<string, string> = {
   'M': 'text-agent-working',
   'A': 'text-added',
   '?': 'text-added',
   'D': 'text-removed',
   'R': 'text-unread',
   'U': 'text-destructive',
};

export function SourceControl({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const [status, setStatus] = useState<SourceStatus>();
   const [message, setMessage] = useState('');
   const [busy, setBusy] = useState(false);
   const load = () => void api.git.status(worktreeId).then(setStatus, showProblem);
   useEffect(() => {
      load();
      const timer = setInterval(load, 5000);
      return () => clearInterval(timer);
   }, [worktreeId]);
   const act = async (work: () => Promise<unknown>) => {
      setBusy(true);
      try {
         await work();
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
         load();
      }
   };
   if (!status) return <p className="m-0 p-3.5 text-muted-foreground">…</p>;
   const nothingStaged = !status.staged.length;
   const commit = () =>
      act(async () => {
         if (nothingStaged)
            await api.git.stage(
               worktreeId,
               status.unstaged.map(({ path }) => path)
            );
         await api.git.commit(worktreeId, message);
         setMessage('');
      });
   return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
         <div className="flex flex-col gap-2 border-b border-border p-3">
            <div className="flex items-center gap-2 text-[12.5px]">
               <GitBranch className="size-[14px] shrink-0" />
               <b className="min-w-0 truncate font-mono font-medium">{status.branch || 'HEAD'}</b>
               <span className="text-added">+{status.branchAdded}</span>
               <span className="text-removed">−{status.branchRemoved}</span>
               <span className="truncate text-muted-foreground">→ {status.base}</span>
               <IconButton
                  label={say({ vi: 'Tải lại', en: 'Refresh' })}
                  onClick={load}
                  className="ml-auto size-6"
               >
                  <RefreshCw />
               </IconButton>
            </div>
            <textarea
               value={message}
               onChange={(event) => setMessage(event.target.value)}
               onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                     event.preventDefault();
                     void commit();
                  }
               }}
               rows={2}
               placeholder={say({
                  vi: 'Nội dung commit (Ctrl+Enter)',
                  en: 'Message (Ctrl+Enter to commit)',
               })}
               className="w-full resize-y rounded-md border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-ring"
            />
            <div className="flex gap-2">
               <Button
                  primary
                  className="flex-1"
                  disabled={busy || !message.trim() || (nothingStaged && !status.unstaged.length)}
                  onClick={() => void commit()}
               >
                  <GitCommitHorizontal className="size-4" />
                  {nothingStaged ? say({ vi: 'Commit tất cả', en: 'Commit all' }) : 'Commit'}
               </Button>
               <Button
                  disabled={busy || (status.hasUpstream && !status.ahead)}
                  onClick={() => void act(() => api.git.push(worktreeId))}
               >
                  <Upload className="size-4" />
                  {status.hasUpstream
                     ? `Push${status.ahead ? ` ${status.ahead}` : ''}`
                     : say({ vi: 'Đẩy nhánh lên', en: 'Publish branch' })}
               </Button>
            </div>
         </div>
         <Section
            title={say({ vi: 'Đã stage', en: 'Staged Changes' })}
            changes={status.staged}
            actions={
               <IconButton
                  label={say({ vi: 'Bỏ stage tất cả', en: 'Unstage all' })}
                  className="size-6"
                  onClick={() =>
                     void act(() =>
                        api.git.unstage(
                           worktreeId,
                           status.staged.map(({ path }) => path)
                        )
                     )
                  }
               >
                  <Minus />
               </IconButton>
            }
            row={(change) => (
               <IconButton
                  label={say({ vi: 'Bỏ stage', en: 'Unstage' })}
                  className="size-5"
                  onClick={() => void act(() => api.git.unstage(worktreeId, [change.path]))}
               >
                  <Minus />
               </IconButton>
            )}
            open={(change) =>
               openContentTab(worktreeId, { contentType: 'diff', path: change.path, staged: true })
            }
         />
         <Section
            title={say({ vi: 'Thay đổi', en: 'Changes' })}
            changes={status.unstaged}
            actions={
               <>
                  <IconButton
                     label={say({ vi: 'Huỷ mọi thay đổi', en: 'Discard all' })}
                     className="size-6"
                     onClick={() =>
                        confirm(
                           say({
                              vi: 'Huỷ mọi thay đổi chưa stage? Không hoàn tác được.',
                              en: 'Discard all unstaged changes? This cannot be undone.',
                           })
                        ) &&
                        void act(() =>
                           api.git.discard(
                              worktreeId,
                              status.unstaged.map(({ path }) => path)
                           )
                        )
                     }
                  >
                     <Undo2 />
                  </IconButton>
                  <IconButton
                     label={say({ vi: 'Stage tất cả', en: 'Stage all' })}
                     className="size-6"
                     onClick={() =>
                        void act(() =>
                           api.git.stage(
                              worktreeId,
                              status.unstaged.map(({ path }) => path)
                           )
                        )
                     }
                  >
                     <Plus />
                  </IconButton>
               </>
            }
            row={(change) => (
               <>
                  <IconButton
                     label={say({ vi: 'Huỷ thay đổi', en: 'Discard' })}
                     className="size-5"
                     onClick={() =>
                        confirm(
                           say({
                              vi: `Huỷ thay đổi của ${change.path}?`,
                              en: `Discard changes to ${change.path}?`,
                           })
                        ) && void act(() => api.git.discard(worktreeId, [change.path]))
                     }
                  >
                     <Undo2 />
                  </IconButton>
                  <IconButton
                     label="Stage"
                     className="size-5"
                     onClick={() => void act(() => api.git.stage(worktreeId, [change.path]))}
                  >
                     <Plus />
                  </IconButton>
               </>
            )}
            open={(change) =>
               openContentTab(worktreeId, { contentType: 'diff', path: change.path })
            }
         />
         {!!status.commits.length && (
            <div className="px-3 pt-3">
               <div className="mb-1 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
                  {say({ vi: 'Đã commit trên nhánh', en: 'Committed on branch' })}
               </div>
               {status.commits.map(({ hash, subject }) => (
                  <div key={hash} className="flex items-center gap-2 py-0.5 text-[12.5px]">
                     <GitCommitHorizontal className="size-[14px] shrink-0 text-muted-foreground" />
                     <span className="min-w-0 flex-1 truncate">{subject}</span>
                     <span className="font-mono text-2xs text-muted-foreground">
                        {hash.slice(0, 7)}
                     </span>
                  </div>
               ))}
            </div>
         )}
         {!status.staged.length && !status.unstaged.length && (
            <p className="m-0 px-3 pt-3 text-muted-foreground">
               {say({ vi: 'Không có thay đổi nào.', en: 'No changes.' })}
            </p>
         )}
      </div>
   );
}

function Section({
   title,
   changes,
   actions,
   row,
   open,
}: {
   title: string;
   changes: Change[];
   actions: React.ReactNode;
   row: (change: Change) => React.ReactNode;
   open: (change: Change) => void;
}) {
   const [shown, setShown] = useState(true);
   if (!changes.length) return null;
   return (
      <div className="pt-2">
         <div className="group/section flex h-7 items-center gap-1 px-2 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
            <button
               type="button"
               className="flex flex-1 items-center gap-1"
               onClick={() => setShown(!shown)}
            >
               {shown ? (
                  <ChevronDown className="size-3.5" />
               ) : (
                  <ChevronRight className="size-3.5" />
               )}
               {title}
               <span className="ml-1 rounded-full bg-foreground/10 px-1.5 font-medium normal-case">
                  {changes.length}
               </span>
            </button>
            <span className="flex opacity-0 group-hover/section:opacity-100">{actions}</span>
         </div>
         {shown &&
            changes.map((change) => {
               const slash = change.path.lastIndexOf('/');
               return (
                  <div
                     key={change.path}
                     onClick={() => open(change)}
                     className="group/row flex h-6 items-center gap-1.5 pr-2 pl-6 text-[12.5px] hover:bg-foreground/5"
                     title={change.path}
                  >
                     <span className="min-w-0 truncate">{change.path.slice(slash + 1)}</span>
                     {slash > 0 && (
                        <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
                           {change.path.slice(0, slash)}
                        </span>
                     )}
                     <span className="ml-auto flex shrink-0 items-center gap-1">
                        <span
                           className="hidden group-hover/row:flex"
                           onClick={(event) => event.stopPropagation()}
                        >
                           {row(change)}
                        </span>
                        {!!change.added && (
                           <span className="text-2xs text-added">+{change.added}</span>
                        )}
                        {!!change.removed && (
                           <span className="text-2xs text-removed">−{change.removed}</span>
                        )}
                        <span
                           className={cn(
                              'w-3 text-center font-mono text-xs',
                              STATUS_COLOUR[change.status]
                           )}
                        >
                           {change.status === '?' ? 'U' : change.status}
                        </span>
                     </span>
                  </div>
               );
            })}
      </div>
   );
}

type Node = { name: string; path: string; children?: Map<string, Node> };

export function Explorer({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const [files, setFiles] = useState<string[]>([]);
   const [filter, setFilter] = useState('');
   const load = () => void api.files.list(worktreeId).then(setFiles, showProblem);
   useEffect(load, [worktreeId]);
   const tree = useMemo(() => {
      const root: Node = { name: '', path: '', children: new Map() };
      for (const file of files) {
         let node = root;
         const parts = file.split('/');
         parts.forEach((part, index) => {
            const path = parts.slice(0, index + 1).join('/');
            if (!node.children!.has(part)) {
               node.children!.set(
                  part,
                  index === parts.length - 1
                     ? { name: part, path }
                     : { name: part, path, children: new Map() }
               );
            }
            node = node.children!.get(part)!;
         });
      }
      return root;
   }, [files]);
   const matches = filter.trim()
      ? files
           .filter((file) => file.toLowerCase().includes(filter.trim().toLowerCase()))
           .slice(0, 300)
      : undefined;
   return (
      <div className="flex min-h-0 flex-1 flex-col">
         <div className="flex items-center gap-1 border-b border-border p-2">
            <input
               value={filter}
               onChange={(event) => setFilter(event.target.value)}
               placeholder={say({ vi: 'Tìm file…', en: 'Find a file…' })}
               className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-[12.5px] outline-none focus:border-ring"
            />
            <IconButton
               label={say({ vi: 'Tải lại', en: 'Refresh' })}
               onClick={load}
               className="size-6"
            >
               <RefreshCw />
            </IconButton>
         </div>
         <div className="min-h-0 flex-1 overflow-auto py-1 text-[12.5px]">
            {matches
               ? matches.map((file) => (
                    <FileRow
                       key={file}
                       path={file}
                       label={file}
                       depth={0}
                       worktreeId={worktreeId}
                    />
                 ))
               : [...tree.children!.values()]
                    .sort(order)
                    .map((node) => (
                       <TreeNode key={node.path} node={node} depth={0} worktreeId={worktreeId} />
                    ))}
         </div>
      </div>
   );
}

const order = (one: Node, other: Node) =>
   Number(!!other.children) - Number(!!one.children) || one.name.localeCompare(other.name);

function TreeNode({ node, depth, worktreeId }: { node: Node; depth: number; worktreeId: string }) {
   const [open, setOpen] = useState(false);
   if (!node.children)
      return <FileRow path={node.path} label={node.name} depth={depth} worktreeId={worktreeId} />;
   return (
      <>
         <div
            className="flex h-6 items-center gap-1 pr-2 hover:bg-foreground/5"
            style={{ paddingLeft: 8 + depth * 12 }}
            onClick={() => setOpen(!open)}
         >
            {open ? (
               <ChevronDown className="size-3.5 shrink-0" />
            ) : (
               <ChevronRight className="size-3.5 shrink-0" />
            )}
            <Folder className="size-[14px] shrink-0 text-muted-foreground" />
            <span className="truncate">{node.name}</span>
         </div>
         {open &&
            [...node.children.values()]
               .sort(order)
               .map((child) => (
                  <TreeNode
                     key={child.path}
                     node={child}
                     depth={depth + 1}
                     worktreeId={worktreeId}
                  />
               ))}
      </>
   );
}

function FileRow({
   path,
   label,
   depth,
   worktreeId,
}: {
   path: string;
   label: string;
   depth: number;
   worktreeId: string;
}) {
   return (
      <div
         className="flex h-6 items-center gap-1 pr-2 hover:bg-foreground/5"
         style={{ paddingLeft: 22 + depth * 12 }}
         onClick={() => openContentTab(worktreeId, { contentType: 'file', path })}
         title={path}
      >
         <File className="size-[14px] shrink-0 text-muted-foreground" />
         <span className="truncate">{label}</span>
      </div>
   );
}
