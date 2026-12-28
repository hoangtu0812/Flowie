// Settings › Agents (DTD-1796, DTD-1826), after Orca's page: how agents open, what a new one starts with, the agents
// here with their own choices, those that can be added, their CLI updates, saved chats, and this computer.
// VI: Settings › Agent (DTD-1796, DTD-1826), theo trang của Orca: agent mở bằng gì, agent mới bắt đầu với gì, các agent
// VI: trên máy cùng lựa chọn riêng, agent có thể cài thêm, cập nhật CLI, chat đã lưu, và máy này.
import { ChevronDown, Copy, ExternalLink, FolderOpen, Pencil, Plus, RefreshCw, Trash2, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AWAKE, CLI_UPDATES, isNewer, OPENS, START_PERMISSIONS, type AgentChoice, type OpensIn, type StartPermission } from '../ai/agent-settings';
import { commandWords, customId, isCustom, MOST_CUSTOM, type CustomAgent } from '../ai/custom-agent';
import type { AgentAccount, AgentId, AgentInfo, ChatModel } from '../ai/types';
import { api } from './api';
import { effortLabel, modesOf } from './chat/Composer';
import { CARD, FIELD, Heading, Row, ROW, Segments, Switch, withCode, type Words } from './settings-ui';
import { agentSettings, detectAgents, setAgentSettings, setDefaultAgent, showProblem, useApp, useSay } from './store';
import { play } from './sound';
import { AgentLogo, Button, cn, IconButton } from './ui';

