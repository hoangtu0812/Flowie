// What a tile can show (DTD-2021, DTD-2052): the menu an empty tile offers, also the first commands of the palette. One entry
// each, so the two never differ. Something of a project, opened where there is none, asks which project first; a bot, a group
// chat and a board ask which one.
// VI: Một ô có thể hiện những gì (DTD-2021, DTD-2052): menu ở ô trống, cũng là các lệnh đầu của bảng lệnh. Mỗi thứ một mục, để
// VI: hai nơi không bao giờ khác nhau. Thứ thuộc dự án mà mở ở nơi không có dự án thì hỏi dự án nào trước; bot, group chat và
// VI: board thì hỏi cái nào.
import { Activity, ArrowLeft, Bot, CircleCheck, FileCode2, FileDiff, Folder, FolderPlus, GitBranch, Globe, House, Kanban, MessagesSquare, Network, Plus, SquareTerminal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isCustom } from '../ai/custom-agent';
import { DESK, type AgentId, type Worktree } from '../ai/types';
import { api } from './api';
import { botsSettings, openPage, useBots } from './bot-store';
import { BotTile } from './BotTile';
import { focusTile, layEmpty, layOut, openIntoTile } from './tile-actions';
import { MAC } from './keys';
import { openNewBot } from './NewBot';
import { roomLine, RoomTiles } from './RoomParts';
import { AGENT_NAMES, agentWord, allWorktrees, isGit, isOff, newTab, openAgent, openContentTab, opensIn, placeOf, preferredAgent, refresh, say, selectWorktree, showFailure, showProblem, useApp, useSay, worktreeById } from './store';
import { AgentLogo } from './ui';
import { openWorkers, startWorkerHere } from './workers';

// `stays`: the menu waits for its answer, such as a project being added. VI: `stays`: menu chờ kết quả của nó, như khi đang thêm dự án.
export type Choice = { id: string; name: string; what: string; icon: ReactNode; run: () => void; stays?: boolean };
export type Block = Choice & {
   hint?: string;
   // Its place in the menu, under one short word; the others come out when they are typed.
   // VI: Vị trí của nó trong menu, với một từ ngắn; các khối còn lại hiện ra khi gõ tên.
   card?: string;
   // With both keys, as the arrows (blockKey). VI: Bấm cùng cả hai phím, như các mũi tên (blockKey).
   letter?: string;
   group: 'now' | 'project';
   // What people type for it when its name starts with another word, so it is found first. VI: Chữ người dùng gõ để tìm nó khi tên bắt đầu bằng từ khác, để nó được tìm thấy đầu tiên.
   word?: string;
   // What it asks before it opens; `run` then opens the palette on that question. VI: Điều nó hỏi trước khi mở; khi đó `run` mở bảng lệnh ở đúng câu hỏi này.
   ask?: { title: string; choices: () => Choice[] };
};
export const blockKey = (letter: string) => (MAC ? `⌥⌘${letter}` : `Ctrl Alt ${letter}`);

const asking = (block: Omit<Block, 'run'>): Block => ({ ...block, run: () => useApp.setState({ palette: { ask: block.id } }) });

