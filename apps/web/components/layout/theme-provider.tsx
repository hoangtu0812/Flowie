'use client';

import * as React from 'react';
import { ThemeProvider as NextThemesProvider, ThemeProviderProps } from 'next-themes';
import { ThemeApplier, useThemeBase } from '@/components/layout/theme-applier';
import { useSharedThemeStore } from '@/store/shared-theme-store';

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
   const accountId = useSharedThemeStore((state) => state.accountId);
   const base = useThemeBase();
   // Until the account is known (sign-in, or a page still loading) the default theme shows on this
   // page only: a forced theme is never written to localStorage, so it cannot reach other tabs.
   // VI: Khi chưa biết tài khoản (trang đăng nhập, hoặc trang đang tải), theme mặc định chỉ hiện
   // VI: trên trang này: forced theme không ghi vào localStorage nên không lan sang tab khác.
   const forcedTheme = accountId || base === 'system' ? undefined : base;
   return (
      <NextThemesProvider
         {...props}
         forcedTheme={forcedTheme}
         enableSystem
         enableColorScheme
         disableTransitionOnChange
      >
         <ThemeApplier />
         {children}
      </NextThemesProvider>
   );
}
