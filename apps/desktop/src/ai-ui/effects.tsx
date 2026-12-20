// Theme data selects bounded parameters; the app owns every path, colour blend and animation loop.
// VI: Theme chọn các tham số có giới hạn; app kiểm soát mọi đường vẽ, phép pha màu và vòng lặp hoạt ảnh.
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { effectParticleCount, FROST, frostReadable, resolveEffects, type ResolvedEffects } from '../ai/theme-format';
import { useApp } from './store';

const FRAME_MS = 1000 / 30;
const TURN = Math.PI * 2;
const SPRITE_SIZE = 48;
const CRYSTAL_PATH = 'M12 2v20M3.34 7l17.32 10M3.34 17l17.32-10M9 4l3 3 3-3M9 20l3-3 3 3';

type Background = ResolvedEffects['background'];
type Frost = ResolvedEffects['composer'];
type Particle = {
   x: number; y: number; size: number; speed: number; opacity: number; drift: number;
   phase: number; sprite: number; angle: number; spin: number; sway: number;
};

const mix = (min: number, max: number, fraction: number) => min + (max - min) * fraction;

// Each shape is rasterized once on a detached canvas. No per-frame paths or filters are needed.
// VI: Mỗi hình được vẽ một lần lên canvas tách rời. Mỗi khung hình không cần tạo đường vẽ hay bộ lọc.
function makeSprites(effect: Background) {
   const [red, green, blue] = effect.color;
   const rgb = [red, green, blue].join(' ');
   const ink = 'rgb(' + rgb + ')';
   return effect.shapes.map((shape) => {
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = SPRITE_SIZE;
      const ctx = sprite.getContext('2d');
      if (!ctx) return sprite;
      ctx.translate(24, 24);
      ctx.beginPath();
      ctx.strokeStyle = ink;
      ctx.fillStyle = ink;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      switch (shape) {
         case 'dot': {
            const gradient = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
            gradient.addColorStop(0, ink);
            gradient.addColorStop(0.55, 'rgb(' + rgb + ' / 0.8)');
            gradient.addColorStop(1, 'rgb(' + rgb + ' / 0)');
            ctx.fillStyle = gradient;
            ctx.arc(0, 0, 22, 0, TURN);
            ctx.fill();
            break;
         }
         case 'star':
         case 'crystal':
            for (let i = 0; i < 8; i++) {
               const angle = i * TURN / 8;
               const radius = i % 2 ? 5 : i % 4 ? 14 : 22;
               ctx.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
            }
            ctx.closePath();
            if (shape === 'star') ctx.fill();
            else {
               ctx.lineWidth = 3;
               ctx.stroke();
            }
            break;
         case 'flake6':
            for (let arm = 0; arm < 6; arm++) {
               ctx.moveTo(0, 0);
               ctx.lineTo(0, -21);
               ctx.moveTo(-6, -17);
               ctx.lineTo(0, -11);
               ctx.lineTo(6, -17);
               ctx.rotate(TURN / 6);
            }
            ctx.lineWidth = 3.5;
            ctx.stroke();
            break;
         case 'streak':
            ctx.moveTo(0, -21);
            ctx.lineTo(0, 21);
            ctx.lineWidth = 3.5;
            ctx.stroke();
            break;
      }
      return sprite;
   });
}

export function useThemeEffects() {
   const effects = useApp((state) => state.theme?.effects);
   const on = useApp((state) => state.settings?.effects !== false);
   const dark = useApp((state) => state.dark);
   return useMemo(() => resolveEffects(on ? effects : undefined, dark), [on, effects, dark]);
}

// The gate sees the same opacity and colour bounds as the renderer, including a custom wallpaper when present.
// VI: Bộ kiểm tra dùng cùng giới hạn độ mờ và màu với trình vẽ, kể cả wallpaper tùy chỉnh khi có.
export function useFrost() {
   const effects = useThemeEffects();
   const theme = useApp((state) => state.theme);
   const dark = useApp((state) => state.dark);
   return useMemo(() => {
      if (effects.composer.kind !== 'frost') return undefined;
      const css = getComputedStyle(document.documentElement);
      const read = (name: string) => css.getPropertyValue(name).trim();
      const wallpaperOpacity = theme?.wallpaperUrl ? theme.wallpaper?.opacity ?? 0.2 : 0;
      const readable = frostReadable(
         { background: read('--background'), foreground: read('--foreground'), mutedForeground: read('--muted-foreground') },
         dark, effects, wallpaperOpacity
      );
      return readable ? effects.composer : undefined;
   }, [effects, theme, dark]);
}

