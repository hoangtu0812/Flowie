import { cn } from '@/lib/utils';

/**
 * Issue identifier with a frame by type: Epic purple with gold sparkles, Bug red, Task none.
 * VI: Mã issue có khung theo loại: Epic tím kèm sao vàng, Bug đỏ, Task thường không khung.
 */
export function IssueIdBadge({
   identifier,
   issueType,
   className,
}: {
   identifier: string;
   issueType?: string | null;
   className?: string;
}) {
   const epic = issueType === 'EPIC';
   const bug = issueType === 'BUG';
   return (
      <span
         data-slot="issue-id"
         title={epic ? 'Epic' : bug ? 'Bug' : undefined}
         className={cn(
            'inline-flex items-center gap-0.5 rounded px-1 border border-transparent',
            epic && 'border-purple-500 bg-purple-500/10 text-purple-600 dark:text-purple-300',
            bug && 'border-red-500 bg-red-500/10 text-red-600 dark:text-red-400',
            className
         )}
      >
         {identifier}
         {epic && (
            <span aria-hidden className="text-amber-400 text-[10px] leading-none">
               ✦
            </span>
         )}
      </span>
   );
}
