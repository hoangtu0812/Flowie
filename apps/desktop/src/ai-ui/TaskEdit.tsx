// Changing a Flowie task from the Tasks tile (DTD-2273): its status, a comment on it, and a new task. Nothing is sent before the
// person presses; what was typed stays when sending fails.
// VI: Sửa task Flowie từ ô Tasks (DTD-2273): trạng thái, bình luận, và task mới. Không gửi gì trước khi người dùng bấm; chữ đã gõ vẫn
// VI: còn khi gửi không được.
import { Check, ChevronDown, Circle, CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleX } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FlowieCategory, FlowieComment, FlowieRights, FlowieTask, FlowieTeam, Named, NewFlowieTask, Repo } from '../ai/types';
import { api, RequestFailed } from './api';
import { Markdown } from './chat/Markdown';
import { reasonOf } from './CodeView';
import { MAC } from './keys';
import { ago } from './Results';
import { openSettings, showProblem, useApp, useSay } from './store';
import { statusColor, statusesOf } from './task-view';
import { makeTask, moveTask, writeComment } from './tasks';
import { Button, cn, Dialog, MenuItem, Popover } from './ui';

type Link = NonNullable<Repo['flowie']>;
export const PRIORITY: Record<FlowieTask['priority'], { vi: string; en: string }> = {
   URGENT: { vi: 'Khẩn', en: 'Urgent' }, HIGH: { vi: 'Cao', en: 'High' }, MEDIUM: { vi: 'Vừa', en: 'Medium' }, LOW: { vi: 'Thấp', en: 'Low' }, NONE: { vi: 'Không ưu tiên', en: 'No priority' },
};

// The shape tells the kind of status apart where the colours are alike or not seen. VI: Hình cho biết nhóm trạng thái khi màu giống nhau hoặc không nhìn ra màu.
const SHAPES: Record<FlowieCategory, typeof Circle> = { TRIAGE: CircleAlert, BACKLOG: CircleDashed, UNSTARTED: Circle, STARTED: CircleDot, COMPLETED: CircleCheck, CANCELED: CircleX };
export function StatusMark({ name, category }: { name: string; category: FlowieCategory }) {
   const Shape = SHAPES[category] ?? Circle;
   return <span data-status={name} title={name} className="flex shrink-0" style={{ color: statusColor(name, category) }}><Shape aria-hidden className="size-3.5" strokeWidth={2.5} /></span>;
}

// What the token may change; undefined until the server has said. VI: Token được thay đổi những gì; undefined tới khi server trả lời.
export function useRights() {
   const [rights, setRights] = useState<FlowieRights>();
   useEffect(() => {
      let gone = false;
      void api.flowie.rights().then((found) => !gone && setRights(found), () => {});
      return () => void (gone = true);
   }, []);
   return rights;
}

// The names are the ones the web shows where a connection is made. VI: Tên quyền đúng như web hiện ở nơi tạo kết nối.
const RIGHTS: Record<keyof FlowieRights, string[]> = { move: ['Change task status', 'Write comments'], comment: ['Read comments', 'Write comments'], create: ['Create and edit tasks'] };
export function MissingRights({ lacks, onLeave }: { lacks: (keyof FlowieRights)[]; onLeave: () => void }) {
   const say = useSay();
   const address = useApp((state) => state.settings?.flowie?.address);
   if (!lacks.length || !address) return null;
   const names = [...new Set(lacks.flatMap((one) => RIGHTS[one]))].join(', ');
   return (
      <div role="note" data-missing-rights className="flex flex-wrap items-center gap-2 rounded-lg bg-foreground/5 px-3 py-2 text-xs">
         <span className="basis-full">{say({ vi: `Token đang dùng thiếu quyền: ${names}. Tạo kết nối có các quyền này trên web, rồi dán token mới vào cài đặt.`, en: `The token in use lacks: ${names}. Create a connection with these on the web, then paste its token in the settings.` })}</span>
         <Button className="h-7 text-xs" onClick={() => void api.flowie.tokenPage(address).catch(showProblem)}>{say({ vi: 'Tạo token trên web', en: 'Create a token on the web' })}</Button>
         <Button className="h-7 text-xs" onClick={() => (onLeave(), openSettings('flowie'))}>{say({ vi: 'Mở cài đặt Flowie', en: 'Open Flowie settings' })}</Button>
      </div>
   );
}

