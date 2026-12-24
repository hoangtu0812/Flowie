// A bot's Settings inside its column, after Orca (DTD-1793): "< Bot / Settings", a header card with Share, then the
// groups Agent (agent, model and effort, permissions, computer, Active), Project, Schedule (Look around, memory
// upkeep), Items, Soul and memory, Access and Sharing. A row with › opens its own page in the column; every change is
// saved at once through api.bots, which checks it in the daemon.
// VI: Settings của bot ngay trong cột của nó, theo Orca (DTD-1793): "< Bot / Settings", thẻ đầu có Share, rồi các nhóm
// VI: Agent (agent, model và effort, quyền, máy, Active), Project, Schedule (Look around, dọn trí nhớ), Items, Soul and
// VI: memory, Access và Sharing. Dòng có › mở trang riêng trong cột; mọi thay đổi được lưu ngay qua api.bots, nơi daemon kiểm.
import {
   Activity,
   Bot as BotIcon,
   BookOpen,
   Brain,
   Check,
   ChevronLeft,
   ChevronRight,
   Eye,
   Hourglass,
   Laptop,
   Moon,
   Plug,
   Share2,
   Shield,
   Smile,
   Undo2,
   Users,
   Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { boundRepo, type BotView, type LookEvery } from '../ai/bot-types';
import type { AgentId, ChatModel, ChatPermissionMode } from '../ai/types';
import { BotTile } from './BotTile';
import { api } from './api';
import { maySwitch, refreshBots } from './bot-store';
import { repoLabel } from './bot-items';
import { PICTURE_COLORS } from './mascots';
import { linkOf, PicturePicker, squareImage } from './NewBot';
import { AGENT_NAMES, openContentTab, showProblem, useApp, useSay } from './store';
import { AgentLogo, Button, cn, shortTimeAgo } from './ui';

const ring = 'focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none';
const rowClass = cn('flex min-h-9 w-full items-center gap-2.5 px-3 text-left text-[13px]', ring);
const aside = 'shrink-0 text-xs text-muted-foreground';
const field = 'h-7 rounded-md border border-border bg-transparent px-2 text-[13px]';

const LOOK_EVERY: { value: LookEvery; short: string; vi: string; en: string }[] = [
   { value: 'every-4h', short: '4h', vi: '4 giờ một lần (8, 12, 16, 20 giờ)', en: 'Every 4 hours (8, 12, 4, 8)' },
   { value: 'every-2h', short: '2h', vi: '2 giờ một lần', en: 'Every 2 hours' },
   { value: 'twice-daily', short: '2× a day', vi: 'Hai lần mỗi ngày (9, 15 giờ)', en: 'Twice a day (9, 3)' },
   { value: 'mornings', short: 'Mornings', vi: 'Mỗi sáng (9 giờ)', en: 'Mornings (9)' },
];
// Every mode the daemon accepts. None set ('') runs the bot's chats in Ask, the mode a new chat starts in.
// VI: Mọi chế độ daemon nhận. Không đặt ('') thì chat của bot chạy ở Ask, chế độ chat mới bắt đầu.
const PERMISSIONS: { value: ChatPermissionMode | ''; vi: string; en: string }[] = [
   { value: '', vi: 'Mặc định (Hỏi)', en: 'Default (Ask)' },
   { value: 'default', vi: 'Hỏi', en: 'Ask' },
   { value: 'acceptEdits', vi: 'Tự nhận sửa file', en: 'Accept edits' },
   { value: 'plan', vi: 'Lập kế hoạch', en: 'Plan' },
   { value: 'bypassPermissions', vi: 'Toàn quyền', en: 'Full access' },
];
const permissionOf = (mode?: string) => PERMISSIONS.find(({ value }) => value === (mode ?? '')) ?? { vi: String(mode), en: String(mode) };
// What a bot can run, as its preamble lists it, and the guides it can read. VI: Những gì bot chạy được, như phần mở đầu liệt kê, và các hướng dẫn nó đọc được.
const TOOLS = ['flowie bot item', 'flowie automations', 'flowie bot memory forget', 'flowie theme', 'flowie worker'];
const SKILLS = ['orchestration', 'theme', 'flowie-cli'];

type Page = { name: 'main' } | { name: 'picture' } | { name: 'agent' } | { name: 'look' } | { name: 'tidy' } | { name: 'memory' } | { name: 'doc'; file: string } | { name: 'tools' } | { name: 'skills' };

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
   return (
      <section className="flex flex-col gap-1.5">
         {title && <div className="px-1 text-xs font-medium text-muted-foreground">{title}</div>}
         <div className="flex flex-col divide-y divide-border rounded-lg bg-foreground/4">{children}</div>
      </section>
   );
}

