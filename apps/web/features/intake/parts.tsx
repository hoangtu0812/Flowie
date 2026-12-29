'use client';

import { Paperclip } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { MarkdownPreview } from '@/components/common/markdown/markdown-preview';
import { fileSize } from '@/features/service-desk/ticket-files';
import { useDateFormatter } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import { attachmentPreviewUrl } from '@/lib/attachments';
import type { IntakeFile, IntakeMessage, RequestStatus, Visibility } from './intake-api';
import { messages } from './messages.vi';

export const code = (number: number) => `YC-${number}`;
export const itemCode = (number: number) => `CV-${number}`;

export const STATUS = {
   pending: ['Waiting for triage', 'yellow'],
   reviewing: ['Under review', 'blue'],
   needs_info: ['More information needed', 'orange'],
   withdrawn: ['Withdrawn', 'gray'],
   accepted: ['Accepted', 'teal'],
   in_progress: ['In progress', 'blue'],
   done: ['Done', 'green'],
   duplicate: ['Already reported', 'purple'],
   invalid: ['Not a problem', 'gray'],
   already_done: ['Already available', 'green'],
   out_of_scope: ['Out of scope', 'gray'],
   declined: ['Will not be done', 'gray'],
   no_response: ['No answer received', 'gray'],
   closed: ['Closed', 'gray'],
} as const;

export function StatusToken({ status }: { status: RequestStatus }) {
   const tx = useMessages(messages);
   const [label, color] = STATUS[status];
   return <Token size="sm" label={tx(label)} color={color} />;
}

const VISIBILITY = {
   draft: ['Draft', 'yellow'],
   published: ['Published', 'green'],
   hidden: ['Hidden', 'gray'],
} as const;

export function VisibilityToken({ visibility }: { visibility: Visibility }) {
   const tx = useMessages(messages);
   const [label, color] = VISIBILITY[visibility];
   return <Token size="sm" label={tx(label)} color={color} />;
}

/** Loads on mount and when `load` changes; an answer of an earlier call is dropped. VI: Tải khi mở và khi `load` đổi; kết quả của lần gọi cũ bị bỏ. */
export function useRemote<T>(load: () => Promise<T>) {
   const [state, setState] = useState<{ data?: T; error?: Error }>({});
   const [version, setVersion] = useState(0);
   useEffect(() => {
      let current = true;
      load().then(
         (data) => current && setState({ data }),
         (error: Error) => current && setState((before) => ({ ...before, error }))
      );
      return () => {
         current = false;
      };
   }, [load, version]);
   const reload = useCallback(() => setVersion((value) => value + 1), []);
   const setData = useCallback((data: T) => setState({ data }), []);
   return { ...state, reload, setData };
}

const EVENTS = {
   needs_reason: 'the issue was canceled; write the reason for the sender',
   proposed: 'suggested closing this request',
   withdrawn: 'withdrew this request',
   reopened: 'reopened this request',
   edited: 'edited this request',
   taken: 'started to look at this request',
   triaged: 'decided what happens with this request',
   closed: 'closed this request',
} as const;

/** Every page shown is read again together, so a new row never repeats one. VI: Mọi trang đang hiện được đọc lại cùng nhau, nên dòng mới không làm lặp dòng. */
export function usePages<T extends { id: string }>(
   list: (filter: Record<string, string>) => Promise<{ data: T[]; meta?: { total: number } }>,
   filter: Record<string, string>,
   version: number
) {
   const [pages, setPages] = useState(1);
   const query = JSON.stringify(filter);
   const load = useCallback(async () => {
      void version;
      const all = await Promise.all(
         Array.from({ length: pages }, (_, index) =>
            list({ ...JSON.parse(query), page: String(index + 1) })
         )
      );
      const rows = new Map<string, T>();
      for (const row of all.flatMap((page) => page.data)) rows.set(row.id, row);
      return { rows: [...rows.values()], total: all[0].meta?.total ?? 0 };
   }, [list, query, pages, version]);
   const { data, error, reload } = useRemote(load);
   return {
      rows: data?.rows,
      total: data?.total ?? 0,
      error,
      reload,
      more: () => setPages((value) => value + 1),
   };
}

