'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Link2, TriangleAlert } from 'lucide-react';
import { useParams, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/documents/messages.vi';
import { DocStatusBadge, DocTypeBadge } from './document-badges';
import { DocumentSearchDialog } from './issue-document-links';
import type { IssueDocumentsState } from './use-issue-documents';

/**
 * Documents linked to the issue (for example its FDS/TDS), each opening the document page.
 * A project task without a linked FDS or TDS shows a warning with a link to the project's
 * Docs tab (the agreed "warn first" level; nothing is blocked). A project task also gets
 * Link document, the same picker as the Attachments tab, so a document is linked where the
 * warning appears; unlinking stays in the Attachments tab. A project task keeps one row for the
 * list while it loads and says when loading failed; a task outside a project shows the section only
 * once it has documents.
 * With `inPlace` (the full task page), a document link keeps the task URL and adds `doc=<id>`,
 * which the task page reads to show the document below the task header; other query values
 * (`tab`, `from`) are kept so closing returns to the same view, and Ctrl/Cmd-click still opens
 * the same task and document in a new tab. Without it (Inbox preview) the link opens the
 * standalone document page.
 * VI: Tài liệu liên kết với issue (ví dụ FDS/TDS), mỗi mục mở trang tài liệu. Task thuộc dự
 * VI: án mà chưa liên kết FDS hoặc TDS sẽ hiện cảnh báo kèm link tới tab Docs của dự án (mức
 * VI: "cảnh báo trước" đã thống nhất; không chặn gì). Task thuộc dự án còn có nút Link
 * VI: document, cùng hộp chọn với tab Attachments, để liên kết tài liệu ngay tại chỗ có cảnh
 * VI: báo; gỡ liên kết vẫn ở tab Attachments. Task thuộc dự án giữ sẵn một hàng khi danh sách
 * VI: đang tải và báo khi tải lỗi; task ngoài dự án chỉ hiện mục này khi đã có tài liệu.
 * VI: Với `inPlace` (trang task đầy đủ), link tài liệu giữ URL task và thêm `doc=<id>`, trang task
 * VI: đọc giá trị này để hiện tài liệu dưới header task; các query khác (`tab`, `from`) được giữ
 * VI: để đóng tài liệu quay về đúng view, và Ctrl/Cmd-click vẫn mở cùng task và tài liệu ở tab
 * VI: mới. Không có `inPlace` (xem nhanh ở Inbox) thì link mở trang tài liệu riêng.
 */
export function IssueDocuments({
   state: { documents, failed, link },
   projectId,
   inPlace = false,
}: {
   state: IssueDocumentsState;
   projectId?: string;
   inPlace?: boolean;
}) {
   const tx = useMessages(messages);
   const { orgId } = useParams<{ orgId: string }>();
   const [picking, setPicking] = useState(false);
   const [showAll, setShowAll] = useState(false);
   const search = useSearchParams();
   const documentHref = (id: string) => {
      if (!inPlace) return `/${orgId}/documents/${id}`;
      const query = new URLSearchParams(search?.toString());
      query.set('doc', id);
      return `?${query}`;
   };

   // A project task always shows this section, so its place is kept while the list loads.
   // VI: Task thuộc dự án luôn có mục này, nên giữ sẵn chỗ khi danh sách đang tải.
   if (!projectId && !documents?.length) return null;
   const missingSpec =
      projectId &&
      documents &&
      !documents.some((document) => ['FDS', 'TDS'].includes(document.docType ?? ''));
   const warning = missingSpec && (
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
         <TriangleAlert className="size-3.5 shrink-0" />
         <span className="truncate">{tx('This task has no FDS/TDS yet.')}</span>
         <Link href={`/${orgId}/project/${projectId}/docs`} className="shrink-0 underline">
            {tx('Open Docs')}
         </Link>
      </span>
   );
   const count = documents?.length ?? 0;
   return (
      <section aria-label={tx('Related documents')} className="space-y-1">
         <div className="flex min-h-7 items-center gap-2">
            <h3 className="shrink-0 text-xs font-medium text-muted-foreground">
               {tx('Related documents')}
            </h3>
            {count > 1 && (
               <Button
                  size="xs"
                  variant="ghost"
                  aria-expanded={showAll}
                  className={cn('text-muted-foreground', count === 2 && 'sm:hidden')}
                  onClick={() => setShowAll(!showAll)}
               >
                  {showAll ? tx('Show less') : tx('Show all {count}', { count })}
               </Button>
            )}
            {count > 0 && warning}
            {projectId && (
               <Button
                  size="xs"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => setPicking(true)}
               >
                  <Link2 className="size-3.5" />
                  {tx('Link document')}
               </Button>
            )}
         </div>
         {/* One row high (two columns, one on a phone) until the person opens the rest.
             VI: Cao một hàng (hai cột, điện thoại một cột) cho tới khi người dùng mở phần còn lại. */}
         {count > 0 ? (
            <ul className="grid gap-x-3 gap-y-0.5 sm:grid-cols-2">
               {documents?.map((document, index) => (
                  <li
                     key={document.id}
                     className={cn(
                        'min-w-0',
                        !showAll && index > 0 && (index > 1 ? 'hidden' : 'max-sm:hidden')
                     )}
                  >
                     <Link
                        href={documentHref(document.id)}
                        title={document.title}
                        className="flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-accent/60"
                     >
                        <span aria-hidden="true">{document.icon}</span>
                        <span className="min-w-0 flex-1 truncate">{document.title}</span>
                        <DocTypeBadge type={document.docType} />
                        <DocStatusBadge status={document.status} />
                     </Link>
                  </li>
               ))}
            </ul>
         ) : (
            <div className="flex h-8 items-center px-2 text-xs text-muted-foreground">
               {warning || (failed && tx('Could not load documents.'))}
            </div>
         )}
         {projectId && (
            <DocumentSearchDialog
               open={picking}
               onOpenChange={setPicking}
               projectId={projectId}
               excludeIds={(documents ?? []).map((document) => document.id)}
               onPick={link}
            />
         )}
      </section>
   );
}
