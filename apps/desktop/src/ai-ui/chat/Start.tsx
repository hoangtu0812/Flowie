// Where a chat that has said nothing yet will work (DTD-2401): in the project's main folder, or on a branch Flowie makes when its first
// message is sent; which repository, when the project has several; and which Flowie task it is for.
// VI: Chat chưa nói gì sẽ làm ở đâu (DTD-2401): trong thư mục chính của dự án, hay ở một nhánh mà Flowie tạo khi gửi tin đầu tiên; ở repository nào,
// VI: khi dự án có nhiều; và cho task Flowie nào.
import { GitBranch, GitBranchPlus, SquareKanban, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { nameOfTask } from '../../ai/naming';
import type { Tab } from '../../ai/types';
import { api } from '../api';
import { labelOf } from '../branch-label';
import { deskFor } from '../desk-of';
import { projectsOf } from '../project-desks';
import { linkOf, showProblem, useApp, useSay, worktreeById } from '../store';
import { pickTask, usePicked, type HandedTask } from '../task-hands';
import { readTasks, useTasks } from '../tasks';
import { tabTitle } from '../Tile';
import { cn, MenuItem, MenuLabel, Popover } from '../ui';

// The chats that start on a branch of their own, by chat. VI: Các chat sẽ bắt đầu ở nhánh riêng, theo chat.
export const useOwn = create<Record<string, boolean | undefined>>(() => ({}));

// The task's number and first words, otherwise the first words of the message. VI: Mã và mấy chữ đầu của task, không có task thì mấy chữ đầu của tin nhắn.
export const branchName = (message: string, task?: Pick<HandedTask, 'identifier' | 'title'>) =>
   (task ? `${task.identifier} ${nameOfTask(task.title)}` : nameOfTask(message)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

// The branch a worktree of that name gets, and the one it starts from, as the app will really make it: with the prefix of Settings and past a
// name already taken. Undefined until it is known.
// VI: Nhánh mà worktree mang tên đó sẽ có, và nhánh gốc của nó, đúng như app sẽ tạo: kèm tiền tố trong Cài đặt và tránh tên đã có. Chưa biết thì undefined.
export function usePlanned(repoId: string | undefined, name = '') {
   const [plan, setPlan] = useState<{ branch: string; base: string }>();
   useEffect(() => {
      let over = false;
      if (repoId) void api.worktrees.planned(repoId, name).then((found) => over || setPlan(found), () => {});
      return () => void (over = true);
   }, [repoId, name]);
   return plan;
}

// Whether a worktree just made is ready for an agent: true once its setup is done, false when that failed or was stopped.
// VI: Một worktree vừa tạo đã sẵn sàng cho agent chưa: true khi chuẩn bị xong, false khi việc đó hỏng hoặc bị dừng.
export const prepared = (id: string) =>
   new Promise<boolean>((done) => {
      const look = () => {
         const state = worktreeById(id)?.prepared?.state;
         if (state === 'running') return false;
         done(!state || state === 'done');
         return true;
      };
      if (look()) return;
      const stop = useApp.subscribe((state, before) => state.listings !== before.listings && look() && stop());
   });

const Choice = ({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) => (
   <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick} className={cn('inline-flex h-[22px] items-center gap-1.5 rounded-[5px] px-2 text-[12.5px] whitespace-nowrap disabled:opacity-45 [&_svg]:size-[13px] [&_svg]:shrink-0', on ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground hover:text-foreground')}>{children}</button>
);
const GROUP = 'inline-flex h-[26px] items-center rounded-[7px] border border-border p-px';

// `locked`: files or notes lie in the box, which belong to the chat in this folder. VI: `locked`: ô nhập đang có file hoặc ghi chú, vốn thuộc chat ở thư mục này.
export function Start({ tab, own, busy, locked, onOwn, onMove }: { tab: Tab; own: boolean; busy: boolean; locked: boolean; onOwn: (on: boolean) => void; onMove: (worktreeId: string) => void }) {
   const say = useSay();
   const project = useApp((state) => projectsOf(state.listings).find(({ id }) => id === deskFor(state, tab.worktreeId)));
   const main = useApp((state) => labelOf(state.listings, tab.worktreeId)?.main);
   const mainOf = (repoId: string) => project?.repos.find(({ repo }) => repo.id === repoId)?.worktrees.find(({ isMainWorktree }) => isMainWorktree)?.id;
   const here = tab.worktreeId.split('::')[0]!;
   const go = (repoId: string) => {
      const id = mainOf(repoId);
      if (id) onMove(id);
   };
   return (
      <div data-start className="flex flex-wrap items-center gap-1.5 pt-1.5">
         {!!project && project.repos.length > 1 && (
            <span role="group" aria-label="Repo" className={cn(GROUP, 'max-w-full overflow-x-auto [scrollbar-width:none]')}>
               {project.repos.map(({ repo }) => <Choice key={repo.id} on={repo.id === here} disabled={busy || (locked && repo.id !== here)} onClick={() => repo.id !== here && go(repo.id)}>{repo.displayName}</Choice>)}
            </span>
         )}
         <span role="group" aria-label={say({ vi: 'Làm ở đâu', en: 'Where' })} className={GROUP}>
            <Choice on={!own && !!main} disabled={busy || (locked && !main)} onClick={() => (onOwn(false), main || go(here))}><GitBranch />{say({ vi: 'Nhánh chính', en: 'Main branch' })}</Choice>
            <Choice on={own} disabled={busy} onClick={() => onOwn(true)}><GitBranchPlus />{say({ vi: 'Nhánh riêng', en: 'Own branch' })}</Choice>
         </span>
         <LinkTask tab={tab} disabled={busy} />
      </div>
   );
}

function LinkTask({ tab, disabled }: { tab: Tab; disabled: boolean }) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const task = usePicked((picked) => picked[tab.chatId!]);
   const repo = useApp((state) => state.listings.find((one) => tab.worktreeId.startsWith(`${one.repo.id}::`))?.repo);
   const connection = useApp((state) => state.settings?.flowie);
   const link = repo && linkOf(repo, connection);
   const board = useTasks((state) => (link ? state.boards[link.projectId] : undefined));
   useEffect(() => {
      if (open && link) void readTasks(link, { done: false }).catch(showProblem);
   }, [open, link?.projectId]);
   if (!connection || !repo) return null;
   const tasks = (board?.tasks ?? []).filter(({ category }) => category !== 'COMPLETED' && category !== 'CANCELED');
   return (
      <span className="relative inline-flex min-w-0">
         <button type="button" data-link-task disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex h-[26px] items-center gap-1.5 rounded-[7px] border border-border px-2 text-[12.5px] hover:bg-foreground/6 disabled:opacity-45 [&_svg]:size-[13px]">
            <SquareKanban />
            {task?.identifier ?? say({ vi: 'Gắn task', en: 'Link a task' })}
         </button>
         <Popover open={open} onClose={() => setOpen(false)} className="bottom-8 left-0 max-h-72 w-80 overflow-y-auto">
            <MenuLabel>{say({ vi: 'Task Flowie của dự án này', en: 'Flowie tasks of this project' })}</MenuLabel>
            {!link && <MenuItem onClick={() => (setOpen(false), useApp.setState({ linking: { repoId: repo.id } }))}>{say({ vi: 'Liên kết dự án Flowie…', en: 'Link a Flowie project…' })}</MenuItem>}
            {link && !tasks.length && <p role="status" className="m-0 px-2 py-1.5 text-xs text-muted-foreground">{board ? say({ vi: 'Không có task nào đang mở.', en: 'No open tasks.' }) : say({ vi: 'Đang đọc task…', en: 'Reading the tasks…' })}</p>}
            {tasks.map((one) => (
               <MenuItem key={one.id} onClick={() => (setOpen(false), pickTask(one, tab))}>
                  <SquareKanban />
                  <span className="min-w-0 truncate" title={one.title}><b className="font-medium">{one.identifier}</b> {one.title}</span>
               </MenuItem>
            ))}
            {task && <MenuItem onClick={() => (setOpen(false), usePicked.setState({ [tab.chatId!]: undefined }))}><X />{say({ vi: 'Bỏ task', en: 'No task' })}</MenuItem>}
         </Popover>
      </span>
   );
}

// What the choice means, and whether another agent is at work in the same folder. VI: Lựa chọn đó nghĩa là gì, và có agent khác đang làm ở cùng thư mục không.
export function StartHint({ tab, own, busy, name }: { tab: Tab; own: boolean; busy: boolean; name?: string }) {
   const say = useSay();
   const label = useApp((state) => labelOf(state.listings, tab.worktreeId));
   const near = useApp((state) => (own || !label ? undefined : state.tabsByWorktree[tab.worktreeId]?.find(({ id, chatId, launchAgent }) => id !== tab.id && (chatId || launchAgent) && ['working', 'waiting', 'blocked'].includes(state.agentStatus[`${id}:main`]?.state ?? ''))));
   const plan = usePlanned(own ? tab.worktreeId.split('::')[0] : undefined, name);
   const line = 'm-0 px-3 pt-1.5 text-[12.5px] text-muted-foreground [&_b]:font-mono [&_b]:font-medium';
   if (!label) return <p data-start-hint className={line}>{say({ vi: 'Ở Bàn chung, không thuộc dự án nào.', en: 'On the shared desk, in no project.' })}</p>;
   const branch = <b>{label.text}</b>;
   const base = plan?.base ?? say({ vi: 'nhánh chính', en: 'main branch' });
   return (
      <>
         <p data-start-hint role="status" className={line}>
            {busy ? say({ vi: `Đang lấy ${base} mới nhất và tạo nhánh. Không lấy được trong 15 giây thì Flowie dùng bản máy này đang có. Tin sẽ gửi ngay khi nhánh sẵn sàng.`, en: `Fetching the newest ${base} and making the branch. If that takes over 15 seconds, Flowie uses what this computer has. Your message goes as soon as it is ready.` })
               : own ? (plan?.branch ? <>{say({ vi: 'Flowie tạo nhánh ', en: 'Flowie makes the branch ' })}<b>{plan.branch}</b>{say({ vi: ` từ ${base} mới nhất khi bạn gửi tin đầu tiên. Thư mục chính không bị đụng tới.`, en: ` from the newest ${base} when you send. The main folder is left alone.` })}</> : say({ vi: `Flowie tạo nhánh từ ${base} mới nhất khi bạn gửi tin đầu tiên và đặt tên theo tin đó. Thư mục chính không bị đụng tới.`, en: `Flowie makes a branch, named after your first message, from the newest ${base} when you send. The main folder is left alone.` }))
               : label.main ? <>{say({ vi: 'Làm ngay trong thư mục chính, nhánh ', en: 'Works right in the main folder, on ' })}{branch}.</>
               : <>{say({ vi: 'Làm tiếp trong worktree đang có của nhánh ', en: 'Works in the worktree there is for ' })}{branch}.</>}
         </p>
         {near && !busy && <p data-start-near className={cn(line, 'text-agent-question!')}>{say({ vi: `“${tabTitle(near)}” đang làm ở ${label.branch}. Chọn “Nhánh riêng” để hai agent không ghi đè nhau.`, en: `“${tabTitle(near)}” is at work on ${label.branch}. Choose “Own branch” so the two do not write over each other.` })}</p>}
      </>
   );
}
