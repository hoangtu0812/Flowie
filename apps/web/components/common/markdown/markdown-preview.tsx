'use client';

import { useContext, useMemo, useRef } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { AttachmentImage } from '@/components/common/attachment-image';
import { attachmentIdFromUrl } from '@/lib/attachment-url';
import { CopyButton } from '@/components/common/copy-button';
import { splitMentions } from '@/features/issues/mention-text';
import { createSlugger } from '@/lib/markdown-headings';
import { remarkMathPlugin, useRehypeMath } from '@/lib/markdown-math';
import { MermaidDiagram } from './mermaid-diagram';
import { cn } from '@/lib/utils';
import { documentFrontMatter } from '@/lib/document-front-matter';
import { MarkdownContext } from './markdown-context';
import { SecretText } from '@/features/issues/secret-text';
import { useSecretBlockState } from '@/features/issues/secret-block-context';
import { parseInlineSecret } from '@/features/issues/issue-secrets';
import { useMessages } from '@/features/shared/use-messages';

type MarkdownNode = {
   type: string;
   value?: string;
   lang?: string | null;
   meta?: string | null;
   children?: MarkdownNode[];
   data?: {
      hName?: string;
      hProperties?: Record<string, unknown>;
      [key: string]: unknown;
   };
};

/**
 * Remark plugin that wraps `@Name` for the given names in a highlighted span. It rewrites
 * text nodes only, so code spans, code blocks and link labels keep their literal text.
 * VI: Plugin remark bọc `@Tên` của các tên được truyền vào trong span có highlight. Chỉ sửa
 * VI: node text, nên inline code, code block và nhãn link giữ nguyên văn bản.
 */
function remarkMentions(names: string[]) {
   return () => (tree: MarkdownNode) => {
      const walk = (node: MarkdownNode) => {
         if (!node.children || node.type === 'link' || node.type === 'linkReference') return;
         node.children = node.children.flatMap((child): MarkdownNode[] => {
            if (child.type !== 'text') {
               walk(child);
               return [child];
            }
            return splitMentions(child.value ?? '', names).map((part) =>
               typeof part === 'string'
                  ? { type: 'text', value: part }
                  : {
                       type: 'strong',
                       data: {
                          hName: 'span',
                          hProperties: {
                             className: 'rounded bg-primary/10 px-0.5 font-medium text-primary',
                          },
                       },
                       children: [{ type: 'text', value: part.mention }],
                    }
            );
         });
      };
      walk(tree);
   };
}

type HtmlNode = {
   type: string;
   tagName?: string;
   value?: string;
   properties?: Record<string, unknown>;
   children?: HtmlNode[];
};

const textOf = (node: HtmlNode): string =>
   node.type === 'text' ? (node.value ?? '') : (node.children ?? []).map(textOf).join('');

/**
 * Rehype plugin giving every heading an anchor id from its text, in document order, with
 * the same slugs `markdownHeadings` produces for the table of contents.
 * VI: Plugin rehype gán id neo cho mọi heading theo văn bản, theo thứ tự trong tài liệu,
 * VI: dùng cùng slug mà `markdownHeadings` tạo cho mục lục.
 */
function rehypeHeadingIds() {
   return (tree: HtmlNode) => {
      const slug = createSlugger();
      const walk = (node: HtmlNode) => {
         if (node.type === 'element' && /^h[1-6]$/.test(node.tagName ?? ''))
            node.properties = { ...node.properties, id: slug(textOf(node)) };
         node.children?.forEach(walk);
      };
      walk(tree);
   };
}

const isMermaid = (className: unknown) =>
   (Array.isArray(className) ? className : [className]).includes('language-mermaid');

const hasImage = (node?: HtmlNode): boolean =>
   node?.tagName === 'img' || (node?.children ?? []).some(hasImage);

function MarkdownImage({ src, alt }: { src: string; alt: string }) {
   const { documentMedia, attachmentsOnly } = useContext(MarkdownContext);
   if (attachmentsOnly && !attachmentIdFromUrl(src)) return <Text type="supporting">{alt}</Text>;
   return (
      <AttachmentImage
         src={src}
         alt={alt}
         inlineExpansion={documentMedia}
         className="max-h-112 w-auto object-contain"
      />
   );
}

function MarkdownLink({
   children,
   href,
   node,
}: {
   children?: React.ReactNode;
   href?: string;
   node?: HtmlNode;
}) {
   const { documentMedia } = useContext(MarkdownContext);
   const tx = useMessages({ 'Open linked page': 'Mở trang liên kết' });
   const link = (
      <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline">
         {documentMedia && hasImage(node) ? tx('Open linked page') : children}
      </a>
   );
   return documentMedia && hasImage(node) ? (
      <VStack gap={1}>
         {children}
         {link}
      </VStack>
   ) : (
      link
   );
}

