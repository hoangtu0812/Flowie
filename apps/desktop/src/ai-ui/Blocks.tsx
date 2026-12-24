// What a tile can show (DTD-2021): the list an empty tile offers, also the first commands of the palette. One entry each, so the
// two never differ.
// VI: Một ô có thể hiện những gì (DTD-2021): danh sách ở ô trống, cũng là các lệnh đầu của bảng lệnh. Mỗi thứ một mục, để hai nơi
// VI: không bao giờ khác nhau.
import { Activity, FileCode2, GitBranch, Globe, Kanban, ListChecks, SquareTerminal } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useBots } from './bot-store';
import { focusTile, openIntoTile } from './developer';
import { AGENT_NAMES, isGit, isOff, newTab, openAgent, openContentTab, opensIn, showProblem, useApp, useSay } from './store';
import { AgentLogo } from './ui';

export type Block = { id: string; name: string; what: string; hint?: string; icon: ReactNode; run: () => void };

export function useBlocks(worktreeId: string | null): Block[] {
   const say = useSay();
   const agents = useApp(useShallow((state) => state.agents.filter(({ id, installed }) => installed && !isOff(state, id)).map(({ id }) => id)));
   const bots = useBots((state) => state.bots);
   const listings = useApp((state) => state.listings);
   const lang = useApp((state) => state.lang);
   return useMemo(() => {
      if (!worktreeId) return [];
      const open = (contentType: 'git' | 'checks' | 'processes' | 'browser') => () => openContentTab(worktreeId, { contentType });
      return [
         ...agents.map((id) => ({
            id: `agent:${id}`,
            name: say({ vi: `Agent ${AGENT_NAMES[id]} mới`, en: `New ${AGENT_NAMES[id]} agent` }),
            what: say({ vi: 'Giao việc cho agent trong worktree này.', en: 'Give an agent work in this worktree.' }),
            hint: opensIn(id) === 'chat' ? 'chat' : 'terminal',
            icon: <AgentLogo agent={id} />,
            run: () => void openAgent(worktreeId, { agent: id }).catch(showProblem),
         })),
         { id: 'terminal', name: say({ vi: 'Terminal mới', en: 'New terminal' }), what: say({ vi: 'Shell ngay trong worktree.', en: 'A shell in the worktree.' }), icon: <SquareTerminal />, run: () => void newTab(worktreeId).catch(showProblem) },
         ...(isGit(worktreeId)
            ? [
                 { id: 'git', name: say({ vi: 'Git: nhánh và commit', en: 'Git: branches and commits' }), what: say({ vi: 'Sơ đồ commit, fetch, pull, push.', en: 'The commit graph, fetch, pull and push.' }), icon: <GitBranch />, run: open('git') },
                 { id: 'checks', name: 'Checks', what: say({ vi: 'Pull request và CI của nhánh.', en: 'The branch’s pull request and CI.' }), icon: <ListChecks />, run: open('checks') },
              ]
            : []),
         { id: 'browser', name: say({ vi: 'Trình duyệt', en: 'Browser' }), what: say({ vi: 'Một trang web, như dev server ở localhost.', en: 'A web page, such as a dev server on localhost.' }), icon: <Globe />, run: open('browser') },
         { id: 'processes', name: 'Processes', what: say({ vi: 'CPU, bộ nhớ và token của agent.', en: 'CPU, memory and tokens of the agents.' }), icon: <Activity />, run: open('processes') },
         ...bots.map((bot) => ({
            id: `board:${bot.id}`,
            name: `Board: ${bot.name}`,
            what: say({ vi: 'Việc của bot theo cột.', en: 'The bot’s items in columns.' }),
            icon: <Kanban />,
            run: () => openContentTab(worktreeId, { contentType: 'board', path: bot.id, label: bot.name }),
         })),
      ];
   }, [worktreeId, agents, bots, listings, lang]);
}

export function Blocks({ worktreeId, tile }: { worktreeId: string; tile?: string }) {
   const say = useSay();
   const blocks = useBlocks(worktreeId);
   const into = (run: () => void) => () => {
      if (tile) focusTile(worktreeId, tile);
      openIntoTile();
      run();
   };
   const items = [
      ...blocks,
      {
         id: 'file', name: say({ vi: 'File hoặc tab khác…', en: 'A file or another tab…' }), what: say({ vi: 'Tìm trong bảng lệnh.', en: 'Find it in the command palette.' }), hint: '/', icon: <FileCode2 />,
         run: () => useApp.setState({ palette: 'tile' }),
      },
   ];
   return (
      <div className="@container absolute inset-0 flex overflow-auto px-5 pt-10 pb-5">
         <div className="m-auto grid w-full max-w-[720px] grid-cols-1 gap-x-4 @md:grid-cols-2 @2xl:grid-cols-3">
            {items.map(({ id, name, what, hint, icon, run }) => (
               <button key={id} type="button" data-block={id} onClick={into(run)} className="group/block border-t border-border px-1 py-3 text-left hover:border-hot focus-visible:border-hot">
                  <span className="flex items-center gap-2.5 text-[14px] font-medium [&_svg]:size-4 [&_svg]:shrink-0 [&>svg]:text-muted-foreground group-hover/block:[&>svg]:text-hot">
                     {icon}
                     <span className="min-w-0 truncate">{name}</span>
                     {hint && <kbd className="ml-auto font-mono text-2xs font-normal text-muted-foreground">{hint}</kbd>}
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">{what}</span>
               </button>
            ))}
         </div>
      </div>
   );
}
