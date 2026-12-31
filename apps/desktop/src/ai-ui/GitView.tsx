// The Git tab (DTD-2012): the commits of the repository as a graph with its branches and tags, what a commit changed, and
// fetching, pulling and pushing the branch. Drawn after the approved mockup.
// VI: Tab Git (DTD-2012): các commit của repository thành sơ đồ kèm nhánh và tag, nội dung một commit thay đổi, cùng fetch,
// VI: pull và push nhánh. Vẽ theo mockup đã duyệt.
import { Check, ChevronDown, Copy, Download, GitBranch, GitFork, Globe, RefreshCw, Search, Tag, Upload, X } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Commit, CommitDetails, SourceStatus, Tab } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { changesOf, readGit } from './git-status';
import { graphOf, type GraphRow } from './graph';
import { once } from './once';
import { UndoButton } from './RightPanels';
import { openContentTab, patchTab, showProblem, unseen, useApp, useSay, worktreeById } from './store';
import { PaneBar } from './Tile';
import { cn, IconButton, shortTimeAgo } from './ui';

const PAGE = 2000;
const HEIGHT = 34;
const MOST_LANES = 14;
// Lanes stand 28px apart as in the mockup, and closer together when there are many. VI: Các làn cách nhau 28px như mockup, và sát hơn khi có nhiều làn.
const gapOf = (columns: number) => Math.max(11, Math.min(28, 140 / Math.max(1, columns - 1)));
const middleOf = (lane: number, gap: number) => 20 + Math.min(lane, MOST_LANES) * gap;
const widthOf = (columns: number) => Math.max(70, middleOf(columns - 1, gapOf(columns)) + 20);
const colour = (lane: number) => `var(--lane-${lane % 6})`;
// Changes not committed yet, drawn as a commit on top of HEAD. VI: Thay đổi chưa commit, vẽ như một commit nằm trên HEAD.
const WORK = 'work';

// The author as a round mark: the first letters of the first and the last word of the name, in a colour of their own.
// VI: Tác giả thành dấu tròn: chữ đầu của từ đầu và từ cuối trong tên, với một màu riêng.
const FACES = ['#2280a0', '#d0336f', '#1f8468', '#6d5fe0', '#b45f14', '#4a6fd4'];
export const initials = (name: string) => {
   const words = name.trim().split(/\s+/);
   return `${words[0]?.[0] ?? '?'}${words.length > 1 ? words.at(-1)![0] : (words[0]?.[1] ?? '')}`.toUpperCase();
};
export const faceOf = (name: string) => FACES[[...name].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) >>> 0, 0) % FACES.length];

