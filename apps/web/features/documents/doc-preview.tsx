'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
   BadgeCheck,
   CloudUpload,
   Download,
   ExternalLink,
   FileText,
   Link2,
   PanelLeft,
   Pencil,
   Send,
   Trash2,
   Undo2,
   X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from '@/components/ui/select';
import { MarkdownPreview } from '@/components/common/markdown/markdown-preview';
import { TableOfContents } from '@/features/teams/markdown-document-editor';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/documents/messages.vi';
import { attachmentPreviewUrl } from '@/lib/attachments';
import type { DocStatus, TreeFile } from '@/lib/document-tree';
import { issueHref } from '@/lib/issue-route';
import { parseInstant } from '@/lib/time';
import { authenticatedFetch } from '@/lib/workspaces';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';
import {
   loadDocumentIssues,
   loadRelease,
   loadReleases,
   type DocumentRelease,
   type LinkedIssue,
   type ProjectTreeDocument,
} from './project-docs-api';
import { DocStatusBadge, DocTypeBadge } from './document-badges';
import { DocumentComments } from './document-comments';
import { DocumentReviewPanel, useDocumentReview } from './doc-review';
import type { DocumentReview } from './project-docs-api';
import { activeHeadingIndex, markdownHeadings } from '@/lib/markdown-headings';

/** Width from which the contents sidebar opens by default.
 * VI: Độ rộng từ đó sidebar mục lục mặc định mở. */
const WIDE_OUTLINE = '(min-width: 1024px)';
/** Width from which the sidebar sits beside the text instead of floating over it (Tailwind md).
 * VI: Độ rộng từ đó sidebar nằm cạnh phần chữ thay vì nổi trên nó (Tailwind md). */
const SIDE_OUTLINE = '(min-width: 768px)';

function PreviewHeader({
   children,
   actions,
}: {
   children: React.ReactNode;
   actions: React.ReactNode;
}) {
   return (
      <HStack gap={2} wrap="wrap" className="min-h-11 border-b px-4 py-2">
         <HStack gap={2} className="min-w-0 flex-1">
            {children}
         </HStack>
         <HStack gap={1} wrap="wrap" className="min-w-0">
            {actions}
         </HStack>
      </HStack>
   );
}

/**
 * Read-only view of a Markdown document beside the tree: title, type, status, the latest
 * approved release (vN), the SharePoint state, review buttons, a picker to read earlier
 * releases, table of contents and the rendered content (Mermaid included). Edit opens the
 * full editor, where revision history lives.
 * VI: Xem chỉ đọc tài liệu Markdown cạnh cây: tiêu đề, loại, trạng thái, phiên bản đã duyệt
 * VI: mới nhất (vN), trạng thái SharePoint, các nút duyệt, ô chọn để đọc các phiên bản trước,
 * VI: mục lục và nội dung đã render (gồm Mermaid). Nút Sửa mở editor đầy đủ, nơi có lịch sử
 * VI: phiên bản.
 */
