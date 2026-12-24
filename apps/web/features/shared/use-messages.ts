'use client';
import { useCallback } from 'react';
import { useActiveLocale } from './active-locale';
import { messageText, type MessageParameters } from './messages';
export function useMessages<T extends Readonly<Record<string, string>>>(catalog: T) {
   const locale = useActiveLocale();
   return useCallback(
      (key: keyof T & string, parameters?: MessageParameters) =>
         messageText(locale, catalog, key, parameters),
      [locale, catalog]
   );
}
