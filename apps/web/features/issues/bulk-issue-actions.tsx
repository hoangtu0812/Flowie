'use client';
import { useDateFormatter } from '@/features/shared/account-time';
import { useEnumLabel } from '@/features/shared/enum-labels';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/issues/messages.vi';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { MultiSelector } from '@astryxdesign/core/MultiSelector';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { authenticatedFetch } from '@/lib/workspaces';
import { responseData } from '@/lib/http';
import { useIssuesStore } from '@/store/issues-store';
import { bulkQuery } from './bulk-query';

type Operation = {
   id: string;
   state: string;
   changes: Record<string, unknown>;
   counts: Record<string, number>;
   unavailableSelected?: number;
   items: {
      issue_id: string;
      identifier: string;
      state: string;
      stale: boolean;
      error_code?: string;
   }[];
};
type Recent = { id: string; state: string; createdAt: string };
const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
const running = (state?: string) => state === 'QUEUED' || state === 'RUNNING';
const fields = [
   'priority',
   'statusId',
   'assigneeId',
   'projectId',
   'cycleId',
   'milestoneId',
   'labelIds',
   'subProjectLabelIds',
];
const fieldLabels = [
   'Priority',
   'Status',
   'Assignee',
   'Project',
   'Cycle',
   'Milestone',
   'Replace labels',
   'Replace sub projects',
];
// Fields that replace a whole id list; an empty list clears it.
// VI: Trường thay cả danh sách id; danh sách rỗng là xoá hết.
const listFields = new Set(['labelIds', 'subProjectLabelIds']);

type BulkIssueActionsProps = { open: boolean; onOpenChange: (open: boolean) => void };

export function BulkIssueActions({ open, onOpenChange }: BulkIssueActionsProps) {
   const { workspaceId, pageQuery, accountId, loadScope } = useIssuesStore();
   if (!workspaceId || !pageQuery) return null;
   return (
      <BulkEditor
         key={`${accountId}:${workspaceId}:${loadScope}:${pageQuery}`}
         workspace={workspaceId}
         query={pageQuery}
         open={open}
         onOpenChange={onOpenChange}
      />
   );
}

