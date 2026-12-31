'use client';

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { generateJSON } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import { Bold, Italic, List, ListOrdered, Link, LockKeyhole, SquareAsterisk } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownPreview } from '@/components/common/markdown/markdown-preview';
import { imagesFromClipboard, insertAtCursor } from '@/lib/attachments';
import { useMessages } from '@/features/shared/use-messages';
import { cn } from '@/lib/utils';
import { descriptionDocument, safeDescriptionLink } from './description-markdown';
import { descriptionExtensions, insertSecret } from './description-schema';
import { SecretBlockContext, type SecretBlockState } from './secret-block-context';
import { SecretNodeView } from './secret-block';

const modeKey = 'flowie.issue-description-mode';
const messages = {
   'Issue description': 'Mô tả công việc',
   'Add description...': 'Thêm mô tả...',
   'Rich Text': 'Trực quan',
   'Markdown': 'Markdown',
   'Preview': 'Xem trước',
   'Edit Markdown': 'Sửa Markdown',
   'Bold': 'In đậm',
   'Italic': 'In nghiêng',
   'Bullet list': 'Danh sách gạch đầu dòng',
   'Numbered list': 'Danh sách đánh số',
   'Insert link': 'Chèn liên kết',
   'Insert secret text': 'Chèn chữ bí mật trong dòng',
   'Insert secret block': 'Chèn khối bí mật',
   'Link URL': 'URL liên kết',
   'Apply link': 'Áp dụng liên kết',
   'Remove link': 'Gỡ liên kết',
   'Cancel': 'Hủy',
   'Use an https, http, mailto or relative link.':
      'Dùng liên kết https, http, mailto hoặc đường dẫn tương đối.',
   'Some blocks keep their original source. Edit them in Markdown.':
      'Một số khối giữ nguyên nguồn gốc. Hãy sửa chúng trong Markdown.',
} as const;

type StagedImage = { url: string; name: string };
export type InsertImages = (images: StagedImage[]) => void;

