import Reviews from '@/features/reviews/reviews';
import MainLayout from '@/components/layout/main-layout';

export default function AllReviewsPage() {
   return (
      <MainLayout>
         <Reviews listTab="all" />
      </MainLayout>
   );
}
