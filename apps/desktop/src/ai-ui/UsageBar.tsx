// The plan usage in the status bar, after Orca's status-bar usage and prototype v3: per agent a logo,
// a 48×6 bar and "12% 2h 48m · 74% 4d 6h" (the 5-hour window and the week, each with when it resets),
// then a refresh button. A window at its limit says "Hit limit · resets …". Clicking an agent opens its
// windows, plan and when they were read. Nothing here ever shows an error box.
// VI: Usage gói ở thanh dưới, theo Orca và prototype v3: mỗi agent một logo, thanh 48×6 và "12% 2h 48m · 74%
// VI: 4d 6h" (cửa sổ 5 giờ và tuần, kèm lúc làm mới), rồi nút làm mới. Cửa sổ đã chạm giới hạn ghi "Hit limit ·
// VI: resets …". Bấm một agent thì mở các cửa sổ, gói và lúc đọc số liệu. Không chỗ nào bung hộp báo lỗi.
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

function shown(window: UsageWindow, left: boolean) {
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

export function UsageBar() {
   const say = useSay();
   const usage = useApp((state) => state.usage);
   const left = useApp((state) => state.settings?.usage?.show === 'left');
   const [open, setOpen] = useState<ProviderUsage['agent'] | null>(null);
   const [busy, setBusy] = useState(false);
   if (!usage.length) return null;
   return (
      <span className="flex items-center gap-3" data-usage>
         {usage.map((one) => {
            const session = one.windows.find(({ key }) => key === 'session') ?? one.windows[0];
            const stale = one.checkedAt > 0 && Date.now() - one.checkedAt > STALE;
            return (
               <span key={one.agent} className="relative">
                  <button
                     type="button"
                     data-usage-agent={one.agent}
                     onClick={() => setOpen(open === one.agent ? null : one.agent)}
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
                     <span className="font-mono text-[11px]">{summary(one, left)}</span>
                  </button>
                  <Popover
                     open={open === one.agent}
                     onClose={() => setOpen(null)}
                     className="right-0 bottom-6 w-72"
                  >
                     <Details usage={one} left={left} />
                  </Popover>
               </span>
            );
         })}
         <button
            type="button"
            aria-label={say({ vi: 'Làm mới usage', en: 'Refresh usage' })}
            title={say({ vi: 'Làm mới usage', en: 'Refresh usage' })}
            disabled={busy}
            onClick={() => {
               setBusy(true);
               void api.usage
                  .refresh()
                  .then((all) => useApp.setState({ usage: all }))
                  .catch(() => {})
                  .finally(() => setBusy(false));
            }}
            className="inline-flex size-[18px] items-center justify-center rounded hover:bg-foreground/8"
         >
            <RefreshCw className={cn('size-3', busy && 'animate-spin')} />
         </button>
      </span>
   );
}

function Details({ usage, left }: { usage: ProviderUsage; left: boolean }) {
   const say = useSay();
   const stale = usage.checkedAt > 0 && Date.now() - usage.checkedAt > STALE;
   return (
      <div className="flex flex-col gap-2.5 p-2 text-[12.5px]" data-usage-details={usage.agent}>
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
