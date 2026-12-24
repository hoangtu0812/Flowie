'use client';

import { Plus, Search } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
   IssueSearchDialog,
   type IssueCandidate,
} from '@/features/issues/details/issue-search-dialog';
import { useMessages } from '@/features/shared/use-messages';
import { attachmentPreviewUrl } from '@/lib/attachments';
import type { Submission, TeamPart } from './intake-api';
import { messages } from './messages.vi';
import { PublicTextFields } from './public-text';
import {
   decisionProblem,
   MAX_DESCRIPTION,
   publicTitle,
   toDecision,
   type CloseReason,
   type PartDecision,
   type PartDraft,
   type PublicText,
} from './triage-draft';

const DescriptionEditor = dynamic(
   () => import('@/features/issues/description-editor').then((module) => module.DescriptionEditor),
   { ssr: false }
);

const OUTCOMES = [
   ['create', 'Create an issue'],
   ['duplicate', 'Repeats an existing issue'],
   ['invalid', 'Not a problem'],
   ['already_done', 'Already available'],
   ['out_of_scope', 'Out of scope'],
   ['declined', 'Will not be done'],
   ['no_response', 'No answer received'],
] as const;
const PRIORITIES = [
   ['NONE', 'No priority'],
   ['LOW', 'Low'],
   ['MEDIUM', 'Medium'],
   ['HIGH', 'High'],
   ['URGENT', 'Urgent'],
] as const;

export const newDraft = (request: Submission, part?: TeamPart): PartDraft => ({
   key: crypto.randomUUID(),
   position: part?.position,
   part: part?.part ?? '',
   outcome:
      part && part.outcome !== 'created' && part.outcome !== 'duplicate' ? part.outcome : 'create',
   projectId: request.projects[0]?.id ?? '',
   issueType: 'TASK',
   priority: 'NONE',
   // The editor shows a picture straight from its address, so it needs the full one.
   // VI: Editor hiện ảnh thẳng từ địa chỉ của ảnh, nên cần địa chỉ đầy đủ.
   description: request.content.replace(
      /\/api\/v1\/attachments\/([\w-]+)\/preview/g,
      (_, id: string) => attachmentPreviewUrl(id)
   ),
   explanation: part?.explanation ?? '',
   note: '',
   body: '',
   attachmentIds: [],
});

/**
 * Decides a request part by part: one post may ask for several things, and each gets its own
 * answer. Everything is saved at once, or not at all.
 * VI: Quyết định yêu cầu theo từng phần: một bài có thể xin nhiều việc, và mỗi việc có câu trả lời
 * VI: riêng. Tất cả được lưu cùng lúc, hoặc không lưu gì.
 */
export function TriageForm({
   workspaceId,
   request,
   drafts,
   onChange,
   onSave,
}: {
   workspaceId: string;
   request: Submission;
   drafts: PartDraft[];
   onChange: (drafts: PartDraft[]) => void;
   onSave: (results: PartDecision[]) => Promise<void>;
}) {
   const tx = useMessages(messages);
   const [saving, setSaving] = useState(false);
   const [problem, setProblem] = useState<string>();
   const [picking, setPicking] = useState<string>();
   const change = (key: string, fields: Partial<PartDraft>) =>
      onChange(drafts.map((draft) => (draft.key === key ? { ...draft, ...fields } : draft)));
   const save = async () => {
      for (const [index, draft] of drafts.entries()) {
         const wrong = decisionProblem(draft);
         if (wrong)
            return setProblem(
               tx('Part {number}: {problem}', { number: index + 1, problem: tx(wrong) })
            );
      }
      setSaving(true);
      setProblem(undefined);
      try {
         await onSave(drafts.map(toDecision));
      } catch (caught) {
         setProblem(tx((caught as Error).message as keyof typeof messages));
      } finally {
         setSaving(false);
      }
   };
   return (
      <VStack as="section" gap={3} aria-label={tx('Decide this request')} className="min-w-0">
         <Heading level={3}>{tx('Decide this request')}</Heading>
         <Text type="supporting">
            {tx('One request may ask for several things. Give every one of them an answer.')}
         </Text>
         {drafts.map((draft, index) => (
            <Card key={draft.key}>
               <PartFields
                  draft={draft}
                  number={index + 1}
                  request={request}
                  isDisabled={saving}
                  onChange={(fields) => change(draft.key, fields)}
                  onPick={() => setPicking(draft.key)}
                  onRemove={() => onChange(drafts.filter((other) => other !== draft))}
               />
            </Card>
         ))}
         {problem && <Banner status="error" title={problem} />}
         <HStack gap={2} wrap="wrap">
            <Button
               size="sm"
               label={tx('Add a part')}
               icon={<Plus />}
               isDisabled={saving || drafts.length >= 10}
               onClick={() => onChange([...drafts, newDraft(request)])}
            />
            <Button
               size="sm"
               variant="primary"
               label={tx('Save decision')}
               isLoading={saving}
               onClick={() => void save()}
            />
         </HStack>
         {picking && (
            <IssueSearchDialog
               open
               onOpenChange={() => setPicking(undefined)}
               title={tx('Repeats an existing issue')}
               description={tx('The new text and pictures are added to it as an internal comment.')}
               workspaceId={workspaceId}
               teamId={request.teamId}
               excludeIds={[]}
               onPick={async (issue: IssueCandidate) => change(picking, { issue })}
            />
         )}
      </VStack>
   );
}

