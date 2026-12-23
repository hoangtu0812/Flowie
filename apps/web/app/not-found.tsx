'use client';

import { PreferenceSync } from '@/features/identity/preference-sync';
import { messages } from '@/features/shared/messages.vi';
import { RecoveryScreen } from '@/features/shared/recovery-screen';
import { useMessages } from '@/features/shared/use-messages';

/**
 * Replaces the whole workspace shell, so it loads the account's language and theme itself.
 * VI: Thay cả khung workspace, nên tự tải ngôn ngữ và theme của tài khoản.
 */
export default function NotFound() {
   const tx = useMessages(messages);
   return (
      <main className="h-svh">
         <PreferenceSync />
         <RecoveryScreen
            title={tx('Page not found')}
            message={tx('Check the address, or go back to your workspace.')}
         />
      </main>
   );
}
