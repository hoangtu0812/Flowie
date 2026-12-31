// What the person sees of the branch a chat or terminal works on (DTD-2402): the label in its tile with its menu, the question before a chat
// moves, what is said in the chat when it cannot go on where it is, and the notice that takes a move back.
// VI: Những gì người dùng thấy về nhánh mà chat hay terminal đang làm (DTD-2402): nhãn trong ô kèm menu, câu hỏi trước khi chat chuyển, lời báo
// VI: trong chat khi không làm tiếp ở chỗ cũ được, và thông báo cho phép hoàn tác.
import { Check, ChevronDown, Clock, FileDiff, FolderOpen, GitBranch, SquareTerminal, TriangleAlert, Users, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import type { ChatMove, ChatRecord, ChatState, MoveFile, MoveLook, MoveMisfit, Tab, Worktree } from '../ai/types';
import { api } from './api';
import { labelOf } from './branch-label';
import { branchName } from './chat/Start';
import { reasonOf } from './CodeView';
import { deskFor } from './desk-of';
import { useFinished } from './finished';
import { useHead } from './git-status';
import { crowded } from './list-filter';
import { askMove, branchOfTarget, isBranchName, moveTo, otherRepo, showChanges, undoMove, useMoves, type Asking, type Target } from './moves';
import { projectsOf } from './project-desks';
import { newTab, refresh, say as sayNow, showFailure, showProblem, useApp, useChats, useSay } from './store';
import { tabTitle } from './Tile';
import { Button, cn, Dialog, IconButton, Leave, MenuItem, MenuLabel, Popover, Running } from './ui';
import { useNest } from './workers';

const AT_WORK = ['working', 'waiting', 'blocked'];
// Another agent at work in the same worktree while this one is too; a worker and who gave it work are no surprise to each other.
// VI: Một agent khác đang làm ở cùng worktree trong lúc agent này cũng đang làm; worker và nơi giao việc cho nó thì không bất ngờ về nhau.
export function useBeside(tab: Tab): Tab | undefined {
   const { under } = useNest();
   const here = useApp(useShallow((state) => (state.tabsByWorktree[tab.worktreeId] ?? []).filter((one) => (one.chatId || one.launchAgent) && AT_WORK.includes(state.agentStatus[`${one.id}:main`]?.state ?? ''))));
   const label = useApp((state) => labelOf(state.listings, tab.worktreeId));
   const own = here.find(({ id }) => id === tab.id);
   return own && label && !label.gone ? here.find((one) => one !== own && crowded([own, one], under).size) : undefined;
}

// How many chats have work under way in a worktree, and whose each changed file is while there are several (Source Control).
// VI: Bao nhiêu chat đang có việc trong một worktree, và mỗi file đã đổi là của ai khi có nhiều chat (Source Control).
export function useSharing(worktreeId: string, news: unknown) {
   const say = useSay();
   const done = useFinished(({ ids }) => ids);
   const chats = useApp(useShallow((state) => (state.tabsByWorktree[worktreeId] ?? []).filter((one) => one.chatId && !done.has(one.id) && (state.agentStatus[`${one.id}:main`]?.state ?? 'idle') !== 'idle')));
   const [owners, setOwners] = useState<Record<string, string>>();
   const first = chats[0]?.chatId;
   const several = chats.length > 1;
   useEffect(() => {
      if (!several) return setOwners(undefined);
      let current = true;
      void api.chat.moveLook(first!).then(
         ({ files }) => current && setOwners(Object.fromEntries(files.flatMap(({ path, mine, others }) => {
            const by = [...(mine ? [first!] : []), ...others];
            return by.length ? [[path, by.length > 1 ? say({ vi: `${by.length} chat cùng sửa`, en: `edited by ${by.length} chats` }) : nameOfChat(by[0]!)]] : [];
         }))),
         () => {}
      );
      return () => void (current = false);
   }, [several, first, news]);
   return { chats: chats.length, owners };
}

// The branch a tab works on. `worktreeId`: where a terminal stands, which a `cd` can change. VI: Nhánh mà một tab đang làm. `worktreeId`: nơi terminal đang đứng, có thể đổi vì `cd`.
// `branch`: what git says there now; only a terminal's bar gives it, and that one has no room for the label in a narrow tile.
// VI: `branch`: nhánh git đang báo ở đó; chỉ thanh của terminal đưa vào, và thanh đó không đủ chỗ cho nhãn khi ô hẹp.
export function BranchTag({ tab, worktreeId = tab.worktreeId, branch }: { tab: Tab; worktreeId?: string; branch?: string }) {
   const say = useSay();
   const label = useApp((state) => labelOf(state.listings, worktreeId));
   const next = useChats((chats) => chats[tab.chatId ?? '']?.state.next?.to);
   const near = useBeside(tab);
   const [open, setOpen] = useState(false);
   const box = useRef<HTMLSpanElement>(null);
   if (!label) return null;
   const Mark = label.gone ? TriangleAlert : near ? Users : GitBranch;
   const text = [label.repo, branch || label.branch].filter(Boolean).join(' · ');
   const words = `${label.gone ? say({ vi: 'Không còn: ', en: 'Gone: ' }) : ''}${text}${next ? ` → ${branchOfTarget(next)}` : ''}`;
   const why = next
      ? say({ vi: 'Chuyển khi agent xong việc', en: 'Moves when the agent is done' })
      : label.gone
        ? say({ vi: 'Worktree không còn', en: 'The worktree is gone' })
        : near
          ? say({ vi: `“${tabTitle(near)}” cũng đang làm ở đây`, en: `“${tabTitle(near)}” is at work here too` })
          : say({ vi: 'Bấm để xem hoặc đổi', en: 'Press to look or change' });
   const look = cn(
      'inline-flex h-6 max-w-[230px] min-w-0 shrink items-center gap-[5px] rounded-[7px] px-2 text-xs @max-[470px]/tile:max-w-[150px] @max-[330px]/tile:max-w-[104px] [&_svg]:size-[13px] [&_svg]:shrink-0',
      label.gone ? 'bg-destructive/12 text-destructive hover:bg-destructive/20' : near ? 'bg-agent-question/12 text-agent-question hover:bg-agent-question/20' : label.main ? 'bg-foreground/6 text-foreground hover:bg-foreground/10' : 'bg-hot/12 text-foreground hover:bg-hot/20'
   );
   return (
      <span ref={box} className={cn('relative inline-flex', next ? 'min-w-30 @max-[600px]/tile:min-w-21' : 'min-w-19 @max-[600px]/tile:min-w-15', branch && '@max-[450px]/tile:hidden')}>
         <button type="button" data-branch-tag={text} data-head-branch={branch && ''} aria-expanded={open} aria-label={say({ vi: `Nhánh ${words}`, en: `Branch ${words}` })} title={`${words}\n${why}`} onClick={() => setOpen(!open)} className={look}>
            <Mark aria-hidden className={cn(next && '@max-[600px]/tile:hidden')} />
            {/* Short of room, where it is gives way to where it goes. VI: Thiếu chỗ thì nơi đang ở nhường cho nơi sắp tới. */}
            <span className={cn('min-w-0 truncate', next && '@max-[600px]/tile:hidden')}>{next ? text : words}</span>
            {next && <span className="max-w-[calc(100%-41px)] shrink-0 truncate @max-[600px]/tile:max-w-[calc(100%-18px)]">→ {branchOfTarget(next)}</span>}
            {next ? <Clock aria-hidden /> : <ChevronDown aria-hidden className="size-[11px]! opacity-60 @max-[600px]/tile:hidden" />}
         </button>
         <Popover open={open} onClose={() => setOpen(false)} anchor={box} className="top-7 left-0 max-h-[min(560px,80vh)] w-[344px] overflow-y-auto p-1.5 whitespace-normal">
            <BranchMenu tab={tab} worktreeId={worktreeId} onPick={() => setOpen(false)} />
         </Popover>
      </span>
   );
}

function BranchMenu({ tab, worktreeId, onPick }: { tab: Tab; worktreeId: string; onPick: () => void }) {
   const say = useSay();
   const { chatId } = tab;
   const listings = useApp((state) => state.listings);
   const label = labelOf(listings, worktreeId);
   const project = projectsOf(listings).find(({ id }) => id === deskFor(useApp.getState(), worktreeId));
   const merged = useApp((state) => state.merged);
   const pulls = useApp((state) => state.pullRequests);
   const tabs = useApp((state) => state.tabsByWorktree);
   const done = useFinished(({ ids }) => ids);
   const next = useChats((chats) => chats[chatId ?? '']?.state.next?.to);
   const changed = useHead(worktreeId, true, undefined)?.changed;
   const [held, setHeld] = useState('');
   const [name, setName] = useState(() => (chatId ? branchName(tabTitle(tab)) : ''));
   // Why it cannot move now, said before anything is pressed. VI: Vì sao chưa chuyển được, nói trước khi bấm.
   useEffect(() => {
      if (chatId && !label?.gone) void api.chat.moveLook(chatId).then(({ no }) => no && setHeld(say(no)), (cause) => setHeld(reasonOf(cause)));
   }, []);
   const act = (then: () => void) => () => {
      onPick();
      then();
   };
   const chatsAt = (id: string) => (tabs[id] ?? []).filter((one) => one.chatId && one.id !== tab.id && !done.has(one.id));
   const mates = chatsAt(worktreeId);
   const pr = pulls[worktreeId]?.pr;
   const go = (id: string) => act(() => (chatId ? void askMove(tab, id) : void newTab(id).catch(showProblem)));
   const make = () => {
      const branch = name.trim();
      if (!isBranchName(branch)) return showFailure({ vi: 'Tên nhánh không được trống, không có dấu cách hay ký tự ~ ^ : ? *', en: 'A branch name cannot be empty or hold spaces or ~ ^ : ? *' });
      if (project?.repos.some(({ repo, worktrees }) => worktreeId.startsWith(`${repo.id}::`) && worktrees.some((one) => one.branch === branch))) return showFailure({ vi: `Nhánh ${branch} đã có. Chọn nó ở danh sách phía trên.`, en: `The branch ${branch} exists. Choose it in the list above.` });
      act(() => void askMove(tab, { branch }))();
   };
   return (
      <div data-branch-menu className="text-[13px]">
         <div className="px-2 pt-1 pb-2">
            <b className="block font-mono text-[13px] font-medium break-all">{label?.text}</b>
            <span className="text-[12.5px] text-muted-foreground">
               {label?.gone
                  ? say({ vi: 'Worktree không còn', en: 'The worktree is gone' })
                  : [
                       label?.main ? say({ vi: 'Thư mục chính', en: 'The main folder' }) : say({ vi: 'Worktree riêng', en: 'Its own worktree' }),
                       changed === undefined ? '' : changed ? say({ vi: `${changed} file chưa commit`, en: `${changed} ${changed === 1 ? 'file' : 'files'} not committed` }) : say({ vi: 'không có thay đổi', en: 'no changes' }),
                       pr && `#${pr.number}`,
                    ].filter(Boolean).join(' · ')}
            </span>
            {!!mates.length && <span className="block text-[12.5px] text-muted-foreground">{say({ vi: 'Cùng ở đây:', en: 'Also here:' })} {mates.map((one) => tabTitle(one)).join(', ')}</span>}
         </div>
         {next && <MenuItem onClick={act(() => void api.chat.moveCancel(chatId!).catch(showProblem))}><X />{say({ vi: `Thôi chuyển sang ${branchOfTarget(next)}`, en: `Do not move to ${branchOfTarget(next)}` })}</MenuItem>}
         {!label?.gone && (
            <>
               <MenuItem onClick={act(() => showChanges(tab, worktreeId))}><FileDiff />{say({ vi: 'Xem thay đổi', en: 'See the changes' })}</MenuItem>
               <MenuItem onClick={act(() => void newTab(worktreeId).catch(showProblem))}><SquareTerminal />{say({ vi: 'Terminal mới ở đây', en: 'New terminal here' })}</MenuItem>
               <MenuItem onClick={act(() => void api.worktrees.openFolder(worktreeId).catch(showProblem))}><FolderOpen />{say({ vi: 'Mở thư mục', en: 'Open the folder' })}</MenuItem>
            </>
         )}
         <div className="mx-2 my-1 border-t border-border" />
         <MenuLabel>{chatId ? say({ vi: 'Chuyển chat này sang', en: 'Move this chat to' }) : say({ vi: 'Terminal ở lại thư mục lúc mở. Mở cái mới ở', en: 'A terminal stays in the folder it began in. Open a new one on' })}</MenuLabel>
         {held && <p role="status" className="m-0 px-2 py-1 text-[12.5px] text-agent-question">{held}</p>}
         {project?.repos.map(({ repo, worktrees }) => (
            <div key={repo.id} role="group" aria-label={repo.displayName}>
               {project.repos.length > 1 && <MenuLabel><b className="font-semibold text-foreground">{repo.displayName}</b></MenuLabel>}
               {worktrees
                  .filter((one) => one.id === worktreeId || (!one.discovered && !merged.includes(one.id) && pulls[one.id]?.pr?.state !== 'merged'))
                  .toSorted((one, other) => Number(other.isMainWorktree) - Number(one.isMainWorktree))
                  .map((one) => <Place key={one.id} worktree={one} here={one.id === worktreeId} chats={chatsAt(one.id).length} disabled={!!held} onClick={go(one.id)} />)}
            </div>
         ))}
         {chatId && !label?.gone && (
            <>
               <div className="mx-2 my-1 border-t border-border" />
               <MenuLabel>{say({ vi: 'Nhánh riêng mới, từ chỗ chat đang làm', en: 'A new branch, from where the chat is now' })}</MenuLabel>
               <form className="flex gap-1.5 px-2 pt-0.5 pb-1.5" onSubmit={(event) => (event.preventDefault(), make())}>
                  <input value={name} disabled={!!held} onChange={(event) => setName(event.target.value)} spellCheck={false} aria-label={say({ vi: 'Tên nhánh mới', en: 'Name of the new branch' })} className="h-8 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2.5 font-mono text-[12.5px] outline-none focus:border-ring" />
                  <Button primary type="submit" disabled={!!held}>{say({ vi: 'Chuyển', en: 'Move' })}</Button>
               </form>
            </>
         )}
      </div>
   );
}
function Place({ worktree: { branch, head, name }, here, chats, disabled, onClick }: { worktree: Worktree; here: boolean; chats: number; disabled: boolean; onClick: () => void }) {
   const say = useSay();
   const words = <span className="min-w-0 truncate">{branch || head?.slice(0, 8) || name}</span>;
   return here
      ? <div className="flex items-center gap-2 px-2 py-1.5 text-[13px] [&_svg]:size-4"><Check />{words}<span className="ml-auto shrink-0 text-xs text-muted-foreground">{say({ vi: 'đang ở đây', en: 'here now' })}</span></div>
      : <MenuItem disabled={disabled} hint={chats ? `${chats} chat` : undefined} onClick={onClick}><GitBranch className="shrink-0" />{words}</MenuItem>;
}

const Choice = ({ on, disabled, title, about, onClick }: { on: boolean; disabled?: boolean; title: string; about: string; onClick: () => void }) => (
   <button type="button" role="radio" aria-checked={on} disabled={disabled} tabIndex={on ? 0 : -1} onClick={onClick} className={cn('flex w-full items-start gap-2.5 rounded-[9px] px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-55', on ? 'shadow-[0_0_0_2px_var(--hot)]' : 'shadow-[0_0_0_1px_var(--border)] enabled:hover:bg-foreground/5')}>
      <span aria-hidden className={cn('mt-[3px] size-3.5 shrink-0 rounded-full border', on ? 'border-[4px] border-hot' : 'border-muted-foreground')} />
      <span className="min-w-0"><b className="block font-medium">{title}</b><span className="text-[12.5px] text-muted-foreground">{about}</span></span>
   </button>
);
const Ways = ({ label, children }: { label: string; children: ReactNode }) => (
   <div
      role="radiogroup"
      aria-label={label}
      className="flex flex-col gap-[7px]"
      onKeyDown={(event) => {
         const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
         const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=radio]:not(:disabled)')];
         const at = all.indexOf(event.target as HTMLElement);
         if (!by || at < 0) return;
         event.preventDefault();
         const one = all[(at + by + all.length) % all.length]!;
         one.click();
         one.focus();
      }}
   >
      <span aria-hidden className="text-[13px] font-medium">{label}</span>
      {children}
   </div>
);