const Graph = memo(function Graph({ row, columns, author, merge }: { row: GraphRow; columns: number; author?: string; merge?: boolean }) {
   const gap = gapOf(columns);
   const x = (lane: number) => middleOf(lane, gap);
   const half = HEIGHT / 2;
   // A line that changes lane runs level with the commit and turns with a round corner. VI: Đường đổi làn chạy ngang tầm commit rồi rẽ bằng góc bo.
   const line = (lane: number, commit: number, end: number) => {
      if (lane === commit) return `M${x(lane)} ${half}V${end}`;
      const turn = Math.min(9, Math.abs(x(lane) - x(commit)));
      const side = x(lane) > x(commit) ? -turn : turn;
      return `M${x(commit)} ${half}H${x(lane) + side}Q${x(lane)} ${half} ${x(lane)} ${half + (end > half ? turn : -turn)}V${end}`;
   };
   const radius = Math.min(12, gap * 0.43);
   return (
      <svg aria-hidden width={widthOf(columns)} height={HEIGHT} className="relative block shrink-0 overflow-hidden" fill="none" strokeWidth={2.5}>
         {row.up.map(([from, to]) => <path key={`u${from}`} d={from === to && to !== row.lane ? `M${x(from)} 0V${half}` : line(from, to, 0)} stroke={colour(from)} />)}
         {row.down.map(([from, to], index) => (
            <path key={`d${index}`} d={line(to, from, HEIGHT)} stroke={colour(to)} strokeDasharray={!author && from === row.lane ? '3 4' : undefined} />
         ))}
         {merge ? (
            // A merge is a joint, not somebody's work. VI: Commit merge là điểm nối, không phải phần việc của ai.
            <circle cx={x(row.lane)} cy={half} r={Math.min(4.5, radius)} fill={colour(row.lane)} />
         ) : author ? (
            <g>
               <circle cx={x(row.lane)} cy={half} r={radius} fill={faceOf(author)} stroke={colour(row.lane)} />
               {radius > 9 && <text x={x(row.lane)} y={half + 3.5} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#fff" strokeWidth="0">{initials(author)}</text>}
            </g>
         ) : (
            <circle cx={x(row.lane)} cy={half} r={Math.min(7, radius)} fill="var(--background)" stroke={colour(row.lane)} strokeWidth="2" strokeDasharray="3 3" />
         )}
      </svg>
   );
});

const REFS = 'flex w-[30%] max-w-60 min-w-19 shrink-0 items-center gap-1 overflow-hidden pl-2.5';

const Row = memo(function Row({ commit, row, columns, chosen, now, unstaged, onChoose }: {
   commit: Commit;
   row?: GraphRow;
   columns: number;
   chosen: boolean;
   now: number;
   unstaged?: number;
   onChoose: (hash: string) => void;
}) {
   const say = useSay();
   // A branch and the same branch on the remote are one label with a globe, so its name has the room of two.
   // VI: Nhánh và chính nhánh đó trên remote gộp thành một nhãn có quả địa cầu, để tên có chỗ của cả hai.
   const local = new Set(commit.refs.filter(({ kind }) => kind === 'head' || kind === 'branch').map(({ name }) => name));
   const onRemote = new Set(commit.refs.filter(({ kind }) => kind === 'remote').map(({ name }) => name.slice(name.indexOf('/') + 1)));
   const refs = commit.refs.filter(({ name, kind }) => kind !== 'remote' || !local.has(name.slice(name.indexOf('/') + 1)));
   const first = refs[0];
   const lane = first?.kind === 'tag' ? 'var(--lane-3)' : colour(row?.lane ?? 0);
   const work = commit.hash === WORK;
   return (
      <div
         role="option"
         id={`commit-${commit.hash}`}
         aria-selected={chosen}
         data-commit={commit.hash}
         onClick={() => onChoose(commit.hash)}
         style={{ height: HEIGHT, ['--lane' as string]: lane, containIntrinsicSize: `auto ${HEIGHT}px` }}
         className={cn('relative flex items-center text-[13px] [content-visibility:auto]', !chosen && 'hover:bg-foreground/3')}
      >
         <span className={REFS}>
            {refs.slice(0, 2).map(({ name, kind }) => (
               <span
                  key={`${kind}${name}`}
                  title={name}
                  data-ref={kind}
                  className={cn(
                     'inline-flex h-[22px] items-center gap-1.5 rounded-[7px] border px-2 text-xs [&_svg]:size-3.5 [&_svg]:shrink-0',
                     kind === 'head'
                        ? 'max-w-full shrink-0 border-transparent bg-hot font-medium text-background'
                        : 'min-w-7 border-[color-mix(in_srgb,var(--lane)_45%,transparent)] bg-[color-mix(in_srgb,var(--lane)_16%,transparent)]'
                  )}
               >
                  {kind === 'tag' ? <Tag /> : kind === 'head' ? <Check /> : kind === 'remote' ? <Globe /> : <GitBranch />}
                  <span className="truncate">{name}</span>
                  {local.has(name) && onRemote.has(name) && <Globe data-on-remote />}
               </span>
            ))}
            {refs.length > 2 && (
               <span className="shrink-0 text-2xs text-muted-foreground" title={refs.map(({ name }) => name).join('\n')}>+{refs.length - 2}</span>
            )}
            {!!commit.refs.length && row && <span className="mr-1.5 h-px min-w-2 flex-1 bg-[var(--lane)] opacity-50" />}
         </span>
         {row && <Graph row={row} columns={columns} author={work ? undefined : commit.author || '?'} merge={commit.parents.length > 1} />}
         <span className={cn('min-w-0 flex-1 truncate border-l-2 border-[var(--lane)] pl-2.5', work && 'text-muted-foreground')}>
            {commit.subject}
            {!!unstaged && <span className="ml-1.5 inline-block rounded-full bg-agent-question/14 px-2 text-xs leading-5 text-agent-question">{say({ vi: `${unstaged} chưa stage`, en: `${unstaged} unstaged` })}</span>}
         </span>
         <span className="hidden w-32 shrink-0 truncate px-2 text-xs text-muted-foreground @[640px]:block">{commit.author}</span>
         <span className="hidden w-14 shrink-0 pr-3 text-right text-xs text-muted-foreground @[640px]:block">{commit.at ? shortTimeAgo(commit.at, now) : ''}</span>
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
   const [searching, setSearching] = useState(false);
   const [busy, setBusy] = useState('');
   const [now, setNow] = useState(Date.now());
   const version = useRef<{ most: number; is: string }>(undefined);
   const list = useRef<HTMLDivElement>(null);
   const chosen = tab.commit;
   const choose = useCallback((commit?: string) => patchTab(worktreeId, tab.id, { commit }), [worktreeId, tab.id]);

   // The commits show as soon as they are read: finding the changes looks at every file, which takes long on a slow disk or in WSL.
   // VI: Commit hiện ngay khi đọc xong: tìm thay đổi thì phải xem mọi file, rất lâu trên ổ đĩa chậm hay trong WSL.
   const load = useCallback(async (fresh = false) => {
      const past = once(`history:${tab.id}:${most}`, fresh, () => api.git.history(worktreeId, most, version.current?.most === most ? version.current.is : undefined));
      try {
         await Promise.all([
            past.then((read) => {
               setNow(Date.now());
               if (!read.commits) return;
               version.current = { most, is: read.version };
               setCommits(read.commits);
               setMore(!!read.more);
            }),
            readGit(worktreeId, fresh).then((state) => setStatus((before) => (JSON.stringify(before) === JSON.stringify(state) ? before : state))),
         ]);
         setProblem('');
      } catch (cause) {
         setProblem(reasonOf(cause));
      }
   }, [worktreeId, tab.id, most]);
   useEffect(() => {
      if (!visible) return;
      void load();
      const timer = setInterval(() => unseen(worktreeId) || void load(), 5000);
      return () => clearInterval(timer);
   }, [visible, load]);

   const changes = status ? changesOf(status).size : 0;
   const head = commits?.find(({ refs }) => refs.some(({ kind }) => kind === 'head'))?.hash;
   const unstaged = status?.unstaged.length ?? 0;
   const all = useMemo((): Commit[] => {
      if (!commits || !changes) return commits ?? [];
      const subject = say({ vi: 'Thay đổi chưa commit', en: 'Uncommitted changes' });
      return [{ hash: WORK, parents: head ? [head] : [], author: '', at: 0, refs: [], subject }, ...commits];
   }, [commits, changes, head]);
   const graph = useMemo(() => graphOf(all), [all]);
   // Only as wide as the rows in view need: one busy place far down the history must not squeeze the lanes everywhere.
   // VI: Chỉ rộng vừa đủ cho các hàng đang thấy: một đoạn rối ở xa phía dưới lịch sử không được làm các làn sát lại ở mọi nơi.
   const [view, setView] = useState([0, 40]);
   useEffect(() => {
      const one = list.current!;
      let timer: ReturnType<typeof setTimeout>;
      const see = () => {
         clearTimeout(timer);
         timer = setTimeout(() => setView([Math.floor(one.scrollTop / HEIGHT), Math.ceil((one.scrollTop + one.clientHeight) / HEIGHT)]), 80);
      };
      const watch = new ResizeObserver(see);
      watch.observe(one);
      one.addEventListener('scroll', see, { passive: true });
      return () => (clearTimeout(timer), watch.disconnect(), one.removeEventListener('scroll', see));
   }, []);
   const columns = Math.min(MOST_LANES + 1, graph.slice(view[0], view[1]).reduce((most, { width }) => Math.max(most, width), 1));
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
      await load(true);
      setBusy('');
   };
   const merged = useApp((state) => state.merged.includes(worktreeId) || state.pullRequests[worktreeId]?.pr?.state === 'merged');
   const branch = status ? status.branch || 'HEAD' : worktreeById(worktreeId)?.branch || 'HEAD';
   const chosenAt = shown.findIndex(({ hash }) => hash === chosen);
   const action = 'size-7 [&_svg]:size-[17px]';
   const place = [status?.ahead && `↑${status.ahead}`, status?.behind && `↓${status.behind}`].filter(Boolean).join(' ');
   return (
      <div data-pane={tab.id} data-git className="@container absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <PaneBar named={false} className="min-h-10 flex-nowrap gap-1.5 py-1">
            <GitBranch className="size-3.5 shrink-0" data-tile-icon />
            <button type="button" data-tile-name title={say({ vi: `${branch} · bấm để chuyển nhánh`, en: `${branch} · press to switch branch` })} onClick={() => useApp.setState({ switching: worktreeId })} className="flex min-w-0 items-center gap-0.5 rounded font-medium text-foreground hover:text-hot">
               <span className="min-w-0 truncate">{branch}</span>
               <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            <span className="min-w-0 flex-1 truncate whitespace-nowrap" title={say({ vi: '↑ chưa push, ↓ chưa pull', en: '↑ not pushed, ↓ not pulled' })}>
               {!status ? !problem && say({ vi: 'Đang đọc thay đổi…', en: 'Reading changes…' }) : place || (merged ? say({ vi: 'đã merge', en: 'merged' }) : status.hasUpstream ? say({ vi: 'đã đồng bộ', en: 'up to date' }) : '')}
            </span>
            <IconButton label={say({ vi: 'Tìm commit', en: 'Find a commit' })} active={searching} className={cn(action, '@max-[300px]/tile:hidden')} onClick={() => (setSearching(!searching), setQuery(''))}>
               <Search />
            </IconButton>
            <IconButton label="Fetch" className={cn(action, '@max-[240px]/tile:hidden')} disabled={!!busy} onClick={() => void act('fetch', () => api.git.fetch(worktreeId))}>
               <RefreshCw className={cn(busy === 'fetch' && 'animate-spin')} />
            </IconButton>
            <IconButton label="Pull" className={action} disabled={!!busy || !status?.hasUpstream} onClick={() => void act('pull', () => api.git.pull(worktreeId))}>
               <Download className={cn(busy === 'pull' && 'animate-pulse')} />
            </IconButton>
            <IconButton label={status?.ahead ? `Push ${status.ahead}` : 'Push'} className={cn(action, 'w-auto min-w-7 gap-1 px-1')} disabled={!!busy || !status || (status.hasUpstream && !status.ahead)} onClick={() => void act('push', () => api.git.push(worktreeId))}>
               <Upload className={cn(busy === 'push' && 'animate-pulse')} />
               {!!status?.ahead && <span className="text-[13px] font-medium text-hot">{status.ahead}</span>}
            </IconButton>
            <span className="contents @max-[300px]/tile:hidden">{status?.undo && <UndoButton worktreeId={worktreeId} undo={status.undo} disabled={!!busy} onUndo={() => void act('undo', () => api.git.undo(worktreeId, status.undo!))} />}</span>
            <IconButton
               label={say({ vi: 'Tạo worktree từ commit đang chọn', en: 'New worktree from the chosen commit' })}
               className={cn(action, '@max-[300px]/tile:hidden')}
               disabled={!chosen && !head}
               onClick={() => useApp.setState({ create: { open: true, repoId: worktreeById(worktreeId)?.repoId, baseRef: chosen ?? head } })}
            >
               <GitFork />
            </IconButton>
         </PaneBar>
         {searching && (
            <label className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3.5 text-muted-foreground">
               <Search className="size-3.5 shrink-0" />
               <input
                  autoFocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => event.key === 'Escape' && (setSearching(false), setQuery(''))}
                  aria-label={say({ vi: 'Tìm commit', en: 'Search commits' })}
                  placeholder={say({ vi: 'Tìm commit, người viết, nhánh…', en: 'Search commits, authors, branches…' })}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none"
               />
            </label>
         )}
         {problem && <p role="alert" className="m-0 px-4 py-2 text-[13px] text-destructive">{problem}</p>}
         <div className="flex h-8 shrink-0 items-center border-b border-border text-[13px] text-muted-foreground [&>span+span]:border-l [&>span+span]:border-border [&>span+span]:pl-2.5 [&>span+span]:leading-4" aria-hidden>
            <span className="w-[30%] max-w-60 min-w-19 shrink-0 truncate pl-3.5">{say({ vi: 'Nhánh / Tag', en: 'Branch / Tag' })}</span>
            {!words.length && <span className="shrink-0 overflow-hidden" style={{ width: widthOf(columns) }}>{say({ vi: 'Sơ đồ', en: 'Graph' })}</span>}
            <span className="flex-1 truncate">{say({ vi: 'Nội dung commit', en: 'Commit message' })}</span>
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
            className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
         >
            {/* One band for the chosen commit, so it slides from row to row. VI: Một dải cho commit đang chọn, để nó trượt từ hàng này sang hàng kia. */}
            {chosenAt >= 0 && <div aria-hidden className="spring pointer-events-none absolute inset-x-0 top-0 border-y border-hot bg-hot/15 transition-transform duration-380" style={{ height: HEIGHT, transform: `translateY(${chosenAt * HEIGHT}px)` }} />}
            {shown.map((commit, index) => (
               <Row key={commit.hash} commit={commit} row={words.length ? undefined : graph[index]} columns={columns} chosen={commit.hash === chosen} now={now} unstaged={commit.hash === WORK ? unstaged : undefined} onChoose={onChoose} />
            ))}
            {!commits && !problem && <p role="status" className="px-4 text-[13px] text-muted-foreground">{say({ vi: 'Đang đọc các commit…', en: 'Reading the commits…' })}</p>}
            {commits && !shown.length && (
               <p className="px-4 text-[13px] text-muted-foreground">{words.length ? say({ vi: 'Không có commit nào khớp.', en: 'No commit matches.' }) : say({ vi: 'Chưa có commit nào.', en: 'No commits yet.' })}</p>
            )}
            {more && (
               <button type="button" className="m-3 inline-flex h-7 items-center rounded-md border border-border px-2 text-xs font-medium hover:bg-foreground/8" onClick={() => setMost(most + PAGE)}>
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
            <h3 className="m-0 min-w-0 flex-1 text-[13px] font-semibold break-words select-text">{subject || '…'}</h3>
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
               {body && <p className="m-0 max-h-32 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground select-text">{body}</p>}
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
                        className="flex h-6 w-full items-center gap-2 rounded px-1 text-left text-[13px] hover:bg-foreground/6 focus-visible:bg-foreground/6 focus-visible:outline-none"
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
