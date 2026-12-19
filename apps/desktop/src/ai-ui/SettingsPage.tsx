// Settings, after Orca's: a page of two columns. On the left, Back to app, a search over every section in both
// languages, and the sections in groups (General; Agents; App) with shortcuts to the Mobile and Automations pages;
// on the right, the breadcrumb "Settings › <section>", the close button and the section itself. The sections keep
// their behaviour; General holds the version and Check for updates (workspace.ts, the gear menu's channels).
// VI: Settings, theo Orca: trang hai cột. Bên trái là Back to app, ô tìm trên mọi mục bằng cả hai ngôn ngữ, và các mục
// VI: theo nhóm (General; Agents; App) cùng lối tắt tới trang Mobile và Automations; bên phải là breadcrumb
// VI: "Settings › <mục>", nút đóng và nội dung mục. Các mục giữ nguyên hành vi; General có phiên bản và nút kiểm tra bản
// VI: mới (workspace.ts, các kênh của menu bánh răng).
import {
   ArrowLeft,
   Bell,
   Bot,
   CalendarClock,
   ChevronRight,
   Gauge,
   House,
   Palette,
   RefreshCw,
   Search,
   Smartphone,
   Workflow,
   X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { themeVars, type ThemeEntry } from '../ai/theme-format';
import type { AgentAccount, AgentId, UsageAgent } from '../ai/types';
import { api } from './api';
import {
   AGENT_NAMES,
   setDefaultAgent,
   NOTICE_DEFAULTS,
   setNoticeSettings,
   setOrchestrationSettings,
   setUsageSettings,
   showProblem,
   useApp,
   useSay,
} from './store';
import { AgentLogo, Button, cn, IconButton } from './ui';

type Words = { vi: string; en: string };
type SectionId = 'general' | 'agents' | 'orchestration' | 'appearance' | 'notifications' | 'usage';

// Each section with what search looks through: its title, its description and the names of its settings, in both
// languages, so a person finds "quiet hours" or "giờ yên lặng" whichever language the app is in.
// VI: Mỗi mục cùng những gì ô tìm xét: tiêu đề, mô tả và tên các cài đặt trong mục, bằng cả hai ngôn ngữ, để tìm được
// VI: "quiet hours" hay "giờ yên lặng" dù app đang ở ngôn ngữ nào.
const SECTIONS: {
   id: SectionId;
   group?: Words;
   icon: ReactNode;
   title: Words;
   about: Words;
   words: Words;
   page: () => ReactNode;
}[] = [
   {
      id: 'general',
      icon: <House />,
      title: { vi: 'Chung', en: 'General' },
      about: { vi: 'Phiên bản Flowie và bản cập nhật.', en: 'The Flowie version and updates.' },
      words: { vi: 'cập nhật phiên bản tìm bản mới kiểm tra', en: 'updates version check for updates' },
      page: () => <GeneralSettings />,
   },
   {
      id: 'agents',
      group: { vi: 'Agent', en: 'Agents' },
      icon: <Bot />,
      title: { vi: 'Agent', en: 'Agents' },
      about: {
         vi: 'Agent trên máy này: phiên bản, đăng nhập, gói, Flowie MCP và agent mặc định.',
         en: 'Agents on this computer: version, sign-in, plan, Flowie MCP and the default agent.',
      },
      words: {
         vi: 'Claude Code Codex Antigravity cài đặt đăng nhập gói mặc định',
         en: 'Claude Code Codex Antigravity install sign in plan default MCP',
      },
      page: () => <AgentSettings />,
   },
   {
      id: 'orchestration',
      group: { vi: 'Agent', en: 'Agents' },
      icon: <Workflow />,
      title: { vi: 'Điều phối', en: 'Orchestration' },
      about: {
         vi: 'Agent giao việc cho worker trong worktree con.',
         en: 'Agents hand work to workers in child worktrees.',
      },
      words: {
         vi: 'worker điều phối tự đóng duyệt quyền số tầng lồng nhau',
         en: 'workers coordinate close settled permission requests nesting depth',
      },
      page: () => <OrchestrationSettings />,
   },
   {
      id: 'appearance',
      group: { vi: 'Ứng dụng', en: 'App' },
      icon: <Palette />,
      title: { vi: 'Giao diện', en: 'Appearance' },
      about: { vi: 'Theme của AI Workspace.', en: 'The theme of AI Workspace.' },
      words: {
         vi: 'theme màu sáng tối nhập sao chép JSON mặc định',
         en: 'theme colours colors light dark import copy JSON default',
      },
      page: () => <AppearanceSettings />,
   },
   {
      id: 'notifications',
      group: { vi: 'Ứng dụng', en: 'App' },
      icon: <Bell />,
      title: { vi: 'Thông báo', en: 'Notifications' },
      about: {
         vi: 'Khi nào app báo cho bạn về agent.',
         en: 'When the app tells you about your agents.',
      },
      words: {
         vi: 'cần bạn xong lỗi giờ yên lặng',
         en: 'needs you finished failed quiet hours',
      },
      page: () => <NoticeSettingsRows />,
   },
   {
      id: 'usage',
      group: { vi: 'Ứng dụng', en: 'App' },
      icon: <Gauge />,
      title: { vi: 'Usage', en: 'Usage' },
      about: {
         vi: 'Mức dùng gói của agent trên thanh dưới.',
         en: 'The agents’ plan usage in the status bar.',
      },
      words: {
         vi: 'thanh dưới đã dùng còn lại gói',
         en: 'status bar used left plan limit',
      },
      page: () => <UsageSettings />,
   },
];

// Accents and case do not count: "giao dien" finds "Giao diện". VI: Không tính dấu và hoa thường: "giao dien" tìm ra "Giao diện".
const plain = (text: string) =>
   text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd');

const matches = (section: (typeof SECTIONS)[number], query: string) => {
   const words = plain(query).split(/\s+/).filter(Boolean);
   const text = plain(
      [section.title, section.about, section.words].flatMap(({ vi, en }) => [vi, en]).join(' ')
   );
   return words.every((word) => text.includes(word));
};

export function SettingsPage() {
   const say = useSay();
   const [shown, setShown] = useState<SectionId>('general');
   const [query, setQuery] = useState('');
   const section = SECTIONS.find(({ id }) => id === shown)!;
   const found = query.trim() ? SECTIONS.filter((one) => matches(one, query)) : SECTIONS;
   const close = () => useApp.setState({ view: 'workspace' });
   const open = (id: SectionId) => {
      setShown(id);
      setQuery('');
   };
   const row = (active: boolean) =>
      cn(
         'flex h-[30px] w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] [&_svg]:size-[15px] [&_svg]:shrink-0',
         active ? 'bg-foreground/9 text-foreground' : 'text-foreground/85 hover:bg-foreground/6'
      );
   let group: string | undefined;
   return (
      <div className="flex min-w-0 flex-1" data-settings>
         <nav
            aria-label="Settings"
            className="flex w-[200px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border px-2 py-2.5"
         >
            <button type="button" className={row(false)} onClick={close}>
               <ArrowLeft />
               {say({ vi: 'Về app', en: 'Back to app' })}
            </button>
            <label className="my-1.5 flex h-8 items-center gap-2 rounded-md border border-border px-2.5 text-muted-foreground focus-within:border-foreground/40 [&_svg]:size-[14px]">
               <Search />
               <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                     if (event.key === 'Enter' && found[0]) open(found[0].id);
                     if (event.key === 'Escape') setQuery('');
                  }}
                  placeholder={say({ vi: 'Tìm cài đặt', en: 'Search settings' })}
                  aria-label={say({ vi: 'Tìm cài đặt', en: 'Search settings' })}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none"
               />
            </label>
            {found.map((one) => {
               const heading = one.group && say(one.group) !== group ? say(one.group) : undefined;
               if (one.group) group = say(one.group);
               return (
                  <div key={one.id} className="contents">
                     {heading && !query.trim() && (
                        <div className="px-2.5 pt-3 pb-1 text-2xs text-muted-foreground">{heading}</div>
                     )}
                     <button
                        type="button"
                        data-settings-section={one.id}
                        aria-current={one.id === shown ? 'page' : undefined}
                        className={row(one.id === shown)}
                        onClick={() => open(one.id)}
                     >
                        {one.icon}
                        <span className="truncate">{say(one.title)}</span>
                     </button>
                  </div>
               );
            })}
            {!found.length && (
               <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  {say({ vi: 'Không có cài đặt nào khớp.', en: 'No settings match.' })}
               </div>
            )}
            {!query.trim() && (
               <>
                  <span className="flex-1" />
                  <div className="mt-3 border-t border-border pt-2">
                     <button type="button" className={row(false)} onClick={() => useApp.setState({ view: 'mobile' })}>
                        <Smartphone />
                        Mobile
                     </button>
                     <button
                        type="button"
                        className={row(false)}
                        onClick={() => useApp.setState({ view: 'automations' })}
                     >
                        <CalendarClock />
                        Automations
                     </button>
                  </div>
               </>
            )}
         </nav>
         <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-11 shrink-0 items-center gap-1.5 px-5 text-[13px]">
               <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1.5" data-breadcrumb>
                  <span className="text-muted-foreground">Settings</span>
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">{say(section.title)}</span>
               </nav>
               <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={close}>
                  <X />
               </IconButton>
            </header>
            <div className="min-h-0 flex-1 overflow-auto px-6 pb-8">
               <div className="mx-auto flex max-w-[760px] flex-col gap-3" data-settings-page={section.id}>
                  <h1 className="m-0 mt-2 text-xl font-semibold">{say(section.title)}</h1>
                  <p className="m-0 mb-2 text-[13px] text-muted-foreground">{say(section.about)}</p>
                  {section.page()}
               </div>
            </div>
         </div>
      </div>
   );
}

