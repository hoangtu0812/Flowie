// The browser tab (DTD-2016), after the approved mockup: its bar is in the pane, and the page itself lies over the pane's empty
// space from a layer of its own. A <webview> loses its page when it is moved in the document, which panes are; here it never
// moves, so switching tabs, modes or tiles keeps the page, and an agent can go on using it behind another tab.
// VI: Tab trình duyệt (DTD-2016), theo mockup đã duyệt: thanh của nó nằm trong pane, còn chính trang nằm đè lên chỗ trống của pane từ
// VI: một lớp riêng. <webview> mất trang khi bị dời trong tài liệu, mà pane thì hay dời; ở đây nó không bao giờ dời, nên đổi tab, đổi
// VI: chế độ hay đổi ô vẫn giữ trang, và agent dùng tiếp được khi trang nằm sau tab khác.
import { ArrowLeft, Ban, Check, Ellipsis, ExternalLink, Globe, Lock, MessageSquareText, Monitor, Quote, RotateCw, Smartphone, SquareMousePointer, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { hostOf, localOrigin, webAddress } from '../ai/local-page';
import type { PickedPage } from '../ai/page-notes';
import type { Tab } from '../ai/types';
import { api } from './api';
import { addNote, forgetPage, goLive, goTo, held, NO_PAGE, pickOn, setPage, slots, stopPicking, useBrowser, useNotes } from './browser';
import { focusTile } from './tile-actions';
import { Guest } from './Guest';
import { move } from './motion';
import { deskOf } from './desk-of';
import { activateTab, AGENT_NAMES, chatFor, quoteInChat, showFailure, showProblem, useApp, useChats, useSay } from './store';
import { PaneBar } from './Tile';
import { leaves } from './tiles';
import { Button, cn, IconButton, Leave, MenuItem, MenuLabel, Popover } from './ui';

const PHONE = 390;
const usePage = (tabId: string) => useBrowser((state) => state.pages[tabId]) ?? NO_PAGE;

// Whether agents may use the page now in the tab. VI: Agent có được dùng trang đang ở trong tab không.
function useMay(tab: Tab, url: string) {
   const access = useBrowser((state) => state.access);
   const origin = localOrigin(url);
   if (!origin) return url ? 'outside' : undefined;
   const states = access.filter((one) => one.worktreeId === tab.worktreeId && one.origin === origin).map(({ state }) => state);
   return (['asking', 'allowed', 'denied'] as const).find((state) => states.includes(state)) ?? 'asks';
}

export function BrowserView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const page = usePage(tab.id);
   const url = page.url || tab.path || '';
   const may = useMay(tab, url);
   const [typed, setTyped] = useState<string>();
   const box = useRef<HTMLInputElement>(null);
   const slot = useRef<HTMLDivElement>(null);
   useLayoutEffect(() => {
      slots.set(tab.id, slot.current!);
      return () => void slots.delete(tab.id);
   }, [tab.id]);
   useEffect(() => {
      if (visible) goLive(tab.id);
      if (visible && !url) box.current?.focus();
   }, [visible]);
   const go = () => {
      const address = webAddress(typed ?? url);
      if (!address) return showFailure({ vi: 'Đây không phải địa chỉ trang web.', en: 'This is not a web address.' });
      setTyped(undefined);
      box.current?.blur();
      goTo(tab, address);
   };
   const bar = (act: 'back' | 'reload' | 'stop') => void api.browser.bar(tab.worktreeId, act).catch(showProblem);
   const quote = async () => {
      const picked = ((await api.browser.bar<string | undefined>(tab.worktreeId, 'selection')) ?? '').trim();
      if (!picked) return showFailure({ vi: 'Hãy chọn đoạn cần dùng trên trang trước.', en: 'Select the text you need on the page first.' });
      quoteInChat(tab.worktreeId, `${picked.slice(0, 20_000)}\n\n${url}`);
   };
   const chat = useApp(() => chatFor(tab.worktreeId));
   const notes = useNotes(chat?.chatId).length;
   const chatSeen = useApp((state) => leaves(state.tiles[deskOf(state, tab)]?.root ?? { type: 'leaf', id: '' }).includes(chat?.id ?? '-'));
   const pills = {
      outside: { look: 'bg-foreground/8 text-muted-foreground', icon: <Ban />, text: say({ vi: 'Agent không xem được', en: 'Agents cannot see it' }) },
      asks: { look: 'bg-foreground/8 text-muted-foreground', icon: <Lock />, text: say({ vi: 'Agent phải hỏi trước', en: 'Agents ask first' }) },
      asking: { look: 'bg-agent-question/15 text-agent-question', icon: <Lock />, text: say({ vi: 'Chờ bạn cho phép', en: 'Waiting for you' }) },
      allowed: { look: 'bg-added/15 text-added', icon: <Check />, text: say({ vi: 'Agent dùng được', en: 'Agents may use it' }) },
      denied: { look: 'bg-foreground/8 text-muted-foreground', icon: <Ban />, text: say({ vi: 'Agent không dùng được', en: 'Agents may not use it' }) },
   };
   const pill = may && pills[may];
   const [more, setMore] = useState(false);
   const pick = () => (page.picking || page.picked ? stopPicking(tab) : void pickOn(tab));
   const back = { label: say({ vi: 'Lùi', en: 'Back' }), icon: <ArrowLeft />, off: !page.canGoBack, run: () => bar('back') };
   const reload = {
      label: page.loading ? say({ vi: 'Dừng tải', en: 'Stop loading' }) : say({ vi: 'Tải lại', en: 'Reload' }),
      icon: page.loading ? <X /> : <RotateCw />,
      off: !url,
      run: () => (page.failed ? goTo(tab, url) : bar(page.loading ? 'stop' : 'reload')),
   };
   const others: { label: string; icon: ReactNode; off?: boolean; on?: boolean; run: () => void }[] = [
      { label: say({ vi: 'Đưa đoạn đang chọn vào chat', en: 'Put the selected text in chat' }), icon: <Quote />, off: !url, run: () => void quote().catch(showProblem) },
      { label: say({ vi: 'Xem cỡ điện thoại', en: 'Phone size' }), icon: <Smartphone />, on: page.phone, run: () => setPage(tab.id, { phone: !page.phone }) },
      { label: say({ vi: 'Mở ở trình duyệt ngoài', en: 'Open in your browser' }), icon: <ExternalLink />, off: !url, run: () => api.app.openLink(url) },
   ];
   return (
      <div data-pane={tab.id} data-browser className="@container absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <PaneBar named={false} className="min-h-10">
            {/* By the width of the tile: what has no room goes into the menu at the end. VI: Theo bề rộng của ô: thứ không đủ chỗ thì vào menu ở cuối. */}
            <Globe className="size-[17px] shrink-0 text-hot @max-[420px]/tile:hidden" />
            <span className="flex min-w-0 flex-1 items-center gap-1">
               {[back, reload].map(({ label, icon, off, run }) => (
                  <IconButton key={label} label={label} disabled={off} onClick={run} className="size-6 @max-[330px]/tile:hidden">
                     {icon}
                  </IconButton>
               ))}
               <label className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-border px-2.5 focus-within:border-ring">
                  {localOrigin(url) ? <Monitor aria-hidden className="size-3.5 shrink-0 @max-[330px]/tile:hidden" /> : <Lock aria-hidden className="size-3.5 shrink-0 @max-[330px]/tile:hidden" />}
                  <input
                     ref={box}
                     data-address
                     aria-label={say({ vi: 'Địa chỉ trang', en: 'Page address' })}
                     /* The icon beside it says how it is reached, and a narrow tile has no room for that. VI: Icon bên cạnh đã nói cách kết nối, và ô hẹp không có chỗ cho phần đó. */
                     value={typed ?? url.replace(origin ? /^http:\/\// : /^https:\/\//, '')}
                     placeholder="localhost:5173"
                     spellCheck={false}
                     onFocus={({ currentTarget }) => {
                        flushSync(() => setTyped(url));
                        currentTarget.select();
                     }}
                     onChange={(event) => setTyped(event.target.value)}
                     onBlur={() => setTyped(undefined)}
                     onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === 'Enter') go();
                        if (event.key === 'Escape') event.currentTarget.blur();
                     }}
                     className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-foreground outline-none"
                  />
               </label>
            </span>
            {pill && (
               <span data-may={may} title={pill.text} className={cn('flex h-6 shrink-0 @max-[300px]/tile:hidden items-center gap-1.5 rounded-md px-2 whitespace-nowrap [&_svg]:size-3.5', pill.look)}>
                  {pill.icon}
                  <span className="@max-2xl:sr-only">{pill.text}</span>
               </span>
            )}
            <Button
               primary={page.picking}
               pressed={!!page.picking}
               disabled={!url || !!page.failed}
               onClick={pick}
               className="h-7 shrink-0 px-2 @max-[420px]/tile:hidden [&_svg]:size-3.5"
            >
               <SquareMousePointer />
               <span className="@max-2xl:sr-only">{say({ vi: 'Chọn phần tử', en: 'Pick elements' })}</span>
            </Button>
            {!!notes && !chatSeen && chat && (
               <Button className="h-7 shrink-0 px-2 @max-[480px]/tile:hidden [&_svg]:size-3.5" onClick={() => activateTab(tab.worktreeId, chat.id)}>
                  <MessageSquareText />
                  {say({ vi: `${notes} ghi chú`, en: notes === 1 ? '1 note' : `${notes} notes` })}
               </Button>
            )}
            <span className="flex shrink-0 items-center">
               {others.map(({ label, icon, off, on, run }) => (
                  <IconButton key={label} label={label} disabled={off} active={on} onClick={run} className="size-6 @max-[480px]/tile:hidden">
                     {icon}
                  </IconButton>
               ))}
               <span className="relative inline-flex @min-[480px]/tile:hidden">
                  <IconButton label={say({ vi: 'Thêm', en: 'More' })} expanded={more} onClick={() => setMore(true)} className="size-6">
                     <Ellipsis />
                  </IconButton>
                  <Popover open={more} onClose={() => setMore(false)} className="top-7 right-0 w-64">
                     {pill && <MenuLabel>{pill.text}</MenuLabel>}
                     {[{ ...back, on: false }, { ...reload, on: false }, { label: say({ vi: 'Chọn phần tử', en: 'Pick elements' }), icon: <SquareMousePointer />, off: !url || !!page.failed, on: !!page.picking, run: pick }, ...others].map(({ label, icon, off, on, run }) => (
                        <MenuItem
                           key={label}
                           disabled={off}
                           onClick={() => {
                              setMore(false);
                              run();
                           }}
                        >
                           {icon}
                           {label}
                           {on && <Check className="ml-auto" />}
                        </MenuItem>
                     ))}
                     {!!notes && !chatSeen && chat && (
                        <MenuItem onClick={() => activateTab(tab.worktreeId, chat.id)}>
                           <MessageSquareText />
                           {say({ vi: `${notes} ghi chú`, en: notes === 1 ? '1 note' : `${notes} notes` })}
                        </MenuItem>
                     )}
                  </Popover>
               </span>
            </span>
         </PaneBar>
         <div ref={slot} data-slot className={cn('relative mx-[1.5px] mb-[1.5px] min-h-0 flex-1', page.phone && 'bg-foreground/6')}>
            {!url && (
               <p className="m-0 p-6 text-center text-[13px] text-muted-foreground">
                  {say({ vi: 'Gõ địa chỉ ở trên để mở một trang, ví dụ localhost:5173.', en: 'Type an address above to open a page, such as localhost:5173.' })}
               </p>
            )}
         </div>
      </div>
   );
}

