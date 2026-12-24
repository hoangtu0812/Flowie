'use client';

import NextLink from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Token } from '@astryxdesign/core/Token';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { useDateFormatter } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import type { ManageApi, TeamItem, TeamItemDetail } from './intake-api';
import { RequestLinks } from './issue-item';
import { messages } from './messages.vi';
import { itemCode, StatusToken, usePages, useRemote, VisibilityToken } from './parts';
import { PublicTextFields } from './public-text';

/** Items of the team's portals; several drafts are published together. VI: Các việc trên cổng của team; công khai được nhiều bản nháp cùng lúc. */
export function ItemList({
   api,
   filter,
   version,
   selected,
   onSelect,
   onChanged,
}: {
   api: ManageApi;
   filter: Record<string, string>;
   version: number;
   selected?: string;
   onSelect: (id: string) => void;
   onChanged: () => void;
}) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const { rows, total, error, reload, more } = usePages<TeamItem>(api.items, filter, version);
   const [picked, setPicked] = useState<string[]>([]);
   const [busy, setBusy] = useState(false);
   if (!rows)
      return error ? <QueryState message={error.message} onRetry={reload} /> : <LoadingState />;
   if (!rows.length)
      return (
         <EmptyState
            headingLevel={2}
            isCompact
            title={tx('Nothing here yet')}
            description={tx('Deciding a request makes a draft here for other departments to read.')}
         />
      );
   const drafts = rows.filter((row) => row.canPublish && row.visibility !== 'published');
   const chosen = drafts.filter((row) => picked.includes(row.id)).map((row) => row.id);
   const publish = async () => {
      setBusy(true);
      try {
         await api.setVisibility(chosen, 'published');
         setPicked([]);
         toast.success(tx('{count} items published', { count: chosen.length }));
      } catch (caught) {
         toast.error(tx((caught as Error).message as keyof typeof messages));
      } finally {
         setBusy(false);
         onChanged();
      }
   };
   return (
      <VStack gap={2} className="px-2 pb-2">
         {drafts.length > 0 && (
            <HStack gap={2} wrap="wrap" className="items-center justify-between px-2">
               <CheckboxInput
                  size="sm"
                  label={tx('Select all not published')}
                  value={
                     chosen.length === drafts.length
                        ? true
                        : chosen.length
                          ? 'indeterminate'
                          : false
                  }
                  onChange={(all) => setPicked(all ? drafts.map((row) => row.id) : [])}
               />
               <Button
                  size="sm"
                  variant="primary"
                  label={tx('Publish {count}', { count: chosen.length })}
                  isDisabled={!chosen.length}
                  isLoading={busy}
                  onClick={() => void publish()}
               />
            </HStack>
         )}
         <List hasDividers>
            {rows.map((row) => (
               <ListItem
                  key={row.id}
                  isSelected={row.id === selected}
                  onClick={() => onSelect(row.id)}
                  startContent={
                     drafts.includes(row) && (
                        <CheckboxInput
                           size="sm"
                           isLabelHidden
                           label={tx('Select {code}', { code: itemCode(row.number) })}
                           value={picked.includes(row.id)}
                           onChange={(on) =>
                              setPicked((current) =>
                                 on ? [...current, row.id] : current.filter((id) => id !== row.id)
                              )
                           }
                        />
                     )
                  }
                  label={`${itemCode(row.number)} · ${row.title}`}
                  description={
                     <VStack gap={1}>
                        <Text type="supporting">
                           {[row.issue.identifier, row.portal.name, formatDate(row.updatedAt)].join(
                              ' · '
                           )}
                        </Text>
                        <HStack gap={1} wrap="wrap">
                           <VisibilityToken visibility={row.visibility} />
                           <StatusToken status={row.status} />
                           {row.needsNote && (
                              <Token size="sm" color="red" label={tx('Needs a reason')} />
                           )}
                        </HStack>
                     </VStack>
                  }
               />
            ))}
         </List>
         {rows.length < total && <Button size="sm" label={tx('Show more')} onClick={more} />}
      </VStack>
   );
}

