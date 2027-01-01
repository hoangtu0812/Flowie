'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { DateInput } from '@/components/common/date-input';
import {
   AlertDialog,
   AlertDialogCancel,
   AlertDialogContent,
   AlertDialogDescription,
   AlertDialogFooter,
   AlertDialogHeader,
   AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
   Dialog,
   DialogClose,
   DialogContent,
   DialogDescription,
   DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { mentionSearchKey } from '@/features/issues/mention-text';
import { useLiveMembers } from '@/features/members/use-live-members';
import { useMessages } from '@/features/shared/use-messages';
import { responseData } from '@/lib/http';
import { isAssignable, type TeamRoles } from '@/lib/team-roles';
import { cn } from '@/lib/utils';
import { authenticatedFetch } from '@/lib/workspaces';
import { addMembers, createConversation, linkIssue } from './chat-api';
import { PersonAvatar } from './chat-avatar';
import { useChatStore } from './chat-store';
import { oneLine, shortName } from './chat-text';
import type { ChatMessage, Conversation } from './chat-types';
import { messages } from './messages.vi';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

/** Runs one request at a time and keeps its error for the dialog. VI: Chạy từng request một và giữ lỗi để dialog hiển thị. */
function useSubmit() {
   const tx = useMessages(messages);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string>();
   const submit = async (work: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      setError(undefined);
      try {
         await work();
      } catch (reason) {
         setError(
            reason instanceof Error ? reason.message : tx('Something went wrong. Try again.')
         );
         setBusy(false);
      }
   };
   return { busy, error, submit };
}

export function ConfirmDialog({
   title,
   description,
   action,
   onConfirm,
   onClose,
}: {
   title: string;
   description: string;
   action: string;
   onConfirm: () => Promise<void>;
   onClose: () => void;
}) {
   const tx = useMessages(messages);
   const { busy, error, submit } = useSubmit();
   return (
      <AlertDialog open onOpenChange={(open) => !open && onClose()}>
         <AlertDialogContent className="sm:max-w-sm">
            <AlertDialogHeader>
               <AlertDialogTitle>{title}</AlertDialogTitle>
               <AlertDialogDescription>{description}</AlertDialogDescription>
            </AlertDialogHeader>
            {error && (
               <p role="alert" className="text-sm text-destructive">
                  {error}
               </p>
            )}
            <AlertDialogFooter>
               <AlertDialogCancel>{tx('Cancel')}</AlertDialogCancel>
               <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void submit(() => onConfirm().then(onClose))}
               >
                  {action}
               </Button>
            </AlertDialogFooter>
         </AlertDialogContent>
      </AlertDialog>
   );
}

