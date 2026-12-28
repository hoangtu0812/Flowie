// The plan usage, in the top bar or at the foot of the list, after Orca's usage and prototype v3: per agent a logo, a 48×6 bar
// and the percent of its 5-hour window. The tooltip says "12% 2h 48m · 74% 4d 6h" (that window and the week, each with when it
// resets), or "Hit limit · resets …". Clicking an agent opens one panel with every agent's windows, plan and when they were
// read. Nothing here ever shows an error box.
// VI: Usage gói, ở thanh trên hoặc ở chân danh sách, theo Orca và prototype v3: mỗi agent một logo, thanh 48×6 và phần trăm của cửa sổ
// VI: 5 giờ. Tooltip ghi "12% 2h 48m · 74% 4d 6h" (cửa sổ đó và tuần, kèm lúc làm mới), hoặc "Hit limit · resets …". Bấm một
// VI: agent thì mở một bảng gồm cửa sổ, gói và lúc đọc số liệu của mọi agent. Không chỗ nào bung hộp báo lỗi.
import { ClockAlert, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import type { ProviderUsage, UsageWindow } from '../ai/types';
import { runsOutAt } from '../ai/usage-pace';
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

export const tone = (used: number) =>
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

// When a window will run out by the pace so far (usage-pace.ts). The numbers may be some minutes old, so it is never a time already
// past, and nothing once the window has reset. VI: Khi nào một cửa sổ sẽ hết theo đà từ đầu tới nay (usage-pace.ts). Số liệu có thể cũ vài phút, nên không bao giờ là giờ
// VI: đã qua, và không có gì khi cửa sổ đã được làm mới.
function outAt(window: UsageWindow, readAt: number) {
   const at = runsOutAt(window, readAt);
   return at && window.resetsAt! > Date.now() ? Math.max(at, Date.now()) : undefined;
}
// The first of an agent's windows to run out; none once one is used up, which the bar says instead.
// VI: Cửa sổ hết sớm nhất của một agent; không có khi một cửa sổ đã hết, lúc đó thanh nói điều này.
export const outOf = ({ windows, checkedAt }: ProviderUsage) =>
   windows.some(({ usedPercent }) => usedPercent >= 100)
      ? undefined
      : windows
           .map((window) => ({ window, at: outAt(window, checkedAt) ?? Infinity }))
           .filter(({ at }) => at < Infinity)
           .sort((one, other) => one.at - other.at)[0];

// "14:05", with the day when that is not today. VI: "14:05", kèm thứ khi không phải hôm nay.
function clock(at: number, lang: string) {
   const day = new Date(at).toDateString() === new Date().toDateString() ? {} : ({ weekday: 'short' } as const);
   return new Date(at).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { ...day, hour: '2-digit', minute: '2-digit' });
}
const estimate = (when: string) => ({ vi: `Ước tính: với đà này sẽ hết khoảng ${when}`, en: `Estimate: at this pace it runs out around ${when}` });
const WARNS = 'text-[color-mix(in_oklab,var(--agent-question)_80%,var(--foreground))]';

// The clock and time of the first of these agents to run out. `short` leaves the time to its title. VI: Đồng hồ và giờ của agent hết sớm nhất trong các agent này. `short` để giờ trong lời chú.
export function RunsOut({ usage, short }: { usage: ProviderUsage[]; short?: boolean }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const [first] = usage.flatMap((one) => ((out) => (out ? [{ agent: one.agent, ...out }] : []))(outOf(one))).sort((one, other) => one.at - other.at);
   if (!first) return null;
   const when = clock(first.at, lang);
   return (
      <span data-usage-out title={`${usage.length > 1 ? `${AGENT_NAMES[first.agent]} · ` : ''}${first.window.label} · ${say(estimate(when))}`} className={cn('flex items-center gap-0.5 font-mono text-[11px]', WARNS)}>
         <ClockAlert role="img" aria-label={say(estimate(when))} className="size-3" />
         {!short && `~${when}`}
      </span>
   );
}

export const sessionOf = (one: ProviderUsage) => one.windows.find(({ key }) => key === 'session') ?? one.windows[0];

export const mostUsed = (usage: ProviderUsage[]) => [...usage].sort((a, b) => (sessionOf(b)?.usedPercent ?? -1) - (sessionOf(a)?.usedPercent ?? -1));

function useRefresh() {
   const [busy, setBusy] = useState(false);
   const refresh = () => {
      setBusy(true);
      void api.usage
         .refresh()
         .then((all) => useApp.setState({ usage: all }))
         .catch(() => {})
         .finally(() => setBusy(false));
   };
   return [busy, refresh] as const;
}

