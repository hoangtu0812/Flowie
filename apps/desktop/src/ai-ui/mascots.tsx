// Bot pictures, after Orca's bot pictures (a mascot on a color, or the person's own image). The eight
// mascots are Flowie's own drawings, not Orca's: each has its own body, light and shade, and face, and
// its face changes with the mood of its chat (bot-mood.ts). They are inline SVG, since the pane loads
// nothing from outside; the movement is CSS in styles.css, driven by `data-mood` and `data-motion`.
// VI: Ảnh bot, theo ảnh bot của Orca (mascot trên nền màu, hoặc ảnh riêng của người dùng). Tám mascot là hình Flowie
// VI: tự vẽ, không lấy của Orca: mỗi con có thân, ánh sáng, bóng đổ và khuôn mặt riêng, và mặt đổi theo trạng thái
// VI: chat của nó (bot-mood.ts). Chúng là SVG nhúng sẵn, vì pane không nạp gì từ bên ngoài; chuyển động là CSS trong
// VI: styles.css, theo `data-mood` và `data-motion`.
import { useId, type ReactNode } from 'react';
import type { BotPicture } from '../ai/bot-types';
import type { BotMood } from './bot-mood';
import { cn } from './ui';

const INK = '#2b211d';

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

// ── Face ─────────────────────────────────────────────────────────────────────────────────────────
// One eye for each mood. Rest: round with a glint. Thinking: glancing up and aside. Working: squinting
// under a lid. Waiting: wide, two glints. Done: a happy arc. Failed: a cross.
// VI: Một mắt cho mỗi trạng thái. Nghỉ: tròn có đốm sáng. Suy nghĩ: liếc lên và sang bên. Làm việc: nheo dưới mí.
// VI: Chờ: mở to, hai đốm sáng. Xong: vòng cung vui. Lỗi: chữ thập.
function Eye({ cx, cy, r, mood, ink }: { cx: number; cy: number; r: number; mood: BotMood; ink: string }) {
   const stroke = Math.max(1.5, r * 0.66);
   if (mood === 'done')
      return (
         <path
            d={`M${cx - r} ${cy + r * 0.45}Q${cx} ${cy - r * 1.15} ${cx + r} ${cy + r * 0.45}`}
            fill="none"
            stroke={ink}
            strokeWidth={stroke}
            strokeLinecap="round"
         />
      );
   if (mood === 'failed') {
      const k = r * 0.8;
      return (
         <path
            d={`M${cx - k} ${cy - k}L${cx + k} ${cy + k}M${cx + k} ${cy - k}L${cx - k} ${cy + k}`}
            fill="none"
            stroke={ink}
            strokeWidth={stroke}
            strokeLinecap="round"
         />
      );
   }
   if (mood === 'working')
      return (
         <>
            <path d={`M${cx - r} ${cy - r * 0.1}A${r} ${r} 0 0 0 ${cx + r} ${cy - r * 0.1}Z`} fill={ink} />
            <circle cx={cx - r * 0.3} cy={cy + r * 0.25} r={r * 0.26} fill="#fff" />
         </>
      );
   if (mood === 'waiting') {
      const big = r * 1.22;
      return (
         <>
            <circle cx={cx} cy={cy} r={big} fill={ink} />
            <circle cx={cx - big * 0.3} cy={cy - big * 0.35} r={big * 0.36} fill="#fff" />
            <circle cx={cx + big * 0.38} cy={cy + big * 0.36} r={big * 0.17} fill="#fff" />
         </>
      );
   }
   const x = mood === 'thinking' ? cx + r * 0.32 : cx;
   const y = mood === 'thinking' ? cy - r * 0.32 : cy;
   return (
      <>
         <circle cx={x} cy={y} r={r} fill={ink} />
         <circle cx={x - r * 0.3} cy={y - r * 0.36} r={r * 0.34} fill="#fff" />
      </>
   );
}

