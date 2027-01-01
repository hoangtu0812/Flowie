'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ChatEmpty } from './chat-empty';
import { useChatStore } from './chat-store';
import { ConversationList } from './conversation-list';
import { Details } from './details';
import { PeopleDialog } from './dialogs';
import { Thread } from './thread';

/** Below this the page shows one phone screen at a time. VI: Hẹp hơn mức này thì mỗi lúc chỉ hiện một màn như trên điện thoại. */
const NARROW = 768;
/** From here on the details fit beside the messages. VI: Từ mức này, phần thông tin đủ chỗ nằm cạnh tin nhắn. */
const WIDE = 1088;

/**
 * Chat page. It lives in the route layout, so opening another chat keeps the list and its place.
 * The layout follows the room the page has, not the window: Flowie Desktop shows it in a pane.
 * VI: Trang Chat. Nằm ở layout của route nên mở cuộc trò chuyện khác vẫn giữ danh sách và vị trí cuộn.
 * VI: Bố cục theo khoảng trống của trang chứ không theo cửa sổ: Flowie Desktop hiển thị nó trong một ô.
 */
export function Chat() {
   const { orgId, conversationId } = useParams<{ orgId: string; conversationId?: string[] }>();
   const id = conversationId?.[0];
   const params = useSearchParams();
   const messageId = params.get('message') ?? undefined;
   const router = useRouter();
   const base = `/${orgId}/chat`;
   const frame = useRef<HTMLDivElement>(null);
   const [width, setWidth] = useState<number>();
   const [details, setDetails] = useState<boolean>();
   const [searching, setSearching] = useState(false);
   const [creating, setCreating] = useState(false);
   const workspaceId = useChatStore((state) => state.workspaceId);
   const loadList = useChatStore((state) => state.loadList);
   const open = useChatStore((state) => state.open);
   const refreshPresence = useChatStore((state) => state.refreshPresence);
   const conversation = useChatStore((state) => (id ? state.threads[id]?.conversation : undefined));

   useLayoutEffect(() => {
      const element = frame.current;
      if (!element) return;
      setWidth(element.clientWidth);
      const observer = new ResizeObserver(() => setWidth(element.clientWidth));
      observer.observe(element);
      return () => observer.disconnect();
   }, []);
   useEffect(() => {
      if (workspaceId) void loadList();
   }, [workspaceId, loadList]);
   useEffect(() => {
      if (workspaceId && id) void open(id, messageId);
   }, [workspaceId, id, messageId, open]);
   // The id of a chat merged into another opens that one: go on under its own id, which live events carry.
   // VI: Id của cuộc đã nhập vào cuộc khác sẽ mở cuộc đó: dùng tiếp id của chính nó, là id mà sự kiện mang theo.
   const realId = conversation?.id;
   useEffect(() => {
      if (id && realId && realId !== id)
         router.replace(`${base}/${realId}${messageId ? `?message=${messageId}` : ''}`);
   }, [id, realId, messageId, base, router]);
   useEffect(() => setSearching(false), [id]);
   useEffect(() => {
      const refresh = () => refreshPresence(id);
      window.addEventListener('flowie:presence-refreshed', refresh);
      return () => window.removeEventListener('flowie:presence-refreshed', refresh);
   }, [id, refreshPresence]);
   useEffect(() => {
      const warn = (event: BeforeUnloadEvent) => {
         if (useChatStore.getState().outgoing.length) event.preventDefault();
      };
      window.addEventListener('beforeunload', warn);
      return () => window.removeEventListener('beforeunload', warn);
   }, []);

   const narrow = (width ?? 0) < NARROW;
   const showsDetails = narrow
      ? params.get('panel') === 'details'
      : (details ?? (width ?? 0) >= WIDE);
   const panel = conversation && showsDetails && (
      <Details
         conversation={conversation}
         base={base}
         narrow={narrow}
         onSearch={() => {
            setSearching(true);
            if (narrow) router.replace(`${base}/${id}`);
         }}
      />
   );
   return (
      <div
         ref={frame}
         data-testid="chat"
         className="flex h-full w-full overflow-hidden bg-container text-[13px]"
      >
         {width !== undefined && (
            <>
               <ConversationList
                  base={base}
                  activeId={id}
                  narrow={narrow}
                  className={narrow && id ? 'hidden' : undefined}
                  onNewChat={() => setCreating(true)}
               />
               {id
                  ? !(narrow && panel) && (
                       <Thread
                          id={id}
                          base={base}
                          narrow={narrow}
                          searching={searching}
                          onSearching={setSearching}
                          detailsOpen={showsDetails}
                          onDetails={() =>
                             narrow
                                ? router.push(`${base}/${id}?panel=details`)
                                : setDetails(!showsDetails)
                          }
                       />
                    )
                  : !narrow && <ChatEmpty onNewChat={() => setCreating(true)} />}
               {panel}
            </>
         )}
         {creating && (
            <PeopleDialog base={base} narrow={narrow} onClose={() => setCreating(false)} />
         )}
      </div>
   );
}
