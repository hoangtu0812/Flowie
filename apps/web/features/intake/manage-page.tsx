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
import { DesignSurface } from '@/components/common/design-surface';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { useTicketUpdates } from '@/features/service-desk/use-ticket-updates';
import { useDateFormatter } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import { useIsMobile } from '@/hooks/use-mobile';
import { loadCurrentWorkspaceMembership } from '@/lib/workspaces';
import { manageApi, type SubmissionRow } from './intake-api';
import { PortalDialog, PortalList } from './manage-portals';
import { messages } from './messages.vi';
import { code, Conversation, StatusToken, useRemote } from './parts';

type Api = ReturnType<typeof manageApi>;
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
   const [tab, setTab] = useState<'requests' | 'portals'>('requests');
   const [creating, setCreating] = useState(false);
   const portalId = search.get('portal') ?? undefined;
   const state = search.get('state') ?? undefined;
   const selected = search.get('submission') ?? undefined;
   const go = (changes: Record<string, string | undefined>) => {
      const next = new URLSearchParams(search);
      for (const [key, value] of Object.entries(changes))
         if (value) next.set(key, value);
         else next.delete(key);
      router.push(`/${orgId}/intake${next.size ? `?${next}` : ''}`);
   };
   const [version, setVersion] = useState(0);
   useTicketUpdates(
      workspaceId,
      () => {
         portals.reload();
         setVersion((value) => value + 1);
      },
      'intake'
   );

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
            onChange={(value) => setTab(value as typeof tab)}
            hasDivider
         >
            <Tab value="requests" label={tx('Requests')} />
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
                           { value: 'resolved', label: tx('Closed') },
                        ]}
                        onChange={(value) => go({ state: value === ALL ? undefined : value })}
                     />
                  </HStack>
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
               </>
            )}
         </VStack>
      </VStack>
   );
   const detail = selected && (
      <Detail
         key={selected}
         api={api}
         id={selected}
         version={version}
         onBack={isMobile ? () => go({ submission: undefined }) : undefined}
      />
   );
   const dialog = creating && (
      <PortalDialog
         api={api}
         teams={teams}
         onClose={() => setCreating(false)}
         onSaved={() => {
            setCreating(false);
            setTab('portals');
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
                     <EmptyState headingLevel={2} title={tx('Select a request to read it.')} />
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
   api: Api;
   filter: Record<string, string>;
   version: number;
   selected?: string;
   onSelect: (id: string) => void;
}) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const [pages, setPages] = useState(1);
   const query = JSON.stringify(filter);
   // Every page shown is read again together, so a new request never repeats a row.
   // VI: Mọi trang đang hiện được đọc lại cùng nhau, nên yêu cầu mới không làm lặp dòng.
   const load = useCallback(async () => {
      void version;
      const all = await Promise.all(
         Array.from({ length: pages }, (_, index) =>
            api.submissions({ ...JSON.parse(query), page: String(index + 1) })
         )
      );
      const rows = new Map<string, SubmissionRow>();
      for (const row of all.flatMap((page) => page.data)) rows.set(row.id, row);
      return { rows: [...rows.values()], total: all[0].meta?.total ?? 0 };
   }, [api, query, pages, version]);
   const { data, error, reload } = useRemote(load);
   if (!data)
      return error ? <QueryState message={error.message} onRetry={reload} /> : <LoadingState />;
   if (!data.rows.length)
      return <EmptyState headingLevel={2} isCompact title={tx('No requests here yet')} />;
   return (
      <VStack gap={2} className="px-2 pb-2">
         <List hasDividers>
            {data.rows.map((row) => (
               <ListItem
                  key={row.id}
                  label={`${code(row.number)} · ${row.excerpt || row.submitter.name}`}
                  isSelected={row.id === selected}
                  onClick={() => onSelect(row.id)}
                  description={
                     <Text type="supporting">
                        {[
                           row.submitter.name,
                           row.department,
                           row.portal.name,
                           formatDate(row.createdAt),
                        ].join(' · ')}
                     </Text>
                  }
                  endContent={<StatusToken status={row.status} />}
               />
            ))}
         </List>
         {data.rows.length < data.total && (
            <Button
               size="sm"
               label={tx('Show more')}
               onClick={() => setPages((value) => value + 1)}
            />
         )}
      </VStack>
   );
}

function Detail({
   api,
   id,
   version,
   onBack,
}: {
   api: Api;
   id: string;
   version: number;
   onBack?: () => void;
}) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const { data, error, reload } = useRemote(
      useCallback(() => {
         void version;
         return api.submission(id);
      }, [api, id, version])
   );
   return (
      <VStack gap={4} className="mx-auto w-full min-w-0 max-w-3xl p-4">
         {onBack && (
            <HStack>
               <Button size="sm" variant="ghost" label={tx('Requests')} onClick={onBack} />
            </HStack>
         )}
         {data ? (
            <>
               <VStack gap={1}>
                  <HStack gap={2} wrap="wrap" className="items-center">
                     <Heading level={2}>{code(data.number)}</Heading>
                     <StatusToken status={data.status} />
                     <Text type="supporting">{data.portal.name}</Text>
                  </HStack>
                  <Text type="supporting" className="break-words">
                     {[
                        data.submitter.name,
                        data.submitter.email,
                        data.department,
                        formatDate(data.createdAt),
                     ].join(' · ')}
                  </Text>
               </VStack>
               <Conversation
                  content={data.content}
                  files={data.files}
                  thread={data.messages}
                  submitter={data.submitter.name}
               />
            </>
         ) : error ? (
            <QueryState message={error.message} onRetry={reload} />
         ) : (
            <LoadingState />
         )}
      </VStack>
   );
}
