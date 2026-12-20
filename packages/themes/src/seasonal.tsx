import { useEffect, useId, useRef, type CSSProperties } from 'react';
import type { SeasonalEffects } from './theme-format';
import { useEffectsVisible, useReducedMotion } from './effects';

const GOLD = '#ffd070';
const RED = '#cc3046';
const IVORY = '#fff5de';
const GREEN = '#5fbf8a';
const BLUE = '#7cc0ff';
const TOP = 36;
const BOTTOM = 32;

export function seasonalInsets(seasonal?: SeasonalEffects) {
   return {
      top: seasonal?.lights || seasonal?.sleigh ? TOP : undefined,
      bottom: seasonal?.gifts ? BOTTOM : undefined,
   };
}

export function SantaHat({ className }: { className?: string }) {
   return (
      <svg aria-hidden="true" focusable="false" data-santa-hat="" className={className}
         viewBox="0 0 52 38" width="43" height="32" style={{ pointerEvents: 'none' }}>
         <path d="M7 29C9 17 15 8 23 5c9-4 17 0 19 8l1 6c-5-4-8-5-12-3l7 11z"
            fill={RED} stroke="#8e2534" strokeWidth="2" />
         <path d="M15 24c2-5 5-9 11-11l-4 12" fill="#ef6872" />
         <path d="M7 26c8-2 19-4 30-2a5 5 0 0 1 0 10c-12-1-20 1-27 2a5 5 0 0 1-3-10Z"
            fill={IVORY} stroke="#d3c5ac" strokeWidth="1.5" />
         <circle cx="44" cy="19" r="6" fill={IVORY} stroke="#d3c5ac" strokeWidth="1.5" />
      </svg>
   );
}

const GIFT_SCALE = [1.1, 0.9, 1, 0.85];

function Gift({ index }: { index: number }) {
   const wrap = [RED, GREEN, GOLD, IVORY][index];
   const ribbon = index === 2 ? '#8e2534' : index === 3 ? RED : GOLD;
   const scale = GIFT_SCALE[index] ?? 1;
   return (
      <svg viewBox="0 0 28 29" width={Math.round(28 * scale)} height={Math.round(29 * scale)}
         style={{ position: 'relative' }}>
         <path d="M14 10c-7 0-11-4-8-7s7 3 8 7Zm0 0c7 0 11-4 8-7s-7 3-8 7Z"
            fill="none" stroke={ribbon} strokeWidth="2" strokeLinejoin="round" />
         <rect x="3" y="12" width="22" height="15" rx="2" fill={wrap} stroke="#0a1a13" />
         <rect x="3.5" y="15" width="21" height="3" fill="#00000030" />
         <rect x="1" y="9" width="26" height="6" rx="2" fill={wrap} stroke="#0a1a13" />
         <path d="M14 9v18" stroke={ribbon} strokeWidth="3" />
      </svg>
   );
}

function SnowDrift() {
   return (
      <svg viewBox="0 0 160 14" width="160" height="14" preserveAspectRatio="none"
         style={{ position: 'absolute', right: -12, bottom: 0 }}>
         <path d="M0 14C18 5 42 3 68 7s56-6 92 1v6z" fill={IVORY} opacity="0.9" />
      </svg>
   );
}

// One 200px tile of wire and five bulbs repeats across any width without stretching the bulbs.
// VI: Một ô 200px gồm dây và năm bóng lặp lại theo mọi chiều rộng mà không kéo méo bóng.
export function LightString() {
   const tile = useId();
   return (
      <svg width="100%" height="30">
         <defs>
            <pattern id={tile} width="200" height="30" patternUnits="userSpaceOnUse">
               <path d="M0 3q20 16 40 0t40 0t40 0t40 0t40 0" fill="none" stroke="#1d5a3a" strokeWidth="2.5" />
               {[RED, GOLD, GREEN, BLUE, IVORY].map((colour, i) => (
                  <g key={colour} data-bulb="">
                     <circle cx={20 + 40 * i} cy="21" r="9" fill={colour} opacity="0.22" />
                     <rect x={17 + 40 * i} y="9" width="6" height="5" rx="1" fill="#2e3b33" />
                     <ellipse cx={20 + 40 * i} cy="20" rx="4.5" ry="6.5" fill={colour} />
                     <ellipse cx={18.6 + 40 * i} cy="17.5" rx="1.3" ry="2.2" fill="#fff" opacity="0.55" />
                  </g>
               ))}
            </pattern>
         </defs>
         <rect width="100%" height="30" fill={`url(#${tile})`} />
      </svg>
   );
}

function Deer({ x }: { x: number }) {
   return (
      <g transform={`translate(${x} 0)`} fill="#b8794c" strokeLinejoin="round">
         <path d="M5 20 1 15l8 1 15-2 7-8 8 0 3 4-6 4-5 10-8 3H10z" />
         <path d="m12 24-7 9-5-1m18-7 5 7 7 1m-2-10 10 4 4-3" fill="none" stroke="#b8794c"
            strokeWidth="2.5" strokeLinecap="round" />
         <path d="m33 7-3-5m2 3 3-3m0 5 3-6 4 1" stroke={GOLD} fill="none" strokeWidth="1.5" />
         <circle cx="37" cy="9" r="1" fill="#221a16" />
         <path d="m31 15 4 2" stroke={RED} strokeWidth="2.6" />
      </g>
   );
}