// What needs no project. VI: Những thứ không cần dự án.
function anywhere(place: string): Block[] {
   const { bots, rooms } = useBots.getState();
   const newBot: Choice = { id: 'new-bot', name: say({ vi: 'Bot mới', en: 'New bot' }), what: say({ vi: 'Đặt tên, chọn agent và việc của bot.', en: 'Give it a name, an agent and its work.' }), icon: <Plus />, run: () => openNewBot({ step: 'form' }) };
   const newRoom: Choice = { id: 'new-room', name: say({ vi: 'Group chat mới', en: 'New group chat' }), what: say({ vi: 'Chọn các bot trong nhóm.', en: 'Choose the bots in it.' }), icon: <Plus />, run: () => useApp.setState({ newRoom: true }) };
   const perBot = (kind: 'bot' | 'board') => () =>
      bots.map((bot) => ({
         id: `${kind}:${bot.id}`,
         name: bot.name,
         what: bot.about || AGENT_NAMES[bot.agent],
         icon: <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-6" />,
         run: () => (kind === 'bot' ? openPage('bot', bot.id, bot.name, { place }) : openContentTab(place, { contentType: 'board', path: bot.id, label: bot.name })),
      }));
   const board = { id: 'board', card: 'Board', letter: 'K', group: 'now', icon: <Kanban />, what: say({ vi: 'Việc của bot, dạng bảng.', en: 'A bot’s tasks, as a board.' }) } as const;
   const [only] = bots.length === 1 ? perBot('board')() : [];
   return [
      ...(botsSettings().enabled
         ? [
              asking({ id: 'bot', card: 'Bot', group: 'now', name: say({ vi: 'Mở một bot…', en: 'Open a bot…' }), what: say({ vi: 'Nói chuyện với một bot.', en: 'Talk to one bot.' }), icon: <Bot />, ask: { title: say({ vi: 'Mở bot nào?', en: 'Which bot?' }), choices: () => [...perBot('bot')(), newBot] } }),
              asking({
                 id: 'room', card: 'Group chat', group: 'now', name: say({ vi: 'Mở một group chat…', en: 'Open a group chat…' }), what: say({ vi: 'Nhiều bot cùng làm một việc.', en: 'Several bots on one job.' }), icon: <MessagesSquare />,
                 ask: {
                    title: say({ vi: 'Mở nhóm nào?', en: 'Which group chat?' }),
                    choices: () => [...rooms.map((room) => ({ id: `room:${room.id}`, name: room.name, what: roomLine(room.talks, bots, say), icon: <RoomTiles room={room} size="size-6" />, run: () => openPage('room', room.id, room.name, { place }) })), newRoom],
                 },
              }),
              only
                 ? { ...board, name: `Board: ${only.name}`, run: only.run }
                 : asking({ ...board, name: say({ vi: 'Mở board của một bot…', en: 'Open a bot’s board…' }), ask: { title: say({ vi: 'Board của bot nào?', en: 'Whose board?' }), choices: () => [...perBot('board')(), newBot] } }),
           ]
         : []),
      { id: 'terminal', card: 'Terminal', letter: 'T', group: 'now', name: say({ vi: 'Terminal mới', en: 'New terminal' }), what: place === DESK ? say({ vi: 'Shell ở thư mục nhà.', en: 'Your shell, in the home folder.' }) : say({ vi: 'Shell ngay trong worktree.', en: 'Your shell, in this worktree.' }), icon: <SquareTerminal />, run: () => void newTab(place).catch(showProblem) },
      { id: 'processes', card: 'Processes', letter: 'A', group: 'now', name: 'Processes', what: say({ vi: 'CPU, bộ nhớ, token.', en: 'CPU, memory, tokens.' }), icon: <Activity />, run: () => openContentTab(place, { contentType: 'processes' }) },
      { id: 'workers', card: 'Workers', group: 'now', name: 'Workers', what: say({ vi: 'Việc agent đã giao cho agent khác.', en: 'Work agents gave to other agents.' }), icon: <Network />, run: () => openWorkers(place) },
      { id: 'start-worker', group: 'now', name: say({ vi: 'Giao việc cho worker…', en: 'Give work to a worker…' }), what: say({ vi: 'Nó báo lại cho chat hoặc terminal đang ở trước.', en: 'It reports to the chat or terminal in front.' }), icon: <Network />, run: startWorkerHere },
   ];
}