// Settings › General: the version, and Check for updates with the same state as the gear menu and the status bar.
// VI: Settings › General: phiên bản, và nút kiểm tra bản mới cùng trạng thái với menu bánh răng và thanh trạng thái.
function GeneralSettings() {
   const say = useSay();
   const update = useApp((state) => state.update);
   const [about, setAbout] = useState<{ version: string; packaged: boolean }>();
   useEffect(() => void api.app.about().then(setAbout), []);
   return (
      <>
         <h2 className="m-0 mt-1 text-[15px] font-semibold">{say({ vi: 'Cập nhật', en: 'Updates' })}</h2>
         <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-border px-3.5 py-3" data-updates>
            <div className="min-w-[180px] flex-1">
               <b>Flowie {about ? `v${about.version}` : ''}</b>
               <div className="text-[12.5px] text-muted-foreground">
                  {update.ready
                     ? say({ vi: `Flowie ${update.version} đã sẵn sàng.`, en: `Flowie ${update.version} is ready.` })
                     : update.percent !== undefined
                       ? say({
                            vi: `Đang tải Flowie ${update.version ?? ''} · ${update.percent}%`,
                            en: `Downloading Flowie ${update.version ?? ''} · ${update.percent}%`,
                         })
                       : about && !about.packaged
                         ? say({
                              vi: 'Bản chạy từ mã nguồn không tự cập nhật.',
                              en: 'A copy run from source does not update itself.',
                           })
                         : say({
                              vi: 'App tự tìm bản mới mỗi 4 giờ và hỏi trước khi khởi động lại.',
                              en: 'The app looks for a new version every 4 hours and asks before it restarts.',
                           })}
               </div>
            </div>
            {update.ready ? (
               <Button primary className="h-7" onClick={api.app.restartToUpdate}>
                  <RefreshCw className="size-3.5" />
                  {say({ vi: 'Khởi động lại để cập nhật', en: 'Restart to update' })}
               </Button>
            ) : (
               <Button
                  className="h-7"
                  disabled={!about?.packaged || update.percent !== undefined}
                  onClick={api.app.checkUpdates}
               >
                  {say({ vi: 'Kiểm tra', en: 'Check' })}
               </Button>
            )}
         </div>
      </>
   );
}

