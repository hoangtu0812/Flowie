'use client';

import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { LockKeyhole, Trash2 } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { useMessages } from '@/features/shared/use-messages';
import { useSecretBlockState } from './secret-block-context';
import { secretMessages } from './secret-messages';

/**
 * Read-only card for a `flowie-secret` block in rendered Markdown. Locked cards never receive the
 * body; the page's context decides whether a verification button is offered and whether content is
 * shown. Editor mode reuses the same locked state while its own node view handles editing.
 * VI: Thẻ chỉ đọc cho khối `flowie-secret` trong Markdown đã render. Thẻ khóa không bao giờ nhận
 * VI: thân khối; context của trang quyết định có nút xác minh và có hiện nội dung không. Chế độ
 * VI: editor dùng chung trạng thái khóa còn node view riêng xử lý việc sửa.
 */
export function SecretBlockCard({ id, content }: { id: string; content: string }) {
   const tx = useMessages(secretMessages);
   const secret = useSecretBlockState();
   if (!secret.unlocked) {
      return (
         <div
            data-testid="secret-block-locked"
            data-secret-id={id}
            className="my-2 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 p-3"
         >
            <LockKeyhole className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Text type="supporting" className="min-w-0 flex-1">
               {tx('Secret content is hidden until you verify your identity.')}
            </Text>
            {secret.requestVerification && (
               <Button
                  size="sm"
                  variant="secondary"
                  label={tx('Verify to view')}
                  onClick={secret.requestVerification}
               />
            )}
         </div>
      );
   }
   return (
      <div
         data-testid="secret-block"
         data-secret-id={id}
         className="my-2 overflow-hidden rounded-lg border border-amber-500/40 bg-amber-500/5"
      >
         <div className="flex items-center gap-2 border-b border-amber-500/30 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
            <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
            {tx('Secret block unlocked')}
         </div>
         {content ? (
            <pre className="overflow-auto whitespace-pre-wrap break-words px-3 py-2 text-xs leading-6">
               {content}
            </pre>
         ) : (
            <Text type="supporting" className="block px-3 py-2 text-xs">
               {tx('Empty secret block')}
            </Text>
         )}
      </div>
   );
}

/**
 * Tiptap atom node view. ATTR content holds the secret body so the Markdown serializer can emit
 * the fence unchanged; while the account is locked the body is not put in the DOM and a verify
 * button asks the surrounding issue page to open the verification dialog.
 * VI: Node view atom của Tiptap. Thuộc tính content giữ thân bí mật để bộ serialize Markdown ghi
 * VI: lại fence nguyên vẹn; khi tài khoản đang khóa, thân khối không được đưa vào DOM và nút xác
 * VI: minh nhờ trang issue mở hộp thoại xác minh.
 */
export function SecretBlockNodeView({
   node,
   editor,
   updateAttributes,
   deleteNode,
}: ReactNodeViewProps<HTMLElement>) {
   const tx = useMessages(secretMessages);
   const secret = useSecretBlockState();
   const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
   const content = typeof node.attrs.content === 'string' ? node.attrs.content : '';
   if (!secret.unlocked) {
      return (
         <NodeViewWrapper data-secret-node-view="">
            <SecretBlockCard id={id} content="" />
         </NodeViewWrapper>
      );
   }
   return (
      <NodeViewWrapper
         data-secret-node-view=""
         className="my-2 rounded-lg border border-amber-500/40 bg-amber-500/5"
      >
         <div className="flex items-center gap-2 border-b border-amber-500/30 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
            <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="flex-1">{tx('Secret block')}</span>
            <Button
               size="sm"
               variant="ghost"
               isIconOnly
               label={tx('Remove secret block')}
               icon={<Trash2 className="size-3.5" />}
               isDisabled={!editor.isEditable}
               onClick={() => deleteNode()}
            />
         </div>
         <Textarea
            aria-label={tx('Secret content')}
            value={content}
            rows={Math.min(8, Math.max(2, content.split('\n').length))}
            disabled={!editor.isEditable}
            onChange={(event) => updateAttributes({ content: event.target.value })}
            className="min-h-20 resize-y rounded-none border-0 font-mono text-sm shadow-none focus-visible:ring-0"
         />
      </NodeViewWrapper>
   );
}
