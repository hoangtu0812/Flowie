'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
   Bell,
   BellOff,
   ChevronLeft,
   LogOut,
   Search,
   UserRound,
   UserRoundPlus,
   X,
   type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { useLiveMember } from '@/features/members/use-live-members';
import { useAccountTime } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import { outsideLink } from '@/lib/embed';
import { issueHref } from '@/lib/issue-route';
import { presentationFor } from '@/lib/status-presentations';
import { cn } from '@/lib/utils';
import {
   groupsWith,
   listFiles,
   listIssues,
   muteConversation,
   removeMember,
   renameConversation,
} from './chat-api';
import { ConversationAvatar, PersonAvatar } from './chat-avatar';
import { useChatStore } from './chat-store';
import {
   conversationTitle,
   dayLabel,
   listTime,
   otherMembers,
   presence,
   shortName,
} from './chat-text';
import type { Conversation, IssueCard, SharedFile } from './chat-types';
import { ConfirmDialog, PeopleDialog } from './dialogs';
import { FileBadge, useDownload } from './message';
import { messages } from './messages.vi';

const FEW_FILES = 3;
const PAGE = 30;
const LINE = 'flex w-full min-w-0 items-center gap-2.5 rounded-lg py-1.5 text-left';
const NOTE = 'text-[11.5px] text-muted-foreground';

export function Details({
   conversation,
   base,
   narrow,
   onSearch,
}: {
   conversation: Conversation;
   base: string;
   narrow: boolean;
   onSearch: () => void;
}) {
   const tx = useMessages(messages);
   const router = useRouter();
   const { me, setConversation, loadList } = useChatStore.getState();
   const [renaming, setRenaming] = useState(false);
   const [adding, setAdding] = useState(false);
   const [leaving, setLeaving] = useState(false);
   const { id, kind, muted, members, ownerId } = conversation;
   const group = kind === 'group';
   const other = otherMembers(conversation, me)[0];
   const title = conversationTitle(conversation, me);
   const change = (work: Promise<Conversation>) =>
      work.then(setConversation, (reason: Error) => toast.error(reason.message));

   return (
      <aside
         aria-label={tx(group ? 'Group details' : 'Chat details')}
         className={cn(
            'flex min-h-0 flex-col',
            narrow ? 'w-full' : 'w-76 shrink-0 overflow-y-auto border-l'
         )}
      >
         {narrow && (
            <header className="flex h-15 shrink-0 items-center gap-2 border-b px-2">
               <Link
                  href={`${base}/${id}`}
                  aria-label={tx('Back')}
                  className="flex size-9 items-center justify-center text-muted-foreground"
               >
                  <ChevronLeft className="size-5" />
               </Link>
               <h2 className="text-base font-semibold">
                  {tx(group ? 'Group details' : 'Chat details')}
               </h2>
            </header>
         )}
         <div className={cn(narrow && 'min-h-0 flex-1 overflow-y-auto')}>
            <div className="flex flex-col items-center gap-1 px-4 pt-3.5 pb-4 text-center">
               <ConversationAvatar conversation={conversation} me={me} size={72} />
               {renaming ? (
                  <form
                     className="mt-1 w-full"
                     onSubmit={(event) => {
                        event.preventDefault();
                        const name = String(new FormData(event.currentTarget).get('name') ?? '');
                        setRenaming(false);
                        void change(renameConversation(id, name));
                     }}
                  >
                     <Input
                        autoFocus
                        name="name"
                        maxLength={80}
                        defaultValue={conversation.name ?? ''}
                        placeholder={tx('Group name')}
                        aria-label={tx('Group name')}
                        className="text-center"
                        onKeyDown={(event) => event.key === 'Escape' && setRenaming(false)}
                     />
                  </form>
               ) : group ? (
                  <button
                     type="button"
                     title={tx('Rename group')}
                     className="mt-1 max-w-full rounded-md px-2 text-[15px] font-semibold [overflow-wrap:anywhere] hover:bg-accent"
                     onClick={() => setRenaming(true)}
                  >
                     {title}
                  </button>
               ) : (
                  <h3 className="mt-1 text-[15px] font-semibold">{title}</h3>
               )}
               <p className={NOTE}>
                  {group
                     ? tx('{members} members · created by {name}', {
                          members: conversation.memberCount,
                          name: shortName(conversation.createdBy.name),
                       })
                     : other && <Job userId={other.id} workspaceId={conversation.workspaceId} />}
               </p>
               <div className="mt-2 flex gap-5">
                  <Round
                     Icon={muted ? Bell : BellOff}
                     label={tx(muted ? 'Unmute' : 'Mute')}
                     onClick={() => void change(muteConversation(id, !muted))}
                  />
                  <Round Icon={Search} label={tx('Search')} onClick={onSearch} />
                  {group ? (
                     <Round
                        Icon={UserRoundPlus}
                        label={tx('Add')}
                        onClick={() => setAdding(true)}
                     />
                  ) : (
                     other && (
                        <Link
                           href={`/${conversation.workspaceSlug}/profiles/${other.id}`}
                           {...outsideLink()}
                           className={ROUND}
                        >
                           <span className={ROUND_ICON}>
                              <UserRound className="size-3.5" />
                           </span>
                           {tx('Profile')}
                        </Link>
                     )
                  )}
               </div>
            </div>
            {group && (
               <Section title={tx('Members')} aside={conversation.memberCount}>
                  {members.map((member) => (
                     <div key={member.id} className={cn(LINE, 'group/member')}>
                        <PersonAvatar person={member} size={32} online={member.isOnline} />
                        <span className="min-w-0 flex-1">
                           <span className="block truncate">{member.name}</span>
                           <small className={NOTE}>{tx(presence(member))}</small>
                        </span>
                        {member.id === ownerId ? (
                           <span className="rounded-md border px-1.5 py-0.5 text-[11px] font-medium">
                              {tx('Owner')}
                           </span>
                        ) : (
                           ownerId === me && (
                              <button
                                 type="button"
                                 title={tx('Remove {name} from the group', { name: member.name })}
                                 aria-label={tx('Remove {name} from the group', {
                                    name: member.name,
                                 })}
                                 className="flex size-7 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover/member:opacity-100 hover:bg-accent focus-visible:opacity-100 pointer-coarse:opacity-100"
                                 onClick={() =>
                                    // The change comes back as an event. VI: Thay đổi sẽ quay về dưới dạng sự kiện.
                                    void removeMember(id, member.id).catch((reason: Error) =>
                                       toast.error(reason.message)
                                    )
                                 }
                              >
                                 <X className="size-3.5" />
                              </button>
                           )
                        )}
                     </div>
                  ))}
               </Section>
            )}
            <SharedFiles key={`files-${id}`} id={id} />
            <LinkedTasks key={`tasks-${id}`} id={id} />
            {group ? (
               <div className="border-t px-4 py-3">
                  <button
                     type="button"
                     className="flex items-center gap-2 py-1 text-destructive"
                     onClick={() => setLeaving(true)}
                  >
                     <LogOut className="size-3.5" /> {tx('Leave group...')}
                  </button>
               </div>
            ) : (
               other && <CommonGroups key={`groups-${id}`} userId={other.id} base={base} />
            )}
         </div>
         {adding && (
            <PeopleDialog
               base={base}
               narrow={narrow}
               group={conversation}
               onClose={() => setAdding(false)}
            />
         )}
         {leaving && (
            <ConfirmDialog
               title={tx('Leave {name}?', { name: title })}
               description={tx('You stop seeing this chat.')}
               action={tx('Leave')}
               onClose={() => setLeaving(false)}
               onConfirm={async () => {
                  await removeMember(id, me ?? '');
                  void loadList();
                  router.replace(base);
               }}
            />
         )}
      </aside>
   );
}