// The task's status as a button that lists its team's. VI: Trạng thái của task, là nút mở danh sách trạng thái của team.
export function StatusButton({ task, team, link, disabled, onProblem }: { task: FlowieTask; team: FlowieTeam; link: Link; disabled: boolean; onProblem: (reason: string) => void }) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const button = useRef<HTMLSpanElement>(null);
   const close = () => setOpen(false);
   return (
      <span ref={button} className="relative inline-block">
         <button type="button" data-change-status disabled={disabled} aria-haspopup="menu" aria-expanded={open} aria-label={say({ vi: `Trạng thái: ${task.statusName}. Đổi`, en: `Status: ${task.statusName}. Change` })} onClick={() => setOpen(!open)} className="rounded-md px-1 font-medium text-foreground enabled:hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring">
            {task.statusName}
            {!disabled && <ChevronDown aria-hidden className="ml-0.5 inline size-3" />}
         </button>
         <Popover open={open} onClose={close} anchor={button} className="top-full left-0 mt-1 max-h-80">
            <div role="menu" aria-label={say({ vi: 'Đổi trạng thái', en: 'Change the status' })}>
               {statusesOf(team, task).map(({ name, category }) => (
                  <MenuItem
                     key={name}
                     role="menuitem"
                     hint={name === task.statusName && <Check aria-label={say({ vi: 'đang chọn', en: 'now' })} />}
                     onClick={() => {
                        close();
                        button.current?.querySelector('button')?.focus();
                        onProblem('');
                        void moveTask(task, { statusName: name, category }, link).catch((cause) => onProblem(reasonOf(cause)));
                     }}
                  >
                     <StatusMark name={name} category={category} />
                     {name}
                  </MenuItem>
               ))}
            </div>
         </Popover>
      </span>
   );
}

// A task's comments, oldest at the top as they are read, twenty at a time. VI: Bình luận của task, cũ ở trên như khi đọc, mỗi lần hai mươi.
export function useComments(id: string) {
   const [comments, setComments] = useState<FlowieComment[]>();
   const [older, setOlder] = useState<string>();
   const [problem, setProblem] = useState('');
   const gone = useRef(false);
   const read = async (cursor?: string) => {
      setProblem('');
      try {
         const page = await api.flowie.comments(id, cursor);
         if (gone.current) return;
         setComments((held = []) => [...new Map([...held, ...page.items].map((one) => [one.id, one])).values()].sort((one, other) => one.at - other.at));
         // Reading the newest again, after sending one, keeps the place reached in the older ones. VI: Đọc lại trang mới nhất sau khi gửi thì vẫn giữ chỗ đã đọc tới ở phần cũ.
         if (cursor || !comments) setOlder(page.older);
      } catch (cause) {
         if (!gone.current) setProblem(cause instanceof RequestFailed && cause.failure.flowie === 'scope' ? 'scope' : reasonOf(cause));
      }
   };
   useEffect(() => {
      gone.current = false;
      void read();
      return () => void (gone.current = true);
   }, [id]);
   return { comments, older, problem, read };
}

export function Comments({ comments, older, problem, read }: ReturnType<typeof useComments>) {
   const say = useSay();
   return (
      <section data-comments aria-label={say({ vi: 'Bình luận', en: 'Comments' })} className="mt-4 flex flex-col gap-3 border-t border-border pt-3">
         <h3 className="m-0 text-xs font-medium text-muted-foreground">{say({ vi: 'Bình luận', en: 'Comments' })}</h3>
         {older && <Button className="h-7 self-start text-xs" onClick={() => void read(older)}>{say({ vi: 'Xem bình luận cũ hơn', en: 'Show older comments' })}</Button>}
         {comments?.map(({ id, author, at, text, reply }) => (
            <article key={id} data-comment={id} className={cn(reply && 'ml-4 border-l border-border pl-3')}>
               <p className="m-0 mb-0.5 text-xs text-muted-foreground" title={new Date(at).toLocaleString()}><b className="font-medium text-foreground">{author ?? say({ vi: 'Người ngoài team', en: 'Someone outside the team' })}</b> · {say(ago(at))}</p>
               <Markdown text={text} />
            </article>
         ))}
         {problem ? (
            <p role="alert" className="m-0 text-destructive">{problem === 'scope' ? say({ vi: 'Token chưa có quyền đọc bình luận.', en: 'The token may not read comments.' }) : problem}</p>
         ) : (
            !comments?.length && <p role="status" className="m-0 text-muted-foreground">{comments ? say({ vi: 'Chưa có bình luận.', en: 'No comments yet.' }) : say({ vi: 'Đang đọc bình luận…', en: 'Reading the comments…' })}</p>
         )}
      </section>
   );
}

