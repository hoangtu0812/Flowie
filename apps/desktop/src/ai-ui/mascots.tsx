// Bot pictures, after Orca's bot pictures (a mascot on a color, or the person's own image). The eight
// mascots are Flowie's own drawings, not Orca's: one soft body with a face, and what makes each one
// itself (ears, a tuft, a hood…). They are inline SVG, since the pane loads nothing from outside.
// VI: Ảnh bot, theo ảnh bot của Orca (mascot trên nền màu, hoặc ảnh riêng của người dùng). Tám mascot là hình Flowie
// VI: tự vẽ, không lấy của Orca: một thân mềm có khuôn mặt, và chi tiết riêng của từng con (tai, chỏm lông, mũ…). Chúng
// VI: là SVG nhúng sẵn, vì pane không nạp gì từ bên ngoài.
import type { ReactNode } from 'react';
import type { BotPicture } from '../ai/bot-types';
import { cn } from './ui';

const BODY = '#fff4dc';
const LINE = '#b5895c';
const FACE = '#3a2d27';

export const MASCOT_NAMES = ['Mochi', 'Miu', 'Gấu', 'Thỏ', 'Gà con', 'Ếch', 'Cánh cụt', 'Ma nhỏ'];

// The colors Orca offers, in its order. VI: Các màu Orca đưa ra, theo thứ tự của Orca.
export const PICTURE_COLORS: { value: string; vi: string; en: string }[] = [
   { value: '#cfe3f7', vi: 'Trời', en: 'Sky' },
   { value: '#ffffff', vi: 'Trắng', en: 'White' },
   { value: '#e2d9f3', vi: 'Oải hương', en: 'Lavender' },
   { value: '#f3d1dc', vi: 'Hồng', en: 'Pink' },
   { value: '#f8dcc4', vi: 'Đào', en: 'Peach' },
   { value: '#f6e9b8', vi: 'Bơ', en: 'Butter' },
   { value: '#d6ecd2', vi: 'Lá', en: 'Sage' },
   { value: '#cdece6', vi: 'Bạc hà', en: 'Mint' },
   { value: '#c9d3df', vi: 'Đá', en: 'Slate' },
   { value: '#3b4252', vi: 'Than', en: 'Graphite' },
   { value: '#1f2328', vi: 'Mực', en: 'Ink' },
];

const face = (
   <>
      <circle cx="26" cy="40" r="2.6" fill={FACE} />
      <circle cx="38" cy="40" r="2.6" fill={FACE} />
      <circle cx="26.9" cy="39.1" r="0.8" fill="#fff" />
      <circle cx="38.9" cy="39.1" r="0.8" fill="#fff" />
      <ellipse cx="22" cy="45" rx="2.6" ry="1.5" fill="#f4a9a8" opacity="0.7" />
      <ellipse cx="42" cy="45" rx="2.6" ry="1.5" fill="#f4a9a8" opacity="0.7" />
      <path d="M29.6 45.2q2.4 2 4.8 0" stroke={FACE} strokeWidth="1.4" fill="none" strokeLinecap="round" />
   </>
);
const body = (fill = BODY) => (
   <path d="M10 66C10 38 19 22 32 22S54 38 54 66Z" fill={fill} stroke={LINE} strokeWidth="2.2" />
);

// What sits behind or on top of the body for each mascot. VI: Phần nằm sau hay trên thân của từng mascot.
const PARTS: { back?: ReactNode; front?: ReactNode; fill?: string }[] = [
   {},
   {
      back: (
         <>
            <path d="M17 33 L19 16 L29 25Z" fill={BODY} stroke={LINE} strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M47 33 L45 16 L35 25Z" fill={BODY} stroke={LINE} strokeWidth="2.2" strokeLinejoin="round" />
         </>
      ),
   },
   {
      back: (
         <>
            <circle cx="18" cy="26" r="6.5" fill={BODY} stroke={LINE} strokeWidth="2.2" />
            <circle cx="46" cy="26" r="6.5" fill={BODY} stroke={LINE} strokeWidth="2.2" />
         </>
      ),
   },
   {
      back: (
         <>
            <ellipse cx="24" cy="14" rx="4.5" ry="12" fill={BODY} stroke={LINE} strokeWidth="2.2" />
            <ellipse cx="40" cy="14" rx="4.5" ry="12" fill={BODY} stroke={LINE} strokeWidth="2.2" />
         </>
      ),
   },
   {
      front: <path d="M30 22c-1-5 1-8 3-9-1 3 1 5 2 7" fill={BODY} stroke={LINE} strokeWidth="2" strokeLinecap="round" />,
      fill: '#ffe9a8',
   },
   {
      back: (
         <>
            <circle cx="23" cy="27" r="6" fill="#d8efc9" stroke={LINE} strokeWidth="2.2" />
            <circle cx="41" cy="27" r="6" fill="#d8efc9" stroke={LINE} strokeWidth="2.2" />
         </>
      ),
      fill: '#d8efc9',
   },
   {
      front: (
         <path
            d="M14 40C14 28 22 22 32 22S50 28 50 40C46 34 40 33 32 36C24 33 18 34 14 40Z"
            fill="#55606e"
            stroke={LINE}
            strokeWidth="2.2"
         />
      ),
   },
   {
      front: <path d="M10 66l5-4 5 4 6-4 6 4 6-4 6 4 5-4 5 4" fill="none" stroke={LINE} strokeWidth="2.2" />,
      fill: '#ffffff',
   },
];

export function Mascot({ index, className }: { index: number; className?: string }) {
   const part = PARTS[((index % PARTS.length) + PARTS.length) % PARTS.length];
   return (
      <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
         {part.back}
         {body(part.fill)}
         {part.front}
         {face}
      </svg>
   );
}

// A bot's picture at any size: its own image, or its mascot on its color.
// VI: Ảnh của bot ở mọi cỡ: ảnh riêng, hoặc mascot trên màu nền của nó.
export function BotPictureView({
   picture,
   url,
   className,
   label,
}: {
   picture?: BotPicture;
   url?: string;
   className?: string;
   label?: string;
}) {
   return (
      <span
         role="img"
         aria-label={label}
         data-bot-picture={url ? 'image' : (picture?.mascot ?? 0)}
         className={cn('inline-flex shrink-0 items-end justify-center overflow-hidden rounded-[28%]', className)}
         style={{ background: picture?.color ?? PICTURE_COLORS[0].value }}
      >
         {url ? (
            <img src={url} alt="" className="size-full object-cover" />
         ) : (
            <Mascot index={picture?.mascot ?? 0} className="size-[92%]" />
         )}
      </span>
   );
}
