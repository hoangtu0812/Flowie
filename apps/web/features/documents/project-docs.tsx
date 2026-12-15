'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
   CloudUpload,
   FilePlus2,
   FileText,
   FileUp,
   FolderPlus,
   FolderUp,
   LayoutTemplate,
   Pencil,
   Search,
} from 'lucide-react';
import { TreeList } from '@astryxdesign/core/TreeList';
import type { TreeListItemData } from '@astryxdesign/core/TreeList';
import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
   Dialog,
   DialogContent,
   DialogFooter,
   DialogHeader,
   DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from '@/components/ui/select';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { MarkdownDocumentEditor } from '@/features/teams/markdown-document-editor';
import type { LiveDocument } from '@/features/teams/use-live-team';
import { useIsMobile } from '@/hooks/use-mobile';
import { useLocale } from '@/features/shared/use-locale';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/documents/messages.vi';
import { documentTemplate, documentTitle, hasTemplate } from '@/lib/document-templates';
import {
   buildTree,
   filterTree,
   folderLabel,
   type DocType,
   type FolderKind,
   type TreeFile,
   type TreeFolder,
   type TreeNode,
} from '@/lib/document-tree';
import { relativeTime } from '@/lib/time';
import {
   createDocumentFolder,
   createTreeDocument,
   loadProjectTree,
   scaffoldProjectTree,
   updateDocumentFolder,
   updateTreeDocument,
   uploadFolderFile,
   type ProjectTree,
   type ProjectTreeDocument,
} from './project-docs-api';
import { DocStatusBadge, DocTypeBadge, DOC_TYPES } from './document-badges';
import { DocumentPreview, EmptyPreview, PdfPreview } from './doc-preview';
import { ProjectSharepointDialog } from './project-sharepoint';
import { loadProjectSharepoint } from '@/features/settings/sharepoint-integration';
import {
   DocsContextMenu,
   TreeItemMenu,
   TreeMutationDialog,
   mutateTreeItem,
   sourceFolder,
   type TreeAction,
   type TreeTarget,
} from './document-tree-actions';
import { DocsDragTree, moveSource, treeTarget } from './document-tree-drag';
import { documentMoveConflict } from '@/lib/document-tree-move';

const FOLDER_KINDS: { value: FolderKind; label: keyof typeof messages }[] = [
   { value: 'module', label: 'Module' },
   { value: 'feature', label: 'Feature' },
   { value: 'changes', label: 'Bugs & changes' },
   { value: 'general', label: 'General folder' },
];

/**
 * Project "Docs" tab: the project's document tree (project → module → feature → bugs &
 * changes), filterable by document type and searchable by title and content, with folders
 * and FDS/TDS documents created and PDFs uploaded in the selected folder. The tree sits on
 * the left; a selected document or PDF is previewed on the right, and Edit opens the shared
 * Markdown editor in edit mode. A draggable handle resizes the tree (remembered per browser);
 * below the lg breakpoint the preview stacks under the tree and the handle resizes heights.
 * VI: Tab "Docs" của dự án: cây tài liệu (dự án → module → tính năng → bugs & changes), lọc
 * VI: theo loại và tìm theo tiêu đề, nội dung; tạo thư mục, tài liệu FDS/TDS và tải PDF lên
 * VI: thư mục đang chọn. Cây nằm bên trái; tài liệu hoặc PDF được chọn hiển thị xem trước
 * VI: bên phải, nút Sửa mở editor Markdown dùng chung ở chế độ sửa. Thanh kéo đổi độ rộng cây
 * VI: (nhớ theo trình duyệt); dưới breakpoint lg, khung xem trước nằm dưới cây và thanh kéo
 * VI: đổi chiều cao.
 */
