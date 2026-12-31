'use client';

import { ArrowLeft, Inbox, Link2, Pencil, Plus } from 'lucide-react';
import NextLink from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { AttachmentImage } from '@/components/common/attachment-image';
import { LoadingState } from '@/components/common/loading-state';
import { MarkdownPreview } from '@/components/common/markdown/markdown-preview';
import { TableOfContents } from '@/components/common/markdown/table-of-contents';
import { QueryState } from '@/components/common/query-state';
import { searchIssueCollection } from '@/features/issues/search';
import { useDateFormatter } from '@/features/shared/account-time';
import { usePageEntity } from '@/features/shared/document-title';
import { useMessages } from '@/features/shared/use-messages';
import { withBasePath } from '@/lib/base-path';
import { ApiRequestError } from '@/lib/http';
import {
   issueOfItem,
   itemFileUrl,
   joinPortal,
   listItems,
   editMine,
   listMine,
   listMyRevisions,
   listMyPortals,
   loadIntro,
   loadItem,
   loadMine,
   loadPortal,
   replyMine,
   sendRequest,
   setPortalEmail,
   withdrawMine,
   type OwnPart,
   type PendingRow,
   type Portal,
   type PublicItemRow,
} from './intake-api';
import { messages } from './messages.vi';
import { ColleaguePicker, type ColleagueItem } from './colleague-picker';
import {
   code,
   Conversation,
   Files,
   itemCode,
   Post,
   STATUS,
   StatusToken,
   useRemote,
   useSenders,
} from './parts';
import { usePerson } from './portal-shell';
import { PostForm } from './post-form';
import { EditedButton, EditRequest } from './revisions';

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
      if (data) router.replace(`/intake/${data.portalId}${data.showIntro ? '/overview' : ''}`);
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
   tab: 'overview' | 'items' | 'mine';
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
            onChange={(value) => router.push(value === 'items' ? root : `${root}/${value}`)}
            hasDivider
         >
            {portal.hasIntro && <Tab value="overview" label={tx('Overview')} />}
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

/** The portal's own description, the first thing someone new reads. VI: Mô tả của cổng, thứ người mới đọc đầu tiên. */
export function OverviewPage() {
   const tx = useMessages(messages);
   const router = useRouter();
   const { portalId, data: portal, error, reload } = usePortal();
   const intro = useRemote(useCallback(() => loadIntro(portalId), [portalId]));
   const isEmpty = portal?.hasIntro === false;
   useEffect(() => {
      if (isEmpty) router.replace(`/intake/${portalId}`);
   }, [isEmpty, router, portalId]);
   if (!portal || !intro.data || isEmpty)
      return (
         <Waiting
            error={error ?? intro.error}
            onRetry={() => {
               reload();
               intro.reload();
            }}
         />
      );
   const { content, format, files } = intro.data;
   return (
      <PortalFrame portal={portal} tab="overview">
         {format === 'text' ? (
            <>
               <Text className="whitespace-pre-line break-words">{content}</Text>
               <Files files={files} />
            </>
         ) : (
            <>
               <TableOfContents content={content} label={tx('Contents')} />
               <VStack
                  data-image-gallery
                  className="min-w-0 [&_:is(h1,h2,h3,h4,h5,h6)]:scroll-mt-20"
               >
                  <Post content={content} files={files} />
               </VStack>
            </>
         )}
      </PortalFrame>
   );
}