function SleighArt() {
   return (
      <svg viewBox="0 0 159 42" width="124" height="32">
         <path d="M42 21q25 11 55-5t44 0" fill="none" stroke={GOLD} strokeWidth="1.1" />
         <Deer x={65} /><Deer x={113} />
         <path d="M6 27 2 13l15 4 5 9h20l12-9q2 17-17 18H13z" fill={RED} stroke={GOLD} strokeWidth="1.5" />
         <path d="M8 38h43q8 0 8-5m-43 0 3 5m19-5v5" fill="none" stroke={GOLD} strokeWidth="2"
            strokeLinecap="round" />
         <path d="M21 26V16q4-5 11-2l10 8-4 4z" fill={RED} />
         <path d="m32 18 8 4 5-4" fill="none" stroke={IVORY} strokeWidth="3" strokeLinecap="round" />
         <circle cx="29" cy="11" r="6" fill="#e5a77b" />
         <path d="M22 10q1-12 11-8l5 5-5 2-7-1-2 4z" fill={RED} />
         <path d="m23 10 11-3m-8 7 7 1-3 5z" stroke={IVORY} fill={IVORY} strokeWidth="1.4" />
         <circle cx="38" cy="6" r="2" fill={IVORY} />
      </svg>
   );
}

const absoluteEdge: CSSProperties = {
   position: 'absolute', insetInline: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: -1,
};

// The host reserves the edge lanes below its contents. Only one animation per moving ornament
// runs at a time, and hiding the surface cancels both animations and the next departure timer.
// VI: Bề mặt chừa hai dải sát mép bên dưới nội dung. Mỗi món trang trí chỉ có một hoạt ảnh
// VI: cùng lúc. Khi ẩn bề mặt, dừng hoạt ảnh và hủy hẹn giờ khởi hành tiếp theo.
export function SeasonalDecorations({ seasonal, active }: { seasonal: SeasonalEffects; active: boolean }) {
   const car = useRef<HTMLSpanElement>(null);
   const lights = useRef<HTMLSpanElement>(null);
   const visible = useEffectsVisible();
   const reduced = useReducedMotion();
   const animate = active && visible && !reduced;
   const interval = seasonal.sleigh ? seasonal.sleigh.intervalSeconds * 1000 : 0;
   const period = seasonal.lights ? seasonal.lights.periodSeconds * 1000 : 0;
   const { top, bottom } = seasonalInsets(seasonal);
   useEffect(() => {
      const rider = car.current;
      if (!animate || !interval || !rider) return;
      let flight: Animation | undefined;
      const depart = () => {
         const distance = rider.parentElement?.clientWidth ?? 0;
         if (!distance) return;
         flight?.cancel();
         flight = rider.animate(
            [{ transform: 'translateX(0)', opacity: 1 },
             { transform: `translateX(${distance + 132}px)`, opacity: 1 }],
            { duration: 8000, easing: 'linear' }
         );
      };
      const first = window.setTimeout(depart, Math.min(5000, interval));
      const later = window.setInterval(depart, interval + 5000);
      return () => {
         window.clearTimeout(first);
         window.clearInterval(later);
         flight?.cancel();
      };
   }, [animate, interval]);
   useEffect(() => {
      if (!animate || !period || !lights.current) return;
      // Each bulb starts its twinkle a fifth of a twinkle after its neighbour.
      // VI: Mỗi bóng bắt đầu nhấp nháy lệch một phần năm nhịp so với bóng bên cạnh.
      const bulbs = [...lights.current.querySelectorAll('[data-bulb]')];
      const sparkles = bulbs.map((bulb, index) =>
         bulb.animate([{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }], {
            duration: period / 3, iterations: Infinity, easing: 'ease-in-out', delay: -(index * period) / 15,
         })
      );
      return () => sparkles.forEach((sparkle) => sparkle.cancel());
   }, [animate, period]);

   return (
      <>
         {top && (
            <span aria-hidden="true" data-seasonal-top="" style={{ ...absoluteEdge, top: 0, height: top }}>
               {period > 0 && <span ref={lights} data-seasonal-lights=""><LightString /></span>}
               {interval > 0 && !reduced && (
                  <span ref={car} data-seasonal-sleigh=""
                     style={{ position: 'absolute', left: -128, bottom: -3, opacity: 0 }}>
                     <SleighArt />
                  </span>
               )}
            </span>
         )}
         {bottom && (
            <span aria-hidden="true" data-seasonal-gifts="" style={{
               ...absoluteEdge, bottom: 0, height: bottom, display: 'flex', gap: 3,
               alignItems: 'end', justifyContent: 'end', paddingInlineEnd: 10,
            }}>
               <SnowDrift />
               {Array.from({ length: seasonal.gifts ?? 0 }, (_, index) => <Gift key={index} index={index} />)}
            </span>
         )}
      </>
   );
}
