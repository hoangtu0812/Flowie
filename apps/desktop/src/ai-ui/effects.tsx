// Theme effects (DTD-1795): falling snow or rain drawn on a canvas behind the chat, and whether the composer is
// frosted. A theme only names an effect and an intensity (theme-format.ts); the drawing is all here, so a theme
// cannot bring code. The canvas never takes a click (pointer-events none, under the content), keeps a bounded
// number of particles scaled by intensity and by the canvas's area, draws at most 30 frames a second, stops while
// its chat is not in view, the Flowie page covers the pane or the window is hidden or minimised, and is not drawn at
// all when the system asks for reduced motion. Settings › Appearance can turn every effect off whatever the theme says.
// VI: Hiệu ứng theme (DTD-1795): tuyết hay mưa rơi vẽ trên canvas sau chat, và khung nhập có phủ kính mờ không.
// VI: Theme chỉ nêu tên hiệu ứng và cường độ (theme-format.ts); việc vẽ đều ở đây, nên theme không mang được code.
// VI: Canvas không bao giờ nhận click (pointer-events none, nằm dưới nội dung), giữ số hạt có giới hạn theo cường
// VI: độ và diện tích canvas, vẽ tối đa 30 khung hình mỗi giây, dừng khi chat của nó không hiển thị, trang Flowie che
// VI: pane hoặc cửa sổ bị ẩn hay thu nhỏ, và không vẽ gì khi hệ thống yêu cầu giảm chuyển động. Settings › Giao diện
// VI: tắt được mọi hiệu ứng bất kể theme nói gì.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FROST, frostReadable, type ThemeEffects } from '../ai/theme-format';
import { useApp } from './store';

// At intensity 1 on a 960x640 area or larger; a smaller canvas, such as the Settings preview, gets fewer.
// VI: Ở cường độ 1 trên diện tích 960x640 trở lên; canvas nhỏ hơn, như ô xem trước trong Settings, có ít hơn.
const MOST = { snow: 96, rain: 200 };
const AREA = 960 * 640;
const FRAME_MS = 1000 / 30;
const INTENSITY = 0.6;
const TURN = Math.PI * 2;
const SPRITE_SIZE = 32;

const SNOW_LAYERS = [
   { radius: 1.4, speed: 12, opacity: 0.60, sway: 3, spin: 0 },
   { radius: 3.2, speed: 22, opacity: 0.76, sway: 6, spin: 0.16 },
   { radius: 5, speed: 34, opacity: 0.91, sway: 10, spin: 0.26 },
] as const;

// Draw each shape once at a common resolution. The frame loop only scales and rotates these detached canvases.
// VI: Vẽ mỗi hình một lần ở cùng độ phân giải. Vòng lặp khung hình chỉ co giãn và xoay các canvas tách rời này.
function snowSprites(red: number, green: number, blue: number) {
   return SNOW_LAYERS.map((_, index) => {
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = SPRITE_SIZE;
      const ctx = sprite.getContext('2d');
      if (!ctx) return sprite;
      const rgb = `${red} ${green} ${blue}`;
      ctx.translate(SPRITE_SIZE / 2, SPRITE_SIZE / 2);
      ctx.beginPath();
      if (index === 0) {
         const gradient = ctx.createRadialGradient(0, 0, 2, 0, 0, 15);
         gradient.addColorStop(0, `rgb(${rgb})`);
         gradient.addColorStop(0.65, `rgb(${rgb} / 0.8)`);
         gradient.addColorStop(1, `rgb(${rgb} / 0)`);
         ctx.fillStyle = gradient;
         ctx.arc(0, 0, 15, 0, TURN);
         ctx.fill();
      } else {
         for (let arm = 0; arm < 6; arm++) {
            ctx.moveTo(0, 0);
            ctx.lineTo(0, -14);
            if (index === 2) {
               ctx.moveTo(-4, -11);
               ctx.lineTo(0, -7);
               ctx.lineTo(4, -11);
            }
            ctx.rotate(TURN / 6);
         }
         ctx.strokeStyle = `rgb(${rgb})`;
         ctx.lineWidth = index === 2 ? 2.4 : 3;
         ctx.lineCap = 'round';
         ctx.lineJoin = 'round';
         ctx.stroke();
      }
      return sprite;
   });
}

