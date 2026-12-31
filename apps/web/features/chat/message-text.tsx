import { messageParts } from './chat-text';

/** The text of a message; see `messageParts` for what is formatted. VI: Chữ của tin nhắn; xem `messageParts` để biết định dạng nào được hiển thị. */
export function MessageText({ content, names }: { content: string; names: string[] }) {
   return (
      <span className="break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
         {messageParts(content, names).map(({ kind, text }, index) => {
            switch (kind) {
               case 'bold':
                  return <strong key={index}>{text}</strong>;
               case 'code':
                  return (
                     <code
                        key={index}
                        className="rounded bg-current/10 px-1 py-px font-mono text-[0.92em]"
                     >
                        {text}
                     </code>
                  );
               case 'link':
                  return (
                     <a
                        key={index}
                        href={text}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2"
                     >
                        {text}
                     </a>
                  );
               case 'mention':
                  return (
                     <span
                        key={index}
                        className="rounded-[5px] bg-indigo-50 px-1 font-medium text-indigo-600 dark:bg-background/50 dark:text-primary"
                     >
                        {text}
                     </span>
                  );
               default:
                  return text;
            }
         })}
      </span>
   );
}
