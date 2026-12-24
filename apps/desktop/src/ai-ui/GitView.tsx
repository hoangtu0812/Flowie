// The Git tab (DTD-2012): the commits of the repository as a graph with its branches and tags, what a commit changed, and
// fetching, pulling and pushing the branch. Drawn after the approved Developer-mode mockup.
// VI: Tab Git (DTD-2012): các commit của repository thành sơ đồ kèm nhánh và tag, nội dung một commit thay đổi, cùng fetch,
// VI: pull và push nhánh. Vẽ theo mockup Developer mode đã duyệt.
import { ArrowDown, ArrowUp, Check, CloudDownload, Copy, GitBranch, GitFork, Search, Tag, X } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Commit, CommitDetails, SourceStatus, Tab } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { graphOf, type GraphRow } from './graph';
import { UndoButton } from './RightPanels';
import { openContentTab, patchTab, showProblem, useApp, useSay, worktreeById } from './store';
import { PaneBar } from './Tile';
import { cn, IconButton, shortTimeAgo } from './ui';

const PAGE = 2000;
const HEIGHT = 30;
const LANE = 14;
const MOST_LANES = 14;
const x = (lane: number) => 9 + Math.min(lane, MOST_LANES) * LANE;
const colour = (lane: number) => `var(--lane-${lane % 6})`;
// Changes not committed yet, drawn as a commit on top of HEAD. VI: Thay đổi chưa commit, vẽ như một commit nằm trên HEAD.
const WORK = 'work';

const Graph = memo(function Graph({ row, columns, work, head }: { row: GraphRow; columns: number; work?: boolean; head?: boolean }) {
   const curve = (from: number, to: number, top: number, bottom: number) => {
      const middle = (top + bottom) / 2;
      return from === to ? `M${x(from)} ${top}V${bottom}` : `M${x(from)} ${top}C${x(from)} ${middle} ${x(to)} ${middle} ${x(to)} ${bottom}`;
   };
   const half = HEIGHT / 2;
   return (
      <svg aria-hidden width={x(columns - 1) + 10} height={HEIGHT} className="block shrink-0 overflow-hidden" fill="none" strokeWidth={2}>
         {row.up.map(([from, to]) => <path key={`u${from}`} d={curve(from, to, 0, half)} stroke={colour(from)} />)}
         {row.down.map(([from, to], index) => (
            <path key={`d${index}`} d={curve(from, to, half, HEIGHT)} stroke={colour(from === to ? from : to)} strokeDasharray={work && from === row.lane ? '3 3' : undefined} />
         ))}
         <circle cx={x(row.lane)} cy={half} r={head ? 5 : 4} fill={work ? 'var(--background)' : colour(row.lane)} stroke={work || head ? colour(row.lane) : 'none'} strokeWidth={head ? 3 : 2} strokeOpacity={head ? 0.35 : 1} strokeDasharray={work ? '2 2' : undefined} />
      </svg>
   );
});

const Row = memo(function Row({ commit, row, columns, chosen, now, onChoose }: {
   commit: Commit;
   row?: GraphRow;
   columns: number;
   chosen: boolean;
   now: number;
   onChoose: (hash: string) => void;
}) {
   const lane = colour(row?.lane ?? 0);
   const head = commit.refs.some(({ kind }) => kind === 'head');
   return (
      <div
         role="option"
         id={`commit-${commit.hash}`}
         aria-selected={chosen}
         data-commit={commit.hash}
         onClick={() => onChoose(commit.hash)}
         style={{ height: HEIGHT, ['--lane' as string]: lane, containIntrinsicSize: `auto ${HEIGHT}px` }}
         className={cn('flex items-center text-[13px] [content-visibility:auto]', chosen ? 'bg-unread/14' : 'hover:bg-foreground/5')}
      >
         <span className="flex w-[clamp(84px,26%,240px)] shrink-0 items-center gap-1 overflow-hidden pl-2.5">
            {commit.refs.slice(0, 2).map(({ name, kind }) => (
               <span
                  key={`${kind}${name}`}
                  title={name}
                  data-ref={kind}
                  className={cn(
                     'inline-flex h-[19px] items-center gap-1 rounded-md border px-1.5 text-2xs [&_svg]:size-3 [&_svg]:shrink-0',
                     kind === 'head' ? 'max-w-full shrink-0 border-transparent bg-[var(--lane)] font-medium text-white dark:text-black' : 'min-w-6 border-[color-mix(in_srgb,var(--lane)_45%,transparent)] bg-[color-mix(in_srgb,var(--lane)_14%,transparent)]'
                  )}
               >
                  {kind === 'tag' ? <Tag /> : kind === 'head' ? <Check /> : <GitBranch />}
                  <span className="truncate">{name}</span>
               </span>
            ))}
            {commit.refs.length > 2 && (
               <span className="shrink-0 text-2xs text-muted-foreground" title={commit.refs.map(({ name }) => name).join('\n')}>+{commit.refs.length - 2}</span>
            )}
            {!!commit.refs.length && row && <span className="h-px min-w-2 flex-1 bg-[var(--lane)] opacity-50" />}
         </span>
         {row && <Graph row={row} columns={columns} work={commit.hash === WORK} head={head} />}
         <span className={cn('min-w-0 flex-1 truncate border-l-2 border-[var(--lane)] pl-2.5', commit.hash === WORK && 'text-muted-foreground italic')}>{commit.subject}</span>
         <span className="hidden w-32 shrink-0 truncate px-2 text-xs text-muted-foreground @[640px]:block">{commit.author}</span>
         <span className="w-14 shrink-0 pr-3 text-right text-xs text-muted-foreground">{commit.at ? shortTimeAgo(commit.at, now) : ''}</span>
      </div>
   );
});