export function DocumentPreview({
   document,
   publishing,
   onEdit,
   onStatusChange,
   onConfigureSharepoint,
   onClose,
   onReviewChanged,
   onDelete,
}: {
   document: ProjectTreeDocument;
   /** The project publishes to SharePoint. VI: Dự án đang phát hành lên SharePoint. */
   publishing: boolean;
   onEdit: () => void;
   onStatusChange: (status: DocStatus) => void;
   /** Without it an unpublished project shows no SharePoint state, since there is nothing to
    * open. VI: Không truyền thì dự án chưa phát hành không hiện trạng thái SharePoint, vì không
    * VI: có gì để mở. */
   onConfigureSharepoint?: () => void;
   /** Adds a close button, used when the preview fills the document page.
    * VI: Thêm nút đóng, dùng khi khung xem trước chiếm cả trang tài liệu. */
   onClose?: () => void;
   /** Reloads the document after a review action changed it (a change request returns it to
    * Draft). VI: Tải lại tài liệu sau thao tác duyệt làm nó đổi (yêu cầu sửa đưa về Nháp). */
   onReviewChanged?: () => void;
   /** Adds Delete for a Draft (asked to confirm by the host). VI: Thêm nút Xóa cho bản nháp (nơi
    * VI: dùng hỏi xác nhận). */
   onDelete?: () => void;
}) {
   const tx = useMessages(messages);
   const locale = useUiPreferencesStore((state) => state.locale);
   const { review, run, loading, failed, retry } = useDocumentReview(document, onReviewChanged);
   const [releases, setReleases] = useState<DocumentRelease[]>([]);
   const [selected, setSelected] = useState('current');
   const [shown, setShown] = useState<DocumentRelease>();
   const [releaseError, setReleaseError] = useState(false);
   const when = (value: string) => parseInstant(value).toLocaleString(locale);

   // A different document, or a new approval, starts again from the current text.
   // VI: Đổi tài liệu, hoặc có lần duyệt mới, thì quay lại nội dung hiện tại.
   useEffect(() => {
      let active = true;
      setSelected('current');
      setReleases([]);
      if (document.release)
         void loadReleases(document.id)
            .then((page) => active && setReleases(page.items))
            .catch(() => active && setReleaseError(true));
      return () => {
         active = false;
      };
   }, [document.id, document.release]);
   useEffect(() => {
      let active = true;
      setShown(undefined);
      setReleaseError(false);
      if (selected !== 'current')
         void loadRelease(document.id, Number(selected))
            .then((release) => active && setShown(release))
            .catch(() => active && setReleaseError(true));
      return () => {
         active = false;
      };
   }, [document.id, selected]);

   const content = shown?.content ?? document.content;
   const headings = useMemo(() => markdownHeadings(content), [content]);
   const hasOutline = headings.length >= 3;
   const [outlineOpen, setOutlineOpen] = useState(true);
   const [activeId, setActiveId] = useState<string>();
   const scrollRef = useRef<HTMLDivElement>(null);

   // The contents sidebar starts closed below 1024px so the text keeps the reading width; the
   // reader can still open it. Read after mount, because the server render has no viewport.
   // VI: Dưới 1024px sidebar mục lục mặc định đóng để phần chữ giữ đủ độ rộng đọc; người đọc vẫn
   // VI: mở được. Đọc sau khi mount vì lúc render trên server chưa có viewport.
   useEffect(() => {
      if (!window.matchMedia(WIDE_OUTLINE).matches) setOutlineOpen(false);
   }, []);

   // Scrollspy: on every scroll frame, the heading last scrolled past a line 80px below the top
   // of the reading area becomes the highlighted contents entry. Headings missing from the
   // rendered output are skipped; nothing is highlighted until the content has rendered.
   // VI: Scrollspy: mỗi khung hình khi cuộn, heading cuối cùng đã cuộn qua đường cách đỉnh vùng
   // VI: đọc 80px được tô sáng trong mục lục. Heading không có trong nội dung đã render bị bỏ qua;
   // VI: chưa render xong thì chưa tô mục nào.
   useEffect(() => {
      const area = scrollRef.current;
      if (!area || !hasOutline) return;
      let frame = 0;
      const update = () => {
         frame = 0;
         const top = area.getBoundingClientRect().top;
         const found = headings.flatMap((heading) => {
            const element = area.ownerDocument.getElementById(heading.id);
            return element && area.contains(element)
               ? [{ id: heading.id, top: element.getBoundingClientRect().top - top }]
               : [];
         });
         if (found.length === 0) return;
         const atBottom =
            area.scrollTop > 0 && area.scrollTop + area.clientHeight >= area.scrollHeight - 2;
         const index = activeHeadingIndex(
            found.map((heading) => heading.top),
            80,
            atBottom
         );
         setActiveId(found[index].id);
      };
      const schedule = () => {
         if (!frame) frame = requestAnimationFrame(update);
      };
      schedule();
      area.addEventListener('scroll', schedule, { passive: true });
      return () => {
         area.removeEventListener('scroll', schedule);
         cancelAnimationFrame(frame);
      };
   }, [headings, hasOutline]);

   return (
      <div className="flex h-full min-h-0 flex-col">
         <PreviewHeader
            actions={
               <>
                  <ReviewActions
                     document={document}
                     review={review}
                     onStatusChange={onStatusChange}
                  />
                  <Button size="xs" variant="secondary" onClick={onEdit}>
                     <Pencil className="size-3.5" />
                     {tx('Edit')}
                  </Button>
                  {onDelete && document.status === 'DRAFT' && (
                     <Button size="xs" variant="ghost" onClick={onDelete}>
                        <Trash2 className="size-3.5" />
                        {tx('Delete…')}
                     </Button>
                  )}
                  {onClose && (
                     <Button size="xs" variant="ghost" onClick={onClose} aria-label={tx('Close')}>
                        <X className="size-3.5" />
                     </Button>
                  )}
               </>
            }
         >
            {hasOutline && (
               <Button
                  size="xs"
                  variant="ghost"
                  aria-pressed={outlineOpen}
                  aria-label={outlineOpen ? tx('Hide contents') : tx('Show contents')}
                  title={outlineOpen ? tx('Hide contents') : tx('Show contents')}
                  onClick={() => setOutlineOpen((open) => !open)}
               >
                  <PanelLeft className="size-3.5" />
               </Button>
            )}
            <span aria-hidden>{document.icon}</span>
            <h2 className="truncate text-sm font-medium">{document.title}</h2>
            <DocTypeBadge type={document.docType} />
            <DocStatusBadge status={document.status} />
            <span
               className="shrink-0 text-xs text-muted-foreground"
               title={tx('Latest approved version')}
            >
               {document.release ? `v${document.release}` : tx('Not released')}
            </span>
            <PublicationStatus
               document={document}
               publishing={publishing}
               onConfigure={onConfigureSharepoint}
            />
         </PreviewHeader>
         <div className="relative flex min-h-0 flex-1">
            {hasOutline && outlineOpen && (
               // Its own scroll column, so it stays in view while the text scrolls; below 768px
               // it floats over the text and closes after a jump.
               // VI: Cột cuộn riêng nên luôn nằm trong khung nhìn khi phần chữ cuộn; dưới 768px nó
               // VI: nổi trên phần chữ và tự đóng sau khi nhảy mục.
               <aside
                  data-testid="document-outline"
                  className="absolute inset-y-0 left-0 z-30 w-64 max-w-[80%] overflow-auto border-r bg-container px-4 py-5 shadow-lg md:static md:z-auto md:w-60 md:shrink-0 md:shadow-none"
               >
                  <TableOfContents
                     content={content}
                     label={tx('Contents')}
                     activeId={activeId}
                     className="border-0 p-0"
                     onNavigate={() => {
                        if (!window.matchMedia(SIDE_OUTLINE).matches) setOutlineOpen(false);
                     }}
                  />
               </aside>
            )}
            <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-auto">
               <VStack
                  gap={4}
                  className="w-full min-w-0 px-6 py-5"
                  data-testid="document-reading-area"
               >
                  {releases.length > 0 && (
                     <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Select value={selected} onValueChange={setSelected}>
                           <SelectTrigger
                              className="h-7 w-auto gap-1 text-xs"
                              aria-label={tx('Approved versions')}
                           >
                              <SelectValue />
                           </SelectTrigger>
                           <SelectContent>
                              <SelectItem value="current">{tx('Current version')}</SelectItem>
                              {releases.map((release) => (
                                 <SelectItem key={release.release} value={String(release.release)}>
                                    v{release.release} · {when(release.approvedAt)}
                                    {release.approvedBy.name ? ` · ${release.approvedBy.name}` : ''}
                                 </SelectItem>
                              ))}
                           </SelectContent>
                        </Select>
                        {shown && (
                           <span role="status">
                              {tx('Viewing v{value0}, approved {value1} by {value2}.', {
                                 value0: String(shown.release),
                                 value1: when(shown.approvedAt),
                                 value2: shown.approvedBy.name ?? '—',
                              })}
                           </span>
                        )}
                        {releaseError && (
                           <span role="alert">{tx('Could not load this version.')}</span>
                        )}
                     </div>
                  )}
                  <LinkedIssues documentId={document.id} />
                  <DocumentReviewPanel
                     documentId={document.id}
                     review={review}
                     run={run}
                     loading={loading}
                     failed={failed}
                     onRetry={retry}
                  />
                  {/* Comments belong to the current text, not to an older release. VI: Comment thuộc nội dung hiện tại, không thuộc bản phát hành cũ. */}
                  <DocumentComments documentId={shown ? undefined : document.id}>
                     <div data-print-area>
                        <MarkdownPreview content={content} documentMedia />
                     </div>
                  </DocumentComments>
               </VStack>
            </div>
         </div>
      </div>
   );
}

