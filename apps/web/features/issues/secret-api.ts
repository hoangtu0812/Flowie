import { authenticatedFetch } from '@/lib/workspaces';
import { responseData } from '@/lib/http';
import { useIssuesStore } from '@/store/issues-store';
import { groupIssuesByStatus } from '@/types/issues';
import { redactSecretBlocks } from './issue-secrets';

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

/** Reopens the window after a lock while the last verification is under 30 minutes old. */
/** VI: Mở lại phiên sau khi khóa nếu lần xác minh gần nhất chưa quá 30 phút. */
export const reopenSecretUnlock = async () =>
   responseData<{ unlocked: boolean }>(
      await authenticatedFetch(`${secretUnlockApi}/reopen`, { method: 'POST' })
   );

/**
 * Hides secrets on this page at once, in every loaded issue, then closes the account's window on
 * the server. Rejects when the server did not confirm, so the caller can say so.
 * VI: Ẩn ngay bí mật trên trang này, ở mọi issue đã tải, rồi đóng phiên của tài khoản trên server.
 * VI: Báo lỗi khi server không xác nhận để nơi gọi thông báo.
 */
export async function lockSecrets() {
   useIssuesStore.setState((state) => {
      const issues = state.issues.map((issue) =>
         issue.secretUnlocked
            ? {
                 ...issue,
                 description: redactSecretBlocks(issue.description),
                 secretUnlocked: false,
                 secretUnlockedUntil: null,
              }
            : issue
      );
      return {
         issueMutationEpoch: state.issueMutationEpoch + 1,
         issues,
         issuesByStatus: groupIssuesByStatus(issues),
      };
   });
   await responseData(await authenticatedFetch(secretUnlockApi, { method: 'DELETE' }));
}
