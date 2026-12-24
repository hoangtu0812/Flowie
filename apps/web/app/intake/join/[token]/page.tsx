import type { Metadata } from 'next';
import { JoinPage } from '@/features/intake/portal-pages';

// The address holds the link's secret, so no page or service this one calls may learn it.
// VI: Địa chỉ chứa phần bí mật của link, nên không trang hay dịch vụ nào được gọi từ đây biết nó.
export const metadata: Metadata = { referrer: 'no-referrer' };

export default function Page() {
   return <JoinPage />;
}
