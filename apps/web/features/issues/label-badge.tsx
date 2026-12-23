import { Badge } from '@/components/ui/badge';
import { LabelInterface } from '@/types/labels';

export function LabelBadge({ label }: { label: LabelInterface[] }) {
   return (
      <>
         {label.map((l) => (
            <Badge
               key={l.id}
               variant="outline"
               title={l.name}
               className="gap-1.5 rounded-full text-muted-foreground bg-background max-w-full min-w-0 shrink"
            >
               <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: l.color }}
                  aria-hidden="true"
               ></span>
               <span className="truncate">{l.name}</span>
            </Badge>
         ))}
      </>
   );
}
