'use client';

import { createContext, useContext } from 'react';

/** Unlock state shared by the description preview, the editor and its secret node view. */
/** VI: Trạng thái mở khóa dùng chung giữa xem trước mô tả, editor và node view bí mật. */
export type SecretBlockState = { unlocked: boolean };

/**
 * Null outside an issue description. Comments and documents are not redacted by the server, so
 * there the syntax renders as the ordinary code it is instead of looking protected.
 * VI: Null khi ở ngoài mô tả issue. Server không che comment và tài liệu, nên ở đó cú pháp này
 * VI: hiện như code thường thay vì trông như đang được bảo vệ.
 */
export const SecretBlockContext = createContext<SecretBlockState | null>(null);

export function useSecretBlockState(): SecretBlockState | null {
   return useContext(SecretBlockContext);
}
