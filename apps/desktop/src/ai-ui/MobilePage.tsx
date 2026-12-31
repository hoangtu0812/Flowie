// The Mobile page: what the phone side looks like from here, with the phones paired to
// this computer (each can be removed) and a way to pair another, which opens the QR code
// (MobileDialog). Beside it, a phone shows this computer's own worktrees as the app lists them.
// VI: Trang Mobile: phía điện thoại trông thế nào từ đây, với các điện thoại đã ghép đôi với máy này (mỗi cái
// VI: xoá được) và cách ghép thêm, mở ra mã QR (MobileDialog). Bên cạnh, một chiếc điện thoại hiện các worktree của chính máy
// VI: này như app liệt kê.
import { ChevronRight, Plus, Smartphone, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MobileStatus } from '../ai/types';
import { api } from './api';
import { needsYou } from './inbox';
import { Switch } from './settings-ui';
import { showProblem, useApp, useSay } from './store';
import { AgentLogo, cn, IconButton, shortTimeAgo, StatusGlyph } from './ui';

export function MobilePage() {
   const say = useSay();
   const [status, setStatus] = useState<MobileStatus>();
   const pairing = useApp((state) => !!state.mobileOpen);
   useEffect(() => {
      const read = () => void api.mobile.status().then(setStatus, () => {});
      read();
      const timer = setInterval(read, 3000);
      return () => clearInterval(timer);
   }, [pairing]);
   const devices = status?.devices ?? [];
   const allowances = [
      {
         on: status?.push,
         name: say({ vi: 'Cho điện thoại push và merge', en: 'Let phones push and merge' }),
         about: say({ vi: 'Tắt thì máy này từ chối nút Push và Merge của điện thoại. Lệnh gõ trong terminal và việc nhờ agent không bị chặn.', en: 'Off, this computer refuses the phone’s Push and Merge buttons. Commands typed in a terminal and work given to an agent are not blocked.' }),
         change: api.mobile.allowPush,
      },
      {
         on: status?.deploy,
         name: say({ vi: 'Cho điện thoại duyệt deploy', en: 'Let phones approve a deploy' }),
         about: say({ vi: 'Tắt thì chỉ duyệt deploy của quy trình được trên máy này. Điện thoại vẫn trả lại, dừng hoặc chỉ mở pull request được. Lệnh gõ trong terminal và việc nhờ agent không bị chặn.', en: 'Off, a flow’s deploy is approved only on this computer. A phone can still send the work back, stop it or only open the pull request. Commands typed in a terminal and work given to an agent are not blocked.' }),
         change: api.mobile.allowDeploy,
      },
      {
         on: status?.stop,
         name: say({ vi: 'Cho điện thoại dừng chương trình', en: 'Let phones stop programs' }),
         about: say({ vi: 'Bật thì trang Processes trên điện thoại dừng được chương trình mà agent và terminal đã mở, sau khi hỏi lại. Các phần của Flowie không bao giờ dừng được từ đó.', en: 'On, the Processes page of a phone can stop what agents and terminals have started, after asking. The parts of Flowie can never be stopped from there.' }),
         change: api.mobile.allowStop,
      },
      {
         on: status?.pages,
         name: say({ vi: 'Cho điện thoại xem trang web của máy này', en: 'Let phones see web pages of this computer' }),
         about: say({ vi: 'Trang đang chạy trên localhost, như một server phát triển. Điện thoại hỏi bạn trước với từng cổng. Tắt thì mọi cổng đã cho phép bị xoá.', en: 'Pages that run on localhost, such as a development server. The phone asks you first for each port. Off, every port you allowed is forgotten.' }),
         change: api.mobile.allowPages,
      },
   ];
   return (
      <div
         data-mobile-page
         className="absolute inset-0 flex items-center justify-center gap-16 overflow-auto px-10 py-8"
         style={{ backgroundImage: 'radial-gradient(color-mix(in srgb, currentColor 9%, transparent) 1px, transparent 1px)', backgroundSize: '14px 14px' }}
      >
         <div className="flex max-w-[440px] flex-col gap-4">
            <span className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Flowie Mobile</span>
            <h1 className="m-0 text-[44px] leading-[1.05] font-bold tracking-tight">
               {devices.length
                  ? say({ vi: 'Điện thoại của bạn đã được ghép đôi.', en: 'Your phone is paired.' })
                  : say({ vi: 'Dùng Flowie AI trên điện thoại.', en: 'Take Flowie AI with you.' })}
            </h1>
            <p className="m-0 text-[14px] text-muted-foreground">
               {devices.length
                  ? say({ vi: 'Mở Flowie trên điện thoại để làm tiếp, hoặc ghép thêm thiết bị.', en: 'Open Flowie on your phone to pick up where you left off, or pair another device.' })
                  : say({
                       vi: 'Xem agent đang làm gì, trả lời “Cần bạn”, chat và gõ vào terminal khi không ngồi ở máy. Mọi dữ liệu được mã hoá đầu cuối.',
                       en: 'See what agents are doing, answer what needs you, chat and type into terminals away from your desk. Everything is end-to-end encrypted.',
                    })}
            </p>
            {status?.paused && <p role="alert" className="m-0 text-[13px] text-destructive">{say(status.paused)}</p>}
            {devices.map((device) => (
               <div key={device.id} data-device={device.name} className="flex items-center gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                  <span className="inline-flex size-8 items-center justify-center rounded-lg border border-border">
                     <Smartphone className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                     <b className="truncate">{device.name}</b>
                     <span className="text-xs text-muted-foreground">
                        {say({ vi: 'Ghép đôi', en: 'Paired' })} {new Date(device.pairedAt).toLocaleDateString()} ·{' '}
                        {device.online ? say({ vi: 'đang kết nối', en: 'online' }) : shortTimeAgo(device.lastSeen ?? device.pairedAt)}
                     </span>
                  </span>
                  <IconButton
                     label={say({ vi: `Xoá ${device.name}`, en: `Remove ${device.name}` })}
                     onClick={() => void api.mobile.revoke(device.id).then(setStatus, showProblem)}
                  >
                     <Trash2 />
                  </IconButton>
               </div>
            ))}
            {!!devices.length && allowances.map(({ on, name, about, change }) => on !== undefined && (
               <div key={name} className="flex items-center gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                     <b>{name}</b>
                     <span className="text-xs text-muted-foreground">{about}</span>
                  </span>
                  <Switch
                     on={on}
                     label={name}
                     onChange={(next) => void change(next).then(setStatus, showProblem)}
                  />
               </div>
            ))}
            {devices.flatMap((device) => (device.ports ?? []).map((port) => (
               <div key={`${device.id}:${port}`} data-page-port={port} className="flex items-center gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                     <b>localhost:{port}</b>
                     <span className="truncate text-xs text-muted-foreground">{say({ vi: `${device.name} được xem`, en: `${device.name} may see it` })}</span>
                  </span>
                  <IconButton
                     label={say({ vi: `Không cho ${device.name} xem localhost:${port} nữa`, en: `Stop ${device.name} from seeing localhost:${port}` })}
                     onClick={() => void api.mobile.forbidPage(device.id, port).then(setStatus, showProblem)}
                  >
                     <Trash2 />
                  </IconButton>
               </div>
            )))}
            <div className="flex items-center gap-2">
               <button
                  type="button"
                  onClick={() => useApp.setState({ mobileOpen: true })}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-3.5 text-[13px] font-medium hover:bg-foreground/4"
               >
                  <Smartphone className="size-4" />
                  {devices.length ? say({ vi: 'Ghép thêm thiết bị', en: 'Pair another device' }) : say({ vi: 'Ghép điện thoại', en: 'Pair a phone' })}
               </button>
               {status?.enabled && (
                  <button
                     type="button"
                     onClick={() => void api.mobile.enable(false).then(setStatus, showProblem)}
                     className="h-9 rounded-lg px-3 text-[13px] text-muted-foreground hover:bg-foreground/6"
                  >
                     {say({ vi: 'Tắt kết nối điện thoại', en: 'Turn phone access off' })}
                  </button>
               )}
            </div>
         </div>
         <Phone />
      </div>
   );
}