// What belongs to a project's worktree. VI: Những thứ thuộc worktree của một dự án.
function inProject(worktreeId: string): Block[] {
   const state = useApp.getState();
   const agents = state.agents.filter(({ id, installed }) => installed && !isOff(state, id)).map(({ id }) => id);
   const first = preferredAgent();
   const open = (contentType: 'git' | 'checks' | 'browser') => () => openContentTab(worktreeId, { contentType });
   const block = (one: Omit<Block, 'group'>): Block => ({ ...one, group: 'project' });
   // The other way to open one, a terminal or a chat, comes out when it is typed; an added agent has a chat only.
   // VI: Cách mở còn lại, terminal hoặc chat, hiện ra khi gõ tên; agent tự thêm chỉ có chat.
   const other = (id: AgentId) => (opensIn(id) === 'chat' ? 'terminal' : 'chat');
   const words = { terminal: { vi: 'trong terminal', en: 'in a terminal' }, chat: { vi: 'trong chat', en: 'in a chat' } };
   // The agents are looked for as the app starts. Until then their card holds its place, and opens the first one found.
   // VI: Các agent được tìm khi app khởi động. Trước đó, thẻ của chúng giữ sẵn chỗ, và mở agent đầu tiên tìm thấy.
   const guess = state.settings?.defaultAgent ?? 'claude';
   const looking = block({
      id: `agent:${guess}`,
      card: 'Agent',
      letter: 'N',
      name: say({ vi: 'Agent mới', en: 'New agent' }),
      what: say({ vi: 'Đang tìm agent trên máy…', en: 'Looking for agents…' }),
      icon: <AgentLogo agent={guess} />,
      run: () => {
         const stop = useApp.subscribe(({ agents }) => {
            if (!agents.length) return;
            stop();
            const agent = preferredAgent();
            if (agent) void openAgent(worktreeId, { agent }).catch(showProblem);
         });
      },
   });
   return [
      ...(state.agents.length ? [] : [looking]),
      ...agents.map((id) =>
         block({
            id: `agent:${id}`,
            word: AGENT_NAMES[id],
            name: say({ vi: `Agent ${AGENT_NAMES[id]} mới`, en: `New ${AGENT_NAMES[id]} agent` }),
            what: say({ vi: 'Giao việc cho agent trong worktree này.', en: 'Give an agent work in this worktree.' }),
            hint: opensIn(id) === 'chat' ? 'chat' : 'terminal',
            icon: <AgentLogo agent={id} />,
            run: () => void openAgent(worktreeId, { agent: id }).catch(showProblem),
            ...(id === first && { card: 'Agent', letter: 'N', what: `${agents.map(agentWord).join(', ')}.` }),
         })
      ),
      ...agents.filter((id) => !isCustom(id)).map((id) =>
         block({
            id: `agent-other:${id}`,
            name: `${AGENT_NAMES[id]} ${say(words[other(id)])}`,
            what: say({ vi: 'Giao việc cho agent trong worktree này.', en: 'Give an agent work in this worktree.' }),
            hint: other(id),
            icon: <AgentLogo agent={id} />,
            run: () => void openAgent(worktreeId, { agent: id }, other(id)).catch(showProblem),
         })
      ),
      ...(worktreeId === DESK || isGit(worktreeId)
         ? [
              block({ id: 'git', card: 'Git', letter: 'G', name: say({ vi: 'Git: nhánh và commit', en: 'Git: branches and commits' }), what: say({ vi: 'Nhánh, commit, pull, push.', en: 'Branches, commits, pull, push.' }), icon: <GitBranch />, run: open('git') }),
              block({ id: 'diff', card: 'Diff', letter: 'R', name: say({ vi: 'Diff: thay đổi chưa commit', en: 'Diff: uncommitted changes' }), what: say({ vi: 'Xem thay đổi, ghi chú.', en: 'Review changes, comment.' }), icon: <FileDiff />, run: () => void openChange(worktreeId).catch(showProblem) }),
              block({ id: 'checks', card: 'Checks', letter: 'C', name: 'Checks', what: say({ vi: 'Pull request và CI.', en: 'Pull request and CI.' }), icon: <CircleCheck />, run: open('checks') }),
           ]
         : []),
      block({ id: 'file', card: 'File', letter: 'O', name: say({ vi: 'File…', en: 'File…' }), what: say({ vi: 'Code, Markdown, ảnh, PDF.', en: 'Code, Markdown, images, PDF.' }), icon: <FileCode2 />, run: () => useApp.setState({ palette: 'file' }) }),
      block({ id: 'browser', card: say({ vi: 'Trình duyệt', en: 'Browser' }), letter: 'B', name: say({ vi: 'Trình duyệt', en: 'Browser' }), what: say({ vi: 'Trang mà agent dùng được.', en: 'A page your agent can use.' }), icon: <Globe />, run: open('browser') }),
   ];
}

