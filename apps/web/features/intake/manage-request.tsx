'use client';

import { Check, Eye, Pencil, RotateCcw, Scale } from 'lucide-react';
import NextLink from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { useDateFormatter } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import type { ManageApi, RequestStatus, Submission, TeamPart } from './intake-api';
import { messages } from './messages.vi';
import {
   code,
   Conversation,
   itemCode,
   STATUS,
   StatusToken,
   useRemote,
   useSenders,
   VisibilityToken,
} from './parts';
import { PostForm } from './post-form';
import { EditedButton, EditRequest } from './revisions';
import { toDecision, type PartDraft } from './triage-draft';
import { newDraft, TriageForm } from './triage-form';

const WEEK = 7 * 24 * 60 * 60 * 1000;
export const isOverdue = (waitingSince: string | null) =>
   waitingSince !== null && Date.now() - Date.parse(waitingSince) > WEEK;

/** One request as the receiving team works on it. VI: Một yêu cầu theo góc nhìn xử lý của team tiếp nhận. */
export function RequestDetail({
   api,
   workspaceId,
   id,
   version,
   drafts,
   onDrafts,
   onBack,
   onChanged,
   onOpenItem,
}: {
   api: ManageApi;
   workspaceId: string;
   id: string;
   version: number;
   /** A decision being written; kept by the page, so opening another request does not lose it. VI: Phần phân loại đang soạn; trang giữ, nên mở yêu cầu khác không làm mất. */
   drafts: PartDraft[];
   onDrafts: (drafts: PartDraft[]) => void;
   onBack?: () => void;
   onChanged: () => void;
   onOpenItem: (id: string) => void;
}) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const senders = useSenders();
   const { data, error, reload, setData } = useRemote(
      useCallback(() => {
         void version;
         return api.submission(id);
      }, [api, id, version])
   );
   const [busy, setBusy] = useState(false);
   const [editing, setEditing] = useState(false);
   const changed = (next: Submission) => {
      setData(next);
      onChanged();
   };
   const act = async (work: () => Promise<Submission>) => {
      setBusy(true);
      try {
         changed(await work());
      } catch (caught) {
         toast.error(tx((caught as Error).message as keyof typeof messages));
         reload();
      } finally {
         setBusy(false);
      }
   };
   const publish = (part: TeamPart) =>
      act(async () => {
         await api.setVisibility([part.item!.id], 'published');
         return api.submission(id);
      });
   if (!data)
      return error ? <QueryState message={error.message} onRetry={reload} /> : <LoadingState />;
   const isDecided = data.state === 'resolved' || data.state === 'withdrawn';
   return (
      <VStack gap={4} className="mx-auto w-full min-w-0 max-w-3xl p-4">
         {onBack && (
            <HStack>
               <Button size="sm" variant="ghost" label={tx('Requests')} onClick={onBack} />
            </HStack>
         )}
         <VStack gap={1}>
            <HStack gap={2} wrap="wrap" className="items-center">
               <Heading level={2}>{code(data.number)}</Heading>
               <StatusToken status={data.status} />
               {isOverdue(data.waitingSince) && (
                  <Token size="sm" color="red" label={tx('No answer for over 7 days')} />
               )}
               {data.editedAfterTriage && (
                  <Token size="sm" color="orange" label={tx('Edited after it was decided')} />
               )}
               <Text type="supporting">{data.portal.name}</Text>
               {data.revision > 1 && <EditedButton load={() => api.revisions(id)} />}
            </HStack>
            <Text type="supporting" className="break-words">
               {[
                  senders(data.submitter.name, data.onBehalfOf?.name),
                  data.submitter.email,
                  data.onBehalfOf?.email,
                  data.department,
                  formatDate(data.createdAt),
               ]
                  .filter(Boolean)
                  .join(' · ')}
            </Text>
         </VStack>
         {data.canTriage && (
            <HStack gap={2} wrap="wrap">
               {data.state === 'new' && (
                  <Button
                     size="sm"
                     label={tx('Start looking')}
                     icon={<Eye />}
                     isDisabled={busy}
                     onClick={() => void act(() => api.take(id))}
                  />
               )}
               {data.state !== 'withdrawn' && !drafts.length && (
                  <Button
                     size="sm"
                     variant={isDecided ? 'secondary' : 'primary'}
                     label={tx(data.parts.length ? 'Add a part' : 'Decide this request')}
                     icon={<Scale />}
                     onClick={() => onDrafts([newDraft(data)])}
                  />
               )}
               {data.canEdit && !editing && (
                  <Button
                     size="sm"
                     variant="ghost"
                     label={tx('Edit')}
                     icon={<Pencil />}
                     onClick={() => setEditing(true)}
                  />
               )}
               {isDecided && (
                  <Button
                     size="sm"
                     variant="ghost"
                     label={tx('Reopen')}
                     icon={<RotateCcw />}
                     isDisabled={busy}
                     onClick={() => void act(() => api.reopen(id))}
                  />
               )}
            </HStack>
         )}
         {data.parts.length > 0 && (
            <Parts
               request={data}
               busy={busy}
               onPublish={publish}
               onOpenItem={onOpenItem}
               onEdit={(part) =>
                  drafts.some((draft) => draft.position === part.position) ||
                  onDrafts([...drafts, newDraft(data, part)])
               }
               onApprove={(part) =>
                  act(async () => {
                     const next = await api.triage(id, data.version, [
                        toDecision(newDraft(data, part)),
                     ]);
                     onDrafts(drafts.filter((draft) => draft.position !== part.position));
                     return next;
                  })
               }
            />
         )}
         <Conversation
            content={data.content}
            files={data.files}
            thread={data.messages}
            submitter={data.submitter.name}
            editor={
               editing && (
                  <EditRequest
                     request={data}
                     onSave={async (form) => changed(await api.editSubmission(id, form))}
                     onClose={() => setEditing(false)}
                  />
               )
            }
         />
         {data.canTriage && drafts.length > 0 && (
            <TriageForm
               workspaceId={workspaceId}
               request={data}
               drafts={drafts}
               onChange={onDrafts}
               onSave={async (results) => {
                  changed(await api.triage(id, data.version, results));
                  onDrafts([]);
               }}
            />
         )}
         {data.canTriage && <Composer api={api} request={data} onSent={changed} />}
      </VStack>
   );
}