/**
 * Code block of the `chat` appearance: a header with the fence language and a copy button
 * above the `<pre>`. The copied text is read from the rendered block, so it is exactly what
 * the reader sees.
 * VI: Code block của kiểu `chat`: phần đầu có ngôn ngữ của fence và nút copy phía trên
 * VI: `<pre>`. Văn bản được chép đọc từ khối đã hiển thị, nên đúng như người đọc thấy.
 */
function CopyableCode({ children, language }: { children?: React.ReactNode; language?: string }) {
   const ref = useRef<HTMLPreElement>(null);
   return (
      <div className="min-w-0 overflow-hidden rounded-xl bg-muted">
         <div className="flex items-center justify-between pl-4 pr-1.5 pt-1.5 text-xs font-medium">
            <span>{language ?? 'code'}</span>
            <CopyButton text={() => ref.current?.textContent ?? ''} label="Copy code" />
         </div>
         <pre ref={ref} className="overflow-auto px-4 pb-4 pt-1 text-xs leading-6">
            {children}
         </pre>
      </div>
   );
}

/**
 * Code span or fence body. In an issue description, a secret shows its text or a mask here while
 * keeping the look of ordinary code.
 * VI: Code span hoặc thân fence. Trong mô tả issue, bí mật hiện chữ hoặc mặt nạ tại đây mà vẫn giữ
 * VI: dáng vẻ của code thường.
 */
function MarkdownCode({ children, className }: { children?: React.ReactNode; className?: string }) {
   const inDescription = useSecretBlockState() !== null;
   const secret = !inDescription
      ? null
      : className === 'language-flowie-secret'
        ? { content: String(children ?? '').replace(/\n$/, '') }
        : className
          ? null
          : parseInlineSecret(String(children ?? ''));
   return (
      <code className={className ?? 'rounded bg-muted px-1 font-mono'}>
         {secret ? <SecretText content={secret.content} /> : children}
      </code>
   );
}

/**
 * Element renderers for both appearances, built once at module load. react-markdown compares
 * component identity on every render, so an inline object would remount each element on any
 * parent update — an embedded screenshot would then fetch again and fall back to its loading
 * placeholder, making the page jump while someone types a comment.
 * VI: Bộ renderer cho cả hai kiểu hiển thị, tạo một lần khi nạp module. react-markdown so sánh
 * VI: định danh component ở mỗi lần render, nên object tạo trực tiếp sẽ làm mọi phần tử bị
 * VI: mount lại khi component cha cập nhật — ảnh chụp màn hình nhúng sẽ tải lại và về khung chờ,
 * VI: làm trang nhảy khi người dùng đang gõ bình luận.
 */
function markdownComponents(readable: boolean, copyCode = false): Components {
   return {
      h1: ({ children, id }) => (
         <Heading id={id} level={readable ? 2 : 1} accessibilityLevel={1}>
            {children}
         </Heading>
      ),
      h2: ({ children, id }) => (
         <Heading id={id} level={readable ? 3 : 2} accessibilityLevel={2}>
            {children}
         </Heading>
      ),
      h3: ({ children, id }) => (
         <Heading id={id} level={readable ? 4 : 3} accessibilityLevel={3}>
            {children}
         </Heading>
      ),
      h4: ({ children, id }) => (
         <Heading id={id} level={4}>
            {children}
         </Heading>
      ),
      h5: ({ children, id }) => (
         <Heading id={id} level={5}>
            {children}
         </Heading>
      ),
      h6: ({ children, id }) => (
         <Heading id={id} level={6}>
            {children}
         </Heading>
      ),
      p: ({ children, node }) =>
         hasImage(node as HtmlNode) ? (
            <VStack gap={2}>{children}</VStack>
         ) : (
            <Text as="p" type={readable ? 'inherit' : 'body'}>
               {children}
            </Text>
         ),
      a: MarkdownLink,
      // A mermaid block renders as a diagram, so it must not sit inside <pre>.
      // VI: Khối mermaid được vẽ thành sơ đồ nên không được nằm trong <pre>.
      pre: ({ children, node }) => {
         const codeNode = node?.children?.[0] as HtmlNode | undefined;
         const classes = codeNode?.properties?.className;
         return isMermaid(classes) ? (
            <>{children}</>
         ) : copyCode ? (
            <CopyableCode
               language={
                  String(
                     (node?.children?.[0] as HtmlNode | undefined)?.properties?.className ?? ''
                  ).match(/language-(\S+)/)?.[1]
               }
            >
               {children}
            </CopyableCode>
         ) : (
            <pre
               className={cn(
                  'overflow-auto rounded bg-muted p-4',
                  readable && 'max-w-full border border-border/60 bg-muted/30 text-xs leading-6'
               )}
            >
               {children}
            </pre>
         );
      },
      code: ({ children, className }) =>
         className === 'language-mermaid' ? (
            <MermaidDiagram code={String(children).replace(/\n$/, '')} />
         ) : (
            <MarkdownCode className={className}>{children}</MarkdownCode>
         ),
      ul: ({ children }) => <ul className="list-disc space-y-1 pl-6">{children}</ul>,
      ol: ({ children, start }) => (
         <ol start={start} className="list-decimal space-y-1 pl-6">
            {children}
         </ol>
      ),
      blockquote: ({ children }) => (
         <blockquote
            className={cn(
               'border-l-2 border-border pl-4',
               readable && 'text-muted-foreground italic'
            )}
         >
            {children}
         </blockquote>
      ),
      table: ({ children }) => (
         <VStack className="overflow-x-auto">
            <table className="w-full border-collapse">{children}</table>
         </VStack>
      ),
      th: ({ children }) => (
         <th scope="col" className="border border-border p-2 text-left">
            {children}
         </th>
      ),
      td: ({ children }) => <td className="border border-border p-2">{children}</td>,
      input: ({ checked }) => (
         <input
            type="checkbox"
            checked={checked}
            disabled
            readOnly
            aria-label={checked ? 'Completed task list item' : 'Incomplete task list item'}
         />
      ),
      img: ({ src, alt }) =>
         typeof src === 'string' ? (
            // Resolve private attachments before either the gallery or inline viewport uses them.
            // VI: Tải attachment riêng tư trước khi gallery hoặc viewport inline sử dụng.
            <MarkdownImage src={src} alt={alt ?? ''} />
         ) : null,
   };
}