const GIT = ['git', 'diff', 'checks'];
const projectName = (worktree: Worktree) => useApp.getState().listings.find(({ repo }) => repo.id === worktree.repoId)?.repo.displayName ?? worktree.name;
// Where an agent can work, as a choice of it reads. VI: Nơi agent có thể làm việc, như dòng chọn nơi đó ghi.
const homeFolder = () => ({ id: 'home', name: say({ vi: 'Thư mục nhà', en: 'Home folder' }), what: say({ vi: 'Ở ngay Bàn chung, không thuộc dự án nào.', en: 'Here on the shared desk, in no project.' }), icon: <House /> });
const folderOf = (one: Worktree) => ({
   id: one.id,
   name: projectName(one),
   what: [one.isMainWorktree ? say({ vi: 'Thư mục chính', en: 'Main folder' }) : (one.displayName || `Worktree ${one.name}`), one.branch && say({ vi: `nhánh ${one.branch}`, en: `branch ${one.branch}` })].filter(Boolean).join(', '),
   icon: <Folder />,
});
const own = () => allWorktrees().filter((one) => !one.discovered);
// Every folder a new chat can move to; one picked on this computer becomes a project first, as everywhere in Flowie.
// VI: Mọi thư mục mà chat mới chuyển tới được; thư mục chọn trên máy thì thành dự án trước, như mọi nơi trong Flowie.
export const folders = (go: (place: string) => void): Choice[] => [
   { ...homeFolder(), run: () => go(DESK) },
   ...own().map((one) => ({ ...folderOf(one), run: () => go(one.id) })),
   {
      id: 'other', name: say({ vi: 'Thư mục khác…', en: 'Another folder…' }), what: say({ vi: 'Chọn trên máy; thư mục này thành một dự án.', en: 'Choose it on this computer; it becomes a project.' }), icon: <FolderPlus />,
      run: () =>
         void api.repos.pick().then(async (repo) => {
            if (!repo) return;
            await refresh();
            const there = own().find((one) => one.repoId === repo.id && one.isMainWorktree) ?? own().find((one) => one.repoId === repo.id);
            if (there) go(there.id);
         }).catch(showProblem),
   },
];
// The same block, asking which project it is for; the choice leads to that worktree's desk and opens it there.
// VI: Cũng khối đó, nhưng hỏi mở ở dự án nào; chọn xong thì sang bàn của worktree đó và mở ở đấy.
const whichProject = (block: Block): Block =>
   asking({
      ...block,
      ask: {
         title: say({ vi: `Mở ${block.card ?? block.name} ở dự án nào?`, en: `${block.card ?? block.name}: in which project?` }),
         choices: () => [
            ...(block.id.startsWith('agent') ? [{ ...homeFolder(), run: block.run }] : []),
            ...own()
               .filter((one) => !GIT.includes(block.id) || isGit(one.id))
               .map((one) => ({
                  ...folderOf(one),
                  run: () => {
                     selectWorktree(one.id);
                     inProject(one.id).find(({ id }) => id === block.id)?.run();
                  },
               })),
            { id: 'add-project', name: say({ vi: 'Thêm dự án…', en: 'Add a project…' }), what: say({ vi: 'Chọn một thư mục trên máy.', en: 'Choose a folder on this computer.' }), icon: <FolderPlus />, stays: true, run: () => void api.repos.pick().then((repo) => repo && refresh(), showProblem) },
         ],
      },
   });

const blocksOf = (place: string): Block[] => [...anywhere(place), ...(place === DESK ? inProject(DESK).map(whichProject) : inProject(place))];