// A brow over an eye (`side` -1 left, 1 right). VI: Lông mày trên một mắt (`side` -1 trái, 1 phải).
function Brow({ cx, cy, r, mood, side, ink }: { cx: number; cy: number; r: number; mood: BotMood; side: -1 | 1; ink: string }) {
   let d = '';
   if (mood === 'thinking' && side === 1)
      d = `M${cx - r} ${cy - r * 2.1}Q${cx + r * 0.3} ${cy - r * 3.1} ${cx + r * 1.3} ${cy - r * 2.4}`;
   else if (mood === 'working') d = `M${cx + side * r * 1.4} ${cy - r * 2.6}L${cx - side * r * 1.1} ${cy - r * 1.8}`;
   else if (mood === 'waiting') d = `M${cx - r * 1.2} ${cy - r * 2.3}Q${cx} ${cy - r * 3.3} ${cx + r * 1.2} ${cy - r * 2.3}`;
   else if (mood === 'failed') d = `M${cx - side * r * 1.1} ${cy - r * 2.9}L${cx + side * r * 1.4} ${cy - r * 2}`;
   return d ? <path d={d} fill="none" stroke={ink} strokeWidth={Math.max(1.1, r * 0.46)} strokeLinecap="round" opacity="0.85" /> : null;
}

// A mouth of width `w` centred on (cx, y). VI: Miệng rộng `w`, giữa ở (cx, y).
function Mouth({ cx, y, w, mood, ink }: { cx: number; y: number; w: number; mood: BotMood; ink: string }) {
   const stroke = 1.6;
   if (mood === 'done')
      return (
         <>
            <path d={`M${cx - w * 0.62} ${y - w * 0.1}Q${cx} ${y + w * 1.05} ${cx + w * 0.62} ${y - w * 0.1}Z`} fill={ink} strokeLinejoin="round" stroke={ink} strokeWidth="1" />
            <path d={`M${cx - w * 0.3} ${y + w * 0.4}Q${cx} ${y + w * 0.2} ${cx + w * 0.3} ${y + w * 0.4}Q${cx} ${y + w * 0.66} ${cx - w * 0.3} ${y + w * 0.4}Z`} fill="#f08d9a" />
         </>
      );
   if (mood === 'failed')
      return (
         <path d={`M${cx - w * 0.5} ${y + w * 0.32}Q${cx - w * 0.25} ${y - w * 0.2} ${cx} ${y + w * 0.12}Q${cx + w * 0.25} ${y - w * 0.2} ${cx + w * 0.5} ${y + w * 0.32}`} fill="none" stroke={ink} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
      );
   if (mood === 'waiting') return <ellipse cx={cx} cy={y + w * 0.12} rx={w * 0.2} ry={w * 0.3} fill={ink} />;
   if (mood === 'thinking') return <ellipse cx={cx + w * 0.3} cy={y + w * 0.05} rx={w * 0.17} ry={w * 0.14} fill={ink} />;
   if (mood === 'working')
      return <path d={`M${cx - w * 0.4} ${y + w * 0.08}L${cx + w * 0.4} ${y - w * 0.04}`} fill="none" stroke={ink} strokeWidth={stroke} strokeLinecap="round" />;
   return <path d={`M${cx - w * 0.5} ${y}Q${cx} ${y + w * 0.62} ${cx + w * 0.5} ${y}`} fill="none" stroke={ink} strokeWidth={stroke} strokeLinecap="round" />;
}

// A drop of sweat at a temple, for a mascot that hit an error. VI: Giọt mồ hôi ở thái dương, khi mascot gặp lỗi.
function Sweat({ x, y }: { x: number; y: number }) {
   return (
      <path d={`M${x} ${y}Q${x + 3.2} ${y + 4.2} ${x} ${y + 6.2}Q${x - 3.2} ${y + 4.2} ${x} ${y}Z`} fill="#8fd0f7" stroke="#3b82b4" strokeWidth="1" strokeLinejoin="round" />
   );
}

type FaceSpec = {
   y: number;
   gap: number;
   r: number;
   // The mouth's height and width; none for a mascot with a beak. VI: Cao và rộng của miệng; không có khi mascot có mỏ.
   mouth?: { y: number; w: number };
   ink?: string;
   brows?: boolean;
   blush?: { y: number; gap: number; color?: string };
   // Where the sweat drop sits. VI: Vị trí giọt mồ hôi.
   sweat?: { x: number; y: number };
};