// Settings › Agents, after prototype v3 and Orca's agent settings: one row per agent in the catalog with its version,
// whether it is signed in and on which plan, whether Flowie's MCP server is set up, and the Default tag; an agent not
// installed is dimmed with how to install it.
// VI: Settings › Agents, theo prototype v3 và phần cài đặt agent của Orca: mỗi agent trong danh mục một dòng với phiên
// VI: bản, đã đăng nhập chưa và gói gì, MCP server của Flowie đã cài chưa, và nhãn Default; agent chưa cài thì mờ kèm
// VI: cách cài.
function AgentSettings() {
   const say = useSay();
   const agents = useApp((state) => state.agents);
   const defaultAgent = useApp((state) => state.settings?.defaultAgent);
   const [accounts, setAccounts] = useState<Partial<Record<AgentId, AgentAccount>>>({});

   // Each installed agent is asked about its account once the section opens; slow agents fill in later.
   // VI: Mỗi agent đã cài được hỏi về tài khoản khi mục mở; agent chậm thì điền sau.
   useEffect(() => {
      for (const { id, installed } of agents) {
         if (!installed) continue;
         void api.agents.inspect(id).then(
            (account) => setAccounts((before) => ({ ...before, [id]: account })),
            () => {}
         );
      }
   }, [agents]);

   return (
      <>
         {agents.map(({ id, name, installed, version, install }) => {
            const account = accounts[id];
            const parts = !installed
               ? []
               : !account
                 ? [say({ vi: 'Đang kiểm tra…', en: 'Checking…' })]
                 : [
                      account.signedIn === null
                         ? say({
                              vi: 'Đăng nhập: biết khi mở chat',
                              en: 'Sign-in: known once a chat runs',
                           })
                         : account.signedIn
                           ? say({ vi: 'Đã đăng nhập', en: 'Signed in' })
                           : say({
                                vi: `Chưa đăng nhập — chạy \`${id === 'antigravity' ? 'agy' : id}\` để đăng nhập`,
                                en: `Not signed in — run \`${id === 'antigravity' ? 'agy' : id}\` to sign in`,
                             }),
                      ...(account.plan ? [account.plan] : []),
                      account.mcp
                         ? say({ vi: 'Flowie MCP đã cài', en: 'Flowie MCP set up' })
                         : say({ vi: 'Chưa cài Flowie MCP', en: 'Flowie MCP not set up' }),
                   ];
            return (
               <div
                  key={id}
                  data-agent={id}
                  className={cn(
                     'group/agent flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3',
                     !installed && 'opacity-60'
                  )}
               >
                  <AgentLogo agent={id} className="size-[22px]" />
                  <div className="min-w-0 flex-1">
                     <b>{name}</b>{' '}
                     {version && (
                        <span className="font-mono text-xs text-muted-foreground">
                           v{version}
                        </span>
                     )}
                     <div className="text-[12.5px] text-muted-foreground">
                        {installed ? (
                           parts.join(' · ')
                        ) : (
                           <>
                              {say({ vi: 'Chưa cài', en: 'Not installed' })} ·{' '}
                              <button
                                 type="button"
                                 className="underline"
                                 onClick={() => void api.app.openLink(install.url)}
                              >
                                 {say({ vi: 'Hướng dẫn cài', en: 'How to install' })}
                              </button>
                              {install.command && (
                                 <>
                                    {' · '}
                                    <code className="font-mono">{install.command}</code>
                                 </>
                              )}
                           </>
                        )}
                     </div>
                  </div>
                  {defaultAgent === id ? (
                     <span className="rounded-md bg-foreground/9 px-2 py-0.5 text-xs">
                        Default
                     </span>
                  ) : (
                     installed && (
                        <Button
                           className="h-7 opacity-0 group-hover/agent:opacity-100 focus:opacity-100"
                           onClick={() => void setDefaultAgent(id).catch(showProblem)}
                        >
                           {say({ vi: 'Đặt mặc định', en: 'Make default' })}
                        </Button>
                     )
                  )}
               </div>
            );
         })}
      </>
   );
}

