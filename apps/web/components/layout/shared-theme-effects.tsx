'use client';

import { isEmbedded } from '@/lib/embed';
import { isTetTheme } from '@/lib/tet-theme';
import { useSharedTheme, useSharedThemeStore, useWebSeasonal } from '@/store/shared-theme-store';
import { readableBackground, resolveEffects } from '@flowie/themes';
import { EffectsLayer } from '@flowie/themes/effects';
import { SeasonalDecorations } from '@flowie/themes/seasonal';
import { useMemo } from 'react';
import { TetDecorations } from './tet-decorations';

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
   // Every decoration comes from a theme, and the server has none, so the page is asked only in the browser. Inside another app the theme keeps its colours only.
   // VI: Mọi đồ trang trí đều từ theme mà ra, và server không có theme nào, nên chỉ hỏi trang khi ở trong trình duyệt. Nằm trong app khác thì theme chỉ giữ màu.
   if (!enabled || !theme || isEmbedded()) return null;
   return (
      <>
         {effects && <EffectsLayer active effects={effects} />}
         {seasonal && <SeasonalDecorations seasonal={seasonal} active />}
         {isTetTheme(theme.id) && <TetDecorations night={theme.base === 'dark'} />}
      </>
   );
}
