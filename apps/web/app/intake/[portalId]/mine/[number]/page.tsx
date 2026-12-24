import { MyRequestPage } from '@/features/intake/portal-pages';

export default async function Page({
   searchParams,
}: {
   searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
   return <MyRequestPage justSent={(await searchParams).sent === '1'} />;
}
