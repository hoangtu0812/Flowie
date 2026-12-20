'use client';

import { useSharedTheme, useSharedThemeStore, useWebSeasonal } from '@/store/shared-theme-store';
import { readableBackground, resolveEffects } from '@flowie/themes';
import { EffectsLayer } from '@flowie/themes/effects';
import { SeasonalDecorations } from '@flowie/themes/seasonal';
import { useMemo } from 'react';

export function SharedThemeEffects() {
   const theme = useSharedTheme();
   const seasonal = useWebSeasonal();
   const enabled = useSharedThemeStore((state) => state.selection.effects);
   const effects = useMemo(() => {
      if (!theme?.effects) return undefined;
      const resolved = resolveEffects(theme.effects, theme.base === 'dark');
      const background = readableBackground(theme.colors, resolved.background);
      return background && { ...resolved, background };
   }, [theme]);
   if (!enabled) return null;
   return (
      <>
         {effects && <EffectsLayer active effects={effects} />}
         {seasonal && <SeasonalDecorations seasonal={seasonal} active />}
      </>
   );
}