/**
 * Tasks the document is linked to, each opening the task page; links are made from the task's
 * Attachments tab or by an agent. Shows nothing while loading, and only tasks the viewer can
 * read come back from the server.
 * VI: Các task mà tài liệu đang liên kết, mỗi task mở trang task; liên kết được tạo từ tab
 * VI: Attachments của task hoặc bởi agent. Không hiển thị gì khi đang tải, và server chỉ trả về
 * VI: task người xem đọc được.
 */
function LinkedIssues({ documentId }: { documentId: string }) {
   const tx = useMessages(messages);
   const { orgId } = useParams<{ orgId: string }>();
   const [issues, setIssues] = useState<LinkedIssue[]>();
   const [failed, setFailed] = useState(false);

   useEffect(() => {
      let current = true;
      setIssues(undefined);
      setFailed(false);
      void loadDocumentIssues(documentId)
         .then((items) => current && setIssues(items))
         .catch(() => current && setFailed(true));
      return () => {
         current = false;
      };
   }, [documentId]);

   if (failed)
      return (
         <p role="alert" className="text-xs text-muted-foreground">
            {tx('Could not load linked tasks.')}
         </p>
      );
   if (!issues) return null;
   return (
      <section
         aria-label={tx('Linked tasks')}
         className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
      >
         <Link2 className="size-3.5" aria-hidden />
         <span>{tx('Linked tasks')}:</span>
         {issues.length === 0 && <span>{tx('Not linked to any task.')}</span>}
         {issues.map((issue) => (
            <Link
               key={issue.id}
               href={issueHref(orgId, issue.identifier)}
               title={issue.title}
               className="flex max-w-64 items-center gap-1 rounded-md border px-1.5 py-0.5 text-foreground hover:bg-accent/60"
            >
               <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: issue.status.color }}
                  aria-label={issue.status.name}
               />
               <span className="shrink-0 font-medium">{issue.identifier}</span>
               <span className="truncate">{issue.title}</span>
            </Link>
         ))}
      </section>
   );
}