// Settings › Appearance (DTD-1783): Default follows the Flowie page; each built-in or custom theme shows a small
// preview drawn with its own colours, applies at once, and copies out as JSON; a JSON file imports as a custom theme.
// The daemon checks every theme (src/ai/themes.ts), so a refused import shows its reasons as any problem does.
// VI: Settings › Giao diện (DTD-1783): Mặc định theo trang Flowie; mỗi theme dựng sẵn hay tự tạo có ô xem trước vẽ bằng
// VI: chính màu của nó, áp dụng ngay, và sao chép ra được dạng JSON; một file JSON nhập vào thành theme tự tạo. Daemon
// VI: kiểm tra mọi theme (src/ai/themes.ts), nên lần nhập bị từ chối hiện lý do như mọi lỗi khác.
function AppearanceSettings() {
   const say = useSay();
   const active = useApp((state) => state.theme?.id);
   const [entries, setEntries] = useState<ThemeEntry[]>([]);
   const file = useRef<HTMLInputElement>(null);
   const reload = () => void api.themes.list().then(setEntries, () => setEntries([]));
   useEffect(reload, [active]);
   const act = (work: Promise<unknown>) => void work.then(reload).catch(showProblem);
   // The theme's own id when the file names one, else the file's name. VI: Id của chính theme nếu file có, không thì tên file.
   const importFile = async (chosen: File) => {
      const text = await chosen.text();
      let id = chosen.name.replace(/\.json$/i, '').toLowerCase();
      try {
         const given = JSON.parse(text) as { id?: unknown };
         if (typeof given.id === 'string') id = given.id;
      } catch {
         // The daemon words the JSON problem. VI: Daemon diễn đạt lỗi JSON.
      }
      await api.themes.save(id, text);
   };
   // Buttons wrap under the name in a narrow window instead of squeezing it. VI: Nút xuống dòng dưới tên khi cửa sổ hẹp thay vì ép tên.
   const row = 'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-border px-3.5 py-2.5';
   const inUse = <span className="rounded-md bg-foreground/9 px-2 py-0.5 text-xs">{say({ vi: 'Đang dùng', en: 'In use' })}</span>;
   return (
      <>
         <div className={row} data-theme-default>
            <div className="min-w-[180px] flex-1">
               <b>{say({ vi: 'Mặc định — theo Flowie', en: 'Default — follow Flowie' })}</b>
               <div className="text-[12.5px] text-muted-foreground">
                  {withCode(
                     say({
                        vi: 'Sáng hay tối theo trang Flowie. Agent đổi được theme bằng `flowie theme`.',
                        en: 'Light or dark as the Flowie page is. Agents can change the theme with `flowie theme`.',
                     })
                  )}
               </div>
            </div>
            {active ? (
               <Button className="h-7" onClick={() => act(api.themes.reset())}>
                  {say({ vi: 'Về mặc định', en: 'Use default' })}
               </Button>
            ) : (
               inUse
            )}
         </div>
         {entries.map((entry) => (
            <div key={entry.id} className={row} data-theme-row={entry.id}>
               {entry.theme ? (
                  <div
                     aria-hidden
                     className={cn(
                        entry.base,
                        'flex h-9 w-[92px] shrink-0 items-center gap-1 rounded-md border border-border bg-background px-1.5 text-foreground'
                     )}
                     style={themeVars(entry.theme)}
                  >
                     <span className="text-xs font-semibold">Aa</span>
                     <span className="size-2.5 rounded-full bg-primary" />
                     <span className="size-2.5 rounded-full bg-agent-working" />
                     <span className="size-2.5 rounded-full bg-agent-question" />
                     <span className="size-2.5 rounded-full bg-agent-done" />
                  </div>
               ) : (
                  <div className="h-9 w-[92px] shrink-0 rounded-md border border-dashed border-destructive/60" />
               )}
               <div className="min-w-[140px] flex-1">
                  <b>{entry.label}</b> <span className="font-mono text-xs text-muted-foreground">{entry.id}</span>
                  <div className="text-[12.5px] text-muted-foreground">
                     {entry.problems ? (
                        <span className="text-destructive">{entry.problems.join(' ')}</span>
                     ) : (
                        `${entry.base === 'dark' ? say({ vi: 'Tối', en: 'Dark' }) : say({ vi: 'Sáng', en: 'Light' })} · ${
                           entry.source === 'built-in' ? say({ vi: 'Dựng sẵn', en: 'Built-in' }) : say({ vi: 'Tự tạo', en: 'Custom' })
                        }`
                     )}
                  </div>
               </div>
               {entry.theme && (
                  <Button
                     className="h-7"
                     onClick={() => {
                        const exported = entry.source === 'built-in' ? { ...entry.theme, id: `copy-${entry.id}` } : entry.theme;
                        void navigator.clipboard.writeText(JSON.stringify(exported, null, 3)).catch(showProblem);
                     }}
                  >
                     {say({ vi: 'Sao chép JSON', en: 'Copy JSON' })}
                  </Button>
               )}
               {entry.source === 'custom' && (
                  <Button className="h-7" onClick={() => act(api.themes.remove(entry.id))}>
                     {say({ vi: 'Xoá', en: 'Delete' })}
                  </Button>
               )}
               {entry.id === active
                  ? inUse
                  : entry.theme && (
                       <Button primary className="h-7" onClick={() => act(api.themes.apply(entry.id))}>
                          {say({ vi: 'Áp dụng', en: 'Apply' })}
                       </Button>
                    )}
            </div>
         ))}
         <div className="flex items-center gap-2">
            <Button className="h-7" onClick={() => file.current?.click()}>
               {say({ vi: 'Nhập theme (JSON)…', en: 'Import theme (JSON)…' })}
            </Button>
            <input
               ref={file}
               type="file"
               accept=".json,application/json"
               className="hidden"
               data-theme-import
               onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  event.target.value = '';
                  if (chosen) act(importFile(chosen));
               }}
            />
         </div>
      </>
   );
}

