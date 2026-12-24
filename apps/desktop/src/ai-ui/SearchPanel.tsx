// Search in files (DTD-2013), in the right column next to the Explorer: the lines of the worktree that hold the text, by
// file; a click opens the file at the line.
// VI: Tìm trong file (DTD-2013), ở cột phải cạnh Explorer: các dòng của worktree có chữ cần tìm, theo từng file; bấm thì mở
// VI: file ở đúng dòng.
import { RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FoundLines } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { openContentTab, useApp, useSay } from './store';
import { IconButton } from './ui';

export function SearchPanel({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const { query, asked } = useApp((state) => state.fileSearch);
   const [found, setFound] = useState<FoundLines & { query: string }>();
   const [problem, setProblem] = useState('');
   const [again, setAgain] = useState(0);
   const input = useRef<HTMLInputElement>(null);
   useEffect(() => {
      input.current?.focus();
      input.current?.select();
   }, [asked]);
   useEffect(() => {
      setProblem('');
      if (!query.trim()) return setFound(undefined);
      let gone = false;
      const timer = setTimeout(() => {
         api.files.search(worktreeId, query).then(
            (lines) => gone || setFound({ ...lines, query }),
            (cause) => gone || (setFound(undefined), setProblem(reasonOf(cause)))
         );
      }, 200);
      return () => {
         gone = true;
         clearTimeout(timer);
      };
   }, [worktreeId, query, again]);
   const files = useMemo(() => [...Map.groupBy(found?.lines ?? [], ({ path }) => path)], [found]);
   const many = found?.lines.length ?? 0;
   return (
      <div className="flex min-h-0 flex-1 flex-col" data-search-panel>
         <div className="flex items-center gap-1 border-b border-border p-2">
            <input
               ref={input}
               value={query}
               onChange={(event) => useApp.setState({ fileSearch: { query: event.target.value, asked } })}
               aria-label={say({ vi: 'Tìm trong file', en: 'Search in files' })}
               placeholder={say({ vi: 'Tìm trong file…', en: 'Search in files…' })}
               className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-[12.5px] outline-none focus:border-ring"
            />
            <IconButton label={say({ vi: 'Tìm lại', en: 'Search again' })} onClick={() => setAgain(again + 1)} className="size-6">
               <RefreshCw />
            </IconButton>
         </div>
         <div aria-live="polite" className="px-3 pt-2 pb-1 text-xs text-muted-foreground empty:hidden">
            {problem}
            {found &&
               (many
                  ? found.more
                     ? say({ vi: `Hơn ${many} kết quả; đây là ${many} kết quả đầu, trong ${files.length} file`, en: `More than ${many} results; these are the first ${many}, in ${files.length} files` })
                     : say({ vi: `${many} kết quả trong ${files.length} file`, en: `${many} result${many === 1 ? '' : 's'} in ${files.length} file${files.length === 1 ? '' : 's'}` })
                  : say({ vi: 'Không tìm thấy.', en: 'No results.' }))}
         </div>
         <div className="min-h-0 flex-1 overflow-auto pb-2 text-[12.5px]">
            {files.map(([path, lines]) => (
               <section key={path} aria-label={path}>
                  <h3 className="sticky top-0 m-0 flex items-center gap-2 bg-background px-3 py-1 text-[12.5px] font-medium" title={path}>
                     <span className="min-w-0 truncate">{path}</span>
                     <span className="ml-auto rounded-full bg-foreground/10 px-1.5 text-2xs font-medium text-muted-foreground">{lines.length}</span>
                  </h3>
                  {lines.map(({ line, column, text }) => (
                     <button
                        key={line}
                        type="button"
                        onClick={() => openContentTab(worktreeId, { contentType: 'file', path, line, column })}
                        className="flex w-full gap-2 px-3 py-0.5 text-left font-mono text-xs hover:bg-foreground/6 focus-visible:bg-foreground/6 focus-visible:outline-none"
                     >
                        <span className="w-8 shrink-0 text-right text-muted-foreground/70">{line}</span>
                        <span className="min-w-0 truncate"><Marked text={text.trimStart()} query={found!.query} /></span>
                     </button>
                  ))}
               </section>
            ))}
         </div>
      </div>
   );
}

function Marked({ text, query }: { text: string; query: string }) {
   const at = text.toLowerCase().indexOf(query.toLowerCase());
   if (at < 0) return text;
   return (
      <>
         {text.slice(0, at)}
         <mark className="rounded-xs bg-find text-inherit">{text.slice(at, at + query.length)}</mark>
         {text.slice(at + query.length)}
      </>
   );
}