function BulkEditor({
   workspace,
   query,
   open,
   onOpenChange: setOpen,
}: { workspace: string; query: string } & BulkIssueActionsProps) {
   const formatDate = useDateFormatter();
   const tx = useMessages(messages);
   const enumLabel = useEnumLabel();

   const {
      issues,
      statuses,
      members,
      projects,
      labels,
      cycles,
      subProjectLabels,
      milestones,
      retryIssues,
   } = useIssuesStore();
   // Milestone titles carry their project; issues outside it fail on their own row.
   // VI: Tên milestone kèm dự án; issue ngoài dự án đó lỗi riêng ở dòng của nó.
   const milestoneRows = milestones.map((row) => ({
      id: row.id,
      name: `${row.title} · ${projects.find((project) => project.id === row.projectId)?.name ?? ''}`,
   }));
   const alive = useRef(true);
   const requestKey = useRef('');
   const [selection, setSelection] = useState('selected');
   const [selected, setSelected] = useState<string[]>([]);
   const [confirm, setConfirm] = useState(false);
   const [field, setField] = useState('priority');
   const [value, setValue] = useState('');
   const [labelIds, setLabelIds] = useState<string[]>([]);
   const [operation, setOperation] = useState<Operation>();
   const [recent, setRecent] = useState<Recent[]>([]);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [visibleResults, setVisibleResults] = useState(20);
   const endpoint = `${api}/bulk-issues`;
   const scope = new URLSearchParams({ workspaceId: workspace });
   useEffect(() => {
      alive.current = true;
      return () => {
         alive.current = false;
      };
   }, []);
   useEffect(() => {
      if (!open) return;
      void authenticatedFetch(`${endpoint}?${scope}`)
         .then((response) => responseData<Recent[]>(response))
         .then((data) => {
            if (alive.current) setRecent(data);
         })
         .catch((reason) => {
            if (alive.current) setError(String(reason));
         });
      // The editor remounts when its account or list scope changes.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [open, operation?.state]);
   useEffect(() => {
      if (!operation || !running(operation.state)) return;
      const timer = window.setTimeout(() => {
         void authenticatedFetch(`${endpoint}/${operation.id}?${scope}`)
            .then((response) => responseData<Operation>(response))
            .then((data) => {
               if (!alive.current) return;
               setOperation(data);
               if (!running(data.state)) void retryIssues();
            })
            .catch((reason) => {
               if (alive.current) setError(String(reason));
            });
      }, 1500);
      return () => window.clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [operation]);
   const options =
      field === 'priority'
         ? ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((value) => ({
              value,
              label: enumLabel(value),
           }))
         : (field === 'statusId'
              ? statuses
              : field === 'assigneeId'
                ? members
                : field === 'projectId'
                  ? projects
                  : field === 'milestoneId'
                    ? milestoneRows
                    : cycles
           ).map((row) => ({ value: row.id, label: row.name }));
   if (['assigneeId', 'projectId', 'cycleId', 'milestoneId'].includes(field))
      options.unshift({ value: '__clear__', label: tx('Clear value') });
   const resetPreview = () => {
      setOperation(undefined);
      requestKey.current = '';
      setError('');
   };
   const act = async (command: 'preview' | 'execute' | 'cancel' | 'reload', id = operation?.id) => {
      if (busy) return;
      setBusy(true);
      setError('');
      try {
         let body: unknown;
         if (command === 'preview') {
            requestKey.current ||= crypto.randomUUID();
            body = {
               workspaceId: workspace,
               requestKey: requestKey.current,
               selection,
               confirmAll: confirm,
               query: bulkQuery(query),
               items: issues
                  .filter((row) => selected.includes(row.id))
                  .map((row) => {
                     if (!row.version)
                        throw new Error(tx('Reload issues before making bulk changes.'));
                     return { id: row.id, version: row.version };
                  }),
               changes: {
                  [field]: listFields.has(field) ? labelIds : value === '__clear__' ? null : value,
               },
            };
         }
         const url =
            command === 'preview'
               ? `${endpoint}/preview`
               : `${endpoint}/${id}${command === 'reload' ? '' : `/${command}`}?${scope}`;
         const data = await responseData<Operation>(
            await authenticatedFetch(url, {
               method: command === 'reload' ? 'GET' : 'POST',
               headers: { 'content-type': 'application/json' },
               body: body ? JSON.stringify(body) : undefined,
            })
         );
         if (!alive.current) return;
         setOperation(data);
         if (command === 'cancel') void retryIssues();
      } catch (reason) {
         if (alive.current)
            setError(reason instanceof Error ? reason.message : tx('Bulk operation failed.'));
      } finally {
         if (alive.current) setBusy(false);
      }
   };
   return (
      <>
         <Dialog isOpen={open} onOpenChange={setOpen} purpose="form" padding={5}>
            <VStack gap={4}>
               <DialogHeader
                  data-autofocus
                  tabIndex={-1}
                  className="outline-none"
                  title={tx('Bulk issue changes')}
                  onOpenChange={setOpen}
               />
               <Text>
                  {tx(
                     'Preview up to 1000 issues. Each issue is checked again for access and conflicting edits before applying.'
                  )}
               </Text>
               {error && <Text role="alert">{error}</Text>}
               {!operation && (
                  <>
                     <Selector
                        label={tx('Selection scope')}
                        value={selection}
                        options={[
                           { value: 'selected', label: tx('Selected loaded issues') },
                           { value: 'all_matching', label: tx('All matching filtered issues') },
                        ]}
                        onChange={(next) => {
                           resetPreview();
                           setSelection(next);
                           setConfirm(false);
                        }}
                     />
                     {selection === 'selected' ? (
                        <MultiSelector
                           label={tx('Selected issues')}
                           options={issues.map((row) => ({
                              value: row.id,
                              label: `${row.identifier} ${row.title}`,
                           }))}
                           value={selected}
                           onChange={(next) => {
                              resetPreview();
                              setSelected(next);
                           }}
                           hasSearch
                           hasSelectAll
                           selectAllLabel={tx('Select all loaded issues')}
                        />
                     ) : (
                        <CheckboxInput
                           label={tx('Include all matching issues, including unloaded pages')}
                           value={confirm}
                           onChange={(next) => {
                              resetPreview();
                              setConfirm(next);
                           }}
                        />
                     )}
                     <Selector
                        label={tx('Change field')}
                        value={field}
                        options={fields.map((value, index) => ({
                           value,
                           label: tx(fieldLabels[index] as keyof typeof messages),
                        }))}
                        onChange={(next) => {
                           resetPreview();
                           setField(next);
                           setValue('');
                           setLabelIds([]);
                        }}
                     />
                     {field === 'subProjectLabelIds' ? (
                        // Issues outside a chosen sub project's project fail on their own row.
                        // VI: Issue ngoài dự án của sub project đã chọn lỗi riêng ở dòng của nó.
                        <MultiSelector
                           label={tx('Replacement sub projects')}
                           value={labelIds}
                           options={subProjectLabels
                              .filter((row) => !row.archivedAt)
                              .map((row) => ({
                                 value: row.id,
                                 label: `${row.name} · ${projects.find((project) => project.id === row.projectId)?.name ?? ''}`,
                              }))}
                           onChange={(next) => {
                              resetPreview();
                              setLabelIds(next);
                           }}
                           hasSearch
                           description={tx('An empty selection removes all sub projects.')}
                        />
                     ) : field === 'labelIds' ? (
                        <MultiSelector
                           label={tx('Replacement labels')}
                           value={labelIds}
                           options={labels.map((row) => ({ value: row.id, label: row.name }))}
                           onChange={(next) => {
                              resetPreview();
                              setLabelIds(next);
                           }}
                           hasSearch
                           description={tx('An empty selection removes all labels.')}
                        />
                     ) : (
                        <Selector
                           label={tx('New value')}
                           value={value}
                           options={options}
                           onChange={(next) => {
                              resetPreview();
                              setValue(next);
                           }}
                        />
                     )}
                     <Button
                        label={tx('Preview changes')}
                        isLoading={busy}
                        isDisabled={
                           (!listFields.has(field) && !value) ||
                           (selection === 'selected' ? !selected.length : !confirm)
                        }
                        onClick={() => void act('preview')}
                     />
                  </>
               )}
               {operation && (
                  <>
                     <Text role="status">
                        {operation.state} ·{' '}
                        {Object.entries(operation.counts)
                           .map(([state, count]) => `${state}: ${count}`)
                           .join(' · ')}
                     </Text>
                     <Text>
                        {Object.entries(operation.changes)
                           .map(([key, next]) => {
                              const choices =
                                 key === 'statusId'
                                    ? statuses
                                    : key === 'assigneeId'
                                      ? members
                                      : key === 'projectId'
                                        ? projects
                                        : key === 'cycleId'
                                          ? cycles
                                          : key === 'milestoneId'
                                            ? milestoneRows
                                            : labels;
                              const display = Array.isArray(next)
                                 ? next
                                      .map(
                                         (id) =>
                                            (key === 'subProjectLabelIds'
                                               ? subProjectLabels
                                               : labels
                                            ).find((row) => row.id === id)?.name ??
                                            tx('Unavailable label')
                                      )
                                      .join(', ') || tx('No labels')
                                 : next === null
                                   ? tx('Clear value')
                                   : key === 'priority'
                                     ? String(next)
                                     : (choices.find((row) => row.id === next)?.name ??
                                       tx('Unavailable value'));
                              return `${fieldLabels[fields.indexOf(key)] ?? key}: ${display}`;
                           })
                           .join(' · ')}
                     </Text>
                     {!!operation.unavailableSelected && (
                        <Text>
                           {operation.unavailableSelected}{' '}
                           {tx('selected issues are unavailable and excluded.')}
                        </Text>
                     )}
                     <List hasDividers>
                        {operation.items.slice(0, visibleResults).map((row) => (
                           <ListItem
                              key={row.issue_id}
                              label={row.identifier}
                              description={
                                 row.stale
                                    ? tx('Changed since selection; will be skipped')
                                    : (row.error_code ?? row.state)
                              }
                           />
                        ))}
                     </List>
                     {operation.items.length > visibleResults && (
                        <Button
                           label={tx('Show more results ({value0} of {value1})', {
                              value0: visibleResults,
                              value1: operation.items.length,
                           })}
                           onClick={() => setVisibleResults((count) => count + 100)}
                        />
                     )}
                     <HStack gap={3} wrap="wrap">
                        {operation.state === 'PREVIEW' && (
                           <Button
                              label={tx('Apply previewed changes')}
                              isLoading={busy}
                              onClick={() => void act('execute')}
                           />
                        )}
                        {['PREVIEW', 'QUEUED', 'RUNNING'].includes(operation.state) && (
                           <Button
                              label={tx('Cancel operation')}
                              isDisabled={busy}
                              onClick={() => void act('cancel')}
                           />
                        )}
                        <Button
                           label={tx('Refresh result')}
                           isDisabled={busy}
                           onClick={() => void act('reload')}
                        />
                        {!running(operation.state) && (
                           <Button label={tx('New bulk change')} onClick={resetPreview} />
                        )}
                     </HStack>
                  </>
               )}
               {!!recent.length && (
                  <Selector
                     label={tx('Recent operations')}
                     value={operation?.id ?? ''}
                     options={recent.map((row) => ({
                        value: row.id,
                        label: `${row.state} · ${formatDate(row.createdAt)}`,
                     }))}
                     onChange={(id) => void act('reload', id)}
                     isDisabled={busy}
                  />
               )}
            </VStack>
         </Dialog>
      </>
   );
}
