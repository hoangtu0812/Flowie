'use client';

import { defineTheme, Theme } from '@astryxdesign/core/theme';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';
import { astryxMessages } from '@/features/shared/astryx-messages.vi';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { useTheme } from 'next-themes';
import { useSharedTheme } from '@/store/shared-theme-store';
import type { Theme as SharedTheme } from '@flowie/themes';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

/** Keeps updated features on the same tokens without overriding legacy user themes. */
export function DesignSurface({ children, preset }: { children: ReactNode; preset?: SharedTheme }) {
   const { forcedTheme, resolvedTheme } = useTheme();
   const selected = useSharedTheme();
   const shared = preset ?? selected;
   const theme = useMemo(() => {
      const colors = shared?.colors;
      if (!shared || !colors) return neutralTheme;
      const tokens = {
         '--color-background-body': colors.background,
         '--color-background-surface': colors.card,
         '--color-background-card': colors.card,
         '--color-background-popover': colors.popover,
         '--color-background-muted': colors.muted,
         '--color-accent': colors.primary,
         '--color-accent-muted': colors.accent,
         '--color-on-accent': colors.primaryForeground,
         '--color-text-primary': colors.foreground,
         '--color-text-secondary': colors.mutedForeground,
         '--color-icon-primary': colors.foreground,
         '--color-icon-secondary': colors.mutedForeground,
         '--color-border': colors.border,
      };
      return defineTheme({
         name: `shared-${shared.id}`,
         extends: neutralTheme,
         tokens: Object.fromEntries(Object.entries(tokens).filter(([, value]) => value)),
      });
   }, [shared]);
   // Keep the first client render identical to SSR before applying the browser's saved theme.
   const [mounted, setMounted] = useState(false);
   useEffect(() => setMounted(true), []);
   const locale = useUiPreferencesStore((state) => state.locale);
   return (
      <InternationalizationProvider locale={locale} messages={astryxMessages}>
         <Theme
            theme={theme}
            mode={
               mounted && (shared?.base ?? forcedTheme ?? resolvedTheme) === 'light'
                  ? 'light'
                  : 'dark'
            }
         >
            {children}
         </Theme>
      </InternationalizationProvider>
   );
}
