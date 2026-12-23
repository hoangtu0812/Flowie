import { Suspense } from 'react';
import { ServiceDeskPortal } from '@/features/service-desk/portal-page';

export default function Page() {
   return (
      <Suspense>
         <ServiceDeskPortal />
      </Suspense>
   );
}
