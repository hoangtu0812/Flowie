'use client';

import { useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Copy, Download, Link2, Pencil, Reply, SquareCheckBig, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AttachmentImage } from '@/components/common/attachment-image';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { CommentMentions } from '@/features/issues/comment-mentions';
import { useAccountTime, useDayFormatter } from '@/features/shared/account-time';
import { downloadFile } from '@/features/shared/download-file';
import { useMessages } from '@/features/shared/use-messages';
import { attachmentPreviewUrl, isEmbeddableImage } from '@/lib/attachments';
import { withBasePath } from '@/lib/base-path';
import { outsideLink } from '@/lib/embed';
import { issueHref } from '@/lib/issue-route';
import { presentationFor } from '@/lib/status-presentations';
import { cn } from '@/lib/utils';
import { downloadChatFile, editMessage, toggleReaction } from './chat-api';
import { PersonAvatar } from './chat-avatar';
import { useChatStore, type Outgoing } from './chat-store';
import { clock, fileSize, oneLine } from './chat-text';
import type { ChatFile, ChatMember, ChatMessage, IssueCard, Quote } from './chat-types';
import { MessageText } from './message-text';
import { messages } from './messages.vi';

const LONG_PRESS_MS = 450;
const SHEET_EMOJI = ['👍', '❤️', '✅', '🎉', '👀', '🙏'];

export type MessageActions = {
   reply: (message: ChatMessage) => void;
   remove: (message: ChatMessage) => void;
   task: (message: ChatMessage) => void;
   jump: (messageId: string) => void;
};

async function copy(text: string, done: string, failed: string) {
   try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
   } catch {
      toast.error(failed);
   }
}

/** Frame of a message: avatar on the side of its author. VI: Khung của tin nhắn: avatar nằm về phía người gửi. */
function Row({
   own,
   narrow,
   avatar,
   meta,
   children,
   ...props
}: {
   own: boolean;
   narrow: boolean;
   avatar: ReactNode;
   meta: ReactNode;
   children: ReactNode;
   id?: string;
} & Record<`data-${string}`, unknown>) {
   return (
      <div
         {...props}
         className={cn(
            'flex items-start rounded-xl transition-colors duration-700 data-[flash=true]:bg-indigo-500/10',
            narrow ? 'mt-3 gap-2' : 'mt-3.5 gap-2.5',
            own && 'flex-row-reverse'
         )}
      >
         {avatar}
         <div
            className={cn(
               'flex min-w-0 flex-col gap-1',
               own ? 'items-end' : 'items-start',
               narrow ? 'max-w-[255px]' : 'max-w-[34rem]'
            )}
         >
            <div className="text-xs text-muted-foreground">{meta}</div>
            {children}
         </div>
      </div>
   );
}

// Radii are written out: the "Kỹ thuật" themes square every rounded-2xl, and a bubble keeps its shape.
// VI: Ghi bo góc bằng số: theme "Kỹ thuật" làm vuông mọi rounded-2xl, còn bong bóng phải giữ hình dạng.
const bubble = (own: boolean, narrow: boolean) =>
   cn(
      'w-fit max-w-full leading-normal',
      narrow ? 'px-3 py-2 text-sm' : 'px-3.5 py-2',
      own
         ? 'rounded-[16px] rounded-tr-[4px] bg-primary text-primary-foreground dark:bg-primary/20 dark:text-foreground'
         : 'rounded-[16px] rounded-tl-[4px] bg-muted'
   );

function QuoteBlock({ quote, onClick }: { quote: Quote; onClick?: () => void }) {
   const tx = useMessages(messages);
   return (
      <button
         type="button"
         disabled={!onClick}
         onClick={onClick}
         className="mb-1.5 block max-w-full rounded-xs border-l-3 border-indigo-300 px-2 py-0.5 text-left text-xs opacity-80"
      >
         <b className="block truncate font-semibold">{quote.authorName}</b>
         <span className="line-clamp-1">
            {quote.deleted
               ? tx('Message deleted.')
               : oneLine(quote.excerpt) || `📎 ${quote.filename ?? ''}`}
         </span>
      </button>
   );
}

