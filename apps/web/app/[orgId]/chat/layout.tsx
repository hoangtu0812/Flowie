import MainLayout from '@/components/layout/main-layout';
import { Chat } from '@/features/chat/chat';

export default function ChatLayout({ children }: { children: React.ReactNode }) {
   return (
      <MainLayout>
         <Chat />
         {children}
      </MainLayout>
   );
}