// Which agents' usage the status bar shows, and whether as used or left, after prototype v3.
// VI: Thanh dưới hiện usage của agent nào, và hiện phần đã dùng hay còn lại, theo prototype v3.
function UsageSettings() {
   const say = useSay();
   const usage = useApp((state) => state.settings?.usage) ?? {
      claude: true,
      codex: true,
      antigravity: true,
      show: 'used' as const,
   };
   // Settings saved before an agent was added lack its key, and a missing key counts as on, as in workspace.ts.
   // VI: Settings lưu trước khi có agent mới thì thiếu khoá của nó, và thiếu khoá tính là bật, như trong workspace.ts.
   const on = (agent: UsageAgent) => usage[agent] !== false;
   const toggle = (agent: UsageAgent) => void setUsageSettings({ [agent]: !on(agent) }).catch(showProblem);
   return (
      <div className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3">
         <div className="min-w-0 flex-1">
            <b>{say({ vi: 'Hiện usage trên thanh dưới', en: 'Show usage in the status bar' })}</b>
            <div className="text-[12.5px] text-muted-foreground">
               {say({
                  vi: 'Claude, Codex và Antigravity · làm mới mỗi 15 phút · hiện “đã dùng” hoặc “còn lại”.',
                  en: 'Claude, Codex and Antigravity · refreshed every 15 minutes · shows “used” or “left”.',
               })}
            </div>
         </div>
         {(['claude', 'codex', 'antigravity'] as const).map((agent) => (
            <button
               key={agent}
               type="button"
               role="switch"
               aria-checked={on(agent)}
               aria-label={`Usage ${agent}`}
               onClick={() => toggle(agent)}
               className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs',
                  on(agent)
                     ? 'border-transparent bg-pill-active text-foreground'
                     : 'border-border text-muted-foreground'
               )}
            >
               <AgentLogo agent={agent} />
               {agent === 'claude' ? 'Claude' : AGENT_NAMES[agent]}
            </button>
         ))}
         <select
            aria-label={say({ vi: 'Cách hiện usage', en: 'How usage shows' })}
            value={usage.show}
            onChange={(event) =>
               void setUsageSettings({ show: event.target.value as 'used' | 'left' }).catch(
                  showProblem
               )
            }
            className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
         >
            <option value="used">{say({ vi: 'Đã dùng', en: 'Used' })}</option>
            <option value="left">{say({ vi: 'Còn lại', en: 'Left' })}</option>
         </select>
      </div>
   );
}