// New descriptions are composed by the signed-in author, so their secret blocks stay editable.
// VI: Mô tả mới do tác giả đã đăng nhập soạn nên khối bí mật của nó vẫn sửa được.
const standaloneSecret: SecretBlockState = { unlocked: true };
const editorExtensions = descriptionExtensions(SecretNodeView);
export function DescriptionEditor({
   value,
   onChange,
   isDisabled,
   onImages,
   onTextPaste,
   secret,
   label,
   isPage = false,
   onPasteContent,
   insertRef,
   textClassName,
}: {
   value: string;
   onChange: (value: string) => void;
   isDisabled: boolean;
   /** Account unlock state when editing an existing issue; omitted for brand-new descriptions. */
   /** VI: Trạng thái mở khóa của tài khoản khi sửa issue hiện có; bỏ trống với mô tả mới. */
   secret?: SecretBlockState;
   onImages: (files: File[]) => StagedImage[];
   /**
    * Optional handler for a Markdown-mode paste without images, such as titling a pasted link.
    * VI: Handler tùy chọn cho thao tác dán không có ảnh ở chế độ Markdown, ví dụ đặt tiêu đề cho link dán.
    */
   onTextPaste?: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
   /** Accessible name, when the text is not an issue description. VI: Tên truy cập, khi chữ này không phải mô tả issue. */
   label?: string;
   /**
    * The editor is the page itself: it grows with its text, and secrets, which only issues hide, are
    * not offered.
    * VI: Editor chính là trang: cao theo nội dung, và không có nút bí mật, thứ chỉ issue mới che được.
    */
   isPage?: boolean;
   /**
    * Takes over pastes that carry files or pictures and returns the HTML to insert, so text and
    * pictures copied together both stay; undefined leaves the paste to the editor. Files dropped on
    * the text then also go through `onImages`.
    * VI: Nhận các lần dán có tệp hoặc ảnh và trả về HTML cần chèn, để chữ và ảnh chép cùng nhau đều
    * VI: được giữ; undefined thì để editor tự dán. Khi có hàm này, tệp thả vào chữ cũng đi qua
    * VI: `onImages`.
    */
   onPasteContent?: (data: DataTransfer) => string | undefined;
   /**
    * Puts pictures chosen outside the text where the cursor was, or at the end when the text has not
    * been entered yet.
    * VI: Đặt ảnh được chọn bên ngoài phần chữ vào chỗ con trỏ vừa đứng, hoặc cuối bài khi chưa ai đặt
    * VI: con trỏ vào chữ.
    */
   insertRef?: Ref<InsertImages>;
   /** Overrides the size of the text area. VI: Ghi đè kích thước vùng chữ. */
   textClassName?: string;
}) {
   const tx = useMessages(messages);
   const [mode, setMode] = useState<'rich' | 'markdown'>('rich');
   const [preview, setPreview] = useState(false);
   const [linkOpen, setLinkOpen] = useState(false);
   const [url, setUrl] = useState('');
   const [linkError, setLinkError] = useState(false);
   const textarea = useRef<HTMLTextAreaElement>(null);
   const wasEntered = useRef(false);
   const lastValue = useRef<string | undefined>(undefined);
   const callbacks = useRef({ onChange, onImages, onPasteContent, isDisabled });
   callbacks.current = { onChange, onImages, onPasteContent, isDisabled };
   useEffect(() => {
      try {
         if (localStorage.getItem(modeKey) === 'markdown') setMode('markdown');
      } catch {
         // Private browsers may reject storage; the editor still works with an in-memory mode.
         // VI: Trình duyệt riêng tư có thể chặn lưu trữ; editor vẫn dùng chế độ trong bộ nhớ.
      }
   }, []);
   const editor = useEditor({
      immediatelyRender: false,
      shouldRerenderOnTransaction: true,
      extensions: editorExtensions,
      content: '',
      editorProps: {
         attributes: {
            'role': 'textbox',
            'aria-multiline': 'true',
            'aria-label': label ?? tx('Issue description'),
            'class': cn(
               'min-h-28 max-h-64 overflow-y-auto outline-none p-2 text-sm leading-relaxed break-words [&_p]:my-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_pre]:whitespace-pre-wrap [&_pre]:bg-muted [&_pre]:p-2 [&_table]:w-full [&_td]:border [&_th]:border [&_td]:p-1 [&_th]:p-1 [&_img]:max-h-32 [&_img]:max-w-full [&_a]:text-primary [&_a]:underline',
               isPage && 'min-h-64 max-h-none [&_img]:max-h-96',
               textClassName
            ),
         },
         handleDrop(view, event, _slice, moved) {
            const files = Array.from(event.dataTransfer?.files ?? []);
            if (moved || !files.length || !callbacks.current.onPasteContent) return false;
            event.preventDefault();
            event.stopPropagation();
            if (callbacks.current.isDisabled) return true;
            const nodes = callbacks.current
               .onImages(files)
               .map((image) =>
                  view.state.schema.nodes.image.create({ src: image.url, alt: image.name })
               );
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (nodes.length)
               view.dispatch(view.state.tr.insert(at?.pos ?? view.state.selection.to, nodes));
            return true;
         },
         handlePaste(view, event) {
            if (event.clipboardData && callbacks.current.onPasteContent) {
               if (callbacks.current.isDisabled) return true;
               const html = callbacks.current.onPasteContent(event.clipboardData);
               if (html === undefined) return false;
               event.preventDefault();
               // `pasteHTML` comes back here with an empty clipboard and is then left to the editor.
               // VI: `pasteHTML` quay lại đây với clipboard rỗng và khi đó để editor tự xử lý.
               if (html) view.pasteHTML(html);
               return true;
            }
            const files = event.clipboardData && imagesFromClipboard(event.clipboardData);
            if (!files?.length) return false;
            event.preventDefault();
            if (callbacks.current.isDisabled) return true;
            const staged = callbacks.current.onImages(files);
            if (staged.length) {
               const nodes = staged.map((image) =>
                  view.state.schema.nodes.image.create({ src: image.url, alt: image.name })
               );
               const { from, to } = view.state.selection;
               view.dispatch(view.state.tr.replaceWith(from, to, nodes));
            }
            return true;
         },
      },
      onUpdate({ editor }) {
         const markdown = editor.getMarkdown();
         lastValue.current = markdown;
         callbacks.current.onChange(markdown);
      },
   });
   useEffect(() => {
      // Converting a long text takes a while, so typing Markdown leaves it for the switch back.
      // VI: Chuyển đổi bài dài mất thời gian, nên khi gõ Markdown thì để tới lúc quay lại mới làm.
      if (!editor || mode !== 'rich' || value === lastValue.current) return;
      editor.commands.setContent(descriptionDocument(value, editor.markdown!), {
         emitUpdate: false,
      });
      lastValue.current = value;
   }, [editor, mode, value]);
   useEffect(() => {
      editor?.setEditable(!isDisabled, false);
   }, [editor, isDisabled]);

   const insertText = (images: StagedImage[], start: number, end: number) => {
      let current = value;
      for (const image of images) {
         const next = insertAtCursor(current, start, end, `![${image.name}](${image.url})`);
         current = next.value;
         start = end = next.caret;
      }
      onChange(current);
   };
   useImperativeHandle(insertRef, () => (images) => {
      if (mode === 'rich') {
         if (!editor) return;
         const { selection, doc } = editor.state;
         const at = (wasEntered.current ? selection : Selection.atEnd(doc)).to;
         const nodes = images.map((image) => ({
            type: 'image',
            attrs: { src: image.url, alt: image.name },
         }));
         editor.chain().insertContentAt(at, nodes).focus().run();
      } else {
         const caret = wasEntered.current ? textarea.current!.selectionEnd : value.length;
         insertText(images, caret, caret);
      }
   });

   const chooseMode = (next: typeof mode) => {
      setMode(next);
      setPreview(false);
      setLinkOpen(false);
      try {
         localStorage.setItem(modeKey, next);
      } catch {
         // Storage is optional and never contains the draft or files.
         // VI: Lưu trữ là tùy chọn và không chứa bản nháp hay file.
      }
   };
   const applyLink = () => {
      if (!safeDescriptionLink(url)) return setLinkError(true);
      editor?.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
      setLinkOpen(false);
   };
   const hasSource = editor?.getJSON().content?.some((node) => node.type === 'markdownSource');
   return (
      <SecretBlockContext.Provider value={secret ?? standaloneSecret}>
         <VStack gap={1} className="min-w-0 rounded border border-border">
            <HStack gap={1} wrap="wrap" justify="end" className="p-1 border-b border-border">
               <Button
                  size="sm"
                  label={tx('Rich Text')}
                  variant={mode === 'rich' ? 'secondary' : 'ghost'}
                  aria-pressed={mode === 'rich'}
                  isDisabled={isDisabled}
                  onClick={() => chooseMode('rich')}
               />
               <Button
                  size="sm"
                  label={tx('Markdown')}
                  variant={mode === 'markdown' ? 'secondary' : 'ghost'}
                  aria-pressed={mode === 'markdown'}
                  isDisabled={isDisabled}
                  onClick={() => chooseMode('markdown')}
               />
               {mode === 'markdown' && !isPage && (
                  <Button
                     size="sm"
                     label={tx(preview ? 'Edit Markdown' : 'Preview')}
                     variant="ghost"
                     aria-pressed={preview}
                     onClick={() => setPreview(!preview)}
                  />
               )}
            </HStack>
            {mode === 'rich' ? (
               <>
                  <HStack
                     gap={1}
                     wrap="wrap"
                     className="px-1"
                     onMouseDown={(event) => {
                        // Keep the text selection during pointer formatting; keyboard focus remains native.
                        // VI: Giữ vùng chọn khi bấm định dạng bằng chuột; focus bàn phím vẫn theo trình duyệt.
                        if ((event.target as HTMLElement).closest('button')) event.preventDefault();
                     }}
                  >
                     <Button
                        size="sm"
                        isIconOnly
                        label={tx('Bold')}
                        icon={<Bold />}
                        variant="ghost"
                        aria-pressed={editor?.isActive('bold')}
                        isDisabled={isDisabled || !editor}
                        onClick={() => editor?.chain().focus().toggleBold().run()}
                     />
                     <Button
                        size="sm"
                        isIconOnly
                        label={tx('Italic')}
                        icon={<Italic />}
                        variant="ghost"
                        aria-pressed={editor?.isActive('italic')}
                        isDisabled={isDisabled || !editor}
                        onClick={() => editor?.chain().focus().toggleItalic().run()}
                     />
                     <Button
                        size="sm"
                        isIconOnly
                        label={tx('Bullet list')}
                        icon={<List />}
                        variant="ghost"
                        aria-pressed={editor?.isActive('bulletList')}
                        isDisabled={isDisabled || !editor}
                        onClick={() => editor?.chain().focus().toggleBulletList().run()}
                     />
                     <Button
                        size="sm"
                        isIconOnly
                        label={tx('Numbered list')}
                        icon={<ListOrdered />}
                        variant="ghost"
                        aria-pressed={editor?.isActive('orderedList')}
                        isDisabled={isDisabled || !editor}
                        onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                     />
                     <Button
                        size="sm"
                        isIconOnly
                        label={tx('Insert link')}
                        icon={<Link />}
                        variant="ghost"
                        isDisabled={isDisabled || !editor}
                        onClick={() => {
                           setUrl(editor?.getAttributes('link').href ?? '');
                           setLinkError(false);
                           setLinkOpen(!linkOpen);
                        }}
                     />
                     {!isPage && (
                        <>
                           <Button
                              size="sm"
                              isIconOnly
                              label={tx('Insert secret text')}
                              icon={<SquareAsterisk />}
                              variant="ghost"
                              isDisabled={isDisabled || !editor || editor.isActive('codeBlock')}
                              onClick={() => editor && insertSecret(editor, 'inline')}
                           />
                           <Button
                              size="sm"
                              isIconOnly
                              label={tx('Insert secret block')}
                              icon={<LockKeyhole />}
                              variant="ghost"
                              isDisabled={isDisabled || !editor || editor.isActive('codeBlock')}
                              onClick={() => editor && insertSecret(editor, 'block')}
                           />
                        </>
                     )}
                  </HStack>
                  {linkOpen && (
                     <VStack gap={1} className="px-2">
                        <TextInput
                           label={tx('Link URL')}
                           value={url}
                           onChange={setUrl}
                           onEnter={applyLink}
                           placeholder="https://example.com"
                           size="sm"
                           status={
                              linkError
                                 ? {
                                      type: 'error',
                                      message: tx('Use an https, http, mailto or relative link.'),
                                   }
                                 : undefined
                           }
                        />
                        <HStack gap={1} wrap="wrap">
                           <Button size="sm" label={tx('Apply link')} onClick={applyLink} />
                           <Button
                              size="sm"
                              label={tx('Remove link')}
                              variant="ghost"
                              onClick={() => {
                                 editor?.chain().focus().extendMarkRange('link').unsetLink().run();
                                 setLinkOpen(false);
                              }}
                           />
                           <Button
                              size="sm"
                              label={tx('Cancel')}
                              variant="ghost"
                              onClick={() => setLinkOpen(false)}
                           />
                        </HStack>
                     </VStack>
                  )}
                  {hasSource && (
                     <Text type="supporting" className="px-2">
                        {tx('Some blocks keep their original source. Edit them in Markdown.')}
                     </Text>
                  )}
                  <EditorContent
                     editor={editor}
                     className="min-w-0"
                     onFocus={() => (wasEntered.current = true)}
                  />
               </>
            ) : preview ? (
               <VStack
                  className="min-h-28 max-h-64 overflow-y-auto p-2 min-w-0"
                  data-testid="description-preview"
               >
                  <MarkdownPreview content={value} appearance="issue" />
               </VStack>
            ) : (
               <Textarea
                  ref={textarea}
                  onFocus={() => (wasEntered.current = true)}
                  aria-label={label ?? tx('Issue description')}
                  placeholder={isPage ? undefined : tx('Add description...')}
                  className={cn(
                     'min-h-28 max-h-64 border-none shadow-none resize-y font-mono text-sm',
                     isPage && 'min-h-64 max-h-none',
                     textClassName
                  )}
                  value={value}
                  disabled={isDisabled}
                  onChange={(event) => onChange(event.target.value)}
                  onPaste={(event) => {
                     if (onPasteContent) {
                        const html = onPasteContent(event.clipboardData);
                        if (html === undefined) return;
                        event.preventDefault();
                        if (!html || !editor?.markdown) return;
                        const pasted = editor.markdown.serialize(
                           generateJSON(html, editorExtensions)
                        );
                        const { selectionStart, selectionEnd } = event.currentTarget;
                        onChange(insertAtCursor(value, selectionStart, selectionEnd, pasted).value);
                        return;
                     }
                     const files = imagesFromClipboard(event.clipboardData);
                     if (!files.length) return onTextPaste?.(event);
                     event.preventDefault();
                     if (isDisabled) return;
                     const staged = onImages(files);
                     if (!staged.length) return;
                     const { selectionStart, selectionEnd } = event.currentTarget;
                     insertText(staged, selectionStart, selectionEnd);
                  }}
               />
            )}
         </VStack>
      </SecretBlockContext.Provider>
   );
}
