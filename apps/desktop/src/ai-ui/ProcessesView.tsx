// The Processes tab (DTD-2021): what the agents and terminals are running, by CPU, memory or tokens, as a list or a tree, and
// stopping one. Read only while the tab is in view.
// VI: Tab Processes (DTD-2021): agent và terminal đang chạy những gì, theo CPU, bộ nhớ hay token, dạng danh sách hoặc cây, và
// VI: dừng một tiến trình. Chỉ đọc khi tab đang hiện.
import { Activity, AppWindow, ChevronDown, Server, SquareTerminal } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ProcessList, ProcessRow, Tab } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { MAC } from './keys';
import { glide } from './motion';
import { activateTab, selectWorktree, showProblem, useApp, useSay } from './store';
import { PaneBar } from './Tile';
import { AgentLogo, Button, cn, Dialog } from './ui';

const EVERY = MAC ? 2_000 : 5_000;
const HEIGHT = 33;
type Sort = 'cpu' | 'memory' | 'tokens';
type Line = ProcessRow & { depth: number };

const sizeOf = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);
const countOf = (tokens?: number) => (!tokens ? '–' : tokens < 1000 ? String(tokens) : tokens < 1e6 ? `${(tokens / 1000).toFixed(1)}k` : `${(tokens / 1e6).toFixed(1)}M`);

// The rows in the order asked for; as a tree, children follow their parent. VI: Các dòng theo thứ tự được chọn; dạng cây thì con đi sau cha.
export function linesOf(rows: ProcessRow[], sort: Sort, tree: boolean): Line[] {
   const sorted = [...rows].sort((a, b) => (b[sort] ?? 0) - (a[sort] ?? 0) || a.pid - b.pid);
   if (!tree) return sorted.map((row) => ({ ...row, depth: 0 }));
   const known = new Set(rows.map(({ pid }) => pid));
   const under = (parent: number | undefined, depth: number): Line[] =>
      sorted
         .filter(({ pid, ppid }) => (parent === undefined ? !known.has(ppid) || ppid === pid : ppid === parent && pid !== parent))
         .flatMap((row) => [{ ...row, depth }, ...under(row.pid, depth + 1)]);
   return under(undefined, 0);
}

