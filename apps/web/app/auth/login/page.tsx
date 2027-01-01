'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { useLocale } from '@/features/shared/use-locale';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { AuthCard } from '@/features/identity/auth-card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthProviderStatus, useAuthProviders } from '@/features/identity/auth-providers';
import { withBasePath, withNext } from '@/lib/base-path';

type AuthPayload = {
   data: {
      mfaRequired?: boolean;
      workspace: { slug: string } | null;
      user: { isPlatformAdmin: boolean };
   };
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export default function LoginPage() {
   const { t } = useLocale();
   const router = useRouter();
   const searchParams = useSearchParams();
   const [error, setError] = useState<string | null>(null);
   const [isSubmitting, setIsSubmitting] = useState(false);
   const providers = useAuthProviders();
   const [timezone, setTimezone] = useState('UTC');

   useEffect(() => {
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
      const microsoftError = searchParams.get('azure_error');
      if (microsoftError) setError(microsoftError);
   }, [searchParams]);

   const microsoftHref = useMemo(() => {
      const parameters = new URLSearchParams({
         timezone,
      });
      const next = searchParams.get('next');
      if (next) parameters.set('next', next);
      // "Use another account" came here, so Microsoft must ask which one instead of taking the last.
      // VI: Người dùng tới từ "Dùng tài khoản khác", nên Microsoft phải hỏi chọn tài khoản thay vì lấy
      // tài khoản gần nhất.
      if (searchParams.has('switch')) parameters.set('select_account', 'true');
      return `${apiUrl}/auth/microsoft/start?${parameters.toString()}`;
   }, [searchParams, timezone]);

   async function onSubmit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (!providers.passwordEnabled) return;
      const formData = new FormData(event.currentTarget);
      setError(null);
      setIsSubmitting(true);
      try {
         const response = await fetch(`${apiUrl}/auth/login`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
               email: formData.get('email'),
               password: formData.get('password'),
               timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
               next: searchParams.get('next'),
            }),
         });
         const payload = (await response.json()) as AuthPayload & { message?: string | string[] };
         if (!response.ok) {
            throw new Error(Array.isArray(payload.message) ? payload.message[0] : payload.message);
         }
         if (payload.data.mfaRequired) {
            router.replace(withNext('/auth/mfa', searchParams.get('next')));
            return;
         }
         const next = searchParams.get('next');
         const safeNext =
            next?.startsWith('/') &&
            !next.startsWith('//') &&
            !next.includes('\\') &&
            !/[\u0000-\u001f]/.test(next)
               ? next
               : null;
         // Authentication changes cookies outside Next's router cache; discard anonymous prefetches.
         window.location.replace(withBasePath(safeNext ?? '/'));
      } catch (caughtError) {
         setError(caughtError instanceof Error ? caughtError.message : t('signInFailed'));
      } finally {
         setIsSubmitting(false);
      }
   }

   return (
      <AuthCard
         title={t('welcome')}
         description={t('signInDescription')}
         loading={isSubmitting}
         footer={
            providers.passwordEnabled && (
               <>
                  {t('noAccount')}{' '}
                  <Link href="/auth/register" className="font-medium text-foreground underline">
                     {t('createAccount')}
                  </Link>
               </>
            )
         }
      >
         <AuthProviderStatus {...providers} />
         {error && <Text role="alert">{error}</Text>}
         {providers.state === 'ready' && providers.microsoftEnabled && (
            <>
               <Button variant="outline" className="w-full" asChild>
                  <a href={microsoftHref}>{t('microsoft')}</a>
               </Button>
               <Text>{t('microsoftOnly')}</Text>
            </>
         )}
         {providers.passwordEnabled && (
            <form className="space-y-4" onSubmit={onSubmit}>
               <VStack gap={2}>
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" name="email" type="email" autoComplete="email" required />
               </VStack>
               <VStack gap={2}>
                  <Label htmlFor="password">{t('password')}</Label>
                  <Input
                     id="password"
                     name="password"
                     type="password"
                     autoComplete="current-password"
                     required
                  />
               </VStack>
               <Button className="w-full" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? t('signingIn') : t('signIn')}
               </Button>
               <Link href="/auth/forgot-password" className="text-sm underline">
                  {t('forgotPassword')}
               </Link>
            </form>
         )}
      </AuthCard>
   );
}
