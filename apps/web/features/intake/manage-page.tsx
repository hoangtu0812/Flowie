'use client';

import { Plus } from 'lucide-react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { DesignSurface } from '@/components/common/design-surface';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { useTicketUpdates } from '@/features/service-desk/use-ticket-updates';
import { useDateFormatter } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import { useIsMobile } from '@/hooks/use-mobile';
import { loadCurrentWorkspaceMembership } from '@/lib/workspaces';
import { manageApi, type ManageApi, type SubmissionRow } from './intake-api';
import { ItemDetail, ItemList } from './manage-items';
import { PortalDialog, PortalList } from './manage-portals';
import { isOverdue, RequestDetail } from './manage-request';
import { messages } from './messages.vi';
import { code, StatusToken, usePages, useRemote, useSenders } from './parts';
import type { PartDraft } from './triage-draft';

const ALL = 'all';

/**
 * What the receiving team works from: requests of its portals beside the one being read, and the
 * portals themselves. The address holds the request and the portal, so an Inbox notice opens them.
 * VI: Nơi làm việc của team tiếp nhận: các yêu cầu cạnh yêu cầu đang đọc, và danh sách cổng. Địa chỉ
 * VI: giữ yêu cầu và cổng đang chọn, nên thông báo Inbox mở đúng chỗ.
 */
export function IntakeManagePage() {
   const { orgId } = useParams<{ orgId: string }>();
   const { data, error, reload } = useRemote(
      useCallback(() => loadCurrentWorkspaceMembership(orgId), [orgId])
   );
   return (
      <DesignSurface>
         {data ? (
            <Workspace key={data.workspace.id} workspaceId={data.workspace.id} />
         ) : error ? (
            <QueryState message={error.message} onRetry={reload} />
         ) : (
            <LoadingState />
         )}
      </DesignSurface>
   );
}

function Workspace({ workspaceId }: { workspaceId: string }) {
   const tx = useMessages(messages);
   const api = useMemo(() => manageApi(workspaceId), [workspaceId]);
   const { orgId } = useParams<{ orgId: string }>();
   const router = useRouter();
   const search = useSearchParams();
   const isMobile = useIsMobile();
   const portals = useRemote(api.portals);
   const [creating, setCreating] = useState(false);
   const portalId = search.get('portal') ?? undefined;
   const state = search.get('state') ?? undefined;
   const selected = search.get('submission') ?? undefined;
   const item = search.get('item') ?? undefined;
   const visibility = search.get('visibility') ?? undefined;
   const tab = search.get('tab') ?? 'requests';
   const go = (changes: Record<string, string | undefined>) => {
      const next = new URLSearchParams(search);
      for (const [key, value] of Object.entries(changes))
         if (value) next.set(key, value);
         else next.delete(key);
      router.push(`/${orgId}/intake${next.size ? `?${next}` : ''}`);
   };
   const [version, setVersion] = useState(0);
   const [drafts, setDrafts] = useState<Record<string, PartDraft[]>>({});
   const refresh = () => {
      portals.reload();
      setVersion((value) => value + 1);
   };
   useTicketUpdates(workspaceId, refresh, 'intake');

   if (!portals.data)
      return portals.error ? (
         <QueryState message={portals.error.message} onRetry={portals.reload} />
      ) : (
         <LoadingState />
      );
   const { data: rows, meta } = portals.data;
   const teams = meta?.teams ?? [];
   const canCreate = teams.length > 0 && Boolean(meta?.microsoft);
   const createButton = teams.length > 0 && (
      <Button
         size="sm"
         variant={rows.length ? 'secondary' : 'primary'}
         label={tx('New portal')}
         icon={<Plus />}
         isDisabled={!canCreate}
         tooltip={
            meta?.microsoft
               ? undefined
               : tx(
                    'Microsoft sign-in is not set up on this server, so a portal cannot be opened yet.'
                 )
         }
         onClick={() => setCreating(true)}
      />
   );
   const header = (
      <HStack gap={2} className="h-12 shrink-0 items-center border-b px-4">
         <Heading level={1} className="min-w-0 flex-1 truncate">
            {tx('External requests')}
         </Heading>
         {rows.length > 0 && createButton}
      </HStack>
   );
   const list = (
      <VStack className="h-full min-h-0 w-full">
         {header}
         <TabList
            size="sm"
            value={tab}
            onChange={(value) =>
               go({
                  tab: value === 'requests' ? undefined : value,
                  submission: undefined,
                  item: undefined,
               })
            }
            hasDivider
         >
            <Tab value="requests" label={tx('Requests')} />
            <Tab value="items" label={tx('On the portal')} />
            <Tab value="portals" label={tx('Portals')} />
         </TabList>
         <VStack className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'portals' ? (
               <PortalList api={api} portals={rows} teams={teams} onChanged={portals.reload} />
            ) : (
               <>
                  <HStack gap={2} className="p-2">
                     <Selector
                        size="sm"
                        label={tx('Portal')}
                        isLabelHidden
                        value={portalId ?? ALL}
                        options={[
                           { value: ALL, label: tx('All portals of your teams') },
                           ...rows.map((row) => ({ value: row.id, label: row.name })),
                        ]}
                        onChange={(value) => go({ portal: value === ALL ? undefined : value })}
                     />
                     {tab === 'items' ? (
                        <Selector
                           size="sm"
                           label={tx('Status')}
                           isLabelHidden
                           value={visibility ?? ALL}
                           options={[
                              { value: ALL, label: tx('All') },
                              { value: 'draft', label: tx('Draft') },
                              { value: 'published', label: tx('Published') },
                              { value: 'hidden', label: tx('Hidden') },
                           ]}
                           onChange={(value) =>
                              go({ visibility: value === ALL ? undefined : value })
                           }
                        />
                     ) : (
                        <Selector
                           size="sm"
                           label={tx('Status')}
                           isLabelHidden
                           value={state ?? ALL}
                           options={[
                              { value: ALL, label: tx('All') },
                              { value: 'new', label: tx('Waiting for triage') },
                              { value: 'reviewing', label: tx('Under review') },
                              { value: 'waiting', label: tx('More information needed') },
                              { value: 'withdrawn', label: tx('Withdrawn') },
                              { value: 'resolved', label: tx('Decided') },
                           ]}
                           onChange={(value) => go({ state: value === ALL ? undefined : value })}
                        />
                     )}
                  </HStack>
                  {tab === 'items' ? (
                     <ItemList
                        key={`${portalId}:${visibility}`}
                        api={api}
                        filter={{
                           ...(portalId ? { portalId } : {}),
                           ...(visibility ? { visibility } : {}),
                        }}
                        version={version}
                        selected={item}
                        onSelect={(id) => go({ item: id })}
                        onChanged={refresh}
                     />
                  ) : (
                     <Requests
                        key={`${portalId}:${state}`}
                        api={api}
                        filter={{
                           ...(portalId ? { portalId } : {}),
                           ...(state ? { state } : {}),
                        }}
                        version={version}
                        selected={selected}
                        onSelect={(id) => go({ submission: id })}
                     />
                  )}
               </>
            )}
         </VStack>
      </VStack>
   );
   const detail =
      tab === 'items' && item ? (
         <ItemDetail
            key={item}
            api={api}
            id={item}
            version={version}
            onBack={isMobile ? () => go({ item: undefined }) : undefined}
            onChanged={refresh}
         />
      ) : tab === 'requests' && selected ? (
         <RequestDetail
            key={selected}
            api={api}
            workspaceId={workspaceId}
            id={selected}
            version={version}
            onBack={isMobile ? () => go({ submission: undefined }) : undefined}
            onChanged={refresh}
            drafts={drafts[selected] ?? []}
            onDrafts={(next) => setDrafts((all) => ({ ...all, [selected]: next }))}
            onOpenItem={(id) => go({ tab: 'items', item: id, visibility: undefined })}
         />
      ) : undefined;
   const dialog = creating && (
      <PortalDialog
         api={api}
         teams={teams}
         onClose={() => setCreating(false)}
         onSaved={() => {
            setCreating(false);
            go({ tab: 'portals', submission: undefined, item: undefined });
            portals.reload();
         }}
      />
   );

   if (!rows.length)
      return (
         <VStack className="h-full">
            {header}
            <EmptyState
               headingLevel={2}
               title={tx('No portal yet')}
               description={`${tx(
                  'A portal gives other departments one link to send requests to your team, without joining the workspace.'
               )} ${
                  teams.length && !meta?.microsoft
                     ? tx(
                          'Microsoft sign-in is not set up on this server, so a portal cannot be opened yet.'
                       )
                     : tx('A team lead or a workspace administrator can open one.')
               }`}
               actions={createButton || undefined}
            />
            {dialog}
         </VStack>
      );
   return (
      <>
         {isMobile ? (
            detail || list
         ) : (
            <HStack className="h-full w-full overflow-hidden">
               <VStack className="h-full w-96 max-w-1/2 shrink-0 border-r bg-container">
                  {list}
               </VStack>
               <VStack className="h-full min-w-0 flex-1 overflow-y-auto">
                  {detail || (
                     <EmptyState
                        headingLevel={2}
                        title={tx(
                           tab === 'items'
                              ? 'Select an item to edit what other departments read.'
                              : 'Select a request to read it.'
                        )}
                     />
                  )}
               </VStack>
            </HStack>
         )}
         {dialog}
      </>
   );
}