export function Message({
   message,
   members,
   narrow,
   flash,
   actions,
}: {
   message: ChatMessage;
   members: ChatMember[];
   narrow: boolean;
   flash: boolean;
   actions: MessageActions;
}) {
   const tx = useMessages(messages);
   const { timezone } = useAccountTime();
   const { orgId } = useParams<{ orgId: string }>();
   const slug = useChatStore(
      (state) => state.threads[message.conversationId]?.conversation?.workspaceSlug
   );
   const readOnly = useChatStore(
      (state) => state.threads[message.conversationId]?.conversation?.readOnly
   );
   const me = useChatStore((state) => state.me);
   const setMessage = useChatStore((state) => state.setMessage);
   const [sheet, setSheet] = useState(false);
   const [editing, setEditing] = useState(false);
   const held = useRef(false);
   const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number }>(undefined);
   const own = message.author.id === me;
   const deleted = Boolean(message.deletedAt);
   const names = members
      .filter(({ id }) => message.mentionIds.includes(id))
      .map(({ name }) => name);

   const react = (emoji: string) =>
      toggleReaction(message.id, emoji).then(setMessage, (reason: Error) =>
         toast.error(reason.message)
      );
   const copyLink = () =>
      void copy(
         `${window.location.origin}${withBasePath(`/${slug ?? orgId}/chat/${message.conversationId}?message=${message.id}`)}`,
         tx('Link copied.'),
         tx('Could not copy.')
      );
   const release = () => clearTimeout(press.current?.timer);
   // Touch has no hover: holding a message opens its actions. VI: Cảm ứng không có hover: giữ tin nhắn để mở các thao tác.
   const hold = {
      onPointerDown: (event: React.PointerEvent) => {
         if (event.pointerType === 'mouse') return;
         held.current = false;
         const { clientX: x, clientY: y } = event;
         const timer = setTimeout(() => {
            held.current = true;
            setSheet(true);
         }, LONG_PRESS_MS);
         press.current = { x, y, timer };
      },
      onPointerMove: (event: React.PointerEvent) => {
         const start = press.current;
         if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) release();
      },
      onPointerUp: release,
      onPointerCancel: release,
      // Lifting the finger must not open the link or picture that was held. VI: Nhấc tay lên không được mở link hay ảnh vừa giữ.
      onClickCapture: (event: React.MouseEvent) => {
         if (!held.current) return;
         held.current = false;
         event.preventDefault();
         event.stopPropagation();
      },
      onContextMenu: (event: React.MouseEvent) => {
         if ((event.nativeEvent as PointerEvent).pointerType === 'touch') event.preventDefault();
      },
   };
   // The tools sit above the message, or at the top of the view when the message starts above it.
   // VI: Thanh thao tác nằm trên tin, hoặc ở mép trên vùng xem khi đầu tin đã cuộn khuất.
   const placeTools = ({ currentTarget }: React.SyntheticEvent<HTMLElement>) => {
      const view = currentTarget.closest('[data-testid=chat-stream]')?.getBoundingClientRect().top;
      const hidden = (view ?? 0) + 4 - currentTarget.getBoundingClientRect().top;
      currentTarget.style.setProperty('--tools', `max(-2.1rem, ${hidden}px)`);
   };
   const hasBubble = Boolean(message.content || message.replyTo);
   const reactions = message.reactions.length > 0 && (
      <div className="relative -mt-3.5 flex flex-wrap gap-1 px-2">
         {message.reactions.map(({ emoji, count, reacted, userIds }) => (
            <button
               key={emoji}
               type="button"
               aria-pressed={reacted}
               disabled={readOnly}
               title={members
                  .filter(({ id }) => userIds.includes(id))
                  .map(({ name }) => name)
                  .join(', ')}
               className={cn(
                  'inline-flex h-6 items-center gap-1 rounded-full border bg-container px-2 text-xs tabular-nums hover:bg-accent',
                  reacted && 'border-indigo-300 font-semibold'
               )}
               onClick={() => void react(emoji)}
            >
               <span>{emoji}</span> {count}
            </button>
         ))}
      </div>
   );
   const tool =
      'inline-flex h-[1.9rem] min-w-[1.9rem] items-center justify-center gap-1.5 rounded-lg px-1.5 text-[13px] hover:bg-accent';
   const icon = 'size-4 text-muted-foreground';

   return (
      <Row
         id={`message-${message.id}`}
         data-message={message.id}
         data-flash={flash}
         own={own}
         narrow={narrow}
         avatar={<PersonAvatar person={message.author} size={36} />}
         meta={
            <>
               {!own && (
                  <b className="mr-1.5 font-semibold text-foreground">{message.author.name}</b>
               )}
               {clock(message.createdAt, timezone)}
               {message.editedAt && !deleted && ` · ${tx('edited')}`}
            </>
         }
      >
         {deleted ? (
            <div className="rounded-[16px] rounded-tl-[4px] border border-dashed px-3.5 py-2 text-muted-foreground italic">
               {tx('Message deleted.')}
            </div>
         ) : editing ? (
            <EditForm message={message} members={members} onDone={() => setEditing(false)} />
         ) : (
            <div
               className={cn(
                  'group/message relative flex max-w-full flex-col gap-1.5 pointer-coarse:select-none [-webkit-touch-callout:none]',
                  own ? 'items-end' : 'items-start'
               )}
               {...hold}
               onMouseEnter={placeTools}
               onFocus={placeTools}
            >
               {hasBubble && (
                  <div className={bubble(own, narrow)}>
                     {message.replyTo && (
                        <QuoteBlock
                           quote={message.replyTo}
                           onClick={() => actions.jump(message.replyTo!.id)}
                        />
                     )}
                     <MessageText content={message.content} names={names} />
                  </div>
               )}
               {hasBubble && reactions}
               {message.attachments.map((file) => (
                  <FileCard key={file.id} file={file} narrow={narrow} />
               ))}
               {message.issues.map((issue) => (
                  <TaskCard
                     key={issue.accessible ? issue.id : issue.identifier}
                     issue={issue}
                     narrow={narrow}
                  />
               ))}
               {!hasBubble && reactions}
               <div
                  role="toolbar"
                  aria-label={tx('Message actions')}
                  className={cn(
                     'pointer-events-none absolute top-[var(--tools,-2.1rem)] z-5 flex gap-0.5 rounded-xl border bg-popover p-[3px] whitespace-nowrap text-popover-foreground opacity-0 shadow-lg transition-opacity group-focus-within/message:pointer-events-auto group-focus-within/message:opacity-100 group-hover/message:pointer-events-auto group-hover/message:opacity-100 pointer-coarse:hidden',
                     own ? 'right-2' : 'left-2'
                  )}
               >
                  {SHEET_EMOJI.slice(0, readOnly ? 0 : own ? 1 : 3).map((emoji) => (
                     <button
                        key={emoji}
                        type="button"
                        className={tool}
                        aria-label={tx('React with {emoji}', { emoji })}
                        onClick={() => void react(emoji)}
                     >
                        {emoji}
                     </button>
                  ))}
                  {!readOnly && (
                     <button
                        type="button"
                        className={tool}
                        title={tx('Reply')}
                        aria-label={tx('Reply')}
                        onClick={() => actions.reply(message)}
                     >
                        <Reply className={icon} />
                     </button>
                  )}
                  {own ? (
                     <>
                        {!readOnly && (
                           <button
                              type="button"
                              className={tool}
                              title={tx('Edit')}
                              aria-label={tx('Edit')}
                              onClick={() => setEditing(true)}
                           >
                              <Pencil className={icon} />
                           </button>
                        )}
                        <button
                           type="button"
                           className={tool}
                           title={tx('Delete')}
                           aria-label={tx('Delete')}
                           onClick={() => actions.remove(message)}
                        >
                           <Trash2 className={icon} />
                        </button>
                     </>
                  ) : (
                     <>
                        {!readOnly && (
                           <button
                              type="button"
                              className={tool}
                              onClick={() => actions.task(message)}
                           >
                              <SquareCheckBig className={icon} /> {tx('Create task')}
                           </button>
                        )}
                        <button
                           type="button"
                           className={tool}
                           title={tx('Copy link to message')}
                           aria-label={tx('Copy link to message')}
                           onClick={copyLink}
                        >
                           <Link2 className={icon} />
                        </button>
                     </>
                  )}
               </div>
            </div>
         )}
         <Sheet open={sheet} onOpenChange={setSheet}>
            <SheetContent
               side="bottom"
               aria-describedby={undefined}
               className="gap-0 rounded-t-3xl px-3.5 pt-2.5 pb-[calc(1.4rem+env(safe-area-inset-bottom))] [&>button:last-child]:hidden"
            >
               <SheetTitle className="sr-only">{tx('Message actions')}</SheetTitle>
               <span className="mx-auto mb-3 h-1 w-10 rounded-full bg-border" />
               <div
                  hidden={readOnly}
                  className="mb-2 flex justify-between rounded-full bg-muted px-3.5 py-1.5 text-[22px] [&[hidden]]:hidden"
               >
                  {SHEET_EMOJI.map((emoji) => (
                     <button
                        key={emoji}
                        type="button"
                        aria-label={tx('React with {emoji}', { emoji })}
                        onClick={() => {
                           setSheet(false);
                           void react(emoji);
                        }}
                     >
                        {emoji}
                     </button>
                  ))}
               </div>
               {[
                  ...(readOnly
                     ? []
                     : [
                          { label: tx('Reply'), Icon: Reply, run: () => actions.reply(message) },
                          {
                             label: tx('Create task'),
                             Icon: SquareCheckBig,
                             run: () => actions.task(message),
                          },
                       ]),
                  {
                     label: tx('Copy text'),
                     Icon: Copy,
                     run: () =>
                        void copy(message.content, tx('Text copied.'), tx('Could not copy.')),
                  },
                  { label: tx('Copy link to message'), Icon: Link2, run: copyLink },
                  ...(own
                     ? [
                          ...(readOnly
                             ? []
                             : [{ label: tx('Edit'), Icon: Pencil, run: () => setEditing(true) }]),
                          {
                             label: tx('Delete'),
                             Icon: Trash2,
                             run: () => actions.remove(message),
                          },
                       ]
                     : []),
               ].map(({ label, Icon, run }) => (
                  <button
                     key={label}
                     type="button"
                     className="flex h-[2.9rem] items-center gap-3 rounded-lg px-1.5 text-left text-[15px] active:bg-accent"
                     onClick={() => {
                        setSheet(false);
                        run();
                     }}
                  >
                     <Icon className="size-4" /> {label}
                  </button>
               ))}
            </SheetContent>
         </Sheet>
      </Row>
   );
}

