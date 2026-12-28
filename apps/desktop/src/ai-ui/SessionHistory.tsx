// The right sidebar's Agents panel, after Orca's Agent Session History (AiVaultPanel): every Claude Code
// and Codex session on this computer (session-history.ts), for this worktree, this project or all, with
// a search. A session opens to Resume in New Chat, Resume in Worktree, Hand off to agent and View Log,
// its first prompt and its latest turns. Resuming needs the session's own folder for Claude Code, which
// keeps sessions per folder, so a Claude session outside Flowie's worktrees can only be handed off.
// VI: Panel Agents của cột phải, theo Agent Session History (AiVaultPanel) của Orca: mọi phiên Claude Code và Codex trên
// VI: máy (session-history.ts), cho worktree này, project này hoặc tất cả, kèm ô tìm. Mở một phiên ra có Resume in New Chat,
// VI: Resume in Worktree, Hand off to agent và View Log, prompt đầu và các lượt gần nhất. Claude Code giữ phiên theo thư
// VI: mục nên cần đúng thư mục để resume; phiên Claude ngoài các worktree của Flowie chỉ hand off được.
import {
   Check,
   ChevronDown,
   ChevronUp,
   Copy,
   FileText,
   Forward,
   MessageSquarePlus,
   Monitor,
   Play,
   RefreshCw,
   Search,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isCustom } from '../ai/custom-agent';
import type { HistoryEntry as Session } from '../ai/old-bots';
import { DESK, type AgentId, type Worktree } from '../ai/types';
import { api } from './api';
import { AGENT_NAMES, isOff, newChatTab, newTab, selectWorktree, showProblem, useApp, useSay } from './store';
import { showWorkerChat } from './workers';
import { AgentLogo, cn, IconButton, MenuItem, Popover, shortTimeAgo } from './ui';

type Scope = 'workspace' | 'project' | 'all';

const same = (a?: string, b?: string) =>
   !!a && !!b && a.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === b.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

