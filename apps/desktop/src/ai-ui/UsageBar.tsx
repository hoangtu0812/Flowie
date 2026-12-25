// The plan usage in the status bar, after Orca's status-bar usage and prototype v3: per agent a logo,
// a 48×6 bar and "12% 2h 48m · 74% 4d 6h" (the 5-hour window and the week, each with when it resets),
// then a refresh button. A window at its limit says "Hit limit · resets …". Clicking an agent opens one
// panel with every agent's windows, plan and when they were read. Nothing here ever shows an error box.
// VI: Usage gói ở thanh dưới, theo Orca và prototype v3: mỗi agent một logo, thanh 48×6 và "12% 2h 48m · 74%
// VI: 4d 6h" (cửa sổ 5 giờ và tuần, kèm lúc làm mới), rồi nút làm mới. Cửa sổ đã chạm giới hạn ghi "Hit limit ·
// VI: resets …". Bấm một agent thì mở một bảng gồm cửa sổ, gói và lúc đọc số liệu của mọi agent. Không chỗ nào
// VI: bung hộp báo lỗi.
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { ProviderUsage, UsageWindow } from '../ai/types';
import { api } from './api';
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

export function UsageBar({ room = 0 }: { room?: Room }) {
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
      <span className="relative flex shrink-0 items-center gap-3 whitespace-nowrap" data-usage>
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
         {/* Every agent in one panel, as prototype v3's Usage popover. It opens upwards from the status bar; with
             three agents it is taller than a short window, so it stops below the window's top and scrolls.
             VI: Mọi agent trong một bảng, như popover Usage của prototype v3. Bảng mở lên trên từ thanh trạng thái;
             với ba agent nó cao hơn một cửa sổ thấp, nên dừng dưới mép trên cửa sổ và cuộn được. */}
         <Popover
            open={open}
            onClose={() => setOpen(false)}
            className="bottom-6 left-0 whitespace-normal max-h-[calc(100vh-3rem)] w-80 overflow-y-auto"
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
