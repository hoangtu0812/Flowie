// What every Settings page is drawn with: a rounded card of divided rows, each row a title, a grey description and
// its control, and Orca's switch. VI: Những khối mọi trang Settings dùng: thẻ bo góc gồm các dòng có vạch ngăn, mỗi dòng
// VI: có tiêu đề, mô tả xám và điều khiển của nó, cùng công tắc kiểu Orca.
import type { ReactNode } from 'react';
import { cn } from './ui';

export type Words = { vi: string; en: string };

export const CARD = 'flex flex-col divide-y divide-border rounded-[10px] border border-border';
export const ROW = 'flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3';
export const FIELD = 'h-7 rounded-md border border-border bg-background px-1.5 text-xs';

export function Heading({ title, count, about, children }: { title: string; count?: number; about?: string; children?: ReactNode }) {
   return (
      <div className="mt-4 flex items-center gap-2">
         <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
               <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
               {count !== undefined && <span className="rounded-full bg-foreground/8 px-1.5 text-2xs text-muted-foreground">{count}</span>}
            </div>
            {about && <p className="m-0 text-[12.5px] text-muted-foreground">{about}</p>}
         </div>
         {children}
      </div>
   );
}

export function Row({ icon, title, about, children }: { icon?: ReactNode; title: ReactNode; about?: ReactNode; children?: ReactNode }) {
   return (
      <div className={ROW}>
         {icon}
         <div className="min-w-[180px] flex-1">
            <b>{title}</b>
            {about && <div className="text-[12.5px] text-muted-foreground">{about}</div>}
         </div>
         {children}
      </div>
   );
}

export function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }) {
   return (
      <button
         type="button"
         role="switch"
         aria-checked={on}
         aria-label={label}
         disabled={disabled}
         onClick={() => onChange(!on)}
         className={cn(
            'relative h-5 w-[34px] shrink-0 rounded-full transition-colors disabled:opacity-45',
            on ? 'bg-primary' : 'bg-foreground/15'
         )}
      >
         <span className={cn('absolute top-[3px] size-[14px] rounded-full bg-background transition-all', on ? 'left-[17px]' : 'left-[3px]')} />
      </button>
   );
}

// One choice of a few, side by side. VI: Chọn một trong vài giá trị, đặt cạnh nhau.
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
   return (
      <div role="radiogroup" aria-label={label} className="flex shrink-0 rounded-md border border-border p-0.5">
         {options.map((one) => (
            <button
               key={one.value}
               type="button"
               role="radio"
               aria-checked={value === one.value}
               onClick={() => onChange(one.value)}
               className={cn('h-6 rounded px-2 text-xs', value === one.value ? 'bg-foreground/12' : 'text-muted-foreground hover:text-foreground')}
            >
               {one.label}
            </button>
         ))}
      </div>
   );
}

// Words in `backticks` shown as code, as prototype v3 writes commands. VI: Chữ trong `dấu huyền` hiện thành mã, như prototype v3 ghi lệnh.
export function withCode(text: string) {
   return text.split(/`([^`]+)`/).map((part, index) =>
      index % 2 ? (
         <code key={index} className="font-mono text-[12px] text-foreground/85">
            {part}
         </code>
      ) : (
         part
      )
   );
}
