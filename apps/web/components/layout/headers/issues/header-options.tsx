'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/navigation/messages.vi';

import { Button } from '@/components/ui/button';
import { IssueListCount } from '@/features/issues/issue-list-count';
import { IssueListActions } from '@/features/issues/issue-list-actions';
import { IssueFilterTrigger } from '@/features/issues/issue-filter-trigger';
import { useRightPanelStore } from '@/store/right-panel-store';
import { BarChart3 } from 'lucide-react';
import { DisplayOptions } from '../display-options';

export default function HeaderOptions() {
   const tx = useMessages(messages);

   const { openPanel, togglePanel } = useRightPanelStore();

   return (
      <div className="w-full flex justify-between items-center gap-2 border-b py-1.5 px-6 max-sm:px-4 h-10">
         <IssueListCount />
         <div className="flex shrink-0 items-center gap-1">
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
            <IssueListActions hasBugReport />
         </div>
      </div>
   );
}