export function PortalPage() {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const { portalId, data: portal, error, reload } = usePortal();
   const first = useRemote(useCallback(() => listItems(portalId), [portalId]));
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
         {first.data.items.length > 0 && <Items portalId={portalId} items={first.data.items} />}
         {rows.length === 0 ? (
            first.data.items.length === 0 && (
               <EmptyState
                  headingLevel={2}
                  title={tx('Nobody has a request waiting')}
                  description={tx('Waiting requests show here without their sender or their text.')}
               />
            )
         ) : (
            <VStack as="section" gap={2} aria-label={tx('Waiting for an answer')}>
               <Heading level={2}>{tx('Waiting for an answer')}</Heading>
               <List hasDividers>
                  {rows.map((row) => (
                     <ListItem
                        key={row.number}
                        label={code(row.number)}
                        description={[row.department, formatDate(row.createdAt)]
                           .filter(Boolean)
                           .join(' · ')}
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
            </VStack>
         )}
         {before && (
            <Button
               label={tx('Show more')}
               clickAction={async () => {
                  const next = await listItems(portalId, before);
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

const FILTERS = ['accepted', 'in_progress', 'done', 'reviewing', 'declined'] as const;
const kindLabel = { bug: 'Bug', request: 'Request' } as const;

/** Published work, searched without accents in the browser. VI: Các việc đã công khai, tìm không dấu ngay trong trình duyệt. */
function Items({ portalId, items }: { portalId: string; items: PublicItemRow[] }) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const [query, setQuery] = useState('');
   const [status, setStatus] = useState('all');
   const shown = useMemo(() => {
      const named = items
         .filter((item) => status === 'all' || item.status === status)
         .map((item) => ({
            item,
            identifier: itemCode(item.number),
            title: `${item.title} ${item.excerpt}`,
         }));
      return query.trim() ? searchIssueCollection(named, query) : named;
   }, [items, query, status]);
   return (
      <VStack as="section" gap={2} aria-label={tx('Known requests')} className="min-w-0">
         <Heading level={2}>{tx('Known requests')}</Heading>
         <Text type="supporting">
            {tx('Look here before you send: the same request may already be on its way.')}
         </Text>
         <HStack gap={2} wrap="wrap">
            <TextInput
               label={tx('Search')}
               isLabelHidden
               placeholder={tx('Search')}
               value={query}
               onChange={setQuery}
               hasClear
            />
            <Selector
               label={tx('Status')}
               isLabelHidden
               value={status}
               options={[
                  { value: 'all', label: tx('All') },
                  ...FILTERS.map((value) => ({ value, label: tx(STATUS[value][0]) })),
               ]}
               onChange={setStatus}
            />
         </HStack>
         {shown.length === 0 ? (
            <Text type="supporting">{tx('No known request matches.')}</Text>
         ) : (
            <List hasDividers>
               {shown.map(({ item }) => (
                  <ListItem
                     key={item.number}
                     label={`${itemCode(item.number)} · ${item.title}`}
                     description={[
                        tx(kindLabel[item.kind]),
                        tx('Requests: {count}', { count: item.requests }),
                        formatDate(item.updatedAt),
                     ].join(' · ')}
                     href={withBasePath(`/intake/${portalId}/items/${item.number}`)}
                     endContent={
                        <HStack gap={2} wrap="wrap" className="items-center justify-end">
                           {item.mine && <Token size="sm" label={tx('Mine')} color="green" />}
                           <StatusToken status={item.status} />
                        </HStack>
                     }
                  />
               ))}
            </List>
         )}
      </VStack>
   );
}

export function ItemPage() {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const { portalId, number } = useParams<{ portalId: string; number: string }>();
   const { data, error, reload } = useRemote(
      useCallback(() => loadItem(portalId, number), [portalId, number])
   );
   const issue = useRemote(
      useCallback(() => issueOfItem(portalId, number), [portalId, number])
   ).data;
   usePageEntity(data && `${itemCode(data.number)} ${data.title}`);
   if (!data) return <Waiting error={error} onRetry={reload} />;
   return (
      <>
         <Back href={`/intake/${portalId}`} label={tx('Requests')} />
         <VStack gap={2} className="min-w-0">
            <Heading level={1} className="break-words">
               {data.title}
            </Heading>
            <HStack gap={2} wrap="wrap" className="items-center">
               <StatusToken status={data.status} />
               <Text type="supporting">
                  {[
                     itemCode(data.number),
                     tx(kindLabel[data.kind]),
                     tx('Requests: {count}', { count: data.requests }),
                     tx('Updated {date}', { date: formatDate(data.updatedAt) }),
                  ].join(' · ')}
               </Text>
               {issue && (
                  <Button
                     size="sm"
                     as={NextLink}
                     href={issue.path}
                     label={tx('Open {code}', { code: issue.identifier })}
                  />
               )}
            </HStack>
         </VStack>
         {data.duplicateOf && (
            <Banner
               status="info"
               title={tx('This continues as {code}.', { code: itemCode(data.duplicateOf) })}
               endContent={
                  <Button
                     size="sm"
                     as={NextLink}
                     href={`/intake/${portalId}/items/${data.duplicateOf}`}
                     label={tx('Open')}
                  />
               }
            />
         )}
         {data.closeNote && (
            <Banner
               status="info"
               title={tx('Why this will not be done')}
               description={data.closeNote}
            />
         )}
         {(data.body || data.files.length > 0) && (
            <Card>
               <VStack gap={3} data-image-gallery className="min-w-0">
                  {data.body && (
                     <MarkdownPreview content={data.body} appearance="issue" attachmentsOnly />
                  )}
                  {data.files.map((file) => (
                     <AttachmentImage
                        key={file.id}
                        src={itemFileUrl(portalId, data.number, file.id)}
                        alt={file.filename}
                        isPrivate
                     />
                  ))}
               </VStack>
            </Card>
         )}
         {data.mine.length > 0 && (
            <HStack gap={2} wrap="wrap" className="items-center">
               <Text>{tx('Your requests about this:')}</Text>
               {data.mine.map((mine) => (
                  <Link
                     key={mine}
                     hasUnderline
                     as={NextLink}
                     href={`/intake/${portalId}/mine/${mine}`}
                  >
                     {code(mine)}
                  </Link>
               ))}
            </HStack>
         )}
      </>
   );
}

/** What became of each part of one's own request. VI: Từng phần trong bài của mình đã trở thành gì. */
function OwnParts({ portalId, parts }: { portalId: string; parts: OwnPart[] }) {
   const tx = useMessages(messages);
   return (
      <VStack as="section" gap={2} aria-label={tx('Results')}>
         <Heading level={2}>{tx('Results')}</Heading>
         {parts.map((part, index) => (
            <Card key={index}>
               <VStack gap={2} className="min-w-0">
                  <HStack gap={2} wrap="wrap" className="items-center">
                     <Text type="label" className="min-w-0 break-words">
                        {part.part}
                     </Text>
                     <StatusToken status={part.status} />
                  </HStack>
                  {part.duplicate && <Text>{tx('Someone reported this before.')}</Text>}
                  {part.item &&
                     (part.item.published ? (
                        <Link
                           hasUnderline
                           as={NextLink}
                           href={`/intake/${portalId}/items/${part.item.number}`}
                        >
                           {itemCode(part.item.number)} · {part.item.title}
                        </Link>
                     ) : (
                        <Text type="supporting">
                           {itemCode(part.item.number)} ·{' '}
                           {tx('The team is still writing its public page.')}
                        </Text>
                     ))}
                  {part.explanation && (
                     <Text className="whitespace-pre-line break-words">{part.explanation}</Text>
                  )}
               </VStack>
            </Card>
         ))}
      </VStack>
   );
}

/** Emails link to the page that holds this switch. VI: Email dẫn tới trang có công tắc này. */
function EmailSwitch({ portalId, initial }: { portalId: string; initial: boolean }) {
   const tx = useMessages(messages);
   const [enabled, setEnabled] = useState(initial);
   const change = async (next: boolean) => {
      setEnabled(next);
      try {
         await setPortalEmail(portalId, next);
      } catch (error) {
         setEnabled(!next);
         toast.error(tx((error as Error).message as keyof typeof messages));
      }
   };
   return (
      <Switch
         label={tx('Email me about my requests')}
         value={enabled}
         onChange={(next) => void change(next)}
      />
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
         {portal.emailEnabled !== null && (
            <EmailSwitch portalId={portalId} initial={portal.emailEnabled} />
         )}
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
   const [forOther, setForOther] = useState(false);
   const [colleague, setColleague] = useState<ColleagueItem | null>(null);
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
               <Switch
                  label={tx('Send for someone else')}
                  value={forOther}
                  onChange={setForOther}
               />
               {forOther && (
                  <ColleaguePicker portalId={portalId} value={colleague} onChange={setColleague} />
               )}
               <PostForm
                  isDisabled={forOther && !colleague}
                  fields={forOther && colleague ? { onBehalfOf: colleague.id } : undefined}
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

// On these, new words join the conversation; on any other status they reopen the request.
// VI: Ở các trạng thái này, viết thêm chỉ là bổ sung; ở trạng thái khác thì mở lại yêu cầu.
const OPEN = new Set(['pending', 'reviewing', 'needs_info', 'accepted', 'in_progress']);

export function MyRequestPage({ justSent }: { justSent: boolean }) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const person = usePerson();
   const { portalId, number } = useParams<{ portalId: string; number: string }>();
   const { data, error, reload, setData } = useRemote(
      useCallback(() => loadMine(portalId, number), [portalId, number])
   );
   const senders = useSenders();
   const [editing, setEditing] = useState(false);
   const [asking, setAsking] = useState(false);
   const [withdrawing, setWithdrawing] = useState(false);
   usePageEntity(data && code(data.number));
   if (!data) return <Waiting error={error} onRetry={reload} />;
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
               {[
                  data.people && senders(data.people.sender, data.people.onBehalfOf),
                  data.department,
                  formatDate(data.createdAt),
               ]
                  .filter(Boolean)
                  .join(' · ')}
            </Text>
            {data.revision > 1 && <EditedButton load={() => listMyRevisions(portalId, number)} />}
            {data.canEdit && !editing && (
               <Button
                  size="sm"
                  variant="ghost"
                  label={tx('Edit')}
                  icon={<Pencil />}
                  onClick={() => setEditing(true)}
               />
            )}
            {data.canWithdraw && (
               <Button
                  size="sm"
                  variant="ghost"
                  label={tx('Withdraw request')}
                  onClick={() => setAsking(true)}
               />
            )}
         </HStack>
         {data.parts.length > 0 && <OwnParts portalId={portalId} parts={data.parts} />}
         <Conversation
            content={data.content}
            files={data.files}
            thread={data.messages}
            editor={
               editing && (
                  <EditRequest
                     request={data}
                     onSave={async (form) => setData(await editMine(portalId, number, form))}
                     onClose={() => setEditing(false)}
                  />
               )
            }
         />
         {!OPEN.has(data.status) && (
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
