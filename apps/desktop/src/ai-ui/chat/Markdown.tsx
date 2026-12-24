// Chat Markdown renders raw HTML inert and routes web and file clicks through Desktop's main process.
// VI: Markdown trong chat không chạy HTML thô và chuyển thao tác mở web hoặc file qua tiến trình chính.
import { Check, Code, Copy, Play, Workflow } from 'lucide-react';
import { Component, createContext, createElement, memo, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { mentionsAt } from '../../ai/mention';
import { chatFileOf, chatHrefFile, chatTextLinks, chatWebUrl } from '../../ai/chat-links';
import { mathOf } from '../../ai/chat-math';
import { commandOf, fenceOf } from '../../ai/command-block';
import type { Diagram } from '../../ai/types';
import { api } from '../api';
import { highlighted } from '../highlight';
import { openContentTab, showProblem, useApp, useSay } from '../store';
import { cn } from '../ui';

// What runs a command in a terminal, given by the chat only for an answer that is finished. Without
// it (the plan of an approval, an answer still being written) a block has Copy and no Run.
// VI: Thứ chạy lệnh trong terminal, chat chỉ đưa cho câu trả lời đã xong. Không có nó (kế hoạch trong thẻ xin
// VI: quyền, câu trả lời còn đang viết) thì khối chỉ có Sao chép, không có Chạy.
export const RunCommand = createContext<((command: string) => void) | undefined>(undefined);
// The worktree or bot file-tab scope, resolved by main. VI: Phạm vi tab file của worktree hoặc bot, do tiến trình chính tra cứu.
export const OpenFile = createContext<string | undefined>(undefined);
// The folder of a Markdown file in its tab, which its own relative links start from. VI: Thư mục của file Markdown trong tab, nơi các link tương đối của nó bắt đầu.
export const FileFolder = createContext('');
// The Markdown being drawn, so a block can look at its own source. VI: Markdown đang vẽ, để khối nhìn được nguồn của chính nó.
const Source = createContext('');

// The text of a hast node, as it is shown. VI: Chữ của một node hast, đúng như đang hiện.
const textOf = (node: unknown): string => {
   const { type, value, children } = node as { type: string; value?: string; children?: unknown[] };
   return type === 'text' ? (value ?? '') : (children ?? []).map(textOf).join('');
};

// The diagrams drawn so far, by theme and source, so a chat that is drawn again shows them at once.
// VI: Các sơ đồ đã vẽ, theo theme và mã nguồn, để chat được vẽ lại thì hiện chúng ngay.
const diagrams = new Map<string, Diagram | undefined>();
const MOST_DIAGRAMS = 100;

// The diagram of a Mermaid block; `failed` when it cannot be drawn and the block keeps showing its source.
// VI: Sơ đồ của một khối Mermaid; `failed` khi không vẽ được và khối vẫn hiện mã nguồn.
function useDiagram(code: string | undefined) {
   const dark = useApp((state) => state.dark);
   const key = `${dark}\n${code}`;
   const [, redraw] = useState(0);
   useEffect(() => {
      if (code === undefined || diagrams.has(key)) return;
      let shown = true;
      void api.app
         .diagram(code, dark)
         .catch(() => undefined)
         .then((diagram) => {
            if (diagrams.size >= MOST_DIAGRAMS) diagrams.delete(diagrams.keys().next().value!);
            diagrams.set(key, diagram);
            if (shown) redraw((count) => count + 1);
         });
      return () => void (shown = false);
   }, [key]);
   const diagram = code === undefined ? undefined : diagrams.get(key);
   return { diagram, failed: code !== undefined && !diagram && diagrams.has(key) };
}

const blockButton = 'inline-flex h-6 items-center justify-center gap-1 rounded-md px-1.5 text-[12px] text-muted-foreground hover:bg-foreground/8 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring';

// Changes a diagram or a formula to its source and back. VI: Đổi sơ đồ hoặc công thức sang mã nguồn và ngược lại.
function SourceButton({ source, onChange }: { source: boolean; onChange: (source: boolean) => void }) {
   const say = useSay();
   const label = source ? say({ vi: 'Xem bản vẽ', en: 'Show drawing' }) : say({ vi: 'Xem mã nguồn', en: 'Show source' });
   return (
      <button type="button" data-show-source aria-label={label} title={label} onClick={() => onChange(!source)} className={cn(blockButton, 'w-6 px-0')}>
         {source ? <Workflow className="size-3.5" /> : <Code className="size-3.5" />}
      </button>
   );
}

// A formula on lines of its own, with its TeX one click away. rehype-katex leaves the TeX in the <annotation>.
// VI: Công thức đứng riêng dòng, bấm một lần là thấy TeX. rehype-katex để TeX trong <annotation>.
function MathBlock({ node, children, ...props }: ExtraProps & { children?: ReactNode; display?: string }) {
   const [source, setSource] = useState(false);
   const annotation = (one: unknown): string | undefined => {
      const { tagName, children } = one as { tagName?: string; children?: unknown[] };
      return tagName === 'annotation' ? textOf(one) : children?.map(annotation).find((text) => text !== undefined);
   };
   const tex = annotation(node);
   // React's types know no MathML. VI: Kiểu của React không có MathML.
   const drawing = createElement('math', props, children);
   if (props.display !== 'block') return <span title={tex}>{drawing}</span>;
   return (
      <span className="my-2 flex items-start" data-math-block>
         <span className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden py-2 text-[15px]">
            {source ? <code className="font-mono text-[12.5px] whitespace-pre-wrap">{tex}</code> : drawing}
         </span>
         <SourceButton source={source} onChange={setSource} />
      </span>
   );
}

// A fenced or indented block with its buttons: Copy on every block, Run on a shell block that passes
// commandOf. Both act on the text drawn in the block, never on anything else. A closed block is coloured by its
// language, and a Mermaid block is drawn: while the answer is still being written both stay plain text, so they are not
// worked out again at every word.
// VI: Khối có rào hoặc thụt đầu dòng cùng nút của nó: Sao chép ở mọi khối, Chạy ở khối shell qua được commandOf.
// VI: Cả hai chỉ làm việc trên chữ của khối, không trên thứ gì khác. Khối đã đóng được tô màu theo ngôn ngữ, và khối Mermaid
// VI: được vẽ: khi câu trả lời còn đang viết thì cả hai là chữ thường, nên không phải tính lại ở từng chữ.
function CodeBlock({ node }: ExtraProps) {
   const say = useSay();
   const run = useContext(RunCommand);
   const source = useContext(Source);
   const [copied, setCopied] = useState(false);
   const code = node?.children.find((child) => child.type === 'element' && child.tagName === 'code');
   const shown = code ? textOf(code).replace(/\n$/, '') : '';
   const classes = code?.type === 'element' ? code.properties.className : undefined;
   const language = Array.isArray(classes)
      ? String(classes.find((one) => String(one).startsWith('language-')) ?? '').slice(9)
      : undefined;
   const start = node?.position?.start.offset;
   const end = node?.position?.end.offset;
   const fence = start !== undefined && end !== undefined ? fenceOf(source.slice(start, end)) : undefined;
   const command = run && fence ? commandOf({ language, code: shown, ...fence }) : undefined;
   const coloured = useMemo(() => (fence?.closed ? highlighted(shown, language) : shown), [fence?.closed, shown, language]);
   const { diagram, failed } = useDiagram(fence?.closed && language?.toLowerCase() === 'mermaid' ? shown : undefined);
   const [asSource, setAsSource] = useState(false);
   return (
      <div className="my-2 flex items-start rounded-lg bg-foreground/6" data-code-block data-language={language || undefined}>
         {diagram && !asSource ? (
            <div className="min-w-0 flex-1 px-3 py-2">
               <img
                  data-diagram
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(diagram.svg)}`}
                  width={diagram.width}
                  height={diagram.height}
                  alt={say({ vi: 'Sơ đồ Mermaid', en: 'Mermaid diagram' })}
                  className="h-auto max-w-full"
               />
            </div>
         ) : (
            <div className="min-w-0 flex-1">
               {failed && (
                  <p className="px-3 pt-2 text-[12px] text-muted-foreground">
                     {say({ vi: 'Không vẽ được sơ đồ này, nên hiện mã nguồn.', en: 'This diagram could not be drawn, so its source is shown.' })}
                  </p>
               )}
               <pre className="overflow-x-auto px-3 py-2 font-mono text-[12.5px] leading-5">
                  <code>{coloured}</code>
               </pre>
            </div>
         )}
         <div className="flex shrink-0 items-center gap-0.5 p-1">
            {diagram && <SourceButton source={asSource} onChange={setAsSource} />}
            {command !== undefined && (
               <button
                  type="button"
                  data-run-command
                  aria-label={say({ vi: 'Chạy lệnh trong terminal', en: 'Run in terminal' })}
                  title={say({ vi: 'Chạy lệnh trong terminal', en: 'Run in terminal' })}
                  onClick={() => run?.(command)}
                  className={cn(blockButton, 'font-medium text-foreground')}
               >
                  <Play className="size-3" />
                  {say({ vi: 'Chạy', en: 'Run' })}
               </button>
            )}
            <button
               type="button"
               data-copy-command
               aria-label={say({ vi: 'Sao chép', en: 'Copy' })}
               title={copied ? say({ vi: 'Đã sao chép', en: 'Copied' }) : say({ vi: 'Sao chép', en: 'Copy' })}
               onClick={() => {
                  void navigator.clipboard.writeText(shown);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
               }}
               className={cn(blockButton, 'w-6 px-0')}
            >
               {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </button>
         </div>
      </div>
   );
}

type MarkdownNode = {
   type: string;
   tagName?: string;
   value?: string;
   properties?: Record<string, unknown>;
   children?: MarkdownNode[];
   position?: { start: { offset?: number }; end: { offset?: number } };
};

const linkNode = (value: string, target: string): MarkdownNode => ({
   type: 'element',
   tagName: 'a',
   properties: { href: '#', dataChatTarget: target },
   children: [{ type: 'text', value }],
});

// Work on the rendered tree so emphasis, tables and inline code keep their formatting. Fenced code, existing
// link labels, and other schemes never get scanned as prose. Synthetic hrefs keep browser navigation inert.
// VI: Duyệt cây hiển thị để giữ định dạng chữ nhấn mạnh, bảng và code nội tuyến. Không dò khối code, nhãn
// VI: link có sẵn hay scheme khác như văn bản. Href thay thế không điều hướng trình duyệt.
function chatLinks() {
   return (tree: MarkdownNode, file: { value: unknown }) => {
      const source = String(file.value);
      const walk = (parent: MarkdownNode): void => {
         parent.children = parent.children?.flatMap((node) => {
            if (node.tagName === 'pre') return [node];
            if (node.tagName === 'a') {
               const href = node.properties?.href;
               let target = typeof href === 'string' && chatWebUrl(href) ? href : '';
               if (!target && typeof href === 'string') {
                  try {
                     const decoded = chatHrefFile(decodeURIComponent(href));
                     if (chatFileOf(decoded, true)) target = decoded;
                  } catch {
                     // Invalid escapes leave the label inert. VI: Mã thoát sai khiến nhãn chỉ hiển thị chữ.
                  }
               }
               node.properties = { href: '#', dataChatTarget: target };
            } else if (node.tagName === 'code' && !String(node.properties?.className ?? '').includes('language-math')) {
               const value = textOf(node);
               if (chatFileOf(value) || chatWebUrl(value)) node.children = [linkNode(value, value.trim())];
            } else if (node.type === 'text' && node.value) {
               const raw = source.slice(node.position?.start.offset, node.position?.end.offset);
               const unescape = (value: string) => value.replace(/\\([!-/:-@[-\x60{-~])/g, '$1');
               const fromSource = raw !== node.value && unescape(raw) === node.value;
               const value = fromSource ? raw : node.value;
               const plain = (part: string): MarkdownNode => ({ type: 'text', value: fromSource ? unescape(part) : part });
               const children: MarkdownNode[] = [];
               let end = 0;
               for (const { start, target } of chatTextLinks(value)) {
                  children.push(plain(value.slice(end, start)), linkNode(target, target));
                  end = start + target.length;
               }
               if (end) return [...children, plain(value.slice(end))];
            } else {
               // A formula alone in its paragraph is written on one line as often as on three, and stands apart either way.
               // VI: Công thức đứng một mình trong đoạn được viết trên một dòng cũng nhiều như trên ba dòng, và đều đứng riêng.
               const only = node.tagName === 'p' && node.children?.length === 1 ? node.children[0] : undefined;
               const classes = only?.properties?.className;
               if (Array.isArray(classes) && classes.includes('math-inline')) classes.push('math-display');
               walk(node);
            }
            return [node];
         });
      };
      walk(tree);
   };
}

// Bots named with `@` in a group chat, in colour; code and links are left as they are.
// VI: Bot được nhắc bằng `@` trong group chat thì có màu; code và link giữ nguyên.
function mentions(names: string[]) {
   return (tree: MarkdownNode) => {
      const walk = (parent: MarkdownNode): void => {
         parent.children = parent.children?.flatMap((node) => {
            if (node.tagName === 'pre' || node.tagName === 'code' || node.tagName === 'a') return [node];
            if (node.type !== 'text' || !node.value) return walk(node), [node];
            const { value } = node;
            let end = 0;
            const parts = mentionsAt(value, names).flatMap((one) => {
               const before = { type: 'text', value: value.slice(end, one.start) };
               end = one.end;
               return [before, { type: 'element', tagName: 'span', properties: { className: ['font-medium', 'text-unread'], dataMention: one.name }, children: [{ type: 'text', value: value.slice(one.start, one.end) }] }];
            });
            return end ? [...parts, { type: 'text', value: value.slice(end) }] : [node];
         });
      };
      if (names.length) walk(tree);
   };
}
const NOBODY: string[] = [];

function Link({ node, children }: ExtraProps & { children?: ReactNode }) {
   const scope = useContext(OpenFile);
   const folder = useContext(FileFolder);
   const lang = useApp((state) => state.lang);
   const target = node?.properties.dataChatTarget;
   const web = typeof target === 'string' && chatWebUrl(target);
   if (typeof target !== 'string' || !target || (!web && !scope)) return <span data-inert-link>{children}</span>;
   return (
      <a
         href="#"
         title={target}
         onAuxClick={(event) => event.preventDefault()}
         onClick={(event) => {
            event.preventDefault();
            if (web) api.app.openLink(web.href);
            else if (scope) {
               const bounds = event.currentTarget.getBoundingClientRect();
               const file = folder && !/^(?:[\\/~]|[a-z]:)/i.test(target) ? `${folder}/${target}` : target;
               void api.files.openChatFile(scope, file, lang, bounds.left, bounds.bottom).then((tab) => {
                  if (tab) openContentTab(scope, { contentType: 'file', ...tab });
               }, showProblem);
            }
         }}
         className="break-all text-unread underline underline-offset-2"
      >
         {children}
      </a>
   );
}

const components: Components = {
   a: Link,
   p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
   ul: ({ children }) => <ul className="my-2 list-disc pl-5">{children}</ul>,
   ol: ({ children }) => <ol className="my-2 list-decimal pl-5">{children}</ol>,
   li: ({ children }) => <li className="my-0.5">{children}</li>,
   h1: ({ children }) => <h3 className="mt-4 mb-2 text-[16px] font-semibold">{children}</h3>,
   h2: ({ children }) => <h3 className="mt-4 mb-2 text-[15px] font-semibold">{children}</h3>,
   h3: ({ children }) => <h4 className="mt-3 mb-1.5 text-[14px] font-semibold">{children}</h4>,
   blockquote: ({ children }) => (
      <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">
         {children}
      </blockquote>
   ),
   pre: CodeBlock,
   ...({ math: MathBlock } as Components),
   code: ({ children }) => (
      <code className="rounded bg-foreground/8 px-1 py-px font-mono text-[12.5px]">{children}</code>
   ),
   table: ({ children }) => (
      <div className="my-2 overflow-x-auto">
         <table className="border-collapse text-[13px]">{children}</table>
      </div>
   ),
   th: ({ children }) => (
      <th className="border border-border px-2 py-1 text-left font-semibold">{children}</th>
   ),
   td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
   hr: () => <hr className="my-3 border-border" />,
   img: ({ alt }) => <span className="text-muted-foreground">[{alt || 'image'}]</span>,
};

// One message that fails to draw shows as its plain text instead of taking the whole page down with it; a new text
// tries Markdown again.
// VI: Một tin vẽ lỗi thì hiện chữ thường của nó thay vì kéo cả trang sập theo; chữ mới thì thử vẽ Markdown lại.
class PlainOnError extends Component<{ text: string; children: ReactNode }, { failed: boolean }> {
   state = { failed: false };
   static getDerivedStateFromError() {
      return { failed: true };
   }
   componentDidUpdate(before: { text: string }) {
      if (this.state.failed && before.text !== this.props.text) this.setState({ failed: false });
   }
   render() {
      return this.state.failed ? <div className="whitespace-pre-wrap" data-markdown-failed>{this.props.text}</div> : this.props.children;
   }
}

// KaTeX writes MathML, which Chromium draws without a stylesheet or fonts of KaTeX's own; TeX that is wrong shows as it was
// written. Links and HTML inside TeX stay off (`trust`, KaTeX's default).
// VI: KaTeX ghi MathML, Chromium vẽ được mà không cần stylesheet hay font riêng của KaTeX; TeX sai thì hiện đúng như đã viết.
// VI: Link và HTML trong TeX vẫn bị tắt (`trust`, mặc định của KaTeX).
const TEX = { output: 'mathml', strict: false, errorColor: 'inherit' } as const;

export const Markdown = memo(function Markdown({ text: answer, names = NOBODY }: { text: string; names?: string[] }) {
   const { text, single } = useMemo(() => mathOf(answer), [answer]);
   return (
      <div className="min-w-0 break-words select-text">
         <PlainOnError text={text}>
            <Source.Provider value={text}>
               <ReactMarkdown
                  remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: single }]]}
                  rehypePlugins={[chatLinks, [mentions, names], [rehypeKatex, TEX]]}
                  components={components}
                  skipHtml
               >
                  {text}
               </ReactMarkdown>
            </Source.Provider>
         </PlainOnError>
      </div>
   );
});