// For a search: each bot, group chat and board by its own name too. VI: Để tìm: thêm từng bot, group chat và board theo tên của chính nó.
export const named = (blocks: Block[]): Block[] =>
   blocks.flatMap((block) =>
      block.ask && block.group === 'now'
         ? [block, ...block.ask.choices().filter(({ id }) => id.startsWith(`${block.id}:`)).map((one): Block => ({ ...one, group: 'now', name: `${block.card}: ${one.name}` }))]
         : [block]
   );

async function openChange(worktreeId: string) {
   const { staged, unstaged } = await api.git.status(worktreeId);
   const change = unstaged[0] ?? staged[0];
   if (!change) return showFailure({ vi: 'Chưa có thay đổi nào chưa commit.', en: 'There is nothing uncommitted to review.' });
   openContentTab(worktreeId, { contentType: 'diff', path: change.path, staged: !unstaged.length });
}

export function useBlocks(place: string | null): Block[] {
   const agents = useApp((state) => state.agents);
   const settings = useApp((state) => state.settings);
   const bots = useBots((state) => state.bots);
   const rooms = useBots((state) => state.rooms);
   const listings = useApp((state) => state.listings);
   const lang = useApp((state) => state.lang);
   return useMemo(() => (place ? blocksOf(place) : []), [place, agents, settings, bots, rooms, listings, lang]);
}

// A block's own key opens it from any desk. VI: Phím riêng của một khối mở nó từ bất kỳ bàn nào.
export function openByKey(code: string) {
   const place = placeOf(useApp.getState());
   const block = useApp.getState().view === 'workspace' && place && blocksOf(place).find(({ letter }) => letter && code === `Key${letter}`);
   if (block) block.run();
   return !!block;
}

export function useGroups(place: string | null) {
   const say = useSay();
   const worktree = worktreeById(place);
   return [
      ['now', say({ vi: 'Dùng ngay', en: 'Ready now' })],
      ['project', worktree ? say({ vi: `Trong ${projectName(worktree)}`, en: `In ${projectName(worktree)}` }) + (worktree.branch ? ` · ${worktree.branch}` : '') : say({ vi: 'Trong dự án, sẽ hỏi dự án nào', en: 'In a project, asks which one' })],
   ] as const;
}

const LAYOUTS = [[2, 'M11 1v14'], [4, 'M11 1v14M1 8h20'], [6, 'M7.7 1v14M14.3 1v14M1 8h20']] as const;
const pick = 'group/block block w-full border-t border-border px-1 py-2 text-left outline-none hover:border-hot focus-visible:border-hot focus-visible:bg-foreground/5';