function Face({ spec, mood }: { spec: FaceSpec; mood: BotMood }) {
   const { y, gap, r, mouth, brows = true, blush, sweat } = spec;
   const ink = spec.ink ?? INK;
   return (
      <g className="bm-face">
         {blush && mood !== 'failed' && (
            <>
               <ellipse cx={32 - blush.gap} cy={blush.y} rx="3.4" ry="2" fill={blush.color ?? '#f4949f'} opacity="0.55" />
               <ellipse cx={32 + blush.gap} cy={blush.y} rx="3.4" ry="2" fill={blush.color ?? '#f4949f'} opacity="0.55" />
            </>
         )}
         {brows && <Brow cx={32 - gap} cy={y} r={r} mood={mood} side={-1} ink={ink} />}
         {brows && <Brow cx={32 + gap} cy={y} r={r} mood={mood} side={1} ink={ink} />}
         <Eye cx={32 - gap} cy={y} r={r} mood={mood} ink={ink} />
         <Eye cx={32 + gap} cy={y} r={r} mood={mood} ink={ink} />
         {mouth && <Mouth cx={32} y={mouth.y} w={mouth.w} mood={mood} ink={ink} />}
         {mood === 'failed' && sweat && <Sweat x={sweat.x} y={sweat.y} />}
      </g>
   );
}

// ── Drawing helpers ──────────────────────────────────────────────────────────────────────────────
type Tone = { hi: string; base: string; lo: string; line: string };

// A soft light from the upper left: the three stops of a radial gradient. VI: Ánh sáng dịu từ trên-trái: ba điểm màu của gradient tròn.
function Shade({ id, tone, cx = 0.34, cy = 0.26 }: { id: string; tone: Pick<Tone, 'hi' | 'base' | 'lo'>; cx?: number; cy?: number }) {
   return (
      <radialGradient id={id} cx={cx} cy={cy} r="0.88">
         <stop offset="0" stopColor={tone.hi} />
         <stop offset="0.36" stopColor={tone.base} />
         <stop offset="1" stopColor={tone.lo} />
      </radialGradient>
   );
}

const LINE_WIDTH = 2.4;

// Where the mascot stands: a soft shadow that stays put while the mascot moves. VI: Chỗ mascot đứng: bóng mờ đứng yên khi mascot chuyển động.
const Ground = ({ rx = 20, y = 59.5, opacity = 0.2 }: { rx?: number; y?: number; opacity?: number }) => (
   <ellipse cx="32" cy={y} rx={rx} ry="2.6" fill="#000" opacity={opacity} />
);

// A shine on a rounded surface. VI: Vệt sáng trên mặt tròn.
const Glint = ({ x, y, rx = 6, ry = 3, rotate = -28 }: { x: number; y: number; rx?: number; ry?: number; rotate?: number }) => (
   <ellipse cx={x} cy={y} rx={rx} ry={ry} fill="#fff" opacity="0.5" transform={`rotate(${rotate} ${x} ${y})`} />
);

type Drawing = (props: { mood: BotMood; u: string }) => ReactNode;

