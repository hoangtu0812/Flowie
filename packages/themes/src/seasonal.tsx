import { useEffect, useRef, type CSSProperties } from 'react';
import type { SeasonalEffects } from './theme-format';
import { useEffectsVisible, useReducedMotion } from './effects';

const GOLD = '#ffd070';
const RED = '#cc3046';
const IVORY = '#fff5de';
const GREEN = '#64b691';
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

function Gift({ index }: { index: number }) {
   const wrap = [RED, GREEN, GOLD, '#e19b73'][index];
   const ribbon = index === 2 ? '#8e2534' : GOLD;
   return (
      <svg viewBox="0 0 28 29" width={index % 2 ? 23 : 28} height={index % 2 ? 24 : 29}>
         <path d="M14 10c-7 0-11-4-8-7s7 3 8 7Zm0 0c7 0 11-4 8-7s-7 3-8 7Z"
            fill="none" stroke={ribbon} strokeWidth="2" strokeLinejoin="round" />
         <rect x="3" y="12" width="22" height="15" rx="2" fill={wrap} stroke="#112820" />
         <rect x="1" y="9" width="26" height="6" rx="2" fill={wrap} stroke="#112820" />
         <path d="M14 9v18" stroke={ribbon} strokeWidth="3" />
      </svg>
   );
}

function LightString() {
   return (
      <svg viewBox="0 0 720 16" preserveAspectRatio="none" width="100%" height="16">
         <path d="M0 1q30 13 60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0"
            fill="none" stroke={GREEN} strokeWidth="1" />
         {Array.from({ length: 24 }, (_, i) => (
            <ellipse key={i} cx={15 + 30 * i} cy={i % 4 < 2 ? 10 : 5} rx="2.5" ry="4"
               fill={[GOLD, RED, IVORY, GREEN][i % 4]} />
         ))}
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
      const sparkle = lights.current.animate([{ opacity: 0.7 }, { opacity: 1 }, { opacity: 0.7 }], {
         duration: period, iterations: Infinity, easing: 'ease-in-out',
      });
      return () => sparkle.cancel();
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
               {Array.from({ length: seasonal.gifts ?? 0 }, (_, index) => <Gift key={index} index={index} />)}
            </span>
         )}
      </>
   );
}