// Orca's orchestration settings, after prototype v3. VI: Cài đặt điều phối của Orca, theo prototype v3.
function OrchestrationSettings() {
   const say = useSay();
   const current = useApp((state) => state.settings?.orchestration) ?? {
      enabled: true,
      depth: 2,
      autoClose: true,
      coordinatorApproves: false,
   };
   const change = (value: Parameters<typeof setOrchestrationSettings>[0]) =>
      void setOrchestrationSettings(value).catch(showProblem);
   const rows: {
      key: 'enabled' | 'autoClose' | 'coordinatorApproves';
      title: { vi: string; en: string };
      detail: { vi: string; en: string };
   }[] = [
      {
         key: 'enabled',
         title: { vi: 'Cho agent điều phối worker', en: 'Let agents coordinate workers' },
         detail: {
            vi: 'Agent dùng lệnh `flowie worktree create`, `flowie worker start` để tạo worktree con và giao việc cho agent khác.',
            en: 'Agents use `flowie worktree create` and `flowie worker start` to make child worktrees and hand work to other agents.',
         },
      },
      {
         key: 'autoClose',
         title: { vi: 'Tự đóng worker đã xong', en: 'Close settled workers' },
         detail: {
            vi: 'Đóng chat của worker 2 phút sau khi xong, trừ khi chọn Keep open.',
            en: 'Closes a worker’s chat 2 minutes after it is done, unless it was started with Keep open.',
         },
      },
      {
         key: 'coordinatorApproves',
         title: {
            vi: 'Cho agent điều phối duyệt quyền của worker',
            en: 'Let the coordinator answer its workers’ permission requests',
         },
         detail: {
            vi: 'Bạn vẫn thấy Allow/Deny; ai trả lời trước thì tính. (Sắp có)',
            en: 'You still see Allow/Deny; whoever answers first counts. (Coming soon)',
         },
      },
   ];
   return (
      <>
         {rows.map(({ key, title, detail }) => (
            <div
               key={key}
               className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3"
            >
               <div className="min-w-0 flex-1">
                  <b>{say(title)}</b>
                  <div className="text-[12.5px] text-muted-foreground">{withCode(say(detail))}</div>
               </div>
               <button
                  type="button"
                  role="switch"
                  aria-checked={current[key]}
                  aria-label={say(title)}
                  onClick={() => change({ [key]: !current[key] })}
                  className={cn(
                     'relative h-5 w-[34px] shrink-0 rounded-full transition-colors',
                     current[key] ? 'bg-primary' : 'bg-foreground/15'
                  )}
               >
                  <span
                     className={cn(
                        'absolute top-[3px] size-[14px] rounded-full bg-background transition-all',
                        current[key] ? 'left-[17px]' : 'left-[3px]'
                     )}
                  />
               </button>
            </div>
         ))}
         <div className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3">
            <div className="min-w-0 flex-1">
               <b>{say({ vi: 'Số tầng worker lồng nhau', en: 'Worker nesting depth' })}</b>
               <div className="text-[12.5px] text-muted-foreground">
                  {say({
                     vi: 'Worker có được giao tiếp việc cho worker khác không.',
                     en: 'Whether workers may hand work to workers of their own.',
                  })}
               </div>
            </div>
            <select
               aria-label={say({ vi: 'Số tầng', en: 'Depth' })}
               value={current.depth}
               onChange={(event) => change({ depth: Number(event.target.value) })}
               className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
            >
               {[1, 2, 3].map((depth) => (
                  <option key={depth} value={depth}>
                     {depth}
                  </option>
               ))}
            </select>
         </div>
      </>
   );
}