const ROUND = 'flex flex-col items-center gap-1.5 text-[11.5px] text-muted-foreground';
const ROUND_ICON =
   'flex size-[2.1rem] items-center justify-center rounded-full bg-muted text-foreground hover:bg-accent';

function Round({ Icon, label, onClick }: { Icon: LucideIcon; label: string; onClick: () => void }) {
   return (
      <button type="button" className={ROUND} onClick={onClick}>
         <span className={ROUND_ICON}>
            <Icon className="size-3.5" />
         </span>
         {label}
      </button>
   );
}

function Section({
   title,
   aside,
   children,
}: {
   title: string;
   aside?: ReactNode;
   children: ReactNode;
}) {
   return (
      <section className="border-t px-4 py-3.5">
         <h3 className="mb-1.5 flex justify-between text-xs font-semibold text-muted-foreground">
            {title}
            <span>{aside}</span>
         </h3>
         {children}
      </section>
   );
}

/** Job title and teams, as the profile shows them. VI: Chức danh và nhóm, như trang hồ sơ hiển thị. */
function Job({ userId, workspaceId }: { userId: string; workspaceId: string }) {
   const { member } = useLiveMember(userId, workspaceId);
   return [member?.title, ...(member?.teams.map(({ identifier }) => identifier) ?? [])]
      .filter(Boolean)
      .join(' · ');
}

/** Changes when a message of the open chat gains a file or a task. VI: Đổi khi một tin của cuộc trò chuyện đang mở có thêm tệp hoặc task. */
const useCount = (id: string, of: 'attachments' | 'issues') =>
   useChatStore((state) =>
      (state.threads[id]?.messages ?? []).reduce((sum, message) => sum + message[of].length, 0)
   );