export function BrowserStage() {
   const live = useBrowser((state) => state.live);
   const tabsByWorktree = useApp((state) => state.tabsByWorktree);
   const tabs = live.length ? Object.values(tabsByWorktree).flat().filter(({ id }) => live.includes(id)) : [];
   // A page takes the mouse for itself, so while something is dragged across it (a seam, a tab) it lets the mouse through.
   // VI: Trang giữ chuột cho riêng nó, nên khi có gì đang được kéo ngang qua (đường ranh, tab) nó để chuột đi xuyên qua.
   const [pressed, setPressed] = useState(false);
   useEffect(() => {
      const down = ({ target }: PointerEvent) => setPressed(!(target as Element).closest?.('[data-browser-page]'));
      const up = () => setPressed(false);
      const ups = ['pointerup', 'pointercancel', 'dragend', 'blur'] as const;
      addEventListener('pointerdown', down, true);
      for (const name of ups) addEventListener(name, up, true);
      return () => {
         removeEventListener('pointerdown', down, true);
         for (const name of ups) removeEventListener(name, up, true);
      };
   }, []);
   return tabs.map((tab) => <Host key={tab.id} tab={tab} pressed={pressed} />);
}

function Host({ tab, pressed }: { tab: Tab; pressed: boolean }) {
   const say = useSay();
   const holder = useRef<HTMLDivElement>(null);
   const flash = useRef<HTMLDivElement>(null);
   const page = usePage(tab.id);
   const may = useMay(tab, page.url);
   const step = useBrowser((state) => state.steps[tab.worktreeId]);
   const mine = useBrowser((state) => state.access.some((one) => one.chatId === step?.chatId && one.state === 'allowed'));
   const busy = useChats((chats) => !!step && ['working', 'waiting'].includes(chats[step.chatId]?.state?.status ?? ''));
   const using = !!step && mine && busy && may === 'allowed';
   const name = step ? AGENT_NAMES[step.agent as keyof typeof AGENT_NAMES] : '';
   const front = useApp((state) => state.tiles[deskOf(state, tab)]?.active === tab.id);
   const phone = useRef(page.phone);
   phone.current = page.phone;

   // Follows its place in the pane, also while a tile slides. Out of sight it keeps its size, unseen but drawn, so an agent's
   // screenshot is whole. VI: Đi theo chỗ của nó trong pane, cả khi ô đang trượt. Khi khuất nó giữ kích thước, không thấy nhưng vẫn
   // VI: được vẽ, để ảnh chụp của agent đầy đủ.
   useLayoutEffect(() => {
      let frame = 0;
      let last = '';
      const follow = () => {
         frame = requestAnimationFrame(follow);
         const host = holder.current!;
         const slot = slots.get(tab.id);
         const seen = !!slot?.offsetWidth && getComputedStyle(slot).visibility === 'visible';
         const { left, top } = seen ? slot.getBoundingClientRect() : { left: 0, top: 0 };
         const width = seen ? (phone.current ? Math.min(PHONE, slot.offsetWidth) : slot.offsetWidth) : 0;
         const now = [seen, seen && left + (slot.offsetWidth - width) / 2, top, width, seen && slot.offsetHeight].join();
         if (now === last) return;
         last = now;
         host.dataset.seen = String(seen);
         host.style.opacity = seen ? '1' : '0';
         host.inert = !seen;
         if (!seen) return;
         host.style.transform = `translate(${left + (slot.offsetWidth - width) / 2}px, ${top}px)`;
         host.style.width = `${width}px`;
         host.style.height = `${slot.offsetHeight}px`;
      };
      follow();
      return () => cancelAnimationFrame(frame);
   }, [tab.id]);

   useEffect(
      () => () => {
         held.delete(tab.id);
         forgetPage(tab.id);
      },
      [tab.id]
   );
   useEffect(() => {
      if (step?.kind === 'shot') move(flash.current, [{ opacity: 0 }, { opacity: 0.85, offset: 0.2 }, { opacity: 0 }], 500, { easing: 'ease-out' });
   }, [step?.at]);

   const made = (key: string, guest: HTMLElement) => {
      guest.addEventListener('focus', () => focusTile(deskOf(useApp.getState(), tab), tab.id));
      const wanted = useApp.getState().tabsByWorktree[tab.worktreeId]?.find(({ id }) => id === tab.id)?.path;
      void api.browser.keep(tab.worktreeId, key).then(() => {
         held.add(tab.id);
         if (wanted) goTo(tab, wanted);
      }, showProblem);
   };
   return (
      <div
         ref={holder}
         data-browser-page={tab.worktreeId}
         // Above its own tile, and under the menus of another one in front. VI: Nằm trên ô của chính nó, và dưới menu của ô khác đang ở phía trước.
         className={cn('fixed top-0 left-0 h-[800px] w-[1200px] overflow-hidden rounded-b-[10px] bg-white', front ? 'z-[2]' : 'z-0', pressed && 'pointer-events-none')}
         style={{ opacity: 0, visibility: page.url ? 'visible' : 'hidden' }}
      >
         <div className={cn('absolute inset-0 bg-white transition-[filter] duration-300', may === 'asking' && 'brightness-[.55]')}>
            <Guest partition="persist:flowie-browser" onReady={made} />
         </div>
         {page.failed && (
            <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background p-6 text-center">
               <b className="font-medium">{say({ vi: `${hostOf(page.url)} không trả lời`, en: `${hostOf(page.url)} did not answer` })}</b>
               <span className="text-[13px] text-muted-foreground">
                  {localOrigin(page.url) ? say({ vi: 'Dev server đã chạy chưa?', en: 'Is the dev server running?' }) : ''} {page.failed}
               </span>
               <Button onClick={() => goTo(tab, page.url)}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>
            </div>
         )}
         {using && step.x !== undefined && (
            <div
               aria-hidden
               data-agent-cursor
               className="pointer-events-none absolute top-0 left-0 transition-transform duration-[350ms] ease-out motion-reduce:transition-none"
               style={{ transform: `translate(${step.x}px, ${step.y}px)` }}
            >
               <svg viewBox="0 0 24 24" className="size-6 fill-hot stroke-white stroke-[1.5] drop-shadow-md">
                  <path d="M5 3l14 8-6 2-3 6z" />
               </svg>
               <em className="absolute top-4 left-5 rounded-md bg-hot px-1.5 text-[11px] font-medium whitespace-nowrap text-background not-italic">{name}</em>
            </div>
         )}
         {page.picked && <NoteBox key={page.picked.id} tab={tab} picked={page.picked} />}
         <div ref={flash} aria-hidden className="pointer-events-none absolute inset-0 bg-white opacity-0" />
         {using && (
            <div role="status" data-using className="pop-in glass absolute bottom-3.5 left-1/2 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-2.5 rounded-xl border border-hot py-1.5 pr-2 pl-3.5 text-[13px] whitespace-nowrap text-foreground">
               <span aria-hidden className="beat size-2 shrink-0 rounded-full bg-hot" />
               <span className="truncate">{say({ vi: `${name} đang dùng trang này`, en: `${name} is using this page` })}</span>
               <Button className="h-7" onClick={() => void api.browser.stop(step.chatId).catch(showProblem)}>
                  {say({ vi: 'Dừng', en: 'Stop' })}
               </Button>
               <Leave to={8} />
            </div>
         )}
      </div>
   );
}