// `least` shows only the most used agent and how many more. `top` is the top bar: the panel opens downwards from its right end
// and holds the refresh button. VI: `least` chỉ hiện agent dùng nhiều nhất và số còn lại. `top` là thanh trên: bảng mở xuống từ mép phải và giữ nút làm mới.
export function UsageBar({ least, top }: { least?: boolean; top?: boolean }) {
   const say = useSay();
   const usage = useApp((state) => state.usage);
   const left = useApp((state) => state.settings?.usage?.show === 'left');
   const [open, setOpen] = useState(false);
   const [busy, refresh] = useRefresh();
   if (!usage.length) return null;
   const shownAgents = least ? mostUsed(usage).slice(0, 1) : usage;
   return (
      <span className={cn('relative flex shrink-0 flex-wrap items-center whitespace-nowrap', top ? 'gap-x-3' : 'gap-x-0.5')} data-usage>
         {shownAgents.map((one) => {
            const session = sessionOf(one);
            const stale = one.checkedAt > 0 && Date.now() - one.checkedAt > STALE;
            return (
               <button
                  key={one.agent}
                  type="button"
                  data-usage-agent={one.agent}
                  title={`${AGENT_NAMES[one.agent]} · ${summary(one, left)}`}
                  onClick={() => setOpen(!open)}
                  className={cn(
                     'flex h-[18px] items-center gap-1.5 rounded px-1 hover:bg-foreground/8',
                     stale && 'opacity-60'
                  )}
               >
                  <AgentLogo agent={one.agent} className="size-[13px]" />
                  {session && (top || !outOf(one)) && (
                     <span className={cn('h-1.5 overflow-hidden rounded-full bg-foreground/12', top ? 'w-12' : 'w-4')}>
                        <span
                           className={cn('block h-full', tone(session.usedPercent))}
                           style={{ width: `${Math.min(100, session.usedPercent)}%` }}
                        />
                     </span>
                  )}
                  {session && <span className="font-mono text-[11px]">{shown(session, left)}%</span>}
                  {/* The foot of the list has one line for every agent, so there the mark takes the small bar's place and the time is in its title.
                      VI: Chân danh sách chỉ có một dòng cho mọi agent, nên ở đó dấu này thay thanh nhỏ và giờ nằm trong lời chú của nó. */}
                  <RunsOut usage={[one]} short={!top} />
               </button>
            );
         })}
         {usage.length > shownAgents.length && (
            <button type="button" data-usage-more onClick={() => setOpen(!open)} className="flex h-[18px] items-center gap-0.5 rounded px-1 font-mono text-[11px] hover:bg-foreground/8">
               +{usage.length - shownAgents.length}
               <RunsOut usage={mostUsed(usage).slice(1)} short />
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
         {/* Every agent in one panel, as prototype v3's Usage popover. It opens upwards from the foot of the list;
             with three agents it is taller than a short window, so it stops below the window's top and scrolls.
             VI: Mọi agent trong một bảng, như popover Usage của prototype v3. Bảng mở lên trên từ chân danh sách;
             với ba agent nó cao hơn một cửa sổ thấp, nên dừng dưới mép trên cửa sổ và cuộn được. */}
         <Popover
            open={open}
            onClose={() => setOpen(false)}
            className={cn('max-h-[calc(100vh-3.5rem)] w-80 overflow-y-auto whitespace-normal', top ? 'top-8 right-0' : 'bottom-6 left-0')}
         >
            <UsagePanel />
         </Popover>
      </span>
   );
}

// Every agent's limits, with the button that reads them again. VI: Hạn mức của mọi agent, kèm nút đọc lại.
export function UsagePanel() {
   const say = useSay();
   const usage = useApp((state) => state.usage);
   const left = useApp((state) => state.settings?.usage?.show === 'left');
   const [busy, refresh] = useRefresh();
   const read = Math.max(...usage.map(({ checkedAt }) => checkedAt));
   return (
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
   const lang = useApp((state) => state.lang);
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
         {usage.windows.map((window) => ({ window, out: outAt(window, usage.checkedAt) })).map(({ window, out }) => (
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
               {out && <span className={cn('text-xs', WARNS)}>{say(estimate(clock(out, lang)))}</span>}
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

// The sessions running: each terminal, and each chat that is working or waiting; they go on after the app closes.
// VI: Số phiên đang chạy: mỗi terminal, và mỗi chat đang làm hay đang chờ; chúng vẫn chạy sau khi đóng app.
export function useSessions() {
   const statuses = useApp((state) => state.agentStatus);
   const terminals = useApp((state) => Object.keys(state.ptyIdByTabId).length);
   // The tabs come whole and the chat ids are worked out here, so the selector stays stable.
   // VI: Lấy nguyên danh sách tab rồi tính id chat ở đây, để selector giữ ổn định.
   const tabs = useApp((state) => state.tabsByWorktree);
   const chats = new Set(Object.values(tabs).flat().filter(({ contentType }) => contentType === 'agent-session').map(({ id }) => id));
   const busy = Object.values(statuses).filter(({ tabId, state }) => chats.has(tabId) && (state === 'working' || state === 'blocked')).length;
   return terminals + busy;
}
export const sessionsText = (sessions: number) => ({ vi: `${sessions} phiên chạy · vẫn chạy khi đóng app`, en: `${sessions} running · keeps running when the app closes` });

// A new Flowie downloading, then the restart that installs it; the taskbar button shows the download too. `bare` for
// a bar without room for words: its mark only.
// VI: Bản Flowie mới đang tải, rồi nút khởi động lại để cài; nút taskbar cũng hiện tiến trình tải. `bare` cho thanh hết chỗ cho chữ: chỉ còn dấu.
export function UpdatePill({ bare }: { bare?: boolean }) {
   const say = useSay();
   const update = useApp((state) => state.update);
   const waiting = { vi: `Cập nhật khi agent xong · còn ${update.waits}`, en: `Updates when agents finish · ${update.waits} left` };
   const pill = 'flex h-7 items-center gap-1.5 rounded-full bg-primary px-3 text-primary-foreground hover:bg-primary/90';
   return update.waits !== undefined ? (
      <span className="flex h-7 items-center gap-1.5 rounded-full bg-foreground/10 pr-1.5 pl-2 text-foreground" title={say(waiting)} data-update-waits={update.waits}>
         <RefreshCw className="size-3" />
         {say({ vi: `Chờ ${update.waits} agent`, en: `Waits for ${update.waits}` })}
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
            <span className="tabular-nums">{update.percent}%</span>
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