export function ProjectDocs({ projectId }: { projectId: string }) {
   const tx = useMessages(messages);
   const { locale } = useLocale();
   const isMobile = useIsMobile();
   const [tree, setTree] = useState<ProjectTree>();
   const [error, setError] = useState<string>();
   const [query, setQuery] = useState('');
   const [docType, setDocType] = useState<DocType | 'ALL'>('ALL');
   const [selected, setSelected] = useState<string>();
   const [dialog, setDialog] = useState<'folder' | 'edit-folder' | 'document' | 'sharepoint'>();
   const [open, setOpen] = useState<LiveDocument>();
   const [preview, setPreview] = useState<{ kind: 'document' | 'file'; id: string }>();
   const [busy, setBusy] = useState(false);
   const busyRef = useRef(false);
   const [mutation, setMutation] = useState<{
      action: 'move' | 'delete';
      target: TreeTarget;
      initialDestination?: string;
      notice?: string;
   }>();
   const upload = useRef<HTMLInputElement>(null);

   const reload = useCallback(async () => {
      try {
         setTree(await loadProjectTree(projectId));
         setError(undefined);
      } catch (reason) {
         setError(reason instanceof Error ? reason.message : tx('Could not load documents.'));
      }
   }, [projectId, tx]);

   useEffect(() => {
      void reload();
   }, [reload]);

   const [publishing, setPublishing] = useState(false);
   const loadPublishing = useCallback(() => {
      void loadProjectSharepoint(projectId)
         .then((value) => setPublishing(Boolean(value.folderUrl && value.connectionEnabled)))
         .catch(() => setPublishing(false));
   }, [projectId]);
   useEffect(loadPublishing, [loadPublishing]);

   const { roots, unfiled } = useMemo(
      () => buildTree(tree?.folders ?? [], tree?.documents ?? [], tree?.files ?? []),
      [tree]
   );
   const visible = useMemo(() => filterTree(roots, query, docType), [roots, query, docType]);
   const filtering = query.trim() !== '' || docType !== 'ALL';
   const root = roots.find((node) => node.folder.kind === 'project') ?? roots[0];
   const target = tree?.folders.some((folder) => folder.id === selected)
      ? selected
      : root?.folder.id;
   // The project root is named after the project and stays unnumbered, so it is not editable here.
   // VI: Thư mục gốc mang tên dự án và không đánh số, nên không sửa ở đây.
   const editable = tree?.folders.find(
      (folder) => folder.id === target && folder.kind !== 'project'
   );

   async function act(operation: () => Promise<unknown>, success: string) {
      if (busyRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      let saved = false;
      try {
         await operation();
         saved = true;
         setTree(await loadProjectTree(projectId));
         setError(undefined);
         toast.success(success);
         return true;
      } catch (reason) {
         toast.error(
            saved
               ? tx('Saved, but the tree could not refresh. Reload before continuing.')
               : reason instanceof Error
                 ? reason.message
                 : tx('Could not save.')
         );
         return false;
      } finally {
         busyRef.current = false;
         setBusy(false);
      }
   }

   if (error) return <QueryState message={error} onRetry={() => void reload()} />;
   if (!tree) return <LoadingState label={tx('Loading documents…')} />;

   const onTreeAction = (action: TreeAction, item: TreeTarget) => {
      if (busyRef.current || tree.canManage === false) return;
      if (action === 'edit' && item.kind === 'folder') {
         setSelected(item.value.id);
         setDialog('edit-folder');
      } else if (action !== 'edit') setMutation({ action, target: item });
   };

   const onTreeDrop = async (item: TreeTarget, destination: string) => {
      if (busyRef.current || tree.canManage === false) return;
      if (documentMoveConflict(tree.folders, moveSource(item), destination)) {
         setMutation({
            action: 'move',
            target: item,
            initialDestination: destination,
            notice: tx(
               'The destination has a folder with the same name or number. Choose another folder or change the number.'
            ),
         });
         return;
      }
      if (await act(() => mutateTreeItem(item, destination), tx('Item moved.'))) {
         setSelected(destination);
         return;
      }
      // Refresh before offering a retry so a stale drop never reuses an earlier version or
      // silently undoes another person's move. No optimistic relocation needs rolling back.
      // VI: Tải lại trước khi cho thử lại để lần thả cũ không dùng phiên bản trước hoặc âm thầm
      // VI: đảo di chuyển của người khác. Không đổi vị trí lạc quan nên không cần hoàn tác.
      let latest = tree;
      try {
         latest = await loadProjectTree(projectId);
         setTree(latest);
      } catch {
         /* The retained source still carries its stale-write precondition.
         VI: Nguồn được giữ vẫn mang điều kiện chặn ghi từ dữ liệu cũ. */
      }
      const source = treeTarget(latest, item.value.id);
      if (!source || latest.canManage === false) return;
      if (sourceFolder(source) === destination) {
         setSelected(destination);
         return;
      }
      setMutation({
         action: 'move',
         target: source,
         initialDestination: latest.folders.some((folder) => folder.id === destination)
            ? destination
            : undefined,
         notice: tx(
            'The move could not be completed. Review the current location and choose a destination again.'
         ),
      });
   };

   // Preview targets are looked up by id so a reload after editing shows fresh content.
   // VI: Đối tượng xem trước được tra theo id để sau khi sửa và tải lại thì nội dung mới.
   const previewDocument =
      preview?.kind === 'document'
         ? tree.documents.find((document) => document.id === preview.id)
         : undefined;
   const previewFile =
      preview?.kind === 'file' ? tree.files.find((file) => file.id === preview.id) : undefined;

   // The title keeps one line (cut with "…", full text on hover) and the type, status and
   // update time sit on the line below, so a narrow tree does not wrap titles word by word.
   // VI: Tiêu đề nằm trên một dòng (cắt bằng "…", rê chuột xem đủ), loại, trạng thái và thời
   // VI: gian cập nhật nằm ở dòng dưới, để cây hẹp không bẻ tiêu đề thành nhiều dòng.
   const documentItem = (document: ProjectTreeDocument): TreeListItemData => ({
      id: document.id,
      label: (
         <span className="flex min-w-0 flex-col">
            <span className="truncate" title={document.title}>
               {document.title}
            </span>
            <HStack gap={2} vAlign="center">
               <DocTypeBadge type={document.docType} />
               <DocStatusBadge status={document.status} />
               {document.release != null &&
                  document.publication?.webUrl &&
                  document.publication.release === document.release && (
                     <CloudUpload
                        className="size-3.5 text-emerald-600 dark:text-emerald-400"
                        aria-label={tx('Published to SharePoint')}
                     />
                  )}
               <Text type="supporting" size="sm">
                  {relativeTime(document.updatedAt, Date.now(), locale)}
               </Text>
            </HStack>
         </span>
      ),
      startContent: document.icon,
      // A linked document may be filed in another project's tree, so it is not moved from here;
      // a Draft (for example one created by mistake) can still be deleted.
      // VI: Tài liệu liên kết có thể nằm trong cây của dự án khác nên không di chuyển từ đây;
      // VI: bản nháp (ví dụ tạo nhầm) vẫn xóa được.
      endContent: tree.canManage !== false && (!document.linked || document.status === 'DRAFT') && (
         <TreeItemMenu
            target={{ kind: 'document', value: document }}
            busy={busy}
            onAction={onTreeAction}
            only={document.linked ? ['delete'] : undefined}
         />
      ),
      isSelected: previewDocument?.id === document.id,
      onClick: () => {
         setPreview({ kind: 'document', id: document.id });
         if (document.folderId && !document.linked) setSelected(document.folderId);
      },
   });
   const fileItem = (file: TreeFile): TreeListItemData => ({
      id: file.id,
      label: file.filename,
      startContent: <FileText className="size-4 text-red-600 dark:text-red-400" />,
      endContent: tree.canManage !== false && (
         <TreeItemMenu target={{ kind: 'file', value: file }} busy={busy} onAction={onTreeAction} />
      ),
      isSelected: previewFile?.id === file.id,
      onClick: () => {
         setPreview({ kind: 'file', id: file.id });
         setSelected(file.folderId);
      },
   });
   const folderItem = (node: TreeNode<ProjectTreeDocument>): TreeListItemData => {
      const kind = FOLDER_KINDS.find((option) => option.value === node.folder.kind);
      return {
         id: node.folder.id,
         label: (
            <span className="block truncate" title={folderLabel(node.folder)}>
               {folderLabel(node.folder)}
            </span>
         ),
         startContent: node.folder.icon,
         endContent:
            node.folder.kind === 'project' ? undefined : (
               <HStack gap={2} vAlign="center">
                  {kind && (
                     <Text type="supporting" size="sm">
                        {tx(kind.label)}
                     </Text>
                  )}
                  {tree.canManage !== false && (
                     <TreeItemMenu
                        target={{ kind: 'folder', value: node.folder }}
                        busy={busy}
                        onAction={onTreeAction}
                     />
                  )}
               </HStack>
            ),
         // Folders start collapsed below the project root; while searching or filtering every
         // branch with matches opens. TreeList treats this as the initial state only.
         // VI: Thư mục bắt đầu thu gọn, trừ gốc dự án; khi tìm kiếm hoặc lọc thì mở mọi nhánh có
         // VI: kết quả. TreeList chỉ dùng giá trị này làm trạng thái ban đầu.
         isExpanded: node.folder.kind === 'project' || filtering,
         isSelected: target === node.folder.id,
         onClick: () => setSelected(node.folder.id),
         children: [
            ...node.children.map(folderItem),
            ...node.documents.map(documentItem),
            ...node.files.map(fileItem),
         ],
      };
   };

   return (
      <div className="flex h-full flex-col overflow-hidden">
         <div className="flex flex-wrap items-center gap-2 border-b px-6 py-1.5">
            <div className="relative">
               <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
               <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={tx('Search documents…')}
                  aria-label={tx('Search documents…')}
                  className="h-7 w-56 pl-7 text-xs"
               />
            </div>
            <Select value={docType} onValueChange={(value) => setDocType(value as DocType | 'ALL')}>
               <SelectTrigger className="h-7 w-36 text-xs" aria-label={tx('Document type')}>
                  <SelectValue />
               </SelectTrigger>
               <SelectContent>
                  <SelectItem value="ALL">{tx('All types')}</SelectItem>
                  {DOC_TYPES.map((type) => (
                     <SelectItem key={type} value={type}>
                        {type}
                     </SelectItem>
                  ))}
               </SelectContent>
            </Select>
            <span className="ml-auto" />
            <Button
               size="xs"
               variant="ghost"
               disabled={busy}
               onClick={() =>
                  void act(() => scaffoldProjectTree(projectId), tx('Standard structure is ready.'))
               }
            >
               <LayoutTemplate className="size-4" />
               {tx('Standard structure')}
            </Button>
            <Button
               size="xs"
               variant="ghost"
               disabled={busy || !target}
               onClick={() => setDialog('folder')}
            >
               <FolderPlus className="size-4" />
               {tx('New folder')}
            </Button>
            <Button
               size="xs"
               variant="ghost"
               disabled={busy || !editable}
               onClick={() => setDialog('edit-folder')}
            >
               <Pencil className="size-4" />
               {tx('Edit folder')}
            </Button>
            <Button
               size="xs"
               variant="secondary"
               disabled={busy || !target}
               onClick={() => setDialog('document')}
            >
               <FilePlus2 className="size-4" />
               {tx('New document')}
            </Button>
            <Button
               size="xs"
               variant="ghost"
               disabled={busy || !target}
               onClick={() => upload.current?.click()}
            >
               <FileUp className="size-4" />
               {tx('Upload PDF')}
            </Button>
            <input
               ref={upload}
               type="file"
               accept="application/pdf,.pdf"
               hidden
               onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file && target)
                     void act(() => uploadFolderFile(target, file), tx('File uploaded.'));
               }}
            />
            <Button size="xs" variant="ghost" onClick={() => setDialog('sharepoint')}>
               <FolderUp className="size-4" />
               {tx('SharePoint')}
            </Button>
         </div>
         <ResizablePanelGroup
            key={isMobile ? 'vertical' : 'horizontal'}
            direction={isMobile ? 'vertical' : 'horizontal'}
            autoSaveId={`project-docs-tree-${isMobile ? 'vertical' : 'horizontal'}`}
            className="min-h-0 flex-1"
         >
            <ResizablePanel
               defaultSize={isMobile ? 40 : 28}
               minSize={15}
               maxSize={isMobile ? 80 : 60}
               className="min-h-0"
            >
               <div className="h-full overflow-auto px-3 py-3" data-docs-scroll>
                  {roots.length === 0 ? (
                     <div className="flex flex-col items-center gap-3 py-24 text-center text-sm text-muted-foreground">
                        <p>{tx('This project has no document tree yet.')}</p>
                        <Button
                           size="sm"
                           disabled={busy}
                           onClick={() =>
                              void act(
                                 () => scaffoldProjectTree(projectId),
                                 tx('Standard structure is ready.')
                              )
                           }
                        >
                           <LayoutTemplate className="size-4" />
                           {tx('Create standard structure')}
                        </Button>
                     </div>
                  ) : (
                     <>
                        {/* Remounting on a new filter re-applies the initial expansion.
                            VI: Dựng lại khi đổi bộ lọc để áp dụng trạng thái mở ban đầu. */}
                        <DocsDragTree
                           tree={tree}
                           disabled={busy || !!mutation || !!dialog || !!open}
                           onMove={onTreeDrop}
                        >
                           <DocsContextMenu
                              tree={tree}
                              busy={busy || tree.canManage === false}
                              onAction={onTreeAction}
                           >
                              <TreeList
                                 key={`${query}|${docType}`}
                                 aria-label={tx('Project documents')}
                                 density="compact"
                                 items={visible.map(folderItem)}
                              />
                           </DocsContextMenu>
                        </DocsDragTree>
                        {visible.length === 0 && (
                           <Text type="supporting">{tx('No documents match.')}</Text>
                        )}
                     </>
                  )}
                  {unfiled.length > 0 && (
                     <section className="mt-6">
                        <h2 className="mb-1 text-xs font-medium text-muted-foreground uppercase">
                           {tx('Linked to this project')}
                        </h2>
                        <TreeList density="compact" items={unfiled.map(documentItem)} />
                     </section>
                  )}
               </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel className="min-h-0">
               {previewDocument ? (
                  <DocumentPreview
                     document={previewDocument}
                     publishing={publishing}
                     onEdit={() => setOpen(previewDocument)}
                     onStatusChange={(status) =>
                        // expectedVersion makes Approve fail if someone edited the document after
                        // it was shown, so only the reviewed text becomes a release. A refused
                        // change reloads the tree to show the newer text.
                        // VI: expectedVersion làm thao tác Duyệt thất bại nếu có người sửa tài liệu
                        // VI: sau khi nó được hiển thị, để chỉ nội dung đã xem mới thành phiên bản.
                        // VI: Thay đổi bị từ chối sẽ tải lại cây để hiện nội dung mới hơn.
                        void act(
                           () =>
                              updateTreeDocument(previewDocument.id, {
                                 status,
                                 expectedVersion: previewDocument.version,
                              }),
                           tx('Status updated.')
                        ).then((saved) => {
                           if (!saved) void reload();
                        })
                     }
                     onConfigureSharepoint={() => setDialog('sharepoint')}
                     onReviewChanged={() => void reload()}
                     onDelete={
                        tree.canManage !== false
                           ? () =>
                                onTreeAction('delete', { kind: 'document', value: previewDocument })
                           : undefined
                     }
                  />
               ) : previewFile ? (
                  <PdfPreview file={previewFile} />
               ) : (
                  <EmptyPreview />
               )}
            </ResizablePanel>
         </ResizablePanelGroup>
         {mutation && (
            <TreeMutationDialog
               key={`${mutation.action}-${mutation.target.value.id}`}
               target={mutation.target}
               action={mutation.action}
               tree={tree}
               busy={busy}
               initialDestination={mutation.initialDestination}
               notice={mutation.notice}
               onClose={() => setMutation(undefined)}
               onSubmit={async (destination, number) => {
                  const ok = await act(
                     () => mutateTreeItem(mutation.target, destination, number),
                     tx(destination ? 'Item moved.' : 'Item deleted.')
                  );
                  if (ok) {
                     if (destination) setSelected(destination);
                     setMutation(undefined);
                  }
               }}
            />
         )}
         {dialog === 'sharepoint' && (
            <ProjectSharepointDialog
               projectId={projectId}
               onClose={() => {
                  setDialog(undefined);
                  loadPublishing();
               }}
            />
         )}
         {dialog === 'folder' && target && (
            <FolderDialog
               busy={busy}
               onClose={() => setDialog(undefined)}
               onSave={async (name, number, kind) => {
                  if (
                     await act(
                        () =>
                           createDocumentFolder({
                              parentId: target,
                              name,
                              kind,
                              number: number ?? undefined,
                           }),
                        tx('Folder created.')
                     )
                  )
                     setDialog(undefined);
               }}
            />
         )}
         {dialog === 'edit-folder' && editable && (
            <FolderDialog
               folder={editable}
               busy={busy}
               onClose={() => setDialog(undefined)}
               onSave={async (name, number) => {
                  if (
                     await act(
                        () => updateDocumentFolder(editable.id, { name, number }),
                        tx('Folder updated.')
                     )
                  )
                     setDialog(undefined);
               }}
            />
         )}
         {dialog === 'document' && target && (
            <NewDocumentDialog
               busy={busy}
               onClose={() => setDialog(undefined)}
               onCreate={async (type, name) => {
                  let created: LiveDocument | undefined;
                  const ok = await act(async () => {
                     created = await createTreeDocument({
                        teamId: tree.teamId,
                        folderId: target,
                        title: documentTitle(type, name),
                        content: documentTemplate(type, name.trim()),
                        docType: type,
                     });
                  }, tx('Document created.'));
                  if (ok && created) {
                     setDialog(undefined);
                     setPreview({ kind: 'document', id: created.id });
                     setOpen(created);
                  }
               }}
            />
         )}
         {open && (
            <MarkdownDocumentEditor
               document={open}
               open
               initialMode="edit"
               onOpenChange={(next) => {
                  if (!next) {
                     setOpen(undefined);
                     void reload();
                  }
               }}
               onUpdate={async (id, draft) => {
                  const updated = await updateTreeDocument(id, draft);
                  setOpen(updated);
                  return updated;
               }}
               onMetadataChange={async (id, metadata) => {
                  const updated = await updateTreeDocument(id, metadata);
                  setOpen(updated);
               }}
            />
         )}
      </div>
   );
}

