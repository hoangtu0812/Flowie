// Chat between people (DTD-2335): the chat page of Flowie web. Once signed in the page stays for as long as the app is open, out of sight
// on every other view, so its number and its notices go on; signed out there is no page at all.
// VI: Chat giữa người với người (DTD-2335): trang chat của Flowie web. Đã đăng nhập thì trang ở lại suốt lúc app mở, khuất đi ở mọi màn khác,
// VI: để số chưa đọc và thông báo vẫn chạy; đã đăng xuất thì không có trang nào.
import { ShieldAlert, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, RequestFailed } from './api';
import { Guest } from './Guest';
import { usePeople } from './people';
import { showProblem, useApp, useSay } from './store';
import { cn } from './ui';

export function PeoplePage() {
   const seen = useApp((state) => state.view === 'people');
   const stage = usePeople((state) => state.stage);
   const page = useRef<HTMLElement>(undefined);
   const shown = stage === 'open' || stage === 'page';
   // The page tells no message while the person is in it, which it knows by the focus. VI: Trang không báo tin khi người dùng đang ở trong nó, và nó biết điều này qua focus.
   useEffect(() => {
      if (seen && shown) page.current?.focus();
   }, [seen, shown]);
   if (stage === 'off') return seen ? <SignedOut /> : null;
   return (
      <section aria-label="Chat" data-people={stage} className={cn('relative min-w-0 flex-1', !seen && 'hidden')}>
         <div className={cn('absolute inset-0', !shown && 'invisible')}>
            <Guest
               partition="persist:flowie-people"
               onReady={(key, guest) => {
                  page.current = guest;
                  void api.people.keep(key).catch(showProblem);
               }}
            />
         </div>
         {!shown && <Waiting />}
      </section>
   );
}

function SignedOut() {
   const say = useSay();
   const { address, ended } = usePeople();
   // The server the tasks come from is the likely one. VI: Máy chủ đang lấy task nhiều khả năng cũng là máy chủ này.
   const [typed, setTyped] = useState(() => address || useApp.getState().settings?.flowie?.address || '');
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useState<{ vi: string; en: string }>();
   const connect = (event: FormEvent) => {
      event.preventDefault();
      setBusy(true);
      setWrong(undefined);
      void api.people.connect(typed).catch((cause) => (cause instanceof RequestFailed && cause.failure.vi && cause.failure.en ? setWrong({ vi: cause.failure.vi, en: cause.failure.en }) : showProblem(cause))).finally(() => setBusy(false));
   };
   return (
      <section aria-label="Chat" data-people="off" className="flex min-w-0 flex-1 overflow-auto">
         <form onSubmit={connect} className={EMPTY}>
            <Faces />
            <b className="text-sm font-medium text-foreground">{say({ vi: 'Đăng nhập Flowie để chat', en: 'Sign in to Flowie to chat' })}</b>
            {ended && <p role="status" className="m-0 max-w-[364px]">{say({ vi: 'Phiên đăng nhập đã hết. Đăng nhập lại để chat tiếp.', en: 'Your session has ended. Sign in again to go on.' })}</p>}
            <p className="m-0 max-w-[364px]">
               {say({
                  vi: 'Chat chạy trên máy chủ Flowie của bạn. Agent, terminal và tệp của bạn vẫn ở trên máy này.',
                  en: 'Chat runs on your Flowie server. Your agents, terminals and files stay on this computer.',
               })}
            </p>
            <input
               value={typed}
               onChange={(event) => setTyped(event.target.value)}
               aria-label={say({ vi: 'Máy chủ', en: 'Server' })}
               aria-invalid={!!wrong}
               placeholder="https://"
               spellCheck={false}
               className={cn('h-8 w-full max-w-[294px] shrink-0 rounded-md border bg-transparent px-2.5 text-xs text-foreground shadow-xs placeholder:text-muted-foreground', wrong ? 'border-removed' : 'border-border')}
            />
            {wrong && <p role="alert" className="m-0 max-w-[294px] text-removed">{say(wrong)}</p>}
            <button type="submit" disabled={busy || !typed.trim()} className={cn(BUTTON, 'h-8 bg-primary px-3.5 text-primary-foreground hover:bg-primary/90')}>
               {say({ vi: 'Đăng nhập', en: 'Sign in' })}
            </button>
         </form>
      </section>
   );
}

