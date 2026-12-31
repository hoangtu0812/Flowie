'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import {
   ArrowUp,
   AtSign,
   Image as ImageIcon,
   Paperclip,
   Plus,
   Smile,
   SquareCheckBig,
   X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CommentMentions } from '@/features/issues/comment-mentions';
import { useIssueHits } from '@/features/search/use-issue-hits';
import { useMessages } from '@/features/shared/use-messages';
import { deleteAttachment, imagesFromClipboard } from '@/lib/attachments';
import { cn } from '@/lib/utils';
import { sendTyping, uploadFile } from './chat-api';
import { EMPTY_DRAFT, useChatStore } from './chat-store';
import { conversationTitle, oneLine } from './chat-text';
import type { Conversation } from './chat-types';
import { messages } from './messages.vi';

const MAX_FILES = 10;
/** People see "typing" for 5 seconds, so repeating every 3 keeps it on. VI: Người khác thấy "đang nhập" trong 5 giây, nên lặp lại mỗi 3 giây là đủ giữ. */
const TYPING_EVERY_MS = 3_000;
const EMOJI = [
   '😀 😄 😂 🙂 😉 😍 😘 😎 🤔 😅 😢 😭 😡 😱 🥳 😴',
   '👍 👎 👌 👏 🙌 🙏 💪 🤝 👋 ✌️ 👀 🫡',
   '❤️ 🧡 💚 💙 🎉 🔥 ⭐ ✅ ❌ ⚠️ ❓ ❗ 💡 📌 📎 📅 ⏰ ☕ 🍻 🎂 🚀',
].flatMap((row) => row.split(' '));

