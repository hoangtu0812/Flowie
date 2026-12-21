'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Selector } from '@astryxdesign/core/Selector';
import {
   Dialog,
   DialogContent,
   DialogDescription,
   DialogHeader,
   DialogTitle,
} from '@/components/ui/dialog';
import { useMessages } from '@/features/shared/use-messages';
import { authApi } from '@/features/security/types';
import { appPathname } from '@/lib/base-path';
import { loadSecretUnlockStatus, verifySecretUnlock, type SecretUnlockStatus } from './secret-api';
import { secretMessages } from './secret-messages';

/**
 * Verification dialog for revealing secret blocks. It asks for the same proof as account-security
 * changes: the Flowie password, or a recent Microsoft sign-in for SSO-only accounts, plus an
 * authenticator or recovery code when MFA is enabled. The server grants a 30-minute window per
 * account; the caller reloads the issue after success.
 * VI: Hộp thoại xác minh để hiện khối bí mật. Nó hỏi cùng bằng chứng như thay đổi bảo mật tài
 * VI: khoản: mật khẩu Flowie, hoặc phiên Microsoft gần đây với tài khoản chỉ dùng SSO, kèm mã ứng
 * VI: dụng xác thực hoặc mã khôi phục khi đã bật MFA. Server cấp phiên 30 phút theo tài khoản;
 * VI: nơi gọi tải lại issue sau khi thành công.
 */
export function SecretUnlockDialog({
   open,
   onOpenChange,
   onUnlocked,
}: {
   open: boolean;
   onOpenChange: (open: boolean) => void;
   onUnlocked: () => Promise<void>;
}) {
   const tx = useMessages(secretMessages);
   const [status, setStatus] = useState<SecretUnlockStatus>();
   const [password, setPassword] = useState('');
   const [code, setCode] = useState('');
   const [kind, setKind] = useState<'AUTHENTICATOR' | 'RECOVERY'>('AUTHENTICATOR');
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');

   useEffect(() => {
      if (!open) return;
      let alive = true;
      setStatus(undefined);
      setPassword('');
      setCode('');
      setKind('AUTHENTICATOR');
      setError('');
      void loadSecretUnlockStatus()
         .then((loaded) => {
            if (alive) setStatus(loaded);
         })
         .catch(() => {
            if (alive) setError(tx('Could not load verification options.'));
         });
      return () => {
         alive = false;
      };
   }, [open, tx]);

   const submit = async (event: FormEvent) => {
      event.preventDefault();
      if (!status || busy) return;
      setBusy(true);
      setError('');
      try {
         await verifySecretUnlock({
            password: status.hasPassword ? password : null,
            code: status.mfaEnabled ? code : null,
            kind,
         });
         await onUnlocked();
         setPassword('');
         setCode('');
         onOpenChange(false);
      } catch (reason) {
         setError(reason instanceof Error ? reason.message : tx('Verification failed.'));
      } finally {
         setBusy(false);
      }
   };

   const factorOptions = [
      { value: 'AUTHENTICATOR', label: tx('Authenticator code') },
      { value: 'RECOVERY', label: tx('Recovery code') },
   ];
   // The backend prepends APP_URL (which already carries the deployment sub-path), so `next`
   // must be the app path without the browser's base path.
   // VI: Backend tự thêm APP_URL (vốn đã chứa đường dẫn con khi triển khai), nên `next` phải là
   // VI: đường dẫn ứng dụng không kèm base path của trình duyệt.
   const nextPath = typeof window === 'undefined' ? '' : appPathname() + window.location.search;
   return (
      <Dialog open={open} onOpenChange={onOpenChange}>
         <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
               <DialogTitle>{tx('Verify to view secret blocks')}</DialogTitle>
               <DialogDescription>
                  {tx('Verify your identity to reveal secret blocks in this issue for 30 minutes.')}
               </DialogDescription>
            </DialogHeader>
            <VStack as="form" onSubmit={submit} gap={3} width="100%">
               {!status && !error && <Text type="supporting">{tx('Loading…')}</Text>}
               {status && !status.hasPassword && (
                  <VStack gap={2}>
                     <Text type="supporting">
                        {tx(
                           'Use a recent Microsoft sign-in to verify. If your sign-in is older than five minutes, sign in with Microsoft again, then return and verify.'
                        )}
                     </Text>
                     <div className="flex">
                        <Button
                           size="sm"
                           variant="secondary"
                           label={tx('Sign in with Microsoft again')}
                           href={`${authApi}/microsoft/start?reauth=true&next=${encodeURIComponent(nextPath)}`}
                        />
                     </div>
                  </VStack>
               )}
               {status?.hasPassword && (
                  <TextInput
                     label={tx('Account password')}
                     type="password"
                     htmlName="password"
                     value={password}
                     onChange={setPassword}
                     width="100%"
                  />
               )}
               {status?.mfaEnabled && (
                  <>
                     <Selector
                        label={tx('Verification method')}
                        value={kind}
                        options={factorOptions}
                        onChange={(value) => {
                           setKind(value as 'AUTHENTICATOR' | 'RECOVERY');
                           setCode('');
                        }}
                        width="100%"
                     />
                     <TextInput
                        label={tx('Verification code')}
                        value={code}
                        onChange={setCode}
                        htmlName="one-time-code"
                        width="100%"
                     />
                  </>
               )}
               {error && <Text role="alert">{error}</Text>}
               <Button
                  type="submit"
                  variant="primary"
                  label={busy ? tx('Verifying…') : tx('Verify')}
                  isLoading={busy}
                  isDisabled={
                     !status ||
                     busy ||
                     (status.hasPassword && !password) ||
                     (status.mfaEnabled && !code)
                  }
               />
            </VStack>
         </DialogContent>
      </Dialog>
   );
}