/**
 * Creates a folder, or renames and renumbers `folder` when given. The number is typed as one or
 * two digits; empty means the next free number on create and no number on edit.
 * VI: Tạo thư mục, hoặc đổi tên và số của `folder` khi được truyền vào. Số nhập một hoặc hai chữ
 * VI: số; để trống nghĩa là lấy số trống kế tiếp khi tạo và không đánh số khi sửa.
 */
function FolderDialog({
   folder,
   busy,
   onClose,
   onSave,
}: {
   folder?: TreeFolder;
   busy: boolean;
   onClose: () => void;
   onSave: (name: string, number: number | null, kind: FolderKind) => Promise<void>;
}) {
   const tx = useMessages(messages);
   const [name, setName] = useState(folder?.name ?? '');
   const [number, setNumber] = useState(
      folder?.number == null ? '' : String(folder.number).padStart(2, '0')
   );
   const [kind, setKind] = useState<FolderKind>('module');
   const numberValid = /^\d{0,2}$/.test(number.trim());
   return (
      <Dialog open onOpenChange={(next) => !next && onClose()}>
         <DialogContent>
            <DialogHeader>
               <DialogTitle>{tx(folder ? 'Edit folder' : 'New folder')}</DialogTitle>
            </DialogHeader>
            <form
               className="grid gap-3"
               onSubmit={(event) => {
                  event.preventDefault();
                  void onSave(name, number.trim() ? Number(number) : null, kind);
               }}
            >
               <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2">
                  <Input
                     value={number}
                     onChange={(event) => setNumber(event.target.value)}
                     inputMode="numeric"
                     maxLength={2}
                     placeholder="NN"
                     aria-label={tx('Folder number')}
                     aria-invalid={!numberValid}
                  />
                  <Input
                     autoFocus
                     value={name}
                     onChange={(event) => setName(event.target.value)}
                     placeholder={tx('Folder name')}
                     aria-label={tx('Folder name')}
                  />
               </div>
               <p className="text-xs text-muted-foreground">
                  {tx(
                     folder
                        ? 'Number (00–99), empty for none'
                        : 'Number (00–99), empty for the next free one'
                  )}
               </p>
               {!folder && (
                  <Select value={kind} onValueChange={(value) => setKind(value as FolderKind)}>
                     <SelectTrigger aria-label={tx('Folder type')}>
                        <SelectValue />
                     </SelectTrigger>
                     <SelectContent>
                        {FOLDER_KINDS.map((option) => (
                           <SelectItem key={option.value} value={option.value}>
                              {tx(option.label)}
                           </SelectItem>
                        ))}
                     </SelectContent>
                  </Select>
               )}
               <DialogFooter>
                  <Button type="button" variant="ghost" onClick={onClose}>
                     {tx('Cancel')}
                  </Button>
                  <Button type="submit" disabled={busy || !numberValid || name.trim().length < 2}>
                     {tx(folder ? 'Save' : 'Create')}
                  </Button>
               </DialogFooter>
            </form>
         </DialogContent>
      </Dialog>
   );
}

