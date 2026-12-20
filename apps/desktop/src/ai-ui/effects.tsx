import { useMemo, type ComponentProps } from 'react';
import { frostReadable, resolveEffects } from '@flowie/themes';
import {
   EffectsLayer as SharedEffectsLayer,
   FrostDecoration as SharedFrostDecoration,
} from '@flowie/themes/effects';
import { useApp } from './store';

export { frostStyle } from '@flowie/themes/effects';

export function EffectsLayer({ active, ...props }: ComponentProps<typeof SharedEffectsLayer>) {
   const shown = useApp((state) => state.shown === true);
   return <SharedEffectsLayer {...props} active={active && shown} />;
}

export function FrostDecoration(props: Omit<ComponentProps<typeof SharedFrostDecoration>, 'dark'>) {
   const dark = useApp((state) => state.dark);
   return <SharedFrostDecoration {...props} dark={dark} />;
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