export function frostStyle(frost: Frost | undefined, preview = false): CSSProperties | undefined {
   if (!frost) return undefined;
   const top = frost.ledgeTop * (preview ? 0.55 : 1);
   const bottom = frost.ledgeBottom * (preview ? 0.55 : 1);
   return {
      '--frost-glass': (frost.glassOpacity * 100) + '%',
      '--snow-ledge': frost.ledgeColor,
      '--snow-glow': frost.glow,
      '--snow-top': top + 'px',
      '--snow-bottom': bottom + 'px',
      marginBlockStart: preview ? undefined : top,
      marginBlockEnd: bottom,
   } as CSSProperties;
}

// The ledges have their own space outside the text; the cluster opacity applies once even if crystals overlap.
// VI: Hai gờ có khoảng trống riêng ngoài vùng chữ; độ mờ áp dụng một lần cho cả cụm dù các bông chồng lên nhau.
export function FrostDecoration({ frost }: { frost: Frost }) {
   const gradient = useId();
   const dark = useApp((state) => state.dark);
   const [red, green, blue, tint] = FROST.tint[dark ? 'dark' : 'light'];
   const peaks = [5, 6, 3, 5, 4, 7, 4, 5, 2, 6, 5, 7, 3, 6, 4, 7, 5, 6, 3, 5, 6];
   const y = (height: number) => mix(3, height, frost.waviness);
   const ledge = 'M0 14 Q8 ' + y(7) + ' 20 ' + y(peaks[0]) +
      peaks.slice(1).map((height, i) => {
         const x = (i + 1) * 28 + 20;
         return ' C' + (x - 19) + ' ' + y(peaks[i]) + ' ' + (x - 9) + ' ' + y(height) + ' ' + x + ' ' + y(height);
      }).join('') + ' Q592 ' + y(7) + ' 600 14Z';
   return (
      <span aria-hidden className="frost-decoration">
         <svg className="frost-gradient" width="0" height="0">
            <defs>
               <linearGradient id={gradient} x2="0" y2="1">
                  <stop offset="20%" stopColor="var(--snow-ledge)" />
                  <stop offset="100%" stopColor="var(--snow-ledge-base)" />
               </linearGradient>
            </defs>
         </svg>
         {(['top', 'bottom'] as const).map((edge) =>
            (edge === 'top' ? frost.ledgeTop : frost.ledgeBottom) > 0 && (
               <svg key={edge} data-frost-ledge={edge} viewBox="0 0 600 14" preserveAspectRatio="none">
                  <path d={ledge} fill={'url(#' + gradient + ')'} />
               </svg>
            )
         )}
         {frost.crystals > 0 && (
            <span data-frost-crystals className="absolute inset-0 overflow-hidden rounded-[inherit]"
               style={{ color: 'rgb(' + [red, green, blue].join(' ') + ')', opacity: tint * FROST.crystalOpacity }}>
               {Array.from({ length: frost.crystals }, (_, index) => {
                  const right = index % 2 === 0;
                  const offset = (index * 27) % 85;
                  const inset = 4 + (index * 17) % 28;
                  const size = frost.crystalSize * (index % 3 ? 1 : 0.7);
                  return (
                     <svg key={index} data-frost-crystal viewBox="0 0 24 24" className="absolute"
                        style={{ width: size, height: size, ...(right ? { right: offset, top: inset } : { left: offset, bottom: inset }) }}>
                        {index % 3 === 0 ? <circle cx="12" cy="12" r="4" fill="currentColor" /> : (
                           <path d={CRYSTAL_PATH} fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                        )}
                     </svg>
                  );
               })}
            </span>
         )}
      </span>
   );
}

function useReducedMotion() {
   const query = '(prefers-reduced-motion: reduce)';
   const [reduced, setReduced] = useState(() => matchMedia(query).matches);
   useEffect(() => {
      const list = matchMedia(query);
      const change = () => setReduced(list.matches);
      change();
      list.addEventListener('change', change);
      return () => list.removeEventListener('change', change);
   }, []);
   return reduced;
}

