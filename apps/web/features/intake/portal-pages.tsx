'use client';

import { ArrowLeft, Inbox, Link2, Plus } from 'lucide-react';
import NextLink from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { useDateFormatter } from '@/features/shared/account-time';
import { usePageEntity } from '@/features/shared/document-title';
import { useMessages } from '@/features/shared/use-messages';
import { withBasePath } from '@/lib/base-path';
import { ApiRequestError } from '@/lib/http';
import {
   joinPortal,
   listMine,
   listMyPortals,
   listPending,
   loadMine,
   loadPortal,
   replyMine,
   sendRequest,
   withdrawMine,
   type PendingRow,
   type Portal,
} from './intake-api';
import { messages } from './messages.vi';
import { code, Conversation, StatusToken, useRemote } from './parts';
import { usePerson } from './portal-shell';
import { PostForm } from './post-form';

/** What a page shows while it has no data; a portal one may not open never says it exists. VI: Trang hiện gì khi chưa có dữ liệu; cổng không được mở thì không bao giờ lộ là có tồn tại. */
function Waiting({ error, onRetry }: { error?: Error; onRetry?: () => void }) {
   const tx = useMessages(messages);
   if (!error) return <LoadingState />;
   const refused = error instanceof ApiRequestError && [403, 404].includes(error.status);
   if (!refused) return <QueryState message={error.message} onRetry={onRetry} />;
   return (
      <EmptyState
         headingLevel={1}
         title={tx('You cannot open this portal')}
         description={
            error.status === 403
               ? tx(error.message as keyof typeof messages)
               : tx('Ask the team that runs it, or a colleague who uses it, for its share link.')
         }
         actions={<Button as={NextLink} href="/intake" label={tx('All portals')} />}
      />
   );
}

export function copyShareLink(sharePath: string, done: string, failed: string) {
   navigator.clipboard
      .writeText(`${window.location.origin}${withBasePath(sharePath)}`)
      .then(() => toast.success(done))
      .catch(() => toast.error(failed));
}

export function JoinPage() {
   const tx = useMessages(messages);
   const { token } = useParams<{ token: string }>();
   const router = useRouter();
   const { data, error, reload } = useRemote(useCallback(() => joinPortal(token), [token]));
   useEffect(() => {
      // Replaces the address, so the link's secret does not stay in the history.
      // VI: Thay địa chỉ, để phần bí mật của link không nằm lại trong lịch sử.
      if (data) router.replace(`/intake/${data.portalId}`);
   }, [data, router]);
   return error ? (
      <Waiting error={error} onRetry={reload} />
   ) : (
      <LoadingState label={tx('Opening the portal…')} />
   );
}

export function PortalsPage() {
   const tx = useMessages(messages);
   const { data, error, reload } = useRemote(listMyPortals);
   if (!data) return <Waiting error={error} onRetry={reload} />;
   if (!data.length)
      return (
         <EmptyState
            headingLevel={1}
            icon={<Inbox className="size-8" />}
            title={tx('You have not joined a request portal yet')}
            description={tx('Open the share link a team gave you to join its portal.')}
         />
      );
   return (
      <>
         <Heading level={1}>{tx('Your request portals')}</Heading>
         <List hasDividers>
            {data.map((portal) => (
               <ListItem
                  key={portal.id}
                  label={portal.name}
                  href={withBasePath(`/intake/${portal.id}`)}
                  endContent={
                     <Text type="supporting">
                        {tx(portal.accepting ? 'Open' : 'Not taking new requests')}
                     </Text>
                  }
               />
            ))}
         </List>
      </>
   );
}

/** Loads the portal of the page and gives its name to the tab. VI: Tải cổng của trang và đặt tên cổng cho tab. */
function usePortal() {
   const { portalId } = useParams<{ portalId: string }>();
   const remote = useRemote(useCallback(() => loadPortal(portalId), [portalId]));
   usePageEntity(remote.data?.name);
   return { portalId, ...remote };
}

