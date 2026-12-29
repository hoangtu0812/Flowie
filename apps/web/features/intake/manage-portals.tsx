'use client';

import { Archive, Link2, RefreshCw, Settings, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { MultiSelector } from '@astryxdesign/core/MultiSelector';
import { Selector } from '@astryxdesign/core/Selector';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { useDateFormatter } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import { MAX_INTRO, plainToMarkdown, storedDraft } from './draft-files';
import type { ManageApi, ManagedPortal, PortalState, PortalTeam } from './intake-api';
import { messages } from './messages.vi';
import { useRemote } from './parts';
import { copyShareLink } from './portal-pages';
import { PostForm } from './post-form';

const STATES = {
   open: 'Open to everyone with the link',
   paused: 'Paused: no new requests',
   closed: 'Closed to participants',
} as const;
const COLORS = { open: 'green', paused: 'orange', closed: 'gray' } as const;

export function PortalList({
   api,
   portals,
   teams,
   onChanged,
}: {
   api: ManageApi;
   portals: ManagedPortal[];
   teams: PortalTeam[];
   onChanged: () => void;
}) {
   const tx = useMessages(messages);
   const [open, setOpen] = useState<{
      portal: ManagedPortal;
      as: 'settings' | 'people' | 'link' | 'archive';
   }>();
   const [busy, setBusy] = useState(false);
   const close = () => setOpen(undefined);
   const act = async (work: () => Promise<unknown>) => {
      setBusy(true);
      try {
         await work();
         onChanged();
         close();
      } catch (caught) {
         toast.error((caught as Error).message);
      } finally {
         setBusy(false);
      }
   };
   return (
      <VStack className="divide-y">
         {portals.map((portal) => (
            <VStack key={portal.id} as="section" gap={2} className="min-w-0 p-4">
               <HStack gap={2} wrap="wrap" className="items-center">
                  <Heading level={2} className="min-w-0 break-words">
                     {portal.name}
                  </Heading>
                  <Token
                     size="sm"
                     color={COLORS[portal.status]}
                     label={tx(STATES[portal.status])}
                  />
               </HStack>
               <Text type="supporting">
                  {[
                     portal.team.name,
                     tx('{count} requests, {waiting} waiting', {
                        count: portal.submissions,
                        waiting: portal.waiting,
                     }),
                     tx('{count} participants', { count: portal.participants }),
                  ].join(' · ')}
               </Text>
               <Text type="supporting">
                  {tx('Projects')}: {portal.projects.map((project) => project.name).join(', ')}
               </Text>
               <HStack gap={1} wrap="wrap">
                  <Button
                     size="sm"
                     label={tx('Copy share link')}
                     icon={<Link2 />}
                     onClick={() =>
                        copyShareLink(
                           portal.sharePath,
                           tx('Share link copied'),
                           tx('Could not copy the link')
                        )
                     }
                  />
                  {portal.canManage && (
                     <>
                        <Button
                           size="sm"
                           variant="ghost"
                           label={tx('Settings')}
                           icon={<Settings />}
                           onClick={() => setOpen({ portal, as: 'settings' })}
                        />
                        <Button
                           size="sm"
                           variant="ghost"
                           label={tx('Participants')}
                           icon={<Users />}
                           onClick={() => setOpen({ portal, as: 'people' })}
                        />
                        <Button
                           size="sm"
                           variant="ghost"
                           label={tx('New link')}
                           icon={<RefreshCw />}
                           onClick={() => setOpen({ portal, as: 'link' })}
                        />
                        <Button
                           size="sm"
                           variant="ghost"
                           label={tx('Archive')}
                           icon={<Archive />}
                           onClick={() => setOpen({ portal, as: 'archive' })}
                        />
                     </>
                  )}
               </HStack>
            </VStack>
         ))}
         {open?.as === 'settings' && (
            <PortalDialog
               api={api}
               teams={teams}
               portal={open.portal}
               onClose={close}
               onSaved={() => {
                  onChanged();
                  close();
               }}
            />
         )}
         {open?.as === 'people' && (
            <ParticipantsDialog
               api={api}
               portal={open.portal}
               onChanged={onChanged}
               onClose={close}
            />
         )}
         {(open?.as === 'link' || open?.as === 'archive') && (
            <AlertDialog
               isOpen
               onOpenChange={close}
               title={tx(open.as === 'link' ? 'Replace the share link?' : 'Archive this portal?')}
               description={tx(
                  open.as === 'link'
                     ? 'The current link stops working. People who already joined stay in.'
                     : 'It disappears for participants and for the team. Its requests are kept in the database.'
               )}
               cancelLabel={tx('Cancel')}
               actionLabel={tx(open.as === 'link' ? 'New link' : 'Archive')}
               isActionLoading={busy}
               onAction={() =>
                  act(() =>
                     open.as === 'link'
                        ? api.rotate(open.portal.id)
                        : api.update(open.portal.id, { archived: true })
                  )
               }
            />
         )}
      </VStack>
   );
}

/** Opens a portal, or changes one; the receiving team is fixed once it exists. VI: Tạo cổng hoặc sửa cổng; team tiếp nhận cố định khi cổng đã có. */
export function PortalDialog({
   api,
   teams,
   portal,
   onClose,
   onSaved,
}: {
   api: ManageApi;
   teams: PortalTeam[];
   portal?: ManagedPortal;
   onClose: () => void;
   onSaved: () => void;
}) {
   const tx = useMessages(messages);
   const [name, setName] = useState(portal?.name ?? '');
   const [teamId, setTeamId] = useState(portal?.team.id ?? teams[0]?.id ?? '');
   const [projectIds, setProjectIds] = useState(portal?.projects.map((item) => item.id) ?? []);
   const [status, setStatus] = useState<PortalState>(portal?.status ?? 'open');
   const [department, setDepartment] = useState(portal?.defaultDepartment ?? '');
   const [asking, setAsking] = useState(false);
   const isEdited = useRef(false);
   const isIntroEdited = useRef(false);
   // A new portal whose description could not be saved: the next try changes it instead of opening another.
   // VI: Cổng mới tạo nhưng chưa lưu được mô tả: lần thử sau sửa chính cổng đó thay vì tạo thêm cổng.
   const createdId = useRef<string>(undefined);
   const portalId = portal?.id;
   const intro = useRemote(
      useCallback(async () => {
         if (!portalId) return storedDraft('', []);
         const { content, format, files } = await api.intro(portalId);
         return storedDraft(format === 'text' ? plainToMarkdown(content) : content, files);
      }, [api, portalId])
   );
   /** Marks what a person changes, so that closing asks first. VI: Đánh dấu thay đổi của người dùng, để lúc đóng thì hỏi trước. */
   const edit =
      <T,>(set: (value: T) => void) =>
      (value: T) => {
         isEdited.current = true;
         set(value);
      };
   const close = createdId.current ? onSaved : onClose;
   const requestClose = () => (isEdited.current ? setAsking(true) : onClose());
   useEffect(() => {
      const warn = (event: BeforeUnloadEvent) => isEdited.current && event.preventDefault();
      window.addEventListener('beforeunload', warn);
      return () => window.removeEventListener('beforeunload', warn);
   }, []);
   // A project linked before may no longer be offered; it stays until it is taken out by hand.
   // VI: Dự án đã gắn từ trước có thể không còn trong danh sách; nó ở lại tới khi được bỏ ra bằng tay.
   const projects = new Map(
      [
         ...(portal?.projects ?? []),
         ...(teams.find((team) => team.id === teamId)?.projects ?? []),
      ].map((item) => [item.id, item])
   );
   const save = async (form: FormData) => {
      const fields = { name: name.trim(), defaultDepartment: department.trim(), projectIds };
      let id = portalId ?? createdId.current;
      if (id) await api.update(id, portal ? { ...fields, status } : fields);
      else id = createdId.current = (await api.create(teamId, fields)).id;
      if (isIntroEdited.current) await api.saveIntro(id, form);
      onSaved();
   };
   return (
      <Dialog isOpen onOpenChange={requestClose} purpose="form" width={960} maxHeight="94dvh">
         <DialogHeader
            title={tx(portal ? 'Portal settings' : 'New portal')}
            onOpenChange={requestClose}
         />
         <VStack gap={4} className="p-4">
            <TextInput
               label={tx('Name')}
               value={name}
               onChange={edit((value: string) => setName(value.slice(0, 120)))}
               isRequired
            />
            <TextInput
               label={tx('Default department')}
               description={tx('Filled in on the request form. People can change or clear it.')}
               value={department}
               onChange={edit((value: string) => setDepartment(value.slice(0, 120)))}
               isOptional
            />
            {!portal && (
               <Selector
                  label={tx('Receiving team')}
                  value={teamId}
                  options={teams.map((team) => ({ value: team.id, label: team.name }))}
                  isDisabled={Boolean(createdId.current)}
                  onChange={edit((value: string) => {
                     setTeamId(value);
                     setProjectIds([]);
                  })}
               />
            )}
            <MultiSelector
               label={tx('Projects')}
               description={tx('Requests become issues in these projects.')}
               options={[...projects.values()].map((item) => ({
                  value: item.id,
                  label: item.name,
               }))}
               value={projectIds}
               onChange={edit(setProjectIds)}
               triggerDisplay="labels"
               hasSearch={projects.size > 8}
               isRequired
            />
            {portal && (
               <Selector
                  label={tx('Status')}
                  value={status}
                  options={Object.entries(STATES).map(([value, label]) => ({
                     value,
                     label: tx(label),
                  }))}
                  onChange={edit((value: string) => setStatus(value as PortalState))}
               />
            )}
            {intro.data ? (
               <VStack gap={1} className="min-w-0">
                  <Text type="supporting">
                     {tx('People read this on the Overview tab of the portal.')}
                  </Text>
                  <PostForm
                     stored={intro.data}
                     label={tx('Description')}
                     sendLabel={tx(portal ? 'Save' : 'Create portal')}
                     maxText={MAX_INTRO}
                     mayBeEmpty
                     isDisabled={name.trim().length < 2 || !projectIds.length}
                     editorClassName="min-h-64 max-h-[50dvh]"
                     onEdit={() => {
                        isEdited.current = isIntroEdited.current = true;
                     }}
                     onSend={save}
                  />
               </VStack>
            ) : intro.error ? (
               <QueryState message={intro.error.message} onRetry={intro.reload} />
            ) : (
               <LoadingState />
            )}
         </VStack>
         <AlertDialog
            isOpen={asking}
            onOpenChange={setAsking}
            title={tx('Close without saving?')}
            description={tx('What you changed here will be lost.')}
            cancelLabel={tx('Keep editing')}
            actionLabel={tx('Close')}
            onAction={close}
         />
      </Dialog>
   );
}

function ParticipantsDialog({
   api,
   portal,
   onChanged,
   onClose,
}: {
   api: ManageApi;
   portal: ManagedPortal;
   onChanged: () => void;
   onClose: () => void;
}) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const { data, error, reload } = useRemote(
      useCallback(() => api.participants(portal.id), [api, portal.id])
   );
   return (
      <Dialog isOpen onOpenChange={onClose} width={560}>
         <DialogHeader title={tx('Participants')} subtitle={portal.name} onOpenChange={onClose} />
         <VStack className="p-4">
            {!data ? (
               error ? (
                  <QueryState message={error.message} onRetry={reload} />
               ) : (
                  <LoadingState />
               )
            ) : data.length === 0 ? (
               <EmptyState isCompact title={tx('Nobody has joined yet')} />
            ) : (
               <List hasDividers>
                  {data.map((person) => (
                     <ListItem
                        key={person.id}
                        label={person.name}
                        description={
                           <VStack>
                              <Text type="supporting" className="break-all">
                                 {person.email}
                              </Text>
                              <Text type="supporting">
                                 {tx('Joined {date}, {count} requests', {
                                    date: formatDate(person.joinedAt),
                                    count: person.submissions,
                                 })}
                              </Text>
                           </VStack>
                        }
                        endContent={
                           <HStack gap={2} className="items-center">
                              {person.removed && <Token size="sm" label={tx('Removed')} />}
                              <Button
                                 size="sm"
                                 variant="ghost"
                                 label={tx(person.removed ? 'Add back' : 'Remove')}
                                 clickAction={async () => {
                                    try {
                                       await api.setRemoved(portal.id, person.id, !person.removed);
                                       reload();
                                       onChanged();
                                    } catch (caught) {
                                       toast.error((caught as Error).message);
                                    }
                                 }}
                              />
                           </HStack>
                        }
                     />
                  ))}
               </List>
            )}
         </VStack>
      </Dialog>
   );
}
