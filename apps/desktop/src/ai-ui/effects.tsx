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
import { useEffect, useMemo, useRef, useState } from 'react';
import { FROST, frostReadable, type ThemeEffects } from '../ai/theme-format';
import { useApp } from './store';

// At intensity 1 on a 960x640 area or larger; a smaller canvas, such as the Settings preview, gets fewer.
// VI: Ở cường độ 1 trên diện tích 960x640 trở lên; canvas nhỏ hơn, như ô xem trước trong Settings, có ít hơn.
const MOST = { snow: 160, rain: 200 };
const AREA = 960 * 640;
const FRAME_MS = 1000 / 30;
const INTENSITY = 0.6;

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

type Particle = { x: number; y: number; size: number; speed: number; drift: number; phase: number };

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

   useEffect(() => {
      const element = canvas.current;
      const context = element?.getContext('2d');
      if (!element || !context || !kind || !running) return;
      let width = 0;
      let height = 0;
      const fit = () => {
         const ratio = Math.min(devicePixelRatio || 1, 2);
         width = element.clientWidth;
         height = element.clientHeight;
         element.width = Math.round(width * ratio);
         element.height = Math.round(height * ratio);
         context.setTransform(ratio, 0, 0, ratio, 0, 0);
      };
      fit();
      const resize = new ResizeObserver(fit);
      resize.observe(element);
      const count = Math.max(12, Math.round(MOST[kind] * intensity * Math.min(1, (width * height) / AREA)));
      const spawn = (anywhere: boolean): Particle => ({
         x: Math.random() * width,
         y: anywhere ? Math.random() * height : -20,
         size: kind === 'snow' ? 1 + Math.random() * 2.2 : 9 + Math.random() * 9,
         speed: kind === 'snow' ? 18 + Math.random() * 30 : 380 + Math.random() * 220,
         drift: kind === 'snow' ? 6 + Math.random() * 14 : 40,
         phase: Math.random() * Math.PI * 2,
      });
      const particles = Array.from({ length: count }, () => spawn(true));
      // Pale enough to stay behind the text: white flakes on dark, slate-blue on light.
      // VI: Đủ nhạt để nằm sau chữ: hạt trắng trên nền tối, xanh xám trên nền sáng.
      const flake = FROST.flake[dark ? 'dark' : 'light'];
      const colour = kind === 'snow' ? `rgba(${flake.join(',')})` : dark ? 'rgba(185,205,235,0.32)' : 'rgba(80,110,150,0.3)';
      let frame = 0;
      let last = performance.now();
      const draw = (now: number) => {
         frame = requestAnimationFrame(draw);
         if (now - last < FRAME_MS) return;
         // A long gap (a stall, a tab switch) moves the particles one ordinary step, not a jump.
         // VI: Một quãng dài (bị nghẽn, đổi tab) chỉ dịch hạt một bước thường, không nhảy.
         const step = Math.min(now - last, 100) / 1000;
         last = now;
         context.clearRect(0, 0, width, height);
         context.beginPath();
         for (const particle of particles) {
            particle.y += particle.speed * step;
            particle.x += kind === 'snow' ? Math.sin(now / 1400 + particle.phase) * particle.drift * step : particle.drift * step;
            if (particle.y > height + 20 || particle.x > width + 20) Object.assign(particle, spawn(false));
            if (kind === 'snow') {
               context.moveTo(particle.x + particle.size, particle.y);
               context.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
            } else {
               context.moveTo(particle.x, particle.y);
               context.lineTo(particle.x - particle.size * 0.08, particle.y - particle.size);
            }
         }
         if (kind === 'snow') {
            context.fillStyle = colour;
            context.fill();
         } else {
            context.strokeStyle = colour;
            context.lineWidth = 1;
            context.stroke();
         }
      };
      frame = requestAnimationFrame(draw);
      return () => {
         cancelAnimationFrame(frame);
         resize.disconnect();
      };
   }, [running, kind, intensity, dark]);

   if (!kind || reduced) return null;
   return (
      <canvas
         ref={canvas}
         aria-hidden
         data-effects={kind}
         data-effects-state={running ? 'running' : 'paused'}
         className="pointer-events-none absolute inset-0 -z-10 size-full"
      />
   );
}