/**
 * Review buttons in place of a status picker: Draft offers Submit for review, In review offers
 * Return to draft, and only the team's approver sees Approve, which asks for a second click naming
 * the release it will create. Approve is disabled with the server's reason while reviewers have
 * not all agreed. Approved documents show no buttons; editing one returns it to Draft on the server.
 * VI: Các nút duyệt thay cho ô chọn trạng thái: Nháp có Gửi duyệt, Đang duyệt có Trả về nháp, và
 * VI: chỉ người duyệt cuối của team thấy Duyệt, cần bấm lần hai ghi rõ phiên bản sẽ tạo. Nút Duyệt
 * VI: bị khoá kèm lý do từ server khi chưa đủ reviewer đồng ý. Tài liệu Đã duyệt không có nút; sửa
 * VI: nó thì server tự đưa về Nháp.
 */
function ReviewActions({
   document,
   review,
   onStatusChange,
}: {
   document: ProjectTreeDocument;
   review: DocumentReview | undefined;
   onStatusChange: (status: DocStatus) => void;
}) {
   const tx = useMessages(messages);
   const [confirming, setConfirming] = useState(false);
   useEffect(() => setConfirming(false), [document.id, document.version, review?.canApprove]);
   if (document.status === 'APPROVED') return null;
   if (confirming && review?.canApprove && document.status === 'IN_REVIEW')
      return (
         <>
            <Button
               size="xs"
               onClick={() => {
                  setConfirming(false);
                  onStatusChange('APPROVED');
               }}
            >
               <BadgeCheck className="size-3.5" />
               {tx('Confirm approval v{value0}', { value0: String((document.release ?? 0) + 1) })}
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setConfirming(false)}>
               {tx('Cancel')}
            </Button>
         </>
      );
   return (
      <>
         {document.status === 'IN_REVIEW' ? (
            <Button size="xs" variant="ghost" onClick={() => onStatusChange('DRAFT')}>
               <Undo2 className="size-3.5" />
               {tx('Return to draft')}
            </Button>
         ) : (
            <Button size="xs" variant="ghost" onClick={() => onStatusChange('IN_REVIEW')}>
               <Send className="size-3.5" />
               {tx('Submit for review')}
            </Button>
         )}
         {document.status === 'IN_REVIEW' &&
            review &&
            (review.canApprove || review.approveBlockedReason) && (
               <Button
                  size="xs"
                  variant="default"
                  disabled={!review.canApprove}
                  title={review.approveBlockedReason ?? undefined}
                  onClick={() => setConfirming(true)}
               >
                  <BadgeCheck className="size-3.5" />
                  {tx('Approve')}
               </Button>
            )}
      </>
   );
}

