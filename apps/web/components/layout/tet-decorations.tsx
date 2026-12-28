'use client';

import { withBasePath } from '@/lib/base-path';
import { useSharedThemeStore } from '@/store/shared-theme-store';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import './tet-decorations.css';

// Original art, modelled and lit in 3D and rendered once to images (DTD-2200).
// VI: Hình tự dựng 3D có ánh sáng, render một lần ra ảnh (DTD-2200).
export const tetImage = (name: string) => withBasePath(`/tet/${name}.webp`);

export function TetLantern({
   name,
   right,
   left,
   top,
   width,
   delay,
}: {
   name: 'lantern-a' | 'lantern-b' | 'lixi-a' | 'lixi-b';
   right?: number;
   left?: number;
   top: number;
   width: number;
   delay: number;
}) {
   const lamp = name.startsWith('lantern');
   return (
      <div
         className="tet-hang"
         style={{ right, left, top, width, animationDelay: `${delay}s` }}
         data-tet-lantern=""
      >
         {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture */}
         <img className={lamp ? 'tet-lamp' : undefined} src={tetImage(name)} width={width} alt="" />
         {lamp && (
            // eslint-disable-next-line @next/next/no-img-element -- a small static picture
            <img
               className="tet-tassel"
               src={tetImage('tassel')}
               width={width * 0.34}
               alt=""
               style={
                  {
                     '--lift': `${-width * 0.2}px`,
                     'animationDelay': `${delay + 0.6}s`,
                  } as CSSProperties
               }
            />
         )}
      </div>
   );
}

/* eslint-disable @next/next/no-img-element -- decorations are small static pictures */
function Garland({ flower, lanterns }: { flower: string; lanterns: boolean }) {
   return (
      <div className="tet-garland">
         {/* Enough swags for a 2500 px wide frame; the rest is clipped. */}
         {Array.from({ length: 26 }, (_, i) => (
            <div className="tet-swag" key={i}>
               <svg width="96" height="36" viewBox="0 0 96 36">
                  <path d="M0 2Q48 24 96 2" fill="none" stroke="#b98218" strokeWidth="1.6" />
                  <path
                     d="M0 2Q48 24 96 2"
                     fill="none"
                     stroke="#ffe39a"
                     strokeWidth=".6"
                     strokeDasharray="3 3"
                  />
               </svg>
               <img
                  src={tetImage(flower)}
                  width={22}
                  alt=""
                  style={{ position: 'absolute', left: 37, top: 3 }}
               />
               <img
                  src={tetImage(flower)}
                  width={13}
                  alt=""
                  style={{ position: 'absolute', left: 22, top: 4, rotate: '40deg' }}
               />
               {lanterns && (
                  <div
                     className="tet-hang"
                     style={{ left: -10, top: 1, width: 20, animationDelay: `${-i * 0.7}s` }}
                  >
                     <img src={tetImage('lantern-b')} width={20} alt="" />
                  </div>
               )}
            </div>
         ))}
      </div>
   );
}

// Falling petals, and fireworks on New Year's Eve. VI: Hoa rơi, và pháo hoa ở bản Giao thừa.
function Sky({ flower, night }: { flower: 'mai' | 'dao'; night: boolean }) {
   const ref = useRef<HTMLCanvasElement>(null);
   useEffect(() => {
      const canvas = ref.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const sprites = [0, 1, 2, 3, 4, 5].map((i) =>
         Object.assign(new Image(), {
            src: tetImage(i === 0 ? `flower-${flower}` : `petal-${flower}-${i}`),
         })
      );
      const petal = (anywhere = false) => ({
         x: Math.random() * 1.15,
         y: anywhere ? Math.random() : -0.05,
         size: 13 + Math.random() * 14,
         fall: 20 + Math.random() * 30,
         drift: -(4 + Math.random() * 18),
         phase: Math.random() * 6.3,
         spin: (Math.random() - 0.5) * 1.6,
         img: sprites[Math.floor(Math.random() * sprites.length)]!,
      });
      const petals = Array.from({ length: 34 }, () => petal(true));
      type Spark = { x: number; y: number; vx: number; vy: number; life: number; hue: number };
      let sparks: Spark[] = [];
      let nextBurst = 0.4;
      let last = performance.now();
      let frame = 0;
      const draw = (now: number) => {
         const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
         last = now;
         const dpr = window.devicePixelRatio || 1;
         const w = canvas.clientWidth;
         const h = canvas.clientHeight;
         if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
         }
         ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
         ctx.clearRect(0, 0, w, h);
         if (night) {
            nextBurst -= dt;
            if (nextBurst <= 0) {
               nextBurst = 1.6 + Math.random() * 2.6;
               const x = w * (0.12 + Math.random() * 0.6);
               const y = h * (0.14 + Math.random() * 0.3);
               const hue = [46, 36, 8, 340, 52][Math.floor(Math.random() * 5)]!;
               for (let i = 0; i < 110; i++) {
                  const angle = Math.random() * Math.PI * 2;
                  const speed = Math.sqrt(Math.random()) * 170;
                  const life = 1.1 + Math.random() * 0.6;
                  sparks.push({
                     x,
                     y,
                     vx: Math.cos(angle) * speed,
                     vy: Math.sin(angle) * speed,
                     life,
                     hue,
                  });
               }
            }
            ctx.globalCompositeOperation = 'lighter';
            ctx.lineCap = 'round';
            ctx.lineWidth = 2.4;
            for (const s of sparks) {
               s.life -= dt;
               s.vx *= 1 - 1.5 * dt;
               s.vy = s.vy * (1 - 1.5 * dt) + 55 * dt;
               s.x += s.vx * dt;
               s.y += s.vy * dt;
               const alpha = Math.max(0, Math.min(1, s.life));
               ctx.strokeStyle = `hsla(${s.hue},100%,68%,${alpha})`;
               ctx.beginPath();
               ctx.moveTo(s.x, s.y);
               ctx.lineTo(s.x - s.vx * 0.14, s.y - s.vy * 0.14);
               ctx.stroke();
            }
            sparks = sparks.filter((s) => s.life > 0);
            ctx.globalCompositeOperation = 'source-over';
         }
         ctx.globalAlpha = 0.9;
         for (let i = 0; i < petals.length; i++) {
            const p = petals[i]!;
            p.phase += dt * 1.8;
            p.y += (p.fall * dt) / h;
            p.x += ((p.drift + Math.sin(p.phase) * 26) * dt) / w;
            if (p.y > 1.04) petals[i] = petal();
            if (!p.img.complete || !p.img.naturalWidth) continue;
            ctx.save();
            ctx.translate(p.x * w, p.y * h);
            ctx.rotate(p.phase * p.spin);
            ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.cos(p.phase * 1.3)));
            ctx.drawImage(p.img, -p.size / 2, -p.size / 2, p.size, p.size);
            ctx.restore();
         }
         ctx.globalAlpha = 1;
         frame = requestAnimationFrame(draw);
      };
      frame = requestAnimationFrame(draw);
      return () => cancelAnimationFrame(frame);
   }, [flower, night]);
   return <canvas ref={ref} data-tet-sky="" />;
}