function Row({ icon, label, value, onOpen, children }: { icon: React.ReactNode; label: string; value?: React.ReactNode; onOpen?: () => void; children?: React.ReactNode }) {
   const body = (
      <>
         <span className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>
         <span className="min-w-0 flex-1 truncate">{label}</span>
         {value !== undefined && <span className={cn(aside, 'truncate')}>{value}</span>}
         {children}
         {onOpen && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
      </>
   );
   return onOpen ? (
      <button type="button" className={cn(rowClass, 'hover:bg-foreground/4')} data-setting={label} onClick={onOpen}>
         {body}
      </button>
   ) : (
      <div className={rowClass} data-setting={label}>
         {body}
      </div>
   );
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
   return (
      <button
         type="button"
         role="switch"
         aria-checked={on}
         aria-label={label}
         onClick={(event) => {
            event.stopPropagation();
            onChange(!on);
         }}
         className={cn('relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors', on ? 'bg-foreground' : 'bg-foreground/20', ring)}
      >
         <span className={cn('inline-block size-3 rounded-full bg-background transition-transform', on ? 'translate-x-3.5' : 'translate-x-0.5')} />
      </button>
   );
}

export function BotSettings({ bot, onClose, onConnectors }: { bot: BotView; onClose: () => void; onConnectors: () => void }) {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const [page, setPage] = useState<Page>({ name: 'main' });
   const [host, setHost] = useState('');
   const [shared, setShared] = useState(false);
   useEffect(() => void api.app.host().then(setHost, () => {}), []);
   const update = (change: Record<string, unknown>) => void api.bots.update(bot.id, change).then(refreshBots, showProblem);
   const main = () => setPage({ name: 'main' });
   const look = LOOK_EVERY.find(({ value }) => value === bot.look.every);
   const active = bot.active !== false;
   const repos = listings.map(({ repo }) => repo);
   const bound = boundRepo(repos, bot.project, navigator.userAgent.includes('Windows'));
   // The soul and memory files, from the bot's home as its Files tab lists them.
   // VI: Các file linh hồn và trí nhớ, từ nhà của bot như tab Files liệt kê.
   const [docs, setDocs] = useState<string[]>();
   useEffect(
      () =>
         void api.files.list(`bot::${bot.folder}`).then(
            (files) => setDocs(files.filter((file) => file === 'MEMORY.md' || /^memory\/[^/]+\.md$/.test(file)).sort()),
            () => setDocs([])
         ),
      [bot.folder]
   );
   const memoryFiles = docs;
   // Sharing copies a template link with the bot's name, picture and agent only: its soul and memory are private and
   // never leave the computer in a link; whoever opens it writes their own.
   // VI: Sharing chép link template chỉ có tên, ảnh và agent của bot: linh hồn và trí nhớ là riêng tư, không bao giờ rời
   // VI: máy trong link; người mở link tự viết phần của họ.
   const share = () => {
      const picture = bot.picture ? { mascot: bot.picture.mascot, color: bot.picture.color } : undefined;
      void navigator.clipboard.writeText(linkOf({ name: bot.name, agent: bot.agent, ...(picture ? { picture } : {}) })).then(() => {
         setShared(true);
         setTimeout(() => setShared(false), 2000);
      }, showProblem);
   };
   const titles: Record<Exclude<Page['name'], 'main' | 'doc'>, string> = {
      picture: say({ vi: 'Ảnh', en: 'Picture' }),
      agent: 'Agent',
      look: 'Look around',
      tidy: say({ vi: 'Dọn trí nhớ', en: 'Memory upkeep' }),
      memory: say({ vi: 'Trí nhớ', en: 'Memory' }),
      tools: 'Tools',
      skills: 'Skills',
   };
   const title = page.name === 'main' ? 'Settings' : page.name === 'doc' ? page.file : titles[page.name];
   const up = page.name === 'main' ? onClose : page.name === 'doc' && page.file !== 'SOUL.md' ? () => setPage({ name: 'memory' }) : main;
   return (
      <div className="flex flex-col gap-4 text-[13px]" data-bot-settings={page.name}>
         <div className="flex items-center gap-1.5">
            <button type="button" aria-label={say({ vi: 'Quay lại', en: 'Back' })} data-settings-back className={cn('rounded-md p-0.5 text-muted-foreground hover:text-foreground', ring)} onClick={up}>
               <ChevronLeft className="size-4" />
            </button>
            <span className="text-muted-foreground">{page.name === 'main' ? bot.name : 'Settings'}</span>
            <span className="text-muted-foreground">/</span>
            <span className="min-w-0 truncate font-semibold">{title}</span>
         </div>
         {page.name === 'main' && (
            <>
               <div className="flex items-center gap-2.5 rounded-lg bg-foreground/4 px-3 py-2.5">
                  <button type="button" aria-label={say({ vi: 'Đổi ảnh', en: 'Change picture' })} title={say({ vi: 'Đổi ảnh', en: 'Change picture' })} className={cn('rounded-[28%] hover:opacity-80', ring)} onClick={() => setPage({ name: 'picture' })}>
                     <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-8" />
                  </button>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{bot.name}</span>
                  {shared && <span className={aside} role="status">{say({ vi: 'Đã chép link', en: 'Link copied' })}</span>}
                  <button type="button" aria-label="Share" className={cn('rounded-md p-1 text-muted-foreground hover:bg-foreground/6 hover:text-foreground', ring)} onClick={share}>
                     <Share2 className="size-4" />
                  </button>
               </div>
               <Group title="Agent">
                  <Row icon={<BotIcon />} label="Agent" value={`${AGENT_NAMES[bot.agent]}${bot.model ? ` · ${bot.model}` : ''}`} onOpen={() => setPage({ name: 'agent' })} />
                  <Row icon={<Shield />} label="Permissions" onOpen={() => setPage({ name: 'agent' })}>
                     {!bot.permissionMode && <span className="rounded border border-border px-1 text-2xs text-muted-foreground">Default</span>}
                     <span className={aside}>{say(permissionOf(bot.permissionMode))}</span>
                  </Row>
                  <Row icon={<Laptop />} label="Computer" value={host} />
                  <Row icon={<Activity />} label="Active">
                     <Switch on={active} label="Active" onChange={(on) => update({ active: on })} />
                  </Row>
               </Group>
               <Group title="Project">
                  <div className="flex flex-col gap-1.5 px-3 py-2.5">
                     <span>Bound project</span>
                     <span className="text-xs text-muted-foreground">
                        {say({ vi: 'Không bắt buộc. Để trống thì bot là bot thư mục độc lập.', en: 'Optional. Leave unset to keep this bot as a standalone folder bot.' })}
                     </span>
                     <select aria-label="Bound project" className={cn(field, 'self-start')} value={typeof bound === 'object' ? bound.path : (bot.project ?? '')} onChange={(event) => update({ project: event.target.value })}>
                        <option value="">{say({ vi: 'Không có dự án', en: 'No project' })}</option>
                        {repos.map((repo) => (
                           <option key={repo.id} value={repo.path}>
                              {repoLabel(repos, repo)}
                           </option>
                        ))}
                        {bot.project && typeof bound !== 'object' && (
                           <option value={bot.project}>{bound === 'ambiguous' ? `${say({ vi: 'Không rõ', en: 'Ambiguous' })}: ${bot.project}` : bot.project}</option>
                        )}
                     </select>
                  </div>
               </Group>
               <Group title="Schedule">
                  <Row icon={<Eye />} label="Look around" value={look?.short} onOpen={() => setPage({ name: 'look' })}>
                     <Switch on={bot.look.on} label="Look around" onChange={(on) => update({ look: { on } })} />
                  </Row>
                  <Row icon={<Moon />} label={say({ vi: 'Dọn trí nhớ', en: 'Memory upkeep' })} value={`${say({ vi: 'Mỗi ngày', en: 'Every day' })} ${bot.tidy.at}`} onOpen={() => setPage({ name: 'tidy' })}>
                     <Switch on={bot.tidy.on} label="Memory upkeep" onChange={(on) => update({ tidy: { on } })} />
                  </Row>
               </Group>
               <Group title="Items">
                  <Row icon={<Hourglass />} label="Stale after">
                     <select aria-label="Stale after" className={field} value={bot.itemsStaleDays} onChange={(event) => update({ itemsStaleDays: Number(event.target.value) })}>
                        {[3, 5, 7, 14].map((days) => (
                           <option key={days} value={days}>
                              {days} {say({ vi: 'ngày', en: 'days' })}
                           </option>
                        ))}
                        <option value={3650}>{say({ vi: 'Không bao giờ', en: 'Never' })}</option>
                     </select>
                  </Row>
               </Group>
               <Group title="Soul and memory">
                  <Row icon={<Smile />} label="Soul" onOpen={() => setPage({ name: 'doc', file: 'SOUL.md' })} />
                  <Row
                     icon={<Brain />}
                     label="Memory"
                     value={memoryFiles ? say({ vi: `${memoryFiles.length} file`, en: `${memoryFiles.length} file${memoryFiles.length === 1 ? '' : 's'}` }) : undefined}
                     onOpen={() => setPage({ name: 'memory' })}
                  />
               </Group>
               <Group title="Access">
                  <Row icon={<Plug />} label="Connectors" value={say({ vi: 'Chưa có', en: 'None' })} onOpen={onConnectors} />
                  <Row icon={<Users />} label="Who can ask" value={say({ vi: 'Chỉ bạn', en: 'Only you' })} />
                  <Row icon={<Wrench />} label="Tools" value={String(TOOLS.length)} onOpen={() => setPage({ name: 'tools' })} />
                  <Row icon={<BookOpen />} label="Skills" value={String(SKILLS.length)} onOpen={() => setPage({ name: 'skills' })} />
               </Group>
               <Group>
                  <Row icon={<Share2 />} label="Sharing" value={shared ? say({ vi: 'Đã chép link', en: 'Link copied' }) : say({ vi: 'Chép link template', en: 'Copy template link' })} onOpen={share} />
               </Group>
            </>
         )}
         {page.name === 'picture' && <PicturePage bot={bot} onDone={main} />}
         {page.name === 'agent' && <AgentPage bot={bot} update={update} />}
         {page.name === 'look' && (
            <div className="flex flex-col gap-2">
               <label className="flex items-center gap-2">
                  <Switch on={bot.look.on} label="Look around" onChange={(on) => update({ look: { on } })} />
                  Look around
                  {bot.look.failures > 0 && <span className="text-2xs text-destructive">{say({ vi: `${bot.look.failures} lần lỗi liền`, en: `${bot.look.failures} failures in a row` })}</span>}
               </label>
               <select aria-label="Look around every" className={field} value={bot.look.every} onChange={(event) => update({ look: { every: event.target.value } })}>
                  {LOOK_EVERY.map((every) => (
                     <option key={every.value} value={every.value}>
                        {say(every)}
                     </option>
                  ))}
               </select>
               <label className="flex items-center gap-2">
                  <input type="checkbox" checked={bot.look.weekdaysOnly} onChange={(event) => update({ look: { weekdaysOnly: event.target.checked } })} />
                  {say({ vi: 'Chỉ ngày thường', en: 'Weekdays only' })}
               </label>
               <textarea
                  defaultValue={bot.look.focus}
                  onBlur={(event) => update({ look: { focus: event.target.value } })}
                  placeholder={say({ vi: 'Tìm gì (để trống: mọi thứ đang chờ bạn)', en: 'Look for (empty: anything waiting on you)' })}
                  className="min-h-16 rounded-md border border-border bg-transparent p-2"
               />
            </div>
         )}
         {page.name === 'tidy' && (
            <div className="flex flex-col gap-2">
               <div className="flex items-center gap-2">
                  <Switch on={bot.tidy.on} label="Memory upkeep" onChange={(on) => update({ tidy: { on } })} />
                  <span className="flex-1">{say({ vi: 'Mỗi ngày lúc', en: 'Every day at' })}</span>
                  <input type="time" aria-label="Memory upkeep at" className={field} value={bot.tidy.at} onChange={(event) => update({ tidy: { at: event.target.value } })} />
                  <Button className="h-7" onClick={() => void api.bots.tidyNow(bot.id).then(refreshBots, showProblem)}>
                     {say({ vi: 'Dọn ngay', en: 'Tidy now' })}
                  </Button>
               </div>
               {bot.tidy.lastError && (
                  <div className="text-xs text-destructive">
                     {say({ vi: 'Lần dọn trước bị bỏ: ', en: 'The last tidy-up was refused: ' })}
                     {bot.tidy.lastError}
                  </div>
               )}
               <Changes bot={bot} />
            </div>
         )}
         {page.name === 'memory' && (
            <Group>
               {(docs ?? []).map((file) => (
                  <Row key={file} icon={<Brain />} label={file} onOpen={() => setPage({ name: 'doc', file })} />
               ))}
            </Group>
         )}
         {page.name === 'doc' && <DocPage key={page.file} bot={bot} file={page.file} />}
         {page.name === 'tools' && (
            <Group>
               {TOOLS.map((tool) => (
                  <Row key={tool} icon={<Wrench />} label={tool} />
               ))}
            </Group>
         )}
         {page.name === 'skills' && (
            <Group>
               {SKILLS.map((skill) => (
                  <Row key={skill} icon={<BookOpen />} label={`flowie skills get ${skill}`} />
               ))}
            </Group>
         )}
      </div>
   );
}

// Agent, model and effort, and permissions, as lists that fit the column; the models are the agent's own list.
// VI: Agent, model và effort, và quyền, dạng danh sách vừa cột; model là danh sách của chính agent.
function AgentPage({ bot, update }: { bot: BotView; update: (change: Record<string, unknown>) => void }) {
   const say = useSay();
   const [models, setModels] = useState<ChatModel[]>();
   useEffect(() => {
      setModels(undefined);
      void api.bots.models(bot.agent).then((all) => setModels(all.find(({ agent }) => agent === bot.agent)?.models ?? []), () => setModels([]));
   }, [bot.agent]);
   const picked = models?.find(({ value }) => value === (bot.model ?? 'default'));
   const choice = (on: boolean) => cn('flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-foreground/6', on && 'bg-foreground/8 font-medium', ring);
   return (
      <div className="flex flex-col gap-3" data-agent-settings>
         <Group title="Agent">
            <div className="flex flex-col p-1">
               {(['claude', 'codex', 'antigravity'] as AgentId[]).map((agent) => (
                  <button key={agent} type="button" className={choice(bot.agent === agent)} onClick={() => agent !== bot.agent && maySwitch(bot, agent) && update({ agent, model: '', effort: '' })}>
                     <AgentLogo agent={agent} />
                     <span className="flex-1">{AGENT_NAMES[agent]}</span>
                     {bot.agent === agent && <Check className="size-3.5" />}
                  </button>
               ))}
            </div>
         </Group>
         <Group title="Model">
            <div className="flex flex-col p-1">
               {models === undefined && <span className="px-2 py-1 text-xs text-muted-foreground">…</span>}
               {models?.map(({ value, label }) => (
                  <button key={value} type="button" className={choice((bot.model ?? 'default') === value)} onClick={() => update({ model: value === 'default' ? '' : value, effort: '' })}>
                     <span className="flex-1">{label}</span>
                     {(bot.model ?? 'default') === value && <Check className="size-3.5" />}
                  </button>
               ))}
            </div>
         </Group>
         {!!picked?.efforts?.length && (
            <Group title="Effort">
               <div className="flex flex-col p-1">
                  {['', ...picked.efforts].map((value) => (
                     <button key={value || 'default'} type="button" className={choice((bot.effort ?? '') === value)} onClick={() => update({ effort: value })}>
                        <span className="flex-1">{value || say({ vi: 'Mặc định', en: 'Default' })}</span>
                        {(bot.effort ?? '') === value && <Check className="size-3.5" />}
                     </button>
                  ))}
               </div>
            </Group>
         )}
         <Group title="Permissions">
            <div className="flex flex-col p-1">
               {PERMISSIONS.map((one) => (
                  <button key={one.value || 'settings'} type="button" className={choice((bot.permissionMode ?? '') === one.value)} onClick={() => update({ permissionMode: one.value })}>
                     <span className="flex-1">{say(one)}</span>
                     {!one.value && <span className="rounded border border-border px-1 text-2xs text-muted-foreground">Default</span>}
                     {(bot.permissionMode ?? '') === one.value && <Check className="size-3.5" />}
                  </button>
               ))}
            </div>
         </Group>
      </div>
   );
}

// What an owner typed and has not saved, kept while they look at another page. VI: Phần chủ bot đã gõ mà chưa lưu, được giữ khi họ xem trang khác.
const drafts = new Map<string, { text: string; version: string }>();

// One soul or memory file: read here, and changed after Edit. When the bot changed the file meanwhile nothing is
// written; the typed text stays, and the file as it is now can be shown above it before saving again.
// VI: Một file linh hồn hay trí nhớ: đọc ở đây, và sửa sau khi bấm Sửa. Nếu trong lúc đó bot đã đổi file thì không ghi gì;
// VI: chữ đã gõ được giữ, và có thể hiện file hiện giờ ở phía trên trước khi lưu lại.
function DocPage({ bot, file }: { bot: BotView; file: string }) {
   const say = useSay();
   const key = `${bot.id}/${file}`;
   const [saved, setSaved] = useState<{ text: string; version: string }>();
   const [draft, setDraft] = useState(drafts.get(key));
   const [conflict, setConflict] = useState(false);
   const [newer, setNewer] = useState<string>();
   const [busy, setBusy] = useState(false);
   const load = () => api.bots.readDoc(bot.id, file);
   useEffect(() => void load().then(setSaved, showProblem), [key]);
   const type = (next?: { text: string; version: string }) => {
      if (next) drafts.set(key, next);
      else drafts.delete(key);
      setDraft(next);
   };
   const leave = () => {
      type(undefined);
      setConflict(false);
      setNewer(undefined);
   };
   const save = () => {
      if (!draft || busy) return;
      setBusy(true);
      void api.bots
         .writeDoc(bot.id, file, draft.text, draft.version)
         .then(async (done) => {
            if (done.conflict) return setConflict(true);
            setSaved(await load());
            leave();
            void refreshBots();
         })
         .catch(showProblem)
         .finally(() => setBusy(false));
   };
   // The next save goes over the version shown here. VI: Lần lưu kế tiếp đè lên phiên bản hiện ở đây.
   const showNewer = () =>
      void load().then((now) => {
         setNewer(now.text);
         setSaved(now);
         setConflict(false);
         const typed = drafts.get(key);
         if (typed) type({ ...typed, version: now.version });
      }, showProblem);
   return (
      <div className="flex flex-col gap-2" data-doc={file}>
         {conflict && (
            <div role="alert" className="flex flex-col gap-2 rounded-md border border-border px-2.5 py-2">
               {say({ vi: 'File đã đổi từ lúc bạn mở nên chưa lưu. Phần bạn gõ vẫn còn.', en: 'The file changed since you opened it, so nothing was saved. What you typed is still here.' })}
               <Button className="h-7 self-start" onClick={showNewer}>
                  {say({ vi: 'Xem bản hiện tại', en: 'Show the current file' })}
               </Button>
            </div>
         )}
         {newer !== undefined && (
            <>
               <span className="text-xs text-muted-foreground">
                  {say({ vi: 'File hiện tại. Lưu sẽ thay nó bằng phần bên dưới.', en: 'The file as it is now. Saving replaces it with the text below.' })}
               </span>
               <pre aria-label={say({ vi: 'File hiện tại', en: 'The current file' })} className="max-h-48 overflow-auto rounded-md border border-border p-2 font-mono text-[12.5px] whitespace-pre-wrap select-text">
                  {newer}
               </pre>
            </>
         )}
         {draft ? (
            <textarea
               autoFocus
               aria-label={file}
               spellCheck={false}
               value={draft.text}
               readOnly={busy}
               onChange={(event) => type({ ...draft, text: event.target.value })}
               onKeyDown={(event) => {
                  if (event.key !== 's' || !(event.ctrlKey || event.metaKey)) return;
                  event.preventDefault();
                  save();
               }}
               className={cn('h-96 resize-y rounded-md border border-border bg-transparent p-2 font-mono text-[12.5px]', ring)}
            />
         ) : (
            <pre aria-label={file} className="max-h-96 min-h-24 overflow-auto rounded-md border border-border p-2 font-mono text-[12.5px] whitespace-pre-wrap select-text">
               {saved?.text ?? '…'}
            </pre>
         )}
         {draft && (
            <span className="text-xs text-muted-foreground">
               {say({ vi: 'Lưu rồi thì không hoàn tác được. Chat đang mở có thể dùng nội dung cũ cho tới khi mở lại.', en: 'A saved change cannot be undone. Chats already open may keep the earlier text until they open again.' })}
            </span>
         )}
         <div className="flex justify-end gap-2">
            {draft ? (
               <>
                  <Button className="h-7" onClick={leave}>
                     {say({ vi: 'Huỷ', en: 'Cancel' })}
                  </Button>
                  <Button className="h-7" disabled={busy || conflict} onClick={save}>
                     {say({ vi: 'Lưu', en: 'Save' })}
                  </Button>
               </>
            ) : (
               <>
                  <Button className="h-7" onClick={() => openContentTab(`bot::${bot.folder}`, { contentType: 'file', path: file })}>
                     {say({ vi: 'Mở trong Files', en: 'Open in Files' })}
                  </Button>
                  <Button className="h-7" disabled={!saved} onClick={() => void load().then((now) => (setSaved(now), type(now)), showProblem)}>
                     {say({ vi: 'Sửa', en: 'Edit' })}
                  </Button>
               </>
            )}
         </div>
      </div>
   );
}

// The bot's picture, changed only when Save is pressed. VI: Ảnh của bot, chỉ đổi khi bấm Lưu.
function PicturePage({ bot, onDone }: { bot: BotView; onDone: () => void }) {
   const say = useSay();
   const [picture, setPicture] = useState({ mascot: bot.picture?.mascot ?? 0, color: bot.picture?.color ?? PICTURE_COLORS[0].value });
   const [image, setImage] = useState(bot.pictureUrl);
   const [busy, setBusy] = useState(false);
   const paste = (event: React.ClipboardEvent) => {
      const file = [...event.clipboardData.files].find((one) => one.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      void squareImage(file).then(setImage, () => {});
   };
   const save = () => {
      setBusy(true);
      void api.bots
         .setPicture(bot.id, image ? { ...picture, image } : picture)
         .then(refreshBots)
         .then(onDone, showProblem)
         .finally(() => setBusy(false));
   };
   return (
      <div className="flex flex-col gap-2" onPaste={paste} data-picture-page>
         <PicturePicker picture={picture} image={image} onPicture={(next) => (setPicture(next), setImage(undefined))} onImage={setImage} />
         <Button className="h-7 self-end" disabled={busy} onClick={save}>
            {say({ vi: 'Lưu', en: 'Save' })}
         </Button>
      </div>
   );
}

// MEMORY.md's recent changes (tidy-ups, forgets and undos), each undoable once.
// VI: Các thay đổi gần đây của MEMORY.md (dọn, quên và hoàn tác), mỗi cái hoàn tác được một lần.
function Changes({ bot }: { bot: BotView }) {
   const changes = bot.memoryChanges;
   if (!changes.length) return null;
   return (
      <div className="flex max-h-56 flex-col gap-1 overflow-y-auto" data-memory-changes>
         {changes.map((change) => (
            <div key={change.id} className="flex items-start gap-2 text-xs">
               <span className="w-24 shrink-0 text-muted-foreground">
                  {change.by} · {shortTimeAgo(change.at)}
               </span>
               <span className="min-w-0 flex-1">
                  {change.edit && (
                     <div className="truncate">
                        {change.edit.file} <span className="text-muted-foreground">+{change.edit.added} −{change.edit.removed}</span>
                     </div>
                  )}
                  {change.added.map((line) => (
                     <div key={`+${line}`} className="truncate text-agent-done">
                        + {line}
                     </div>
                  ))}
                  {change.removed.map((line) => (
                     <div key={`-${line}`} className="truncate text-muted-foreground line-through">
                        − {line}
                     </div>
                  ))}
               </span>
               {change.undoable && change.by !== 'undo' && (
                  <button
                     type="button"
                     aria-label="Undo"
                     title="Undo"
                     className={cn('rounded p-0.5 text-muted-foreground hover:text-foreground', ring)}
                     onClick={() =>
                        void api.bots.undoMemory(bot.id, change.id).then(refreshBots, showProblem)
                     }
                  >
                     <Undo2 className="size-3.5" />
                  </button>
               )}
            </div>
         ))}
      </div>
   );
}
