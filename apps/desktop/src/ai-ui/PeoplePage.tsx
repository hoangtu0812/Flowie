// Chat between people (DTD-2419): the page of the conversation chosen in the list, or what stands in its place until the person is signed in.
// VI: Chat giữa người với người (DTD-2419): trang của cuộc trò chuyện đang chọn trong danh sách, hoặc phần thay chỗ cho tới khi người dùng đăng nhập.
import { LoaderCircle, ShieldAlert, WifiOff } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import type { Tab } from '../ai/types';
import { api, RequestFailed } from './api';
import { choose, detailsOpen, usePeople } from './people';
import { PeopleDetails } from './PeopleDetails';
import { Account, newChat, PeopleList, toProjects } from './PeopleList';
import { PeopleThread } from './PeopleThread';
import { showProblem, useApp, useSay } from './store';
import { PaneBar } from './Tile';
import { Button, cn } from './ui';

// `beside`: the list on the left stands there with the conversations in it. VI: `beside`: danh sách bên trái đang đứng đó và có các cuộc trò chuyện.
// `apart`: the look whose parts are panes with room between them. VI: `apart`: kiểu hiển thị mà các phần là những khung rời nhau.
export function PeoplePage({ beside, apart }: { beside: boolean; apart: boolean }) {
   const say = useSay();
   const stage = usePeople(({ state }) => state.stage);
   const chosen = usePeople((state) => state.chosen);
   const details = usePeople(detailsOpen);
   const page = useRef<HTMLElement>(null);
   return (
      <section aria-label="Chat" data-people={stage} ref={page} className="@container/people relative flex min-w-0 flex-1 gap-1.5">
         <div className={cn('flex min-w-0 flex-1', apart && (beside || stage !== 'open' || chosen) && 'surface overflow-hidden rounded-xl border border-border')}>
            {stage !== 'open' ? <NotOpen /> : chosen ? (
               <PeopleThread key={chosen} id={chosen} seen onBack={beside ? undefined : () => choose(undefined)} />
            ) : !beside ? <PeopleList onBack={toProjects} /> : (
               <div className="flex flex-1 overflow-auto">
                  <div className={EMPTY}>
                     <Faces />
                     <b className="text-sm font-medium text-foreground">{say({ vi: 'Bắt đầu trò chuyện', en: 'Start a conversation' })}</b>
                     <span>{say({ vi: 'Nhắn cho đồng nghiệp hoặc tạo nhóm.', en: 'Message a colleague or create a group.' })}</span>
                     <Button primary className="mt-1.5" onClick={newChat}>{say({ vi: 'Chat mới', en: 'New chat' })}</Button>
                  </div>
               </div>
            )}
         </div>
         {stage === 'open' && chosen && details && <PeopleDetails key={`about ${chosen}`} id={chosen} over={!beside} apart={apart} narrow={() => page.current!.offsetWidth < 740} />}
      </section>
   );
}

// A conversation in a tile, beside an agent's chat or a terminal. VI: Một cuộc trò chuyện trong ô, cạnh chat của agent hoặc terminal.
export function PeopleTile({ tab, visible }: { tab: Tab; visible: boolean }) {
   const open = usePeople(({ state }) => state.stage === 'open');
   if (open) return <PeopleThread id={tab.path!} tab={tab} seen={visible} />;
   return (
      <div className="@container/tile flex h-full min-h-0 flex-1 flex-col">
         <PaneBar />
         <NotOpen />
      </div>
   );
}

function NotOpen() {
   const stage = usePeople(({ state }) => state.stage);
   return stage === 'off' ? <SignedOut /> : <Waiting />;
}