export const AGENTS_TEXT = {
   openAs: { vi: 'Mở agent bằng', en: 'Open agents as' },
   openAsAbout: { vi: 'Áp dụng cho agent mới mở. Đổi riêng từng agent ở danh sách bên dưới.', en: 'For agents you open from now on. Change one agent in the list below.' },
   chat: { vi: 'Chat', en: 'Chat' },
   chatAbout: { vi: 'Khung chat của Flowie: thẻ xin quyền, diff, hàng đợi.', en: 'Flowie’s chat: permission cards, diffs, a queue.' },
   terminal: { vi: 'Terminal', en: 'Terminal' },
   terminalAbout: { vi: 'Màn hình dòng lệnh của chính agent.', en: 'The agent’s own command line.' },
   fresh: { vi: 'Agent mới', en: 'New agents' },
   freshAbout: { vi: 'Lựa chọn ban đầu của chat và worktree mới.', en: 'What new chats and worktrees start with.' },
   default: { vi: 'Agent mặc định', en: 'Default agent' },
   defaultAbout: { vi: 'Create worktree và New chat chọn sẵn agent này.', en: 'Create worktree and New chat start with it.' },
   permission: { vi: 'Quyền mặc định', en: 'Default permissions' },
   permissionAbout: { vi: 'Full access không chọn được làm mặc định; bật riêng trong từng chat khi cần.', en: 'Full access cannot be a default; turn it on in one chat when you need it.' },
   installed: { vi: 'Đã cài', en: 'Installed' },
   installedAbout: { vi: 'Tắt một agent thì ẩn khỏi menu; chat cũ vẫn giữ.', en: 'An agent turned off leaves the menus; its chats are kept.' },
   none: { vi: 'Chưa tìm thấy agent nào.', en: 'No agent was found.' },
   refresh: { vi: 'Làm mới', en: 'Refresh' },
   checking: { vi: 'Đang kiểm tra…', en: 'Checking…' },
   signInKnownOnce: { vi: 'Đăng nhập: biết khi mở chat', en: 'Sign-in: known once a chat runs' },
   signedIn: { vi: 'Đã đăng nhập', en: 'Signed in' },
   flowieMcpSetUp: { vi: 'Flowie MCP đã cài', en: 'Flowie MCP set up' },
   flowieMcpNotSet: { vi: 'Chưa cài Flowie MCP', en: 'Flowie MCP not set up' },
   tag: { vi: 'Mặc định', en: 'Default' },
   follow: { vi: 'Theo mặc định', en: 'As default' },
   use: { vi: 'Dùng', en: 'Use' },
   opens: { vi: 'Mở bằng', en: 'Open as' },
   details: { vi: 'Chi tiết', en: 'Details' },
   permissions: { vi: 'Quyền', en: 'Permissions' },
   modelAndEffort: { vi: 'Model và effort', en: 'Model and effort' },
   modelAbout: { vi: 'Chat mới dùng lựa chọn này; chat cũ giữ lựa chọn của nó.', en: 'New chats use this; older chats keep their own.' },
   model: { vi: 'Model', en: 'Model' },
   effort: { vi: 'Effort', en: 'Effort' },
   command: { vi: 'Lệnh cập nhật', en: 'Update command' },
   look: { vi: 'Kiểm tra bản mới', en: 'Check for a new version' },
   latest: { vi: 'Đang là bản mới nhất.', en: 'This is the newest version.' },
   unknown: { vi: 'Không biết bản mới nhất.', en: 'The newest version is not known.' },
   update: { vi: 'Cập nhật', en: 'Update' },
   updating: { vi: 'Đang cập nhật…', en: 'Updating…' },
   more: { vi: 'Có thể cài thêm', en: 'Available to install' },
   moreAbout: { vi: 'Flowie chỉ hiện lệnh; bạn tự chạy.', en: 'Flowie only shows the command; you run it.' },
   notInstalled: { vi: 'Chưa cài', en: 'Not installed' },
   copy: { vi: 'Chép lệnh', en: 'Copy command' },
   copied: { vi: 'Đã chép', en: 'Copied' },
   guide: { vi: 'Hướng dẫn cài', en: 'How to install' },
   custom: { vi: 'Agent ACP tự thêm', en: 'Your own ACP agents' },
   customAbout: {
      vi: 'Thêm agent khác nói Agent Client Protocol bằng lệnh chạy của nó, ví dụ `gemini --experimental-acp`. Agent chỉ chạy trong chat, với quyền của bạn trên máy này.',
      en: 'Add another agent that speaks the Agent Client Protocol by its command, such as `gemini --experimental-acp`. It runs in chats only, with your own rights on this computer.',
   },
   customName: { vi: 'Tên', en: 'Name' },
   customCommand: { vi: 'Lệnh chạy ACP', en: 'ACP command' },
   add: { vi: 'Thêm agent', en: 'Add agent' },
   save: { vi: 'Lưu', en: 'Save' },
   cancel: { vi: 'Hủy', en: 'Cancel' },
   edit: { vi: 'Sửa', en: 'Edit' },
   remove: { vi: 'Xóa', en: 'Remove' },
   notFound: { vi: 'Không tìm thấy lệnh này trên máy', en: 'This command was not found on this computer' },
   sounds: { vi: 'Âm báo', en: 'Sounds' },
   soundsAbout: { vi: 'Khi Flowie đang ở phía trước và agent đó không ở ô đang dùng. Flowie ở nền thì vẫn dùng thông báo của máy.', en: 'While Flowie is in front and that agent is not in the tile in use. Behind other windows, the computer’s notifications tell you instead.' },
   soundNeeds: { vi: 'Kêu khi agent cần bạn', en: 'Sound when an agent needs you' },
   soundNeedsAbout: { vi: 'Xin quyền, kế hoạch chờ duyệt, câu hỏi.', en: 'Permission requests, plans to review, questions.' },
   soundDone: { vi: 'Kêu khi agent xong lượt', en: 'Sound when an agent finishes' },
   soundDoneAbout: { vi: 'Cả khi lượt bị lỗi. Nhiều agent xong cùng lúc chỉ kêu một lần.', en: 'Also when the turn failed. Agents that finish together sound once.' },
   listen: { vi: 'Nghe thử', en: 'Listen' },
   cli: { vi: 'Cập nhật CLI của agent', en: 'Agent CLI updates' },
   whenNew: { vi: 'Khi có bản mới', en: 'When a new version is out' },
   whenNewAbout: {
      vi: 'Nhắc: báo ở dòng agent. Tự cập nhật: chạy lệnh cập nhật của chính agent khi không có agent nào đang làm. Flowie không xem được bản mới của Antigravity.',
      en: 'Remind: says so in the agent’s row. Automatic: runs the agent’s own update command while no agent is working. Flowie cannot see new Antigravity versions.',
   },
   off: { vi: 'Tắt', en: 'Off' },
   remind: { vi: 'Nhắc', en: 'Remind' },
   auto: { vi: 'Tự cập nhật', en: 'Automatic' },
   history: { vi: 'Lịch sử chat', en: 'Chat history' },
   deleteChats: { vi: 'Xóa chat cùng workspace', en: 'Delete chats with their workspace' },
   deleteChatsAbout: { vi: 'Xóa worktree thì xóa luôn chat Flowie của nó, không khôi phục được. Tắt thì chat vẫn nằm trên máy.', en: 'Deleting a worktree also deletes its Flowie chats for good. Off keeps them on this computer.' },
   size: { vi: 'Dung lượng', en: 'Size' },
   openFolder: { vi: 'Mở thư mục', en: 'Open folder' },
   machine: { vi: 'Máy này', en: 'This computer' },
   awake: { vi: 'Giữ máy thức', en: 'Keep the computer awake' },
   awakeAbout: { vi: 'Khi agent chạy: máy không tự ngủ cho tới khi mọi lượt xong. Chỉ có tác dụng khi Flowie đang mở.', en: 'While agents run: the computer does not sleep by itself until every turn ends. Works while Flowie is open.' },
   whileAgents: { vi: 'Khi agent chạy', en: 'While agents run' },
   always: { vi: 'Luôn', en: 'Always' },
   screen: { vi: 'Giữ cả màn hình sáng', en: 'Keep the screen on too' },
   screenAbout: { vi: 'Áp dụng cùng lúc với lựa chọn ở trên.', en: 'Goes with the choice above.' },
   hooks: { vi: 'Trạng thái agent trong terminal', en: 'Agent status in terminals' },
   hooksAbout: { vi: 'Dùng hook của Claude Code và Codex để biết agent đang chạy hay chờ bạn, và để nối lại phiên. Áp dụng cho terminal mở sau đó.', en: 'Uses the hooks of Claude Code and Codex to see whether an agent works or waits for you, and to resume its session. For terminals opened from then on.' },
   nameTabs: { vi: 'Tự đặt tên tab', en: 'Name tabs automatically' },
   nameTabsAbout: { vi: 'Tên tab chat lấy từ yêu cầu gần nhất.', en: 'A chat tab is named after your latest request.' },
   cache: { vi: 'Đếm giờ prompt cache', en: 'Prompt cache timer' },
   cacheAbout: { vi: 'Hiện thời gian còn lại trước khi chat Claude phải đọc lại từ đầu, tốn nhiều token hơn.', en: 'Shows how long until a Claude chat must be read anew, which costs more tokens.' },
} satisfies Record<string, Words>;
const T = AGENTS_TEXT;
const LOGIN: Partial<Record<AgentId, string>> = { antigravity: 'agy' };