// ── 0 Mochi: a soft rice cake with a sprout ──────────────────────────────────────────────────────
const MOCHI: Tone = { hi: '#fffdf6', base: '#ffeecf', lo: '#e8c48f', line: '#a8774a' };
const Mochi: Drawing = ({ mood, u }) => (
   <>
      <defs>
         <Shade id={`${u}b`} tone={MOCHI} />
         <linearGradient id={`${u}l`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#9be07a" />
            <stop offset="1" stopColor="#3f9d4a" />
         </linearGradient>
      </defs>
      <Ground rx={24} />
      <g className="bm-all">
         <path d="M32 21C32 15 30 11 25 9.5C24 15 26 20 32 21Z" fill={`url(#${u}l)`} stroke="#2f7a3a" strokeWidth="1.8" strokeLinejoin="round" />
         <path d="M32 21C33 15 37 11.5 43 11.5C42 17 38.5 20.5 32 21Z" fill={`url(#${u}l)`} stroke="#2f7a3a" strokeWidth="1.8" strokeLinejoin="round" />
         <path
            d="M7 51C7 31 19 19.5 32 19.5S57 31 57 51C57 57.5 50 59 32 59S7 57.5 7 51Z"
            fill={`url(#${u}b)`}
            stroke={MOCHI.line}
            strokeWidth={LINE_WIDTH}
            strokeLinejoin="round"
         />
         <path d="M12 54C21 57.5 43 57.5 52 54" fill="none" stroke="#c99a62" strokeWidth="1.4" strokeLinecap="round" opacity="0.5" />
         <Glint x={20} y={29} rx={6.5} ry={3.2} />
         <Face spec={{ y: 42, gap: 9, r: 2.9, mouth: { y: 48, w: 6.5 }, blush: { y: 47, gap: 15.5 }, sweat: { x: 49, y: 31 } }} mood={mood} />
      </g>
   </>
);

// ── 1 Miu: a ginger cat, ears up, whiskers and a curled tail ────────────────────────────────────
const MIU: Tone = { hi: '#ffe3b8', base: '#ffb866', lo: '#e07f35', line: '#9c4f22' };
const Miu: Drawing = ({ mood, u }) => (
   <>
      <defs>
         <Shade id={`${u}b`} tone={MIU} />
      </defs>
      <Ground />
      <g className="bm-all">
         <path d="M49 53C60 51 61.5 39 55 35" fill="none" stroke={MIU.line} strokeWidth="7.6" strokeLinecap="round" />
         <path d="M49 53C60 51 61.5 39 55 35" fill="none" stroke={MIU.base} strokeWidth="4.6" strokeLinecap="round" />
         <path d="M14 36L15.5 11.5L31 25.5Z" fill={`url(#${u}b)`} stroke={MIU.line} strokeWidth={LINE_WIDTH} strokeLinejoin="round" />
         <path d="M50 36L48.5 11.5L33 25.5Z" fill={`url(#${u}b)`} stroke={MIU.line} strokeWidth={LINE_WIDTH} strokeLinejoin="round" />
         <path d="M18.5 29.5L19 18.5L26.5 25.5Z" fill="#ff9fae" />
         <path d="M45.5 29.5L45 18.5L37.5 25.5Z" fill="#ff9fae" />
         <path
            d="M10 50C10 35 18 25 32 25S54 35 54 50C54 56.5 47 59 32 59S10 56.5 10 50Z"
            fill={`url(#${u}b)`}
            stroke={MIU.line}
            strokeWidth={LINE_WIDTH}
            strokeLinejoin="round"
         />
         <path d="M32 26.5V32M26 27.5L27.5 32.5M38 27.5L36.5 32.5" stroke="#c9692c" strokeWidth="2" strokeLinecap="round" />
         <ellipse cx="32" cy="52.5" rx="10" ry="5.2" fill="#fff0d6" opacity="0.9" />
         <Glint x={21} y={31.5} rx={5} ry={2.4} />
         <path d="M29.6 42.4L34.4 42.4L32 45Z" fill="#ff7f93" stroke="#c4506a" strokeWidth="0.9" strokeLinejoin="round" />
         <Face spec={{ y: 38, gap: 9.5, r: 2.8, mouth: { y: 47.2, w: 7 }, blush: { y: 44.5, gap: 15 }, sweat: { x: 51, y: 31 } }} mood={mood} />
         <path d="M6 42L16 44M6 47.5L15.5 47M58 42L48 44M58 47.5L48.5 47" stroke="#fff4e2" strokeWidth="1.2" strokeLinecap="round" />
         <path d="M6 42L16 44M6 47.5L15.5 47M58 42L48 44M58 47.5L48.5 47" stroke={MIU.line} strokeWidth="0.5" strokeLinecap="round" opacity="0.45" />
      </g>
   </>
);

// ── 2 Gấu: a brown bear with round ears and a pale muzzle ────────────────────────────────────────
const BEAR: Tone = { hi: '#e8bd90', base: '#c78a56', lo: '#96623a', line: '#5f3a1e' };
const Gau: Drawing = ({ mood, u }) => (
   <>
      <defs>
         <Shade id={`${u}b`} tone={BEAR} />
         <Shade id={`${u}m`} tone={{ hi: '#fff3df', base: '#f4dcb8', lo: '#dcb98a' }} />
      </defs>
      <Ground />
      <g className="bm-all">
         <circle cx="16.5" cy="24.5" r="7.2" fill={`url(#${u}b)`} stroke={BEAR.line} strokeWidth={LINE_WIDTH} />
         <circle cx="47.5" cy="24.5" r="7.2" fill={`url(#${u}b)`} stroke={BEAR.line} strokeWidth={LINE_WIDTH} />
         <circle cx="16.5" cy="24.5" r="3.4" fill="#f0b996" />
         <circle cx="47.5" cy="24.5" r="3.4" fill="#f0b996" />
         <ellipse cx="11.5" cy="50" rx="5" ry="7.5" transform="rotate(14 11.5 50)" fill={`url(#${u}b)`} stroke={BEAR.line} strokeWidth={LINE_WIDTH} />
         <ellipse cx="52.5" cy="50" rx="5" ry="7.5" transform="rotate(-14 52.5 50)" fill={`url(#${u}b)`} stroke={BEAR.line} strokeWidth={LINE_WIDTH} />
         <path
            d="M10 48C10 31 19 20 32 20S54 31 54 48C54 56.5 47 59 32 59S10 56.5 10 48Z"
            fill={`url(#${u}b)`}
            stroke={BEAR.line}
            strokeWidth={LINE_WIDTH}
            strokeLinejoin="round"
         />
         <ellipse cx="32" cy="53" rx="10.5" ry="5" fill="#e6b987" opacity="0.7" />
         <Glint x={21.5} y={27} rx={5.5} ry={2.6} />
         <ellipse cx="32" cy="44.2" rx="10" ry="7.6" fill={`url(#${u}m)`} stroke="#b88a5a" strokeWidth="1.2" />
         <ellipse cx="32" cy="40.6" rx="3.6" ry="2.5" fill="#3b2418" />
         <ellipse cx="31" cy="39.8" rx="1.1" ry="0.6" fill="#fff" opacity="0.7" />
         <Face spec={{ y: 34.5, gap: 10.5, r: 2.6, mouth: { y: 46.2, w: 6 }, sweat: { x: 52, y: 28 } }} mood={mood} />
      </g>
   </>
);

// ── 3 Thỏ: a lilac rabbit with long ears, one folded ──────────────────────────────────────────────
const RABBIT: Tone = { hi: '#ffffff', base: '#f3eafb', lo: '#cbb6e8', line: '#7d5fa6' };
const Tho: Drawing = ({ mood, u }) => (
   <>
      <defs>
         <Shade id={`${u}b`} tone={RABBIT} />
      </defs>
      <Ground />
      <g className="bm-all">
         <circle cx="53" cy="53" r="5.2" fill={`url(#${u}b)`} stroke={RABBIT.line} strokeWidth="2" />
         <g transform="translate(0 3)">
         <path d="M17.5 31C12.5 19 14 6.5 21.5 4.5C28 4 29.5 18 27.5 31Z" fill={`url(#${u}b)`} stroke={RABBIT.line} strokeWidth={LINE_WIDTH} strokeLinejoin="round" />
         <path d="M20.5 27C17.5 19 18.4 10.5 21.5 8.8C24.4 9.6 25 18 24 27Z" fill="#f6b3c8" />
         <path d="M36.5 31C37 19 41 7 47.5 5.5C52.5 5.5 55 10 53 15.5C50.5 20 48.5 21.5 47.5 24.5C47.2 28 47 29.5 46.5 31Z" fill={`url(#${u}b)`} stroke={RABBIT.line} strokeWidth={LINE_WIDTH} strokeLinejoin="round" />
         <path d="M40.5 27C41 19 43.5 11.5 47.2 10.2C49.8 10.2 50.5 12.8 49.2 15.5C47.4 19 45.6 21 45 27Z" fill="#f6b3c8" />
         </g>
         <path
            d="M11 51C11 36 19 27.5 32 27.5S53 36 53 51C53 57.5 46.5 59 32 59S11 57.5 11 51Z"
            fill={`url(#${u}b)`}
            stroke={RABBIT.line}
            strokeWidth={LINE_WIDTH}
            strokeLinejoin="round"
         />
         <Glint x={21} y={34} rx={5} ry={2.4} />
         <path d="M29.6 43.6Q32 41.2 34.4 43.6Q34 45.5 32 46.2Q30 45.5 29.6 43.6Z" fill="#f48fb1" stroke="#c4607f" strokeWidth="0.8" strokeLinejoin="round" />
         <Face spec={{ y: 39, gap: 9, r: 3.1, mouth: { y: 47.6, w: 6 }, blush: { y: 45, gap: 15, color: '#f7a8c0' }, sweat: { x: 50, y: 31 } }} mood={mood} />
         <rect x="30.2" y="49.4" width="3.6" height="3.4" rx="0.9" fill="#fff" stroke={RABBIT.line} strokeWidth="0.9" />
      </g>
   </>
);

// ── 4 Gà con: a round yellow chick with a tuft, wings and a beak ─────────────────────────────────
const CHICK: Tone = { hi: '#fff4b0', base: '#ffd84a', lo: '#f2a51d', line: '#b06d12' };
const GaCon: Drawing = ({ mood, u }) => (
   <>
      <defs>
         <Shade id={`${u}b`} tone={CHICK} />
      </defs>
      <Ground rx={18} />
      <g className="bm-all">
         <path d="M23 57.5L21 61.5M23 57.5L25 61.5M23 57.5V61.8M41 57.5L39 61.5M41 57.5L43 61.5M41 57.5V61.8" stroke="#e5731e" strokeWidth="2" strokeLinecap="round" />
         <path d="M28.5 21.5C26 15 27.5 10.5 30.5 8.5C30.5 12.5 32 14.5 33 17.5C34 12 37.5 9.5 41 9.5C39.5 14 38 17.5 36.5 21.5Z" fill={`url(#${u}b)`} stroke={CHICK.line} strokeWidth="2" strokeLinejoin="round" />
         <path
            d="M10 41C10 27 19 20 32 20S54 27 54 41C54 53 46.5 58.5 32 58.5S10 53 10 41Z"
            fill={`url(#${u}b)`}
            stroke={CHICK.line}
            strokeWidth={LINE_WIDTH}
            strokeLinejoin="round"
         />
         <path d="M8.5 44C4.5 41 5.5 34.5 10.5 34C14.5 36 15.5 43 14 49C12 49 9.8 47 8.5 44Z" fill="#ffc42e" stroke={CHICK.line} strokeWidth="2" strokeLinejoin="round" />
         <path d="M55.5 44C59.5 41 58.5 34.5 53.5 34C49.5 36 48.5 43 50 49C52 49 54.2 47 55.5 44Z" fill="#ffc42e" stroke={CHICK.line} strokeWidth="2" strokeLinejoin="round" />
         <Glint x={22} y={28} rx={6} ry={2.8} />
         <path d="M26.3 41.5Q32 37.4 37.7 41.5Q35.5 48.5 32 49Q28.5 48.5 26.3 41.5Z" fill="#ff9a2e" stroke="#c4601a" strokeWidth="1.5" strokeLinejoin="round" />
         <path d="M28 42.4Q32 40.4 36 42.4" fill="none" stroke="#ffd08a" strokeWidth="1.1" strokeLinecap="round" />
         <Face spec={{ y: 35.5, gap: 10, r: 2.8, blush: { y: 43, gap: 16, color: '#ff9a7a' }, sweat: { x: 52, y: 28 } }} mood={mood} />
      </g>
   </>
);

// ── 5 Ếch: a green frog whose eyes bulge from the top of its head ────────────────────────────────
const FROG: Tone = { hi: '#c4f2a6', base: '#78cf62', lo: '#3f9a47', line: '#26692f' };
const Ech: Drawing = ({ mood, u }) => (
   <>
      <defs>
         <Shade id={`${u}b`} tone={FROG} />
         <Shade id={`${u}w`} tone={{ hi: '#ffffff', base: '#ffffff', lo: '#d9e8d2' }} cx={0.4} cy={0.3} />
      </defs>
      <Ground rx={22} />
      <g className="bm-all">
         <ellipse cx="14" cy="57" rx="7" ry="3.4" fill="#8fdc7a" stroke={FROG.line} strokeWidth="2" />
         <ellipse cx="50" cy="57" rx="7" ry="3.4" fill="#8fdc7a" stroke={FROG.line} strokeWidth="2" />
         <path
            d="M7 50C7 35 17 25.5 32 25.5S57 35 57 50C57 57 49 59 32 59S7 57 7 50Z"
            fill={`url(#${u}b)`}
            stroke={FROG.line}
            strokeWidth={LINE_WIDTH}
            strokeLinejoin="round"
         />
         <circle cx="20.5" cy="25" r="9.2" fill={`url(#${u}b)`} stroke={FROG.line} strokeWidth={LINE_WIDTH} />
         <circle cx="43.5" cy="25" r="9.2" fill={`url(#${u}b)`} stroke={FROG.line} strokeWidth={LINE_WIDTH} />
         <circle cx="20.5" cy="25" r="6.3" fill={`url(#${u}w)`} stroke="#2f7a3a" strokeWidth="1" />
         <circle cx="43.5" cy="25" r="6.3" fill={`url(#${u}w)`} stroke="#2f7a3a" strokeWidth="1" />
         <ellipse cx="32" cy="52.5" rx="15" ry="6" fill="#eefad2" opacity="0.9" />
         <circle cx="14" cy="42" r="1.8" fill="#4aa04a" opacity="0.7" />
         <circle cx="50.5" cy="41" r="1.4" fill="#4aa04a" opacity="0.7" />
         <circle cx="47" cy="45.5" r="1.1" fill="#4aa04a" opacity="0.7" />
         <Glint x={19} y={33} rx={5.5} ry={2.2} />
         <Face spec={{ y: 25.4, gap: 11.5, r: 2.9, brows: false, mouth: { y: 41.5, w: 14 }, blush: { y: 43, gap: 17, color: '#f49a8a' }, sweat: { x: 55, y: 28 } }} mood={mood} />
      </g>
   </>
);

// ── 6 Cánh cụt: a penguin in a navy coat with a white front and orange feet ──────────────────────
const PENGUIN: Tone = { hi: '#8095ba', base: '#4a5f83', lo: '#2a3550', line: '#18203a' };
const CanhCut: Drawing = ({ mood, u }) => (
   <>
      <defs>
         <Shade id={`${u}b`} tone={PENGUIN} />
         <Shade id={`${u}w`} tone={{ hi: '#ffffff', base: '#f6f9fd', lo: '#d3dce9' }} cx={0.4} cy={0.3} />
      </defs>
      <Ground rx={19} />
      <g className="bm-all">
         <path d="M20.5 59L16 62M20.5 59L21.5 62.5M20.5 59L26.5 62M43.5 59L48 62M43.5 59L42.5 62.5M43.5 59L37.5 62" stroke="#f08a24" strokeWidth="2.2" strokeLinecap="round" />
         <ellipse cx="11" cy="42" rx="5" ry="10" transform="rotate(14 11 42)" fill={`url(#${u}b)`} stroke={PENGUIN.line} strokeWidth={LINE_WIDTH} />
         <ellipse cx="53" cy="42" rx="5" ry="10" transform="rotate(-14 53 42)" fill={`url(#${u}b)`} stroke={PENGUIN.line} strokeWidth={LINE_WIDTH} />
         <path
            d="M13 48C13 29 20.5 15 32 15S51 29 51 48C51 56.5 44.5 59.5 32 59.5S13 56.5 13 48Z"
            fill={`url(#${u}b)`}
            stroke={PENGUIN.line}
            strokeWidth={LINE_WIDTH}
            strokeLinejoin="round"
         />
         <path d="M32 27C25 21.5 17.5 27 18.5 36C18.5 49 23.5 57 32 57S45.5 49 45.5 36C46.5 27 39 21.5 32 27Z" fill={`url(#${u}w)`} stroke="#a9b6c9" strokeWidth="1.2" strokeLinejoin="round" />
         <Glint x={22} y={22} rx={4.5} ry={2} />
         <path d="M27.8 38.8Q32 35.8 36.2 38.8Q34.6 44.4 32 44.8Q29.4 44.4 27.8 38.8Z" fill="#ff9d2f" stroke="#c4601a" strokeWidth="1.4" strokeLinejoin="round" />
         <Face spec={{ y: 33.5, gap: 7, r: 2.4, ink: '#1c2535', blush: { y: 39.5, gap: 12, color: '#f49a9a' }, sweat: { x: 46.5, y: 27 } }} mood={mood} />
      </g>
   </>
);

// ── 7 Ma nhỏ: a little ghost that floats, with a scalloped hem ───────────────────────────────────
const GHOST: Tone = { hi: '#ffffff', base: '#f1eeff', lo: '#c4bbea', line: '#7b70b8' };
const MaNho: Drawing = ({ mood, u }) => (
   <>
      <defs>
         <Shade id={`${u}b`} tone={GHOST} />
      </defs>
      <Ground rx={14} y={61} opacity={0.14} />
      <g className="bm-all">
         <ellipse cx="9.5" cy="40" rx="4.4" ry="6.6" transform="rotate(22 9.5 40)" fill={`url(#${u}b)`} stroke={GHOST.line} strokeWidth={LINE_WIDTH} />
         <ellipse cx="54.5" cy="40" rx="4.4" ry="6.6" transform="rotate(-22 54.5 40)" fill={`url(#${u}b)`} stroke={GHOST.line} strokeWidth={LINE_WIDTH} />
         <path
            d="M11.5 54V29C11.5 17.5 20 9 32 9S52.5 17.5 52.5 29V54a6.8 6.2 0 0 1-13.67 0a6.8 6.2 0 0 1-13.66 0a6.8 6.2 0 0 1-13.67 0Z"
            fill={`url(#${u}b)`}
            stroke={GHOST.line}
            strokeWidth={LINE_WIDTH}
            strokeLinejoin="round"
         />
         <Glint x={22} y={19} rx={6.5} ry={3} />
         <Face spec={{ y: 31, gap: 8.5, r: 3.4, mouth: { y: 40.5, w: 7 }, ink: '#3a3166', blush: { y: 38.5, gap: 15, color: '#f8a4c8' }, sweat: { x: 49, y: 22 } }} mood={mood} />
      </g>
   </>
);

const DRAWINGS: Drawing[] = [Mochi, Miu, Gau, Tho, GaCon, Ech, CanhCut, MaNho];

export function Mascot({ index, mood = 'idle', className }: { index: number; mood?: BotMood; className?: string }) {
   // A gradient id must be its own in each picture: two pictures on a page must not share one.
   // VI: Id gradient phải riêng của từng ảnh: hai ảnh trên cùng trang không được dùng chung.
   const u = `m${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
   const Drawn = DRAWINGS[((index % DRAWINGS.length) + DRAWINGS.length) % DRAWINGS.length];
   return (
      <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
         <Drawn mood={mood} u={u} />
      </svg>
   );
}

// ── Mood badge: the sign that works on any picture, including the person's own image ─────────────
function Badge({ mood }: { mood: BotMood }) {
   if (mood === 'idle') return null;
   return (
      <svg viewBox="0 0 16 16" className="bm-badge" aria-hidden="true">
         <circle className="bm-disc" cx="8" cy="8" r="7.2" />
         {mood === 'thinking' && (
            <g className="bm-glyph-fill">
               <circle className="bm-dot" cx="4.6" cy="8" r="1.35" />
               <circle className="bm-dot" cx="8" cy="8" r="1.35" />
               <circle className="bm-dot" cx="11.4" cy="8" r="1.35" />
            </g>
         )}
         {mood === 'working' && (
            <circle className="bm-spin bm-glyph-line" cx="8" cy="8" r="3.5" fill="none" strokeWidth="1.9" strokeLinecap="round" strokeDasharray="13 9" />
         )}
         {mood === 'waiting' && (
            <g className="bm-glyph-line" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
               <path d="M5.9 6.4a2.1 2.1 0 1 1 3.2 1.8c-.7.5-1.1.9-1.1 1.6" />
               <circle className="bm-glyph-fill" cx="8" cy="11.9" r="1.05" stroke="none" />
            </g>
         )}
         {mood === 'done' && <path className="bm-glyph-line" d="M4.8 8.4 7.1 10.6 11.3 5.9" fill="none" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />}
         {mood === 'failed' && (
            <g className="bm-glyph-line" fill="none" strokeWidth="1.9" strokeLinecap="round">
               <path d="M8 4.5V8.7" />
               <circle className="bm-glyph-fill" cx="8" cy="11.6" r="1.05" stroke="none" />
            </g>
         )}
      </svg>
   );
}

// A bot's picture at any size: its own image, or its mascot on its color, with a mood badge once the
// chat is doing something. `motion` is 'live' for the turn that is running (it moves for as long as it
// runs), 'once' for a turn that just ended, and none for the rest (they stand still).
// VI: Ảnh của bot ở mọi cỡ: ảnh riêng, hoặc mascot trên màu nền của nó, kèm huy hiệu trạng thái khi chat đang có việc.
// VI: `motion` là 'live' cho lượt đang chạy (chuyển động suốt lúc chạy), 'once' cho lượt vừa xong, không có cho các
// VI: lượt còn lại (đứng yên).
export function BotPictureView({
   picture,
   url,
   className,
   label,
   mood = 'idle',
   motion,
   moodLabel,
}: {
   picture?: BotPicture;
   url?: string;
   className?: string;
   label?: string;
   mood?: BotMood;
   motion?: 'live' | 'once';
   moodLabel?: string;
}) {
   return (
      <span
         role="img"
         aria-label={moodLabel && label ? `${label}, ${moodLabel}` : label}
         data-bot-picture={url ? 'image' : (picture?.mascot ?? 0)}
         data-mood={mood}
         data-motion={motion}
         className={cn('relative inline-flex shrink-0', className)}
      >
         <span
            className="bm-pic inline-flex size-full items-end justify-center overflow-hidden rounded-[28%]"
            style={{ background: picture?.color ?? PICTURE_COLORS[0].value }}
         >
            {url ? (
               <img src={url} alt="" className="size-full object-cover" />
            ) : (
               <Mascot index={picture?.mascot ?? 0} mood={mood} className="size-full" />
            )}
         </span>
         <Badge mood={mood} />
      </span>
   );
}
