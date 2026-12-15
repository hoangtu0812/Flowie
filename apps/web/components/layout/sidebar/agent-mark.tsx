import { cn } from '@/lib/utils';

/**
 * The mark of a coding agent in its brand colour, as Flowie Desktop names the agents. An agent the
 * website does not know yet gets the terminal mark rather than nothing.
 * VI: Dấu của một coding agent theo màu thương hiệu, theo tên Flowie Desktop đặt cho agent. Agent mà
 * VI: website chưa biết thì dùng dấu terminal thay vì để trống.
 */
const MARKS: Record<string, { label: string; box: string; mark: React.ReactNode }> = {
   claude: {
      label: 'Claude Code',
      box: 'bg-[#d97757] text-white',
      mark: (
         <path
            fill="currentColor"
            d="M12 2l1.6 6.4L20 7l-4.8 4.6L20 17l-6.4-1.4L12 22l-1.6-6.4L4 17l4.8-5.4L4 7l6.4 1.4z"
         />
      ),
   },
   codex: {
      label: 'Codex',
      box: 'bg-[#111] text-white',
      mark: (
         <g fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z" />
            <path d="M12 8v8M8.5 10l7 4M15.5 10l-7 4" />
         </g>
      ),
   },
   antigravity: {
      label: 'Antigravity',
      box: 'bg-gradient-to-br from-[#4285f4] to-[#a142f4] text-white',
      mark: <path fill="currentColor" d="M12 3l8 18h-4l-4-9-4 9H4z" />,
   },
   terminal: {
      label: 'Terminal',
      box: 'border border-border bg-accent text-foreground',
      mark: <path fill="none" stroke="currentColor" strokeWidth="2.4" d="M5 7l5 5-5 5M12 17h7" />,
   },
};

export function AgentMark({ agent, className }: { agent: string; className?: string }) {
   const { label, box, mark } = MARKS[agent] ?? MARKS.terminal;
   return (
      <span
         role="img"
         aria-label={label}
         className={cn(
            'inline-flex size-4 shrink-0 items-center justify-center rounded-[4px]',
            box,
            className
         )}
      >
         <svg viewBox="0 0 24 24" className="size-3">
            {mark}
         </svg>
      </span>
   );
}