export function Files({ files }: { files: IntakeFile[] }) {
   if (!files.length) return null;
   return (
      <VStack gap={1}>
         {files.map((file) => (
            <HStack key={file.id} gap={2} className="min-w-0 items-center">
               <Paperclip className="size-4 shrink-0 text-muted-foreground" />
               <Link
                  href={attachmentPreviewUrl(file.id).replace(/\/preview$/, '/download')}
                  className="truncate"
               >
                  {file.filename}
               </Link>
               <Text type="supporting">{fileSize(file.size)}</Text>
            </HStack>
         ))}
      </VStack>
   );
}

/** The sender, or both people when it was sent for somebody. VI: Người gửi, hoặc cả hai khi bài được gửi hộ. */
export function useSenders() {
   const tx = useMessages(messages);
   return (sender: string, onBehalfOf?: string | null) =>
      onBehalfOf ? tx('{sender} for {person}', { sender, person: onBehalfOf }) : sender;
}

/** Text of a post with the files its text does not show. VI: Chữ của bài kèm các tệp chưa hiện trong chữ. */
export function Post({ content, files }: { content: string; files: IntakeFile[] }) {
   return (
      <VStack gap={3} className="min-w-0">
         {content && <MarkdownPreview content={content} appearance="issue" attachmentsOnly />}
         <Files files={files.filter((file) => !content.includes(`/attachments/${file.id}/`))} />
      </VStack>
   );
}

/**
 * A request and what was written on it since, the same for its sender and the team.
 * `submitter` is the sender's name, which only the team is given.
 * VI: Một yêu cầu và những gì được viết thêm sau đó, giống nhau cho người gửi và team. `submitter` là
 * VI: tên người gửi, chỉ team được biết.
 */
export function Conversation({
   content,
   files,
   thread,
   submitter,
   editor,
}: {
   /** Takes the place of the text while it is being changed. VI: Thay chỗ phần chữ trong lúc đang sửa. */
   editor?: ReactNode;
   content: string;
   files: IntakeFile[];
   thread: IntakeMessage[];
   submitter?: string;
}) {
   const tx = useMessages(messages);
   const formatDate = useDateFormatter();
   const author = (message: IntakeMessage) =>
      submitter
         ? // A message without an author comes from Flowie itself. VI: Tin không có tác giả là của chính Flowie.
           `${message.author ?? 'Flowie'}${message.viaMcp ? ' (AI)' : ''}`
         : // Only the other person of a request sent for somebody has a name here. VI: Ở đây chỉ người còn lại của bài gửi hộ mới có tên.
           (message.author ?? tx(message.mine ? 'You' : 'The team'));
   return (
      <VStack gap={4} data-image-gallery className="min-w-0">
         {editor || (
            <Card>
               <Post content={content} files={files} />
            </Card>
         )}
         {thread.length > 0 && <Heading level={3}>{tx('Conversation')}</Heading>}
         {thread.map((message) =>
            message.kind === 'event' ? (
               <Text key={message.id} type="supporting">
                  {author(message)} {tx(EVENTS[message.event as keyof typeof EVENTS])}
                  {' · '}
                  {formatDate(message.createdAt)}
               </Text>
            ) : (
               <Card key={message.id} variant={message.mine ? 'muted' : 'default'}>
                  <VStack gap={2}>
                     <HStack gap={2} wrap="wrap" className="items-center">
                        <Text type="supporting">
                           {author(message)} · {formatDate(message.createdAt)}
                        </Text>
                        {message.kind === 'question' && (
                           <Token size="sm" color="orange" label={tx('Question')} />
                        )}
                        {message.outcome && <StatusToken status={message.outcome} />}
                     </HStack>
                     {message.part && <Text type="label">{message.part}</Text>}
                     {message.item && (
                        <Text>
                           {tx('Someone reported this before. It is followed as {code}.', {
                              code: itemCode(message.item),
                           })}
                        </Text>
                     )}
                     <Post content={message.content} files={message.files} />
                  </VStack>
               </Card>
            )
         )}
      </VStack>
   );
}