// The theme's effects in use, or none when the person turned effects off in Settings (missing counts as on).
// VI: Hiệu ứng của theme đang dùng, hoặc không có khi người dùng tắt hiệu ứng trong Settings (thiếu tính là bật).
export function useThemeEffects(): ThemeEffects | undefined {
   const effects = useApp((state) => state.theme?.effects);
   const on = useApp((state) => state.settings?.effects !== false);
   return on ? effects : undefined;
}

// Whether the composer is frosted: the theme asks for it and the colours in use keep AA on the glass (frostReadable).
// They are read from <html>, where theme.ts sets them before the theme reaches the store.
// VI: Khung nhập có phủ kính mờ không: theme yêu cầu và màu đang dùng giữ AA trên kính (frostReadable). Màu đọc từ <html>,
// VI: nơi theme.ts đặt chúng trước khi theme vào store.
export function useFrost() {
   const wanted = useThemeEffects()?.composer === 'frost';
   const theme = useApp((state) => state.theme);
   const dark = useApp((state) => state.dark);
   return useMemo(() => {
      if (!wanted) return false;
      const css = getComputedStyle(document.documentElement);
      const read = (name: string) => css.getPropertyValue(name).trim();
      return frostReadable(
         { background: read('--background'), foreground: read('--foreground'), mutedForeground: read('--muted-foreground') },
         dark
      );
   }, [wanted, theme, dark]);
}

// The ledges stay outside the text area. The crystal clusters use the same tint as the glass for contrast checks.
// VI: Hai gờ nằm ngoài vùng chữ. Các cụm bông dùng cùng màu sương với kính để kiểm tra tương phản.
export function FrostDecoration() {
   const gradient = useId();
   const ledge = 'M0 14 Q6 7 22 7 T40 6 Q52 3 64 5 T88 5 Q99 5 113 7 T137 5 T160 6 T184 5 T207 7 T230 5 T256 4 T284 6 T307 5 T329 7 T353 5 T379 6 T404 6 T431 4 T457 6 T480 5 T504 6 T526 4 T550 6 T574 6 Q592 7 600 14Z';
   return (
      <span aria-hidden className="frost-decoration">
         <svg data-frost-ledge="top" viewBox="0 0 600 14" preserveAspectRatio="none">
            <defs>
               <linearGradient id={gradient} x2="0" y2="1">
                  <stop offset="20%" stopColor="var(--snow-ledge)" />
                  <stop offset="100%" stopColor="var(--snow-ledge-base)" />
               </linearGradient>
            </defs>
            <path d={ledge} fill={`url(#${gradient})`} />
         </svg>
         <svg data-frost-ledge="bottom" viewBox="0 0 600 14" preserveAspectRatio="none">
            <path d={ledge} fill={`url(#${gradient})`} />
         </svg>
         {['left', 'right'].map((side) => (
            <svg key={side} data-frost-crystals={side} viewBox="0 0 61 31" fill="currentColor" style={{ opacity: FROST.crystalOpacity }}>
               <path
                  d="M17 2v12m-5.2-9 10.4 6m-10.4 0 10.4-6M42 14v8m-3.5-6 7 4m-7 0 7-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
               />
               <circle cx="6" cy="12" r="1.4" />
               <circle cx="31" cy="9" r="1.15" />
               <circle cx="19" cy="22" r="1.25" />
               <circle cx="55" cy="8" r="1.2" />
            </svg>
         ))}
      </span>
   );
}

function useMedia(query: string) {
   const [matches, setMatches] = useState(() => matchMedia(query).matches);
   useEffect(() => {
      const list = matchMedia(query);
      const change = () => setMatches(list.matches);
      change();
      list.addEventListener('change', change);
      return () => list.removeEventListener('change', change);
   }, [query]);
   return matches;
}

type Particle = { x: number; y: number; radius: number; speed: number; phase: number; layer: number; angle: number; spin: number };