type Models = { agent: AgentId; models: ChatModel[]; effort: string };

export function AgentSettingsPage() {
   const say = useSay();
   const agents = useApp((state) => state.agents);
   const saved = useApp((state) => state.settings);
   const settings = agentSettings();
   const change = (value: Parameters<typeof setAgentSettings>[0]) => void setAgentSettings(value).catch(showProblem);
   const [accounts, setAccounts] = useState<Partial<Record<AgentId, AgentAccount>>>({});
   const [models, setModels] = useState<Models[]>([]);
   const [size, setSize] = useState<number>();
   const [refreshing, setRefreshing] = useState(false);
   const here = agents.filter(({ id, installed }) => installed && !isCustom(id));
   const missing = agents.filter(({ id, installed }) => !installed && !isCustom(id));

   // Each installed agent is asked about its account and models once the section opens; slow agents fill in later.
   // VI: Mỗi agent đã cài được hỏi về tài khoản và model khi mục mở; agent chậm thì điền sau.
   useEffect(() => {
      void api.models().then(setModels, () => {});
      for (const { id, installed } of agents) {
         if (!installed || isCustom(id)) continue;
         void api.agents.inspect(id).then((account) => setAccounts((before) => ({ ...before, [id]: account })), () => {});
         void api.models(id).then(([one]) => one && setModels((before) => before.map((old) => (old.agent === id ? one : old))), () => {});
      }
   }, [agents]);
   useEffect(() => void api.agents.chatSize().then(setSize, () => {}), []);

   const refresh = () => {
      setRefreshing(true);
      void detectAgents().finally(() => setRefreshing(false));
   };
   return (
      <>
         <Heading title={say(T.openAs)} about={say(T.openAsAbout)} />
         <div role="radiogroup" aria-label={say(T.openAs)} className="grid grid-cols-2 gap-3">
            {OPENS.map((one) => (
               <button
                  key={one}
                  type="button"
                  role="radio"
                  aria-checked={settings.opens === one}
                  onClick={() => change({ opens: one })}
                  className={cn(
                     'flex flex-col gap-2 rounded-[10px] border p-3 text-left hover:bg-foreground/4',
                     settings.opens === one ? 'border-primary' : 'border-border'
                  )}
               >
                  <Preview way={one} />
                  <span>
                     <b>{say(T[one])}</b>
                     <span className="block text-xs text-muted-foreground">{say(one === 'chat' ? T.chatAbout : T.terminalAbout)}</span>
                  </span>
               </button>
            ))}
         </div>

         <Heading title={say(T.fresh)} about={say(T.freshAbout)} />
         <div className={CARD}>
            <Row title={say(T.default)} about={say(T.defaultAbout)}>
               <select
                  aria-label={say(T.default)}
                  value={saved?.defaultAgent ?? ''}
                  onChange={({ target }) => void setDefaultAgent(target.value as AgentId).catch(showProblem)}
                  className={FIELD}
               >
                  {!saved?.defaultAgent && <option value="">—</option>}
                  {agents.filter(({ id, installed }) => (installed && !settings.each[id]?.off) || id === saved?.defaultAgent).map(({ id, name }) => (
                     <option key={id} value={id}>{name}</option>
                  ))}
               </select>
            </Row>
            <Row title={say(T.permission)} about={say(T.permissionAbout)}>
               <select
                  aria-label={say(T.permission)}
                  value={settings.permission}
                  onChange={({ target }) => change({ permission: target.value as StartPermission })}
                  className={FIELD}
               >
                  {START_PERMISSIONS.map((one) => (
                     <option key={one} value={one}>{modesOf('claude')[one].label}</option>
                  ))}
               </select>
            </Row>
         </div>

         <Heading title={say(T.installed)} count={here.length} about={say(here.length ? T.installedAbout : T.none)}>
            <Button className="h-7" disabled={refreshing} onClick={refresh}>
               <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} />
               {say(T.refresh)}
            </Button>
         </Heading>
         {here.length > 0 && (
            <div className={CARD}>
               {here.map((agent) => (
                  <AgentRow key={agent.id} agent={agent} account={accounts[agent.id]} list={models.find((one) => one.agent === agent.id)} />
               ))}
            </div>
         )}

         {missing.length > 0 && (
            <>
               <Heading title={say(T.more)} about={say(T.moreAbout)} />
               <div className={CARD}>
                  {missing.map((agent) => (
                     <Missing key={agent.id} agent={agent} />
                  ))}
               </div>
            </>
         )}

         <CustomAgents />

         <Heading title={say(T.sounds)} about={say(T.soundsAbout)} />
         <div className={CARD}>
            {([['soundNeeds', T.soundNeeds, T.soundNeedsAbout, 'needs'], ['soundDone', T.soundDone, T.soundDoneAbout, 'done']] as const).map(([key, title, about, kind]) => (
               <Row key={key} title={say(title)} about={say(about)}>
                  <Button className="h-7" onClick={() => play(kind)}>
                     <Volume2 className="size-3.5" />
                     {say(T.listen)}
                     <span className="sr-only">{say(title)}</span>
                  </Button>
                  <Switch on={settings[key]} label={say(title)} onChange={(on) => change({ [key]: on })} />
               </Row>
            ))}
         </div>

         <Heading title={say(T.cli)} />
         <div className={CARD}>
            <Row title={say(T.whenNew)} about={say(T.whenNewAbout)}>
               <Segments label={say(T.whenNew)} value={settings.updates} options={CLI_UPDATES.map((value) => ({ value, label: say(T[value]) }))} onChange={(updates) => change({ updates })} />
            </Row>
         </div>

         <Heading title={say(T.history)} />
         <div className={CARD}>
            <Row title={say(T.deleteChats)} about={say(T.deleteChatsAbout)}>
               <Switch on={settings.deleteChats} label={say(T.deleteChats)} onChange={(deleteChats) => change({ deleteChats })} />
            </Row>
            <Row
               title={say(T.size)}
               about={size === undefined ? say(T.checking) : say({ vi: `Chat Flowie lưu trên máy này: ${megabytes(size)}.`, en: `Flowie chats saved on this computer: ${megabytes(size)}.` })}
            >
               <Button className="h-7" onClick={() => void api.agents.openChatFolder().catch(showProblem)}>
                  <FolderOpen className="size-3.5" />
                  {say(T.openFolder)}
               </Button>
            </Row>
         </div>

         <Heading title={say(T.machine)} />
         <div className={CARD}>
            <Row title={say(T.awake)} about={say(T.awakeAbout)}>
               <Segments
                  label={say(T.awake)}
                  value={settings.awake}
                  options={AWAKE.map((value) => ({ value, label: say(value === 'agents' ? T.whileAgents : T[value]) }))}
                  onChange={(awake) => change({ awake })}
               />
            </Row>
            <Row title={say(T.screen)} about={say(T.screenAbout)}>
               <Switch on={settings.screen} label={say(T.screen)} disabled={settings.awake === 'off'} onChange={(screen) => change({ screen })} />
            </Row>
            <Row title={say(T.hooks)} about={say(T.hooksAbout)}>
               <Switch on={settings.hooks} label={say(T.hooks)} onChange={(hooks) => change({ hooks })} />
            </Row>
            <Row title={say(T.nameTabs)} about={say(T.nameTabsAbout)}>
               <Switch on={settings.nameTabs} label={say(T.nameTabs)} onChange={(nameTabs) => change({ nameTabs })} />
            </Row>
            <Row title={say(T.cache)} about={say(T.cacheAbout)}>
               <Switch on={settings.cacheTimer} label={say(T.cache)} onChange={(cacheTimer) => change({ cacheTimer })} />
            </Row>
         </div>
      </>
   );
}

