import { Suspense } from 'react';
import MainLayout from '@/components/layout/main-layout';
import Header from '@/components/layout/headers/settings/header';
import { DeveloperMachinesSettings } from '@/features/settings/developer-machines/developer-machines-settings';

export default function Page() {
   return (
      <MainLayout header={<Header />} headersNumber={1}>
         <Suspense>
            <DeveloperMachinesSettings />
         </Suspense>
      </MainLayout>
   );
}
