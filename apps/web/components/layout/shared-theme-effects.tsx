'use client';

import { useSharedTheme, useSharedThemeStore } from '@/store/shared-theme-store';
import { readableBackground, resolveEffects } from '@flowie/themes';
import { EffectsLayer } from '@flowie/themes/effects';
import { useMemo } from 'react';

export function SharedThemeEffects() {
   const theme = useSharedTheme();
   const enabled = useSharedThemeStore((state) => state.selection.effects);
   const effects = useMemo(() => {
      if (!theme?.effects) return undefined;
      const resolved = resolveEffects(theme.effects, theme.base === 'dark');
      const background = readableBackground(theme.colors, resolved.background);
      return background && { ...resolved, background };
   }, [theme]);
   if (!enabled || !effects) return null;
   return <EffectsLayer active effects={effects} />;
}
