import type { ReactNode } from 'react';
import { VisitLanguage } from '@/features/security/visit-language';

export default function AuthLayout({ children }: { children: ReactNode }) {
   return <VisitLanguage>{children}</VisitLanguage>;
}