export function SessionHistory({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const [sessions, setSessions] = useState<Session[]>();
   const [refreshedAt, setRefreshedAt] = useState<number>();
   const [busy, setBusy] = useState(false);
   const [picked, setScope] = useState<Scope>('workspace');
   const [query, setQuery] = useState('');
   const [order, setOrder] = useState<'updated' | 'started'>('updated');
   const [open, setOpen] = useState<string>();
   const [closed, setClosed] = useState<Set<string>>(new Set());
   const refresh = () => {
      setBusy(true);
      void api.history
         .list()
         .then((all) => {
            setSessions(all);
            setRefreshedAt(Date.now());
         }, showProblem)
         .finally(() => setBusy(false));
   };
   useEffect(refresh, []);

   // Each session's worktree and project, by its folder. VI: Worktree và project của mỗi phiên, theo thư mục của nó.
   const worktrees = listings.flatMap(({ repo, worktrees: list }) => list.map((worktree) => ({ repo, worktree })));
   const here = worktrees.find(({ worktree }) => worktree.id === worktreeId);
   // The shared desk is no worktree, so there it is all of them. VI: Bàn chung không phải worktree, nên ở đó là tất cả.
   const scope = worktreeId === DESK ? 'all' : picked;
   const placeOf = (session: Session) => worktrees.find(({ worktree }) => same(worktree.path, session.cwd));
   const shown = useMemo(() => {
      const words = query.trim().toLowerCase();
      return (sessions ?? [])
         .filter((session) => {
            const place = placeOf(session);
            if (scope === 'workspace' && !same(here?.worktree.path, session.cwd)) return false;
            if (scope === 'project' && place?.repo.id !== here?.repo.id) return false;
            return !words || session.search.includes(words);
         })
         .sort((a, b) => (order === 'updated' ? b.updatedAt - a.updatedAt : b.startedAt - a.startedAt));
   }, [sessions, scope, query, order, worktreeId, listings]);
   const groups = useMemo(() => {
      const byName = new Map<string, Session[]>();
      for (const session of shown) {
         const name = placeOf(session)?.repo.displayName ?? (session.cwd?.split(/[\\/]/).filter(Boolean).at(-1) || '~');
         byName.set(name, [...(byName.get(name) ?? []), session]);
      }
      return [...byName.entries()];
   }, [shown]);

   return (
      <div className="flex min-h-0 flex-1 flex-col text-[13px]" data-session-history>
         <div className="flex items-start gap-2 px-3 pt-2.5">
            <div className="flex min-w-0 flex-1 flex-col">
               <b className="text-[13px]">Agent Session History</b>
               <span className="text-[12px] text-muted-foreground">{say({ vi: 'Lịch sử đã lập chỉ mục', en: 'Indexed history' })}</span>
            </div>
            <span className="inline-flex h-6 items-center gap-1 text-[12px] text-muted-foreground">
               <Monitor className="size-3.5" />
               {say({ vi: 'Máy này', en: 'This computer' })}
            </span>
            <IconButton label={say({ vi: 'Làm mới lịch sử', en: 'Refresh Session History' })} className="size-6" onClick={refresh}>
               <RefreshCw className={cn(busy && 'animate-spin')} />
            </IconButton>
         </div>
         {worktreeId !== DESK && <div className="mx-3 mt-2 grid grid-cols-3 rounded-lg border border-border p-0.5">
            {(
               [
                  ['workspace', 'Workspace'],
                  ['project', 'Project'],
                  ['all', say({ vi: 'Tất cả', en: 'All' })],
               ] as const
            ).map(([value, label]) => (
               <button
                  key={value}
                  type="button"
                  onClick={() => setScope(value)}
                  className={cn('h-7 rounded-md text-[13px]', scope === value ? 'bg-foreground/8 font-medium' : 'text-muted-foreground hover:bg-foreground/4')}
               >
                  {label}
               </button>
            ))}
         </div>}
         <label className="mx-3 mt-2 flex h-8 items-center gap-2 rounded-lg border border-border px-2.5">
            <Search className="size-3.5 text-muted-foreground" />
            <input
               value={query}
               onChange={(event) => setQuery(event.target.value)}
               placeholder={say({ vi: 'Tìm phiên', en: 'Search sessions' })}
               className="min-w-0 flex-1 bg-transparent outline-none"
            />
         </label>
         <div className="mt-2 flex items-center gap-1.5 border-y border-border px-3 py-1.5 text-[12px] text-muted-foreground">
            {busy ? <RefreshCw className="size-3 animate-spin" /> : <Check className="size-3" />}
            <span className="flex-1">{busy ? say({ vi: 'Đang đọc lịch sử…', en: 'Reading history…' }) : say({ vi: 'Đã làm mới lịch sử', en: 'History refreshed' })}</span>
            <span>{refreshedAt ? shortTimeAgo(refreshedAt) : ''}</span>
         </div>
         <div className="flex items-center px-3 py-1.5">
            <b className="flex-1 text-[13px]">
               {shown.length} {say({ vi: 'phiên', en: shown.length === 1 ? 'session' : 'sessions' })}
            </b>
            <button
               type="button"
               onClick={() => setOrder(order === 'updated' ? 'started' : 'updated')}
               className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground"
            >
               {order === 'updated' ? say({ vi: 'Cập nhật gần nhất', en: 'Last updated' }) : say({ vi: 'Bắt đầu gần nhất', en: 'Last started' })}
               <ChevronDown className="size-3" />
            </button>
         </div>
         <div className="min-h-0 flex-1 overflow-auto border-t border-border">
            {sessions && !shown.length && (
               <p className="m-3 text-xs text-muted-foreground">
                  {scope === 'workspace'
                     ? say({ vi: 'Worktree này chưa có phiên nào. Xem Project hoặc Tất cả.', en: 'No sessions in this worktree yet. Try Project or All.' })
                     : say({ vi: 'Không có phiên nào khớp.', en: 'No sessions match.' })}
               </p>
            )}
            {groups.map(([name, list]) => (
               <div key={name} data-history-group={name}>
                  <button
                     type="button"
                     onClick={() => setClosed((before) => new Set(before.has(name) ? [...before].filter((one) => one !== name) : [...before, name]))}
                     className="flex w-full items-center gap-2 border-b border-border bg-foreground/3 px-3 py-1.5 text-left"
                  >
                     <b className="flex-1 truncate">{name}</b>
                     <span className="rounded-full border border-border px-1.5 text-2xs">{list.length}</span>
                     {closed.has(name) ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
                  </button>
                  {!closed.has(name) &&
                     list.map((session) => (
                        <SessionRow
                           key={session.key}
                           session={session}
                           place={placeOf(session)?.worktree}
                           fallback={here?.worktree}
                           showBranch={scope !== 'workspace'}
                           open={open === session.key}
                           onToggle={() => setOpen(open === session.key ? undefined : session.key)}
                        />
                     ))}
               </div>
            ))}
         </div>
      </div>
   );
}

function SessionRow({
   session,
   place,
   fallback,
   showBranch,
   open,
   onToggle,
}: {
   session: Session;
   place?: Worktree;
   fallback?: Worktree;
   showBranch: boolean;
   open: boolean;
   onToggle: () => void;
}) {
   const say = useSay();
   const agents = useApp((state) => state.agents);
   const settings = useApp((state) => state.settings);
   const [handing, setHanding] = useState(false);
   const [copied, setCopied] = useState(false);
   const name = AGENT_NAMES[session.agent];
   // Claude Code resumes only in the session's own folder; Codex can go on anywhere.
   // VI: Claude Code chỉ resume được trong đúng thư mục của phiên; Codex tiếp tục được ở bất cứ đâu.
   const resumeIn = session.agent === 'claude' ? place : (place ?? fallback);
   const handTo = place ?? fallback;
   const noFolder = say({
      vi: 'Phiên này nằm ngoài các worktree của Flowie. Thêm project của nó để resume, hoặc dùng Hand off.',
      en: 'This session is outside Flowie’s worktrees. Add its project to resume it, or hand it off.',
   });
   const toChat = (to?: AgentId) => {
      const target = to ?? session.agent;
      const worktree = to ? handTo : resumeIn;
      if (!worktree) return;
      const chatId = crypto.randomUUID();
      void api.history.adopt(session.key, chatId, worktree.id, target).then(() => {
         selectWorktree(worktree.id);
         newChatTab(worktree.id, { agent: target, chatId, label: session.title.slice(0, 40) });
      }, showProblem);
   };
   // A chat Flowie kept itself: that very chat opens, where it is open already or on the shared desk.
   // VI: Chat do chính Flowie giữ: mở lại đúng chat đó, ở nơi nó đang mở sẵn hoặc ở Bàn chung.
   const openIt = (chatId: string) => {
      const tab = Object.values(useApp.getState().tabsByWorktree).flat().find((one) => one.chatId === chatId);
      void showWorkerChat({ worktreeId: tab?.worktreeId ?? DESK, chatId, agent: session.agent, name: session.title }).catch(showProblem);
   };
   const inTerminal = () => {
      if (!resumeIn) return;
      selectWorktree(resumeIn.id);
      const command = session.agent === 'codex' ? `codex resume ${session.sessionId}` : `claude --resume ${session.sessionId}`;
      void newTab(resumeIn.id, { agent: session.agent, command }).catch(showProblem);
   };
   return (
      <div className="border-b border-border" data-history-session={session.sessionId}>
         <button type="button" onClick={onToggle} className="flex w-full flex-col gap-1 px-3 py-2.5 text-left hover:bg-foreground/3">
            <span className="flex w-full items-center gap-1.5">
               <b className="min-w-0 flex-1 truncate">{session.title}</b>
               {open ? <ChevronUp className="size-3.5 shrink-0" /> : <ChevronDown className="size-3.5 shrink-0" />}
            </span>
            {!open && session.lastText && (
               <span className="line-clamp-2 text-xs text-muted-foreground">
                  <b className="font-medium text-foreground/80">Agent</b>: {session.lastText}
               </span>
            )}
            <span className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
               <AgentLogo agent={session.agent} className="size-3.5" />
               {name}
               {!!session.messages && <span>{session.messages} msgs</span>}
               {!!session.subagents && <span>· {session.subagents} subagents</span>}
               <span>· {shortTimeAgo(session.updatedAt)}</span>
               {session.model && <span>· {session.model}</span>}
            </span>
            {showBranch && session.branch && session.branch !== 'HEAD' && (
               <span className="max-w-full truncate rounded-full border border-border px-2 text-2xs">{session.branch}</span>
            )}
         </button>
         {open && (
            <div className="mx-3 mb-3 flex flex-col gap-3 rounded-xl border border-border p-2.5" data-history-detail>
               {session.chatId ? (
                  <button
                     type="button"
                     onClick={() => openIt(session.chatId!)}
                     className="inline-flex h-8 items-center gap-1.5 self-start rounded-lg bg-foreground px-2.5 text-[13px] font-medium text-background"
                  >
                     <MessageSquarePlus className="size-3.5" />
                     {say({ vi: 'Mở chat', en: 'Open chat' })}
                  </button>
               ) : <div className="flex flex-wrap gap-1.5">
                  <button
                     type="button"
                     disabled={!resumeIn}
                     title={resumeIn ? undefined : noFolder}
                     onClick={() => toChat()}
                     className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-2.5 text-[13px] font-medium text-background disabled:opacity-40"
                  >
                     <MessageSquarePlus className="size-3.5" />
                     Resume in New Chat
                  </button>
                  <button
                     type="button"
                     disabled={!resumeIn}
                     title={resumeIn ? undefined : noFolder}
                     onClick={inTerminal}
                     className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[13px] hover:bg-foreground/4 disabled:opacity-40"
                  >
                     <Play className="size-3.5" />
                     Resume in Worktree
                  </button>
                  <span className="relative">
                     <button
                        type="button"
                        disabled={!handTo}
                        onClick={() => setHanding(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[13px] hover:bg-foreground/4 disabled:opacity-40"
                     >
                        <Forward className="size-3.5" />
                        Hand off to agent
                     </button>
                     <Popover open={handing} onClose={() => setHanding(false)} className="top-9 left-0 w-52">
                        {(['claude', 'codex', 'antigravity', ...agents.map(({ id }) => id).filter(isCustom)] as AgentId[])
                           .filter((one) => one !== session.agent && !isOff({ settings }, one) && agents.find(({ id }) => id === one)?.installed !== false)
                           .map((one) => (
                              <MenuItem key={one} onClick={() => (setHanding(false), toChat(one))}>
                                 <AgentLogo agent={one} />
                                 {AGENT_NAMES[one]}
                              </MenuItem>
                           ))}
                     </Popover>
                  </span>
                  <button
                     type="button"
                     onClick={() => api.history.openLog(session.key).catch(showProblem)}
                     className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] hover:bg-foreground/4"
                  >
                     <FileText className="size-3.5" />
                     View Log
                  </button>
               </div>}
               {session.firstPrompt && (
                  <section className="flex flex-col gap-1.5">
                     <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">First prompt</span>
                     <div className="rounded-lg bg-foreground/4 p-2.5">
                        <div className="mb-1 flex items-center text-2xs text-muted-foreground">
                           <span className="flex-1 uppercase">{say({ vi: 'Bạn', en: 'You' })}</span>
                           <button
                              type="button"
                              onClick={() => {
                                 void navigator.clipboard.writeText(session.firstPrompt);
                                 setCopied(true);
                                 setTimeout(() => setCopied(false), 1500);
                              }}
                              className="inline-flex items-center gap-1 hover:text-foreground"
                           >
                              <Copy className="size-3" />
                              {copied ? say({ vi: 'Đã chép', en: 'Copied' }) : 'Copy'}
                           </button>
                        </div>
                        <p className="m-0 line-clamp-6 whitespace-pre-wrap">{session.firstPrompt}</p>
                     </div>
                  </section>
               )}
               {!!session.latest.length && (
                  <section className="flex flex-col gap-1.5">
                     <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">Latest turns</span>
                     {[...session.latest].reverse().map((turn, index) => (
                        <div key={index} className="rounded-lg border border-border p-2.5">
                           <div className="mb-1 text-2xs text-muted-foreground uppercase">Agent</div>
                           <p className="m-0 line-clamp-4 whitespace-pre-wrap">{turn}</p>
                        </div>
                     ))}
                  </section>
               )}
               <section className="flex flex-col gap-0.5">
                  <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">Worktree</span>
                  {place ? (
                     <>
                        <b>{place.branch || place.name}</b>
                        <span className="truncate font-mono text-2xs text-muted-foreground">{place.path}</span>
                     </>
                  ) : (
                     <span className="truncate font-mono text-2xs text-muted-foreground">{session.cwd ?? '—'}</span>
                  )}
               </section>
            </div>
         )}
      </div>
   );
}
