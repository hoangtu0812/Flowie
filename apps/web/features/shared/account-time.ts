'use client';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';
import { parseInstant } from '@/lib/time';
import { useActiveLocale } from './active-locale';
import { localeTag } from './locale';
import { useCallback } from 'react';
import { dayIn, formatDate, formatDay } from './date-format';
export function resolvedTimezone(configured: string | null) {
   return configured ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
}
export function useAccountTime() {
   const timezone = useUiPreferencesStore((state) => state.timezone),
      weekStart = useUiPreferencesStore((state) => state.weekStart),
      locale = useActiveLocale();
   return { timezone: resolvedTimezone(timezone), weekStart, locale: localeTag(locale) };
}
/** Date and time of an instant, in the account's language and time zone. VI: Ngày giờ của một thời điểm, theo ngôn ngữ và múi giờ của tài khoản. */
export function useDateFormatter() {
   const { timezone, locale } = useAccountTime();
   return useCallback(
      (value: string | null) => formatDate(value, locale, timezone),
      [timezone, locale]
   );
}
/**
 * Today as the "Overdue" filter counts it: in the account's time zone, or Vietnam's when none is
 * set, whatever zone the browser is in.
 * VI: Hôm nay theo cách bộ lọc "Overdue" tính: theo múi giờ của tài khoản, chưa đặt thì theo giờ
 * VI: Việt Nam, bất kể trình duyệt ở múi giờ nào.
 */
export const useDueToday = () =>
   dayIn(useUiPreferencesStore((state) => state.timezone) ?? 'Asia/Ho_Chi_Minh');
export type DayFormatter = (value: string | null | undefined, short?: boolean) => string;
/** Calendar day (start, end, due date) in the account's language. VI: Ngày lịch (bắt đầu, kết thúc, hạn) theo ngôn ngữ của tài khoản. */
export function useDayFormatter(): DayFormatter {
   const { locale } = useAccountTime();
   return useCallback((value, short) => formatDay(value, locale, short), [locale]);
}
/** Day an instant (created, updated) falls on in the account's time zone. VI: Ngày của một thời điểm (tạo, cập nhật) theo múi giờ của tài khoản. */
export function useInstantDayFormatter(): DayFormatter {
   const { timezone, locale } = useAccountTime();
   return useCallback(
      (value, short) => {
         const date = parseInstant(value ?? '');
         return Number.isFinite(date.getTime())
            ? formatDay(dayIn(timezone, date), locale, short)
            : '—';
      },
      [timezone, locale]
   );
}
