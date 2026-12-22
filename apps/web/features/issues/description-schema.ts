import { Node, type Editor } from '@tiptap/core';
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import type { ComponentType } from 'react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Image from '@tiptap/extension-image';
import { safeDescriptionLink } from './description-markdown';
import {
   newSecretBlockId,
   parseInlineSecret,
   renderInlineSecret,
   renderSecretBlock,
} from './issue-secrets';

const MarkdownSource = Node.create({
   name: 'markdownSource',
   group: 'block',
   atom: true,
   addAttributes: () => ({ source: { default: '' } }),
   parseHTML: () => [],
   renderHTML: ({ node }) => [
      'pre',
      {
         'data-markdown-source': '',
         'class': 'whitespace-pre-wrap break-words rounded bg-muted p-2 text-sm',
      },
      node.attrs.source,
   ],
   renderMarkdown: (node) => node.attrs?.source ?? '',
});

export type SecretBlockView = ComponentType<ReactNodeViewProps<HTMLElement>>;

type SecretInfo = { secret: boolean; id: string };

function secretInfo(token: unknown): SecretInfo {
   const rawLang =
      token && typeof token === 'object' && 'lang' in token
         ? (token as { lang?: unknown }).lang
         : undefined;
   const info = typeof rawLang === 'string' ? rawLang.trim() : '';
   const [language, ...rest] = info.split(/\s+/);
   if (language !== 'flowie-secret') return { secret: false, id: '' };
   const id = /\bid=([A-Za-z0-9_-]+)\b/.exec(rest.join(' '))?.[1] ?? '';
   return { secret: true, id };
}

/**
 * Attributes of both secret nodes. `fresh` marks a secret inserted in this editing session; it is
 * never written to Markdown.
 * VI: Thuộc tính của cả hai node bí mật. `fresh` đánh dấu bí mật vừa chèn trong lần soạn này và
 * VI: không bao giờ được ghi vào Markdown.
 */
const secretAttributes = () => ({
   id: {
      default: '',
      parseHTML: (element: HTMLElement) => element.getAttribute('data-secret-id') ?? '',
      renderHTML: (attributes: Record<string, unknown>) => ({ 'data-secret-id': attributes.id }),
   },
   content: {
      default: '',
      parseHTML: (element: HTMLElement) => element.textContent ?? '',
      rendered: false,
   },
   fresh: { default: false, rendered: false },
});

/**
 * Block secret stored as a ` ```flowie-secret id=<id> ` fence. Registering it before StarterKit
 * lets it claim only secret fences and leaves normal code blocks to CodeBlock. The optional React
 * node view is supplied by the editor so unit tests can load the schema without a DOM editor.
 * VI: Bí mật dạng khối, lưu bằng fence ` ```flowie-secret id=<id> `. Đăng ký trước StarterKit để nó
 * VI: chỉ nhận fence bí mật và nhường code block thường cho CodeBlock. Node view React tùy chọn do
 * VI: editor truyền vào để test đơn vị nạp schema mà không cần editor DOM.
 */
export const SecretBlock = Node.create<{ view: SecretBlockView | null }>({
   name: 'secretBlock',
   group: 'block',
   atom: true,
   addOptions: () => ({ view: null }),
   addAttributes: secretAttributes,
   parseHTML: () => [{ tag: 'div[data-secret-block]' }],
   renderHTML: ({ node, HTMLAttributes }) => [
      'div',
      { ...HTMLAttributes, 'data-secret-block': '' },
      node.attrs.content,
   ],
   markdownTokenName: 'code',
   parseMarkdown(token, helpers) {
      const info = secretInfo(token);
      if (!info.secret) return [];
      return helpers.createNode('secretBlock', { id: info.id, content: token.text ?? '' });
   },
   renderMarkdown: (node) => renderSecretBlock(node.attrs?.id ?? '', node.attrs?.content ?? ''),
   addNodeView() {
      return this.options.view ? ReactNodeViewRenderer(this.options.view) : null;
   },
});

/**
 * Inline secret for paragraphs and table cells, stored as a code span. Tiptap asks only the first
 * handler of an inline token, so ordinary code spans are passed on to the code mark here.
 * VI: Bí mật inline cho đoạn văn và ô bảng, lưu bằng code span. Tiptap chỉ hỏi handler đầu tiên của
 * VI: token inline, nên code span thường được chuyển tiếp cho mark code tại đây.
 */
export const SecretInline = Node.create<{ view: SecretBlockView | null }>({
   name: 'secretInline',
   group: 'inline',
   inline: true,
   atom: true,
   addOptions: () => ({ view: null }),
   addAttributes: secretAttributes,
   parseHTML: () => [{ tag: 'span[data-secret-inline]' }],
   renderHTML: ({ node, HTMLAttributes }) => [
      'span',
      { ...HTMLAttributes, 'data-secret-inline': '' },
      node.attrs.content,
   ],
   markdownTokenName: 'codespan',
   parseMarkdown(token, helpers) {
      const secret = parseInlineSecret(token.text ?? '');
      return secret
         ? helpers.createNode('secretInline', secret)
         : helpers.applyMark('code', [{ type: 'text', text: token.text ?? '' }]);
   },
   renderMarkdown: (node) => renderInlineSecret(node.attrs?.id ?? '', node.attrs?.content ?? ''),
   addNodeView() {
      return this.options.view ? ReactNodeViewRenderer(this.options.view, { as: 'span' }) : null;
   },
});

/**
 * Turns the selection into a secret, or inserts an empty one. Markdown tables cannot hold a
 * multi-line block, so a table cell always gets the inline form.
 * VI: Biến vùng chọn thành bí mật, hoặc chèn bí mật rỗng. Bảng Markdown không chứa được khối nhiều
 * VI: dòng, nên trong ô bảng luôn dùng dạng inline.
 */
export function insertSecret(editor: Editor, kind: 'inline' | 'block') {
   const inline = kind === 'inline' || editor.isActive('table');
   const { from, to } = editor.state.selection;
   const content = editor.state.doc.textBetween(
      from,
      to,
      inline ? ' ' : '\n',
      (leaf) => leaf.attrs.content ?? ''
   );
   return editor.commands.insertContent({
      type: inline ? 'secretInline' : 'secretBlock',
      attrs: { id: newSecretBlockId(), content, fresh: true },
   });
}

export function descriptionExtensions(view?: SecretBlockView) {
   return [
      SecretBlock.configure({ view: view ?? null }),
      SecretInline.configure({ view: view ?? null }),
      StarterKit.configure({
         underline: false,
         link: { openOnClick: false, autolink: false, isAllowedUri: safeDescriptionLink },
      }),
      Markdown.configure({ markedOptions: { gfm: true } }),
      TableKit.configure({ table: { resizable: false } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Image.configure({ inline: true }),
      MarkdownSource,
   ];
}
