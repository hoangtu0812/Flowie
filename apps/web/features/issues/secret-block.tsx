'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Selection } from '@tiptap/pm/state';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { useMessages } from '@/features/shared/use-messages';
import { useSecretBlockState } from './secret-block-context';
import { secretMessages } from './secret-messages';

/** A fixed mask, so its length says nothing about the secret. VI: Mặt nạ cố định, không lộ độ dài. */
function SecretMask() {
   const tx = useMessages(secretMessages);
   return (
      <span data-testid="secret-locked" title={tx('Hidden secret')}>
         <span aria-hidden="true">••••</span>
         <span className="sr-only">{tx('Hidden secret')}</span>
      </span>
   );
}

/**
 * Text of a secret in rendered Markdown. The surrounding `code` or `pre` is the same as for
 * ordinary code; only the text changes with the page's unlock state.
 * VI: Chữ của bí mật trong Markdown đã render. `code` hay `pre` bao ngoài giống hệt code thường;
 * VI: chỉ phần chữ thay đổi theo trạng thái mở khóa của trang.
 */
export function SecretText({ content }: { content: string }) {
   const tx = useMessages(secretMessages);
   if (!useSecretBlockState()?.unlocked) return <SecretMask />;
   return <span data-testid="secret-text">{content || tx('Empty secret')}</span>;
}

/**
 * Editor view of both secret nodes: one text field that looks like code, or the mask while locked.
 * A secret inserted in this editing session stays readable to its author even while the account is
 * locked. Arrow keys leave the field at its edges and Backspace removes an empty secret, as in a
 * code block.
 * VI: Hiển thị trong editor cho cả hai node bí mật: một ô chữ trông như code, hoặc mặt nạ khi đang
 * VI: khóa. Bí mật vừa chèn trong lần soạn này vẫn đọc được với người soạn dù tài khoản đang khóa.
 * VI: Phím mũi tên ở mép sẽ rời ô và Backspace xóa bí mật rỗng, giống code block.
 */
export function SecretNodeView({
   node,
   editor,
   getPos,
   updateAttributes,
   deleteNode,
}: ReactNodeViewProps<HTMLElement>) {
   const tx = useMessages(secretMessages);
   const unlocked = useSecretBlockState()?.unlocked;
   const inline = node.isInline;
   const content = String(node.attrs.content ?? '');
   const fresh = Boolean(node.attrs.fresh);
   const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
   useEffect(() => {
      if (fresh) field.current?.focus();
   }, [fresh]);

   // Focus moves in the same tick: Tiptap's own focus command waits a frame, and fast typing after
   // Enter would still land in the secret.
   // VI: Chuyển focus ngay trong cùng nhịp: lệnh focus của Tiptap chờ một khung hình, nên gõ nhanh
   // VI: sau Enter vẫn rơi vào bí mật.
   const leaveTo = (position: number, direction: 1 | -1) => {
      const { state, view } = editor;
      view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(position), direction)));
      view.focus();
   };
   const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing) return;
      const { selectionStart, selectionEnd, value } = event.currentTarget;
      const { key } = event;
      const caret = selectionStart === selectionEnd && !event.shiftKey ? selectionStart : null;
      const back = key === 'ArrowLeft' || (!inline && key === 'ArrowUp');
      const forward = key === 'ArrowRight' || (!inline && key === 'ArrowDown');
      const position = getPos();
      if (position === undefined) return;
      if (!value && (key === 'Backspace' || key === 'Delete')) {
         event.preventDefault();
         deleteNode();
         leaveTo(position, -1);
      } else if (
         (back && caret === 0) ||
         (forward && caret === value.length) ||
         (inline && key === 'Enter' && !event.ctrlKey && !event.metaKey)
      ) {
         event.preventDefault();
         leaveTo(back ? position : position + node.nodeSize, back ? -1 : 1);
      }
   };
   const props = {
      'ref': field,
      'aria-label': tx('Secret content'),
      'placeholder': tx('Secret content'),
      'value': content,
      'disabled': !editor.isEditable,
      'autoComplete': 'off',
      'spellCheck': false,
      'onChange': (event: { target: { value: string } }) =>
         updateAttributes({ content: event.target.value }),
      onKeyDown,
   };
   const visible = unlocked || fresh;
   return inline ? (
      <NodeViewWrapper as="span" className="rounded bg-muted px-1 font-mono">
         {visible ? (
            <input
               {...props}
               size={Math.max(content.length, 12)}
               className="max-w-full bg-transparent outline-none"
            />
         ) : (
            <SecretMask />
         )}
      </NodeViewWrapper>
   ) : (
      <NodeViewWrapper className="my-2 bg-muted p-2 font-mono text-sm">
         {visible ? (
            <textarea
               {...props}
               rows={content.split('\n').length}
               className="block w-full resize-none bg-transparent outline-none [field-sizing:content]"
            />
         ) : (
            <SecretMask />
         )}
      </NodeViewWrapper>
   );
}
