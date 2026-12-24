import { PortalShell } from '@/features/intake/portal-shell';

export default function Layout({ children }: { children: React.ReactNode }) {
   return <PortalShell>{children}</PortalShell>;
}