function Requests({
   api,
   filter,
   version,
   selected,
   onSelect,
}: {
   api: ManageApi;
   filter: Record<string, string>;
   version: number;
   selected?: string;
   onSelect: (id: string) => void;
}) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const senders = useSenders();
   const { rows, total, error, reload, more } = usePages<SubmissionRow>(
      api.submissions,
      filter,
      version
   );
   if (!rows)
      return error ? <QueryState message={error.message} onRetry={reload} /> : <LoadingState />;
   if (!rows.length)
      return <EmptyState headingLevel={2} isCompact title={tx('No requests here yet')} />;
   return (
      <VStack gap={2} className="px-2 pb-2">
         <List hasDividers>
            {rows.map((row) => (
               <ListItem
                  key={row.id}
                  label={`${code(row.number)} · ${row.excerpt || senders(row.submitter.name, row.onBehalfOf?.name)}`}
                  isSelected={row.id === selected}
                  onClick={() => onSelect(row.id)}
                  description={
                     <Text type="supporting">
                        {[
                           senders(row.submitter.name, row.onBehalfOf?.name),
                           row.department,
                           row.portal.name,
                           formatDate(row.createdAt),
                        ]
                           .filter(Boolean)
                           .join(' · ')}
                     </Text>
                  }
                  endContent={
                     <HStack gap={1} wrap="wrap" className="justify-end">
                        {isOverdue(row.waitingSince) && (
                           <Token size="sm" color="red" label={tx('Over 7 days')} />
                        )}
                        {row.editedAfterTriage && (
                           <Token size="sm" color="orange" label={tx('Edited')} />
                        )}
                        <StatusToken status={row.status} />
                     </HStack>
                  }
               />
            ))}
         </List>
         {rows.length < total && <Button size="sm" label={tx('Show more')} onClick={more} />}
      </VStack>
   );
}
