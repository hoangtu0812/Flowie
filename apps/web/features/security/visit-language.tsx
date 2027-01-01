'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { LocaleOverride } from '@/features/shared/active-locale';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';

const KEY = 'flowie-sign-in-language';

/**
 * Shows the sign-in pages in the language of the Flowie app that opened them with `lang=vi` or
 * `lang=en` (DTD-2462). It lasts for this tab, because the way through the password, the second step
 * or Microsoft loses the address. A language chosen in this browser wins, and nothing is saved to it.
 * VI: Hiện các trang đăng nhập theo ngôn ngữ của app Flowie đã mở chúng với `lang=vi` hoặc `lang=en`
 * VI: (DTD-2462). Giữ trong tab này, vì đường đi qua mật khẩu, bước hai hay Microsoft làm mất địa chỉ
 * VI: ban đầu. Ngôn ngữ đã tự chọn trong trình duyệt này thì được giữ, và không lưu gì đè lên nó.
 */
export function VisitLanguage({ children }: { children: ReactNode }) {
   const [vietnamese, setVietnamese] = useState(false);
   const chosen = useUiPreferencesStore((state) => state.localeChosen);
   useEffect(() => {
      let lang = new URLSearchParams(window.location.search).get('lang');
      try {
         if (lang === 'vi' || lang === 'en') sessionStorage.setItem(KEY, lang);
         else lang = sessionStorage.getItem(KEY);
      } catch {
         // No storage: this page only. VI: Không có lưu trữ: chỉ trang này.
      }
      setVietnamese(lang === 'vi');
   }, []);
   // English is what a browser has before anybody chooses, so only Vietnamese has to be put over it.
   // VI: Trình duyệt chưa ai chọn thì là tiếng Anh, nên chỉ tiếng Việt mới cần đặt thay.
   return (
      <LocaleOverride.Provider value={vietnamese && !chosen ? 'vi' : undefined}>
         {children}
      </LocaleOverride.Provider>
   );
}