// Words in `backticks` shown as code, as prototype v3 writes commands. VI: Chữ trong `dấu huyền` hiện thành mã, như prototype v3 ghi lệnh.
function withCode(text: string) {
   return text.split(/`([^`]+)`/).map((part, index) =>
      index % 2 ? (
         <code key={index} className="font-mono text-[12px] text-foreground/85">
            {part}
         </code>
      ) : (
         part
      )
   );
}

// Which notifications the computer shows while Flowie is not in front, and the quiet hours.
// VI: Những thông báo máy tính hiện khi Flowie không ở phía trước, và giờ yên lặng.
function NoticeSettingsRows() {
   const say = useSay();
   const current = useApp((state) => state.settings?.notifications) ?? NOTICE_DEFAULTS;
   const change = (value: Parameters<typeof setNoticeSettings>[0]) => void setNoticeSettings(value).catch(showProblem);
   const rows: { key: 'needs' | 'done' | 'failed'; title: { vi: string; en: string }; detail: { vi: string; en: string } }[] = [
      {
         key: 'needs',
         title: { vi: 'Agent cần bạn', en: 'An agent needs you' },
         detail: {
            vi: 'Xin quyền, kế hoạch chờ duyệt, câu hỏi của agent hay của bot.',
            en: 'Permission requests, plans to review, questions from agents or bots.',
         },
      },
      {
         key: 'done',
         title: { vi: 'Agent đã xong', en: 'An agent finished' },
         detail: { vi: 'Một lượt chat kết thúc.', en: 'A chat turn ended.' },
      },
      {
         key: 'failed',
         title: { vi: 'Lượt bị lỗi', en: 'A turn failed' },
         detail: { vi: 'Một lượt chat dừng vì lỗi.', en: 'A chat turn stopped with an error.' },
      },
   ];
   return (
      <>
         {rows.map(({ key, title, detail }) => (
            <div key={key} className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3">
               <div className="min-w-0 flex-1">
                  <b>{say(title)}</b>
                  <div className="text-[12.5px] text-muted-foreground">{say(detail)}</div>
               </div>
               <button
                  type="button"
                  role="switch"
                  aria-checked={current[key]}
                  aria-label={say(title)}
                  onClick={() => change({ [key]: !current[key] })}
                  className={cn(
                     'relative h-5 w-[34px] shrink-0 rounded-full transition-colors',
                     current[key] ? 'bg-primary' : 'bg-foreground/15'
                  )}
               >
                  <span
                     className={cn(
                        'absolute top-[3px] size-[14px] rounded-full bg-background transition-all',
                        current[key] ? 'left-[17px]' : 'left-[3px]'
                     )}
                  />
               </button>
            </div>
         ))}
         <div className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3">
            <div className="min-w-0 flex-1">
               <b>{say({ vi: 'Giờ yên lặng', en: 'Quiet hours' })}</b>
               <div className="text-[12.5px] text-muted-foreground">
                  {say({
                     vi: 'Không hiện thông báo trong khoảng này. Để trống để luôn báo.',
                     en: 'No notifications in this window. Leave empty to always notify.',
                  })}
               </div>
            </div>
            <input
               type="time"
               aria-label={say({ vi: 'Từ', en: 'From' })}
               value={current.quietFrom}
               onChange={(event) => change({ quietFrom: event.target.value })}
               className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <input
               type="time"
               aria-label={say({ vi: 'Đến', en: 'To' })}
               value={current.quietTo}
               onChange={(event) => change({ quietTo: event.target.value })}
               className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
            />
         </div>
         <p className="m-0 text-[12.5px] text-muted-foreground">
            {say({
               vi: 'Thông báo chỉ hiện khi cửa sổ Flowie không ở phía trước, và vẫn có khi đã đóng app. Bấm vào thì mở đúng chat.',
               en: 'Notifications show only while no Flowie window is in front, and even after the app is closed. Clicking one opens its chat.',
            })}
         </p>
      </>
   );
}