// Under the element, or above it when there is no room. VI: Nằm dưới phần tử, hoặc phía trên khi không đủ chỗ.
const NOTE = { width: 270, height: 112 };
function NoteBox({ tab, picked }: { tab: Tab; picked: PickedPage }) {
   const say = useSay();
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const input = useRef<HTMLInputElement>(null);
   useEffect(() => input.current?.focus(), []);
   const { x, y, width: _width, height, across, down } = picked;
   const below = y + height + 10;
   const top = below + NOTE.height < down ? below : Math.max(8, y - NOTE.height - 26);
   return (
      <form
         data-note-box
         className="pop-in glass absolute flex flex-col gap-2 rounded-[10px] border border-border p-2.5 text-[13px] text-foreground"
         style={{ width: NOTE.width, left: Math.max(8, Math.min(x, across - NOTE.width - 8)), top }}
         onSubmit={(event) => {
            event.preventDefault();
            if (!note.trim() || busy) return;
            setBusy(true);
            void addNote(tab, picked, note.trim()).finally(() => setBusy(false));
         }}
      >
         <code className="truncate font-mono text-xs text-muted-foreground">{picked.what}</code>
         <input
            ref={input}
            value={note}
            maxLength={1000}
            aria-label={say({ vi: 'Ghi chú', en: 'Note' })}
            placeholder={say({ vi: 'Cần sửa gì ở đây?', en: 'What should change here?' })}
            onChange={(event) => setNote(event.target.value)}
            // The Enter or Escape that ends a composed word is not for the note. VI: Phím Enter hay Escape kết thúc từ đang ghép không dành cho ghi chú.
            onKeyDown={(event) => {
               if (event.nativeEvent.isComposing) return event.key === 'Enter' && event.preventDefault();
               if (event.key === 'Escape') void pickOn(tab);
            }}
            className="h-8 rounded-md border border-border bg-transparent px-2 outline-none focus:border-ring"
         />
         <div className="flex gap-2">
            <Button primary type="submit" disabled={!note.trim() || busy} className="h-7">
               {say({ vi: 'Thêm', en: 'Add' })}
            </Button>
            <Button onClick={() => void pickOn(tab)} className="h-7">
               {say({ vi: 'Bỏ', en: 'Cancel' })}
            </Button>
         </div>
         <Leave />
      </form>
   );
}