// The isolated parent puts this negative z-index canvas above its background and below the chat. Applying the
// opacity cap to the whole canvas keeps even overlapping sprites within the contrast gate's bounds.
// VI: Phần tử cha cô lập đặt canvas z-index âm trên nền và dưới chat. Giới hạn độ mờ cho cả canvas giữ các
// VI: sprite chồng nhau trong giới hạn của phép kiểm tra tương phản.
export function EffectsLayer({ effects, active }: { effects: ResolvedEffects; active: boolean }) {
   const canvas = useRef<HTMLCanvasElement>(null);
   const reduced = useReducedMotion();
   const shown = useApp((state) => state.shown === true);
   const effect = effects.background;
   const enabled = effectParticleCount(960, 640, effect) > 0;
   const running = enabled && active && shown && !reduced;

   useEffect(() => {
      const element = canvas.current;
      const context = element?.getContext('2d');
      if (!element || !context || !running) return;
      const sprites = makeSprites(effect);
      const rain = effect.kind === 'rain';
      const particles: Particle[] = [];
      let width = 0;
      let height = 0;
      let ratio = 1;
      const spawn = (initial: boolean): Particle => {
         const depth = Math.min(effect.layers - 1, Math.floor(Math.random() ** 1.5 * effect.layers));
         const parallax = effect.layers === 1 ? 0.5 : depth / (effect.layers - 1);
         const detail = (depth + Math.random()) / effect.layers;
         const size = mix(effect.size.min, effect.size.max, detail);
         const sprite = Math.min(sprites.length - 1, Math.floor(detail * sprites.length));
         return {
            x: Math.random() * width, y: initial ? Math.random() * height : -size,
            size, sprite, phase: Math.random() * TURN,
            speed: (rain ? mix(220, 570, parallax) : mix(12, 44, parallax)) * effect.speed,
            drift: effect.wind * (rain ? 120 : mix(12, 38, parallax)),
            opacity: mix(effect.opacity.min, effect.opacity.max, detail) / effect.opacity.max,
            angle: effect.shapes[sprite] === 'streak' ? -effect.wind * 0.35 : Math.random() * TURN,
            spin: effect.rotation * mix(0.08, 0.8, parallax) * (Math.random() < 0.5 ? -1 : 1),
            sway: effect.sway * mix(3, 21, parallax),
         };
      };
      const fit = () => {
         const nextWidth = element.clientWidth;
         const nextHeight = element.clientHeight;
         const nextRatio = Math.min(devicePixelRatio || 1, 2, 2048 / Math.max(nextWidth, nextHeight, 1));
         if (nextWidth === width && nextHeight === height && nextRatio === ratio) return;
         width = nextWidth;
         height = nextHeight;
         ratio = nextRatio;
         element.width = Math.round(width * ratio);
         element.height = Math.round(height * ratio);
         const count = effectParticleCount(width, height, effect);
         particles.length = 0;
         for (let index = 0; index < count; index++) particles.push(spawn(true));
         element.dataset.effectsParticles = String(count);
      };
      fit();
      const resize = new ResizeObserver(fit);
      resize.observe(element);
      let frame = 0;
      let last = performance.now();
      let elapsed = 0;
      const draw = (now: number) => {
         frame = requestAnimationFrame(draw);
         if (now - last < FRAME_MS || !particles.length) return;
         // Clamp long gaps so a stalled renderer does not jump the particles forward.
         // VI: Giới hạn quãng dài để hạt không nhảy xa khi trình vẽ bị nghẽn.
         const step = Math.min(now - last, 100) / 1000;
         last = now;
         elapsed += step;
         context.setTransform(ratio, 0, 0, ratio, 0, 0);
         context.clearRect(0, 0, width, height);
         for (const particle of particles) {
            particle.y += particle.speed * step;
            particle.x += particle.drift * step;
            if (particle.y > height + particle.size) Object.assign(particle, spawn(false));
            const margin = particle.size + particle.sway;
            if (particle.x > width + margin) particle.x = -margin;
            if (particle.x < -margin) particle.x = width + margin;
            const x = particle.x + Math.sin(elapsed * 0.85 + particle.phase) * particle.sway;
            particle.angle += particle.spin * step;
            const cosine = Math.cos(particle.angle) * ratio;
            const sine = Math.sin(particle.angle) * ratio;
            context.setTransform(cosine, sine, -sine, cosine, x * ratio, particle.y * ratio);
            context.globalAlpha = particle.opacity;
            const half = particle.size / 2;
            context.drawImage(sprites[particle.sprite], -half, -half, particle.size, particle.size);
         }
      };
      frame = requestAnimationFrame(draw);
      return () => {
         cancelAnimationFrame(frame);
         resize.disconnect();
      };
   }, [running, effect]);

   if (!enabled || reduced) return null;
   return (
      <canvas ref={canvas} aria-hidden data-effects={effect.kind} data-effects-state={running ? 'running' : 'paused'}
         className="pointer-events-none absolute inset-0 -z-10 size-full" style={{ opacity: effect.opacity.max * effect.color[3] }} />
   );
}
