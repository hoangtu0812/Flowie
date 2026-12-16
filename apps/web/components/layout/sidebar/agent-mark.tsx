import { withBasePath } from '@/lib/base-path';
import { cn } from '@/lib/utils';

/**
 * The mark of a coding agent as its maker draws it (public/agents, from Lobe Icons, MIT), named as
 * Flowie Desktop names the agents. A plain terminal, or an agent the website does not know yet, gets
 * the terminal mark rather than nothing.
 * VI: Logo của một coding agent đúng như nhà sản xuất vẽ (public/agents, lấy từ Lobe Icons, MIT), theo
 * tên Flowie Desktop đặt cho agent. Terminal thường, hoặc agent website chưa biết, dùng dấu terminal thay
 * vì để trống.
 */
const LABELS: Record<string, string> = {
   claude: 'Claude Code',
   codex: 'Codex',
   antigravity: 'Antigravity',
};

export function AgentMark({ agent, className }: { agent: string; className?: string }) {
   const label = LABELS[agent];
   if (label) {
      return (
         // eslint-disable-next-line @next/next/no-img-element -- a 16 px SVG has nothing to optimise. VI: SVG 16 px không có gì để tối ưu.
         <img
            src={withBasePath(`/agents/${agent}.svg`)}
            alt={label}
            width={16}
            height={16}
            className={cn('size-4 shrink-0', className)}
         />
      );
   }
   return (
      <span
         role="img"
         aria-label="Terminal"
         className={cn(
            'border-border bg-accent text-foreground inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border',
            className
         )}
      >
         <svg viewBox="0 0 24 24" className="size-3">
            <path fill="none" stroke="currentColor" strokeWidth="2.4" d="M5 7l5 5-5 5M12 17h7" />
         </svg>
      </span>
   );
}
