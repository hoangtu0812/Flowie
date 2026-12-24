'use client';

import NextLink from 'next/link';
import { useCallback } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { useMessages } from '@/features/shared/use-messages';
import { manageApi } from './intake-api';
import { messages } from './messages.vi';
import { code, itemCode, StatusToken, useRemote, VisibilityToken } from './parts';

/**
 * What other departments read about this issue, and the requests it came from. Hidden for an issue
 * without a public item, for people who may not read the portal, and when it cannot be loaded: the
 * issue works without it.
 * VI: Những gì phòng ban khác đọc về issue này, và các yêu cầu đã sinh ra nó. Ẩn khi issue không có
 * VI: việc công khai, khi người xem không được đọc cổng, và khi tải lỗi: issue vẫn dùng được.
 */
export function IssuePublicItem({
   workspaceId,
   issueId,
   orgId,
   statusKey,
}: {
   workspaceId?: string;
   issueId: string;
   orgId: string;
   statusKey?: string;
}) {
   const tx = useMessages(messages);
   const { data } = useRemote(
      useCallback(async () => {
         // A new status changes the public progress. VI: Trạng thái mới làm đổi tiến độ công khai.
         void statusKey;
         return workspaceId ? manageApi(workspaceId).itemOfIssue(issueId) : null;
      }, [workspaceId, issueId, statusKey])
   );
   if (!data) return null;
   return (
      <VStack as="section" gap={2} aria-label={tx('On the request portal')}>
         {/* Sized like the other blocks of the issue page. VI: Cỡ chữ như các khối khác của trang issue. */}
         <h3 className="text-xs font-medium text-muted-foreground">
            {tx('On the request portal')}
         </h3>
         <Card>
            <VStack gap={2} className="min-w-0">
               <Link
                  hasUnderline
                  as={NextLink}
                  href={`/${orgId}/intake?tab=items&item=${data.id}`}
                  className="break-words"
               >
                  {itemCode(data.number)} · {data.title}
               </Link>
               <HStack gap={2} wrap="wrap" className="items-center">
                  <VisibilityToken visibility={data.visibility} />
                  <StatusToken status={data.status} />
                  {data.needsNote && <Token size="sm" color="red" label={tx('Needs a reason')} />}
                  <Text type="supporting">{data.portal.name}</Text>
               </HStack>
               <RequestLinks submissions={data.submissions} orgId={orgId} />
            </VStack>
         </Card>
      </VStack>
   );
}

/** The requests behind an item, as the team opens them. VI: Các yêu cầu đứng sau một việc, theo cách team mở. */
export function RequestLinks({
   submissions,
   orgId,
}: {
   submissions: { id: string; number: number }[];
   orgId: string;
}) {
   const tx = useMessages(messages);
   if (!submissions.length) return null;
   return (
      <HStack gap={2} wrap="wrap" className="items-center">
         <Text type="supporting">{tx('From requests:')}</Text>
         {submissions.map((request) => (
            <Link
               key={request.id}
               hasUnderline
               as={NextLink}
               href={`/${orgId}/intake?submission=${request.id}`}
            >
               {code(request.number)}
            </Link>
         ))}
      </HStack>
   );
}
