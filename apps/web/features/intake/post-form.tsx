'use client';

import { Paperclip, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { fileSize } from '@/features/service-desk/ticket-files';
import { useMessages } from '@/features/shared/use-messages';
import { isEmbeddableImage } from '@/lib/attachments';
import { withBasePath } from '@/lib/base-path';
import { ApiRequestError } from '@/lib/http';
import { cn } from '@/lib/utils';
import {
   ACCEPT,
   altText,
   draftToSend,
   isAccepted,
   MAX_TEXT,
   pastedContent,
   restoredText,
   shrinkPicture,
   sizeProblem,
   type StagedFile,
} from './draft-files';
import { messages } from './messages.vi';

const DescriptionEditor = dynamic(
   () => import('@/features/issues/description-editor').then((module) => module.DescriptionEditor),
   { ssr: false }
);

type Saved = { department?: string; content?: string };

function readDraft(key: string): Saved {
   try {
      return JSON.parse(localStorage.getItem(key) ?? '{}') as Saved;
   } catch {
      return {};
   }
}

function saveDraft(key: string, draft?: Saved) {
   try {
      if (draft) localStorage.setItem(key, JSON.stringify(draft));
      else localStorage.removeItem(key);
   } catch {
      // A private window may refuse storage; the text is then only on screen.
      // VI: Cửa sổ riêng tư có thể chặn lưu trữ; khi đó chữ chỉ có trên màn hình.
   }
}

/** Server messages name a file first; the rest of the sentence is the same for every file. VI: Thông báo của server nêu tên tệp trước; phần còn lại giống nhau với mọi tệp. */
const FILE_REASON = /^(.+) ((?:cannot be sent|is empty|is over 10 MB)\..*)$/;

/**
 * One free text with its pictures and files, sent in a single request. The text is kept in this
 * browser until it is sent, and nothing on screen is cleared by a failure: a lost connection or an
 * ended session leaves the draft ready to send again, and the unchanged draft keeps its key, so the
 * server stores it once however often it arrives.
 * VI: Một bài chữ tự do cùng ảnh và tệp, gửi trong một request. Chữ được giữ trong trình duyệt tới
 * VI: khi gửi xong, và lỗi không xoá gì trên màn hình: mất mạng hay hết phiên vẫn còn nguyên bài để
 * VI: gửi lại, và bài không đổi thì giữ nguyên khoá, nên server chỉ lưu một lần dù nhận bao nhiêu lần.
 */
export function PostForm({
   draftKey,
   department: initialDepartment,
   label,
   onSend,
}: {
   draftKey: string;
   /** Given on a new request, which asks for the department. VI: Có khi gửi bài mới, lúc cần hỏi phòng ban. */
   department?: string;
   label: string;
   onSend: (form: FormData) => Promise<void>;
}) {
   const tx = useMessages(messages);
   const [department, setDepartment] = useState(initialDepartment ?? '');
   const [content, setContent] = useState('');
   const [attached, setAttached] = useState<StagedFile[]>([]);
   const [problem, setProblem] = useState<{ title: string; description?: string; signIn?: true }>();
   const [sending, setSending] = useState(false);
   const [dragging, setDragging] = useState(false);
   const pictures = useRef<StagedFile[]>([]);
   const picker = useRef<HTMLInputElement>(null);
   const attempt = useRef({ draft: '', key: '' });
   const asksDepartment = initialDepartment !== undefined;

   useEffect(() => {
      const saved = readDraft(draftKey);
      if (saved.content) setContent(restoredText(saved.content));
      if (saved.department) setDepartment(saved.department);
      const staged = pictures;
      return () => staged.current.forEach((item) => item.url && URL.revokeObjectURL(item.url));
   }, [draftKey]);

   const write = (next: Saved) => {
      const draft = { department, content, ...next };
      setDepartment(draft.department);
      setContent(draft.content);
      saveDraft(draftKey, draft.content || attached.length ? draft : undefined);
   };

   /** Keeps pictures for the text, puts other files in the list, and names what is refused. VI: Giữ ảnh cho phần chữ, đưa tệp khác vào danh sách, và nêu tên tệp bị từ chối. */
   const stage = (files: File[]) => {
      const refused = files.find((file) => !isAccepted(file));
      setProblem(
         refused && {
            title: tx(
               '{file} cannot be sent. Use PNG, JPEG, GIF, WebP, AVIF, PDF, DOCX, XLSX or TXT.',
               { file: refused.name }
            ),
         }
      );
      const taken = files.filter(isAccepted).map((file): StagedFile => {
         const isPicture = isEmbeddableImage(file.type);
         return {
            key: crypto.randomUUID(),
            file,
            url: isPicture ? URL.createObjectURL(file) : undefined,
         };
      });
      const shown = taken.filter((item) => item.url);
      pictures.current.push(...shown);
      setAttached((current) => [...current, ...taken.filter((item) => !item.url)]);
      return shown.map((item) => ({ url: item.url!, name: altText(item.file.name) }));
   };

   const add = (files: File[]) => {
      const added = stage(files).map((item) => `![${item.name}](${item.url})`);
      if (added.length)
         write({ content: [content.trimEnd(), ...added].filter(Boolean).join('\n\n') });
   };

   const reason = (caught: unknown): NonNullable<typeof problem> => {
      if (!(caught instanceof ApiRequestError))
         return {
            title: tx('Not sent'),
            description: tx(
               'Your text and pictures are still here. Check your connection and send again.'
            ),
         };
      if (caught.status === 401)
         return {
            title: tx('Your session has ended'),
            description: tx(
               'Your text and pictures are still here. Sign in on the new tab, come back and send again.'
            ),
            signIn: true,
         };
      const file = FILE_REASON.exec(caught.message);
      return {
         title: file
            ? tx(`{file} ${file[2]}` as keyof typeof messages, { file: file[1] })
            : tx(caught.message as keyof typeof messages),
      };
   };

   const submit = async () => {
      const draft = draftToSend(content, pictures.current, attached);
      if (draft.missing)
         return setProblem({
            title: tx('{count} pictures did not come with the paste', { count: draft.missing }),
            description: tx(
               'Take a screenshot and paste it in place of the red frame, or attach the original file. Delete the frame to send without the picture.'
            ),
         });
      if (asksDepartment && !department.trim())
         return setProblem({ title: tx('Enter your department, at most 120 characters.') });
      if (!draft.text && !draft.files.length)
         return setProblem({ title: tx('Write something or add a file.') });
      if (draft.text.length > MAX_TEXT)
         return setProblem({ title: tx('The text may be at most 20,000 characters.') });
      setSending(true);
      setProblem(undefined);
      try {
         for (const item of draft.files) item.file = await shrinkPicture(item.file);
         const size = sizeProblem(draft.files);
         if (size) return setProblem({ title: tx(size.key, size.values) });
         const same = JSON.stringify([department, draft.text, draft.files.map((item) => item.key)]);
         if (attempt.current.draft !== same)
            attempt.current = { draft: same, key: crypto.randomUUID() };
         const form = new FormData();
         form.append('department', department);
         form.append('content', draft.text);
         form.append('clientKey', attempt.current.key);
         for (const item of draft.files) {
            form.append('fileKeys', item.key);
            form.append('files', item.file, item.file.name);
         }
         await onSend(form);
         saveDraft(draftKey);
         setContent('');
         setAttached([]);
      } catch (caught) {
         setProblem(reason(caught));
      } finally {
         setSending(false);
      }
   };

   return (
      <VStack
         gap={4}
         className={cn(
            'min-w-0 rounded-lg',
            dragging && 'outline-2 outline-dashed outline-primary'
         )}
         onDragOver={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            setDragging(true);
         }}
         onDragLeave={() => setDragging(false)}
         onDropCapture={() => setDragging(false)}
         onDrop={(event) => {
            if (!event.dataTransfer.files.length) return;
            event.preventDefault();
            if (!sending) add(Array.from(event.dataTransfer.files));
         }}
      >
         {asksDepartment && (
            <TextInput
               label={tx('Department')}
               value={department}
               onChange={(value) => write({ department: value.slice(0, 120) })}
               isRequired
               isDisabled={sending}
            />
         )}
         <VStack gap={1} className="min-w-0">
            <Text type="label">{label}</Text>
            {asksDepartment && (
               <Text type="supporting">
                  {tx(
                     'Write freely: one post may hold several requests. Paste pictures where they belong in the text.'
                  )}{' '}
                  {tx('Do not send passwords, and cover private data in your pictures.')}
               </Text>
            )}
            <DescriptionEditor
               value={content}
               onChange={(value) => write({ content: value })}
               isDisabled={sending}
               onImages={stage}
               label={label}
               isPage
               onPasteContent={(data) => pastedContent(data, stage)}
            />
         </VStack>
         <VStack gap={2}>
            <input
               ref={picker}
               type="file"
               multiple
               accept={ACCEPT}
               className="sr-only"
               tabIndex={-1}
               aria-label={tx('Add files')}
               onChange={(event) => {
                  add(Array.from(event.target.files ?? []));
                  event.target.value = '';
               }}
            />
            <HStack gap={2} wrap="wrap" className="items-center">
               <Button
                  size="sm"
                  label={tx('Add files')}
                  icon={<Paperclip />}
                  isDisabled={sending}
                  onClick={() => picker.current?.click()}
               />
               <Text type="supporting" className="min-w-0 flex-1">
                  {tx(
                     'Pictures, PDF, DOCX, XLSX or TXT. Up to 10 MB each, 20 files and 45 MB in one post.'
                  )}
               </Text>
            </HStack>
            {attached.map((item) => (
               <HStack key={item.key} gap={2} className="min-w-0 items-center">
                  <Paperclip className="size-4 shrink-0 text-muted-foreground" />
                  <Text className="min-w-0 truncate">{item.file.name}</Text>
                  <Text type="supporting">{fileSize(item.file.size)}</Text>
                  <Button
                     size="sm"
                     variant="ghost"
                     isIconOnly
                     icon={<X />}
                     label={tx('Remove {file}', { file: item.file.name })}
                     isDisabled={sending}
                     onClick={() =>
                        setAttached((current) => current.filter((other) => other !== item))
                     }
                  />
               </HStack>
            ))}
         </VStack>
         {problem && (
            <Banner
               status="error"
               title={problem.title}
               description={problem.description}
               endContent={
                  problem.signIn && (
                     <Button
                        size="sm"
                        label={tx('Sign in on a new tab')}
                        href={withBasePath('/auth/login?next=/intake')}
                        target="_blank"
                     />
                  )
               }
            />
         )}
         <HStack justify="end">
            <Button
               variant="primary"
               label={tx('Send')}
               isLoading={sending}
               onClick={() => void submit()}
            />
         </HStack>
      </VStack>
   );
}