const AREA = 'w-full resize-y rounded-[9px] border border-border bg-background px-3 py-2 text-[13px] leading-[1.5] outline-none placeholder:text-muted-foreground focus-visible:border-ring';
const KEYS = <span className="font-mono text-2xs opacity-60">{MAC ? '⌘↵' : 'Ctrl ↵'}</span>;
const onSend = (send: () => void) => (event: React.KeyboardEvent) => {
   if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
   event.preventDefault();
   send();
};

// Comments typed and not sent, by task: closing the card keeps them. VI: Bình luận đã gõ mà chưa gửi, theo task: đóng thẻ thì vẫn giữ.
const unsent = new Map<string, string>();
export function WriteComment({ task, onSent }: { task: FlowieTask; onSent: () => void }) {
   const say = useSay();
   const [words, setWords] = useState(unsent.get(task.id) ?? '');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const gone = useRef(false);
   useEffect(() => ((gone.current = false), () => void (gone.current = true)), []);
   const type = (text: string) => (setWords(text), unsent.set(task.id, text));
   const send = async () => {
      if (busy || !words.trim()) return;
      setBusy(true);
      setProblem('');
      try {
         await writeComment(task.id, words.trim());
         unsent.delete(task.id);
         setWords('');
         if (!gone.current) onSent();
      } catch (cause) {
         // The card may be closed by now: then the app says it. VI: Thẻ có thể đã đóng: khi đó app báo.
         if (gone.current) showProblem(cause);
         else setProblem(reasonOf(cause));
      } finally {
         setBusy(false);
      }
   };
   return (
      <form data-write-comment className="flex flex-col gap-2" onSubmit={(event) => (event.preventDefault(), void send())} onKeyDown={onSend(() => void send())}>
         <textarea value={words} readOnly={busy} maxLength={20_000} rows={2} onChange={(event) => type(event.target.value)} aria-label={say({ vi: 'Viết bình luận', en: 'Write a comment' })} placeholder={say({ vi: 'Viết bình luận', en: 'Write a comment' })} className={cn(AREA, 'max-h-40 min-h-14')} />
         <div className="flex items-center justify-end gap-2">
            {problem && <p role="alert" className="m-0 min-w-0 flex-1 text-xs text-destructive">{problem}</p>}
            <Button type="submit" disabled={busy || !words.trim()} className="h-7">{busy ? say({ vi: 'Đang gửi…', en: 'Sending…' }) : say({ vi: 'Gửi bình luận', en: 'Send comment' })}{KEYS}</Button>
         </div>
      </form>
   );
}

const FIELD = 'h-9 w-full min-w-0 rounded-[9px] border border-border bg-background px-2.5 text-[13px] outline-none focus-visible:border-ring disabled:opacity-50';
const EMPTY = { title: '', description: '', priority: 'NONE' as FlowieTask['priority'], assigneeId: '', dueDate: '', teamId: '' };
// What was filled in and not made, by project: Escape and a press outside keep it, Cancel does not.
// VI: Phần đã điền mà chưa tạo, theo dự án: Escape và bấm ra ngoài thì giữ, Huỷ thì bỏ.
const started = new Map<string, typeof EMPTY>();

