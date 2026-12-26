'use client';
import { PreferenceSync } from '@/features/identity/preference-sync';
import { messages } from '@/features/shared/messages.vi';
import { RecoveryScreen } from '@/features/shared/recovery-screen';
import { useMessages } from '@/features/shared/use-messages';
import { useErrorReference } from '@/features/shared/error-reporting';

/**
 * Replaces the whole workspace shell, so it loads the account's language and theme itself.
 * VI: Thay cả khung workspace, nên tự tải ngôn ngữ và theme của tài khoản.
 */
export default function ErrorPage({
   error,
   reset,
}: {
   error: Error & { digest?: string };
   reset: () => void;
}) {
   const tx = useMessages(messages);
   const reference = useErrorReference(error.digest);
   return (
      <main className="h-svh">
         <PreferenceSync />
         <RecoveryScreen
            title={tx('This page could not open')}
            message={tx('Try loading the page again or return home.')}
            reference={reference}
            retry={reset}
         />
      </main>
   );
}