export function Composer({
   conversation,
   narrow,
   onSent,
}: {
   conversation: Conversation;
   narrow: boolean;
   onSent: () => void;
}) {
   const tx = useMessages(messages);
   const { id } = conversation;
   const { me, workspaceId, setDraft, send } = useChatStore.getState();
   const draft = useChatStore((state) => state.drafts[id]) ?? EMPTY_DRAFT;
   const field = useRef<HTMLTextAreaElement>(null);
   const photos = useRef<HTMLInputElement>(null);
   const files = useRef<HTMLInputElement>(null);
   const typedAt = useRef(0);
   const [linking, setLinking] = useState(false);
   const uploading = draft.files.some(({ uploaded }) => !uploaded);
   const ready = !uploading && Boolean(draft.text.trim() || draft.files.length);

   const setText = (text: string) => {
      setDraft(id, (current) => ({ ...current, text }));
      if (!text.trim() || Date.now() - typedAt.current < TYPING_EVERY_MS) return;
      typedAt.current = Date.now();
      sendTyping(id).catch(() => undefined);
   };
   // Grows with the text up to eight lines. VI: Cao dần theo nội dung, tối đa tám dòng.
   useLayoutEffect(() => {
      const element = field.current;
      if (!element) return;
      element.style.height = 'auto';
      element.style.height = `${Math.min(element.scrollHeight, 168)}px`;
   }, [draft.text, narrow]);
   const { replyTo } = draft;
   useLayoutEffect(() => {
      if (replyTo) field.current?.focus();
   }, [replyTo]);

   /** Adds text at the caret. VI: Thêm chữ tại vị trí con trỏ. */
   const insert = (text: string) => {
      const element = field.current;
      const start = element?.selectionStart ?? draft.text.length;
      const end = element?.selectionEnd ?? start;
      setText(`${draft.text.slice(0, start)}${text}${draft.text.slice(end)}`);
      requestAnimationFrame(() => {
         element?.focus();
         element?.setSelectionRange(start + text.length, start + text.length);
      });
   };
   const spaced = (text: string) => (draft.text && !/\s$/.test(draft.text) ? ` ${text}` : text);

   const attach = (chosen: File[]) => {
      const room = MAX_FILES - draft.files.length;
      if (chosen.length > room) toast.error(tx('A message can carry up to 10 files.'));
      for (const file of chosen.slice(0, room)) {
         const key = crypto.randomUUID();
         setDraft(id, (current) => ({
            ...current,
            files: [...current.files, { key, name: file.name }],
         }));
         uploadFile(id, file).then(
            (uploaded) =>
               setDraft(id, (current) => ({
                  ...current,
                  files: current.files.map((item) =>
                     item.key === key ? { ...item, uploaded } : item
                  ),
               })),
            (reason: Error) => {
               toast.error(`${file.name}: ${reason.message}`);
               setDraft(id, (current) => ({
                  ...current,
                  files: current.files.filter((item) => item.key !== key),
               }));
            }
         );
      }
   };
   const submit = () => {
      if (!ready) return;
      send({
         clientKey: crypto.randomUUID(),
         conversationId: id,
         content: draft.text.trim(),
         mentionIds: draft.mentionIds,
         replyTo,
         files: draft.files.flatMap(({ uploaded }) => uploaded ?? []),
      });
      setDraft(id, () => EMPTY_DRAFT);
      typedAt.current = 0;
      onSent();
      field.current?.focus();
   };

   const tool =
      'flex shrink-0 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-accent hover:text-foreground';
   const toolSize = 'size-8';
   const emoji = (
      <Popover>
         <PopoverTrigger
            type="button"
            title={tx('Emoji')}
            aria-label={tx('Emoji')}
            className={cn(tool, toolSize)}
         >
            <Smile className="size-4" />
         </PopoverTrigger>
         <PopoverContent
            side="top"
            align={narrow ? 'end' : 'start'}
            className="grid w-72 grid-cols-8 gap-0.5 p-2"
         >
            {EMOJI.map((character) => (
               <button
                  key={character}
                  type="button"
                  aria-label={character}
                  className="flex h-8 items-center justify-center rounded-md text-lg hover:bg-accent"
                  onClick={() => insert(character)}
               >
                  {character}
               </button>
            ))}
         </PopoverContent>
      </Popover>
   );
   const sendButton = (
      <button
         type="submit"
         aria-label={tx('Send')}
         title={tx('Send')}
         disabled={!ready}
         className={cn(
            'ml-auto flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-50',
            narrow ? 'size-8' : 'size-9'
         )}
      >
         <ArrowUp className="size-4" />
      </button>
   );
   const input = (
      <CommentMentions
         above
         workspaceId={workspaceId ?? ''}
         loadMembers={async () =>
            conversation.members.filter((member) => member.active && member.id !== me)
         }
         selected={draft.mentionIds}
         onChange={(mentionIds) => setDraft(id, (current) => ({ ...current, mentionIds }))}
         draft={draft.text}
         onDraftChange={(text) => {
            setText(text);
            field.current?.focus();
         }}
      >
         <textarea
            ref={field}
            rows={1}
            maxLength={10_000}
            value={draft.text}
            placeholder={
               narrow
                  ? tx('Message')
                  : tx('Message {name}', { name: conversationTitle(conversation, me) })
            }
            aria-label={tx('Message {name}', { name: conversationTitle(conversation, me) })}
            className={cn(
               'block w-full resize-none bg-transparent px-1.5 py-1 outline-none placeholder:text-muted-foreground',
               narrow ? 'text-base leading-6' : 'min-h-[2.4rem] leading-normal'
            )}
            onChange={(event) => setText(event.target.value)}
            onPaste={(event) => {
               const pasted = imagesFromClipboard(event.clipboardData);
               if (!pasted.length) return;
               event.preventDefault();
               attach(pasted);
            }}
            onKeyDown={(event) => {
               // While an input method composes (Telex), Enter belongs to it; keyCode 229 is how Safari says so.
               // VI: Khi bộ gõ đang ghép chữ (Telex), Enter là của bộ gõ; Safari báo điều đó bằng keyCode 229.
               if (event.nativeEvent.isComposing || event.keyCode === 229) return;
               if (event.key !== 'Enter' || event.shiftKey) return;
               // A touch keyboard has no Shift+Enter: Enter makes a line and the button sends.
               // VI: Bàn phím cảm ứng không có Shift+Enter: Enter xuống dòng, nút gửi để gửi.
               if (window.matchMedia('(pointer: coarse)').matches) return;
               event.preventDefault();
               submit();
            }}
         />
      </CommentMentions>
   );

   return (
      <form
         className={cn(
            'mx-auto w-full max-w-4xl shrink-0',
            narrow ? 'px-2.5 pt-2 pb-[calc(0.6rem+env(safe-area-inset-bottom))]' : 'px-6 pb-3'
         )}
         onSubmit={(event) => {
            event.preventDefault();
            submit();
         }}
      >
         {(
            [
               [photos, 'image/png,image/jpeg,image/gif,image/webp,image/avif'],
               [files, undefined],
            ] as const
         ).map(([ref, accept]) => (
            <input
               key={accept ?? 'any'}
               ref={ref}
               type="file"
               multiple
               hidden
               accept={accept}
               data-testid={accept ? 'chat-photo' : 'chat-file'}
               onChange={(event) => {
                  attach(Array.from(event.target.files ?? []));
                  event.target.value = '';
               }}
            />
         ))}
         <div
            className={cn(
               'relative border bg-card shadow-sm focus-within:border-indigo-300 focus-within:ring-3 focus-within:ring-indigo-500/10 dark:focus-within:border-primary/50 dark:focus-within:ring-primary/15',
               narrow ? 'rounded-[1.4rem] px-1.5 py-1' : 'rounded-[18px] px-2.5 pt-2 pb-1.5'
            )}
         >
            {replyTo && (
               <div className="mb-1.5 flex items-center gap-2 border-l-3 border-indigo-300 pl-2 text-xs">
                  <span className="min-w-0 flex-1">
                     <b className="block truncate font-semibold">
                        {tx('Replying to {name}', { name: replyTo.author.name })}
                     </b>
                     <span className="block truncate text-muted-foreground">
                        {oneLine(replyTo.content) || `📎 ${replyTo.attachments[0]?.filename ?? ''}`}
                     </span>
                  </span>
                  <button
                     type="button"
                     aria-label={tx('Cancel reply')}
                     className={cn(tool, 'size-7')}
                     onClick={() => setDraft(id, (current) => ({ ...current, replyTo: undefined }))}
                  >
                     <X className="size-3.5" />
                  </button>
               </div>
            )}
            {draft.files.length > 0 && (
               <ul className="mb-1.5 flex flex-wrap gap-1.5">
                  {draft.files.map((file) => (
                     <li
                        key={file.key}
                        className="flex max-w-56 items-center gap-1.5 rounded-lg border bg-muted/50 py-1 pr-1 pl-2 text-xs"
                     >
                        <span className={cn('truncate', !file.uploaded && 'opacity-60')}>
                           {file.uploaded ? file.name : `${tx('Uploading…')} ${file.name}`}
                        </span>
                        <button
                           type="button"
                           aria-label={tx('Remove {name}', { name: file.name })}
                           className={cn(tool, 'size-5')}
                           onClick={() => {
                              setDraft(id, (current) => ({
                                 ...current,
                                 files: current.files.filter(({ key }) => key !== file.key),
                              }));
                              if (file.uploaded)
                                 deleteAttachment(file.uploaded.id).catch(() => undefined);
                           }}
                        >
                           <X className="size-3" />
                        </button>
                     </li>
                  ))}
               </ul>
            )}
            {linking && (
               <TaskPicker
                  onClose={() => setLinking(false)}
                  onPick={(identifier) => {
                     setLinking(false);
                     insert(spaced(`${identifier} `));
                  }}
               />
            )}
            {narrow ? (
               <div className="flex items-end gap-0.5">
                  <DropdownMenu>
                     <DropdownMenuTrigger
                        aria-label={tx('Add')}
                        className={cn(tool, toolSize, 'rounded-full')}
                     >
                        <Plus className="size-4" />
                     </DropdownMenuTrigger>
                     <DropdownMenuContent side="top" align="start">
                        <DropdownMenuItem onSelect={() => photos.current?.click()}>
                           <ImageIcon /> {tx('Add a photo')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => files.current?.click()}>
                           <Paperclip /> {tx('Attach a file')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setLinking(true)}>
                           <SquareCheckBig /> {tx('Link a task')}
                        </DropdownMenuItem>
                     </DropdownMenuContent>
                  </DropdownMenu>
                  <div className="min-w-0 flex-1">{input}</div>
                  {emoji}
                  {sendButton}
               </div>
            ) : (
               <>
                  {input}
                  <div className="mt-1 flex items-center gap-0.5">
                     {[
                        {
                           label: tx('Attach a file'),
                           Icon: Paperclip,
                           run: () => files.current?.click(),
                        },
                        {
                           label: tx('Add a photo'),
                           Icon: ImageIcon,
                           run: () => photos.current?.click(),
                        },
                     ].map(({ label, Icon, run }) => (
                        <button
                           key={label}
                           type="button"
                           title={label}
                           aria-label={label}
                           className={cn(tool, toolSize)}
                           onClick={run}
                        >
                           <Icon className="size-4" />
                        </button>
                     ))}
                     {emoji}
                     <button
                        type="button"
                        title={tx('Mention someone')}
                        aria-label={tx('Mention someone')}
                        className={cn(tool, toolSize)}
                        onClick={() => {
                           // The suggestions follow an `@` at the end of the text. VI: Gợi ý hiện theo dấu `@` ở cuối nội dung.
                           setText(`${draft.text}${spaced('@')}`);
                           field.current?.focus();
                        }}
                     >
                        <AtSign className="size-4" />
                     </button>
                     <button
                        type="button"
                        title={tx('Link a task')}
                        aria-label={tx('Link a task')}
                        aria-expanded={linking}
                        className={cn(tool, toolSize)}
                        onClick={() => setLinking((open) => !open)}
                     >
                        <SquareCheckBig className="size-4" />
                     </button>
                     {sendButton}
                  </div>
               </>
            )}
         </div>
      </form>
   );
}