function PartFields({
   draft,
   number,
   request,
   isDisabled,
   onChange,
   onPick,
   onRemove,
}: {
   draft: PartDraft;
   number: number;
   request: Submission;
   isDisabled: boolean;
   onChange: (fields: Partial<PartDraft>) => void;
   onPick: () => void;
   onRemove: () => void;
}) {
   const tx = useMessages(messages);
   const isWork = draft.outcome === 'create' || draft.outcome === 'duplicate';
   const text: PublicText = {
      title: draft.publicTitle ?? publicTitle(draft),
      body: draft.body,
      attachmentIds: draft.attachmentIds,
   };
   return (
      <VStack gap={3} className="min-w-0">
         <HStack gap={2} className="items-center">
            <Heading level={4} className="flex-1">
               {tx('Part {number}', { number })}
            </Heading>
            <Button
               size="sm"
               variant="ghost"
               label={tx('Remove this part')}
               isDisabled={isDisabled}
               onClick={onRemove}
            />
         </HStack>
         <TextInput
            label={tx('What this part asks for')}
            description={tx('The sender sees this line.')}
            value={draft.part}
            onChange={(part) => onChange({ part: part.slice(0, 300) })}
            isRequired
            isDisabled={isDisabled}
            width="100%"
         />
         <Selector
            label={tx('Decision')}
            value={draft.outcome}
            options={OUTCOMES.map(([value, label]) => ({ value, label: tx(label) }))}
            onChange={(outcome) => onChange({ outcome: outcome as 'create' | CloseReason })}
            isDisabled={isDisabled}
         />
         {draft.outcome === 'create' && (
            <>
               <HStack gap={3} wrap="wrap">
                  <Selector
                     label={tx('Project')}
                     value={draft.projectId}
                     options={request.projects.map((project) => ({
                        value: project.id,
                        label: project.name,
                     }))}
                     onChange={(projectId) => onChange({ projectId })}
                     isDisabled={isDisabled}
                  />
                  <Selector
                     label={tx('Type')}
                     value={draft.issueType}
                     options={[
                        { value: 'TASK', label: tx('Task') },
                        { value: 'BUG', label: tx('Bug') },
                     ]}
                     onChange={(issueType) => onChange({ issueType: issueType as 'TASK' | 'BUG' })}
                     isDisabled={isDisabled}
                  />
                  <Selector
                     label={tx('Priority')}
                     value={draft.priority}
                     options={PRIORITIES.map(([value, label]) => ({ value, label: tx(label) }))}
                     onChange={(priority) => onChange({ priority })}
                     isDisabled={isDisabled}
                  />
               </HStack>
               <TextInput
                  label={tx('Issue title')}
                  value={draft.title ?? draft.part}
                  onChange={(title) => onChange({ title: title.slice(0, 500) })}
                  isRequired
                  isDisabled={isDisabled}
                  width="100%"
               />
               <VStack gap={1} className="min-w-0">
                  <Text type="label">{tx('Issue description')}</Text>
                  <Text type="supporting">
                     {tx('Only your team reads this. Every file of the request is copied too.')}
                  </Text>
                  <DescriptionEditor
                     label={tx('Issue description')}
                     value={draft.description}
                     onChange={(description) => onChange({ description })}
                     isDisabled={isDisabled}
                     onImages={() => []}
                     isPage
                  />
                  {draft.description.length > MAX_DESCRIPTION && (
                     <Text type="supporting">
                        {tx('The issue description may be at most 9,500 characters.')}
                     </Text>
                  )}
               </VStack>
            </>
         )}
         {draft.outcome === 'duplicate' && (
            <>
               <HStack gap={2} wrap="wrap" className="min-w-0 items-center">
                  <Button
                     size="sm"
                     label={tx(draft.issue ? 'Choose another issue' : 'Choose the issue')}
                     icon={<Search />}
                     isDisabled={isDisabled}
                     onClick={onPick}
                  />
                  {draft.issue && (
                     <Text className="min-w-0 break-words">
                        {draft.issue.identifier} · {draft.issue.title}
                     </Text>
                  )}
               </HStack>
               <TextArea
                  label={tx('Internal note')}
                  description={tx('Only your team reads this.')}
                  value={draft.note}
                  onChange={(note) => onChange({ note })}
                  maxLength={2_000}
                  rows={2}
                  isOptional
                  isDisabled={isDisabled}
                  width="100%"
               />
            </>
         )}
         {draft.outcome !== 'create' && (
            <TextArea
               label={tx(isWork ? 'Message to the sender' : 'Explanation for the sender')}
               description={
                  isWork
                     ? tx('The sender is told that this was reported before.')
                     : tx(
                          'Say why, and what the sender should do next. Write for a reader outside IT.'
                       )
               }
               value={draft.explanation}
               onChange={(explanation) => onChange({ explanation })}
               maxLength={5_000}
               isOptional={isWork}
               isRequired={!isWork}
               isDisabled={isDisabled}
               width="100%"
            />
         )}
         {isWork && (
            <>
               <Divider />
               <VStack gap={1}>
                  <Text type="label">{tx('What other departments read')}</Text>
                  <Text type="supporting">
                     {tx(
                        draft.outcome === 'duplicate'
                           ? 'Used only when this issue is not on the portal yet. It stays a draft until you publish it.'
                           : 'It stays a draft until you publish it.'
                     )}
                  </Text>
               </VStack>
               <PublicTextFields
                  value={text}
                  files={request.files.concat(request.messages.flatMap((message) => message.files))}
                  isDisabled={isDisabled}
                  onChange={(next) =>
                     onChange({
                        publicTitle: next.title,
                        body: next.body,
                        attachmentIds: next.attachmentIds,
                     })
                  }
               />
            </>
         )}
      </VStack>
   );
}
