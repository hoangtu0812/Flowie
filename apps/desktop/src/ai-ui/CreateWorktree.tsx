// Orca's "Create worktree" dialog: Project and Run on, Create From (Smart, Branch, Name), an optional
// agent, Advanced (base, branch, parent), Create more, and Ctrl+Enter. Smart takes a sentence: it names
// the worktree and becomes the agent's first request.
// VI: Hộp thoại "Create worktree" của Orca: Project và Run on, Create From (Smart, Branch, Name), agent không
// VI: bắt buộc, Advanced (nhánh gốc, nhánh, worktree cha), Create more, và Ctrl+Enter. Smart nhận một câu:
// VI: câu đó đặt tên worktree và thành yêu cầu đầu tiên của agent.
import { ChevronDown, GitBranch, Monitor, Search, Sparkles, Type, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AgentId } from '../ai/types';
import { api, RequestFailed } from './api';
import {
   allWorktrees,
   AGENT_NAMES,
   openAgent,
   useUsableAgents,
   preferredAgent,
   newTab,
   refresh,
   selectWorktree,
   useApp,
   useSay,
} from './store';
import { AgentLogo, Button, cn, Dialog, IconButton } from './ui';

type From = 'smart' | 'branch' | 'name';

export function CreateWorktree() {
   const say = useSay();
   const create = useApp((state) => state.create);
   const listings = useApp((state) => state.listings);
   const agents = useUsableAgents();
   const gitRepos = listings.filter(({ repo }) => repo.kind === 'git').map(({ repo }) => repo);
   const [repoId, setRepoId] = useState('');
   const [from, setFrom] = useState<From>('smart');
   const [text, setText] = useState('');
   const box = useRef<HTMLInputElement>(null);
   const [agent, setAgent] = useState<AgentId | ''>('claude');
   const [advanced, setAdvanced] = useState(false);
   const [base, setBase] = useState('');
   const [basePlaceholder, setBasePlaceholder] = useState('');
   const [more, setMore] = useState(false);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');

   // Before the dialog is painted: a later reset would drop the letters typed right after Ctrl+N.
   // VI: Trước khi hộp thoại được vẽ: đặt lại muộn hơn sẽ bỏ mất chữ gõ ngay sau Ctrl+N.
   useLayoutEffect(() => {
      if (!create.open) return;
      setRepoId(create.repoId ?? gitRepos[0]?.id ?? '');
      setText('');
      setBase(create.baseRef ?? '');
      if (create.baseRef) setAdvanced(true);
      setProblem('');
      setAgent(preferredAgent() ?? '');
   }, [create.open]);

   useEffect(() => {
      if (!repoId) return;
      void api.worktrees.baseRef(repoId).then(
         ({ default: ref }) => setBasePlaceholder(ref),
         () => {}
      );
   }, [repoId]);

   const close = () => useApp.setState({ create: { open: false } });
   const submit = async () => {
      if (!repoId || busy) return;
      setBusy(true);
      setProblem('');
      try {
         const sentence = from === 'smart' ? text.trim() : '';
         const worktree = await api.worktrees.create({
            repoId,
            name:
               from === 'name'
                  ? text
                  : sentence
                    ? sentence.split(/\s+/).slice(0, 5).join('-')
                    : undefined,
            branch: from === 'branch' ? text : undefined,
            branchMode: from === 'branch' ? 'existing' : 'new',
            baseRef: base || undefined,
            agent: agent || null,
            prompt: sentence || undefined,
            parentWorktreeId: create.parentWorktreeId,
         });
         await refresh();
         selectWorktree(worktree.id);
         // One whose project has a command to run first opens when that is done (Prepare.tsx). VI: Dự án có lệnh phải chạy trước thì agent mở khi lệnh xong (Prepare.tsx).
         if (!agent) await newTab(worktree.id, { prompt: sentence || undefined });
         else if (!worktree.prepared?.then) await openAgent(worktree.id, { agent, prompt: sentence || undefined });
         if (more) {
            setText('');
            if (box.current) box.current.value = '';
         } else close();
      } catch (cause) {
         const failure = cause instanceof RequestFailed ? cause.failure : { detail: String(cause) };
         setProblem(
            (failure.vi && say({ vi: failure.vi, en: failure.en ?? '' })) || failure.detail || ''
         );
      } finally {
         setBusy(false);
      }
   };
   const parent = allWorktrees().find(({ id }) => id === create.parentWorktreeId);
   const field =
      'flex h-10 w-full items-center gap-2 rounded-[9px] border border-border bg-foreground/3 px-3';

   return (
      <Dialog open={create.open} onClose={close}>
         <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
               event.preventDefault();
               void submit();
            }}
            onKeyDown={(event) => {
               if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void submit();
               }
            }}
         >
            <div className="flex items-center">
               <h2 className="m-0 flex-1 text-[19px] font-semibold">
                  {parent
                     ? say({
                          vi: `Worktree con của ${parent.name}`,
                          en: `Child worktree of ${parent.name}`,
                       })
                     : 'Create worktree'}
               </h2>
               <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={close}>
                  <X />
               </IconButton>
            </div>
            <div className="grid grid-cols-2 gap-3">
               <label className="flex flex-col gap-1.5">
                  Project
                  <select
                     className={cn(field, 'appearance-none')}
                     value={repoId}
                     onChange={(event) => setRepoId(event.target.value)}
                  >
                     {gitRepos.map((repo) => (
                        <option key={repo.id} value={repo.id}>
                           {repo.displayName}
                        </option>
                     ))}
                  </select>
               </label>
               <div className="flex flex-col gap-1.5">
                  Run on
                  <div className={field}>
                     <Monitor className="size-[15px]" />
                     {say({ vi: 'Máy này', en: 'This computer' })}
                  </div>
               </div>
            </div>
            <div className="flex flex-col gap-2">
               <div>
                  Create From <span className="text-muted-foreground">[Optional]</span>
               </div>
               <div className="flex gap-5 border-b border-border">
                  {(
                     [
                        ['smart', <Sparkles key="s" />, 'Smart'],
                        ['branch', <GitBranch key="b" />, 'Branch'],
                        ['name', <Type key="n" />, 'Name'],
                     ] as const
                  ).map(([key, icon, label]) => (
                     <button
                        type="button"
                        key={key}
                        onClick={() => setFrom(key)}
                        className={cn(
                           'flex items-center gap-1.5 pb-1.5 [&_svg]:size-[15px]',
                           from === key
                              ? 'border-b-2 border-foreground text-foreground'
                              : 'text-muted-foreground'
                        )}
                     >
                        {icon}
                        {label}
                     </button>
                  ))}
               </div>
               <div className={field}>
                  <Search className="size-[15px] text-muted-foreground" />
                  <input
                     autoFocus
                     className="min-w-0 flex-1 bg-transparent outline-none"
                     ref={box}
                     // Not controlled, as in Find: on macOS the first letters typed as the box appears could be lost otherwise.
                     // VI: Không điều khiển từ React, như ô Find: nếu không, trên macOS chữ gõ ngay lúc ô vừa hiện có thể bị mất.
                     onChange={(event) => setText(event.target.value)}
                     placeholder={
                        from === 'smart'
                           ? say({
                                vi: 'Mô tả việc cần làm, ví dụ: Speed up checkout CI',
                                en: 'Describe the work, e.g. Speed up checkout CI',
                             })
                           : from === 'branch'
                             ? say({ vi: 'Nhánh có sẵn', en: 'Existing branch' })
                             : say({
                                  vi: 'Tên worktree (để trống thì tự đặt)',
                                  en: 'Workspace name (blank for a suggestion)',
                               })
                     }
                  />
               </div>
            </div>
            <div className="flex flex-col gap-1.5">
               <div>
                  Agent <span className="text-muted-foreground">[Optional]</span>
               </div>
               <div className={cn(field, 'relative')}>
                  {agent ? <AgentLogo agent={agent} /> : <span className="size-[15px]" />}
                  <select
                     className="absolute inset-0 cursor-default appearance-none bg-transparent pl-9 outline-none"
                     value={agent}
                     onChange={(event) => setAgent(event.target.value as AgentId | '')}
                  >
                     {agents.map(({ id, installed }) => (
                        <option key={id} value={id} disabled={!installed}>
                           {AGENT_NAMES[id]}
                           {installed ? '' : say({ vi: ' (chưa cài)', en: ' (not installed)' })}
                        </option>
                     ))}
                     <option value="">{say({ vi: 'Terminal trống', en: 'Blank Terminal' })}</option>
                  </select>
               </div>
            </div>
            <button
               type="button"
               className="flex items-center gap-1 self-start text-muted-foreground hover:text-foreground"
               onClick={() => setAdvanced(!advanced)}
            >
               Advanced
               <ChevronDown className={cn('size-4 transition', advanced && 'rotate-180')} />
            </button>
            {advanced && (
               <label className="flex flex-col gap-1.5">
                  {say({ vi: 'Nhánh gốc', en: 'Base' })}
                  <input
                     className={field}
                     value={base}
                     onChange={(event) => setBase(event.target.value)}
                     placeholder={basePlaceholder}
                     spellCheck={false}
                  />
               </label>
            )}
            {problem && <p className="m-0 text-[13px] text-destructive">{problem}</p>}
            <div className="flex items-center gap-2">
               <button
                  type="button"
                  role="switch"
                  aria-checked={more}
                  onClick={() => setMore(!more)}
                  className={cn(
                     'relative h-5 w-[34px] rounded-full transition',
                     more ? 'bg-primary' : 'bg-foreground/15'
                  )}
               >
                  <span
                     className={cn(
                        'absolute top-[3px] size-[14px] rounded-full bg-background transition-all',
                        more ? 'left-[17px]' : 'left-[3px]'
                     )}
                  />
               </button>
               Create more
               <span className="flex-1" />
               <Button primary type="submit" disabled={!repoId || busy} className="h-[34px]">
                  {busy ? say({ vi: 'Đang tạo…', en: 'Creating…' }) : 'Create worktree'}
                  <span className="font-mono text-2xs opacity-60">Ctrl ↵</span>
               </Button>
            </div>
         </form>
      </Dialog>
   );
}