function EditForm({
   message,
   members,
   onDone,
}: {
   message: ChatMessage;
   members: ChatMember[];
   onDone: () => void;
}) {
   const tx = useMessages(messages);
   const { workspaceId, setMessage } = useChatStore.getState();
   const [text, setText] = useState(message.content);
   const [mentionIds, setMentionIds] = useState(message.mentionIds);
   const [saving, setSaving] = useState(false);
   const save = async () => {
      if (saving || (!text.trim() && !message.attachments.length)) return;
      setSaving(true);
      try {
         setMessage(await editMessage(message.id, text.trim(), mentionIds));
         onDone();
      } catch (reason) {
         toast.error(
            reason instanceof Error ? reason.message : tx('Something went wrong. Try again.')
         );
         setSaving(false);
      }
   };
   return (
      <form
         className="w-[min(26rem,calc(100vw-7rem))] max-w-full space-y-2"
         onSubmit={(event) => {
            event.preventDefault();
            void save();
         }}
      >
         <CommentMentions
            above
            workspaceId={workspaceId ?? ''}
            loadMembers={async () => members.filter(({ active }) => active)}
            selected={mentionIds}
            onChange={setMentionIds}
            draft={text}
            onDraftChange={setText}
         >
            <Textarea
               autoFocus
               aria-label={tx('Edit message')}
               maxLength={10_000}
               value={text}
               onChange={(event) => setText(event.target.value)}
               onKeyDown={(event) => {
                  if (event.key === 'Escape') onDone();
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void save();
               }}
            />
         </CommentMentions>
         <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={onDone}>
               {tx('Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
               {tx('Save')}
            </Button>
         </div>
      </form>
   );
}

/** A message of this person that the server has not confirmed yet. VI: Tin của người này mà máy chủ chưa xác nhận. */
export function OutgoingMessage({
   item,
   members,
   narrow,
}: {
   item: Outgoing;
   members: ChatMember[];
   narrow: boolean;
}) {
   const tx = useMessages(messages);
   const online = useChatStore((state) => state.online);
   const { me, retry, discard } = useChatStore.getState();
   const own = members.find(({ id }) => id === me);
   const names = members.filter(({ id }) => item.mentionIds.includes(id)).map(({ name }) => name);
   return (
      <Row
         data-outgoing={item.clientKey}
         own
         narrow={narrow}
         avatar={own && <PersonAvatar person={own} size={36} />}
         meta={!item.error && (online ? tx('Sending…') : tx('Waiting to send'))}
      >
         <div className={cn(bubble(true, narrow), 'opacity-70')}>
            {item.replyTo && <QuoteBlock quote={quoteOf(item.replyTo)} />}
            <MessageText content={item.content} names={names} />
            {item.files.map((file) => (
               <span key={file.id} className="block text-xs">
                  📎 {file.filename}
               </span>
            ))}
         </div>
         {item.error && (
            <div role="alert" className="text-xs text-destructive">
               {tx('Not sent.')} {item.error}{' '}
               <button type="button" className="underline" onClick={() => retry(item.clientKey)}>
                  {tx('Retry')}
               </button>{' '}
               <button type="button" className="underline" onClick={() => discard(item.clientKey)}>
                  {tx('Delete')}
               </button>
            </div>
         )}
      </Row>
   );
}

export const quoteOf = (message: ChatMessage): Quote => ({
   id: message.id,
   seq: message.seq,
   authorId: message.author.id,
   authorName: message.author.name,
   excerpt: message.content.slice(0, 200),
   filename: message.attachments[0]?.filename ?? null,
   deleted: Boolean(message.deletedAt),
});

const CARD = 'max-w-full border bg-card text-card-foreground rounded-[14px]';

function TaskCard({ issue, narrow }: { issue: IssueCard; narrow: boolean }) {
   const tx = useMessages(messages);
   const day = useDayFormatter();
   const size = narrow ? 'w-[255px]' : 'w-88';
   if (!issue.accessible)
      return (
         <div className={cn(CARD, size, 'px-3.5 py-2.5 text-xs text-muted-foreground')}>
            {issue.identifier} · {tx('No access to this task')}
         </div>
      );
   const { icon: StatusIcon } = presentationFor(issue.status.name, issue.status.category);
   return (
      <Link
         href={issueHref(issue.workspaceSlug, issue.identifier)}
         {...outsideLink()}
         data-task-card={issue.identifier}
         className={cn(CARD, size, 'block px-3.5 py-2.5 text-left shadow-xs hover:shadow-sm')}
      >
         <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <StatusIcon /> {issue.identifier} · {issue.status.name}
         </span>
         <b className="mt-1 line-clamp-2 font-semibold">{issue.title}</b>
         <span className="mt-2 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            {issue.assignee ? (
               <>
                  <PersonAvatar person={issue.assignee} size={20} />
                  <span className="truncate">{issue.assignee.name}</span>
               </>
            ) : (
               tx('Unassigned')
            )}
            {issue.dueDate && (
               <span className="ml-auto shrink-0">
                  {tx('Due {date}', { date: day(issue.dueDate, true) })}
               </span>
            )}
         </span>
      </Link>
   );
}

