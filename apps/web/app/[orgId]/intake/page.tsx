import MainLayout from '@/components/layout/main-layout';
import { IntakeManagePage } from '@/features/intake/manage-page';

export default function Page() {
   return (
      <MainLayout>
         <IntakeManagePage />
      </MainLayout>
   );
}