function SignedOut() {
   const say = useSay();
   const { address, ended, wrong: why } = usePeople(({ state }) => state);
   // The server the tasks come from is the likely one. VI: Máy chủ đang lấy task nhiều khả năng cũng là máy chủ này.
   const [typed, setTyped] = useState(() => address || useApp.getState().settings?.flowie?.address || '');
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useState(why);
   const connect = (event: FormEvent) => {
      event.preventDefault();
      setBusy(true);
      setWrong(undefined);
      void api.people.connect(typed).catch((cause) => (cause instanceof RequestFailed && cause.failure.vi && cause.failure.en ? setWrong({ vi: cause.failure.vi, en: cause.failure.en }) : showProblem(cause))).finally(() => setBusy(false));
   };
   return (
      <div className="flex min-w-0 flex-1 overflow-auto">
         <form onSubmit={connect} className={EMPTY}>
            <Faces />
            <b className="text-sm font-medium text-foreground">{say({ vi: 'Đăng nhập Flowie để chat', en: 'Sign in to Flowie to chat' })}</b>
            {ended && <p role="status" className="m-0 max-w-[364px]">{say({ vi: 'Phiên đăng nhập đã hết. Đăng nhập lại để chat tiếp.', en: 'Your session has ended. Sign in again to go on.' })}</p>}
            <p className="m-0 max-w-[364px]">
               {say({
                  vi: 'Chat chạy trên máy chủ Flowie của bạn. Agent, terminal và tệp của bạn vẫn ở trên máy này, trừ thứ bạn tự gửi.',
                  en: 'Chat runs on your Flowie server. Your agents, terminals and files stay on this computer, except what you send yourself.',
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
      </div>
   );
}

function Waiting() {
   const say = useSay();
   const { stage, host } = usePeople(({ state }) => state);
   if (stage === 'opening') return null;
   const { icon, title, more, button, run } = {
      signing: {
         icon: <LoaderCircle aria-hidden className="size-5 animate-spin text-hot" />,
         title: { vi: 'Đăng nhập trong cửa sổ vừa mở', en: 'Sign in in the window that opened' },
         more: { vi: 'Đó là trang đăng nhập của công ty bạn. Flowie Desktop không thấy mật khẩu.', en: "It is your company's sign-in page. Flowie Desktop never sees your password." },
         button: { vi: 'Huỷ', en: 'Cancel' },
         run: api.people.cancel,
      },
      failed: {
         icon: <WifiOff aria-hidden className="size-4" />,
         title: { vi: 'Không kết nối được máy chủ Flowie.', en: 'Could not reach the Flowie server.' },
         more: { vi: 'Kiểm tra mạng hoặc VPN. App tự thử lại, cách nhau nhiều nhất khoảng 45 giây.', en: 'Check your network or VPN. The app tries again by itself, at most about 45 seconds apart.' },
         button: { vi: 'Thử lại', en: 'Try again' },
         run: api.people.reopen,
      },
      stopped: {
         icon: <ShieldAlert aria-hidden className="size-4" />,
         title: { vi: `Đăng nhập dẫn tới ${host}, nơi Flowie không mở.`, en: `Signing in led to ${host}, which Flowie does not open.` },
         more: { vi: 'Hỏi quản trị viên Flowie của bạn về cách đăng nhập này.', en: 'Ask your Flowie administrator about this way of signing in.' },
         button: { vi: 'Quay lại', en: 'Back' },
         run: api.people.reopen,
      },
      empty: {
         icon: <ShieldAlert aria-hidden className="size-4" />,
         title: { vi: 'Tài khoản của bạn chưa thuộc workspace nào.', en: 'Your account is in no workspace.' },
         more: { vi: 'Hỏi quản trị viên Flowie của bạn.', en: 'Ask your Flowie administrator.' },
         button: { vi: 'Đăng xuất', en: 'Sign out' },
         run: api.people.signOut,
      },
   }[stage as 'signing' | 'failed' | 'stopped' | 'empty'];
   return (
      <div role={stage === 'signing' ? 'status' : 'alert'} className="flex min-w-0 flex-1 overflow-auto">
         <div className={EMPTY}>
            {icon}
            <b className="font-medium text-foreground">{say(title)}</b>
            <span>{say(more)}</span>
            {stage === 'empty' && <Account />}
            <button type="button" onClick={() => void run().catch(showProblem)} className={cn(BUTTON, 'h-7 border border-border bg-background px-2.5 text-foreground hover:bg-accent')}>{say(button)}</button>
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
