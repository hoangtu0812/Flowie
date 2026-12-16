// The agent's words as Markdown, drawn as React elements: raw HTML in them is never run or inserted,
// and links open in the person's browser only when they are http(s).
// VI: Lời của agent dạng Markdown, vẽ thành phần tử React: HTML thô bên trong không bao giờ được chạy hay
// VI: chèn vào, và liên kết chỉ mở bằng trình duyệt khi là http(s).
import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from '../api';

const components: Components = {
   a: ({ href, children }) => (
      <a
         href={href}
         onClick={(event) => {
            event.preventDefault();
            if (href && /^https?:\/\//i.test(href)) api.app.openLink(href);
         }}
         className="text-unread underline-offset-2 hover:underline"
      >
         {children}
      </a>
   ),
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
   pre: ({ children }) => (
      <pre className="my-2 overflow-x-auto rounded-lg bg-foreground/6 px-3 py-2 font-mono text-[12.5px] leading-5 [&_code]:bg-transparent [&_code]:p-0">
         {children}
      </pre>
   ),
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

export const Markdown = memo(function Markdown({ text }: { text: string }) {
   return (
      <div className="min-w-0 break-words select-text">
         <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
            {text}
         </ReactMarkdown>
      </div>
   );
});
