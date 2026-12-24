'use client';
import { createContext, useContext } from 'react';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';
import type { Locale } from './locale';

/**
 * Language of one part of the app, over the account's own. The request portal uses it: its readers
 * may never have opened Flowie, so it starts in Vietnamese and has its own switch.
 * VI: Ngôn ngữ của một phần app, thay cho ngôn ngữ của tài khoản. Cổng nhận yêu cầu dùng nó: người
 * VI: đọc có thể chưa từng mở Flowie, nên cổng bắt đầu bằng tiếng Việt và có nút đổi riêng.
 */
export const LocaleOverride = createContext<Locale | undefined>(undefined);

export function useActiveLocale(): Locale {
   const override = useContext(LocaleOverride);
   const saved = useUiPreferencesStore((state) => state.locale);
   return override ?? saved;
}