const FILE_COLORS: [RegExp, string][] = [
   [/^(png|jpe?g|gif|webp|avif|svg|heic|pdf)$/, 'bg-red-100 text-red-700'],
   [/^(docx?|odt|txt|md|rtf)$/, 'bg-blue-100 text-blue-700'],
   [/^(xlsx?|csv|ods)$/, 'bg-green-100 text-green-700'],
   [/^(pptx?|odp)$/, 'bg-orange-100 text-orange-700'],
];

export function FileBadge({ filename }: { filename: string }) {
   const type = /\.([a-z0-9]+)$/i.exec(filename)?.[1].toLowerCase() ?? 'file';
   return (
      <span
         className={cn(
            'inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-[9.5px] font-bold uppercase',
            FILE_COLORS.find(([pattern]) => pattern.test(type))?.[1] ??
               'bg-muted text-muted-foreground'
         )}
      >
         {type.replace(/^(doc|xls|ppt)x$/, '$1').slice(0, 4)}
      </span>
   );
}

export function useDownload() {
   const tx = useMessages(messages);
   return (file: ChatFile) =>
      downloadChatFile(file).then(
         (content) => downloadFile(content, file.filename),
         () => toast.error(tx('Could not download the file.'))
      );
}

function FileCard({ file, narrow }: { file: ChatFile; narrow: boolean }) {
   const tx = useMessages(messages);
   const download = useDownload();
   const width = narrow ? 'w-[255px]' : 'w-72';
   if (isEmbeddableImage(file.mimeType))
      return (
         // The picture box has a fixed height, so the messages do not move when it loads.
         // VI: Khung ảnh có chiều cao cố định để các tin không xê dịch khi ảnh tải xong.
         <figure className={cn(CARD, width, 'overflow-hidden')}>
            <div className="flex h-40 items-center justify-center bg-muted/50 [&>button]:h-full [&>button]:w-full [&>button]:rounded-none">
               <AttachmentImage
                  src={attachmentPreviewUrl(file.id)}
                  alt={file.filename}
                  className="my-0 h-40 w-full rounded-none border-0 object-cover object-top"
               />
            </div>
            <figcaption className="truncate border-t px-3 py-2 text-[11.5px] text-muted-foreground">
               {file.filename} · {fileSize(file.size)}
            </figcaption>
         </figure>
      );
   return (
      <div className={cn(CARD, width, 'flex items-center gap-3 px-3 py-2.5')}>
         <FileBadge filename={file.filename} />
         <span className="min-w-0 flex-1">
            <b className="block truncate font-semibold">{file.filename}</b>
            <small className="text-[11.5px] text-muted-foreground">{fileSize(file.size)}</small>
         </span>
         <button
            type="button"
            title={tx('Download {name}', { name: file.filename })}
            aria-label={tx('Download {name}', { name: file.filename })}
            className="flex size-9 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => void download(file)}
         >
            <Download className="size-4" />
         </button>
      </div>
   );
}