const WHY: Record<MoveMisfit['why'], (to: string) => { vi: string; en: string }> = {
   conflict: (to) => ({ vi: `không khớp với bản ở ${to}`, en: `does not fit the version on ${to}` }),
   dirty: (to) => ({ vi: `${to} cũng đang sửa file này`, en: `${to} has changes in it too` }),
   taken: (to) => ({ vi: `${to} đã có file cùng tên`, en: `${to} has a file of that name` }),
   kind: () => ({ vi: 'không phải file thường', en: 'not an ordinary file' }),
   big: () => ({ vi: 'lớn hơn 64 MB', en: 'over 64 MB' }),
};

// The question before a chat with work left behind goes. VI: Câu hỏi trước khi một chat còn việc dở chuyển đi.
export function MoveDialog() {
   const asking = useMoves((state) => state.asking);
   return asking ? <Ask key={`${asking.tab.id} ${JSON.stringify(asking.to)}`} asking={asking} /> : null;
}
function Ask({ asking: { tab, to: asked, look, misfits, made: before } }: { asking: Asking }) {
   const say = useSay();
   const [to, setTo] = useState<Target>(asked);
   const [made, setMade] = useState(before);
   const mine = look.files.filter((file) => file.mine).map(({ path }) => path);
   const other = otherRepo(tab, asked);
   const [now, setNow] = useState(false);
   const [keep, setKeep] = useState<ChatMove['keep']>((mine.length || look.busy) && !other ? 'take' : 'leave');
   const [files, setFiles] = useState(mine);
   const [bad, setBad] = useState(misfits);
   const [busy, setBusy] = useState(false);
   const close = () => !busy && useMoves.setState({ asking: undefined });
   const name = tabTitle(tab);
   const from = branchOfTarget(tab.worktreeId);
   const there = branchOfTarget(to);
   const stops = keep === 'take' ? bad.filter(({ path }) => files.includes(path)) : [];
   const { files: all } = look;
   const go = async () => {
      setBusy(true);
      const { place, made: branch, cause, misfits, waits } = await moveTo(tab, to, { made, keep: all.length ? keep : 'leave', files: keep === 'leave' ? [] : files, seen: all.map(({ path }) => path), message: name }, now);
      setBusy(false);
      setTo(place);
      setMade(branch);
      if (cause) return showProblem(cause);
      if (misfits) return setBad(misfits);
      useMoves.setState({ asking: undefined });
      if (waits && !now) useMoves.setState({ done: undefined });
   };
   const tick = (path: string) => setFiles(files.includes(path) ? files.filter((one) => one !== path) : [...files, path]);
   return (
      <Dialog open onClose={close} width="w-[560px]">
         <h2 className="m-0 text-lg font-semibold">{say({ vi: `Chuyển “${name}” sang ${there}`, en: `Move “${name}” to ${there}` })}</h2>
         {!!stops.length && (
            <Strip bad flat role="alert" buttons={<Button className="h-7!" onClick={() => setFiles(files.filter((path) => !stops.some((one) => one.path === path)))}>{say({ vi: `Để ${stops.length} file đó lại`, en: stops.length === 1 ? 'Leave that file here' : `Leave those ${stops.length} files here` })}</Button>}>
               <b className="font-semibold">{say({ vi: 'Chưa chuyển, và chưa có gì thay đổi.', en: 'Nothing was moved, and nothing has changed.' })}</b>{' '}
               {say({ vi: `Phần sửa ở ${pathsOf(stops)} không mang sang ${there} được.`, en: `The changes in ${pathsOf(stops)} cannot go to ${there}.` })}
            </Strip>
         )}
         {look.busy && (
            <Ways label={look.behind ? say({ vi: 'Agent còn việc đang chạy nền', en: 'The agent still has work running in the background' }) : say({ vi: 'Agent đang làm dở', en: 'The agent is in the middle of a turn' })}>
               <Choice on={!now} onClick={() => setNow(false)} title={look.behind ? say({ vi: 'Chuyển khi việc đó xong', en: 'Move when that work ends' }) : say({ vi: 'Chuyển khi lượt này xong', en: 'Move when this turn ends' })} about={say({ vi: `Agent làm nốt ở ${from}. Nhãn nhánh hiện nơi sắp chuyển tới.`, en: `It finishes on ${from}. The label shows where it goes next.` })} />
               <Choice on={now} onClick={() => setNow(true)} title={look.behind ? say({ vi: 'Dừng việc đó và chuyển ngay', en: 'Stop that work and move now' }) : say({ vi: 'Dừng lượt này và chuyển ngay', en: 'Stop this turn and move now' })} about={say({ vi: 'Việc đang làm dở ngừng lại; file đã sửa vẫn còn.', en: 'What it is doing stops; files already changed are kept.' })} />
            </Ways>
         )}
         {!!all.length && (
            <Ways label={say({ vi: `${from} còn ${all.length} file chưa commit`, en: `${from} has ${all.length} ${all.length === 1 ? 'file' : 'files'} not committed` })}>
               <Choice on={keep === 'take'} disabled={other} onClick={() => setKeep('take')} title={say({ vi: 'Mang file đã chọn theo', en: 'Bring the chosen files' })} about={other ? say({ vi: 'Repo khác nên file không mang theo được.', en: 'Another repo, so files cannot go along.' }) : say({ vi: `Chúng rời ${from} và nằm ở ${there}, vẫn chưa commit. File không chọn ở nguyên.`, en: `They leave ${from} and lie on ${there}, still not committed. The rest stay.` })} />
               <Choice on={keep === 'commit'} onClick={() => setKeep('commit')} title={say({ vi: `Commit file đã chọn vào ${from} rồi chuyển`, en: `Commit the chosen files to ${from}, then move` })} about={say({ vi: 'Dùng khi việc ở đây đã xong.', en: 'For when the work here is done.' })} />
               <Choice on={keep === 'leave'} onClick={() => setKeep('leave')} title={say({ vi: `Để hết lại ở ${from}`, en: `Leave them all on ${from}` })} about={say({ vi: 'Không file nào bị đụng tới. Agent bắt đầu ở nhánh kia mà không có các thay đổi này.', en: 'No file is touched. The agent starts on the other branch without them.' })} />
            </Ways>
         )}
         {!!all.length && keep !== 'leave' && (
            <div className="flex flex-col gap-1.5">
               <div role="group" aria-label={say({ vi: 'Chọn file', en: 'Choose files' })} className="max-h-52 overflow-y-auto rounded-[9px] border border-border p-1">
                  {all.map((file) => <Row key={file.path} file={file} on={files.includes(file.path)} why={stops.find(({ path }) => path === file.path)?.why} to={there} onClick={() => tick(file.path)} />)}
               </div>
               <p className="m-0 text-[12.5px] text-muted-foreground">
                  {all.some(({ mine, others }) => mine && others.length)
                     ? say({ vi: 'File hai chat cùng sửa được mang nguyên cả file, gồm phần của chat kia.', en: 'A file two chats edited goes whole, with the other chat’s part.' })
                     : say({ vi: 'Chọn sẵn file agent sửa bằng công cụ của nó. File sửa qua lệnh shell thì Flowie không biết của ai; bạn tự chọn.', en: 'Files the agent edited with its own tools are chosen. Flowie cannot tell who changed a file through a shell command; choose those yourself.' })}
                  {look.busy && say({ vi: ' File agent còn sửa từ giờ tới lúc chuyển cũng theo cách này.', en: ' Files it still edits before it moves go the same way.' })}
               </p>
            </div>
         )}
         <div className="flex items-center justify-end gap-2">
            {busy && <span role="status" className="mr-auto flex items-center gap-2 text-[13px] text-muted-foreground"><Running />{typeof to === 'string' ? say({ vi: 'Đang chuyển…', en: 'Moving…' }) : say({ vi: 'Đang tạo nhánh…', en: 'Making the branch…' })}</span>}
            <Button disabled={busy} onClick={close}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary disabled={busy || !!stops.length || (!!all.length && keep !== 'leave' && !files.length && !look.busy)} onClick={() => void go()}>
               {look.busy && !now ? say({ vi: 'Chuyển khi xong', en: 'Move when done' }) : say({ vi: 'Chuyển', en: 'Move' })}
            </Button>
         </div>
      </Dialog>
   );
}
const pathsOf = (files: { path: string }[]) => files.slice(0, 3).map(({ path }) => path).join(', ') + (files.length > 3 ? ` (+${files.length - 3})` : '');
const nameOfChat = (chatId: string) => {
   const tab = Object.values(useApp.getState().tabsByWorktree).flat().find((one) => one.chatId === chatId);
   return tab ? `“${tabTitle(tab)}”` : sayNow({ vi: 'chat khác', en: 'another chat' });
};
function Row({ file: { path, mine, others }, on, why, to, onClick }: { file: MoveFile; on: boolean; why?: MoveMisfit['why']; to: string; onClick: () => void }) {
   const say = useSay();
   const owners = [mine && say({ vi: 'chat này', en: 'this chat' }), ...others.map(nameOfChat)].filter(Boolean);
   const words = why ? say(WHY[why](to)) : owners.join(say({ vi: ' và ', en: ' and ' })) || say({ vi: 'không rõ của ai', en: 'unknown' });
   return (
      <button type="button" role="checkbox" aria-checked={on} aria-label={`${path}, ${words}`} onClick={onClick} className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-foreground/5">
         <span aria-hidden className={cn('grid size-4 shrink-0 place-items-center rounded-[4px] border [&_svg]:size-3', on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground')}>{on && <Check />}</span>
         <span title={path} className={cn('min-w-0 flex-1 truncate font-mono text-xs', why && 'text-destructive')}>{path}</span>
         <span title={words} className={cn('max-w-[50%] shrink-0 truncate text-xs', why ? 'text-destructive' : owners.length > 1 ? 'text-agent-question' : 'text-muted-foreground')}>{words}</span>
      </button>
   );
}

function Strip({ bad, flat, role = 'status', buttons, children }: { bad?: boolean; flat?: boolean; role?: 'status' | 'alert'; buttons?: ReactNode; children: ReactNode }) {
   return (
      <div role={role} data-chat-strip className={cn('shrink-0 rounded-[10px] border px-3 py-2 text-[13px]', !flat && 'mx-auto mb-2 w-[calc(100%-20px)] max-w-[var(--chat-width)]', bad ? 'border-destructive/34 bg-destructive/9' : 'border-agent-question/30 bg-agent-question/10')}>
         <p className="m-0 [overflow-wrap:anywhere] whitespace-pre-wrap">{children}</p>
         {buttons && <div className="mt-2 flex flex-wrap gap-2">{buttons}</div>}
      </div>
   );
}
const SMALL = 'h-7! px-2.5! text-[12.5px]!';

// What stands over the message box while the chat cannot go on, or shares its files with another agent.
// VI: Thứ nằm trên ô nhập khi chat chưa làm tiếp được, hoặc đang chung file với agent khác.
export function MoveStrip({ tab, state, records }: { tab: Tab; state: ChatState; records: ChatRecord[] }) {
   const say = useSay();
   const label = useApp((app) => labelOf(app.listings, tab.worktreeId));
   const { stuck, moving, next } = state;
   const chatId = tab.chatId!;
   const act = (work: Promise<unknown>) => void work.catch(showProblem);
   if (moving) return <Strip><span className="flex items-center gap-2"><Running />{say({ vi: 'Đang chuyển chat sang worktree khác. Tin gửi lúc này sẽ chờ.', en: 'Moving the chat to another worktree. A message sent now waits.' })}</span></Strip>;
   if (stuck?.held) return <Strip bad role="alert" buttons={<Button primary className={SMALL} onClick={() => act(api.chat.moveRetry(chatId))}>{say({ vi: 'Thử lại ngay', en: 'Try again now' })}</Button>}>{saidOf(stuck.said, say)}</Strip>;
   if (stuck) {
      const there = branchOfTarget(stuck.to);
      return (
         <Strip
            bad
            role="alert"
            buttons={
               <>
                  <Button primary className={SMALL} onClick={() => void askMove(tab, stuck.to, stuck.files, stuck.made)}>{say({ vi: 'Chọn lại', en: 'Choose again' })}</Button>
                  <Button className={SMALL} onClick={() => act(api.chat.moveCancel(chatId))}>{say({ vi: 'Ở lại nhánh này', en: 'Stay on this branch' })}</Button>
               </>
            }
         >
            <b className="font-semibold">{say({ vi: `Chưa chuyển được sang ${there}, chưa có gì thay đổi.`, en: `Not moved to ${there}; nothing has changed.` })}</b>{' '}
            {stuck.files ? say({ vi: `Phần sửa ở ${pathsOf(stuck.files)} không mang sang được.`, en: `The changes in ${pathsOf(stuck.files)} cannot go there.` }) : saidOf(stuck.said, say)}
         </Strip>
      );
   }
   if (label?.gone) return <GoneStrip tab={tab} />;
   return next ? null : <BesideStrip tab={tab} records={records} />;
}
// The daemon gives its words in both languages, one line each. VI: Daemon đưa lời bằng cả hai ngôn ngữ, mỗi ngôn ngữ một dòng.
const saidOf = (said: string | undefined, say: ReturnType<typeof useSay>) => {
   const [vi = '', en = vi] = said?.split('\n') ?? [];
   return say({ vi, en });
};

function GoneStrip({ tab }: { tab: Tab }) {
   const say = useSay();
   const repoId = tab.worktreeId.split('::')[0]!;
   const folder = tab.worktreeId.split(/[\\/]/).pop()!;
   const main = useApp((state) => state.listings.find(({ repo }) => repo.id === repoId)?.worktrees.find(({ isMainWorktree }) => isMainWorktree));
   // Its branch is most often still there: Flowie names the folder after it. VI: Nhánh của nó thường vẫn còn: Flowie đặt tên thư mục theo nhánh.
   const [branch, setBranch] = useState<string>();
   const [busy, setBusy] = useState(false);
   useEffect(() => {
      if (main) void api.git.branches(main.id).then(({ names }) => setBranch(names.find((one) => one === folder) ?? names.find((one) => one.split('/').pop() === folder)), () => {});
   }, [main?.id, folder]);
   const again = async () => {
      setBusy(true);
      try {
         const made = await api.worktrees.create({ repoId, name: folder, branch, branchMode: 'existing' });
         await refresh();
         // In the old folder it is the worktree the chat works in already. VI: Nằm đúng thư mục cũ thì đó chính là worktree chat đang làm.
         if (made.id !== tab.worktreeId) await askMove(tab, made.id);
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
      }
   };
   return (
      <Strip
         bad
         buttons={
            <>
               {main && <Button primary disabled={busy} className={SMALL} onClick={() => void askMove(tab, main.id)}>{say({ vi: `Làm tiếp ở ${main.branch || main.name}`, en: `Go on in ${main.branch || main.name}` })}</Button>}
               {branch && <Button disabled={busy} className={SMALL} onClick={() => void again()}>{say({ vi: 'Tạo lại nhánh', en: 'Bring the branch back' })}</Button>}
            </>
         }
      >
         <b className="font-semibold">{say({ vi: 'Worktree của chat này không còn.', en: 'The worktree of this chat is gone.' })}</b>{' '}
         {say({ vi: 'Bạn vẫn đọc lại được. Muốn nhắn tiếp thì chọn nơi làm việc cho chat.', en: 'You can still read it. To go on, choose where the chat works.' })}
      </Strip>
   );
}

// Told by name alone: this runs over every record of both chats at every event. VI: Chỉ xét theo tên: phép đếm này chạy qua mọi bản ghi của cả hai chat ở mỗi sự kiện.
const WRITES = new Set(['Edit', 'MultiEdit', 'NotebookEdit', 'Patch', 'Write']);
const editsIn = (records: ChatRecord[] = []) => records.reduce((sum, one) => sum + Number(one.kind === 'tool' && !!one.done && WRITES.has(one.name)), 0);
function BesideStrip({ tab, records }: { tab: Tab; records: ChatRecord[] }) {
   const say = useSay();
   const near = useBeside(tab);
   const allowed = useMoves(({ beside }) => beside[tab.id] === tab.worktreeId);
   const [both, setBoth] = useState<MoveLook['files']>([]);
   // Who wrote what is read again after each edit of either chat, and only while two agents share the files.
   // VI: Ai ghi file nào được đọc lại sau mỗi lần một trong hai chat sửa, và chỉ khi hai agent đang chung file.
   const nearId = near?.chatId;
   const edits = near ? editsIn(records) : 0;
   const theirs = useChats((chats) => (nearId ? editsIn(chats[nearId]?.records) : 0));
   useEffect(() => {
      if (!nearId || allowed) return setBoth([]);
      let current = true;
      void api.chat.moveLook(tab.chatId!).then(({ files }) => current && setBoth(files.filter(({ mine, others }) => mine && others.includes(nearId))), () => {});
      return () => void (current = false);
   }, [nearId, edits, theirs, allowed]);
   if (!near || allowed) return null;
   const branch = branchOfTarget(tab.worktreeId);
   const own = <Button primary className={SMALL} onClick={() => void askMove(tab, { branch: branchName(tabTitle(tab)) || `chat-${tab.chatId!.slice(0, 6)}` })}>{say({ vi: 'Chuyển chat này sang nhánh riêng', en: 'Move this chat to its own branch' })}</Button>;
   if (both.length) {
      return (
         <Strip
            bad
            role="alert"
            buttons={
               <>
                  {own}
                  <Button className={SMALL} onClick={() => showChanges(tab)}>{say({ vi: 'Xem thay đổi', en: 'See the changes' })}</Button>
                  <Button className={SMALL} onClick={() => void api.chat.stop(nearId!).catch(showProblem)}>{say({ vi: `Dừng “${tabTitle(near)}”`, en: `Stop “${tabTitle(near)}”` })}</Button>
               </>
            }
         >
            <b className="font-semibold">{say({ vi: `Cả hai agent đã sửa ${pathsOf(both)}.`, en: `Both agents changed ${pathsOf(both)}.` })}</b>{' '}
            {say({ vi: 'Xem lại trước khi commit: phần của hai bên đang nằm chung.', en: 'Look before you commit: both parts are in the same file.' })}
         </Strip>
      );
   }
   return (
      <Strip buttons={<>{own}<Button className={SMALL} onClick={() => useMoves.setState(({ beside }) => ({ beside: { ...beside, [tab.id]: tab.worktreeId } }))}>{say({ vi: 'Vẫn làm chung', en: 'Work side by side' })}</Button></>}>
         <b className="font-semibold">“{tabTitle(near)}”</b> {say({ vi: `cũng đang làm ở ${branch}. Hai agent có thể ghi đè lên nhau.`, en: `is also at work on ${branch}. The two can write over each other.` })}
      </Strip>
   );
}

// Where the chat went, across the chat at that place. VI: Chat đã sang đâu, vẽ ngang chat ở đúng chỗ đó.
export function MovedLine({ record: { text, moved } }: { record: Extract<ChatRecord, { kind: 'note' }> }) {
   const say = useSay();
   const { keep, count, files, back } = moved!;
   const what = back
      ? say({ vi: 'đã hoàn tác', en: 'taken back' })
      : !count
        ? ''
        : keep === 'take'
          ? say({ vi: `mang theo ${count} file`, en: `brought ${count} ${count === 1 ? 'file' : 'files'}` })
          : say({ vi: `đã commit ${count} file`, en: `committed ${count} ${count === 1 ? 'file' : 'files'}` });
   return (
      <div data-note="moved" title={files?.join('\n')} className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
         <span className="h-px flex-1 bg-border" />
         <GitBranch className="size-[13px] shrink-0" />
         <span className="min-w-0 [overflow-wrap:anywhere]">{text}{what && ` · ${what}`}</span>
         <span className="h-px flex-1 bg-border" />
      </div>
   );
}

// The move just made, and the way back while there is one: not while the agent works, nor once the chat has gone on elsewhere.
// VI: Lần chuyển vừa xong, và đường quay lại khi còn: không khi agent đang làm, cũng không khi chat đã sang nơi khác.
export function MovedNotice() {
   const say = useSay();
   const docked = useApp((state) => state.layout === 'dock');
   const done = useMoves((state) => state.done);
   const usable = useChats((chats) => {
      const state = chats[done?.chatId ?? '']?.state;
      return !!state && state.worktreeId === done!.to && state.status !== 'working' && state.status !== 'starting' && state.status !== 'waiting' && !state.moving && !state.stuck;
   });
   // The chat is still on its way when it is first seen at the new place, so the way back is over only once there was one.
   // VI: Lúc mới thấy chat ở chỗ mới thì nó còn đang chuyển, nên chỉ coi là hết đường quay lại sau khi đã từng có.
   const [had, used] = [useRef<object>(undefined), useRef<object>(undefined)];
   const [over, setOver] = useState(false);
   if (usable) had.current = done;
   else if (done && had.current === done) used.current = done;
   useEffect(() => {
      if (!done || over) return;
      const timer = setTimeout(() => useMoves.setState({ done: undefined }), 12_000);
      return () => clearTimeout(timer);
   }, [done, over]);
   if (!done) return null;
   return createPortal(
      <div data-moved-notice role="status" onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} className={cn('pop-in glass fixed right-4 z-50 flex max-w-[420px] items-center gap-3 rounded-xl border border-border px-4 py-2.5 [--pop-from:14px]', docked ? 'bottom-[62px]' : 'bottom-8')}>
         <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{say({ vi: `“${done.name}” giờ làm ở `, en: `“${done.name}” now works on ` })}<b className="font-semibold">{branchOfTarget(done.to)}</b></span>
         {usable && used.current !== done && <Button className={SMALL} onClick={() => undoMove(done.chatId)}>{say({ vi: 'Hoàn tác', en: 'Undo' })}</Button>}
         <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={() => useMoves.setState({ done: undefined })}><X /></IconButton>
         <Leave to={8} />
      </div>,
      document.body
   );
}