// The menu of an empty tile. `alone`: the desk has nothing else yet, so a whole layout can be chosen too.
// VI: Menu của ô trống. `alone`: bàn chưa có gì khác, nên chọn được cả một bố cục.
export function Blocks({ worktreeId, tile, alone }: { worktreeId: string; tile: string; alone: boolean }) {
   const say = useSay();
   const items = useBlocks(worktreeId);
   const groups = useGroups(worktreeId);
   const [step, setStep] = useState('');
   const asked = items.find(({ id }) => id === step);
   const menu = useRef<HTMLDivElement>(null);
   // The keys follow the menu: to the first choice of a question, and back to what was asked about.
   // VI: Bàn phím đi theo menu: tới lựa chọn đầu tiên của câu hỏi, rồi về lại mục vừa hỏi.
   const from = useRef('');
   useEffect(() => {
      if (step) menu.current?.querySelector<HTMLElement>('[data-choice]')?.focus({ preventScroll: true });
      else if (from.current) menu.current?.querySelector<HTMLElement>(`[data-block="${from.current}"]`)?.focus({ preventScroll: true });
      from.current = step;
   }, [step]);
   const into = (run: () => void) => {
      focusTile(worktreeId, tile);
      openIntoTile();
      run();
   };
   const name = (text: string, icon: ReactNode, side?: ReactNode) => (
      <span className="flex items-center gap-2.5 text-[14px] font-medium [&_svg]:size-4 [&_svg]:shrink-0 [&>svg]:text-muted-foreground group-hover/block:[&>svg]:text-hot">
         {icon}
         <span className="min-w-0 truncate">{text}</span>
         {side}
      </span>
   );
   const what = (text: string) => <small className="mt-0.5 block truncate text-xs text-muted-foreground">{text}</small>;
   const title = 'm-0 mb-3 text-[17px] leading-tight font-semibold tracking-[-0.015em] text-balance @2xl:text-[22px]';
   return (
      <div
         ref={menu}
         data-menu
         className="menu absolute inset-0 flex overflow-auto px-5 pt-10 pb-5"
         onKeyDown={(event) => {
            if (event.key !== 'Escape' || !step) return;
            event.stopPropagation();
            setStep('');
         }}
      >
         <div className="m-auto w-full max-w-[760px]">
            {asked?.ask ? (
               <>
                  <button type="button" onClick={() => setStep('')} className="mb-2 -ml-1 inline-flex h-7 items-center gap-1.5 rounded-md pr-2 pl-1 text-[13px] text-muted-foreground hover:bg-foreground/8 hover:text-foreground">
                     <ArrowLeft className="size-4" />
                     {say({ vi: 'Quay lại', en: 'Back' })}
                  </button>
                  <h2 className={title}>{asked.ask.title}</h2>
                  {asked.ask.choices().map((one) => (
                     <button key={one.id} type="button" data-choice={one.id} onClick={() => (one.stays ? one.run() : into(one.run))} className={pick}>
                        {name(one.name, one.icon)}
                        {what(one.what)}
                     </button>
                  ))}
               </>
            ) : (
               <>
                  <h2 className={title}>{say({ vi: 'Mở gì trong ô này?', en: 'What goes in this tile?' })}</h2>
                  {groups.map(([group, label]) => (
                     <section key={group} aria-label={label} className="mb-4">
                        <h3 className="m-0 px-1 pb-1.5 text-[13px] font-medium text-muted-foreground">{label}</h3>
                        <div className="grid grid-cols-1 gap-x-4 @xs:grid-cols-2 @xl:grid-cols-3">
                           {items.filter((one) => one.group === group && one.card).map((block) => (
                              <button key={block.id} type="button" data-block={block.id} onClick={() => (block.ask ? setStep(block.id) : into(block.run))} className={pick}>
                                 {name(block.card!, block.icon, block.letter && <kbd className="ml-auto hidden shrink-0 font-mono text-2xs font-normal text-muted-foreground @lg:inline">{blockKey(block.letter)}</kbd>)}
                                 {what(block.what)}
                              </button>
                           ))}
                        </div>
                     </section>
                  ))}
                  {alone && (
                     <section aria-label={say({ vi: 'Bố cục mẫu', en: 'Layouts' })}>
                        <h3 className="m-0 px-1 pb-1.5 text-[13px] font-medium text-muted-foreground">{say({ vi: 'Bố cục mẫu', en: 'Layouts' })}</h3>
                        <div className="flex flex-wrap gap-2">
                           {[...LAYOUTS, ...(worktreeId === DESK ? [] : [['full', LAYOUTS[2][1]] as const])].map(([count, lines]) => (
                              <button
                                 key={count}
                                 type="button"
                                 data-layout={count}
                                 onClick={() => (count === 'full' ? void layOut(worktreeId) : layEmpty(worktreeId, count))}
                                 className="flex h-9 items-center gap-2 rounded-lg border border-border pr-3 pl-2 text-[13px] hover:border-hot"
                              >
                                 <svg width="22" height="16" viewBox="0 0 22 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden className="text-muted-foreground">
                                    <rect x="1" y="1" width="20" height="14" rx="2" />
                                    <path d={lines} />
                                 </svg>
                                 {count === 'full' ? say({ vi: 'Đủ bộ 6 ô', en: 'Full set of 6' }) : say({ vi: `${count} ô trống`, en: `${count} empty tiles` })}
                              </button>
                           ))}
                        </div>
                     </section>
                  )}
               </>
            )}
         </div>
      </div>
   );
}
