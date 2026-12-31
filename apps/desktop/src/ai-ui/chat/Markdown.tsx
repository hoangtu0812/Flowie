// Chat Markdown renders raw HTML inert and routes web and file clicks through Desktop's main process.
// VI: Markdown trong chat không chạy HTML thô và chuyển thao tác mở web hoặc file qua tiến trình chính.
import { Check, Code, Copy, Network, Play, Workflow } from 'lucide-react';
import { Component, createContext, createElement, memo, useContext, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { chatFileOf, chatHrefFile, chatTextLinks, chatWebUrl, type ChatFile } from '../../ai/chat-links';
import { mathOf } from '../../ai/chat-math';
import { commandOf, diagramKind, fenceOf } from '../../ai/command-block';
import type { Diagram, DiagramLook } from '../../ai/types';
import { api } from '../api';
import { highlighted } from '../highlight';
import { still } from '../motion';
import { openContentTab, showProblem, useApp, useSay } from '../store';
import { cn } from '../ui';

// What runs a command in a terminal, given by the chat only for an answer that is finished. Without
// it (the plan of an approval, an answer still being written) a block has Copy and no Run.
// VI: Thứ chạy lệnh trong terminal, chat chỉ đưa cho câu trả lời đã xong. Không có nó (kế hoạch trong thẻ xin
// VI: quyền, câu trả lời còn đang viết) thì khối chỉ có Sao chép, không có Chạy.
export const RunCommand = createContext<((command: string) => void) | undefined>(undefined);
// The worktree whose files a link opens, resolved by main. VI: Worktree mà link mở file ở đó, do tiến trình chính tra cứu.
export const OpenFile = createContext<string | undefined>(undefined);
// Opens the job a link `#job:<task>` names (pm-room.ts); outside a PM's room such a link is only its words.
// VI: Mở việc mà liên kết `#job:<task>` nêu (pm-room.ts); ngoài phòng PM thì liên kết như vậy chỉ là chữ.
export const OpenJob = createContext<((task: string) => void) | undefined>(undefined);
// The folder of a Markdown file in its tab, which its own relative links start from. VI: Thư mục của file Markdown trong tab, nơi các link tương đối của nó bắt đầu.
export const FileFolder = createContext('');
// A page in a file tile (DTD-2157): where its links open, and what ticks the task written at a place in the text. Without the
// second, tasks are only shown.
// VI: Một trang trong ô file (DTD-2157): link của nó mở ở đâu, và thứ tích việc được viết tại một vị trí trong chữ. Không có thứ hai
// VI: thì việc chỉ để xem.
export type FilePage = { open: (file: ChatFile) => void; tick?: (at: number) => void };
export const InPage = createContext<FilePage | undefined>(undefined);
// The Markdown being drawn, so a block can look at its own source. VI: Markdown đang vẽ, để khối nhìn được nguồn của chính nó.
const Source = createContext('');

// The text of a hast node, as it is shown. VI: Chữ của một node hast, đúng như đang hiện.
const textOf = (node: unknown): string => {
   const { type, value, tagName, properties, children } = node as MarkdownNode;
   if (tagName === 'img') return `[${properties?.alt || 'image'}]`;
   return type === 'text' ? (value ?? '') : (children ?? []).map(textOf).join('');
};

// The theme in use as plain colours, painted to be read back since a variable may hold any CSS colour, mixed or see-through.
// VI: Theme đang dùng dưới dạng màu thuần, vẽ ra rồi đọc lại vì một biến có thể chứa bất kỳ màu CSS nào, kể cả màu trộn hay trong suốt.
function diagramLook(dark: boolean): DiagramLook {
   const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
   const probe = document.body.appendChild(document.createElement('i'));
   const plain = (colour: string) => {
      canvas.fillStyle = dark ? '#000' : '#fff';
      canvas.fillRect(0, 0, 1, 1);
      for (const layer of ['var(--background)', colour]) {
         probe.style.color = layer;
         canvas.fillStyle = getComputedStyle(probe).color;
         canvas.fillRect(0, 0, 1, 1);
      }
      return '#' + [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).map((one) => one.toString(16).padStart(2, '0')).join('');
   };
   const part = (name: string, share: number) => plain(`color-mix(in srgb, var(--${name}) ${share}%, transparent)`);
   const look = {
      dark, still: still(), background: plain('transparent'), node: part('foreground', 5), border: part('foreground', 34), line: plain('var(--muted-foreground)'), text: plain('var(--foreground)'),
      hot: plain('var(--hot)'), start: part('hot', 15), added: plain('var(--added)'), working: plain('var(--agent-working)'), question: plain('var(--agent-question)'), removed: plain('var(--removed)'),
   };
   probe.remove();
   return look;
}

// The diagrams drawn so far, by theme and source, so a chat that is drawn again shows them at once.
// VI: Các sơ đồ đã vẽ, theo theme và mã nguồn, để chat được vẽ lại thì hiện chúng ngay.
const diagrams = new Map<string, Diagram | undefined>();
const MOST_DIAGRAMS = 100;

// The diagram of a Mermaid block; `failed` when it cannot be drawn and the block keeps showing its source.
// VI: Sơ đồ của một khối Mermaid; `failed` khi không vẽ được và khối vẫn hiện mã nguồn.
function useDiagram(code: string | undefined) {
   const dark = useApp((state) => state.dark);
   const theme = useApp((state) => state.theme);
   const look = useMemo(() => (code === undefined ? undefined : diagramLook(dark)), [code === undefined, dark, theme]);
   const key = `${JSON.stringify(look)}\n${code}`;
   const [, redraw] = useState(0);
   useEffect(() => {
      if (code === undefined || !look || diagrams.has(key)) return;
      let shown = true;
      void api.app
         .diagram(code, look)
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
            {source ? <code className="font-mono text-[12px] whitespace-pre-wrap">{tex}</code> : drawing}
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
   const words = (
      <div className="min-w-0 flex-1">
         {failed && (
            <p className="px-3 pt-2 text-[12px] text-muted-foreground">
               {say({ vi: 'Không vẽ được sơ đồ này, nên hiện mã nguồn.', en: 'This diagram could not be drawn, so its source is shown.' })}
            </p>
         )}
         <pre className="overflow-x-auto px-3 py-2 font-mono text-[12px] leading-5">
            <code>{coloured}</code>
         </pre>
      </div>
   );
   const copy = (named?: boolean) => (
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
         className={named ? 'inline-flex h-5 items-center gap-[5px] rounded-[7px] bg-foreground/11 px-[7px] text-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring' : cn(blockButton, 'w-6 px-0')}
      >
         {copied ? <Check className={named ? 'size-3' : 'size-3.5'} /> : <Copy className={named ? 'size-3' : 'size-3.5'} />}
         {named && (copied ? say({ vi: 'Đã chép', en: 'Copied' }) : say({ vi: 'Chép', en: 'Copy' }))}
      </button>
   );
   if (language?.toLowerCase() === 'mermaid') {
      const kind = diagramKind(shown);
      return (
         <div className="chat-card my-2" data-code-block data-language={language}>
            <header>
               <Network className="size-[15px] shrink-0" />
               <b className="font-medium text-foreground">mermaid</b>
               <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{kind}</span>
               {diagram && <SourceButton source={asSource} onChange={setAsSource} />}
               {copy(true)}
            </header>
            <div className="border-t border-border text-foreground">
               {diagram && !asSource ? (
                  <img
                     data-diagram
                     src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(diagram.svg)}`}
                     width={diagram.width}
                     height={diagram.height}
                     alt={say({ vi: 'Sơ đồ Mermaid', en: 'Mermaid diagram' })}
                     className="mx-auto box-content h-auto max-w-[calc(100%-24px)] px-3 py-3.5"
                  />
               ) : words}
            </div>
         </div>
      );
   }
   return (
      <div className="my-2 flex items-start rounded-lg bg-foreground/6" data-code-block data-language={language || undefined}>
         {words}
         <div className="flex shrink-0 items-center gap-0.5 p-1">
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
            {copy()}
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
               let target = typeof href === 'string' && (chatWebUrl(href) || href.startsWith('#job:')) ? href : '';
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

// A column whose every cell is a number, with at most a short unit, is read from the right. One aligned by its author stays so.
// VI: Cột mà mọi ô đều là số, kèm nhiều nhất một đơn vị ngắn, thì canh phải. Cột tác giả đã tự canh thì giữ nguyên.
const NUMBER = /^[-+−~≈<>±$€£₫\s]*\d[\d.,:\s]*(?:%|[\p{L}₫$€£]{1,3})?$/u;
const NOTHING = /^[-–—\s]*$/;
function numberColumns() {
   const all = (node: MarkdownNode, name: string): MarkdownNode[] => (node.children ?? []).flatMap((child) => (child.tagName === name ? [child] : all(child, name)));
   return (tree: MarkdownNode) => {
      for (const table of all(tree, 'table')) {
         const rows = all(table, 'tr').map((row) => (row.children ?? []).filter(({ tagName }) => tagName === 'th' || tagName === 'td'));
         const [head, ...body] = rows;
         head?.forEach((cell, column) => {
            const words = body.map((row) => (row[column] ? textOf(row[column]).trim() : ''));
            if (cell.properties?.align || !words.some((one) => NUMBER.test(one)) || !words.every((one) => NUMBER.test(one) || NOTHING.test(one))) return;
            for (const row of rows) if (row[column]) row[column].properties = { ...row[column].properties, dataNumber: '' };
         });
      }
   };
}
const cellOf = (node: ExtraProps['node']) => ({
   'data-number': node?.properties.dataNumber as string | undefined,
   style: node?.properties.align ? { textAlign: node.properties.align as 'left' | 'center' | 'right' } : undefined,
});

function Link({ node, children }: ExtraProps & { children?: ReactNode }) {
   const scope = useContext(OpenFile);
   const folder = useContext(FileFolder);
   const page = useContext(InPage);
   const lang = useApp((state) => state.lang);
   const target = node?.properties.dataChatTarget;
   const openJob = useContext(OpenJob);
   if (typeof target === 'string' && target.startsWith('#job:')) {
      return openJob ? <button type="button" data-job-link onClick={() => openJob(target.slice(5))} className="rounded font-medium text-hot underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring">{children}</button> : <span data-inert-link>{children}</span>;
   }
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
               const find = (path: string) => api.files.openChatFile(scope, path, lang, bounds.left, bounds.bottom);
               // A path written in a page is as often from the top of the project as from the page's folder.
               // VI: Đường dẫn viết trong trang tính từ gốc dự án cũng nhiều như tính từ thư mục của trang.
               void find(file)
                  .catch((cause) => (file === target ? Promise.reject(cause) : find(target).catch(() => Promise.reject(cause))))
                  .then((tab) => {
                     if (tab) page ? page.open(tab) : openContentTab(scope, { contentType: 'file', ...tab });
                  })
                  .catch(showProblem);
            }
         }}
         data-file-link={web ? undefined : ''}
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
   code: ({ children }) => <code className="chat-word">{children}</code>,
   table: ({ children }) => (
      <div className="my-2 overflow-x-auto">
         <table className="chat-table">{children}</table>
      </div>
   ),
   th: ({ node, children }) => <th {...cellOf(node)}>{children}</th>,
   td: ({ node, children }) => <td {...cellOf(node)}>{children}</td>,
   hr: () => <hr className="my-3 border-border" />,
   img: ({ alt }) => <span className="text-muted-foreground">[{alt || 'image'}]</span>,
};

// Puts each task of a list and its words into a label, up to the first block below them, with where it is written.
// VI: Đưa mỗi việc của danh sách cùng chữ của nó vào một nhãn, tới khối đầu tiên bên dưới, kèm vị trí nó được viết.
const BLOCKS = new Set(['ul', 'ol', 'p', 'pre', 'blockquote', 'table', 'div', 'math']);
function taskLabels() {
   const walk = (node: MarkdownNode) => {
      for (const child of node.children ?? []) walk(child);
      const classes = node.properties?.className;
      if (node.tagName !== 'li' || !Array.isArray(classes) || !classes.includes('task-list-item')) return;
      const first = node.children?.find(({ tagName }) => tagName === 'p' || tagName === 'input');
      const inside = first?.tagName === 'p' ? first : node;
      const all = inside.children ?? [];
      const from = all.findIndex(({ tagName }) => tagName === 'input');
      if (from < 0) return;
      const below = all.findIndex(({ tagName }, index) => index > from && BLOCKS.has(tagName ?? ''));
      const end = below < 0 ? all.length : below;
      const label: MarkdownNode = {
         type: 'element',
         tagName: 'label',
         properties: { dataTask: node.position?.start.offset, dataDone: !!all[from]!.properties?.checked },
         children: [{ type: 'element', tagName: 'span', properties: {}, children: all.slice(from + 1, end) }],
      };
      inside.children = [...all.slice(0, from), label, ...all.slice(end)];
   };
   return walk;
}

function Task({ node, children }: ExtraProps & { children?: ReactNode }) {
   const tick = useContext(InPage)?.tick;
   const at = node?.properties.dataTask as number | undefined;
   return (
      <label>
         <input type="checkbox" checked={!!node?.properties.dataDone} disabled={!tick || at === undefined} onChange={() => tick!(at!)} />
         {children}
      </label>
   );
}

// A heading of a Markdown file: where it starts in the text, which tells apart two of the same name, its level and its words.
// VI: Một đề mục của file Markdown: nó bắt đầu ở đâu trong chữ, nhờ vậy phân biệt được hai đề mục cùng tên, cấp và chữ của nó.
export type Heading = { at: number; level: number; text: string };
// Writes on each heading its place and words, before a formula in it is drawn. The heading of the footnotes is not in the text and gets none.
// VI: Ghi lên mỗi đề mục vị trí và chữ của nó, trước khi công thức trong đó được vẽ. Đề mục của phần chú thích không có trong chữ nên không có.
function markHeadings() {
   const walk = (node: MarkdownNode) => {
      const at = /^h[1-6]$/.test(node.tagName ?? '') ? node.position?.start.offset : undefined;
      const words = at === undefined ? '' : textOf(node).trim();
      if (words) node.properties = { ...node.properties, dataHeading: at, dataWords: words };
      else node.children?.forEach(walk);
   };
   return walk;
}
// The headings of a page that is drawn. VI: Các đề mục của một trang đã vẽ.
export const drawnHeadings = (page: HTMLElement): Heading[] =>
   [...page.querySelectorAll<HTMLElement>('[data-heading]')].map(({ tagName, dataset }) => ({ at: Number(dataset.heading), level: Number(tagName[1]), text: dataset.words! }));
// The same headings from the text alone, for a file shown as its source. ReactMarkdown has no hooks, so it can be called for what its
// plugins see; nothing is drawn.
// shortcut: it holds the window, about 0.6 s for 800,000 characters; read it in main as the colours are when that is felt.
// VI: Cũng các đề mục đó nhưng chỉ từ chữ, cho file đang hiện dạng chữ gốc. ReactMarkdown không có hook nên gọi được để lấy thứ mà các
// VI: plugin của nó thấy; không vẽ gì.
// VI: shortcut: việc này giữ cửa sổ, khoảng 0,6 giây với 800.000 ký tự; khi thấy chậm thì đọc ở tiến trình chính như phần tô màu.
export function headingsOf(source: string): Heading[] {
   const { text, single } = mathOf(source);
   const found: Heading[] = [];
   const collect = () => (tree: MarkdownNode) => {
      const walk = ({ tagName, properties, children }: MarkdownNode): void => {
         if (properties?.dataHeading === undefined) children?.forEach(walk);
         else found.push({ at: Number(properties.dataHeading), level: Number(tagName![1]), text: String(properties.dataWords) });
      };
      walk(tree);
      tree.children = [];
   };
   ReactMarkdown({ children: text, remarkPlugins: remarkPlugins(single), rehypePlugins: [markHeadings, collect], skipHtml: true });
   return found;
}

// A page has headings of its own size; styles.css draws them under `.file-page`. VI: Trang có tiêu đề cỡ riêng; styles.css vẽ chúng dưới `.file-page`.
const plain = (Tag: 'ul' | 'ol' | 'li') => ({ className, children }: { className?: string; children?: ReactNode }) => <Tag className={className}>{children}</Tag>;
const pageComponents: Components = { ...components, h1: 'h1', h2: 'h2', h3: 'h3', ul: plain('ul'), ol: plain('ol'), li: plain('li'), label: Task };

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
const remarkPlugins = (single: boolean): ComponentProps<typeof ReactMarkdown>['remarkPlugins'] => [remarkGfm, [remarkMath, { singleDollarTextMath: single }]];

export const Markdown = memo(function Markdown({ text: answer }: { text: string }) {
   const page = !!useContext(InPage);
   const { text, single } = useMemo(() => mathOf(answer), [answer]);
   return (
      <div className="min-w-0 break-words select-text">
         <PlainOnError text={text}>
            <Source.Provider value={text}>
               <ReactMarkdown
                  remarkPlugins={remarkPlugins(single)}
                  rehypePlugins={page ? [markHeadings, numberColumns, chatLinks, taskLabels, [rehypeKatex, TEX]] : [numberColumns, chatLinks, [rehypeKatex, TEX]]}
                  components={page ? pageComponents : components}
                  skipHtml
               >
                  {text}
               </ReactMarkdown>
            </Source.Provider>
         </PlainOnError>
      </div>
   );
});