function Waiting() {
   const say = useSay();
   const { stage, host } = usePeople();
   if (stage === 'opening') return null;
   return (
      <div role="alert" className="absolute inset-0 flex overflow-auto">
         <div className={EMPTY}>
            {stage === 'failed' ? <WifiOff aria-hidden className="size-3.5 shrink-0" /> : <ShieldAlert aria-hidden className="size-3.5 shrink-0" />}
            <b className="font-medium text-foreground">
               {stage === 'failed'
                  ? say({ vi: 'Không kết nối được máy chủ Flowie.', en: 'Could not reach the Flowie server.' })
                  : say({ vi: `Đăng nhập dẫn tới ${host}, nơi Flowie không mở.`, en: `Signing in led to ${host}, which Flowie does not open.` })}
            </b>
            <span>
               {stage === 'failed'
                  ? say({ vi: 'Kiểm tra mạng hoặc VPN.', en: 'Check your network or VPN.' })
                  : say({ vi: 'Hỏi quản trị viên Flowie của bạn về cách đăng nhập này.', en: 'Ask your Flowie administrator about this way of signing in.' })}
            </span>
            <button type="button" onClick={() => void api.people.reopen().catch(showProblem)} className={cn(BUTTON, 'h-7 border border-border bg-background px-2.5 text-foreground hover:bg-accent')}>
               {say({ vi: 'Thử lại', en: 'Try again' })}
            </button>
         </div>
      </div>
   );
}

// The sizes of the approved mockup as it is drawn (DTD-2332): one rem is 14px there. VI: Kích thước theo bản mẫu đã duyệt như khi vẽ ra (DTD-2332): ở đó một rem là 14px.
const EMPTY = 'm-auto flex w-full flex-col items-center gap-[7px] px-3.5 py-14 text-center text-xs text-muted-foreground';
const BUTTON = 'inline-flex shrink-0 items-center justify-center rounded-md text-xs leading-none font-medium whitespace-nowrap shadow-xs transition-colors disabled:pointer-events-none disabled:opacity-50';

// Three drawn faces, of nobody. VI: Ba khuôn mặt vẽ, không phải của ai.
const FACES = [
   { back: '#e9dcff', skin: '#f4cbab', shirt: '#6d3fc4', hair: '#33211a', style: 'M19 28c0-11 6-16 13-16s13 5 13 16c-6-1-11-4-14-9-3 5-7 8-12 9z', long: true },
   { back: '#cfe0ff', skin: '#eebd97', shirt: '#3451c6', hair: '#231a15', style: 'M18.5 27C18 15 24 11 33 11c9 0 13.5 6 12.5 16-2-5-3-7-6-9-5 3-12 4-17.5 3-1.5 1.5-2.5 3.5-3.5 6z', glasses: true },
   { back: '#ffdcc2', skin: '#dfa57c', shirt: '#b4530f', hair: '#1d1613', style: 'M19 25c0-10 6-14 13-14s13 4 13 14c-3-4-4-6-6-7-4 1.5-10 1.5-14 0-2 1-4 3-6 7z' },
];

const Faces = () => (
   <div aria-hidden className="flex shrink-0 -space-x-[10.5px]">
      {FACES.map(({ back, skin, shirt, hair, style, long, glasses }) => (
         <svg key={back} viewBox="0 0 64 64" className="size-14 rounded-full">
            <rect width="64" height="64" fill={back} />
            {long && <path d="M14 54V28C14 15 22 8 32 8s18 7 18 20v26z" fill={hair} />}
            <path d="M10 66c1-13 10-19 22-19s21 6 22 19z" fill={shirt} />
            <g fill={skin}>
               <path d="M27 38h10v10c-2 3-8 3-10 0z" />
               <circle cx="19" cy="30" r="2.6" />
               <circle cx="45" cy="30" r="2.6" />
               <ellipse cx="32" cy="28" rx="13" ry="15" />
            </g>
            <path d={style} fill={hair} />
            {glasses && <path d="M21.9 29a4.6 4.6 0 1 0 9.2 0a4.6 4.6 0 1 0-9.2 0M32.9 29a4.6 4.6 0 1 0 9.2 0a4.6 4.6 0 1 0-9.2 0M31.1 28.5h1.8" fill="none" stroke="#2b2b33" strokeWidth="1.3" />}
            <circle cx="26.5" cy="29" r="1.7" fill="#2a1d18" />
            <circle cx="37.5" cy="29" r="1.7" fill="#2a1d18" />
            <path d="M27.5 35.5q4.5 3.8 9 0" fill="none" stroke="#9c4a3c" strokeWidth="1.6" strokeLinecap="round" />
         </svg>
      ))}
   </div>
);
