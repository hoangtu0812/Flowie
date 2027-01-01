// The right sidebar's panels: Source Control (staged and unstaged changes, commit, push,
// commits on the branch) and Explorer (the worktree's files). A row opens its diff or file as a tab.
// VI: Các panel của cột phải: Source Control (thay đổi đã và chưa stage, commit, push, commit
// VI: trên nhánh) và Explorer (file của worktree). Bấm một dòng để mở diff hay file thành tab.
import {
   ArrowLeftRight,
   Check,
   CircleCheck,
   Circle,
   CircleDashed,
   CircleX,
   ExternalLink,
   GitPullRequest,
   Sparkles,
   ChevronDown,
   ChevronRight,
   File,
   Folder,
   GitBranch,
   GitCommitHorizontal,
   GitGraph,
   GitMerge,
   Minus,
   Plus,
   RefreshCw,
   Undo,
   Undo2,
   Upload,
   Send,
   Wrench,
   X,
   Share2,
} from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AgentId, Change, PullRequestView, ReviewNote, SourceStatus, Tab, Undoable } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { readGit } from './git-status';
import { Conflicts } from './Conflicts';
import { PipelineRuns } from './PipelineRuns';
import { SendNotes } from './DiffView';
import { MAC } from './keys';
import { isViewed, useReview } from './review';
import { took } from './chat/activity';
import { checkWords, commentWords } from './pr-words';
import { useSharing } from './ChatMove';
import { AGENT_NAMES, confirmIn, loadPullRequest, openContentTab, quoteInChat, receiver, showProblem, unseen, useApp, useSay } from './store';
import { InTile, PaneBar, Where } from './Tile';
import { shareDiff, shareFile, useCanShare } from './share';
import { Button, cn, Dialog, IconButton, Popover, Running } from './ui';

const STATUS_COLOUR: Record<string, string> = {
   'M': 'text-agent-working',
   'A': 'text-added',
   '?': 'text-added',
   'D': 'text-removed',
   'R': 'text-unread',
   'U': 'text-destructive',
};

// Tells the right column that a question of its is open (App.tsx); in a tile nothing listens. VI: Báo cho cột phải biết một câu hỏi của nó đang mở (App.tsx); trong ô thì không ai nghe.
export const HoldColumn = createContext<(more: number) => void>(() => {});
function useHold(open: boolean) {
   const hold = useContext(HoldColumn);
   useEffect(() => {
      if (!open) return;
      hold(1);
      return () => hold(-1);
   }, [open, hold]);
}

