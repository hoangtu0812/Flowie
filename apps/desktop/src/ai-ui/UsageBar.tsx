// The plan usage in the status bar, after Orca's status-bar usage and prototype v3: per agent a logo,
// a 48×6 bar and "12% 2h 48m · 74% 4d 6h" (the 5-hour window and the week, each with when it resets),
// then a refresh button. A window at its limit says "Hit limit · resets …". Clicking an agent opens one
// panel with every agent's windows, plan and when they were read. Nothing here ever shows an error box.
// VI: Usage gói ở thanh dưới, theo Orca và prototype v3: mỗi agent một logo, thanh 48×6 và "12% 2h 48m · 74%
// VI: 4d 6h" (cửa sổ 5 giờ và tuần, kèm lúc làm mới), rồi nút làm mới. Cửa sổ đã chạm giới hạn ghi "Hit limit ·
// VI: resets …". Bấm một agent thì mở một bảng gồm cửa sổ, gói và lúc đọc số liệu của mọi agent. Không chỗ nào
// VI: bung hộp báo lỗi.
import { RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import type { ProviderUsage, UsageWindow } from '../ai/types';
import { api } from './api';
import { useBots } from './bot-store';
import { AGENT_NAMES, useApp, useSay } from './store';
import { AgentLogo, cn, Popover } from './ui';

const STALE = 30 * 60_000;

// "35m", "2h 48m", "4d 6h". VI: "35m", "2h 48m", "4d 6h".
export function until(at: number | undefined, now = Date.now()) {
   if (!at) return '';
   const minutes = Math.max(0, Math.round((at - now) / 60_000));
   if (minutes < 60) return `${minutes}m`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `${hours}h ${minutes % 60}m`;
   return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

const tone = (used: number) =>
   used >= 90 ? 'bg-destructive' : used >= 70 ? 'bg-amber-500' : 'bg-foreground/70';

export function shown(window: UsageWindow, left: boolean) {
   return Math.round(left ? 100 - window.usedPercent : window.usedPercent);
}

// The cluster's words. VI: Chữ của một cụm.
export function summary(usage: ProviderUsage, left: boolean, now = Date.now()) {
   if (!usage.windows.length) {
      if (usage.problem === 'expired') return 'Sign-in expired';
      if (usage.problem === 'not-signed-in') return 'Not checked';
      // Not read yet. VI: Chưa đọc lần nào.
      if (!usage.problem) return '…';
      return 'Usage unavailable';
   }
   const full = usage.windows.find((window) => window.usedPercent >= 100);
   if (full) return `Hit limit · resets ${until(full.resetsAt, now)}`;
   return usage.windows
      .filter(({ key }) => key === 'session' || key === 'weekly')
      .map((window) => `${shown(window, left)}% ${until(window.resetsAt, now)}`.trim())
      .join(' · ');
}

// The status bar's room: all of it; each agent's logo, bar and percent; or only the most used agent and how many more.
// VI: Chỗ trên thanh dưới: đủ cả; mỗi agent còn logo, thanh và phần trăm; hoặc chỉ agent dùng nhiều nhất và số còn lại.
export type Room = 0 | 1 | 2;
const sessionOf = (one: ProviderUsage) => one.windows.find(({ key }) => key === 'session') ?? one.windows[0];

// `top` is Developer mode's top bar: the panel opens downwards from its right end and holds the refresh button.
// VI: `top` là thanh trên của Developer mode: bảng mở xuống từ mép phải và giữ nút làm mới.
export function UsageBar({ room = 0, top }: { room?: Room; top?: boolean }) {
   const say = useSay();
   const usage = useApp((state) => state.usage);
   const left = useApp((state) => state.settings?.usage?.show === 'left');
   const [open, setOpen] = useState(false);
   const [busy, setBusy] = useState(false);
   if (!usage.length) return null;
   const refresh = () => {
      setBusy(true);
      void api.usage
         .refresh()
         .then((all) => useApp.setState({ usage: all }))
         .catch(() => {})
         .finally(() => setBusy(false));
   };
   const most = [...usage].sort((a, b) => (sessionOf(b)?.usedPercent ?? -1) - (sessionOf(a)?.usedPercent ?? -1));
   const shownAgents = room === 2 ? most.slice(0, 1) : usage;
   const read = Math.max(...usage.map(({ checkedAt }) => checkedAt));
   return (
      <span className="relative flex shrink-0 flex-wrap items-center gap-x-3 whitespace-nowrap" data-usage>
         {shownAgents.map((one) => {
            const session = sessionOf(one);
            const stale = one.checkedAt > 0 && Date.now() - one.checkedAt > STALE;
            return (
               <button
                  key={one.agent}
                  type="button"
                  data-usage-agent={one.agent}
                  title={room ? `${AGENT_NAMES[one.agent]} · ${summary(one, left)}` : undefined}
                  onClick={() => setOpen(!open)}
                  className={cn(
                     'flex h-[18px] items-center gap-1.5 rounded px-1 hover:bg-foreground/8',
                     stale && 'opacity-60'
                  )}
               >
                  <AgentLogo agent={one.agent} className="size-[13px]" />
                  {session && (
                     <span className="h-1.5 w-12 overflow-hidden rounded-full bg-foreground/12">
                        <span
                           className={cn('block h-full', tone(session.usedPercent))}
                           style={{ width: `${Math.min(100, session.usedPercent)}%` }}
                        />
                     </span>
                  )}
                  {(!room || session) && (
                     <span className="font-mono text-[11px]">{room ? `${shown(session, left)}%` : summary(one, left)}</span>
                  )}
               </button>
            );
         })}
         {usage.length > shownAgents.length && (
            <button type="button" data-usage-more onClick={() => setOpen(!open)} className="h-[18px] rounded px-1 font-mono text-[11px] hover:bg-foreground/8">
               +{usage.length - shownAgents.length}
            </button>
         )}
         {!top && (
            <button
               type="button"
               aria-label={say({ vi: 'Làm mới usage', en: 'Refresh usage' })}
               title={say({ vi: 'Làm mới usage', en: 'Refresh usage' })}
               disabled={busy}
               onClick={refresh}
               className="inline-flex size-[18px] items-center justify-center rounded hover:bg-foreground/8"
            >
               <RefreshCw className={cn('size-3', busy && 'animate-spin')} />
            </button>
         )}
         {/* Every agent in one panel, as prototype v3's Usage popover. It opens upwards from the status bar; with
             three agents it is taller than a short window, so it stops below the window's top and scrolls.
             VI: Mọi agent trong một bảng, như popover Usage của prototype v3. Bảng mở lên trên từ thanh trạng thái;
             với ba agent nó cao hơn một cửa sổ thấp, nên dừng dưới mép trên cửa sổ và cuộn được. */}
         <Popover
            open={open}
            onClose={() => setOpen(false)}
            className={cn('max-h-[calc(100vh-3.5rem)] w-80 overflow-y-auto whitespace-normal', top ? 'top-8 right-0' : 'bottom-6 left-0')}
         >
            <div className="flex flex-col gap-1 p-1" data-usage-panel>
               <div className="flex items-center gap-2 px-2 pt-1 text-[13px]">
                  <b className="flex-1">Usage</b>
                  {read > 0 && (
                     <span className="text-xs text-muted-foreground">
                        {say({ vi: 'cập nhật', en: 'updated' })} {ago(read, say)}
                     </span>
                  )}
                  <button
                     type="button"
                     aria-label={say({ vi: 'Làm mới', en: 'Refresh' })}
                     onClick={refresh}
                     className="inline-flex size-6 items-center justify-center rounded hover:bg-foreground/8"
                  >
                     <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
                  </button>
               </div>
               {usage.map((one) => (
                  <Details key={one.agent} usage={one} left={left} />
               ))}
               <div className="px-2 pb-1 text-xs text-muted-foreground">
                  {say({
                     vi: 'Hết lượt thì agent dừng và hiện “Hit limit · resets …”.',
                     en: 'At the limit an agent stops and shows “Hit limit · resets …”.',
                  })}
               </div>
            </div>
         </Popover>
      </span>
   );
}

// "3 phút trước", "now". VI: "3 phút trước", "vừa xong".
function ago(at: number, say: ReturnType<typeof useSay>) {
   const minutes = Math.max(0, Math.round((Date.now() - at) / 60_000));
   return minutes < 1
      ? say({ vi: 'vừa xong', en: 'just now' })
      : say({ vi: `${minutes} phút trước`, en: `${minutes} min ago` });
}

function Details({ usage, left }: { usage: ProviderUsage; left: boolean }) {
   const say = useSay();
   const stale = usage.checkedAt > 0 && Date.now() - usage.checkedAt > STALE;
   return (
      <div
         className="flex flex-col gap-2 rounded-md p-2 text-[13px] [&+&]:border-t [&+&]:border-border"
         data-usage-details={usage.agent}
      >
         <div className="flex items-center gap-2">
            <AgentLogo agent={usage.agent} />
            <b>{AGENT_NAMES[usage.agent]}</b>
            {usage.plan && <span className="text-muted-foreground">{usage.plan}</span>}
         </div>
         {!usage.windows.length && (
            <span className="text-muted-foreground">
               {usage.problem === 'expired'
                  ? say({
                       vi: `Đăng nhập đã hết hạn. Mở ${AGENT_NAMES[usage.agent]} một lần để làm mới.`,
                       en: `The sign-in expired. Open ${AGENT_NAMES[usage.agent]} once to renew it.`,
                    })
                  : usage.problem === 'not-signed-in'
                    ? say({ vi: 'Chưa đăng nhập.', en: 'Not signed in.' })
                    : say({ vi: 'Chưa đọc được usage.', en: 'Usage is not available.' })}
            </span>
         )}
         {usage.windows.map((window) => (
            <div key={window.key} className="flex flex-col gap-1">
               <div className="flex items-center">
                  <span className="flex-1">{window.label}</span>
                  <span className="font-mono">
                     {shown(window, left)}% {left ? 'left' : 'used'}
                  </span>
               </div>
               <span className="h-1.5 overflow-hidden rounded-full bg-foreground/12">
                  <span
                     className={cn('block h-full', tone(window.usedPercent))}
                     style={{ width: `${Math.min(100, window.usedPercent)}%` }}
                  />
               </span>
               {window.resetsAt && (
                  <span className="text-xs text-muted-foreground">
                     Resets in {until(window.resetsAt)}
                  </span>
               )}
            </div>
         ))}
         {usage.checkedAt > 0 && (
            <span className={cn('text-xs text-muted-foreground', stale && 'text-amber-500')}>
               {say({ vi: 'Cập nhật', en: 'Updated' })}{' '}
               {new Date(usage.checkedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
               })}
               {stale && say({ vi: ' · đã cũ', en: ' · out of date' })}
            </span>
         )}
      </div>
   );
}

// The sessions running: each terminal, and each chat that is working or waiting, bots' chats included; they go on after the app
// closes. `needs` is what waits on the person, bots' items included, as Activity counts it.
// VI: Số phiên đang chạy: mỗi terminal, và mỗi chat đang làm hay đang chờ, gồm cả chat của bot; chúng vẫn chạy sau khi đóng app.
// VI: `needs` là số việc cần người dùng, tính cả item của bot, đúng như Activity đếm.
export function useSessions() {
   const statuses = useApp((state) => state.agentStatus);
   const terminals = useApp((state) => Object.keys(state.ptyIdByTabId).length);
   // The tabs come whole and the chat ids are worked out here, so the selector stays stable.
   // VI: Lấy nguyên danh sách tab rồi tính id chat ở đây, để selector giữ ổn định.
   const tabs = useApp((state) => state.tabsByWorktree);
   const chats = new Set(Object.values(tabs).flat().filter(({ contentType }) => contentType === 'agent-session').map(({ id }) => id));
   const botNeeds = useBots((state) => state.bots.reduce((sum, bot) => sum + bot.needsYou, 0));
   const all = Object.values(statuses);
   const busy = all.filter(({ tabId, state }) => (chats.has(tabId) || tabId.startsWith('bot-tab-')) && (state === 'working' || state === 'blocked')).length;
   return { sessions: terminals + busy, needs: all.filter(({ state }) => state === 'blocked' || state === 'waiting').length + botNeeds };
}
export const sessionsText = (sessions: number) => ({ vi: `${sessions} phiên chạy · vẫn chạy khi đóng app`, en: `${sessions} running · keeps running when the app closes` });

// A new Flowie downloading, then the restart that installs it; the taskbar button shows the download too. `short` for a bar with
// little room, `bare` for one without any: its mark only.
// VI: Bản Flowie mới đang tải, rồi nút khởi động lại để cài; nút taskbar cũng hiện tiến trình tải. `short` cho thanh ít chỗ, `bare` cho thanh hết chỗ: chỉ còn dấu.
export function UpdatePill({ short, bare }: { short?: boolean; bare?: boolean }) {
   const say = useSay();
   const update = useApp((state) => state.update);
   const waiting = { vi: `Cập nhật khi agent xong · còn ${update.waits}`, en: `Updates when agents finish · ${update.waits} left` };
   const pill = cn('flex items-center gap-1.5 rounded-full bg-primary px-2 text-primary-foreground hover:bg-primary/90', short ? 'h-7 px-3' : 'h-[18px]');
   return update.waits !== undefined ? (
      <span className={cn('flex items-center gap-1.5 rounded-full bg-foreground/10 pr-0.5 pl-2 text-foreground', short ? 'h-7 pr-1.5' : 'h-[18px]')} title={say(waiting)} data-update-waits={update.waits}>
         <RefreshCw className="size-3" />
         {short ? say({ vi: `Chờ ${update.waits} agent`, en: `Waits for ${update.waits}` }) : say(waiting)}
         <button
            type="button"
            aria-label={say({ vi: 'Không cập nhật lúc này', en: 'Do not update now' })}
            title={say({ vi: 'Không cập nhật lúc này', en: 'Do not update now' })}
            onClick={api.app.keepRunning}
            className="grid size-4 place-items-center rounded-full hover:bg-foreground/15"
         >
            <X className="size-3" />
         </button>
      </span>
   ) : update.ready ? (
      <button
         type="button"
         onClick={api.app.restartToUpdate}
         title={`Flowie ${update.version}`}
         aria-label={say({ vi: 'Khởi động lại để cập nhật', en: 'Restart to update' })}
         className={pill}
      >
         <RefreshCw className="size-3" />
         {!bare && say({ vi: 'Khởi động lại để cập nhật', en: 'Restart to update' })}
      </button>
   ) : update.available ? (
      // Check mode found a version and waits to be asked. VI: Chế độ Check tìm thấy bản mới và chờ được yêu cầu.
      <button
         type="button"
         onClick={api.app.downloadUpdate}
         aria-label={say({ vi: `Tải Flowie ${update.version}`, en: `Download Flowie ${update.version}` })}
         className={pill}
      >
         <RefreshCw className="size-3" />
         {!bare && say({ vi: `Tải Flowie ${update.version}`, en: `Download Flowie ${update.version}` })}
      </button>
   ) : (
      update.percent !== undefined && (
         <span className="flex items-center gap-1.5" title={say({ vi: `Đang tải Flowie ${update.version ?? ''}`, en: `Downloading Flowie ${update.version ?? ''}` })} data-update-percent={update.percent}>
            {short ? <span className="tabular-nums">{update.percent}%</span> : say({
               vi: `Đang tải Flowie ${update.version ?? ''} · ${update.percent}%`,
               en: `Downloading Flowie ${update.version ?? ''} · ${update.percent}%`,
            })}
            <span
               role="progressbar"
               aria-valuenow={update.percent}
               className="h-1 w-16 overflow-hidden rounded-full bg-foreground/10"
            >
               <span className="block h-full bg-primary" style={{ width: `${update.percent}%` }} />
            </span>
         </span>
      )
   );
}