function useReducedMotion() {
   const [reduced, setReduced] = useState(true);
   useEffect(() => {
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setReduced(query.matches);
      update();
      query.addEventListener('change', update);
      return () => query.removeEventListener('change', update);
   }, []);
   return reduced;
}

export function TetDecorations({ night }: { night: boolean }) {
   const hidden = useSharedThemeStore((state) => state.selection.hiddenDecorations);
   const reducedMotion = useReducedMotion();
   // Nothing falls on or covers a timeline: it is a data view.
   // VI: Không có gì rơi hay che lên timeline: đây là màn hình dữ liệu.
   const dataView = /\/timeline$/.test(usePathname() ?? '');
   const tray = useRef<HTMLImageElement>(null);
   const flower = night ? 'dao' : 'mai';
   const branches = !hidden?.branches;
   const lanterns = !hidden?.lanterns;

   // The tray fades under the pointer so the rows behind it stay readable.
   // VI: Mâm bánh mờ đi khi rê chuột vào để vẫn đọc được dòng phía sau.
   useEffect(() => {
      const move = (event: PointerEvent) => {
         const image = tray.current;
         if (!image) return;
         const r = image.getBoundingClientRect();
         const over =
            event.clientX > r.left &&
            event.clientX < r.right &&
            event.clientY > r.top &&
            event.clientY < r.bottom;
         image.style.opacity = over ? '0.12' : '1';
      };
      window.addEventListener('pointermove', move);
      return () => window.removeEventListener('pointermove', move);
   }, []);

   return (
      <>
         {(branches || lanterns) && <span data-tet-band="" hidden />}
         {!hidden?.tray && !dataView && <span data-tet-tray="" hidden />}
         {/* The warm light stays behind the content. VI: Ánh sáng ấm nằm sau nội dung. */}
         <div className={night ? 'tet tet-night' : 'tet'} aria-hidden="true" style={{ zIndex: -1 }}>
            <div className="tet-glow" />
         </div>
         <div
            className={night ? 'tet tet-night' : 'tet'}
            aria-hidden="true"
            style={{ zIndex: 30 }}
            data-tet=""
         >
            {branches && <Garland flower={`flower-${flower}`} lanterns={lanterns} />}
            {!hidden?.petals && !reducedMotion && !dataView && (
               <Sky flower={flower} night={night} />
            )}
            <div className="tet-corner">
               {lanterns && (
                  <>
                     <TetLantern name="lixi-a" right={208} top={14} width={24} delay={-1.2} />
                     <TetLantern name="lantern-b" right={122} top={10} width={36} delay={-2.4} />
                     <TetLantern name="lantern-a" right={40} top={16} width={44} delay={0} />
                     <TetLantern name="lixi-b" right={6} top={22} width={24} delay={-3.1} />
                  </>
               )}
               {branches && <img className="tet-branch" src={tetImage(flower)} alt="" />}
            </div>
            <div className="tet-left">
               {branches && <img className="tet-branch-left" src={tetImage(flower)} alt="" />}
               {lanterns && (
                  <>
                     <TetLantern name="lantern-a" left={34} top={16} width={44} delay={-1.7} />
                     <TetLantern name="lantern-b" left={112} top={10} width={36} delay={-3.6} />
                  </>
               )}
            </div>
            {!hidden?.tray && !dataView && (
               <img className="tet-tray" ref={tray} src={tetImage('banhchung')} alt="" />
            )}
         </div>
      </>
   );
}
