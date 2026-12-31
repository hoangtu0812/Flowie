'use client';

import { History } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { useDateFormatter } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import { storedDraft } from './draft-files';
import type { IntakeFile, Revision } from './intake-api';
import { messages } from './messages.vi';
import { Post, useRemote } from './parts';
import { PostForm } from './post-form';
import { textDiff } from './text-diff';

/** Asks before the page is left while `isEdited` holds. VI: Hỏi trước khi rời trang chừng nào `isEdited` còn đúng. */
export function useLeaveWarning() {
   const isEdited = useRef(false);
   useEffect(() => {
      const warn = (event: BeforeUnloadEvent) => isEdited.current && event.preventDefault();
      window.addEventListener('beforeunload', warn);
      return () => window.removeEventListener('beforeunload', warn);
   }, []);
   return isEdited;
}

/**
 * The form that changes a sent request. It keeps the version it opened with, so a save made over
 * somebody else's change is refused instead of undoing it.
 * VI: Form sửa yêu cầu đã gửi. Form giữ số bản lúc mở, nên lần lưu đè lên thay đổi của người khác bị
 * VI: từ chối thay vì xoá mất thay đổi đó.
 */
export function EditRequest({
   request,
   onSave,
   onClose,
}: {
   request: { content: string; department: string | null; files: IntakeFile[]; revision: number };
   onSave: (form: FormData) => Promise<void>;
   onClose: () => void;
}) {
   const tx = useMessages(messages);
   const [opened] = useState(request);
   const isEdited = useLeaveWarning();
   const { data, error, reload } = useRemote(
      useCallback(() => storedDraft(opened.content, opened.files), [opened])
   );
   if (!data)
      return error ? <QueryState message={error.message} onRetry={reload} /> : <LoadingState />;
   return (
      <Card>
         <VStack gap={2} className="min-w-0">
            <PostForm
               stored={data}
               department={opened.department ?? ''}
               label={tx('Your request')}
               sendLabel={tx('Save')}
               onEdit={() => {
                  isEdited.current = true;
               }}
               onSend={async (form) => {
                  form.append('revision', String(opened.revision));
                  await onSave(form);
                  onClose();
               }}
            />
            <HStack justify="end">
               <Button size="sm" variant="ghost" label={tx('Cancel')} onClick={onClose} />
            </HStack>
         </VStack>
      </Card>
   );
}

/** "Edited", which opens every version of a request. VI: Nhãn "Đã chỉnh sửa", mở mọi bản của một yêu cầu. */
export function EditedButton({ load }: { load: () => Promise<Revision[]> }) {
   const tx = useMessages(messages);
   const [isOpen, setOpen] = useState(false);
   return (
      <>
         <Button
            size="sm"
            variant="ghost"
            label={tx('Edited')}
            icon={<History />}
            onClick={() => setOpen(true)}
         />
         {isOpen && (
            <Dialog isOpen onOpenChange={setOpen} width={760} maxHeight="90dvh">
               <DialogHeader title={tx('Edit history')} onOpenChange={setOpen} />
               <Versions load={load} />
            </Dialog>
         )}
      </>
   );
}

function Versions({ load }: { load: () => Promise<Revision[]> }) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   // The versions as they were when the history was opened. VI: Các bản tại thời điểm mở lịch sử.
   const [loadOnce] = useState(() => load);
   const { data, error, reload } = useRemote(loadOnce);
   if (!data)
      return error ? <QueryState message={error.message} onRetry={reload} /> : <LoadingState />;
   return (
      <VStack gap={3} data-image-gallery className="min-w-0 p-4">
         {data.map((version, index) => {
            const author =
               version.author ??
               tx(version.byTeam ? 'The team' : version.mine ? 'You' : 'The sender');
            const before = data[index + 1];
            return (
               <Card key={version.number}>
                  <VStack gap={2} className="min-w-0">
                     <Text type="label">
                        {before
                           ? tx('Version {number}', { number: version.number })
                           : tx('Original')}
                     </Text>
                     <Text type="supporting">
                        {author} · {formatDate(version.createdAt)}
                     </Text>
                     {before && <Changes before={before} after={version} />}
                     <Whole version={version} isOpen={!before} />
                  </VStack>
               </Card>
            );
         })}
      </VStack>
   );
}

function Whole({ version, isOpen: startsOpen }: { version: Revision; isOpen: boolean }) {
   const tx = useMessages(messages);
   const [isOpen, setOpen] = useState(startsOpen);
   if (!isOpen)
      return (
         <HStack>
            <Button
               size="sm"
               variant="ghost"
               label={tx('Show this whole version')}
               onClick={() => setOpen(true)}
            />
         </HStack>
      );
   return (
      <VStack gap={2} className="min-w-0">
         {version.department && (
            <Text type="supporting">
               {tx('Department')}: {version.department}
            </Text>
         )}
         <Post content={version.content} files={version.files} />
      </VStack>
   );
}

/** A picture reads as its name; the version itself shows it. VI: Ảnh hiện bằng tên; bản đầy đủ mới hiện ảnh. */
const readable = (text: string) => text.replace(/!\[([^\]]*)\]\([^)\s]*\)/g, '[$1]');

function Changes({ before, after }: { before: Revision; after: Revision }) {
   const tx = useMessages(messages);
   const names = (from: Revision, without: Revision) =>
      from.files
         .filter((file) => !without.files.some((other) => other.id === file.id))
         .map((file) => file.filename)
         .join(', ');
   const added = names(after, before);
   const removed = names(before, after);
   return (
      <VStack gap={1} className="min-w-0">
         {before.department !== after.department && (
            <Text>
               {tx('Department')}: <Removed>{before.department}</Removed>{' '}
               <Added>{after.department}</Added>
            </Text>
         )}
         {removed && (
            <Text className="break-words">
               {tx('Files removed')}: <Removed>{removed}</Removed>
            </Text>
         )}
         {added && (
            <Text className="break-words">
               {tx('Files added')}: <Added>{added}</Added>
            </Text>
         )}
         {before.content !== after.content && (
            <Text className="whitespace-pre-wrap break-words">
               {textDiff(before.content, after.content).map((change, index) => {
                  const text = readable(change.text);
                  if (change.kind === 'added') return <Added key={index}>{text}</Added>;
                  if (change.kind === 'removed') return <Removed key={index}>{text}</Removed>;
                  return <span key={index}>{text}</span>;
               })}
            </Text>
         )}
      </VStack>
   );
}

const Added = ({ children }: { children: string | null }) =>
   children && <ins className="rounded-sm bg-green-500/20 no-underline">{children}</ins>;
const Removed = ({ children }: { children: string | null }) =>
   children && <del className="rounded-sm bg-red-500/20">{children}</del>;