export function ItemDetail({
   api,
   id,
   version,
   onBack,
   onChanged,
}: {
   api: ManageApi;
   id: string;
   version: number;
   onBack?: () => void;
   onChanged: () => void;
}) {
   const tx = useMessages(messages);
   const { orgId } = useParams<{ orgId: string }>();
   const { data, error, reload, setData } = useRemote(
      useCallback(() => {
         void version;
         return api.item(id);
      }, [api, id, version])
   );
   // The form keeps the version it was opened with, so a change made elsewhere is refused by the
   // server instead of being overwritten unseen.
   // VI: Form giữ version lúc mở, nên thay đổi ở nơi khác bị server từ chối thay vì bị ghi đè mà
   // VI: không ai biết.
   const [form, setForm] = useState<TeamItemDetail>();
   const [busy, setBusy] = useState(false);
   useEffect(() => {
      if (data) setForm((current) => current ?? data);
   }, [data]);
   if (!data || !form)
      return error ? <QueryState message={error.message} onRetry={reload} /> : <LoadingState />;
   const isPublished = data.visibility === 'published';
   const canEdit = isPublished ? data.canPublish : data.canEdit;
   const act = async (work: () => Promise<TeamItemDetail>, done: string) => {
      setBusy(true);
      try {
         const next = await work();
         setData(next);
         setForm(next);
         toast.success(done);
         onChanged();
      } catch (caught) {
         toast.error(tx((caught as Error).message as keyof typeof messages));
      } finally {
         setBusy(false);
      }
   };
   const save = () =>
      api.updateItem(id, {
         title: form.title.trim(),
         body: form.body.trim(),
         attachmentIds: form.files.map((file) => file.id),
         closeNote: form.closeNote?.trim() || null,
         expectedVersion: form.version,
      });
   return (
      <VStack gap={4} className="mx-auto w-full min-w-0 max-w-3xl p-4">
         {onBack && (
            <HStack>
               <Button size="sm" variant="ghost" label={tx('On the portal')} onClick={onBack} />
            </HStack>
         )}
         <VStack gap={1}>
            <HStack gap={2} wrap="wrap" className="items-center">
               <Heading level={2}>{itemCode(data.number)}</Heading>
               <VisibilityToken visibility={data.visibility} />
               <StatusToken status={data.status} />
               <Text type="supporting">{data.portal.name}</Text>
            </HStack>
            <HStack gap={2} wrap="wrap" className="items-center">
               <Link as={NextLink} href={`/${orgId}/issue/${data.issue.identifier}`}>
                  {data.issue.identifier} · {data.issue.title}
               </Link>
            </HStack>
            <RequestLinks submissions={data.submissions} orgId={orgId} />
         </VStack>
         {data.archived && (
            <Banner
               status="info"
               title={tx('The issue is archived, so the portal does not show this item.')}
            />
         )}
         {data.duplicateOf && (
            <Banner
               status="info"
               title={tx('This continues as {code}.', { code: itemCode(data.duplicateOf) })}
            />
         )}
         <PublicTextFields
            value={{
               title: form.title,
               body: form.body,
               attachmentIds: form.files.map((file) => file.id),
            }}
            files={data.pictures}
            isDisabled={!canEdit || busy}
            onChange={(next) =>
               setForm({
                  ...form,
                  title: next.title,
                  body: next.body,
                  files: next.attachmentIds.flatMap(
                     (chosen) => data.pictures.find((file) => file.id === chosen) ?? []
                  ),
               })
            }
         />
         {(data.needsNote || data.closeNote) && (
            <TextArea
               label={tx('Why this will not be done')}
               description={tx(
                  'The issue was canceled. Senders see it under review until you write the reason.'
               )}
               value={form.closeNote ?? ''}
               onChange={(closeNote) => setForm({ ...form, closeNote })}
               maxLength={2_000}
               isDisabled={!canEdit || busy}
               width="100%"
            />
         )}
         {(canEdit || data.canPublish) && (
            <HStack gap={2} wrap="wrap">
               {canEdit && (
                  <Button
                     size="sm"
                     label={tx('Save')}
                     isLoading={busy}
                     isDisabled={form.title.trim().length < 2}
                     onClick={() => void act(save, tx('Saved'))}
                  />
               )}
               {data.canPublish && (
                  <Button
                     size="sm"
                     variant={isPublished ? 'ghost' : 'primary'}
                     label={tx(isPublished ? 'Hide from the portal' : 'Save and publish')}
                     isDisabled={busy || form.title.trim().length < 2}
                     onClick={() =>
                        void act(
                           async () => {
                              if (!isPublished) setForm(await save());
                              await api.setVisibility([id], isPublished ? 'hidden' : 'published');
                              return api.item(id);
                           },
                           tx(isPublished ? 'Hidden from the portal' : 'Published')
                        )
                     }
                  />
               )}
            </HStack>
         )}
      </VStack>
   );
}