/** Finds a task and puts its code in the message; the server turns the code into a card. VI: Tìm task và đưa mã vào tin nhắn; máy chủ đổi mã thành thẻ. */
function TaskPicker({
   onPick,
   onClose,
}: {
   onPick: (identifier: string) => void;
   onClose: () => void;
}) {
   const tx = useMessages(messages);
   const [query, setQuery] = useState('');
   const { hits, searching, failed } = useIssueHits(query, 6);
   const unique = [...new Map(hits.map((hit) => [hit.id, hit])).values()];
   return (
      <div className="absolute inset-x-0 bottom-full z-20 mb-2 max-w-md rounded-xl border bg-popover p-2 text-popover-foreground shadow-md">
         <div className="flex items-center gap-1">
            <Input
               autoFocus
               value={query}
               placeholder={tx('Search tasks by code or title')}
               aria-label={tx('Search tasks by code or title')}
               onChange={(event) => setQuery(event.target.value)}
               onKeyDown={(event) => {
                  if (event.key === 'Escape') onClose();
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  if (unique[0]) onPick(unique[0].identifier);
               }}
            />
            <button
               type="button"
               aria-label={tx('Close')}
               className="flex size-9 items-center justify-center text-muted-foreground"
               onClick={onClose}
            >
               <X className="size-4" />
            </button>
         </div>
         {unique.map((hit) => (
            <button
               key={hit.id}
               type="button"
               className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent"
               onClick={() => onPick(hit.identifier)}
            >
               <span className="shrink-0 text-xs text-muted-foreground">{hit.identifier}</span>
               <span className="truncate">{hit.title}</span>
            </button>
         ))}
         {query.trim() && !unique.length && (
            <p className="px-2 py-2 text-xs text-muted-foreground">
               {searching
                  ? tx('Searching…')
                  : failed
                    ? tx('Search failed. Try again.')
                    : tx('Nothing found.')}
            </p>
         )}
      </div>
   );
}
