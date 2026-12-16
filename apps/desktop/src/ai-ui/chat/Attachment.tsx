// A file attached to a chat message, after Orca's attachment chips: an image as a small thumbnail read
// back from the copy Flowie keeps, any other file as a chip with its name and size.
// VI: File đính kèm tin nhắn chat, theo chip đính kèm của Orca: ảnh hiện ảnh thu nhỏ đọc lại từ bản Flowie giữ,
// VI: file khác hiện chip có tên và kích thước.
import { FileText, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChatAttachment } from '../../ai/types';
import { api } from '../api';

const IMAGE = /^image\/(png|jpeg|gif|webp)$/;
const sizeOf = (bytes: number) =>
   bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function AttachmentChip({ file, onRemove, preview }: { file: ChatAttachment; onRemove?: () => void; preview?: string }) {
   const [data, setData] = useState(preview ?? '');
   useEffect(() => {
      if (!preview && IMAGE.test(file.mime)) void api.chat.attachmentData(file.path, file.mime).then(setData, () => {});
   }, [file.path]);
   return (
      <span
         data-attachment={file.name}
         className="relative inline-flex items-center gap-1.5 overflow-hidden rounded-lg border border-border bg-background text-[12px]"
      >
         {data ? (
            <img src={data} alt={file.name} className="h-14 max-w-[120px] object-cover" />
         ) : (
            <span className="flex items-center gap-1.5 px-2 py-1.5">
               <FileText className="size-4 shrink-0" />
               <span className="max-w-[160px] truncate">{file.name}</span>
               <span className="text-muted-foreground">{sizeOf(file.size)}</span>
            </span>
         )}
         {onRemove && (
            <button
               type="button"
               aria-label={`Remove ${file.name}`}
               onClick={onRemove}
               className="absolute top-0.5 right-0.5 inline-flex size-4 items-center justify-center rounded-full bg-black/60 text-white"
            >
               <X className="size-3" />
            </button>
         )}
      </span>
   );
}