function Parts({
   request,
   busy,
   onPublish,
   onOpenItem,
   onEdit,
   onApprove,
}: {
   request: Submission;
   busy: boolean;
   onPublish: (part: TeamPart) => void;
   onOpenItem: (id: string) => void;
   onEdit: (part: TeamPart) => void;
   onApprove: (part: TeamPart) => void;
}) {
   const tx = useMessages(messages);
   const { orgId } = useParams<{ orgId: string }>();
   return (
      <VStack as="section" gap={2} aria-label={tx('Results')}>
         <Heading level={3}>{tx('Results')}</Heading>
         {request.parts.map((part) => (
            <Card key={part.position}>
               <VStack gap={2} className="min-w-0">
                  <HStack gap={2} wrap="wrap" className="items-center">
                     <Text type="label" className="min-w-0 break-words">
                        {part.part}
                     </Text>
                     <StatusToken status={part.status} />
                     {part.proposed && (
                        <Token
                           size="sm"
                           color="yellow"
                           label={tx('AI suggests: {outcome}', {
                              outcome: tx(STATUS[part.outcome as RequestStatus][0]),
                           })}
                        />
                     )}
                     {part.outcome === 'duplicate' && (
                        <Token size="sm" color="purple" label={tx('Already reported')} />
                     )}
                  </HStack>
                  {part.issue && part.item && (
                     <HStack gap={2} wrap="wrap" className="items-center">
                        <Link as={NextLink} href={`/${orgId}/issue/${part.issue.identifier}`}>
                           {part.issue.identifier} · {part.issue.title}
                        </Link>
                        <Button
                           size="sm"
                           variant="ghost"
                           label={itemCode(part.item.number)}
                           onClick={() => onOpenItem(part.item!.id)}
                        />
                        <VisibilityToken visibility={part.item.visibility} />
                        {request.canPublish && part.item.visibility !== 'published' && (
                           <Button
                              size="sm"
                              label={tx('Publish')}
                              isDisabled={busy}
                              onClick={() => onPublish(part)}
                           />
                        )}
                     </HStack>
                  )}
                  {part.item?.needsNote && (
                     <Banner
                        status="warning"
                        title={tx('The issue was canceled. Tell the sender why.')}
                        endContent={
                           <Button
                              size="sm"
                              label={tx('Write the reason')}
                              onClick={() => onOpenItem(part.item!.id)}
                           />
                        }
                     />
                  )}
                  {part.explanation && (
                     <Text className="whitespace-pre-line break-words">{part.explanation}</Text>
                  )}
                  {part.proposed && (
                     <Text type="supporting">
                        {tx('The sender sees only "Under review" until you approve this.')}
                     </Text>
                  )}
                  {request.canTriage && request.state !== 'withdrawn' && (
                     <HStack gap={2} wrap="wrap">
                        {part.proposed && (
                           <Button
                              size="sm"
                              label={tx('Approve and send')}
                              icon={<Check />}
                              isDisabled={busy}
                              onClick={() => onApprove(part)}
                           />
                        )}
                        <Button
                           size="sm"
                           variant="ghost"
                           label={tx(
                              part.proposed ? 'Edit or decide otherwise' : 'Change this result'
                           )}
                           icon={<Pencil />}
                           onClick={() => onEdit(part)}
                        />
                     </HStack>
                  )}
               </VStack>
            </Card>
         ))}
      </VStack>
   );
}