// A phone drawn in the page, showing this computer's worktrees as the Flowie app would.
// VI: Một chiếc điện thoại vẽ trong trang, hiện các worktree của máy này như app Flowie sẽ hiện.
function Phone() {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const statuses = useApp((state) => state.agentStatus);
   const tabs = useApp((state) => state.tabsByWorktree);
   const recent = listings
      .flatMap(({ worktrees }) => worktrees)
      .map((worktree) => {
         const rows = (tabs[worktree.id] ?? []).map((tab) => statuses[`${tab.id}:main`]).filter(Boolean);
         const top = rows.find(needsYou) ?? rows.find((one) => one.state === 'working') ?? rows[0];
         return { worktree, top };
      })
      .filter(({ top }) => top)
      .sort((a, b) => (b.top?.updatedAt ?? 0) - (a.top?.updatedAt ?? 0))
      .slice(0, 3);
   const count = listings.flatMap(({ worktrees }) => worktrees).length;
   const box = 'flex flex-col overflow-hidden rounded-xl bg-white/6';
   return (
      <div className="hidden shrink-0 rounded-[44px] bg-neutral-950 p-3 shadow-2xl lg:block" aria-hidden="true">
         <div className="flex h-[600px] w-[300px] flex-col gap-4 rounded-[34px] bg-neutral-900 px-4 pt-7 pb-4 text-[13px] text-white">
            <b className="text-[18px]">Flowie</b>
            <div className="flex flex-col gap-1.5">
               <b>{say({ vi: 'Làm tiếp', en: 'Jump back in' })}</b>
               <div className={box}>
                  {recent.length ? (
                     recent.map(({ worktree, top }) => (
                        <div key={worktree.id} className="flex items-center gap-2 border-b border-white/8 px-3 py-2 last:border-0">
                           <StatusGlyph state={top!.state} />
                           <span className="flex min-w-0 flex-1 flex-col">
                              <span className="truncate font-medium">{worktree.displayName || worktree.name}</span>
                              <span className={cn('truncate text-[11px]', needsYou(top!) ? 'text-red-400' : 'text-white/55')}>
                                 {needsYou(top!) ? 'Waiting for input' : top!.state === 'working' ? 'Working' : 'Idle'} · {say({ vi: 'Máy này', en: 'This computer' })}
                              </span>
                           </span>
                           {top!.agent && <AgentLogo agent={top!.agent} />}
                           <ChevronRight className="size-3.5 text-white/40" />
                        </div>
                     ))
                  ) : (
                     <span className="px-3 py-2 text-white/55">{say({ vi: 'Chưa có agent nào chạy.', en: 'No agents running yet.' })}</span>
                  )}
               </div>
            </div>
            <div className="flex flex-col gap-1.5">
               <b>Desktops</b>
               <div className={box}>
                  <div className="flex items-center gap-2 px-3 py-2">
                     <span className="size-2 rounded-full bg-emerald-400" />
                     <span className="flex flex-1 flex-col">
                        <span className="font-medium">{say({ vi: 'Máy này', en: 'This computer' })}</span>
                        <span className="text-[11px] text-white/55">{count} worktrees</span>
                     </span>
                     <ChevronRight className="size-3.5 text-white/40" />
                  </div>
               </div>
            </div>
            <div className="flex flex-col gap-1.5">
               <b>Automations</b>
               <div className={cn(box, 'px-3 py-2 text-white/70')}>{say({ vi: 'Lên lịch cho agent và xem các lần chạy', en: 'Schedule agent work and view runs' })}</div>
            </div>
            <span className="flex-1" />
            <span className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white/90 font-medium text-neutral-900">
               <Plus className="size-4" />
               New workspace
            </span>
         </div>
      </div>
   );
}
