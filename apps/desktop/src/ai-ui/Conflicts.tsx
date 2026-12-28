// What git is in the middle of, at the top of Source Control (DTD-2274): the files in conflict, a side for each place, handing them to
// an agent, and finishing the merge or giving it up.
// VI: Git đang làm dở việc gì, ở đầu Source Control (DTD-2274): các file xung đột, chọn bên cho từng chỗ, giao cho agent, và hoàn tất
// VI: hoặc huỷ merge.
import { Check, ChevronDown, ChevronRight, FileCode2, GitMerge } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ConflictSide, ConflictView, MergeState } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { conflictWords } from './pr-words';
import { confirmIn, openContentTab, quoteInChat, receiver, useSay } from './store';
import { Button, cn, IconButton } from './ui';

type Act = (work: () => Promise<unknown>) => Promise<void>;
const SMALL = 'h-6! max-w-full px-2! text-xs!';

export function Conflicts({ worktreeId, merge, unstaged, busy, act }: { worktreeId: string; merge: MergeState; unstaged: number; busy: boolean; act: Act }) {
   const say = useSay();
   const { kind, ours, theirs, files } = merge;
   const left = files.length;
   const merging = kind === 'merge';
   return (
      <section data-merge={kind} aria-label={say({ vi: 'Xung đột', en: 'Conflicts' })} className="flex flex-col gap-2 rounded-md border border-border p-2 text-[13px]">
         <div className="flex items-start gap-2">
            <GitMerge className="mt-0.5 size-[14px] shrink-0" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
               {merging
                  ? say({ vi: `Đang merge ${theirs} vào ${ours}`, en: `Merging ${theirs} into ${ours}` })
                  : kind === 'other'
                    ? say({ vi: 'Có file xung đột, không thuộc lần merge nào', en: 'Files in conflict, with no merge in progress' })
                    : say({ vi: `Đang ${kind} dở`, en: `A ${kind} is in progress` })}
            </span>
         </div>
         <span role="status" className={left ? 'text-destructive' : 'text-muted-foreground'}>
            {left ? say({ vi: `${left} file còn xung đột`, en: `${left} file${left === 1 ? '' : 's'} in conflict` }) : say({ vi: 'Không còn file nào xung đột.', en: 'No file is in conflict.' })}
         </span>
         {!merging && (
            <span className="text-muted-foreground">
               {say({ vi: 'Flowie chưa chọn bên giúp được ở đây: mở file để sửa, hoặc giao cho agent, rồi làm tiếp trong terminal.', en: 'Flowie cannot take a side for you here: open a file or give it to an agent, then go on in a terminal.' })}
            </span>
         )}
         {files.map((file) => (
            <ConflictFile key={file.path} worktreeId={worktreeId} file={file} merge={merge} busy={busy} act={act} />
         ))}
         {merging && !!unstaged && (
            <span className="text-muted-foreground">
               {say({ vi: `${unstaged} file có thay đổi chưa stage, sẽ không nằm trong merge.`, en: `${unstaged} file${unstaged === 1 ? ' has changes' : 's have changes'} not staged, and will not be part of the merge.` })}
            </span>
         )}
         {(merging || !!left) && (
            <div className="flex flex-wrap gap-2">
               {!!left && (
                  <Button className="h-7! px-2.5!" onClick={() => quoteInChat(worktreeId, conflictWords(say, merge))}>
                     {say({ vi: `Giao cho ${receiver(worktreeId)}`, en: `Give to ${receiver(worktreeId)}` })}
                  </Button>
               )}
               {merging && (
                  <>
                     <Button
                        className="h-7! px-2.5!"
                        disabled={busy}
                        onClick={() =>
                           confirmIn(
                              worktreeId,
                              say({
                                 vi: 'Huỷ merge? Mọi thứ đã sửa hoặc stage từ lúc merge bắt đầu sẽ mất, và nhánh trở về như trước đó.',
                                 en: 'Give up the merge? Everything edited or staged since it began is lost, and the branch goes back to how it was.',
                              })
                           ) && void act(() => api.git.abortMerge(worktreeId))
                        }
                     >
                        {say({ vi: 'Huỷ merge', en: 'Abort merge' })}
                     </Button>
                     <Button primary className="h-7! px-2.5!" disabled={busy || !!left} onClick={() => void act(() => api.git.finishMerge(worktreeId))}>
                        {say({ vi: 'Hoàn tất merge', en: 'Finish merge' })}
                     </Button>
                  </>
               )}
            </div>
         )}
      </section>
   );
}

