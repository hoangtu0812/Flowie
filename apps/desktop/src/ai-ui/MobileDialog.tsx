// "Flowie AI on your phone", after prototype v3 and Orca's pairing screen: step 1 installs the app,
// step 2 shows a one-time QR code for the same network or Tailscale, and the paired phones are listed
// with Revoke. Turning mobile off closes the port on this computer.
// VI: "Flowie AI trên điện thoại", theo prototype v3 và màn ghép đôi của Orca: bước 1 cài app, bước 2 hiện mã
// VI: QR dùng một lần cho cùng mạng hoặc Tailscale, và liệt kê điện thoại đã ghép đôi kèm Thu hồi. Tắt mobile
// VI: thì đóng cổng trên máy này.
import { Smartphone, Wifi, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MobileStatus } from '../ai/types';
import { api } from './api';
import { showProblem, useApp, useSay } from './store';
import { Button, cn, Dialog, IconButton, shortTimeAgo } from './ui';

export function MobileDialog() {
   const say = useSay();
   const open = useApp((state) => !!state.mobileOpen);
   const [step, setStep] = useState<1 | 2>(1);
   const [status, setStatus] = useState<MobileStatus>();
   const [code, setCode] = useState<{ qr: string; url: string; expires: number }>();
   const [tailscale, setTailscale] = useState(false);
   const [, tick] = useState(0);
   const close = () => useApp.setState({ mobileOpen: false });

   useEffect(() => {
      if (!open) return;
      void api.mobile.status().then((value) => {
         setStatus(value);
         setStep(value.devices.length ? 2 : 1);
      }, showProblem);
      const timer = setInterval(() => {
         tick((count) => count + 1);
         void api.mobile.status().then(setStatus, () => {});
      }, 3000);
      return () => clearInterval(timer);
   }, [open]);

   const makeCode = (viaTailscale = tailscale) =>
      void api.mobile.offer(viaTailscale).then((made) => {
         setCode(made);
         void api.mobile.status().then(setStatus, () => {});
      }, showProblem);

   useEffect(() => {
      if (open && step === 2) makeCode();
   }, [open, step]);

   const hasTailscale = !!status?.endpoints.some((one) => one.tailscale);
   const left = code ? Math.max(0, code.expires - Date.now()) : 0;
   return (
      <Dialog open={open} onClose={close} width="w-[580px]">
         <div className="flex items-center">
            <h2 className="m-0 flex-1 text-lg font-semibold">
               {say({ vi: 'Flowie AI trên điện thoại', en: 'Flowie AI on your phone' })}
            </h2>
            <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={close}>
               <X />
            </IconButton>
         </div>
         <p className="m-0 text-muted-foreground">
            {say({
               vi: 'Xem agent đang làm gì, trả lời “Cần bạn”, chat và gõ vào terminal khi không ngồi ở máy.',
               en: 'See what agents are doing, answer “Needs you”, chat and type into terminals away from your desk.',
            })}
         </p>
         {step === 1 ? (
            <div className="flex flex-col gap-2.5" data-mobile-step="1">
               <div className="text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
                  {say({ vi: 'Bước 1 / 2', en: 'Step 1 / 2' })}
               </div>
               <div className="flex items-start gap-3 rounded-[10px] border border-border px-3.5 py-3">
                  <Smartphone className="mt-0.5 size-5 shrink-0" />
                  <div className="text-[13px]">
                     {say({
                        vi: 'Cài app Flowie trên điện thoại (Android: file APK của đội; hoặc chạy bản phát triển bằng Expo Go).',
                        en: 'Install the Flowie app on your phone (Android: the team’s APK; or run the development build in Expo Go).',
                     })}
                  </div>
               </div>
               <div className="flex justify-end">
                  <Button primary onClick={() => setStep(2)}>
                     {say({ vi: 'Đã cài, tiếp tục', en: 'Installed, continue' })}
                  </Button>
               </div>
            </div>
         ) : (
            <div className="flex items-start gap-5" data-mobile-step="2">
               <div className="flex w-[200px] shrink-0 flex-col items-center gap-1.5">
                  {code ? (
                     <img
                        src={code.qr}
                        alt={say({ vi: 'Mã QR ghép đôi', en: 'Pairing QR code' })}
                        className="size-[200px] rounded-lg bg-white p-1.5"
                        data-pairing-url={code.url}
                     />
                  ) : (
                     <div className="size-[200px] rounded-lg bg-foreground/6" />
                  )}
                  <span className="text-xs text-muted-foreground">
                     {left
                        ? say({
                             vi: `Hết hạn sau ${Math.ceil(left / 60_000)} phút`,
                             en: `Expires in ${Math.ceil(left / 60_000)} min`,
                          })
                        : say({ vi: 'Mã đã hết hạn', en: 'The code has expired' })}
                  </span>
                  <Button className="h-7" onClick={() => makeCode()}>
                     {say({ vi: 'Tạo mã mới', en: 'New code' })}
                  </Button>
               </div>
               <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                  <div className="text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
                     {say({ vi: 'Bước 2 / 2', en: 'Step 2 / 2' })}
                  </div>
                  <div className="text-[13px]">
                     {say({
                        vi: 'Mở app Flowie trên điện thoại, chọn Ghép với máy tính và quét mã.',
                        en: 'Open Flowie on your phone, choose Pair with computer and scan the code.',
                     })}
                  </div>
                  {[false, true].map((viaTailscale) => (
                     <button
                        type="button"
                        key={String(viaTailscale)}
                        disabled={viaTailscale && !hasTailscale}
                        onClick={() => {
                           setTailscale(viaTailscale);
                           makeCode(viaTailscale);
                        }}
                        className={cn(
                           'flex items-start gap-2.5 rounded-[10px] border px-2.5 py-2 text-left disabled:opacity-50',
                           tailscale === viaTailscale ? 'border-foreground/40 bg-pill-active' : 'border-border'
                        )}
                     >
                        <Wifi className="mt-0.5 size-4 shrink-0" />
                        <span className="flex flex-col">
                           <b>
                              {viaTailscale
                                 ? 'Tailscale'
                                 : say({ vi: 'Cùng mạng', en: 'Same network' })}
                           </b>
                           <span className="text-xs text-muted-foreground">
                              {viaTailscale
                                 ? say({
                                      vi: hasTailscale
                                         ? 'Kết nối qua Tailscale từ bất cứ đâu.'
                                         : 'Máy này chưa có Tailscale.',
                                      en: hasTailscale
                                         ? 'Connect through Tailscale from anywhere.'
                                         : 'This computer has no Tailscale.',
                                   })
                                 : say({
                                      vi: 'Điện thoại cùng Wi-Fi với máy này. Không cần tài khoản.',
                                      en: 'The phone is on the same Wi-Fi. No account needed.',
                                   })}
                           </span>
                        </span>
                     </button>
                  ))}
                  <div className="text-xs text-muted-foreground">
                     {say({
                        vi: 'Mã hết hạn sau 10 phút và chỉ dùng được một lần. Mọi dữ liệu được mã hoá đầu cuối; có thể thu hồi thiết bị bất cứ lúc nào.',
                        en: 'The code expires in 10 minutes and works once. Everything is end-to-end encrypted; revoke a device at any time.',
                     })}
                  </div>
               </div>
            </div>
         )}
         {!!status?.devices.length && (
            <div className="flex flex-col gap-1.5" data-mobile-devices>
               <div className="text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
                  {say({ vi: 'Thiết bị đã ghép đôi', en: 'Paired devices' })}
               </div>
               {status.devices.map((device) => (
                  <div
                     key={device.id}
                     data-device={device.name}
                     className="flex items-center gap-2.5 rounded-lg border border-border px-3 py-2"
                  >
                     <span
                        className={cn(
                           'size-2 rounded-full',
                           device.online ? 'bg-agent-done' : 'bg-foreground/25'
                        )}
                     />
                     <span className="min-w-0 flex-1 truncate">{device.name}</span>
                     <span className="text-xs text-muted-foreground">
                        {device.online
                           ? say({ vi: 'đang kết nối', en: 'online' })
                           : shortTimeAgo(device.lastSeen ?? device.pairedAt)}
                     </span>
                     <Button
                        className="h-7"
                        onClick={() =>
                           void api.mobile.revoke(device.id).then(setStatus, showProblem)
                        }
                     >
                        {say({ vi: 'Thu hồi', en: 'Revoke' })}
                     </Button>
                  </div>
               ))}
            </div>
         )}
         {status?.enabled && (
            <div className="flex justify-end">
               <Button
                  className="h-7"
                  onClick={() =>
                     void api.mobile.enable(false).then((value) => {
                        setStatus(value);
                        setCode(undefined);
                        close();
                     }, showProblem)
                  }
               >
                  {say({ vi: 'Tắt kết nối điện thoại', en: 'Turn phone access off' })}
               </Button>
            </div>
         )}
      </Dialog>
   );
}