export function NewTask({ link, members, onClose, onMade }: { link: Link; members: Named[]; onClose: () => void; onMade: (id: string) => void }) {
   const say = useSay();
   const rights = useRights();
   const [form, setForm] = useState(started.get(link.projectId) ?? EMPTY);
   // A project open to every team: the task still belongs to one, and only its people can be given it.
   // VI: Dự án mở cho mọi team: task vẫn thuộc một team, và chỉ người của team đó nhận được.
   const [teams, setTeams] = useState<Named[]>();
   const [theirs, setTheirs] = useState<Named[]>([]);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const title = useRef<HTMLInputElement>(null);
   const teamId = link.teamId ?? (form.teamId || teams?.[0]?.id || '');
   const change = (some: Partial<typeof EMPTY>) =>
      setForm((now) => {
         const next = { ...now, ...some };
         started.set(link.projectId, next);
         return next;
      });
   useEffect(() => {
      if (link.teamId) return;
      let gone = false;
      void api.flowie.teams().then((found) => !gone && setTeams(found), (cause) => !gone && setProblem(reasonOf(cause)));
      return () => void (gone = true);
   }, [link.teamId]);
   useEffect(() => {
      if (link.teamId || !teamId) return;
      let gone = false;
      setTheirs([]);
      void api.flowie.team(teamId).then((team) => !gone && setTheirs(team.members), (cause) => !gone && setProblem(reasonOf(cause)));
      return () => void (gone = true);
   }, [link.teamId, teamId]);
   const people = link.teamId ? members : theirs;
   const name = form.title.trim();
   const make = async () => {
      if (busy) return;
      if (name.length < 2 || !teamId) return title.current!.focus();
      setBusy(true);
      setProblem('');
      const task: NewFlowieTask = { projectId: link.projectId, teamId, title: name, description: form.description.trim(), priority: form.priority, assigneeId: form.assigneeId || null, dueDate: form.dueDate || null };
      try {
         const id = await makeTask(task);
         started.delete(link.projectId);
         onMade(id);
      } catch (cause) {
         setProblem(reasonOf(cause));
         setBusy(false);
      }
   };
   const field = (label: string, child: ReactNode) => (
      <label className="flex min-w-0 flex-col gap-1.5">
         {label}
         {child}
      </label>
   );
   return (
      <Dialog open onClose={onClose} width="w-[520px]">
         <form data-new-task className="flex flex-col gap-3.5" onSubmit={(event) => (event.preventDefault(), void make())} onKeyDown={onSend(() => void make())}>
            <div>
               <h2 className="m-0 text-lg font-semibold">{say({ vi: 'Task mới', en: 'New task' })}</h2>
               <p className="m-0 truncate text-[13px] text-muted-foreground">{link.name}</p>
            </div>
            {rights && !rights.create && <MissingRights lacks={['create']} onLeave={onClose} />}
            {field(say({ vi: 'Tiêu đề', en: 'Title' }), <input ref={title} autoFocus required minLength={2} maxLength={500} value={form.title} onChange={(event) => change({ title: event.target.value })} className={FIELD} />)}
            {field(say({ vi: 'Mô tả', en: 'Description' }), <textarea rows={5} maxLength={10_000} value={form.description} onChange={(event) => change({ description: event.target.value })} className={cn(AREA, 'min-h-28')} />)}
            {!link.teamId && field('Team', <select value={teamId} disabled={!teams?.length} onChange={(event) => change({ teamId: event.target.value, assigneeId: '' })} className={FIELD}>{teams?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>)}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
               {field(
                  say({ vi: 'Ưu tiên', en: 'Priority' }),
                  <select value={form.priority} onChange={(event) => change({ priority: event.target.value as FlowieTask['priority'] })} className={FIELD}>
                     {(Object.keys(PRIORITY) as FlowieTask['priority'][]).map((one) => <option key={one} value={one}>{say(PRIORITY[one])}</option>)}
                  </select>
               )}
               {field(
                  say({ vi: 'Người nhận', en: 'Assignee' }),
                  <select value={form.assigneeId} onChange={(event) => change({ assigneeId: event.target.value })} className={FIELD}>
                     <option value="">{say({ vi: 'Chưa giao ai', en: 'Nobody' })}</option>
                     {people.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
               )}
               {field(say({ vi: 'Hạn', en: 'Due' }), <input type="date" value={form.dueDate} onChange={(event) => change({ dueDate: event.target.value })} className={FIELD} />)}
            </div>
            {problem && <p role="alert" className="m-0 text-[13px] text-destructive">{problem}</p>}
            <div className="flex items-center justify-end gap-2">
               <Button onClick={() => (started.delete(link.projectId), onClose())}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
               <Button primary type="submit" disabled={busy || rights?.create === false}>{busy ? say({ vi: 'Đang tạo…', en: 'Creating…' }) : say({ vi: 'Tạo task', en: 'Create task' })}{KEYS}</Button>
            </div>
         </form>
      </Dialog>
   );
}