function ConflictFile({ worktreeId, file, merge, busy, act }: { worktreeId: string; file: MergeState['files'][number]; merge: MergeState; busy: boolean; act: Act }) {
   const say = useSay();
   const { path, mark } = file;
   const merging = merge.kind === 'merge';
   const [open, setOpen] = useState(false);
   const [view, setView] = useState<ConflictView>();
   const [problem, setProblem] = useState('');
   const list = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (!open) return;
      let gone = false;
      api.git.conflict(worktreeId, path).then(
         (read) => !gone && (setView(read), setProblem('')),
         (cause) => !gone && setProblem(reasonOf(cause))
      );
      return () => void (gone = true);
   }, [open, worktreeId, path, mark]);
   const slash = path.lastIndexOf('/');
   const take = (side: ConflictSide, part?: number) =>
      void act(async () => {
         await api.git.resolve(worktreeId, path, side, view!.version, part);
         // The file as it is now, before the buttons can be pressed again. VI: File như lúc này, trước khi bấm lại được các nút.
         await api.git.conflict(worktreeId, path).then(setView, () => {});
         list.current?.focus();
      });
   const why = {
      gone: file.ours
         ? say({ vi: `${merge.theirs || 'Bên kia'} đã xoá file này, còn nhánh này đã sửa nó.`, en: `${merge.theirs || 'The other side'} deleted this file, and this branch changed it.` })
         : file.theirs
           ? say({ vi: `Nhánh này đã xoá file, còn ${merge.theirs || 'bên kia'} đã sửa nó.`, en: `This branch deleted the file, and ${merge.theirs || 'the other side'} changed it.` })
           : say({ vi: 'Cả hai bên đều không còn file ở tên này.', en: 'Neither side has a file of this name any more.' }),
      binary: say({ vi: 'File nhị phân: chọn một bên cho cả file.', en: 'A binary file: choose one side for all of it.' }),
      link: say({ vi: 'Đây là một liên kết: chọn một bên.', en: 'This is a link: choose one side.' }),
      big: say({ vi: 'File quá lớn để hiện từng chỗ. Chọn một bên thì mất thay đổi của bên kia trong file.', en: 'The file is too large to show place by place. Choosing one side drops what the other changed in it.' }),
      marks: say({ vi: 'Không tách được từng chỗ xung đột. Chọn một bên thì mất thay đổi của bên kia trong file.', en: 'The conflicts could not be told apart. Choosing one side drops what the other changed in the file.' }),
      module: say({ vi: 'Submodule: xử lý trong terminal.', en: 'A submodule: put it right in a terminal.' }),
   };
   const mine = say({ vi: 'Giữ của nhánh này', en: 'Keep this branch’s' });
   const its = say({ vi: `Lấy của ${merge.theirs}`, en: `Take ${merge.theirs}’s` });
   const drop = say({ vi: 'Xoá file', en: 'Delete the file' });
   const pick = (label: string, side: ConflictSide, part?: number) => (
      <Button className={SMALL} disabled={busy || !view} onClick={() => take(side, part)}>
         <span className="truncate">{label}</span>
      </Button>
   );
   return (
      <div data-conflict={path} className="flex flex-col gap-2 border-t border-border pt-2">
         <div className="flex items-center gap-1">
            <button type="button" aria-expanded={open} title={path} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-1 rounded text-left hover:bg-foreground/5">
               {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
               <span className="shrink truncate">{path.slice(slash + 1)}</span>
               {slash > 0 && <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">{path.slice(0, slash)}</span>}
            </button>
            {(file.ours || file.theirs) && (
               <IconButton label={say({ vi: `Mở ${path}`, en: `Open ${path}` })} className="size-6" onClick={() => openContentTab(worktreeId, { contentType: 'file', path, line: view?.parts?.[0]?.line })}>
                  <FileCode2 />
               </IconButton>
            )}
         </div>
         {open && (
            <div ref={list} tabIndex={-1} className="flex flex-col gap-3 outline-none">
               {problem ? <span role="alert" className="text-destructive">{problem}</span> : !view && <span className="text-muted-foreground">…</span>}
               {view?.why && <span className="text-muted-foreground">{why[view.why]}</span>}
               {view?.why && merging && view.why !== 'module' && (
                  <div className="flex flex-wrap gap-1.5">
                     {!file.ours && !file.theirs ? (
                        pick(drop, 'ours')
                     ) : (
                        <>
                           {pick(file.ours ? mine : drop, 'ours')}
                           {pick(file.theirs ? its : drop, 'theirs')}
                        </>
                     )}
                  </div>
               )}
               {view?.parts?.map((part, index) => (
                  <div key={`${index}:${part.line}`} data-clash className="flex flex-col gap-1.5">
                     <span className="text-xs text-muted-foreground">{say({ vi: `Chỗ ${index + 1}/${view.parts!.length} · dòng ${part.line}`, en: `Conflict ${index + 1} of ${view.parts!.length} · line ${part.line}` })}</span>
                     <Side name={merging ? merge.ours : say({ vi: 'Phần trên', en: 'Upper part' })} text={part.ours} className="border-unread" />
                     <Side name={merging ? merge.theirs : say({ vi: 'Phần dưới', en: 'Lower part' })} text={part.theirs} className="border-agent-working" />
                     {merging && (
                        <div className="flex flex-wrap gap-1.5">
                           {pick(mine, 'ours', index)}
                           {pick(its, 'theirs', index)}
                           {pick(say({ vi: 'Giữ cả hai', en: 'Keep both' }), 'both', index)}
                        </div>
                     )}
                  </div>
               ))}
               {view?.parts && !view.parts.length && (
                  <>
                     <span className="text-muted-foreground">
                        {say({ vi: 'Không còn dấu xung đột trong file. Đã sửa xong thì đánh dấu, hoặc chọn một bên cho cả file.', en: 'No conflict marks are left in the file. Mark it once it is right, or choose one side for all of it.' })}
                     </span>
                     {merging && (
                        <div className="flex flex-wrap gap-1.5">
                           <Button className={SMALL} disabled={busy} onClick={() => take('done')}>
                              <Check className="size-3.5" />
                              {say({ vi: 'Đã xử lý', en: 'Mark as resolved' })}
                           </Button>
                           {pick(mine, 'ours')}
                           {pick(its, 'theirs')}
                        </div>
                     )}
                  </>
               )}
            </div>
         )}
      </div>
   );
}

const Side = ({ name, text, className }: { name: string; text: string; className: string }) => {
   const say = useSay();
   return (
      <div className={cn('flex flex-col gap-0.5 border-l-2 pl-2', className)}>
         <span className="truncate text-2xs text-muted-foreground" title={name}>{name}</span>
         {text ? (
            <pre tabIndex={0} className="m-0 max-h-40 overflow-auto font-mono text-xs leading-5 select-text">{text}</pre>
         ) : (
            <span className="text-xs text-muted-foreground italic">{say({ vi: 'Không có gì ở đây', en: 'Nothing here' })}</span>
         )}
      </div>
   );
};