export function GitView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const { worktreeId } = tab;
   const [commits, setCommits] = useState<Commit[]>();
   const [more, setMore] = useState(false);
   const [most, setMost] = useState(PAGE);
   const [status, setStatus] = useState<SourceStatus>();
   const [problem, setProblem] = useState('');
   const [query, setQuery] = useState('');
   const [busy, setBusy] = useState('');
   const [now, setNow] = useState(Date.now());
   const version = useRef<{ most: number; is: string }>(undefined);
   const list = useRef<HTMLDivElement>(null);
   const chosen = tab.commit;
   const choose = useCallback((commit?: string) => patchTab(worktreeId, tab.id, { commit }), [worktreeId, tab.id]);

   const load = useCallback(async () => {
      try {
         const known = version.current?.most === most ? version.current.is : undefined;
         const [read, state] = await Promise.all([api.git.history(worktreeId, most, known), api.git.status(worktreeId)]);
         setProblem('');
         setStatus((before) => (JSON.stringify(before) === JSON.stringify(state) ? before : state));
         setNow(Date.now());
         if (!read.commits) return;
         version.current = { most, is: read.version };
         setCommits(read.commits);
         setMore(!!read.more);
      } catch (cause) {
         setProblem(reasonOf(cause));
      }
   }, [worktreeId, most]);
   useEffect(() => {
      if (!visible) return;
      void load();
      const timer = setInterval(() => void load(), 5000);
      return () => clearInterval(timer);
   }, [visible, load]);

   const changes = status ? new Set([...status.staged, ...status.unstaged].map(({ path }) => path)).size : 0;
   const head = commits?.find(({ refs }) => refs.some(({ kind }) => kind === 'head'))?.hash;
   const all = useMemo((): Commit[] => {
      if (!commits || !changes) return commits ?? [];
      const subject = say({ vi: `Thay đổi chưa commit · ${changes} file`, en: `Uncommitted changes · ${changes} file${changes === 1 ? '' : 's'}` });
      return [{ hash: WORK, parents: head ? [head] : [], author: '', at: 0, refs: [], subject }, ...commits];
   }, [commits, changes, head]);
   const graph = useMemo(() => graphOf(all), [all]);
   const columns = Math.min(MOST_LANES + 1, graph.reduce((most, { width }) => Math.max(most, width), 1));
   const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
   const shown = words.length
      ? all.filter((one) => {
           const text = `${one.subject} ${one.author} ${one.hash} ${one.refs.map(({ name }) => name).join(' ')}`.toLowerCase();
           return words.every((word) => text.includes(word));
        })
      : all;
   const pick = (hash: string) => {
      if (hash === WORK) useApp.setState({ rightOpen: true, rightPanel: 'scm' });
      else choose(hash);
   };
   const picked = useRef(pick);
   picked.current = pick;
   const onChoose = useCallback((hash: string) => picked.current(hash), []);

   const act = async (name: string, work: () => Promise<unknown>) => {
      if (busy) return;
      setBusy(name);
      try {
         await work();
      } catch (cause) {
         showProblem(cause);
      }
      await load();
      setBusy('');
   };
   const barButton = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium text-foreground hover:bg-foreground/8 disabled:opacity-45 [&_svg]:size-3.5';
   return (
      <div data-pane={tab.id} data-git className="@container absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <PaneBar named={false} className="min-h-9 gap-1.5 py-1">
            <GitBranch className="size-3.5 shrink-0" data-tile-icon />
            <b data-tile-name className="max-w-48 min-w-0 truncate font-mono font-medium text-foreground">{status?.branch || 'HEAD'}</b>
            {!!status?.ahead && <span title={say({ vi: 'Chưa push', en: 'Not pushed' })}>↑{status.ahead}</span>}
            {!!status?.behind && <span title={say({ vi: 'Chưa pull', en: 'Not pulled' })}>↓{status.behind}</span>}
            <label className="mx-1 flex h-6 min-w-20 flex-1 items-center gap-1.5 rounded-md border border-border px-2 focus-within:border-ring">
               <Search className="size-3 shrink-0" />
               <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label={say({ vi: 'Tìm commit', en: 'Search commits' })}
                  placeholder={say({ vi: 'Tìm commit, người viết, nhánh…', en: 'Search commits, authors, branches…' })}
                  className="min-w-0 flex-1 bg-transparent text-foreground outline-none"
               />
            </label>
            {status?.undo && <UndoButton undo={status.undo} disabled={!!busy} onUndo={() => void act('undo', () => api.git.undo(worktreeId))} />}
            <button type="button" className={barButton} disabled={!!busy} onClick={() => void act('fetch', () => api.git.fetch(worktreeId))}>
               <CloudDownload className={cn(busy === 'fetch' && 'animate-pulse')} /> <span className="@max-lg:sr-only">Fetch</span>
            </button>
            <button type="button" className={barButton} disabled={!!busy || !status?.hasUpstream} onClick={() => void act('pull', () => api.git.pull(worktreeId))}>
               <ArrowDown className={cn(busy === 'pull' && 'animate-pulse')} /> <span className="@max-lg:sr-only">Pull</span>
            </button>
            <button type="button" className={barButton} disabled={!!busy || !status || (status.hasUpstream && !status.ahead)} onClick={() => void act('push', () => api.git.push(worktreeId))}>
               <ArrowUp className={cn(busy === 'push' && 'animate-pulse')} /> <span className="@max-lg:sr-only">Push</span>{status?.ahead ? ` ${status.ahead}` : ''}
            </button>
         </PaneBar>
         {problem && <p role="alert" className="m-0 px-4 py-2 text-[12.5px] text-destructive">{problem}</p>}
         <div className="flex h-7 shrink-0 items-center border-b border-border text-xs text-muted-foreground" aria-hidden>
            <span className="w-[clamp(84px,26%,240px)] shrink-0 pl-2.5">{say({ vi: 'Nhánh / Tag', en: 'Branch / Tag' })}</span>
            {!words.length && <span className="shrink-0 overflow-hidden border-l border-border pl-1.5" style={{ width: x(columns - 1) + 10 }}>{columns > 2 && say({ vi: 'Sơ đồ', en: 'Graph' })}</span>}
            <span className="flex-1 border-l border-border pl-2.5">Commit</span>
         </div>
         <div
            ref={list}
            data-find
            role="listbox"
            tabIndex={0}
            aria-label={say({ vi: 'Các commit', en: 'Commits' })}
            aria-activedescendant={chosen ? `commit-${chosen}` : undefined}
            onKeyDown={(event) => {
               const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
               if (!by || !shown.length) return;
               event.preventDefault();
               const next = shown[Math.max(0, Math.min(shown.length - 1, shown.findIndex(({ hash }) => hash === chosen) + by))];
               if (next.hash !== WORK) choose(next.hash);
               list.current?.querySelector(`[data-commit="${next.hash}"]`)?.scrollIntoView({ block: 'nearest' });
            }}
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
         >
            {shown.map((commit, index) => (
               <Row key={commit.hash} commit={commit} row={words.length ? undefined : graph[index]} columns={columns} chosen={commit.hash === chosen} now={now} onChoose={onChoose} />
            ))}
            {commits && !shown.length && (
               <p className="px-4 text-[13px] text-muted-foreground">{words.length ? say({ vi: 'Không có commit nào khớp.', en: 'No commit matches.' }) : say({ vi: 'Chưa có commit nào.', en: 'No commits yet.' })}</p>
            )}
            {more && (
               <button type="button" className={cn(barButton, 'm-3')} onClick={() => setMost(most + PAGE)}>
                  {say({ vi: `Đang hiện ${commits!.length.toLocaleString('vi')} commit mới nhất. Tải thêm`, en: `Showing the newest ${commits!.length.toLocaleString('en')}. Load more` })}
               </button>
            )}
         </div>
         {chosen && <Details key={chosen} worktreeId={worktreeId} hash={chosen} onClose={() => choose(undefined)} />}
      </div>
   );
}