/** Picks people for a new chat, or for a group that exists. VI: Chọn người cho cuộc trò chuyện mới, hoặc cho một nhóm đã có. */
export function PeopleDialog({
   base,
   narrow,
   group,
   onClose,
}: {
   base: string;
   narrow: boolean;
   /** Adds to this group instead. VI: Thêm vào nhóm này thay vì tạo mới. */
   group?: Conversation;
   onClose: () => void;
}) {
   const tx = useMessages(messages);
   const router = useRouter();
   const { workspaceId, me, setConversation, loadList } = useChatStore.getState();
   const { members, loading, error: loadError } = useLiveMembers(group?.workspaceId);
   const [query, setQuery] = useState('');
   const [picked, setPicked] = useState<string[]>([]);
   const [name, setName] = useState('');
   const { busy, error, submit } = useSubmit();
   const inside = new Set(group?.members.map(({ id }) => id));
   const candidates = members
      .filter(
         ({ id, teams }) =>
            id !== me && !inside.has(id) && !teams.some(({ role }) => role === 'BOT')
      )
      .sort((left, right) => left.name.localeCompare(right.name, 'vi'));
   const chosen = picked.flatMap((id) => candidates.find((person) => person.id === id) ?? []);
   const toggle = (id: string) =>
      setPicked((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
   const save = () =>
      submit(async () => {
         if (!workspaceId) return;
         if (group) setConversation(await addMembers(group.id, picked));
         else {
            const created = await createConversation(
               workspaceId,
               picked,
               picked.length > 1 ? name.trim() : undefined
            );
            void loadList();
            router.push(`${base}/${created.id}`);
         }
         onClose();
      });
   const title = tx(group ? 'Add people' : 'New chat');
   const action = group ? tx('Add') : tx(picked.length > 1 ? 'Create group' : 'Start chat');
   const field = cn('text-[13px] md:text-[13px]', narrow && 'text-base');

   return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
         <DialogContent
            showCloseButton={!narrow}
            className={cn(
               'flex flex-col gap-3 text-[13px]',
               narrow
                  ? 'top-0 left-0 h-dvh max-w-none translate-x-0 translate-y-0 rounded-none border-0 p-0 pb-[env(safe-area-inset-bottom)] sm:max-w-none'
                  : 'max-h-[min(40rem,90dvh)] sm:max-w-md'
            )}
         >
            <div className={cn(narrow && 'flex h-15 shrink-0 items-center gap-2 border-b px-2.5')}>
               {narrow && (
                  <DialogClose
                     aria-label={tx('Close')}
                     className="flex size-9 items-center justify-center text-muted-foreground"
                  >
                     <X className="size-4" />
                  </DialogClose>
               )}
               <div className="leading-tight">
                  <DialogTitle className="text-base leading-tight">{title}</DialogTitle>
                  <DialogDescription className={cn('text-[12.5px]', !narrow && 'mt-1.5')}>
                     {narrow
                        ? tx('{count} selected', { count: picked.length })
                        : tx(
                             group
                                ? 'Choose who joins this group.'
                                : 'Pick one person for a direct chat, or two or more for a group.'
                          )}
                  </DialogDescription>
               </div>
            </div>
            <form
               className={cn('flex min-h-0 flex-1 flex-col gap-3', narrow && 'px-3.5')}
               onSubmit={(event) => {
                  event.preventDefault();
                  if (picked.length) void save();
               }}
            >
               <Input
                  autoFocus={!narrow}
                  value={query}
                  placeholder={tx('Search people')}
                  aria-label={tx('Search people')}
                  className={cn('shrink-0 rounded-full', field)}
                  onChange={(event) => setQuery(event.target.value)}
               />
               {chosen.length > 0 && (
                  <div className="flex max-h-24 shrink-0 flex-wrap gap-1.5 overflow-y-auto">
                     {chosen.map((person) => (
                        <button
                           key={person.id}
                           type="button"
                           aria-label={tx('Remove {name}', { name: person.name })}
                           className={cn(
                              'flex items-center gap-1.5',
                              narrow
                                 ? 'w-14 flex-col gap-1 text-[11.5px] text-muted-foreground'
                                 : 'h-7 rounded-full bg-muted pr-2 pl-1 text-xs'
                           )}
                           onClick={() => toggle(person.id)}
                        >
                           <PersonAvatar person={person} size={narrow ? 44 : 20} />
                           <span className="flex items-center gap-0.5">
                              {shortName(person.name)} <X className="size-3" />
                           </span>
                        </button>
                     ))}
                  </div>
               )}
               {!group && picked.length > 1 && (
                  <Input
                     value={name}
                     maxLength={80}
                     placeholder={tx('Group name (optional)')}
                     aria-label={tx('Group name (optional)')}
                     className={cn('shrink-0', field)}
                     onChange={(event) => setName(event.target.value)}
                  />
               )}
               <div className="min-h-32 flex-1 overflow-y-auto">
                  {candidates
                     .filter((person) =>
                        mentionSearchKey(person.name).includes(mentionSearchKey(query.trim()))
                     )
                     .map((person) => (
                        <label
                           key={person.id}
                           className={cn(
                              'flex cursor-pointer items-center gap-2.5 rounded-lg hover:bg-accent',
                              narrow ? 'py-2' : 'px-2 py-1.5'
                           )}
                        >
                           <PersonAvatar person={person} size={narrow ? 40 : 32} />
                           <span className="min-w-0 flex-1">
                              <span className="block truncate">{person.name}</span>
                              {person.title && (
                                 <small className="block truncate text-[11.5px] text-muted-foreground">
                                    {person.title}
                                 </small>
                              )}
                           </span>
                           <Checkbox
                              aria-label={person.name}
                              checked={picked.includes(person.id)}
                              onCheckedChange={() => toggle(person.id)}
                           />
                        </label>
                     ))}
                  {(loading || loadError) && (
                     <p className="py-6 text-center text-muted-foreground">
                        {loadError ? tx('Could not load members.') : tx('Searching…')}
                     </p>
                  )}
               </div>
               {error && (
                  <p role="alert" className="text-destructive">
                     {error}
                  </p>
               )}
               <div className={cn('flex shrink-0 justify-end gap-2', narrow && 'pb-3')}>
                  {!narrow && (
                     <Button type="button" variant="outline" onClick={onClose}>
                        {tx('Cancel')}
                     </Button>
                  )}
                  <Button
                     type="submit"
                     disabled={!picked.length || busy}
                     className={cn(narrow && 'h-[2.6rem] flex-1 rounded-full')}
                  >
                     {action}
                  </Button>
               </div>
            </form>
         </DialogContent>
      </Dialog>
   );
}

type TaskOptions = {
   projects: { id: string; name: string; teamId: string | null }[];
   members: { id: string; name: string; avatarUrl?: string | null; teamRoles?: TeamRoles }[];
};
const NOBODY = 'nobody';

export function TaskDialog({
   message,
   onClose,
   onCreated,
}: {
   message: ChatMessage;
   onClose: () => void;
   /** `message` is missing when the task could not be linked to it. VI: Không có `message` khi chưa gắn được task vào tin. */
   onCreated: (message: ChatMessage | undefined, code: string) => void;
}) {
   const tx = useMessages(messages);
   const { workspaceId, me } = useChatStore.getState();
   const [options, setOptions] = useState<TaskOptions>();
   const [title, setTitle] = useState(() => oneLine(message.content).slice(0, 200));
   const [description, setDescription] = useState(
      () => `${message.author.name}: ${message.content}`
   );
   const [projectId, setProjectId] = useState('');
   const [assigneeId, setAssigneeId] = useState(NOBODY);
   const [dueDate, setDueDate] = useState('');
   const [loadError, setLoadError] = useState<string>();
   const { busy, error, submit } = useSubmit();
   useEffect(() => {
      if (!workspaceId) return;
      authenticatedFetch(
         `${api}/issues/options?${new URLSearchParams({ workspaceId, allProjects: 'true' })}`
      )
         .then(responseData<TaskOptions>)
         .then(setOptions, (reason: Error) => setLoadError(reason.message));
   }, [workspaceId]);

   const own = options?.members.find(({ id }) => id === me);
   // A viewer or guest of a team cannot create tasks there. VI: Người chỉ xem hoặc khách của nhóm không tạo được task ở đó.
   const projects = options?.projects.filter(
      ({ teamId }) => teamId && isAssignable(own?.teamRoles, teamId)
   );
   const project = projects?.find(({ id }) => id === projectId);
   const people = options?.members.filter(
      ({ teamRoles }) =>
         project?.teamId && teamRoles?.[project.teamId] && isAssignable(teamRoles, project.teamId)
   );
   const save = () =>
      submit(async () => {
         const created = await responseData<{ id: string; identifier: string }>(
            await authenticatedFetch(`${api}/issues`, {
               method: 'POST',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({
                  workspaceId,
                  teamId: project?.teamId,
                  projectId,
                  title: title.trim(),
                  description,
                  ...(assigneeId !== NOBODY && { assigneeId }),
                  ...(dueDate && { dueDate }),
               }),
            })
         );
         onCreated(
            await linkIssue(message.id, created.id).catch(() => undefined),
            created.identifier
         );
         onClose();
      });
   const field = (label: string, control: ReactNode) => (
      <label className="block space-y-1.5">
         <span className="block text-xs font-medium text-muted-foreground">{label}</span>
         {control}
      </label>
   );

   return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
         <DialogContent
            aria-describedby={undefined}
            className="max-h-[95dvh] overflow-y-auto text-[13px] sm:max-w-md"
         >
            <DialogTitle className="text-base">{tx('Create task from message')}</DialogTitle>
            <form
               className="space-y-3"
               onSubmit={(event) => {
                  event.preventDefault();
                  void save();
               }}
            >
               {field(
                  tx('Title'),
                  <Input
                     autoFocus
                     required
                     minLength={2}
                     maxLength={500}
                     value={title}
                     onChange={(event) => setTitle(event.target.value)}
                  />
               )}
               {field(
                  tx('Description'),
                  <Textarea
                     value={description}
                     className="max-h-48"
                     onChange={(event) => setDescription(event.target.value)}
                  />
               )}
               <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-muted-foreground">
                     {tx('Project')}
                  </span>
                  <Select
                     value={projectId}
                     onValueChange={(value) => {
                        setProjectId(value);
                        setAssigneeId(NOBODY);
                     }}
                  >
                     <SelectTrigger className="w-full" aria-label={tx('Project')}>
                        <SelectValue placeholder={tx('Choose a project')} />
                     </SelectTrigger>
                     <SelectContent>
                        {projects?.map(({ id, name }) => (
                           <SelectItem key={id} value={id}>
                              {name}
                           </SelectItem>
                        ))}
                     </SelectContent>
                  </Select>
               </div>
               <div className="grid grid-cols-2 gap-3">
                  <div className="min-w-0 space-y-1.5">
                     <span className="block text-xs font-medium text-muted-foreground">
                        {tx('Assignee')}
                     </span>
                     <Select value={assigneeId} onValueChange={setAssigneeId} disabled={!project}>
                        <SelectTrigger className="w-full" aria-label={tx('Assignee')}>
                           <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                           <SelectItem value={NOBODY}>{tx('Unassigned')}</SelectItem>
                           {people?.map(({ id, name }) => (
                              <SelectItem key={id} value={id}>
                                 {name}
                              </SelectItem>
                           ))}
                        </SelectContent>
                     </Select>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                     <span className="block text-xs font-medium text-muted-foreground">
                        {tx('Due date')}
                     </span>
                     <DateInput aria-label={tx('Due date')} value={dueDate} onChange={setDueDate} />
                  </div>
               </div>
               <p className="text-xs text-muted-foreground">
                  {tx('Everyone who can see the project can read the copied text.')}
               </p>
               {(error ?? loadError) && (
                  <p role="alert" className="text-destructive">
                     {error ?? loadError}
                  </p>
               )}
               <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={onClose}>
                     {tx('Cancel')}
                  </Button>
                  <Button type="submit" disabled={!project || busy}>
                     {busy ? tx('Creating…') : tx('Create task')}
                  </Button>
               </div>
            </form>
         </DialogContent>
      </Dialog>
   );
}
