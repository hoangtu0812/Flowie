// What a tile can show (DTD-2021): the list an empty tile offers, also the first commands of the palette. One entry each, so the
// two never differ.
// VI: Một ô có thể hiện những gì (DTD-2021): danh sách ở ô trống, cũng là các lệnh đầu của bảng lệnh. Mỗi thứ một mục, để hai nơi
// VI: không bao giờ khác nhau.
import { Activity, CircleCheck, FileCode2, FileDiff, GitBranch, Globe, Kanban, SquareTerminal } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { api } from './api';
import { useBots } from './bot-store';
import { focusTile, openIntoTile } from './developer';
import { MAC } from './keys';
import { AGENT_NAMES, agentWord, isGit, isOff, newTab, openAgent, openContentTab, opensIn, preferredAgent, say, showFailure, showProblem, useApp } from './store';
import { AgentLogo } from './ui';

export type Block = {
   id: string;
   name: string;
   what: string;
   hint?: string;
   icon: ReactNode;
   run: () => void;
   // Its place in the grid of blocks, under one short word; the others come out when they are typed.
   // VI: Vị trí của nó trong lưới các khối, với một từ ngắn; các khối còn lại hiện ra khi gõ tên.
   card?: string;
   // With both keys, as the arrows (blockKey). VI: Bấm cùng cả hai phím, như các mũi tên (blockKey).
   letter?: string;
};
export const blockKey = (letter: string) => (MAC ? `⌥⌘${letter}` : `Ctrl Alt ${letter}`);

function blocksOf(worktreeId: string): Block[] {
   const state = useApp.getState();
   const agents = state.agents.filter(({ id, installed }) => installed && !isOff(state, id)).map(({ id }) => id);
   const { bots } = useBots.getState();
   const first = preferredAgent();
   const open = (contentType: 'git' | 'checks' | 'processes' | 'browser') => () => openContentTab(worktreeId, { contentType });
   const git = isGit(worktreeId);
   return [
      ...agents.map((id) => ({
         id: `agent:${id}`,
         name: say({ vi: `Agent ${AGENT_NAMES[id]} mới`, en: `New ${AGENT_NAMES[id]} agent` }),
         what: say({ vi: 'Giao việc cho agent trong worktree này.', en: 'Give an agent work in this worktree.' }),
         hint: opensIn(id) === 'chat' ? 'chat' : 'terminal',
         icon: <AgentLogo agent={id} />,
         run: () => void openAgent(worktreeId, { agent: id }).catch(showProblem),
         ...(id === first && { card: 'Agent', letter: 'N', what: say({ vi: `${agents.map(agentWord).join(', ')}.`, en: `${agents.map(agentWord).join(', ')}.` }) }),
      })),
      { id: 'terminal', card: 'Terminal', letter: 'T', name: say({ vi: 'Terminal mới', en: 'New terminal' }), what: say({ vi: 'Shell ngay trong worktree.', en: 'Your shell, in this worktree.' }), icon: <SquareTerminal />, run: () => void newTab(worktreeId).catch(showProblem) },
      ...(git
         ? [
              { id: 'git', card: 'Git', letter: 'G', name: say({ vi: 'Git: nhánh và commit', en: 'Git: branches and commits' }), what: say({ vi: 'Sơ đồ commit, fetch, pull, push.', en: 'Commit graph, fetch, pull, push, undo.' }), icon: <GitBranch />, run: open('git') },
              { id: 'diff', card: 'Diff', letter: 'R', name: say({ vi: 'Diff: thay đổi chưa commit', en: 'Diff: uncommitted changes' }), what: say({ vi: 'Xem thay đổi, ghi chú, gửi cho agent.', en: 'Review changes, comment, send to an agent.' }), icon: <FileDiff />, run: () => void openChange(worktreeId).catch(showProblem) },
              { id: 'checks', card: 'Checks', letter: 'C', name: 'Checks', what: say({ vi: 'Pull request, CI, chạy lại và merge.', en: 'Pull request, CI, rerun and merge.' }), icon: <CircleCheck />, run: open('checks') },
           ]
         : []),
      { id: 'browser', card: 'Browser', letter: 'B', name: say({ vi: 'Trình duyệt', en: 'Browser' }), what: say({ vi: 'Trang thật mà agent dùng được.', en: 'A real page your agent can drive.' }), icon: <Globe />, run: open('browser') },
      { id: 'processes', card: 'Processes', letter: 'A', name: 'Processes', what: say({ vi: 'CPU, bộ nhớ và token của mọi agent.', en: 'CPU, memory and tokens of every agent.' }), icon: <Activity />, run: open('processes') },
      ...bots.map((bot, index) => ({
         id: `board:${bot.id}`,
         name: `Board: ${bot.name}`,
         what: say({ vi: `Việc của ${bot.name}, dạng bảng hoặc danh sách.`, en: `${bot.name}’s tasks as a board or a list.` }),
         icon: <Kanban />,
         run: () => openContentTab(worktreeId, { contentType: 'board', path: bot.id, label: bot.name }),
         ...(!index && { card: 'Board', letter: 'K' }),
      })),
      { id: 'file', card: 'File', letter: 'O', name: say({ vi: 'File…', en: 'File…' }), what: say({ vi: 'Code, Markdown, ảnh, PDF, sửa nhanh.', en: 'Code, Markdown, images, PDF, quick edits.' }), icon: <FileCode2 />, run: () => useApp.setState({ palette: 'file' }) },
   ];
}

