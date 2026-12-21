import { Node } from '@tiptap/core';
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import type { ComponentType } from 'react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Image from '@tiptap/extension-image';
import { safeDescriptionLink } from './description-markdown';
import { newSecretBlockId } from './issue-secrets';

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
 * Atom block storing one secret body. The fence ` ```flowie-secret id=<id> ` survives Markdown
 * round-trips through marked's `code` token; registering this node before StarterKit lets it claim
 * only secret fences and leaves normal code blocks to CodeBlock. The optional React node view is
 * supplied by the editor so unit tests can load the schema without a DOM editor.
 * VI: Khối atom lưu một thân bí mật. Fence ` ```flowie-secret id=<id> ` giữ nguyên khi chuyển qua
 * VI: lại Markdown qua token `code` của marked; đăng ký node này trước StarterKit để nó chỉ nhận
 * VI: fence bí mật và nhường code block thường cho CodeBlock. Node view React tùy chọn do editor
 * VI: truyền vào để test đơn vị nạp schema mà không cần editor DOM.
 */
export const SecretBlock = Node.create<{ view: SecretBlockView | null }>({
   name: 'secretBlock',
   group: 'block',
   atom: true,
   selectable: true,
   addOptions: () => ({ view: null }),
   addAttributes: () => ({
      id: {
         default: '',
         parseHTML: (element) => element.getAttribute('data-secret-id') ?? '',
         renderHTML: (attributes) =>
            attributes.id ? { 'data-secret-id': String(attributes.id) } : {},
      },
      content: {
         default: '',
         parseHTML: (element) => element.getAttribute('data-secret-content') ?? '',
         renderHTML: (attributes) =>
            attributes.content ? { 'data-secret-content': String(attributes.content) } : {},
      },
   }),
   parseHTML: () => [{ tag: 'div[data-secret-block]' }],
   renderHTML: ({ node }) => [
      'div',
      { 'data-secret-block': '', 'data-secret-id': node.attrs.id },
      node.attrs.content,
   ],
   markdownTokenName: 'code',
   parseMarkdown(token, helpers) {
      const info = secretInfo(token);
      if (!info.secret) return [];
      return helpers.createNode('secretBlock', {
         id: info.id,
         content: typeof token.text === 'string' ? token.text : '',
      });
   },
   renderMarkdown(node) {
      const content = typeof node.attrs?.content === 'string' ? node.attrs.content : '';
      const id = typeof node.attrs?.id === 'string' ? node.attrs.id : '';
      const longest = Math.max(
         2,
         ...Array.from(content.matchAll(/`+/g), (match) => match[0].length)
      );
      const fence = '`'.repeat(longest + 1);
      return `${fence}flowie-secret${id ? ` id=${id}` : ''}\n${content}\n${fence}`;
   },
   addNodeView() {
      return this.options.view ? ReactNodeViewRenderer(this.options.view) : null;
   },
});

export function insertSecretBlock(attrs: { id?: string; content?: string } = {}) {
   return {
      type: 'secretBlock',
      attrs: { id: attrs.id ?? newSecretBlockId(), content: attrs.content ?? '' },
   };
}

export function descriptionExtensions(view?: SecretBlockView) {
   return [
      SecretBlock.configure({ view: view ?? null }),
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
