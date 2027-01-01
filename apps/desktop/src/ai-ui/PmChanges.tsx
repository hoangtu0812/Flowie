// What a job changed (DTD-2444), file by file, beside the card that asks about the merge. Read from git by the daemon; nothing can be changed here.
// VI: Một việc đã đổi những gì (DTD-2444), từng file, ngay cạnh thẻ hỏi về việc gộp. Daemon đọc từ git; ở đây không sửa được gì.
import { useEffect, useMemo, useRef, useState } from 'react';
import { diffLines } from '../ai/quote';
import { api } from './api';
import { CodeRows, reasonOf } from './CodeView';
import { useSay } from './store';

// With more than this many lines the files start folded, so a large change opens at once. VI: Nhiều dòng hơn mức này thì các file được gấp sẵn, để thay đổi lớn vẫn mở ra ngay.
const FOLDS = 1500;
// Each file starts with a line git writes at the very beginning of a line; lines of code always have a sign before them.
// VI: Mỗi file bắt đầu bằng một dòng do git viết sát đầu dòng; dòng code thì luôn có một dấu đứng trước.
const filesOf = (text: string) => text.split(/^(?=diff --git )/m).filter(Boolean).map((part) => {
   const lines = diffLines(part);
   const name = /^\+\+\+ "?b\/(.*?)"?\t?$/m.exec(part)?.[1] ?? /^--- "?a\/(.*?)"?\t?$/m.exec(part)?.[1] ?? / b\/(.*)$/m.exec(part)?.[1] ?? '';
   return { name, lines, plus: lines.filter(({ kind }) => kind === 'add').length, minus: lines.filter(({ kind }) => kind === 'del').length };
});

// Nothing is read without a job. VI: Không có việc thì không đọc gì.
export function useChanges(job?: string, commit?: string) {
   const [got, setGot] = useState<{ text: string; cut?: true }>();
   const [problem, setProblem] = useState('');
   useEffect(() => {
      if (!job) return;
      let here = true;
      api.flows.changes(job).then((next) => here && (setGot(next), setProblem('')), (cause: unknown) => here && setProblem(reasonOf(cause)));
      return () => void (here = false);
   }, [job, commit]);
   return { got, problem, files: useMemo(() => (got ? filesOf(got.text) : []), [got]) };
}
export function PmChanges({ job, commit }: { job: string; commit?: string }) {
   const say = useSay();
   const { got, problem, files } = useChanges(job, commit);
   const many = files.reduce((all, { lines }) => all + lines.length, 0) > FOLDS;
   return (
      <div data-pm-changes tabIndex={0} role="region" aria-label={say({ vi: 'Thay đổi', en: 'Changes' })} className="grid min-h-0 flex-1 content-start gap-2.5 overflow-y-auto px-4 pt-3.5 pb-4 outline-none [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
         {problem && <p role="alert" className="m-0 text-muted-foreground">{problem}</p>}
         {got && !files.length && <p className="m-0 text-muted-foreground">{say({ vi: 'Việc này chưa đổi file nào.', en: 'This job has changed no file yet.' })}</p>}
         {files.map((file) => <OneFile key={file.name} file={file} open={!many} />)}
         {got?.cut && <p className="m-0 text-[12.5px] text-muted-foreground">{say({ vi: 'Thay đổi quá dài nên chỉ hiện phần đầu. Phần còn lại xem trong pull request hoặc worktree của việc.', en: 'The change is very long, so only its beginning is shown. The rest is in the pull request or the worktree of the job.' })}</p>}
      </div>
   );
}
export function OneFile({ file: { name, lines, plus, minus }, open }: { file: ReturnType<typeof filesOf>[number]; open: boolean }) {
   const say = useSay();
   const body = useRef<HTMLDivElement>(null);
   const [shown, setShown] = useState(open);
   return (
      <details open={shown} onToggle={({ currentTarget }) => setShown(currentTarget.open)} data-changed-file={name} className="min-w-0 overflow-hidden rounded-[10px] border border-border">
         <summary className="flex cursor-pointer gap-2 bg-foreground/5 px-2.5 py-1.5 font-mono text-xs"><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span><span className="text-added">+{plus}</span><span className="text-removed">−{minus}</span></summary>
         {shown && (lines.some(({ kind }) => kind !== 'meta') ? <div className="overflow-x-auto py-1.5 font-mono text-xs leading-[1.6] select-text"><CodeRows path={name} lines={lines} body={body} /></div> : <p className="m-0 px-2.5 py-1.5 text-[12.5px] text-muted-foreground">{say({ vi: 'Không có dòng chữ nào để hiện.', en: 'There is no line of text to show.' })}</p>)}
      </details>
   );
}