// The falling layer. Its parent must be positioned and isolated (`isolate`) so the canvas's negative z-index puts it
// above the parent's background and below every child. `data-effects-state` tells tests whether frames are drawn.
// VI: Lớp rơi. Phần tử cha phải được định vị và cô lập (`isolate`) để z-index âm của canvas đặt nó trên nền của cha và
// VI: dưới mọi phần tử con. `data-effects-state` cho test biết có đang vẽ khung hình không.
export function EffectsLayer({ effects, active }: { effects?: ThemeEffects; active: boolean }) {
   const canvas = useRef<HTMLCanvasElement>(null);
   const reduced = useMedia('(prefers-reduced-motion: reduce)');
   const shown = useApp((state) => state.shown === true);
   const dark = useApp((state) => state.dark);
   const kind = effects?.background === 'snow' || effects?.background === 'rain' ? effects.background : undefined;
   const intensity = effects?.intensity ?? INTENSITY;
   const running = !!kind && active && shown && !reduced;
   const flake = FROST.flake[dark ? 'dark' : 'light'];

   useEffect(() => {
      const element = canvas.current;
      const context = element?.getContext('2d');
      if (!element || !context || !kind || !running) return;
      const sprites = kind === 'snow' ? snowSprites(flake[0], flake[1], flake[2]) : undefined;
      let width = 0;
      let height = 0;
      let ratio = 1;
      const particles: Particle[] = [];
      const spawn = (anywhere: boolean): Particle => {
         const depth = Math.random();
         const layer = depth < 0.49 ? 0 : depth < 0.82 ? 1 : 2;
         const snow = SNOW_LAYERS[layer];
         return {
            x: Math.random() * width,
            y: anywhere ? Math.random() * height : -20,
            radius: sprites ? snow.radius * (0.8 + Math.random() * 0.4) : 9 + Math.random() * 9,
            speed: sprites ? snow.speed * (0.8 + Math.random() * 0.4) : 380 + Math.random() * 220,
            phase: Math.random() * TURN,
            layer,
            angle: Math.random() * TURN,
            spin: snow.spin * (Math.random() < 0.5 ? -1 : 1),
         };
      };
      const fit = () => {
         const nextRatio = Math.min(devicePixelRatio || 1, 2);
         if (width === element.clientWidth && height === element.clientHeight && ratio === nextRatio) return;
         ratio = nextRatio;
         width = element.clientWidth;
         height = element.clientHeight;
         element.width = Math.round(width * ratio);
         element.height = Math.round(height * ratio);
         const count = Math.max(12, Math.round(MOST[kind] * intensity * Math.min(1, (width * height) / AREA)));
         particles.length = 0;
         for (let index = 0; index < count; index++) particles.push(spawn(true));
      };
      fit();
      const resize = new ResizeObserver(fit);
      resize.observe(element);
      const rainColour = dark ? 'rgba(185,205,235,0.32)' : 'rgba(80,110,150,0.3)';
      let frame = 0;
      let last = performance.now();
      let elapsed = 0;
      const draw = (now: number) => {
         frame = requestAnimationFrame(draw);
         if (now - last < FRAME_MS) return;
         // A long gap (a stall, a tab switch) moves the particles one ordinary step, not a jump.
         // VI: Một quãng dài (bị nghẽn, đổi tab) chỉ dịch hạt một bước thường, không nhảy.
         const step = Math.min(now - last, 100) / 1000;
         last = now;
         elapsed += step;
         context.setTransform(ratio, 0, 0, ratio, 0, 0);
         context.clearRect(0, 0, width, height);
         if (!sprites) context.beginPath();
         for (const particle of particles) {
            particle.y += particle.speed * step;
            if (particle.y > height + 20 || particle.x > width + 20) Object.assign(particle, spawn(false));
            if (sprites) {
               const { layer, radius } = particle;
               const depth = SNOW_LAYERS[layer];
               const x = particle.x + Math.sin(elapsed * 0.85 + particle.phase) * depth.sway;
               particle.angle += particle.spin * step;
               const cosine = Math.cos(particle.angle) * ratio;
               const sine = Math.sin(particle.angle) * ratio;
               context.setTransform(cosine, sine, -sine, cosine, x * ratio, particle.y * ratio);
               context.globalAlpha = depth.opacity;
               context.drawImage(sprites[layer], -radius, -radius, radius * 2, radius * 2);
            } else {
               particle.x += 40 * step;
               context.moveTo(particle.x, particle.y);
               context.lineTo(particle.x - particle.radius * 0.08, particle.y - particle.radius);
            }
         }
         if (!sprites) {
            context.globalAlpha = 1;
            context.strokeStyle = rainColour;
            context.lineWidth = 1;
            context.stroke();
         }
      };
      frame = requestAnimationFrame(draw);
      return () => {
         cancelAnimationFrame(frame);
         resize.disconnect();
      };
   }, [running, kind, intensity, dark, flake]);

   if (!kind || reduced) return null;
   return (
      <canvas
         ref={canvas}
         aria-hidden
         data-effects={kind}
         data-effects-state={running ? 'running' : 'paused'}
         className="pointer-events-none absolute inset-0 -z-10 size-full"
         style={kind === 'snow' ? { opacity: flake[3] } : undefined}
      />
   );
}