export function SourceControl({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const [status, setStatus] = useState<SourceStatus>();
   const { chats, owners } = useSharing(worktreeId, status);
   const message = useApp((state) => state.commitDrafts[worktreeId] ?? '');
   const setMessage = (text: string) => useApp.setState(({ commitDrafts }) => ({ commitDrafts: { ...commitDrafts, [worktreeId]: text } }));
   const [busy, setBusy] = useState(false);
   // A read can outlast its worktree: it fails once the folder goes, and that must not take the place of the notice that the branch was kept.
   // Nothing is said while a dialog that deletes is open, nor once this column is closed or shows another worktree.
   // VI: Một lần đọc có thể còn chạy khi worktree đã mất: thư mục mất thì nó hỏng, và lỗi đó không được chiếm chỗ của thông báo nhánh được giữ
   // VI: lại. Không báo gì khi hộp thoại xoá đang mở, và khi cột này đã đóng hay đã sang worktree khác.
   const open = useRef(true);
   const failed = (cause: unknown) => {
      const { removing, cleaning } = useApp.getState();
      if (open.current && !removing && !cleaning) showProblem(cause);
   };
   const load = (fresh = false) => void readGit(worktreeId, fresh).then(setStatus, failed);
   const pull = useApp((state) => state.pullRequests[worktreeId]);
   const canShare = useCanShare();
   const [creating, setCreating] = useState(false);
   const [writing, setWriting] = useState(false);
   useEffect(() => {
      open.current = true;
      load();
      void loadPullRequest(worktreeId).catch(() => {});
      const timer = setInterval(() => unseen(worktreeId) || load(), 5000);
      const slow = setInterval(() => unseen(worktreeId) || void loadPullRequest(worktreeId).catch(() => {}), 30_000);
      return () => {
         open.current = false;
         clearInterval(timer);
         clearInterval(slow);
      };
   }, [worktreeId]);
   // Generate: an agent writes the message from the diff; which one depends on the settings (commit-message.ts). VI: Generate: một agent viết message từ diff; agent nào thì theo cài đặt (commit-message.ts).
   const chosen = useApp((state) => state.settings?.defaultAgent);
   const agents = useApp((state) => state.settings?.agents);
   const [writer, setWriter] = useState<AgentId>();
   useEffect(() => void api.git.writer().then(setWriter, () => {}), [chosen, agents]);
   const generate = () => {
      setWriting(true);
      void api.git
         .generate(worktreeId)
         .then(setMessage, showProblem)
         .finally(() => setWriting(false));
   };
   const act = async (work: () => Promise<unknown>) => {
      setBusy(true);
      try {
         await work();
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
         load(true);
      }
   };
   if (!status) return <p className="m-0 p-3.5 text-muted-foreground">{say({ vi: 'Đang đọc thay đổi…', en: 'Reading changes…' })}</p>;
   // Files in conflict have their own list. VI: File xung đột có danh sách riêng.
   const { merge } = status;
   const [staged, unstaged] = [status.staged, status.unstaged].map((list) => list.filter(({ path }) => !merge?.files.some((file) => file.path === path)));
   const nothingStaged = !staged.length;
   const commit = () =>
      act(async () => {
         if (nothingStaged)
            await api.git.stage(
               worktreeId,
               unstaged.map(({ path }) => path)
            );
         await api.git.commit(worktreeId, message);
         setMessage('');
      });
   return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
         <div className="flex flex-col gap-2 border-b border-border p-3">
            <div className="flex items-center gap-2 text-[13px]">
               <GitBranch className="size-[14px] shrink-0" />
               <b className="min-w-0 truncate font-mono font-medium">{status.branch || 'HEAD'}</b>
               <span className="text-added">+{status.branchAdded}</span>
               <span className="text-removed">−{status.branchRemoved}</span>
               <span className="truncate text-muted-foreground">→ {status.base}</span>
               <span className="ml-auto" />
               {status.undo && <UndoButton worktreeId={worktreeId} undo={status.undo} disabled={busy} onUndo={() => void act(() => api.git.undo(worktreeId, status.undo!))} />}
               {canShare && !!(staged.length || unstaged.length) && <IconButton label={say({ vi: 'Gửi diff cho đồng nghiệp…', en: 'Send the diff to a colleague…' })} onClick={() => void shareDiff(worktreeId)} className="size-6"><Share2 /></IconButton>}
               <IconButton label={say({ vi: 'Mở tab Git', en: 'Open the Git tab' })} onClick={() => openContentTab(worktreeId, { contentType: 'git' })} className="size-6">
                  <GitGraph />
               </IconButton>
               <IconButton
                  label={say({ vi: 'Tải lại', en: 'Refresh' })}
                  onClick={() => load(true)}
                  className="size-6"
               >
                  <RefreshCw />
               </IconButton>
            </div>
            {pull?.pr && <PullRequestLine view={pull} />}
            <SendNotes worktreeId={worktreeId} />
            {merge && <Conflicts worktreeId={worktreeId} merge={merge} unstaged={unstaged.length} busy={busy} act={act} />}
            {chats > 1 && !!(staged.length || unstaged.length) && (
               <p role="status" className="m-0 text-[12.5px] text-agent-question">
                  {say({ vi: `${chats} chat cùng làm ở nhánh này. Commit sẽ gồm thay đổi của ${chats === 2 ? 'cả hai' : 'tất cả'}, trừ khi bạn stage từng file.`, en: `${chats} chats work on this branch. A commit takes the changes of ${chats === 2 ? 'both' : 'all'}, unless you stage files one by one.` })}
               </p>
            )}
            {merge?.kind !== 'merge' && <>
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
                  disabled={busy || !message.trim() || (nothingStaged && !unstaged.length)}
                  onClick={() => void commit()}
               >
                  <GitCommitHorizontal className="size-4 shrink-0" />
                  {/* A press goes to this branch, whatever chat is in front by then. VI: Cú bấm vào đúng nhánh này, dù lúc đó chat nào đang ở trước. */}
                  <span className="min-w-0 truncate" title={status.branch || undefined}>
                     {nothingStaged ? say({ vi: 'Commit tất cả', en: 'Commit all' }) : 'Commit'}
                     {status.branch && ` ${say({ vi: 'vào', en: 'to' })} ${status.branch}`}
                  </span>
               </Button>
               <Button
                  disabled={busy || writing || (!staged.length && !unstaged.length)}
                  onClick={generate}
               >
                  <Sparkles className={cn('size-4', writing && 'animate-pulse')} />
                  <span title={writer && say({ vi: `${AGENT_NAMES[writer]} viết lời commit từ các thay đổi`, en: `${AGENT_NAMES[writer]} writes the message from the changes` })}>
                     {writing ? say({ vi: 'Đang viết…', en: 'Writing…' }) : 'Generate'}
                  </span>
               </Button>
            </div>
            {writer && chosen && writer !== chosen && (
               <p className="m-0 text-xs text-muted-foreground">
                  {say({
                     vi: `Generate dùng ${AGENT_NAMES[writer]}: Flowie chưa bảo đảm được ${AGENT_NAMES[chosen]} chỉ viết mà không chạy lệnh.`,
                     en: `Generate uses ${AGENT_NAMES[writer]}: Flowie cannot yet make sure that ${AGENT_NAMES[chosen]} only writes and runs no command.`,
                  })}
               </p>
            )}
            </>}
            {pull && pull.hosting !== 'none' && (!pull.pr || pull.pr.state === 'closed' || pull.pr.state === 'merged') ? (
               <Button disabled={busy || !status.commits.length} onClick={() => setCreating(true)}>
                  <GitPullRequest className="size-4" />
                  Push & Create PR
               </Button>
            ) : (
               <Button
                  disabled={busy || (status.hasUpstream && !status.ahead)}
                  onClick={() => void act(() => api.git.push(worktreeId))}
               >
                  <Upload className="size-4 shrink-0" />
                  <span className="min-w-0 truncate" title={status.branch || undefined}>
                     {status.hasUpstream
                        ? `Push${status.ahead ? ` ${status.ahead}` : ''} · ${status.branch || 'HEAD'}`
                        : say({ vi: `Đẩy nhánh ${status.branch} lên`, en: `Publish branch ${status.branch}` })}
                  </span>
               </Button>
            )}
         </div>
         <Section
            title={say({ vi: 'Đã stage', en: 'Staged Changes' })}
            changes={staged}
            owners={owners}
            worktreeId={worktreeId}
            staged
            actions={
               <IconButton
                  label={say({ vi: 'Bỏ stage tất cả', en: 'Unstage all' })}
                  className="size-6"
                  onClick={() =>
                     void act(() =>
                        api.git.unstage(
                           worktreeId,
                           staged.map(({ path }) => path)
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
            changes={unstaged}
            owners={owners}
            worktreeId={worktreeId}
            actions={
               <>
                  <IconButton
                     label={say({ vi: 'Huỷ mọi thay đổi', en: 'Discard all' })}
                     className="size-6"
                     onClick={() =>
                        confirmIn(
                           worktreeId,
                           say({
                              vi: 'Huỷ mọi thay đổi chưa stage?',
                              en: 'Discard all unstaged changes?',
                           })
                        ) &&
                        void act(() =>
                           api.git.discard(
                              worktreeId,
                              unstaged.map(({ path }) => path)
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
                              unstaged.map(({ path }) => path)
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
                        confirmIn(
                           worktreeId,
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
                  <button
                     key={hash}
                     type="button"
                     onClick={() => openContentTab(worktreeId, { contentType: 'git', commit: hash })}
                     className="flex w-full items-center gap-2 rounded py-0.5 text-left text-[13px] hover:bg-foreground/5"
                  >
                     <GitCommitHorizontal className="size-[14px] shrink-0 text-muted-foreground" />
                     <span className="min-w-0 flex-1 truncate">{subject}</span>
                     <span className="font-mono text-2xs text-muted-foreground">
                        {hash.slice(0, 7)}
                     </span>
                  </button>
               ))}
            </div>
         )}
         {!status.staged.length && !status.unstaged.length && !merge && (
            <p className="m-0 px-3 pt-3 text-muted-foreground">
               {say({ vi: 'Không có thay đổi nào.', en: 'No changes.' })}
            </p>
         )}
         <button type="button" onClick={() => useApp.setState({ switching: worktreeId })} className="mx-2 my-3 flex h-7 shrink-0 items-center gap-2 rounded-md px-1.5 text-left text-[13px] text-muted-foreground hover:bg-foreground/5 hover:text-foreground">
            <ArrowLeftRight className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{say({ vi: 'Cho thư mục này sang nhánh khác…', en: 'Switch this folder to another branch…' })}</span>
         </button>
         {creating && (
            <CreatePullRequest
               worktreeId={worktreeId}
               status={status}
               onClose={() => setCreating(false)}
               onDone={() => {
                  setCreating(false);
                  load();
               }}
            />
         )}
      </div>
   );
}

// Undoing asks first: which operation, and where the changes are afterwards. Ctrl Z (⌘ Z) in the pane it is in asks too, but not in a box, where it undoes typing.
// VI: Hoàn tác thì hỏi trước: thao tác nào, và sau đó các thay đổi nằm ở đâu. Ctrl Z (⌘ Z) trong pane chứa nó cũng hỏi, trừ khi đang ở ô nhập, nơi phím đó hoàn tác chữ đang gõ.
export function UndoButton({ worktreeId, undo, disabled, onUndo, className = 'size-6' }: { worktreeId: string; undo: Undoable; disabled: boolean; onUndo: () => void; className?: string }) {
   const say = useSay();
   const [asking, setAsking] = useState(false);
   useHold(asking);
   const box = useRef<HTMLSpanElement>(null);
   const close = useCallback(() => setAsking(false), []);
   useEffect(close, [undo.kind, undo.what]);
   useEffect(() => {
      if (asking) box.current!.querySelector<HTMLElement>('[data-undo] button:last-of-type')?.focus();
   }, [asking]);
   useEffect(() => {
      const pane = box.current!.closest<HTMLElement>('[data-pane]');
      const key = (event: KeyboardEvent) => {
         if (event.key.toLowerCase() !== 'z' || event.shiftKey || event.altKey || !(MAC ? event.metaKey : event.ctrlKey) || (event.target as Element).closest('input, textarea')) return;
         event.preventDefault();
         if (!disabled) setAsking(true);
      };
      pane?.addEventListener('keydown', key);
      return () => pane?.removeEventListener('keydown', key);
   }, [disabled]);
   const what = {
      commit: { vi: `commit “${undo.what}”`, en: `the commit “${undo.what}”` },
      stage: { vi: `stage ${undo.what}`, en: `staging ${undo.what}` },
      unstage: { vi: `bỏ stage ${undo.what}`, en: `unstaging ${undo.what}` },
      discard: { vi: `huỷ thay đổi của ${undo.what}`, en: `discarding ${undo.what}` },
      pull: { vi: 'pull', en: 'the pull' },
   }[undo.kind];
   const after = {
      commit: { vi: 'Commit mất đi, các thay đổi trong đó vẫn còn trong file và đã stage. Những gì bạn sửa sau đó giữ nguyên.', en: 'The commit goes. Its changes stay in your files, staged, and what you changed since stays as it is.' },
      stage: { vi: 'Phần này trở về chưa stage. Nội dung file giữ nguyên.', en: 'This goes back to not staged. The files stay as they are.' },
      unstage: { vi: 'Phần này được stage lại. Nội dung file giữ nguyên.', en: 'This is staged again. The files stay as they are.' },
      discard: { vi: 'Những gì đã huỷ trở lại trong file.', en: 'What was discarded comes back into the file.' },
      pull: { vi: 'Nhánh trở về như trước khi pull. Thay đổi chưa commit giữ nguyên, và pull lại lúc nào cũng được.', en: 'The branch goes back to before the pull. Changes not committed stay, and you can pull again at any time.' },
   }[undo.kind];
   return (
      <span ref={box} className="relative inline-flex shrink-0">
         <IconButton label={say({ vi: `Hoàn tác ${what.vi}`, en: `Undo ${what.en}` })} disabled={disabled} expanded={asking} onClick={() => setAsking(!asking)} className={className}>
            <Undo />
         </IconButton>
         <Popover open={asking} onClose={close} anchor={box} className="top-full right-0 mt-1 w-76 p-3 text-[13px] whitespace-normal text-foreground">
            <div role="alertdialog" aria-label={say({ vi: 'Hoàn tác', en: 'Undo' })} data-undo className="flex flex-col gap-2">
               <b className="font-medium [overflow-wrap:anywhere]">{say({ vi: `Hoàn tác ${what.vi}?`, en: `Undo ${what.en}?` })}</b>
               <Where worktreeId={worktreeId} />
               <span className="text-muted-foreground">{say(after)}</span>
               <div className="mt-1 flex justify-end gap-2">
                  <Button className="h-7" onClick={close}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
                  <Button
                     primary
                     disabled={disabled}
                     className="h-7"
                     onClick={() => {
                        close();
                        onUndo();
                     }}
                  >
                     {say({ vi: 'Hoàn tác', en: 'Undo' })}
                  </Button>
               </div>
            </div>
         </Popover>
      </span>
   );
}

function Section({
   title,
   changes,
   worktreeId,
   staged,
   actions,
   row,
   open,
   owners,
}: {
   title: string;
   changes: Change[];
   worktreeId: string;
   staged?: boolean;
   actions: React.ReactNode;
   row: (change: Change) => React.ReactNode;
   open: (change: Change) => void;
   // Whose work a file is, while chats share the worktree. VI: File là phần của ai, khi nhiều chat chung worktree.
   owners?: Record<string, string>;
}) {
   const [shown, setShown] = useState(true);
   const say = useSay();
   const review = useReview();
   const canShare = useCanShare();
   if (!changes.length) return null;
   const seen = (change: Change) => isViewed(review, { worktreeId, path: change.path, staged }, change.mark);
   const viewed = changes.filter(seen).length;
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
               {!!viewed && <span className="ml-1 font-normal normal-case">{say({ vi: `${viewed} đã xem`, en: `${viewed} viewed` })}</span>}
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
                     className="group/row flex h-6 items-center gap-1.5 pr-2 pl-6 text-[13px] hover:bg-foreground/5"
                     title={change.path}
                  >
                     {seen(change) && <Check className="size-3 shrink-0 text-agent-done" aria-label={say({ vi: 'Đã xem', en: 'Viewed' })} />}
                     <span className={cn('min-w-0 truncate', seen(change) && 'text-muted-foreground')}>{change.path.slice(slash + 1)}</span>
                     {slash > 0 && (
                        <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
                           {change.path.slice(0, slash)}
                        </span>
                     )}
                     <span className="ml-auto flex shrink-0 items-center gap-1">
                        {owners?.[change.path] && <span title={owners[change.path]} className="max-w-28 truncate text-2xs text-agent-question">{owners[change.path]}</span>}
                        <span
                           className="hidden group-hover/row:flex"
                           onClick={(event) => event.stopPropagation()}
                        >
                           {canShare && <IconButton label={say({ vi: `Gửi diff của ${change.path.slice(slash + 1)}…`, en: `Send the diff of ${change.path.slice(slash + 1)}…` })} className="size-5" onClick={() => void shareDiff(worktreeId, { path: change.path, staged })}><Share2 /></IconButton>}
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

// `current` is the file it stands beside in a tile: the tree is open down to it, without the filter.
// VI: `current` là file mà cây đứng cạnh trong ô: cây mở sẵn tới file đó, không có ô lọc.
export function Explorer({ worktreeId, current, marks, onOpen }: { worktreeId: string } & Beside) {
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
         <div className={cn('flex items-center gap-1 border-b border-border p-2', current && 'hidden')}>
            <input
               value={filter}
               onChange={(event) => setFilter(event.target.value)}
               placeholder={say({ vi: 'Tìm file…', en: 'Find a file…' })}
               className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-[13px] outline-none focus:border-ring"
            />
            <IconButton
               label={say({ vi: 'Tải lại', en: 'Refresh' })}
               onClick={load}
               className="size-6"
            >
               <RefreshCw />
            </IconButton>
         </div>
         <div className="min-h-0 flex-1 overflow-auto py-1 text-[13px]">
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
                       <TreeNode key={node.path} node={node} depth={0} worktreeId={worktreeId} current={current} marks={marks} onOpen={onOpen} />
                    ))}
         </div>
      </div>
   );
}

const order = (one: Node, other: Node) =>
   Number(!!other.children) - Number(!!one.children) || one.name.localeCompare(other.name);

// `onOpen` shows the file in the tile the tree stands in. VI: `onOpen` hiện file ngay trong ô mà cây đang đứng.
type Beside = { current?: string; marks?: Set<string>; onOpen?: (path: string) => void };
function TreeNode({ node, depth, worktreeId, current, marks, onOpen }: { node: Node; depth: number; worktreeId: string } & Beside) {
   const holds = !!current?.startsWith(`${node.path}/`);
   const [open, setOpen] = useState(holds);
   useEffect(() => {
      if (holds) setOpen(true);
   }, [holds]);
   if (!node.children)
      return <FileRow path={node.path} label={node.name} depth={depth} worktreeId={worktreeId} current={current} marks={marks} onOpen={onOpen} />;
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
                     current={current}
                     marks={marks}
                     onOpen={onOpen}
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
   current,
   marks,
   onOpen,
}: {
   path: string;
   label: string;
   depth: number;
   worktreeId: string;
} & Beside) {
   const say = useSay();
   const canShare = useCanShare();
   return (
      <div
         aria-current={path === current || undefined}
         className={cn('group/row flex h-6 items-center gap-1 pr-2 hover:bg-foreground/5', path === current && 'rounded-md bg-hot/20')}
         style={{ paddingLeft: 22 + depth * 12 }}
         onClick={() => (onOpen ? onOpen(path) : openContentTab(worktreeId, { contentType: 'file', path }))}
         title={path}
      >
         <File className="size-[14px] shrink-0 text-muted-foreground" />
         <span className="min-w-0 flex-1 truncate">{label}</span>
         {canShare && (
            <span className="hidden group-hover/row:flex" onClick={(event) => event.stopPropagation()}>
               <IconButton label={say({ vi: `Gửi ${label}…`, en: `Send ${label}…` })} className="size-5" onClick={() => void shareFile(worktreeId, path)}><Share2 /></IconButton>
            </span>
         )}
         {marks?.has(path) && <span className="shrink-0 font-medium text-agent-question" title="Modified">M</span>}
      </div>
   );
}