function SharedFiles({ id }: { id: string }) {
   const tx = useMessages(messages);
   const time = useAccountTime();
   const download = useDownload();
   const count = useCount(id, 'attachments');
   const [all, setAll] = useState(false);
   const [found, setFound] = useState<{ files: SharedFile[]; hasMore: boolean }>();
   useEffect(() => {
      let current = true;
      listFiles(id, all ? PAGE : FEW_FILES).then(
         (page) => current && setFound(page),
         () => current && setFound((before) => before ?? { files: [], hasMore: false })
      );
      return () => {
         current = false;
      };
   }, [id, all, count]);
   const sentOn = (value: string) => {
      const words = { today: tx('today'), yesterday: tx('yesterday') };
      const day = dayLabel(value, { ...time, ...words });
      return day === words.today ? day : listTime(value, { ...time, ...words });
   };
   const more = () =>
      listFiles(id, PAGE, found?.files.at(-1)?.id).then(
         (page) =>
            setFound((before) => ({
               ...page,
               files: [...(before?.files ?? []), ...page.files],
            })),
         (reason: Error) => toast.error(reason.message)
      );
   return (
      <Section
         title={tx('Shared files')}
         aside={
            !all && found?.hasMore ? (
               <button type="button" className="hover:underline" onClick={() => setAll(true)}>
                  {tx('See all')}
               </button>
            ) : (
               !found?.hasMore && found?.files.length
            )
         }
      >
         {found?.files.map((file) => (
            <button
               key={file.id}
               type="button"
               title={tx('Download {name}', { name: file.filename })}
               className={cn(LINE, 'hover:bg-accent')}
               onClick={() => void download(file)}
            >
               <FileBadge filename={file.filename} />
               <span className="min-w-0 flex-1">
                  <span className="block truncate">{file.filename}</span>
                  <small className={cn(NOTE, 'block truncate')}>
                     {file.uploadedBy.name} · {sentOn(file.createdAt)}
                  </small>
               </span>
            </button>
         ))}
         {found && !found.files.length && <p className={NOTE}>{tx('No files yet.')}</p>}
         {all && found?.hasMore && (
            <button type="button" className={cn(NOTE, 'underline')} onClick={() => void more()}>
               {tx('Load more')}
            </button>
         )}
      </Section>
   );
}

function LinkedTasks({ id }: { id: string }) {
   const tx = useMessages(messages);
   const count = useCount(id, 'issues');
   const [issues, setIssues] = useState<IssueCard[]>();
   useEffect(() => {
      let current = true;
      listIssues(id).then(
         (found) =>
            current &&
            setIssues([
               ...new Map(
                  found.map((issue) => [issue.accessible ? issue.id : issue.identifier, issue])
               ).values(),
            ]),
         () => current && setIssues((before) => before ?? [])
      );
      return () => {
         current = false;
      };
   }, [id, count]);
   // A direct chat without tasks has nothing to say about them. VI: Chat riêng chưa có task thì không cần nhắc tới.
   if (!issues?.length) return null;
   return (
      <Section title={tx('Linked tasks')} aside={issues.length}>
         {issues.map((issue) => {
            if (!issue.accessible)
               return (
                  <p key={issue.identifier} className={cn(LINE, NOTE)}>
                     {issue.identifier} · {tx('No access to this task')}
                  </p>
               );
            const { icon: StatusIcon } = presentationFor(issue.status.name, issue.status.category);
            return (
               <Link
                  key={issue.id}
                  href={issueHref(issue.workspaceSlug, issue.identifier)}
                  {...outsideLink()}
                  className={cn(LINE, 'hover:bg-accent')}
               >
                  <StatusIcon />
                  <span className="min-w-0 flex-1">
                     <span className="block truncate">{issue.title}</span>
                     <small className={NOTE}>
                        {issue.identifier} · {issue.status.name}
                     </small>
                  </span>
               </Link>
            );
         })}
      </Section>
   );
}

function CommonGroups({ userId, base }: { userId: string; base: string }) {
   const tx = useMessages(messages);
   const { workspaceId, me } = useChatStore.getState();
   const [groups, setGroups] = useState<Conversation[]>();
   useEffect(() => {
      if (!workspaceId) return;
      let current = true;
      groupsWith(workspaceId, userId).then(
         (found) => current && setGroups(found),
         () => current && setGroups([])
      );
      return () => {
         current = false;
      };
   }, [workspaceId, userId]);
   return (
      <Section title={tx('Groups in common')} aside={groups?.length || undefined}>
         {groups?.map((group) => (
            <Link
               key={group.id}
               href={`${base}/${group.id}`}
               className={cn(LINE, 'hover:bg-accent')}
            >
               <ConversationAvatar conversation={group} me={me} size={32} />
               <span className="truncate">{conversationTitle(group, me)}</span>
            </Link>
         ))}
         {groups && !groups.length && <p className={NOTE}>{tx('No groups in common.')}</p>}
      </Section>
   );
}
