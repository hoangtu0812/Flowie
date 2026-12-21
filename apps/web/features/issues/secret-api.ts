import { authenticatedFetch } from '@/lib/workspaces';
import { responseData } from '@/lib/http';

const secretUnlockApi = `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1'}/account-security/secret-unlock`;

export type SecretUnlockStatus = {
   unlocked: boolean;
   unlockedUntil: string | null;
   hasPassword: boolean;
   mfaEnabled: boolean;
};

export type SecretVerification = {
   password?: string | null;
   code?: string | null;
   kind?: 'AUTHENTICATOR' | 'RECOVERY';
};

/** Reads whether the account's secret window is open and which proof it needs. */
/** VI: Đọc xem phiên mở khóa bí mật của tài khoản có đang mở không và cần bằng chứng nào. */
export const loadSecretUnlockStatus = async () =>
   responseData<SecretUnlockStatus>(await authenticatedFetch(secretUnlockApi));

/** Verifies identity and starts or refreshes the account's 30-minute secret window. */
/** VI: Xác minh danh tính và bắt đầu hoặc làm mới phiên mở khóa bí mật 30 phút của tài khoản. */
export const verifySecretUnlock = async (payload: SecretVerification) =>
   responseData<{ unlocked: boolean; unlockedUntil: string }>(
      await authenticatedFetch(secretUnlockApi, {
         method: 'POST',
         body: JSON.stringify(payload),
         headers: { 'Content-Type': 'application/json' },
      })
   );
