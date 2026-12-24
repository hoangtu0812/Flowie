'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import NextLink from 'next/link';
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { FlowieLogo } from '@/components/brand/flowie-logo';
import { DesignSurface } from '@/components/common/design-surface';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { loadCurrentUser } from '@/features/identity/current-user';
import { PreferenceSync } from '@/features/identity/preference-sync';
import { LocaleOverride } from '@/features/shared/active-locale';
import type { Locale } from '@/features/shared/locale';
import { useMessages } from '@/features/shared/use-messages';
import { ApiRequestError } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';
import { messages } from './messages.vi';
import { useRemote } from './parts';

type Person = Awaited<ReturnType<typeof loadCurrentUser>>;
const PersonContext = createContext<Person | undefined>(undefined);
/** The signed-in person; every portal page renders inside the shell. VI: Người đang đăng nhập; mọi trang cổng nằm trong khung này. */
export const usePerson = () => useContext(PersonContext)!;

const LOCALE_KEY = 'flowie.intake-locale';
const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

function Frame({
   children,
   onLocale,
}: {
   children: (person: Person) => ReactNode;
   onLocale: () => void;
}) {
   const tx = useMessages(messages);
   const router = useRouter();
   const pathname = usePathname();
   const { data: person, error, reload } = useRemote(loadCurrentUser);
   const signedOut = error instanceof ApiRequestError && error.status === 401;
   useEffect(() => {
      if (signedOut) router.replace(`/auth/login?next=${encodeURIComponent(pathname)}`);
   }, [signedOut, router, pathname]);
   const signOut = async () => {
      await authenticatedFetch(`${api}/auth/logout`, { method: 'POST' });
      router.replace('/auth/login');
      router.refresh();
   };
   return (
      <VStack className="min-h-svh bg-background">
         <HStack
            as="header"
            gap={3}
            className="sticky top-0 z-10 h-14 shrink-0 items-center border-b bg-container px-4"
         >
            <NextLink href="/intake" className="flex min-w-0 items-center gap-3">
               <FlowieLogo />
               <Text type="label" className="truncate">
                  {tx('Request portal')}
               </Text>
            </NextLink>
            <HStack gap={1} className="ml-auto shrink-0 items-center">
               {person && (
                  <Text type="supporting" className="hidden sm:block">
                     {person.name}
                  </Text>
               )}
               <Button size="sm" variant="ghost" label={tx('Tiếng Việt')} onClick={onLocale} />
               <Button
                  size="sm"
                  variant="ghost"
                  label={tx('Sign out')}
                  onClick={() => void signOut()}
               />
            </HStack>
         </HStack>
         <VStack as="main" gap={4} className="mx-auto w-full min-w-0 max-w-3xl flex-1 px-4 py-6">
            {person ? (
               children(person)
            ) : error && !signedOut ? (
               <QueryState message={error.message} onRetry={reload} />
            ) : (
               <LoadingState />
            )}
         </VStack>
      </VStack>
   );
}

/**
 * Frame of every portal page, outside the workspace: no sidebar, and Vietnamese until the reader
 * picks English on this browser.
 * VI: Khung của mọi trang cổng, nằm ngoài workspace: không có sidebar, và là tiếng Việt cho tới khi
 * VI: người đọc chọn tiếng Anh trên trình duyệt này.
 */
export function PortalShell({ children }: { children: ReactNode }) {
   const [locale, setLocale] = useState<Locale>('vi');
   useEffect(() => {
      try {
         if (localStorage.getItem(LOCALE_KEY) === 'en') setLocale('en');
      } catch {
         // No storage: Vietnamese. VI: Không có lưu trữ: tiếng Việt.
      }
   }, []);
   const toggle = useCallback(() => {
      const next = locale === 'vi' ? 'en' : 'vi';
      setLocale(next);
      try {
         localStorage.setItem(LOCALE_KEY, next);
      } catch {
         // Kept for this visit only. VI: Chỉ giữ trong lần mở này.
      }
   }, [locale]);
   return (
      <LocaleOverride.Provider value={locale}>
         <DesignSurface>
            <PreferenceSync />
            <Frame onLocale={toggle}>
               {(person) => (
                  <PersonContext.Provider value={person}>{children}</PersonContext.Provider>
               )}
            </Frame>
         </DesignSurface>
      </LocaleOverride.Provider>
   );
}
