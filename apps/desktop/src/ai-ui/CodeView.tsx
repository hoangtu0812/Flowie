// A diff or file tab: read-only, monospaced, with line numbers; added and removed lines tinted as in
// Orca's diff view. Text from files is shown as text, never as markup.
// VI: Tab diff hoặc file: chỉ đọc, chữ đơn cách, có số dòng; dòng thêm và bớt được tô như cách Orca hiện
// VI: diff. Chữ trong file chỉ hiện là chữ, không bao giờ thành markup.
import { RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Tab } from '../ai/types';
import { api, RequestFailed } from './api';
import { cn, IconButton } from './ui';
import { useSay } from './store';

type Line = {
   kind: 'add' | 'del' | 'hunk' | 'meta' | 'same';
   text: string;
   old?: number;
   now?: number;
};

function diffLines(text: string): Line[] {
   const lines: Line[] = [];
   let old = 0;
   let now = 0;
   for (const line of text.split('\n')) {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
      if (hunk) {
         old = Number(hunk[1]);
         now = Number(hunk[2]);
         lines.push({ kind: 'hunk', text: line });
      } else if (
         /^(diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename )/.test(line)
      ) {
         lines.push({ kind: 'meta', text: line });
      } else if (line.startsWith('+')) lines.push({ kind: 'add', text: line.slice(1), now: now++ });
      else if (line.startsWith('-')) lines.push({ kind: 'del', text: line.slice(1), old: old++ });
      else if (line || old || now)
         lines.push({ kind: 'same', text: line.slice(1), old: old++, now: now++ });
   }
   return lines.filter(({ kind }) => kind !== 'meta');
}

export function CodeView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const [lines, setLines] = useState<Line[]>();
   const [problem, setProblem] = useState('');
   const destination = useRef<HTMLElement>(null);
   const targetLine = lines?.length && tab.location ? Math.min(tab.location.line, lines.length) : undefined;
   const load = () => {
      setProblem('');
      const request =
         tab.contentType === 'diff'
            ? api.git.diff(tab.worktreeId, tab.path!, !!tab.staged).then(diffLines)
            : api.files.read(tab.worktreeId, tab.path!).then((text) =>
                 text.split('\n').map((line, index) => ({
                    kind: 'same' as const,
                    text: line,
                    now: index + 1,
                 }))
              );
      request.then(setLines, (cause) => {
         const failure = cause instanceof RequestFailed ? cause.failure : { detail: String(cause) };
         setProblem(
            (failure.vi && say({ vi: failure.vi, en: failure.en ?? '' })) || failure.detail || ''
         );
      });
   };
   useEffect(load, [tab.id]);
   useEffect(() => {
      if (visible) load();
   }, [visible]);
   useEffect(() => {
      if (visible) destination.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
   }, [lines, tab.location, visible]);
   return (
      <div
         className="absolute inset-0 flex flex-col bg-background"
         style={{ visibility: visible ? 'visible' : 'hidden' }}
      >
         <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate font-mono">
               {tab.path}
               {tab.contentType === 'diff' && (tab.staged ? ' · staged' : ' · working tree')}
            </span>
            <IconButton
               label={say({ vi: 'Tải lại', en: 'Reload' })}
               onClick={load}
               className="size-6"
            >
               <RefreshCw />
            </IconButton>
         </div>
         <div className="min-h-0 flex-1 overflow-auto py-2 font-mono text-[12.5px] leading-5 select-text">
            {problem && <p className="px-4 text-muted-foreground">{problem}</p>}
            {lines && !lines.length && (
               <p className="px-4 text-muted-foreground">
                  {say({ vi: 'Không có thay đổi.', en: 'No changes.' })}
               </p>
            )}
            <div className="w-max min-w-full">
               {lines?.map((line, index) => {
                  const selected = targetLine !== undefined && line.now === targetLine;
                  const column = Math.min((tab.location?.column ?? 1) - 1, line.text.length);
                  return <div
                     key={index}
                     data-target-line={selected ? targetLine : undefined}
                     className={cn(
                        'flex',
                        line.kind === 'add' && 'bg-added/12',
                        line.kind === 'del' && 'bg-removed/12',
                        line.kind === 'hunk' && 'text-muted-foreground',
                        selected && 'bg-unread/10'
                     )}
                  >
                     {tab.contentType === 'diff' && (
                        <span className="w-12 shrink-0 pr-2 text-right text-muted-foreground/60">
                           {line.old ?? ''}
                        </span>
                     )}
                     <span className="w-12 shrink-0 pr-3 text-right text-muted-foreground/60">
                        {line.now ?? ''}
                     </span>
                     <span
                        className={cn(
                           'w-4 shrink-0',
                           line.kind === 'add' && 'text-added',
                           line.kind === 'del' && 'text-removed'
                        )}
                     >
                        {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}
                     </span>
                     <span className="pr-6 whitespace-pre">
                        {selected ? (
                           <>
                              {line.text.slice(0, column)}
                              <span ref={destination} className="inline-block" />
                              {line.text.slice(column)}
                           </>
                        ) : line.text}
                     </span>
                  </div>;
               })}
            </div>
         </div>
      </div>
   );
}
