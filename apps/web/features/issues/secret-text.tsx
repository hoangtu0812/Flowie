'use client';

// Kept apart from secret-block so reading Markdown does not load the editor (DTD-1901).
// VI: Tách khỏi secret-block để đọc Markdown không kéo theo trình soạn thảo (DTD-1901).
import { useMessages } from '@/features/shared/use-messages';
import { useSecretBlockState } from './secret-block-context';
import { secretMessages } from './secret-messages';

/** A fixed mask, so its length says nothing about the secret. VI: Mặt nạ cố định, không lộ độ dài. */
export function SecretMask() {
   const tx = useMessages(secretMessages);
   return (
      <span data-testid="secret-locked" title={tx('Hidden secret')}>
         <span aria-hidden="true">••••</span>
         <span className="sr-only">{tx('Hidden secret')}</span>
      </span>
   );
}

/**
 * Text of a secret in rendered Markdown. The surrounding `code` or `pre` is the same as for
 * ordinary code; only the text changes with the page's unlock state.
 * VI: Chữ của bí mật trong Markdown đã render. `code` hay `pre` bao ngoài giống hệt code thường;
 * VI: chỉ phần chữ thay đổi theo trạng thái mở khóa của trang.
 */
export function SecretText({ content }: { content: string }) {
   const tx = useMessages(secretMessages);
   if (!useSecretBlockState()?.unlocked) return <SecretMask />;
   return <span data-testid="secret-text">{content || tx('Empty secret')}</span>;
}