// A pull request's checks in a word and a glyph. VI: Checks của pull request gói trong một chữ và một dấu.
export function checksSummary(view?: PullRequestView) {
   const checks = view?.pr?.checks ?? [];
   if (!checks.length) return { state: 'none' as const, text: '' };
   const failed = checks.filter(({ state }) => state === 'failure').length;
   const pending = checks.filter(({ state }) => state === 'pending').length;
   const passed = checks.filter(({ state }) => state === 'success').length;
   if (failed) return { state: 'failure' as const, text: `${failed} failed` };
   if (pending) return { state: 'pending' as const, text: `${pending} running` };
   return { state: 'success' as const, text: `${passed} passed` };
}

export function CheckGlyph({ state }: { state: 'success' | 'failure' | 'pending' | 'waiting' | 'skipped' | 'none' }) {
   // Plain marks in a tile, as in the approved mockup. VI: Trong ô dùng dấu trơn, như mockup đã duyệt.
   if (useContext(InTile)) {
      if (state === 'success') return <Check className="size-4 shrink-0 text-added" />;
      if (state === 'failure') return <X className="size-4 shrink-0 text-removed" />;
      if (state === 'pending') return <Running className="size-4 text-agent-working" />;
      if (state === 'waiting') return <Circle className="size-4 shrink-0 p-px text-muted-foreground" />;
      return <CircleDashed className="size-4 shrink-0 p-px text-muted-foreground" />;
   }
   if (state === 'waiting') return <Circle className="size-[14px] shrink-0 text-muted-foreground" />;
   if (state === 'success') return <CircleCheck className="size-[14px] shrink-0 text-agent-done" />;
   if (state === 'failure') return <CircleX className="size-[14px] shrink-0 text-destructive" />;
   if (state === 'pending') return <Running className="size-3.5 text-agent-working" />;
   return <CircleDashed className="size-[14px] shrink-0 text-muted-foreground" />;
}