const megabytes = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${Math.round(bytes / 1024 / 1024)} MB`);

// A small drawing of each way. VI: Hình vẽ nhỏ của từng cách mở.
function Preview({ way }: { way: OpensIn }) {
   return (
      <span aria-hidden className="flex h-16 flex-col justify-center gap-1.5 rounded-md bg-foreground/5 px-3 font-mono text-2xs text-muted-foreground">
         {way === 'chat' ? (
            <>
               <span className="h-3 w-1/2 self-end rounded-full bg-foreground/15" />
               <span className="h-2 w-4/5 rounded-full bg-foreground/10" />
               <span className="h-2 w-3/5 rounded-full bg-foreground/10" />
            </>
         ) : (
            <>
               <span>$ claude</span>
               <span>&gt; Fix the sign-in bug</span>
               <span>● Read auth.ts</span>
            </>
         )}
      </span>
   );
}

function AgentRow({ agent, account, list }: { agent: AgentInfo; account?: AgentAccount; list?: Models }) {
   const say = useSay();
   const { id, name, version, update } = agent;
   const isDefault = useApp((state) => state.settings?.defaultAgent === id);
   const latest = useApp((state) => state.agentVersions[id]);
   const settings = agentSettings();
   const mine = settings.each[id] ?? {};
   const [open, setOpen] = useState(false);
   const [busy, setBusy] = useState<'look' | 'update'>();
   const [looked, setLooked] = useState(false);
   const newer = isNewer(latest, version);
   const set = (value: Partial<AgentChoice>) => {
      const next = Object.fromEntries(Object.entries({ ...mine, ...value }).filter(([, one]) => one !== undefined && one !== false)) as AgentChoice;
      void setAgentSettings({ each: { ...settings.each, [id]: next } }).catch(showProblem);
   };
   const parts = !account
      ? [say(T.checking)]
      : [
           account.signedIn === null
              ? say(T.signInKnownOnce)
              : account.signedIn
                ? say(T.signedIn)
                : say({ vi: `Chưa đăng nhập — chạy \`${LOGIN[id] ?? id}\` để đăng nhập`, en: `Not signed in — run \`${LOGIN[id] ?? id}\` to sign in` }),
           ...(account.plan ? [account.plan] : []),
           say(account.mcp ? T.flowieMcpSetUp : T.flowieMcpNotSet),
        ];
   const run = (what: 'look' | 'update', act: () => Promise<unknown>) => {
      setBusy(what);
      void act().catch(showProblem).finally(() => setBusy(undefined));
   };
   const updateNow = (
      <Button className="h-7" disabled={!!busy} onClick={() => run('update', () => api.agents.update(id))}>
         {say(busy === 'update' ? T.updating : T.update)}
      </Button>
   );
   const model = mine.model ?? 'default';
   const efforts = (list?.models.find(({ value }) => value === model) ?? list?.models[0])?.efforts ?? [];
   const effort = mine.effort ?? list?.effort ?? '';
   return (
      <div data-agent={id}>
         <div className={ROW}>
            <AgentLogo agent={id} className="size-[22px]" />
            <div className={cn('min-w-[180px] flex-1', mine.off && 'opacity-60')}>
               <b>{name}</b> {version && <span className="font-mono text-xs text-muted-foreground">v{version}</span>}{' '}
               {isDefault && <span className="rounded-md bg-foreground/9 px-2 py-0.5 text-xs">{say(T.tag)}</span>}
               <div className="text-xs text-muted-foreground">{withCode(parts.join(' · '))}</div>
               {newer && settings.updates !== 'off' && (
                  <div className="flex items-center gap-1.5 text-[13px]" data-agent-newer>
                     <span className="size-1.5 rounded-full bg-primary" />
                     {say({ vi: `Có bản ${latest}`, en: `Version ${latest} is out` })}
                  </div>
               )}
            </div>
            {newer && settings.updates !== 'off' && updateNow}
            <select
               aria-label={`${say(T.opens)} ${name}`}
               value={mine.opens ?? ''}
               disabled={mine.off}
               onChange={({ target }) => set({ opens: (target.value || undefined) as OpensIn | undefined })}
               className={FIELD}
            >
               <option value="">{say(T.follow)}</option>
               {OPENS.map((one) => (
                  <option key={one} value={one}>{say(T[one])}</option>
               ))}
            </select>
            <Switch on={!mine.off} label={`${say(T.use)} ${name}`} onChange={(on) => set({ off: !on })} />
            <IconButton label={`${say(T.details)} ${name}`} onClick={() => setOpen(!open)}>
               <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
            </IconButton>
         </div>
         {open && (
            <div className="divide-y divide-border border-t border-border bg-foreground/3 pl-8">
               <Row title={say(T.permissions)}>
                  <select
                     aria-label={`${say(T.permissions)} ${name}`}
                     value={mine.permission ?? ''}
                     onChange={({ target }) => set({ permission: (target.value || undefined) as StartPermission | undefined })}
                     className={FIELD}
                  >
                     <option value="">{say(T.follow)}</option>
                     {START_PERMISSIONS.filter((one) => one !== 'auto' || id === 'claude').map((one) => (
                        <option key={one} value={one}>{modesOf(id)[one].label}</option>
                     ))}
                  </select>
               </Row>
               <Row title={say(T.modelAndEffort)} about={say(T.modelAbout)}>
                  <select
                     aria-label={`${say(T.model)} ${name}`}
                     value={model}
                     onChange={({ target }) => {
                        const next = list?.models.find(({ value }) => value === target.value)?.efforts;
                        set({ model: target.value === 'default' ? undefined : target.value, ...(next && !next.includes(effort) ? { effort: undefined } : {}) });
                     }}
                     className={cn(FIELD, 'max-w-44')}
                  >
                     <option value="default">{say({ vi: `Theo ${name}`, en: `As ${name}` })}</option>
                     {(list?.models ?? []).filter(({ value }) => value !== 'default').map(({ value, label }) => (
                        <option key={value} value={value}>{label}</option>
                     ))}
                     {model !== 'default' && !list?.models.some(({ value }) => value === model) && <option value={model}>{model}</option>}
                  </select>
                  {efforts.length > 0 && (
                     <select aria-label={`${say(T.effort)} ${name}`} value={effort} onChange={({ target }) => set({ effort: target.value })} className={FIELD}>
                        {efforts.map((one) => (
                           <option key={one} value={one}>{effortLabel(one)}</option>
                        ))}
                     </select>
                  )}
               </Row>
               <Row
                  title={say(T.command)}
                  about={
                     <>
                        <code className="font-mono text-[12px]">{update}</code>
                        {looked && !busy && !newer && <> · {say(latest ? T.latest : T.unknown)}</>}
                     </>
                  }
               >
                  {id !== 'antigravity' && (
                     <Button className="h-7" disabled={!!busy} onClick={() => run('look', () => api.agents.checkVersions().then(() => setLooked(true)))}>
                        <RefreshCw className={cn('size-3.5', busy === 'look' && 'animate-spin')} />
                        {say(T.look)}
                     </Button>
                  )}
                  {(!newer || settings.updates === 'off') && updateNow}
               </Row>
            </div>
         )}
      </div>
   );
}