const KINDS = {
   reply: 'Reply',
   question: 'Ask a question',
   explanation: 'Explain and close',
} as const;

function Composer({
   api,
   request,
   onSent,
}: {
   api: ManageApi;
   request: Submission;
   onSent: (next: Submission) => void;
}) {
   const tx = useMessages(messages);
   const [kind, setKind] = useState<keyof typeof KINDS>('reply');
   const isOpen = request.state !== 'resolved' && request.state !== 'withdrawn';
   const canClose =
      isOpen && request.parts.length > 0 && !request.parts.some((part) => part.proposed);
   const kinds = (Object.keys(KINDS) as (keyof typeof KINDS)[]).filter(
      (item) => item === 'reply' || (item === 'question' ? isOpen : canClose)
   );
   const chosen = kinds.includes(kind) ? kind : 'reply';
   return (
      <VStack as="section" gap={3} aria-label={tx('Write to the sender')}>
         <Heading level={3}>{tx('Write to the sender')}</Heading>
         {kinds.length > 1 && (
            <HStack>
               <SegmentedControl
                  size="sm"
                  label={tx('What this message is for')}
                  value={chosen}
                  onChange={(value) => setKind(value as keyof typeof KINDS)}
               >
                  {kinds.map((item) => (
                     <SegmentedControlItem key={item} value={item} label={tx(KINDS[item])} />
                  ))}
               </SegmentedControl>
            </HStack>
         )}
         {chosen !== 'reply' && (
            <Text type="supporting">
               {tx(
                  chosen === 'question'
                     ? 'The request waits for the sender and comes back in line when they answer.'
                     : 'The request closes again with the results above.'
               )}
            </Text>
         )}
         <PostForm
            draftKey={`flowie.intake-draft.team.${request.id}`}
            label={tx('Message')}
            onSend={async (form) => {
               form.append('kind', chosen);
               onSent(await api.write(request.id, form));
               setKind('reply');
            }}
         />
      </VStack>
   );
}
