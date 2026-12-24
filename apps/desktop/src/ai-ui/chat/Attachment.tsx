// A file attached to a chat message, after Orca's attachment chips: an image as a small thumbnail read
// back from the copy Flowie keeps, any other file as a chip with its name and size.
// VI: File đính kèm tin nhắn chat, theo chip đính kèm của Orca: ảnh hiện ảnh thu nhỏ đọc lại từ bản Flowie giữ,
// VI: file khác hiện chip có tên và kích thước.
import { FileText, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatAttachment } from '../../ai/types';
import { api } from '../api';
import { showFailure, showProblem, useSay } from '../store';

const IMAGE = /^image\/(png|jpeg|gif|webp)$/;
const sizeOf = (bytes: number) =>
   bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

// A note on an element of a page, as numbered on the page (DTD-2044). VI: Ghi chú trên phần tử của trang, đúng số trên trang (DTD-2044).
export const NoteNumber = ({ n }: { n: number }) => (
   <span className="inline-grid size-[18px] shrink-0 place-items-center rounded-full bg-[#0284c7] text-[11px] font-semibold text-white">{n}</span>
);
export function SentNotes({ notes, rest }: { notes: string[]; rest: string }) {
   const say = useSay();
   return (
      <div className="flex flex-col gap-1.5" data-sent-notes>
         {notes.map((note, index) => (
            <div key={index} className="flex gap-1.5">
               <NoteNumber n={index + 1} />
               <span className="min-w-0">{note}</span>
            </div>
         ))}
         <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">{say({ vi: 'HTML và CSS đã gửi', en: 'HTML and CSS sent' })}</summary>
            <pre className="m-0 mt-1 max-h-72 overflow-auto font-mono whitespace-pre-wrap">{rest}</pre>
         </details>
      </div>
   );
}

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

// The files picked, dropped or pasted for the next message of a chat, for the boxes that take them.
// VI: Các file đã chọn, kéo thả hay dán cho tin kế tiếp của một chat, cho các ô nhập nhận file.
export function useAttached(chatId: string) {
   // Files waiting to go with the next message, with their thumbnails. VI: File chờ gửi cùng tin nhắn tới, kèm ảnh thu nhỏ.
   const [attached, setAttached] = useState<{ file: ChatAttachment; preview: string }[]>([]);
   const attach = async (files: File[]) => {
      for (const file of files) {
         if (attachedCount.current >= 5) {
            showFailure({ vi: 'Tối đa 5 file mỗi tin nhắn.', en: 'At most 5 files a message.' });
            return;
         }
         const image = /^image\/(png|jpeg|gif|webp)$/.test(file.type);
         if (file.size > (image ? 5 : 10) * 1024 * 1024) {
            showFailure({
               vi: image ? `Ảnh ${file.name} lớn hơn 5 MB.` : `File ${file.name} lớn hơn 10 MB.`,
               en: image ? `The image ${file.name} is over 5 MB.` : `The file ${file.name} is over 10 MB.`,
            });
            continue;
         }
         const buffer = new Uint8Array(await file.arrayBuffer());
         let binary = '';
         for (let at = 0; at < buffer.length; at += 0x8000) binary += String.fromCharCode(...buffer.subarray(at, at + 0x8000));
         const base64 = btoa(binary);
         const kept = await api.chat
            .attach(chatId, file.name || 'pasted.png', file.type || 'application/octet-stream', base64)
            .catch((cause) => {
               showProblem(cause);
               return undefined;
            });
         if (!kept) continue;
         attachedCount.current += 1;
         setAttached((before) => [...before, { file: kept, preview: image ? `data:${file.type};base64,${base64}` : '' }]);
      }
   };
   const attachedCount = useRef(0);
   attachedCount.current = attached.length;
   return { attached, attach, setAttached };
}