function Details({ worktreeId, hash, onClose }: { worktreeId: string; hash: string; onClose: () => void }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const [commit, setCommit] = useState<CommitDetails>();
   const [problem, setProblem] = useState('');
   const [copied, setCopied] = useState(false);
   useEffect(() => {
      api.git.commitDetails(worktreeId, hash).then(setCommit, (cause) => setProblem(reasonOf(cause)));
   }, [worktreeId, hash]);
   const [subject, ...rest] = (commit?.message ?? '').split('\n');
   const body = rest.join('\n').trim();
   return (
      <section data-commit-details aria-label={say({ vi: 'Chi tiết commit', en: 'Commit details' })} className="flex max-h-[46%] shrink-0 flex-col gap-2 overflow-auto border-t border-border px-3 py-2.5 text-[13px]">
         <div className="flex items-start gap-2">
            <h3 className="m-0 min-w-0 flex-1 text-[13.5px] font-semibold break-words select-text">{subject || '…'}</h3>
            <IconButton label={say({ vi: 'Đóng chi tiết', en: 'Close details' })} className="size-6" onClick={onClose}>
               <X />
            </IconButton>
         </div>
         {problem && <p className="m-0 text-destructive">{problem}</p>}
         {commit && (
            <>
               <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span title={commit.email}>{commit.author}</span>
                  <span>{new Date(commit.at).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB')}</span>
                  <button
                     type="button"
                     title={say({ vi: 'Sao chép mã commit', en: 'Copy the commit hash' })}
                     className="inline-flex items-center gap-1 font-mono hover:text-foreground"
                     onClick={() => void navigator.clipboard.writeText(commit.hash).then(() => setCopied(true), showProblem)}
                  >
                     {commit.hash.slice(0, 9)} {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                  </button>
                  <button
                     type="button"
                     className="ml-auto inline-flex h-6 items-center gap-1 rounded-md border border-border px-2 font-medium text-foreground hover:bg-foreground/8"
                     onClick={() => useApp.setState({ create: { open: true, repoId: worktreeById(worktreeId)?.repoId, baseRef: commit.hash } })}
                  >
                     <GitFork className="size-3.5" />
                     {say({ vi: 'Tạo worktree từ đây', en: 'New worktree from here' })}
                  </button>
               </div>
               {body && <p className="m-0 max-h-32 overflow-auto text-[12.5px] whitespace-pre-wrap text-muted-foreground select-text">{body}</p>}
               <div>
                  <div className="mb-0.5 text-2xs text-muted-foreground">
                     {commit.parents.length > 1
                        ? say({ vi: `${commit.files.length} file, so với nhánh nhận`, en: `${commit.files.length} file${commit.files.length === 1 ? '' : 's'}, against the branch it went into` })
                        : say({ vi: `${commit.files.length} file`, en: `${commit.files.length} file${commit.files.length === 1 ? '' : 's'}` })}
                  </div>
                  {commit.files.map(({ path, from, status, added, removed }) => (
                     <button
                        key={path}
                        type="button"
                        title={from ? `${from} → ${path}` : path}
                        onClick={() => openContentTab(worktreeId, { contentType: 'diff', path, from, commit: commit.hash })}
                        className="flex h-6 w-full items-center gap-2 rounded px-1 text-left text-[12.5px] hover:bg-foreground/6 focus-visible:bg-foreground/6 focus-visible:outline-none"
                     >
                        <span className="w-3 shrink-0 text-center font-mono text-xs text-muted-foreground">{status}</span>
                        <span className="min-w-0 flex-1 truncate">{path}</span>
                        {!!added && <span className="text-2xs text-added">+{added}</span>}
                        {!!removed && <span className="text-2xs text-removed">−{removed}</span>}
                     </button>
                  ))}
               </div>
            </>
         )}
      </section>
   );
}