function Missing({ agent: { id, name, install } }: { agent: AgentInfo }) {
   const say = useSay();
   const [copied, setCopied] = useState(false);
   return (
      <div data-agent={id} className={ROW}>
         <AgentLogo agent={id} className="size-[22px] opacity-60" />
         <div className="min-w-[180px] flex-1">
            <b>{name}</b> <span className="text-xs text-muted-foreground">{say(T.notInstalled)}</span>
            {install.command && <code className="block font-mono text-[12px] text-muted-foreground">{install.command}</code>}
         </div>
         {install.command && (
            <Button className="h-7" onClick={() => void navigator.clipboard.writeText(install.command!).then(() => setCopied(true), showProblem)}>
               <Copy className="size-3.5" />
               {say(copied ? T.copied : T.copy)}
            </Button>
         )}
         <Button className="h-7" onClick={() => void api.app.openLink(install.url)}>
            <ExternalLink className="size-3.5" />
            {say(T.guide)}
         </Button>
      </div>
   );
}

// The agents the person added: each with its command, turned off or on, changed or removed, and the form for one more.
// VI: Các agent người dùng tự thêm: mỗi agent có lệnh, bật tắt, sửa, xóa, và form để thêm.
function CustomAgents() {
   const say = useSay();
   const agents = useApp((state) => state.agents);
   const defaultAgent = useApp((state) => state.settings?.defaultAgent);
   const settings = agentSettings();
   const [form, setForm] = useState<{ id?: CustomAgent['id']; name: string; command: string }>();
   const save = (change: Parameters<typeof setAgentSettings>[0]) =>
      setAgentSettings(change).then(detectAgents).then(() => setForm(undefined), showProblem);
   const name = form?.name.trim() ?? '';
   const command = form?.command.trim() ?? '';
   const taken = agents.some((one) => one.id !== form?.id && one.name.toLowerCase() === name.toLowerCase());
   const ready = !!name && !!commandWords(command) && !taken;
   const submit = () => {
      if (!form || !ready) return;
      const agent = { id: form.id ?? customId(name, [...settings.custom.map(({ id }) => id), ...Object.keys(settings.each)]), name, command };
      void save({ custom: form.id ? settings.custom.map((one) => (one.id === form.id ? agent : one)) : [...settings.custom, agent] });
   };
   return (
      <>
         <Heading title={say(T.custom)} count={settings.custom.length || undefined} />
         <p className="-mt-1 mb-2 text-xs text-muted-foreground">{withCode(say(T.customAbout))}</p>
         <div className={CARD} data-custom-agents>
            {settings.custom.map((agent) => {
               const { [agent.id]: mine = {}, ...others } = settings.each;
               return (
                  <div key={agent.id} data-agent={agent.id} className={ROW}>
                     <AgentLogo agent={agent.id} className="size-[22px]" />
                     <div className={cn('min-w-[180px] flex-1', mine.off && 'opacity-60')}>
                        <b>{agent.name}</b>
                        <code className="block font-mono text-[12px] break-all text-muted-foreground">{agent.command}</code>
                        {agents.find(({ id }) => id === agent.id)?.installed === false && (
                           <span className="text-[13px] text-destructive">{say(T.notFound)}</span>
                        )}
                     </div>
                     <Switch on={!mine.off} label={`${say(T.use)} ${agent.name}`} onChange={(on) => void save({ each: on ? others : { ...others, [agent.id]: { off: true } } })} />
                     <IconButton label={`${say(T.edit)} ${agent.name}`} onClick={() => setForm(agent)}>
                        <Pencil />
                     </IconButton>
                     <IconButton
                        label={`${say(T.remove)} ${agent.name}`}
                        onClick={() => {
                           if (defaultAgent === agent.id) void setDefaultAgent('claude').catch(showProblem);
                           void save({ custom: settings.custom.filter(({ id }) => id !== agent.id), each: others });
                        }}
                     >
                        <Trash2 />
                     </IconButton>
                  </div>
               );
            })}
            {form ? (
               <form
                  className={ROW}
                  onSubmit={(event) => {
                     event.preventDefault();
                     submit();
                  }}
               >
                  <input
                     autoFocus
                     aria-label={say(T.customName)}
                     placeholder={say(T.customName)}
                     value={form.name}
                     maxLength={40}
                     onChange={({ target }) => setForm({ ...form, name: target.value })}
                     className={cn(FIELD, 'w-40')}
                  />
                  <input
                     aria-label={say(T.customCommand)}
                     placeholder="gemini --experimental-acp"
                     value={form.command}
                     maxLength={1000}
                     spellCheck={false}
                     onChange={({ target }) => setForm({ ...form, command: target.value })}
                     className={cn(FIELD, 'min-w-[220px] flex-1 font-mono')}
                  />
                  <Button className="h-7" onClick={() => setForm(undefined)}>{say(T.cancel)}</Button>
                  <Button primary type="submit" className="h-7" disabled={!ready}>{say(form.id ? T.save : T.add)}</Button>
                  {taken && <span className="w-full text-[13px] text-destructive">{say({ vi: 'Đã có agent tên này.', en: 'There is already an agent with this name.' })}</span>}
               </form>
            ) : (
               settings.custom.length < MOST_CUSTOM && (
                  <div className={ROW}>
                     <Button className="h-7" onClick={() => setForm({ name: '', command: '' })}>
                        <Plus className="size-3.5" />
                        {say(T.add)}
                     </Button>
                  </div>
               )
            )}
         </div>
      </>
   );
}