export function ProcessesView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const [list, setList] = useState<ProcessList>();
   const [problem, setProblem] = useState('');
   const [sort, setSort] = useState<Sort>('cpu');
   const [tree, setTree] = useState(false);
   const [picked, setPicked] = useState<number>();
   const [ending, setEnding] = useState<{ row: ProcessRow; how: 'quit' | 'force' }>();
   const shown = useApp((state) => state.shown !== false);
   const load = useCallback(
      () => api.processes.list().then((list) => (setList(list), setProblem('')), (cause) => setProblem(reasonOf(cause))),
      []
   );
   useEffect(() => {
      if (!visible || !shown) return;
      let timer: ReturnType<typeof setTimeout>;
      let over = false;
      // The next read waits for this one, so a slow computer never queues them. VI: Lần đọc sau chờ lần này xong, nên máy chậm không bị dồn.
      const next = () => void load().then(() => over || (timer = setTimeout(next, EVERY)));
      next();
      return () => {
         over = true;
         clearTimeout(timer);
      };
   }, [visible, shown, load]);

   const rows = useMemo(() => linesOf(list?.rows ?? [], sort, tree), [list, sort, tree]);
   const chosen = rows.find(({ pid }) => pid === picked);
   const total = (key: Sort) => rows.reduce((sum, row) => sum + (row[key] ?? 0), 0);
   const [cpu, memory, tokens] = [total('cpu'), total('memory'), total('tokens')];
   const most = { cpu: Math.max(100, ...rows.map((row) => row.cpu)), memory: Math.max(1, ...rows.map((row) => row.memory)) };

   const body = useRef<HTMLDivElement>(null);
   const places = useRef(new Map<string, { x: number; y: number }>());
   const order = rows.map(({ pid }) => pid).join();
   useLayoutEffect(() => {
      if (visible && body.current) places.current = glide(body.current, places.current);
   }, [order, visible]);

   const end = (row: ProcessRow, how: 'stop' | 'quit' | 'force') => {
      setEnding(undefined);
      // Ctrl+C goes through the terminal itself where Windows has no signal for it. VI: Ctrl+C đi qua chính terminal ở nơi Windows không có tín hiệu cho nó.
      const typed = how === 'stop' && !MAC && row.ptyId;
      const done = typed ? Promise.resolve(api.pty.write(row.ptyId!, '\x03')) : api.processes.end(row.pid, row.startedAt, how);
      void done.then(() => load(), showProblem);
   };
   const tabOf = (row: ProcessRow) => {
      const { tabsByWorktree, ptyIdByTabId } = useApp.getState();
      return tabsByWorktree[row.worktreeId ?? '']?.find((one) => (row.chatId ? one.chatId === row.chatId : row.ptyId && ptyIdByTabId[one.id] === row.ptyId));
   };
   const owner = chosen && tabOf(chosen);
   const parent = chosen && list?.rows.find(({ pid }) => pid === chosen.ppid);
   const grid = 'grid grid-cols-[18px_minmax(0,1fr)_72px_72px_64px] items-center gap-2 px-3.5';
   const column = (key: Sort, label: string) => (
      <button type="button" aria-pressed={sort === key} onClick={() => setSort(key)} className={cn('flex items-center justify-end gap-0.5 hover:text-foreground', sort === key && 'font-semibold text-foreground')}>
         {label}
         {sort === key && <ChevronDown className="size-3" />}
      </button>
   );
   return (
      <div data-pane={tab.id} data-processes className="absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <PaneBar named={false}>
            <Activity className="size-[17px] shrink-0 text-hot" />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 text-[13px] whitespace-nowrap" data-totals>
               <span>CPU <b className="font-mono font-medium text-foreground">{Math.round(cpu)}%</b></span>
               <span className="flex items-center gap-1.5">
                  {say({ vi: 'Bộ nhớ', en: 'Memory' })} <b className="font-mono font-medium text-foreground">{sizeOf(memory)}</b>
                  <span aria-hidden className="h-[7px] w-9 @max-lg:hidden overflow-hidden rounded bg-foreground/12">
                     <span className="block h-full bg-hot transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${Math.min(100, (memory / (list?.totalMemory ?? Infinity)) * 100)}%` }} />
                  </span>
               </span>
               <span>Tokens <b className="font-mono font-medium text-foreground">{countOf(tokens)}</b></span>
            </span>
            <span className="inline-flex shrink-0 overflow-hidden rounded-md border border-border">
               {(['List', 'Tree'] as const).map((name) => (
                  <button key={name} type="button" aria-pressed={tree === (name === 'Tree')} onClick={() => setTree(name === 'Tree')} className={cn('h-6 px-2.5', tree === (name === 'Tree') ? 'bg-foreground/12 text-foreground' : 'hover:bg-foreground/6')}>
                     {name}
                  </button>
               ))}
            </span>
         </PaneBar>
         {problem && <p role="alert" className="m-0 border-b border-border px-4 py-2 text-[12.5px] text-destructive">{problem}</p>}
         <div className={cn(grid, 'h-8 shrink-0 border-b border-border text-xs text-muted-foreground')}>
            <span />
            <span>{say({ vi: 'Tên', en: 'Name' })}</span>
            {column('cpu', '% CPU')}
            {column('memory', say({ vi: 'Bộ nhớ', en: 'Memory' }))}
            {column('tokens', 'Tokens')}
         </div>
         <div
            ref={body}
            role="listbox"
            tabIndex={0}
            aria-label={say({ vi: 'Các tiến trình', en: 'Processes' })}
            aria-activedescendant={chosen && `process-${chosen.pid}`}
            className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
            onKeyDown={(event) => {
               const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
               if (by && rows.length) {
                  const next = rows[Math.max(0, Math.min(rows.length - 1, rows.findIndex(({ pid }) => pid === picked) + by))]!;
                  setPicked(next.pid);
                  body.current!.querySelector(`#process-${next.pid}`)?.scrollIntoView({ block: 'nearest' });
               } else if ((event.key === 'Backspace' || event.key === 'Delete') && chosen && !chosen.own) {
                  setEnding({ row: chosen, how: event.metaKey || event.ctrlKey ? 'force' : 'quit' });
               } else return;
               event.preventDefault();
            }}
         >
            {rows.map((row) => {
               const label = tabOf(row);
               return (
                  <div
                     key={row.pid}
                     id={`process-${row.pid}`}
                     role="option"
                     aria-selected={row.pid === picked}
                     data-flip={row.pid}
                     data-process={row.name}
                     onClick={() => setPicked(row.pid)}
                     style={{ height: HEIGHT }}
                     className={cn(grid, 'border-b border-transparent text-[13.5px]', row.pid === picked ? 'border-hot/50 bg-hot/15 shadow-[inset_3px_0_var(--hot)]' : 'bg-background hover:bg-foreground/4')}
                  >
                     {row.agent && row.tokens !== undefined ? <AgentLogo agent={row.agent} /> : row.own ? row.name === 'Flowie' ? <AppWindow className="size-[15px] text-muted-foreground" /> : <Server className="size-[15px] text-muted-foreground" /> : <SquareTerminal className="size-[15px] text-muted-foreground" />}
                     <span className="min-w-0 truncate" title={row.command} style={{ paddingLeft: row.depth * 14 }}>
                        {row.name} <span className="font-mono text-xs text-muted-foreground">{label ? (label.customLabel ?? label.label) : row.detail}</span>
                     </span>
                     <Bar of={row.cpu / most.cpu}>{row.cpu.toFixed(1)}</Bar>
                     <Bar of={row.memory / most.memory}>{sizeOf(row.memory)}</Bar>
                     <span className="text-right font-mono text-xs text-muted-foreground tabular-nums">{countOf(row.tokens)}</span>
                  </div>
               );
            })}
            {list && !rows.some(({ own }) => !own) && (
               <p className="px-4 text-[13px] text-muted-foreground">{say({ vi: 'Chưa có agent hay terminal nào chạy chương trình.', en: 'No agent or terminal is running a program.' })}</p>
            )}
         </div>
         {chosen && (
            <section data-process-details aria-label={say({ vi: 'Chi tiết tiến trình', en: 'Process details' })} className="flex shrink-0 flex-col gap-1.5 border-t border-border px-3.5 py-2.5 text-[13px]">
               <div className="flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-foreground/6">
                     {chosen.agent ? <AgentLogo agent={chosen.agent} className="size-5" /> : <SquareTerminal className="size-5 text-muted-foreground" />}
                  </span>
                  <div className="min-w-0 flex-1">
                     <div className="truncate">
                        <b className="font-semibold">{chosen.name}</b>{' '}
                        <span className="font-mono text-xs text-muted-foreground">PID {chosen.pid}{parent ? ` · parent ${parent.pid} (${parent.name})` : ''}</span>
                     </div>
                     <div className="truncate font-mono text-xs text-muted-foreground select-text" title={chosen.command}>{chosen.command}</div>
                  </div>
               </div>
               <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-muted-foreground">
                  {owner && (
                     <button type="button" className="mr-auto hover:text-foreground" onClick={() => (selectWorktree(owner.worktreeId), activateTab(owner.worktreeId, owner.groupId, owner.id))}>
                        {say({ vi: 'Tới tab', en: 'Go to tab' })}
                     </button>
                  )}
                  {chosen.own ? (
                     <span>{say({ vi: 'Tiến trình của Flowie', en: 'Part of Flowie' })}</span>
                  ) : (
                     <>
                        <button type="button" disabled={!MAC && !chosen.ptyId && navigator.userAgent.includes('Windows')} className="hover:text-foreground disabled:opacity-45" onClick={() => end(chosen, 'stop')}>Stop</button>
                        <button type="button" className="hover:text-foreground" onClick={() => setEnding({ row: chosen, how: 'quit' })}>Quit… <kbd className="font-mono text-2xs">⌫</kbd></button>
                        <button type="button" className="hover:text-destructive" onClick={() => setEnding({ row: chosen, how: 'force' })}>Force Quit… <kbd className="font-mono text-2xs">{MAC ? '⌘⌫' : 'Ctrl ⌫'}</kbd></button>
                     </>
                  )}
               </div>
            </section>
         )}
         <Dialog open={!!ending} onClose={() => setEnding(undefined)} width="w-[440px]">
            {ending && (
               <>
                  <h2 className="m-0 text-lg font-semibold">{ending.how === 'force' ? `Force Quit ${ending.row.name}?` : `Quit ${ending.row.name}?`}</h2>
                  <p className="m-0 text-muted-foreground">
                     {ending.how === 'force'
                        ? say({ vi: 'Tiến trình này và mọi thứ nó đã mở dừng ngay. Việc chưa lưu sẽ mất.', en: 'It and everything it started end at once. Work it has not saved is lost.' })
                        : say({ vi: 'Tiến trình được yêu cầu kết thúc và tự dọn dẹp.', en: 'It is asked to end and can clean up first.' })}
                  </p>
                  <p className="m-0 font-mono text-xs break-all text-muted-foreground">PID {ending.row.pid} · {ending.row.command.slice(0, 300)}</p>
                  <div className="flex justify-end gap-2">
                     <Button onClick={() => setEnding(undefined)}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
                     <Button primary className={cn(ending.how === 'force' && 'bg-destructive text-white hover:bg-destructive/90')} onClick={() => end(ending.row, ending.how)}>
                        {ending.how === 'force' ? 'Force Quit' : 'Quit'}
                     </Button>
                  </div>
               </>
            )}
         </Dialog>
      </div>
   );
}

// A number over a bar of its share. VI: Con số nằm trên thanh thể hiện tỷ lệ của nó.
const Bar = ({ of, children }: { of: number; children: string }) => (
   <span className="relative text-right font-mono text-xs leading-[26px] tabular-nums">
      <span aria-hidden className="absolute inset-y-0 right-0 rounded bg-hot/17 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${Math.min(100, of * 100)}%` }} />
      <span className="relative pr-1">{children}</span>
   </span>
);