function PortalFrame({
   portal,
   tab,
   children,
}: {
   portal: Portal;
   tab: 'items' | 'mine';
   children: ReactNode;
}) {
   const tx = useMessages(messages);
   const router = useRouter();
   const root = `/intake/${portal.id}`;
   return (
      <>
         <HStack gap={2} wrap="wrap" className="items-start">
            <VStack gap={1} className="min-w-0 grow basis-72">
               <Heading level={1} className="break-words">
                  {portal.name}
               </Heading>
               {portal.intro && (
                  <Text className="whitespace-pre-line break-words">{portal.intro}</Text>
               )}
            </VStack>
            <HStack gap={2} wrap="wrap">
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
               <Button
                  size="sm"
                  variant="primary"
                  label={tx('Send a request')}
                  icon={<Plus />}
                  isDisabled={!portal.accepting}
                  onClick={() => router.push(`${root}/new`)}
               />
            </HStack>
         </HStack>
         {!portal.accepting && (
            <Banner
               status="info"
               title={tx('Not taking new requests')}
               description={tx(
                  'This portal is not taking new requests. You can still read it and answer questions.'
               )}
            />
         )}
         <TabList
            value={tab}
            onChange={(value) => router.push(value === 'mine' ? `${root}/mine` : root)}
            hasDivider
         >
            <Tab value="items" label={tx('Requests')} />
            <Tab value="mine" label={tx('My requests')} />
         </TabList>
         {children}
      </>
   );
}

function Back({ href, label }: { href: string; label: string }) {
   return (
      <HStack>
         <Button
            size="sm"
            variant="ghost"
            as={NextLink}
            href={href}
            label={label}
            icon={<ArrowLeft />}
         />
      </HStack>
   );
}

export function PortalPage() {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const { portalId, data: portal, error, reload } = usePortal();
   const first = useRemote(useCallback(() => listPending(portalId), [portalId]));
   const [more, setMore] = useState<{ rows: PendingRow[]; before: number | null }>();
   if (!portal || !first.data)
      return (
         <Waiting
            error={error ?? first.error}
            onRetry={() => {
               reload();
               first.reload();
            }}
         />
      );
   const rows = [...first.data.pending, ...(more?.rows ?? [])];
   const before = more ? more.before : first.data.before;
   return (
      <PortalFrame portal={portal} tab="items">
         {rows.length === 0 ? (
            <EmptyState
               headingLevel={2}
               title={tx('Nobody has a request waiting')}
               description={tx('Waiting requests show here without their sender or their text.')}
            />
         ) : (
            <List hasDividers>
               {rows.map((row) => (
                  <ListItem
                     key={row.number}
                     label={code(row.number)}
                     description={`${row.department} · ${formatDate(row.createdAt)}`}
                     href={
                        row.mine
                           ? withBasePath(`/intake/${portalId}/mine/${row.number}`)
                           : undefined
                     }
                     endContent={
                        <HStack gap={2} className="items-center">
                           {row.mine && <Token size="sm" label={tx('Mine')} color="green" />}
                           <StatusToken status={row.status} />
                        </HStack>
                     }
                  />
               ))}
            </List>
         )}
         {before && (
            <Button
               label={tx('Show more')}
               clickAction={async () => {
                  const next = await listPending(portalId, before);
                  setMore({
                     rows: [...(more?.rows ?? []), ...next.pending],
                     before: next.before,
                  });
               }}
            />
         )}
      </PortalFrame>
   );
}

export function MinePage() {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const { portalId, data: portal, error, reload } = usePortal();
   const mine = useRemote(useCallback(() => listMine(portalId), [portalId]));
   if (!portal || !mine.data)
      return (
         <Waiting
            error={error ?? mine.error}
            onRetry={() => {
               reload();
               mine.reload();
            }}
         />
      );
   return (
      <PortalFrame portal={portal} tab="mine">
         {mine.data.length === 0 ? (
            <EmptyState headingLevel={2} title={tx('You have not sent a request here')} />
         ) : (
            <List hasDividers>
               {mine.data.map((row) => (
                  <ListItem
                     key={row.number}
                     label={[code(row.number), row.excerpt].filter(Boolean).join(' · ')}
                     description={formatDate(row.createdAt)}
                     href={withBasePath(`/intake/${portalId}/mine/${row.number}`)}
                     endContent={<StatusToken status={row.status} />}
                  />
               ))}
            </List>
         )}
      </PortalFrame>
   );
}

