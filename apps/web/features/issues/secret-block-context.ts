'use client';

import { createContext, useContext } from 'react';

/** State shared by the description preview, the editor and its secret block node view. */
/** VI: Trạng thái dùng chung giữa xem trước mô tả, editor và node view khối bí mật. */
export type SecretBlockState = {
   unlocked: boolean;
   requestVerification?: () => void;
};

/**
 * Defaults to locked so any generic Markdown preview never shows a secret block body unless an
 * issue page explicitly provides the account's verified state.
 * VI: Mặc định khóa để mọi xem trước Markdown chung không bao giờ hiện thân khối bí mật trừ khi
 * VI: trang issue truyền rõ trạng thái đã xác minh của tài khoản.
 */
export const SecretBlockContext = createContext<SecretBlockState>({ unlocked: false });

export function useSecretBlockState(): SecretBlockState {
   return useContext(SecretBlockContext);
}
