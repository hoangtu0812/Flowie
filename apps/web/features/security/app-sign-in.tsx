'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { AuthCard } from '@/features/identity/auth-card';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/security/messages.vi';
import { withNext } from '@/lib/base-path';
import { ApiRequestError, responseData } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';
import { authApi } from './types';

// 32 bytes in base64url, the only form the API takes. VI: 32 byte dạng base64url, dạng duy nhất API nhận.
const WELL_FORMED = /^[\w-]{43}$/;
const REASONS = {
   expired: 'Your session was renewed. Press Allow again.',
   limit: 'Too many sign-ins in the last hour. Try again later.',
   refused: 'The app could not be signed in. Go back to the app and try again.',
} as const;

/**
 * Asks whether the Flowie app on this phone may sign in as the person this browser is signed in as
 * (DTD-2462). It always asks: the server cannot tell which app opened the page, so the press is the
 * consent. The answer is a plain form, because a code fetched as JSON could be read by a script.
 * VI: Hỏi có cho app Flowie trên điện thoại này đăng nhập bằng tài khoản mà trình duyệt đang dùng không
 * VI: (DTD-2462). Luôn hỏi: máy chủ không biết app nào đã mở trang, nên chính lượt bấm là sự đồng ý. Câu
 * VI: trả lời là form thường, vì mã lấy về dạng JSON thì script đọc được.
 */
export default function AppSignIn() {
   const tx = useMessages(messages);
   const router = useRouter();
   const parameters = useSearchParams();
   const challenge = parameters.get('challenge') ?? '',
      state = parameters.get('state') ?? '',
      reason = parameters.get('error');
   const asked = WELL_FORMED.test(challenge) && WELL_FORMED.test(state);
   const here = `/auth/app?${new URLSearchParams({ challenge, state })}`;
   const [account, setAccount] = useState<{ name: string; email: string }>();
   const [failed, setFailed] = useState(false);
   const [attempt, setAttempt] = useState(0);
   const [sent, setSent] = useState(false);

   useEffect(() => {
      if (!asked) return;
      let current = true;
      setFailed(false);
      // Renews an access cookie that has run out, so "Allow" finds a live session.
      // VI: Làm mới cookie access đã hết hạn, để "Cho phép" gặp một phiên còn sống.
      authenticatedFetch(`${authApi.replace(/\/auth$/, '')}/users/me`)
         .then((response) => responseData<{ name: string; email: string }>(response))
         .then(
            (data) => current && setAccount(data),
            (cause) => {
               if (!current) return;
               if (cause instanceof ApiRequestError && cause.status === 401)
                  router.replace(withNext('/auth/login', here));
               else setFailed(true);
            }
         );
      return () => void (current = false);
   }, [asked, here, router, attempt]);

   return (
      <AuthCard
         title={tx('Let the Flowie app sign in?')}
         description={
            asked
               ? tx(
                    'The Flowie app on this phone wants to sign in with the account below. Allow it only if you have just pressed Sign in in the app.'
                 )
               : tx('This page opens from the Flowie app on your phone. Press Sign in there.')
         }
         loading={asked && !account && !failed}
         footer={
            account && (
               <Link href={`${withNext('/auth/login', here)}&switch=1`} className="underline">
                  {tx('Use another account')}
               </Link>
            )
         }
      >
         {reason && !sent && (
            <Text role="alert">
               {tx(
                  Object.hasOwn(REASONS, reason)
                     ? REASONS[reason as keyof typeof REASONS]
                     : REASONS.refused
               )}
            </Text>
         )}
         {asked && !account && !failed && <Text role="status">{tx('Loading your account…')}</Text>}
         {failed && (
            <>
               <Text role="alert">{tx('Could not load your account.')}</Text>
               <Button
                  label={tx('Try again')}
                  variant="secondary"
                  onClick={() => setAttempt((count) => count + 1)}
               />
            </>
         )}
         {account && (
            <form method="post" action={`${authApi}/app/codes`} onSubmit={() => setSent(true)}>
               <input type="hidden" name="challenge" value={challenge} />
               <input type="hidden" name="state" value={state} />
               <VStack gap={4} width="100%">
                  <VStack gap={1}>
                     <Text weight="semibold">{account.name}</Text>
                     <Text>{account.email}</Text>
                  </VStack>
                  <Button type="submit" variant="primary" size="lg" label={tx('Allow')} />
                  {sent && (
                     <Text role="status">
                        {tx(
                           'Returning to the app. If nothing happens, open the app and sign in again.'
                        )}
                     </Text>
                  )}
               </VStack>
            </form>
         )}
      </AuthCard>
   );
}
