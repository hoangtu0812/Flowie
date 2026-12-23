'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/issues/messages.vi';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/Layout';
import type { Issue } from '@/types/issues';
import type { CodeReview } from '@/lib/scm';
import { UserRound } from 'lucide-react';
import { AssigneeUser } from '../assignee-user';
import { StatusSelector } from '../status-selector';
import { IssueDueDate, IssuePropertiesPanel } from './issue-properties-panel';

export function MobileIssueProperties({
   issue,
   reviews,
   allScreens = false,
}: {
   issue: Issue;
   reviews?: CodeReview[];
   allScreens?: boolean;
}) {
   const tx = useMessages(messages);

   const [open, setOpen] = useState(false);
   return (
      <VStack gap={3} className={allScreens ? undefined : 'lg:hidden'}>
         {/* What people check first, editable without opening the whole panel (phones only).
             VI: Những thứ hay xem nhất, sửa được mà không cần mở cả panel (chỉ trên điện thoại). */}
         {!open && (
            <div className="flex flex-col gap-1 sm:hidden">
               <div className="-ml-1.5">
                  <StatusSelector status={issue.status} issueId={issue.id} showName />
               </div>
               <AssigneeUser
                  rowIcon={UserRound}
                  user={issue.assignee}
                  issueId={issue.id}
                  teamId={issue.teamId}
                  labels={{
                     field: tx('Assignee'),
                     menu: tx('Assign to...'),
                     empty: tx('No assignee'),
                  }}
               />
               <IssueDueDate issue={issue} />
            </div>
         )}
         <Button
            label={open ? tx('Hide properties') : tx('Properties')}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
         />
         {open && <IssuePropertiesPanel issue={issue} reviews={reviews} />}
      </VStack>
   );
}