function PullRequestLine({ view }: { view: PullRequestView }) {
   const pr = view.pr!;
   const summary = checksSummary(view);
   return (
      <button
         type="button"
         data-pull-request={pr.number}
         onClick={() => api.app.openLink(pr.url)}
         className="flex items-center gap-2 rounded-md border border-border px-2 py-1 text-left text-[13px] hover:bg-foreground/5"
      >
         <GitPullRequest className="size-[14px] shrink-0" />
         <span className="min-w-0 flex-1 truncate">
            #{pr.number} {pr.title}
         </span>
         <span className="text-2xs text-muted-foreground">{pr.state}</span>
         {summary.state !== 'none' && <CheckGlyph state={summary.state} />}
         <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
      </button>
   );
}

// Push & Create PR, after the prototype: a title from the branch's first commit, a description listing
// its commits, Draft, then push and open. VI: Push & Create PR, theo prototype: tiêu đề từ commit đầu của nhánh, mô
// VI: tả liệt kê các commit, Draft, rồi push và mở PR.
function CreatePullRequest({
   worktreeId,
   status,
   onClose,
   onDone,
}: {
   worktreeId: string;
   status: SourceStatus;
   onClose: () => void;
   onDone: () => void;
}) {
   const say = useSay();
   const first = status.commits.at(-1)?.subject ?? status.branch;
   const [title, setTitle] = useState(first);
   const [body, setBody] = useState(status.commits.map(({ subject }) => `- ${subject}`).reverse().join('\n'));
   const [draft, setDraft] = useState(false);
   useHold(true);
   const [busy, setBusy] = useState(false);
   const create = () => {
      setBusy(true);
      void api.git
         .createPullRequest(worktreeId, { title, body, draft })
         .then((view) => {
            useApp.setState((state) => ({ pullRequests: { ...state.pullRequests, [worktreeId]: view } }));
            onDone();
         }, showProblem)
         .finally(() => setBusy(false));
   };
   return (
      <Dialog open onClose={onClose}>
         <h2 className="m-0 text-lg font-semibold">Push & Create PR</h2>
         <Where worktreeId={worktreeId} />
         <p className="m-0 text-[13px] text-muted-foreground">
            {status.branch} → {status.base.replace(/^origin\//, '')}
         </p>
         <input
            value={title}
            aria-label={say({ vi: 'Tiêu đề', en: 'Title' })}
            onChange={(event) => setTitle(event.target.value)}
            className="h-9 rounded-md border border-border bg-transparent px-2.5 text-[13px]"
         />
         <textarea
            value={body}
            aria-label={say({ vi: 'Mô tả', en: 'Description' })}
            onChange={(event) => setBody(event.target.value)}
            rows={6}
            className="rounded-md border border-border bg-transparent p-2.5 text-[13px]"
         />
         <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={draft} onChange={(event) => setDraft(event.target.checked)} />
            Draft
         </label>
         <div className="flex justify-end gap-2">
            <Button onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary disabled={busy || !title.trim()} onClick={create}>
               {busy ? say({ vi: 'Đang tạo…', en: 'Creating…' }) : say({ vi: 'Push & tạo PR', en: 'Push & create PR' })}
            </Button>
         </div>
      </Dialog>
   );
}

const FOOTER = 'flex shrink-0 flex-wrap gap-2 border-t border-border px-3 py-2.5';
const MERGE_WAYS = {
   merge: { vi: 'Merge commit', en: 'Merge commit' },
   squash: { vi: 'Squash thành một commit', en: 'Squash into one commit' },
   rebase: { vi: 'Rebase', en: 'Rebase' },
};

// Merging the pull request, always asked about first, and running its failed checks again.
// VI: Merge pull request, luôn hỏi trước, và chạy lại các check lỗi.
// In a tile they are its footer, with `more` between them. VI: Trong ô, chúng là chân ô, có `more` ở giữa.
function PullRequestActions({ worktreeId, view, inTile, more }: { worktreeId: string; view: PullRequestView; inTile?: boolean; more?: ReactNode }) {
   const say = useSay();
   const pr = view.pr!;
   const [ways, setWays] = useState<(keyof typeof MERGE_WAYS)[]>();
   const [way, setWay] = useState<keyof typeof MERGE_WAYS>('merge');
   // The pull request as it was when asked about. VI: Pull request đúng như lúc hỏi.
   const [asking, setAsking] = useState<typeof pr>();
   useHold(!!asking);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   if (pr.state !== 'open') return inTile && more ? <div className={FOOTER}>{more}</div> : null;
   const run = (work: () => Promise<PullRequestView>) => {
      setBusy(true);
      setProblem('');
      work()
         .then((next) => {
            useApp.setState((state) => ({ pullRequests: { ...state.pullRequests, [worktreeId]: next } }));
            setAsking(undefined);
         }, (cause) => setProblem(reasonOf(cause)))
         .finally(() => setBusy(false));
   };
   const bring = (base: string) => {
      if (
         !confirmIn(
            worktreeId,
            say({
               vi: `Merge ${base} mới nhất từ origin vào nhánh này?\n\nChỗ nào xung đột thì xử lý ở cột Git, và lúc đó vẫn huỷ được.`,
               en: `Merge the newest ${base} from origin into this branch?\n\nConflicts are put right in the Git column, and the merge can still be given up there.`,
            })
         )
      )
         return;
      setBusy(true);
      setProblem('');
      api.git
         .bring(worktreeId, base)
         .then(() => useApp.setState({ rightOpen: true, rightPanel: 'scm' }), (cause) => setProblem(reasonOf(cause)))
         .finally(() => setBusy(false));
   };
   const failed = pr.checks.some(({ state, rerun }) => state === 'failure' && rerun);
   const bad = checksSummary({ ...view, pr: asking ?? pr });
   return (
      <>
         <div className={inTile ? FOOTER : 'flex gap-2'}>
            {inTile && more}
            <Button
               primary={!inTile}
               className={inTile ? 'order-last h-[30px]' : 'flex-1'}
               disabled={busy || !pr.head || pr.conflict}
               onClick={() => {
                  setAsking(pr);
                  setProblem('');
                  api.git.mergeWays(worktreeId).then((found) => {
                     setWays(found);
                     setWay(found[0]);
                  }, (cause) => setProblem(reasonOf(cause)));
               }}
            >
               {!inTile && <GitMerge className="size-4" />}
               Merge…
            </Button>
            {(failed || inTile) && (
               <Button className={cn(inTile && 'order-first h-[30px]')} disabled={busy || !failed} onClick={() => run(() => api.git.rerunChecks(worktreeId))}>
                  {(!inTile || (busy && !asking)) && <RefreshCw className={cn('size-4', busy && !asking && 'animate-spin')} />}
                  {inTile ? say({ vi: 'Chạy lại lỗi', en: 'Rerun failed' }) : say({ vi: 'Chạy lại check lỗi', en: 'Re-run failed' })}
               </Button>
            )}
         </div>
         {pr.conflict && (
            <div data-pr-conflict className={cn('flex flex-col items-start gap-2', inTile && 'px-3 pb-2.5 text-[13px]')}>
               <span className="text-destructive">{say({ vi: 'Nhánh đang xung đột với nhánh đích, chưa merge được.', en: 'The branch conflicts with the one it goes into, so it cannot be merged yet.' })}</span>
               {pr.base && (
                  <Button className="max-w-full" disabled={busy} onClick={() => bring(pr.base!)}>
                     <GitMerge className="size-3.5" />
                     <span className="truncate">{say({ vi: `Đưa ${pr.base} vào nhánh này`, en: `Bring ${pr.base} into this branch` })}</span>
                  </Button>
               )}
            </div>
         )}
         {problem && !asking && <span role="alert" className="whitespace-pre-wrap text-destructive">{problem}</span>}
         {asking && (
            <Dialog open onClose={() => !busy && setAsking(undefined)}>
               <h2 className="m-0 text-lg font-semibold">{say({ vi: `Merge #${asking.number}?`, en: `Merge #${asking.number}?` })}</h2>
               <Where worktreeId={worktreeId} />
               <p className="m-0 text-[13px]">
                  {asking.title}
                  <br />
                  <span className="text-muted-foreground">
                     {say({
                        vi: `Vào ${asking.base ?? 'nhánh đích'}, tại commit ${asking.head!.slice(0, 9)}. Nhánh được giữ lại.`,
                        en: `Into ${asking.base ?? 'its target branch'}, at commit ${asking.head!.slice(0, 9)}. The branch is kept.`,
                     })}
                  </span>
               </p>
               {(bad.state === 'failure' || bad.state === 'pending') && (
                  <p className="m-0 flex items-center gap-2 text-[13px] text-destructive">
                     <CheckGlyph state={bad.state} />
                     {bad.state === 'failure' ? say({ vi: 'Có check đang lỗi.', en: 'Some checks are failing.' }) : say({ vi: 'Có check chưa chạy xong.', en: 'Some checks have not finished.' })}
                  </p>
               )}
               <fieldset className="m-0 flex flex-col gap-1 border-0 p-0 text-[13px]">
                  {ways?.map((one) => (
                     <label key={one} className="flex items-center gap-2">
                        <input type="radio" name="merge-way" checked={way === one} onChange={() => setWay(one)} />
                        {say(MERGE_WAYS[one])}
                     </label>
                  ))}
               </fieldset>
               {problem && <p role="alert" className="m-0 max-h-32 overflow-auto text-[13px] whitespace-pre-wrap text-destructive">{problem}</p>}
               <div className="flex justify-end gap-2">
                  <Button disabled={busy} onClick={() => setAsking(undefined)}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
                  <Button primary disabled={busy || !ways?.length} onClick={() => run(() => api.git.mergePullRequest(worktreeId, asking.head!, way))}>
                     {busy ? say({ vi: 'Đang merge…', en: 'Merging…' }) : say({ vi: 'Merge', en: 'Merge' })}
                  </Button>
               </div>
            </Dialog>
         )}
      </>
   );
}

// The Checks panel: the branch's pull request and each of its checks. VI: Panel Checks: pull request của nhánh và từng check.
// Checks as a tab (DTD-2021). VI: Checks dạng tab (DTD-2021).
export const ChecksView = ({ tab, visible }: { tab: Tab; visible: boolean }) => (
   <div data-pane={tab.id} className="absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
      {visible && <Checks worktreeId={tab.worktreeId} inTab />}
   </div>
);

export function Checks({ worktreeId, inTab }: { worktreeId: string; inTab?: boolean }) {
   const say = useSay();
   const view = useApp((state) => state.pullRequests[worktreeId]);
   const [busy, setBusy] = useState(false);
   const [asked, setAsked] = useState(0);
   const [reading, setReading] = useState('');
   const inTile = !!useContext(InTile);
   const failing = view?.pr?.checks.filter(({ state }) => state === 'failure') ?? [];
   // The checks of a pull request that is still open; one that is over leaves the panel to the pipelines.
   // VI: Checks của pull request còn mở; pull request đã xong thì nhường panel cho các pipeline.
   const live = view?.pr && (view.pr.state === 'open' || view.pr.state === 'draft') ? view.pr : undefined;
   const [unfolded, setUnfolded] = useState<boolean>();
   const shown = unfolded ?? !!failing.length;
   const reload = () => {
      setBusy(true);
      setAsked((before) => before + 1);
      void loadPullRequest(worktreeId)
         .catch(showProblem)
         .finally(() => setBusy(false));
   };
   const fix = async (pr: number, checks: { name: string; url?: string }[]) => {
      setReading(checks.length > 1 ? 'all' : checks[0]!.name);
      try {
         const texts: string[] = [];
         const logs: globalThis.File[] = [];
         for (const check of checks) {
            const failure = await api.git.checkFailure(worktreeId, check.name);
            texts.push(checkWords(say, pr, check, failure));
            if (failure.log) logs.push(new globalThis.File([failure.log], `${check.name.replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 80)}.log`, { type: 'text/plain' }));
         }
         quoteInChat(worktreeId, texts.join('\n\n'), logs.length ? logs : undefined);
      } catch (cause) {
         showProblem(cause);
      } finally {
         setReading('');
      }
   };
   useEffect(() => {
      reload();
      const timer = setInterval(() => unseen(worktreeId) || void loadPullRequest(worktreeId).catch(() => {}), 30_000);
      return () => clearInterval(timer);
   }, [worktreeId]);
   const again = (
      <IconButton label={say({ vi: 'Tải lại', en: 'Refresh' })} onClick={reload} className="size-6">
         <RefreshCw className={cn(busy && 'animate-spin')} />
      </IconButton>
   );
   return (
      <>
      {inTile ? (
         <PaneBar named={false}>
            <CircleCheck className="size-[18px] shrink-0 text-hot" />
            <span className="min-w-0 truncate text-sm font-medium text-foreground">Checks</span>
            <span className="flex-1" />
            <span className="tile-more">{again}</span>
         </PaneBar>
      ) : inTab && <PaneBar><span className="flex-1" />{again}</PaneBar>}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 text-[13px]" data-checks>
         {!inTab && <div className="flex items-center gap-2"><b className="flex-1">Checks</b>{again}</div>}
         {!view ? (
            <span className="text-muted-foreground">…</span>
         ) : view.problem ? (
            <span className="whitespace-pre-wrap text-destructive">{view.problem}</span>
         ) : view.hosting === 'none' ? (
            <span className="text-muted-foreground">
               {say({
                  vi: 'Origin của worktree này không phải GitHub hay Azure DevOps, nên không có pull request.',
                  en: 'This worktree’s origin is not on GitHub or Azure DevOps, so there are no pull requests.',
               })}
            </span>
         ) : !view.pr ? (
            <span className="text-muted-foreground">
               {say({
                  vi: 'Nhánh này chưa có pull request. Dùng Push & Create PR ở Source Control.',
                  en: 'This branch has no pull request yet. Use Push & Create PR in Source Control.',
               })}
            </span>
         ) : (
            <>
               {live && <PullRequestLine view={view} />}
               {live && !live.checks.length && (
                  <span className="text-muted-foreground">{say({ vi: 'Chưa có check nào.', en: 'No checks yet.' })}</span>
               )}
               {!inTile && <PullRequestActions worktreeId={worktreeId} view={view} />}
               {!!live?.checks.length && (
                  <button type="button" aria-expanded={shown} onClick={() => setUnfolded(!shown)} data-pr-checks className="flex items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-foreground/5">
                     <span className="min-w-0 flex-1 truncate">{say({ vi: `Checks của #${live.number}`, en: `Checks of #${live.number}` })}</span>
                     <span className="shrink-0 text-muted-foreground">{checksSummary(view).text}</span>
                     <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', shown && 'rotate-90')} />
                  </button>
               )}
               {live && shown && live.checks.map((check) => (
                  <div key={check.name} data-check={check.name} className={cn('group/check flex items-center gap-2', inTile && 'min-h-[33px] border-b border-foreground/7')}>
                     <button
                        type="button"
                        disabled={!check.url}
                        onClick={() => check.url && api.app.openLink(check.url)}
                        className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-foreground/5 disabled:hover:bg-transparent', inTile && 'text-[13px]')}
                     >
                        <CheckGlyph state={check.state} />
                        <span className="min-w-0 flex-1 truncate">{check.name}</span>
                        <span className={cn('text-muted-foreground', inTile ? 'text-[13px]' : 'text-2xs')}>{inTile && check.state !== 'pending' && check.tookMs ? took(check.tookMs) : inTile && check.state === 'pending' ? say({ vi: 'đang chạy', en: 'running' }) : check.state}</span>
                     </button>
                     {check.state === 'failure' && (
                        <Button className={cn('h-6 px-2 [&_svg]:size-3.5', inTile && 'hidden group-focus-within/check:flex group-hover/check:flex')} disabled={!!reading} onClick={() => void fix(view.pr!.number, [check])}>
                           <Wrench className={cn(reading === check.name && 'animate-pulse')} />
                           {say({ vi: 'Sửa', en: 'Fix' })}
                        </Button>
                     )}
                  </div>
               ))}
               {live && <ReviewNotes key={live.number} worktreeId={worktreeId} pr={live.number} asked={asked} />}
            </>
         )}
         {view && view.hosting !== 'none' && !view.problem && <PipelineRuns worktreeId={worktreeId} asked={asked} hosting={view.hosting} />}
      </div>
      {inTile && view && live && (
         <PullRequestActions
            worktreeId={worktreeId}
            view={view}
            inTile
            more={
               <Button className="h-[30px]" disabled={!failing.length || !!reading} onClick={() => void fix(live.number, failing)}>
                  {reading ? say({ vi: 'Đang đọc log…', en: 'Reading logs…' }) : say({ vi: `Gửi log cho ${receiver(worktreeId)}`, en: `Send logs to ${receiver(worktreeId)}` })}
               </Button>
            }
         />
      )}
      </>
   );
}

// The comments nobody has resolved, read now and every two minutes; the ticked ones go to the agent's message box.
// VI: Các nhận xét chưa ai đánh dấu đã xử lý, đọc ngay và mỗi hai phút; những cái được tích sẽ vào ô nhập của agent.
function ReviewNotes({ worktreeId, pr, asked }: { worktreeId: string; pr: number; asked: number }) {
   const say = useSay();
   const [notes, setNotes] = useState<ReviewNote[]>([]);
   const [problem, setProblem] = useState('');
   const [off, setOff] = useState<string[]>([]);
   useEffect(() => {
      let gone = false;
      const load = () =>
         void api.git.reviewNotes(worktreeId).then(
            (found) => {
               if (gone) return;
               setNotes(found);
               setProblem('');
            },
            (cause) => !gone && setProblem(reasonOf(cause))
         );
      load();
      const timer = setInterval(() => unseen(worktreeId) || load(), 120_000);
      return () => {
         gone = true;
         clearInterval(timer);
      };
   }, [worktreeId, asked]);
   const chosen = notes.filter(({ id }) => !off.includes(id));
   if (problem) return <span className="whitespace-pre-wrap text-muted-foreground">{say({ vi: 'Không đọc được nhận xét: ', en: 'The comments could not be read: ' })}{problem}</span>;
   if (!notes.length) return null;
   return (
      <div className="-mx-3 flex flex-col border-t border-border" data-review-notes>
         <div className="flex items-center gap-2 px-3 py-2 font-medium">
            {say({ vi: 'Nhận xét chưa xử lý', en: 'Open comments' })}
            <span className="rounded-full bg-foreground/8 px-2 text-xs">{notes.length}</span>
         </div>
         {notes.map(({ id, who, text, path, line }) => (
            <label key={id} className="flex items-start gap-2 border-t border-border px-3 py-2">
               <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={!off.includes(id)}
                  onChange={({ target }) => setOff((before) => (target.checked ? before.filter((one) => one !== id) : [...before, id]))}
               />
               <span className="min-w-0 flex-1">
                  <span className="flex gap-2">
                     <b className="font-medium">{who}</b>
                     <code className="min-w-0 truncate font-mono text-xs leading-5 text-muted-foreground" title={path}>
                        {path ? `${path.split('/').at(-1)}${line ? `:${line}` : ''}` : say({ vi: 'Chung', en: 'General' })}
                     </code>
                  </span>
                  <span className="line-clamp-4 break-words whitespace-pre-wrap text-muted-foreground">{text}</span>
               </span>
            </label>
         ))}
         <div className="px-3 pt-1">
            <Button className="w-full" disabled={!chosen.length} onClick={() => quoteInChat(worktreeId, commentWords(say, pr, chosen))}>
               <Send className="size-3.5" />
               {say({ vi: `Đưa ${chosen.length} nhận xét cho agent`, en: `Give the agent ${chosen.length} comment${chosen.length === 1 ? '' : 's'}` })}
            </Button>
         </div>
      </div>
   );
}