const COMPONENTS = {
   default: markdownComponents(false),
   issue: markdownComponents(true),
   chat: markdownComponents(false, true),
};

/**
 * CommonMark/GFM rendering with TeX math, without raw HTML or executable URL protocols.
 * `mentions` lists the member names whose `@Name` should be highlighted. The `chat`
 * appearance (Agent replies) gives code blocks a language label and a copy button.
 * VI: Hiển thị CommonMark/GFM kèm công thức TeX, không có HTML thô hay giao thức URL thực thi
 * VI: được. `mentions` là danh sách tên thành viên cần highlight `@Tên`. Kiểu `chat` (câu trả
 * VI: lời của Agent) thêm nhãn ngôn ngữ và nút copy cho code block.
 */
export function MarkdownPreview({
   content,
   appearance = 'default',
   mentions = [],
   documentMedia = false,
   attachmentsOnly = false,
}: {
   content: string;
   appearance?: 'default' | 'issue' | 'chat';
   mentions?: string[];
   documentMedia?: boolean;
   /**
    * For text written outside the workspace: a picture elsewhere on the web is never fetched, since
    * that would tell its owner who reads the page.
    * VI: Cho chữ viết từ ngoài workspace: ảnh nằm ở nơi khác trên web không bao giờ được tải, vì như
    * VI: vậy chủ ảnh sẽ biết ai đang đọc trang.
    */
   attachmentsOnly?: boolean;
}) {
   const readable = appearance === 'issue';
   const parsed = useMemo(
      () =>
         documentMedia
            ? documentFrontMatter(content)
            : { body: content, config: undefined, error: false },
      [content, documentMedia]
   );
   const math = useRehypeMath(parsed.body);
   const configKey = JSON.stringify(parsed.config ?? {});
   const context = useMemo(
      () => ({
         documentMedia,
         attachmentsOnly,
         config: documentMedia ? JSON.parse(configKey) : undefined,
      }),
      [documentMedia, attachmentsOnly, configKey]
   );
   const tx = useMessages({
      'Invalid document front matter. Default diagram settings are used.':
         'Front matter tài liệu không hợp lệ. Dùng cấu hình sơ đồ mặc định.',
   });
   if (!content.trim()) return <Text type="supporting">This content is empty.</Text>;
   return (
      <MarkdownContext.Provider value={context}>
         <VStack
            gap={4}
            data-document-reading={documentMedia ? '' : undefined}
            className={cn(
               'min-w-0',
               readable && 'text-sm leading-7 break-words',
               documentMedia &&
                  '[&>*]:mx-auto [&>*]:w-full [&>*]:max-w-3xl [&>*:has([data-media-expanded=true])]:max-w-none [&>[data-media-expanded=true]]:max-w-none'
            )}
         >
            {parsed.error && (
               <Text role="alert">
                  {tx('Invalid document front matter. Default diagram settings are used.')}
               </Text>
            )}
            <Markdown
               skipHtml
               remarkPlugins={
                  mentions.length
                     ? [remarkGfm, remarkMathPlugin, remarkMentions(mentions)]
                     : [remarkGfm, remarkMathPlugin]
               }
               rehypePlugins={math ? [math, rehypeHeadingIds] : [rehypeHeadingIds]}
               components={COMPONENTS[appearance]}
            >
               {parsed.body}
            </Markdown>
         </VStack>
      </MarkdownContext.Provider>
   );
}
