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
import type { BotView, LookEvery } from '../ai/bot-types';
import type { AgentId, ChatModel, ChatPermissionMode } from '../ai/types';
import { BotTile } from './BotTile';
import { api } from './api';
import { refreshBots } from './bot-store';
import { linkOf } from './NewBot';
import { AGENT_NAMES, showProblem, useApp, useSay } from './store';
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
const SKILLS = ['orchestration', 'theme'];

type Page = { name: 'main' } | { name: 'agent' } | { name: 'look' } | { name: 'tidy' } | { name: 'memory' } | { name: 'doc'; file: string } | { name: 'tools' } | { name: 'skills' };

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
   const memoryFiles = bot.docs?.filter((file) => file !== 'SOUL.md');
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
                  <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-8" />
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
                     <select aria-label="Bound project" className={cn(field, 'self-start')} value={bot.project ?? ''} onChange={(event) => update({ project: event.target.value })}>
                        <option value="">{say({ vi: 'Không có dự án', en: 'No project' })}</option>
                        {listings.map(({ repo }) => (
                           <option key={repo.id} value={repo.displayName}>
                              {repo.displayName}
                           </option>
                        ))}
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
               <Changes bot={bot} file="MEMORY.md" />
            </div>
         )}
         {page.name === 'memory' && (
            <Group>
               {(bot.docs ?? ['MEMORY.md']).filter((file) => file !== 'SOUL.md').map((file) => (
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
                  <button key={agent} type="button" className={choice(bot.agent === agent)} onClick={() => update({ agent, model: '', effort: '' })}>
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

// One soul or memory file, edited in place: Save writes it through the daemon with the version it was read with, so
// a file the bot changed meanwhile is not overwritten; its changes below can be undone.
// VI: Một file linh hồn hay trí nhớ, sửa tại chỗ: Save ghi qua daemon kèm phiên bản lúc đọc, để file bot đã đổi trong lúc
// VI: đó không bị ghi đè; các thay đổi bên dưới hoàn tác được.
function DocPage({ bot, file }: { bot: BotView; file: string }) {
   const say = useSay();
   const [doc, setDoc] = useState<{ text: string; version: string }>();
   const [text, setText] = useState('');
   const [busy, setBusy] = useState(false);
   const load = () =>
      void api.bots.readDoc(bot.id, file).then((read) => {
         setDoc(read);
         setText(read.text);
      }, showProblem);
   useEffect(load, [file]);
   const save = () => {
      if (!doc || busy) return;
      setBusy(true);
      void api.bots
         .writeDoc(bot.id, file, text, doc.version)
         .then((read) => {
            setDoc(read);
            setText(read.text);
            refreshBots();
         }, showProblem)
         .finally(() => setBusy(false));
   };
   return (
      <div className="flex flex-col gap-2" data-doc={file}>
         <textarea
            aria-label={file}
            value={text}
            disabled={!doc}
            onChange={(event) => setText(event.target.value)}
            className="min-h-64 rounded-md border border-border bg-transparent p-2 font-mono text-[12.5px]"
         />
         <div className="flex justify-end gap-2">
            <Button className="h-7" disabled={!doc || text === doc.text || busy} onClick={() => doc && setText(doc.text)}>
               {say({ vi: 'Bỏ thay đổi', en: 'Discard' })}
            </Button>
            <Button primary className="h-7" disabled={!doc || text === doc.text || busy} onClick={save}>
               {say({ vi: 'Lưu', en: 'Save' })}
            </Button>
         </div>
         <Changes bot={bot} file={file} onUndone={load} />
      </div>
   );
}

// A file's recent changes (tidy-ups, forgets, the owner's edits and undos), each undoable once.
// VI: Các thay đổi gần đây của một file (dọn, quên, chủ sửa và hoàn tác), mỗi cái hoàn tác được một lần.
function Changes({ bot, file, onUndone }: { bot: BotView; file: string; onUndone?: () => void }) {
   const changes = bot.memoryChanges.filter((change) => (change.file ?? 'MEMORY.md') === file);
   if (!changes.length) return null;
   return (
      <div className="flex max-h-56 flex-col gap-1 overflow-y-auto" data-memory-changes>
         {changes.map((change) => (
            <div key={change.id} className="flex items-start gap-2 text-xs">
               <span className="w-24 shrink-0 text-muted-foreground">
                  {change.by} · {shortTimeAgo(change.at)}
               </span>
               <span className="min-w-0 flex-1">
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
                        void api.bots.undoMemory(bot.id, change.id).then(() => {
                           refreshBots();
                           onUndone?.();
                        }, showProblem)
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
