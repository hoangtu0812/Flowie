'use client';
import { useActiveLocale } from './active-locale';
import { translate, localeTag, type MessageKey } from './locale';
export function useLocale() {
   const locale = useActiveLocale();
   return { locale, tag: localeTag(locale), t: (key: MessageKey) => translate(locale, key) };
}
