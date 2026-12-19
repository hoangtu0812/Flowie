// Settings, after prototype v3 and Orca's agent settings: one row per agent in the catalog with its
// version, whether it is signed in and on which plan, whether Flowie's MCP server is set up, and the
// Default tag; an agent not installed is dimmed with how to install it. Orchestration and usage come
// with their own steps.
// VI: Settings, theo prototype v3 và phần cài đặt agent của Orca: mỗi agent trong danh mục một dòng với phiên
// VI: bản, đã đăng nhập chưa và gói gì, MCP server của Flowie đã cài chưa, và nhãn Default; agent chưa cài
// VI: thì mờ kèm cách cài. Điều phối và usage có ở các bước riêng.
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { themeVars, type ThemeEffects, type ThemeEntry } from '../ai/theme-format';
import type { AgentAccount, AgentId, UsageAgent } from '../ai/types';
import { api } from './api';
import {
   AGENT_NAMES,
   setDefaultAgent,
   setEffects,
   NOTICE_DEFAULTS,
   setNoticeSettings,
   setOrchestrationSettings,
   setUsageSettings,
   showProblem,
   useApp,
   useSay,
} from './store';
import { AgentLogo, Button, cn, IconButton } from './ui';
import { EffectsLayer, useFrost, useThemeEffects } from './effects';

export function SettingsPage() {
   const say = useSay();
   const agents = useApp((state) => state.agents);
   const defaultAgent = useApp((state) => state.settings?.defaultAgent);
   const [accounts, setAccounts] = useState<Partial<Record<AgentId, AgentAccount>>>({});

   // Each installed agent is asked about its account once the page opens; slow agents fill in later.
   // VI: Mỗi agent đã cài được hỏi về tài khoản khi trang mở; agent chậm thì điền sau.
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
      <div className="flex-1 overflow-auto px-8 py-6" data-settings>
         <div className="flex max-w-[760px] flex-col gap-3">
            <div className="flex items-center">
               <h1 className="m-0 flex-1 text-xl font-semibold">Settings</h1>
               <IconButton
                  label={say({ vi: 'Đóng', en: 'Close' })}
                  onClick={() => useApp.setState({ view: 'workspace' })}
               >
                  <X />
               </IconButton>
            </div>
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               {say({ vi: 'Agent trên máy này', en: 'Agents on this computer' })}
            </h3>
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
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               {say({ vi: 'Giao diện', en: 'Appearance' })}
            </h3>
            <AppearanceSettings />
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               Usage
            </h3>
            <UsageSettings />
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               Orchestration
            </h3>
            <OrchestrationSettings />
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               {say({ vi: 'Thông báo', en: 'Notifications' })}
            </h3>
            <NoticeSettingsRows />
         </div>
      </div>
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
   const themeEffects = useApp((state) => state.theme?.effects);
   const effectsOn = useApp((state) => state.settings?.effects !== false);
   const effects = useThemeEffects();
   const frost = useFrost();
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
         {/* Theme effects (DTD-1795): a live preview of the theme in use and a switch that overrides it.
             VI: Hiệu ứng theme (DTD-1795): xem trước trực tiếp theme đang dùng và công tắc ghi đè nó. */}
         <div className={row} data-theme-effects>
            <div
               aria-hidden
               className="relative isolate flex h-[64px] w-[150px] shrink-0 items-end overflow-hidden rounded-md border border-border bg-background p-1.5"
               data-effects-preview
            >
               <EffectsLayer effects={effects} active />
               <div
                  className={cn(
                     'relative w-full rounded-md border border-border px-1.5 py-1 text-[10px] text-muted-foreground',
                     frost ? 'composer-frost' : 'bg-foreground/3'
                  )}
               >
                  Ask anything
               </div>
            </div>
            <div className="min-w-[180px] flex-1">
               <b>{say({ vi: 'Hiệu ứng theme', en: 'Theme effects' })}</b>
               <div className="text-[12.5px] text-muted-foreground">
                  {themeEffects
                     ? say({
                          vi: 'Tuyết/mưa rơi sau chat và khung nhập kính mờ của theme đang dùng. Tự tắt khi hệ thống bật giảm chuyển động.',
                          en: 'Snow or rain behind chats and the frosted composer of the theme in use. Off when the system asks for reduced motion.',
                       })
                     : say({
                          vi: 'Theme đang dùng không có hiệu ứng; thử theme Winter.',
                          en: 'The theme in use has no effects; try Winter.',
                       })}
                  {effects?.composer === 'frost' && !frost && (
                     <span data-frost-refused>
                        {say({
                           vi: ' Khung nhập kính mờ đang tắt: chữ của theme này sẽ dưới 4.5:1 trên kính.',
                           en: ' The frosted composer is off: this theme’s text would fall below 4.5:1 on the glass.',
                        })}
                     </span>
                  )}
               </div>
            </div>
            <button
               type="button"
               role="switch"
               aria-checked={effectsOn}
               aria-label={say({ vi: 'Hiệu ứng theme', en: 'Theme effects' })}
               onClick={() => void setEffects(!effectsOn).catch(showProblem)}
               className={cn(
                  'relative h-5 w-[34px] shrink-0 rounded-full transition-colors',
                  effectsOn ? 'bg-primary' : 'bg-foreground/15'
               )}
            >
               <span
                  className={cn(
                     'absolute top-[3px] size-[14px] rounded-full bg-background transition-all',
                     effectsOn ? 'left-[17px]' : 'left-[3px]'
                  )}
               />
            </button>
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
                        }${effectNames(entry.theme?.effects)}`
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
// The effects a theme row names, such as " · snow · frost". VI: Hiệu ứng một dòng theme nêu, như " · snow · frost".
const effectNames = (effects?: ThemeEffects) =>
   [effects?.background, effects?.composer].map((name) => (name && name !== 'none' ? ` · ${name}` : '')).join('');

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