function NewDocumentDialog({
   busy,
   onClose,
   onCreate,
}: {
   busy: boolean;
   onClose: () => void;
   onCreate: (type: DocType, name: string) => Promise<void>;
}) {
   const tx = useMessages(messages);
   const [name, setName] = useState('');
   const [type, setType] = useState<DocType>('FDS');
   const feature = type === 'FDS' || type === 'TDS';
   return (
      <Dialog open onOpenChange={(next) => !next && onClose()}>
         <DialogContent>
            <DialogHeader>
               <DialogTitle>{tx('New document')}</DialogTitle>
            </DialogHeader>
            <form
               className="grid gap-3"
               onSubmit={(event) => {
                  event.preventDefault();
                  void onCreate(type, name);
               }}
            >
               <Select value={type} onValueChange={(value) => setType(value as DocType)}>
                  <SelectTrigger aria-label={tx('Document type')}>
                     <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                     {DOC_TYPES.map((option) => (
                        <SelectItem key={option} value={option}>
                           {option}
                        </SelectItem>
                     ))}
                  </SelectContent>
               </Select>
               <Input
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={feature ? tx('Feature name') : tx('Document title')}
                  aria-label={feature ? tx('Feature name') : tx('Document title')}
               />
               {hasTemplate(type) && (
                  <p className="text-xs text-muted-foreground">
                     {tx('Starts from the {value0} template.', { value0: type })}
                  </p>
               )}
               <DialogFooter>
                  <Button type="button" variant="ghost" onClick={onClose}>
                     {tx('Cancel')}
                  </Button>
                  <Button type="submit" disabled={busy || name.trim().length < 2}>
                     {tx('Create')}
                  </Button>
               </DialogFooter>
            </form>
         </DialogContent>
      </Dialog>
   );
}