export function NewRequestPage() {
   const tx = useMessages(messages);
   const router = useRouter();
   const person = usePerson();
   const { portalId, data: portal, error, reload } = usePortal();
   if (!portal) return <Waiting error={error} onRetry={reload} />;
   return (
      <>
         <Back href={`/intake/${portalId}`} label={portal.name} />
         <Heading level={1}>{tx('Send a request')}</Heading>
         {portal.accepting ? (
            <>
               <Text type="supporting">
                  {tx('Sending as {name}, {email}', {
                     name: person.name ?? '',
                     email: person.email ?? '',
                  })}
               </Text>
               <PostForm
                  draftKey={`flowie.intake-draft.${person.id}.${portalId}`}
                  department={portal.department ?? ''}
                  label={tx('Your request')}
                  onSend={async (form) => {
                     const { number } = await sendRequest(portalId, form);
                     router.replace(`/intake/${portalId}/mine/${number}?sent=1`);
                  }}
               />
            </>
         ) : (
            <Banner status="info" title={tx('This portal is not taking new requests.')} />
         )}
      </>
   );
}

export function MyRequestPage({ justSent }: { justSent: boolean }) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const person = usePerson();
   const { portalId, number } = useParams<{ portalId: string; number: string }>();
   const { data, error, reload, setData } = useRemote(
      useCallback(() => loadMine(portalId, number), [portalId, number])
   );
   const [asking, setAsking] = useState(false);
   const [withdrawing, setWithdrawing] = useState(false);
   usePageEntity(data && code(data.number));
   if (!data) return <Waiting error={error} onRetry={reload} />;
   const closed = data.status === 'withdrawn' || data.status === 'closed';
   return (
      <>
         <Back href={`/intake/${portalId}/mine`} label={tx('My requests')} />
         {justSent && data.messages.length === 0 && (
            <Banner
               status="success"
               isDismissable
               title={tx(
                  'Request {code} was sent. The team will read it and answer on this page.',
                  { code: code(data.number) }
               )}
            />
         )}
         <HStack gap={2} wrap="wrap" className="items-center">
            <Heading level={1}>{code(data.number)}</Heading>
            <StatusToken status={data.status} />
            <Text type="supporting" className="flex-1">
               {data.department} · {formatDate(data.createdAt)}
            </Text>
            {data.canWithdraw && (
               <Button
                  size="sm"
                  variant="ghost"
                  label={tx('Withdraw request')}
                  onClick={() => setAsking(true)}
               />
            )}
         </HStack>
         <Conversation content={data.content} files={data.files} thread={data.messages} />
         {closed && (
            <Text type="supporting">{tx('Write on this request again to reopen it.')}</Text>
         )}
         <PostForm
            draftKey={`flowie.intake-draft.${person.id}.${portalId}.${number}`}
            label={tx('Add to this request')}
            onSend={async (form) => setData(await replyMine(portalId, number, form))}
         />
         <AlertDialog
            isOpen={asking}
            onOpenChange={setAsking}
            title={tx('Withdraw this request?')}
            description={tx(
               'The team will no longer look at it. You can reopen it by writing on it again.'
            )}
            cancelLabel={tx('Cancel')}
            actionLabel={tx('Withdraw request')}
            isActionLoading={withdrawing}
            onAction={async () => {
               setWithdrawing(true);
               try {
                  setData(await withdrawMine(portalId, number));
               } catch (caught) {
                  toast.error(tx((caught as Error).message as keyof typeof messages));
                  reload();
               } finally {
                  setWithdrawing(false);
                  setAsking(false);
               }
            }}
         />
      </>
   );
}
