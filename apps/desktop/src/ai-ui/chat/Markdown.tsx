// The agent's words as Markdown, drawn as React elements: raw HTML in them is never run or inserted,
// and links open in the person's browser only when they are http(s); any other link is offered to OpenFile
// when the place drawing it gives one (a bot item opens files of the bot's home).
// VI: Lời của agent dạng Markdown, vẽ thành phần tử React: HTML thô bên trong không bao giờ được chạy hay
// VI: chèn vào, và liên kết chỉ mở bằng trình duyệt khi là http(s); link khác được đưa cho OpenFile khi nơi vẽ
// VI: có đưa (item của bot mở file trong nhà bot).
import { Check, Copy, Play } from 'lucide-react';
import { Component, createContext, memo, useContext, useState, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { commandOf, fenceOf } from '../../ai/command-block';
import { api } from '../api';
import { useSay } from '../store';
import { cn } from '../ui';

// What runs a command in a terminal, given by the chat only for an answer that is finished. Without
// it (the plan of an approval, an answer still being written) a block has Copy and no Run.
// VI: Thứ chạy lệnh trong terminal, chat chỉ đưa cho câu trả lời đã xong. Không có nó (kế hoạch trong thẻ xin
// VI: quyền, câu trả lời còn đang viết) thì khối chỉ có Sao chép, không có Chạy.
export const RunCommand = createContext<((command: string) => void) | undefined>(undefined);
// What opens a link that is not http(s), given by a place whose links may name files. VI: Thứ mở link không phải http(s), do nơi có link chỉ tới file đưa.
export const OpenFile = createContext<((href: string) => void) | undefined>(undefined);
// The Markdown being drawn, so a block can look at its own source. VI: Markdown đang vẽ, để khối nhìn được nguồn của chính nó.
const Source = createContext('');

// The text of a hast node, as it is shown. VI: Chữ của một node hast, đúng như đang hiện.
const textOf = (node: unknown): string => {
   const { type, value, children } = node as { type: string; value?: string; children?: unknown[] };
   return type === 'text' ? (value ?? '') : (children ?? []).map(textOf).join('');
};

// A fenced or indented block with its buttons: Copy on every block, Run on a shell block that passes
// commandOf. Both act on the text drawn in the block, never on anything else.
// VI: Khối có rào hoặc thụt đầu dòng cùng nút của nó: Sao chép ở mọi khối, Chạy ở khối shell qua được commandOf.
// VI: Cả hai chỉ làm việc trên chữ đang vẽ trong khối, không trên thứ gì khác.
function CodeBlock({ node, children }: ExtraProps & { children?: React.ReactNode }) {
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
   const command =
      run && start !== undefined && end !== undefined
         ? commandOf({ language, code: shown, ...fenceOf(source.slice(start, end)) })
         : undefined;
   const button = 'inline-flex h-6 items-center justify-center gap-1 rounded-md px-1.5 text-[12px] text-muted-foreground hover:bg-foreground/8 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring';
   return (
      <div className="my-2 flex items-start rounded-lg bg-foreground/6" data-code-block data-language={language || undefined}>
         <pre className="min-w-0 flex-1 overflow-x-auto px-3 py-2 font-mono text-[12.5px] leading-5 [&_code]:bg-transparent [&_code]:p-0">
            {children}
         </pre>
         <div className="flex shrink-0 items-center gap-0.5 p-1">
            {command !== undefined && (
               <button
                  type="button"
                  data-run-command
                  aria-label={say({ vi: 'Chạy lệnh trong terminal', en: 'Run in terminal' })}
                  title={say({ vi: 'Chạy lệnh trong terminal', en: 'Run in terminal' })}
                  onClick={() => run?.(command)}
                  className={cn(button, 'font-medium text-foreground')}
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
               className={cn(button, 'w-6 px-0')}
            >
               {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </button>
         </div>
      </div>
   );
}

// A drive-letter path ("C:\bots\a.md", "C:/bots/a.md") or a file: URL would be dropped as an unknown scheme by
// the default transform. It is kept, encoded, behind this fragment instead, so the anchor never carries a file: or
// drive scheme and only OpenFile ever sees the path; every other link goes through the default transform.
// VI: Đường dẫn có ổ đĩa ("C:\bots\a.md", "C:/bots/a.md") hay URL file: sẽ bị transform mặc định bỏ vì là scheme lạ.
// VI: Thay vào đó nó được giữ, đã mã hoá, sau fragment này, để thẻ a không bao giờ mang scheme file: hay ổ đĩa và chỉ
// VI: OpenFile thấy đường dẫn; mọi link khác qua transform mặc định.
const FILE_HREF = '#flowie-file=';
// An agent's text is untrusted, so encoding or decoding a link never throws: a link that cannot be read is no link.
// VI: Chữ của agent không đáng tin, nên mã hoá hay giải mã link không bao giờ ném lỗi: link không đọc được thì không là link.
const coded = (text: string, code: (text: string) => string) => {
   try {
      return code(text);
   } catch {
      return '';
   }
};
const urlOf = (url: string) =>
   /^(file:|[a-z]:[\\/])/i.test(url) ? coded(url, (text) => FILE_HREF + encodeURIComponent(text)) : defaultUrlTransform(url);

// A link the person can follow, or plain text when there is nowhere to go (a dropped scheme, a malformed path).
// VI: Link người dùng bấm được, hoặc chữ thường khi không có nơi để tới (scheme bị bỏ, đường dẫn hỏng).
function Link({ href, children }: { href?: string; children?: React.ReactNode }) {
   const open = useContext(OpenFile);
   const target = href?.startsWith(FILE_HREF) ? coded(href.slice(FILE_HREF.length), decodeURIComponent) : href;
   if (!target) return <span data-inert-link>{children}</span>;
   return (
      <a
         href={href}
         onClick={(event) => {
            event.preventDefault();
            if (target && /^https?:\/\//i.test(target)) api.app.openLink(target);
            else if (target) open?.(target);
         }}
         className="text-unread underline-offset-2 hover:underline"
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

export const Markdown = memo(function Markdown({ text }: { text: string }) {
   return (
      <div className="min-w-0 break-words select-text">
         <PlainOnError text={text}>
            <Source.Provider value={text}>
               <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} urlTransform={urlOf} skipHtml>
                  {text}
               </ReactMarkdown>
            </Source.Provider>
         </PlainOnError>
      </div>
   );
});