async function openChange(worktreeId: string) {
   const { staged, unstaged } = await api.git.status(worktreeId);
   const change = unstaged[0] ?? staged[0];
   if (!change) return showFailure({ vi: 'Chưa có thay đổi nào chưa commit.', en: 'There is nothing uncommitted to review.' });
   openContentTab(worktreeId, { contentType: 'diff', path: change.path, staged: !unstaged.length });
}

export function useBlocks(worktreeId: string | null): Block[] {
   const agents = useApp((state) => state.agents);
   const settings = useApp((state) => state.settings);
   const bots = useBots((state) => state.bots);
   const listings = useApp((state) => state.listings);
   const lang = useApp((state) => state.lang);
   return useMemo(() => (worktreeId ? blocksOf(worktreeId) : []), [worktreeId, agents, settings, bots, listings, lang]);
}

// A block's own key opens it from anywhere in Developer mode. VI: Phím riêng của một khối mở nó từ bất cứ đâu trong Developer mode.
export function openByKey(code: string) {
   const { view, activeWorktreeId: id } = useApp.getState();
   const block = view === 'workspace' && id && blocksOf(id).find(({ letter }) => letter && code === `Key${letter}`);
   if (block) block.run();
   return !!block;
}

export function Blocks({ worktreeId, tile }: { worktreeId: string; tile?: string }) {
   const items = useBlocks(worktreeId);
   const into = (run: () => void) => () => {
      if (tile) focusTile(worktreeId, tile);
      openIntoTile();
      run();
   };
   return (
      <div className="@container absolute inset-0 flex overflow-auto px-5 pt-10 pb-5">
         <div className="m-auto grid w-full max-w-[720px] grid-cols-1 gap-x-4 @md:grid-cols-2 @2xl:grid-cols-3">
            {items.map(({ id, name, what, hint, letter, icon, run }) => (
               <button key={id} type="button" data-block={id} onClick={into(run)} className="group/block border-t border-border px-1 py-3 text-left hover:border-hot focus-visible:border-hot">
                  <span className="flex items-center gap-2.5 text-[14px] font-medium [&_svg]:size-4 [&_svg]:shrink-0 [&>svg]:text-muted-foreground group-hover/block:[&>svg]:text-hot">
                     {icon}
                     <span className="min-w-0 truncate">{name}</span>
                     {(letter || hint) && <kbd className="ml-auto shrink-0 font-mono text-2xs font-normal text-muted-foreground">{letter ? blockKey(letter) : hint}</kbd>}
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">{what}</span>
               </button>
            ))}
         </div>
      </div>
   );
}