/**
 * SharePoint publishing state of the latest release: a link to the published file with its
 * version, "waiting" until the next publish run (about a minute), the last error, or — for a
 * released document of a project without SharePoint — a button that opens the folder settings.
 * VI: Trạng thái phát hành SharePoint của phiên bản mới nhất: link tới file đã phát hành kèm
 * VI: version, "đang chờ" cho tới lượt phát hành kế tiếp (khoảng một phút), lỗi gần nhất, hoặc —
 * VI: với tài liệu đã có phiên bản của dự án chưa có SharePoint — nút mở phần cấu hình thư mục.
 */
function PublicationStatus({
   document,
   publishing,
   onConfigure,
}: {
   document: ProjectTreeDocument;
   publishing: boolean;
   onConfigure?: () => void;
}) {
   const tx = useMessages(messages);
   const publication = document.publication;
   if (publication?.lastError)
      return (
         <span
            className="truncate text-xs text-amber-700 dark:text-amber-300"
            title={publication.lastError}
         >
            {tx('Publishing failed: {value0}', { value0: publication.lastError })}
         </span>
      );
   if (!document.release) return null;
   if (publication?.webUrl && publication.release === document.release)
      return (
         <a
            href={publication.webUrl}
            target="_blank"
            rel="noreferrer"
            className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            title={tx('Open in SharePoint')}
         >
            <ExternalLink className="size-3" />
            {tx('Published v{value0}', { value0: String(publication.release) })}
         </a>
      );
   if (!publishing && !onConfigure) return null;
   if (!publishing)
      return (
         <button
            type="button"
            onClick={onConfigure}
            className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
         >
            <CloudUpload className="size-3" />
            {tx('SharePoint not set up')}
         </button>
      );
   return (
      <span className="shrink-0 text-xs text-muted-foreground">{tx('Waiting to publish')}</span>
   );
}

/**
 * PDF viewer beside the tree. The file is private and the session cookie is SameSite=Lax,
 * so the bytes are fetched with the app's authenticated helper and shown from a blob URL in
 * the browser's built-in PDF viewer; the URL is revoked when the file changes or closes.
 * VI: Trình xem PDF cạnh cây. File là riêng tư và cookie phiên là SameSite=Lax, nên dữ liệu
 * VI: được tải bằng helper có xác thực của app rồi hiển thị từ blob URL bằng trình xem PDF
 * VI: sẵn có của trình duyệt; URL được thu hồi khi đổi file hoặc đóng.
 */
export function PdfPreview({ file }: { file: TreeFile }) {
   const tx = useMessages(messages);
   const [url, setUrl] = useState<string>();
   const [failed, setFailed] = useState(false);

   useEffect(() => {
      let active = true;
      let objectUrl: string | undefined;
      setUrl(undefined);
      setFailed(false);
      void (async () => {
         try {
            const response = await authenticatedFetch(attachmentPreviewUrl(file.id));
            if (!response.ok) throw new Error(response.statusText);
            const blob = new Blob([await response.arrayBuffer()], { type: 'application/pdf' });
            objectUrl = URL.createObjectURL(blob);
            if (active) setUrl(objectUrl);
            else URL.revokeObjectURL(objectUrl);
         } catch {
            if (active) setFailed(true);
         }
      })();
      return () => {
         active = false;
         if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
   }, [file.id]);

   return (
      <div className="flex h-full min-h-0 flex-col">
         <PreviewHeader
            actions={
               url && (
                  <>
                     <Button size="xs" variant="ghost" asChild>
                        <a href={url} target="_blank" rel="noreferrer">
                           <ExternalLink className="size-3.5" />
                           {tx('Open in new tab')}
                        </a>
                     </Button>
                     <Button size="xs" variant="ghost" asChild>
                        <a href={url} download={file.filename}>
                           <Download className="size-3.5" />
                           {tx('Download')}
                        </a>
                     </Button>
                  </>
               )
            }
         >
            <FileText className="size-4 shrink-0 text-red-600 dark:text-red-400" />
            <h2 className="truncate text-sm font-medium">{file.filename}</h2>
         </PreviewHeader>
         {failed ? (
            <p className="p-6 text-sm text-muted-foreground">{tx('Could not load the file.')}</p>
         ) : url ? (
            <iframe src={url} title={file.filename} className="min-h-0 w-full flex-1 border-0" />
         ) : (
            <div className="m-6 h-64 animate-pulse rounded-md bg-accent/50" />
         )}
      </div>
   );
}

/** Placeholder before anything is selected. VI: Hiển thị khi chưa chọn gì. */
export function EmptyPreview() {
   const tx = useMessages(messages);
   return (
      <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground">
         {tx('Select a document or PDF to preview it here.')}
      </div>
   );
}
