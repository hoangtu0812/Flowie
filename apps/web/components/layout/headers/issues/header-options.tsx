'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/navigation/messages.vi';

import { Button } from '@/components/ui/button';
import { IssueListActions } from '@/features/issues/issue-list-actions';
import { IssueFilterTrigger } from '@/features/issues/issue-filter-trigger';
import { useRightPanelStore } from '@/store/right-panel-store';
import { BarChart3 } from 'lucide-react';
import { DisplayOptions } from '../display-options';

export default function HeaderOptions() {
   const tx = useMessages(messages);

   const { openPanel, togglePanel } = useRightPanelStore();

   return (
      <div className="w-full flex justify-end items-center gap-2 border-b py-1.5 px-6 max-sm:px-4 h-10">
         <div className="flex shrink-0 items-center gap-1">
            {/* It shows up once the list loads. First in a row aligned right, it moves no other button.
                VI: Nó hiện ra khi danh sách bắt đầu tải. Đứng đầu hàng căn phải thì không đẩy nút nào khác. */}
            <IssueListActions hasBugReport />
            <IssueFilterTrigger />
            <Button
               size="xs"
               variant={openPanel === 'insights' ? 'secondary' : 'ghost'}
               onClick={() => togglePanel('insights')}
               aria-label={tx('Toggle insights panel')}
            >
               <BarChart3 className="size-4" />
            </Button>
            <DisplayOptions />
         </div>
      </div>
   );
}
