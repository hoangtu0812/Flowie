'use client';

import { HStack } from '@astryxdesign/core/Layout';
import { Button } from '@/components/ui/button';
import { useIssuesStore } from '@/store/issues-store';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from './messages.vi';
import { IssueListCount } from './issue-list-count';

/**
 * Stays under the list, in sight, also once everything is loaded: a bar that went away then would move
 * the rows at the end. Rows load by themselves near the end (`ListEnd`); the button is for a page that
 * failed, and for the keyboard.
 * VI: Nằm dưới danh sách, luôn trong tầm nhìn, cả khi đã tải hết: thanh biến mất lúc đó sẽ làm các dòng
 * VI: cuối bị xê dịch. Các dòng tự tải khi gần cuối (`ListEnd`); nút dành cho trang tải lỗi và cho bàn phím.
 */
export function IssuePagination() {
   const { page, loading, loadingMore, loadMore, pageError } = useIssuesStore();
   const tx = useMessages(messages);
   if (loading || !page) return null;
   return (
      <HStack
         as="footer"
         align="center"
         gap={3}
         justify="between"
         wrap="wrap"
         className="min-h-12 shrink-0 border-t px-6 py-2"
      >
         <div role="status">
            <IssueListCount />
         </div>
         {pageError && (
            <p className="text-xs text-destructive" role="alert">
               {pageError}
            </p>
         )}
         {page.nextCursor && (
            <Button
               size="xs"
               variant="ghost"
               disabled={loadingMore}
               onClick={() => void loadMore()}
            >
               {loadingMore
                  ? tx('Loading more issues…')
                  : pageError
                    ? tx('Retry more issues')
                    : tx('Load more issues')}
            </Button>
         )}
      </HStack>
   );
}
