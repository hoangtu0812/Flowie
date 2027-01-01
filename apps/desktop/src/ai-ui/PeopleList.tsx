// The conversations between people (DTD-2419): in the list on the left, or on the Chat page itself when no list stands beside it.
// VI: Các cuộc trò chuyện giữa người với người (DTD-2419): trong danh sách bên trái, hoặc ngay ở trang Chat khi không có danh sách đứng cạnh.
import { ArrowLeft, BellOff, Plus, Search, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { listTime, oneLine, othersIn, plain, shortName, titleOf, type Conversation, type Known, type Message } from '../ai/people-text';
import { api } from './api';
import { leaveChat } from './edits';
import { begun, briefOf, choose, findChat, loadList, Refused, usePeople, writeTo } from './people';
import { FIELD, NotKnown, PeoplePicker, useKnown } from './PeopleDetails';
import { ConversationFace, Face } from './PeopleFace';
import { Bone, Middle } from './PeopleThread';
import { useApp, useSay } from './store';
import { Button, cn, Dialog, IconButton } from './ui';

export const newChat = () => usePeople.setState({ creating: true });

// Who is signed in, and where: an empty list may be that of another account. VI: Ai đang đăng nhập, và ở đâu: danh sách trống có thể là của một tài khoản khác.
export function Account() {
   const say = useSay();
   const { me, address } = usePeople(({ state }) => state);
   return <span className="max-w-full break-words">{say({ vi: 'Tài khoản:', en: 'Signed in as' })} <span className="text-foreground">{me?.name}</span>{me?.email && ` (${me.email})`}<br />{address}</span>;
}
export function PeopleList({ onBack }: { onBack?: () => void }) {
   const say = useSay();
   const conversations = usePeople((state) => state.conversations);
   const failed = usePeople((state) => state.listFailed);
   const me = usePeople(({ state }) => state.me?.id);
   const workspace = usePeople((state) => state.only);
   const [words, setWords] = useState('');
   const [only, setOnly] = useState<'all' | 'unread' | 'groups'>('all');
   const unread = conversations?.filter((one) => one.unread).length ?? 0;
   const wanted = words.trim();
   const shown = conversations?.filter((one) => (only === 'unread' ? one.unread : only === 'groups' ? one.kind === 'group' : true));
   return (
      <div data-people-list className="flex min-h-0 flex-1 flex-col">
         <div className="flex h-[42px] shrink-0 items-center gap-0.5 pr-2 pl-[18px]">
            {onBack && <IconButton label={say({ vi: 'Về danh sách dự án', en: 'Back to the projects' })} className="-ml-2 size-6" onClick={onBack}><ArrowLeft /></IconButton>}
            <b className="flex-1 text-[16px] font-semibold">Chat</b>
            <IconButton label={say({ vi: 'Chat mới', en: 'New chat' })} onClick={newChat}><Plus /></IconButton>
         </div>
         <div role="search" className="mx-2 flex h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background/60 pr-1 pl-[9px] focus-within:border-ring">
            <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <input value={words} onChange={({ target }) => setWords(target.value)} onKeyDown={(event) => event.key === 'Escape' && words && (event.preventDefault(), event.stopPropagation(), setWords(''))} placeholder={say({ vi: 'Tìm người, nhóm, tin nhắn', en: 'Search people, groups, messages' })} aria-label={say({ vi: 'Tìm người, nhóm, tin nhắn', en: 'Search people, groups, messages' })} className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground" />
            {words && <IconButton label={say({ vi: 'Xoá chữ tìm', en: 'Clear' })} className="size-6 [&_svg]:size-3.5" onClick={() => setWords('')}><X /></IconButton>}
         </div>
         {!wanted && <div className="mx-2 mt-[7px] mb-0.5 flex shrink-0 gap-[3px]">
            {([['all', say({ vi: 'Tất cả', en: 'All' })], ['unread', <>{say({ vi: 'Chưa đọc', en: 'Unread' })}{!!unread && <> <span className="ml-1.5 min-w-4 rounded-full bg-hot px-1 text-center text-[10.5px] leading-4 font-semibold text-background tabular-nums">{unread}</span></>}</>], ['groups', say({ vi: 'Nhóm', en: 'Groups' })]] as const).map(([key, label]) => (
               <button key={key} type="button" aria-pressed={only === key} onClick={() => setOnly(key)} className={cn('flex h-7 items-center rounded-[7px] px-2.5 text-[12.5px] whitespace-nowrap', only === key ? 'bg-foreground/11 text-foreground' : 'text-muted-foreground hover:text-foreground')}>{label}</button>
            ))}
         </div>}
         <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3 [scrollbar-width:thin]">
            {workspace && !wanted && <p role="note" className="m-0 px-2 py-1.5 text-xs text-muted-foreground">{say({ vi: `Đang xem chat của workspace ${workspace}. Máy chủ này chưa được cập nhật, nên chat ở workspace khác của bạn không hiện ở đây.`, en: `Showing the chats of workspace ${workspace}. This server is not up to date, so your chats in other workspaces are not listed here.` })}</p>}
            {wanted ? <Found words={wanted} /> : !shown ? (
               failed ? (
                  <Middle role="alert"><b className="font-medium text-foreground">{say({ vi: 'Không tải được danh sách chat.', en: 'Could not load chats.' })}</b><Button onClick={() => void loadList()}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button></Middle>
               ) : (
                  <div aria-busy>{[50, 67, 84, 61, 78, 55].map((width) => <div key={width} className="flex h-[62px] items-center gap-3 px-2.5"><span aria-hidden className="size-10 shrink-0 animate-pulse rounded-full bg-foreground/8" /><span className="flex-1 space-y-2"><Bone width={`${width}%`} className="h-[11px]" /><Bone width={`${120 - width}%`} className="h-[9px]" /></span></div>)}</div>
               )
            ) : shown.length ? shown.map((one) => <Row key={one.id} conversation={one} me={me} />) : (
               <Middle>
                  <b className="font-medium text-foreground">{only === 'unread' ? say({ vi: 'Không có cuộc trò chuyện chưa đọc.', en: 'No unread chats.' }) : say({ vi: 'Chưa có cuộc trò chuyện nào.', en: 'No chats yet.' })}</b>
                  {only === 'all' && <Account />}
                  {only === 'all' && <Button onClick={newChat}><Plus aria-hidden className="size-4" />{say({ vi: 'Chat mới', en: 'New chat' })}</Button>}
                  {only === 'all' && <Button onClick={leaveChat}>{say({ vi: 'Đổi tài khoản', en: 'Use another account' })}</Button>}
               </Middle>
            )}
         </div>
      </div>
   );
}

// The part of `text` that was looked for stands out; accents do not count. VI: Phần được tìm trong `text` nổi lên; không phân biệt dấu.
function Marked({ text, words }: { text: string; words: string }) {
   const whole = text.normalize('NFC');
   const at = plain(whole).length === whole.length ? plain(whole).indexOf(plain(words)) : -1;
   if (at < 0) return whole;
   // What was found is in sight although the line is cut. VI: Phần tìm thấy vẫn thấy được dù dòng bị cắt.
   const from = at < 18 ? 0 : whole.lastIndexOf(' ', at - 8) + 1;
   const end = at + plain(words).length;
   return <>{from ? '…' : ''}{whole.slice(from, at)}<mark className="rounded-[3px] bg-(--find) text-inherit">{whole.slice(at, end)}</mark>{whole.slice(end)}</>;
}
const HIT = 'flex min-h-11 w-full min-w-0 shrink-0 items-center gap-2.5 rounded-lg px-2 py-[5px] text-left text-[13px] leading-[17px] hover:bg-foreground/5';
const Under = ({ children }: { children: ReactNode }) => <h3 className="m-0 mt-2.5 mb-0.5 px-2 text-xs font-medium text-muted-foreground">{children}</h3>;

// People and conversations are known here; messages are looked for on the server, among the person's own conversations only.
// VI: Người và cuộc trò chuyện đã có sẵn ở đây; tin nhắn thì tìm trên máy chủ, chỉ trong các cuộc trò chuyện của người dùng.
function Found({ words }: { words: string }) {
   const say = useSay();
   const conversations = usePeople((state) => state.conversations) ?? [];
   const me = usePeople(({ state }) => state.me?.id);
   const [found, setFound] = useState<{ words: string; messages?: Message[]; more?: boolean }>();
   const all = useKnown();
   const known = all.people ?? (all.failed && []);
   useEffect(() => {
      let current = true;
      const timer = setTimeout(() => void findChat(words).then((answer) => current && setFound({ words, ...answer }), () => current && setFound({ words })), 250);
      return () => {
         current = false;
         clearTimeout(timer);
      };
   }, [words]);
   const fits = (text: string) => plain(text).includes(plain(words));
   const people = (known ?? []).filter(({ name }) => fits(name));
   const holds = conversations.filter((one) => fits([titleOf(one, me), ...one.members.map(({ name }) => name)].join('\n')));
   const groups = holds.filter(({ kind }) => kind === 'group');
   // With somebody who is no longer in the workspace, or when the people could not be loaded, the conversation is still there to read.
   // VI: Với người không còn trong workspace, hoặc khi không tải được danh sách người, cuộc trò chuyện vẫn còn để đọc.
   const alone = known ? holds.filter((one) => one.kind === 'direct' && !known.some(({ id }) => id === othersIn(one, me)[0]?.id)) : [];
   const now = found?.words === words ? found : undefined;
   const line = (one: Conversation) => <button key={one.id} type="button" data-conversation={one.id} onClick={() => choose(one.id)} className={HIT}><ConversationFace conversation={one} me={me} size={28} /><span className="truncate"><Marked text={titleOf(one, me)} words={words} /></span></button>;
   return (
      <>
         {!!(people.length || alone.length) && <Under>{say({ vi: 'Mọi người', en: 'People' })}</Under>}
         {people.map(({ id, name, title, isOnline, at }) => (
            <button key={id} type="button" data-found-person={id} onClick={() => void writeTo(id, at[0])} className={HIT}>
               <Face name={name} size={28} online={isOnline} />
               <span className="min-w-0 flex-1"><span className="block truncate"><Marked text={name} words={words} /></span>{title && <small className="block truncate text-xs text-muted-foreground">{title}</small>}</span>
            </button>
         ))}
         {alone.map(line)}
         <NotKnown {...all} />
         {!!groups.length && <Under>{say({ vi: 'Nhóm', en: 'Groups' })}</Under>}
         {groups.map(line)}
         {!!now?.messages?.length && <Under>{say({ vi: 'Tin nhắn', en: 'Messages' })} · {now.messages.length}{now.more && '+'}</Under>}
         {now?.messages?.map((message) => {
            const conversation = conversations.find(({ id }) => id === message.conversationId);
            return (
               <button key={message.id} type="button" data-found-message={message.id} onClick={() => choose(message.conversationId, message.id)} className={HIT}>
                  <Face name={message.author.name} size={28} />
                  <span className="min-w-0 flex-1">
                     <span className="flex gap-1.5 text-xs text-muted-foreground"><span className="min-w-0 flex-1 truncate">{message.author.name}{conversation && ` · ${titleOf(conversation, me)}`}</span><time dateTime={message.createdAt} className="shrink-0">{listTime(message.createdAt, say({ vi: 'vi', en: 'en' }) as 'vi' | 'en')}</time></span>
                     <span className="block truncate"><Marked text={oneLine(message.content)} words={words} /></span>
                  </span>
               </button>
            );
         })}
         {!now ? <p role="status" className="m-0 px-2 pt-3 text-xs text-muted-foreground">{say({ vi: 'Đang tìm trong tin nhắn…', en: 'Searching messages…' })}</p>
         : !now.messages ? <p role="alert" className="m-0 px-2 pt-3 text-xs text-removed">{say({ vi: 'Không tìm được trong tin nhắn. Thử lại sau.', en: 'Messages could not be searched. Try again later.' })}</p>
         : known && !people.length && !alone.length && !groups.length && !now.messages.length && <Middle><b className="font-medium text-foreground">{say({ vi: 'Không tìm thấy.', en: 'Nothing found.' })}</b><span>{say({ vi: 'Chỉ tìm trong các cuộc trò chuyện của bạn.', en: 'Only your own chats are searched.' })}</span></Middle>}
      </>
   );
}

function Row({ conversation, me }: { conversation: Conversation; me?: string }) {
   const say = useSay();
   const { id, kind, lastMessage: last, unread, muted, mentioned } = conversation;
   const on = usePeople(({ chosen }) => chosen === id);
   const typing = usePeople((state) => !!state.typing[id]?.length);
   const draft = usePeople(({ drafts }) => drafts[id]?.text.trim() || drafts[id]?.files[0]?.file.name);
   const loud = !!unread && !muted;
   return (
      <button type="button" data-conversation={id} aria-current={on || undefined} onClick={() => choose(id)} className={cn('relative mt-0.5 flex min-h-[62px] w-full min-w-0 shrink-0 items-center gap-3 rounded-[10px] pr-[11px] pl-2.5 text-left first:mt-0 min-[1760px]:min-h-[66px]', on ? 'bg-hot/13' : 'hover:bg-foreground/5')}>
         {loud && <i aria-hidden data-loud className="absolute inset-y-[18px] left-0 w-[3px] rounded-[3px] bg-hot" />}
         <ConversationFace conversation={conversation} me={me} size={40} />
         <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 leading-5">
               <span className={cn('min-w-0 flex-1 truncate text-[14px]', loud && 'font-semibold')}>{titleOf(conversation, me)}</span>
               {muted && <BellOff aria-label={say({ vi: 'Đã tắt thông báo', en: 'Muted' })} className="size-[13px] shrink-0 text-muted-foreground" />}
               {last && <time dateTime={last.createdAt} className={cn('shrink-0 text-[11.5px] tabular-nums', loud ? 'font-semibold text-hot' : 'text-muted-foreground')}>{listTime(last.createdAt, say({ vi: 'vi', en: 'en' }) as 'vi' | 'en')}</time>}
            </span>
            <span className="flex items-center gap-1.5 text-[13px] leading-[19px] text-muted-foreground">
               <span className={cn('min-w-0 flex-1 truncate', loud && 'text-foreground')}>
                  {typing ? <span className="text-hot">{say({ vi: 'đang nhập…', en: 'typing…' })}</span>
                  : draft && !on ? <><span className="text-agent-question">{say({ vi: 'Nháp:', en: 'Draft:' })}</span> {draft}</>
                  : last ? `${last.authorId === me ? say({ vi: 'Bạn: ', en: 'You: ' }) : kind === 'group' ? `${shortName(last.authorName)}: ` : ''}${briefOf(last, say)}`
                  : say({ vi: 'Chưa có tin nhắn', en: 'No messages yet' })}
               </span>
               {mentioned && <span title={say({ vi: 'Có tin nhắc bạn', en: 'You are mentioned' })} className="min-w-[19px] rounded-full bg-hot px-[5px] text-center text-[11.5px] leading-[19px] font-semibold text-background">@</span>}
               {!!unread && <span aria-label={say({ vi: `${unread} tin chưa đọc`, en: `${unread} unread` })} className={cn('min-w-[19px] rounded-full px-[5px] text-center text-[11.5px] leading-[19px] font-semibold tabular-nums', muted ? 'bg-foreground/16 text-[color-mix(in_srgb,var(--muted-foreground)_60%,var(--foreground))]' : 'bg-hot text-background')}>{unread > 99 ? '99+' : unread}</span>}
            </span>
         </span>
      </button>
   );
}

// One person makes a chat of two, which the server gives back when there is one already; more make a group, new each time.
// VI: Một người thì là chat riêng, máy chủ trả lại cuộc đã có nếu có; nhiều người thì là nhóm, mỗi lần một nhóm mới.
export function NewPeopleChat() {
   const open = usePeople(({ creating, state }) => !!creating && state.stage === 'open');
   const close = () => usePeople.setState({ creating: false });
   return <Dialog open={open} onClose={close}><Choose onClose={close} /></Dialog>;
}
function Choose({ onClose }: { onClose: () => void }) {
   const say = useSay();
   const known = useKnown();
   const [picked, setPicked] = useState<Known[]>([]);
   // Where everyone picked can be written to together, by what is known of them now. VI: Nơi nhắn được cho mọi người đã chọn cùng lúc, theo những gì đang biết về họ.
   const shared = picked.map((one) => (known.people?.find(({ id }) => id === one.id) ?? one).at).reduce<string[] | undefined>((both, at) => both?.filter((id) => at.includes(id)) ?? at, undefined);
   const apart = picked.length > 1 && !shared?.length;
   const [name, setName] = useState('');
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useState<string>();
   const create = async () => {
      setBusy(true);
      setWrong(undefined);
      try {
         const answer = await api.people.do<Conversation>('create', picked.map(({ id }) => id), picked.length > 1 ? name : '', shared?.[0]);
         if ('status' in answer) throw new Refused(answer.status, answer.message);
         onClose();
         begun(answer.data);
      } catch (cause) {
         const { status, message } = cause as Refused;
         // The group may be there all the same, so the list is read before anyone makes it twice. VI: Nhóm vẫn có thể đã được tạo, nên đọc lại danh sách trước khi có ai tạo lần nữa.
         if (status === 0) await loadList();
         setWrong(status !== 0 ? message || say({ vi: 'Không tạo được.', en: 'Could not create it.' }) : picked.length > 1 ? say({ vi: 'Máy chủ không trả lời, nên chưa rõ nhóm đã được tạo chưa. Xem trong danh sách trước khi tạo lại.', en: 'The server did not answer, so the group may or may not be there. Look in the list before you create it again.' }) : say({ vi: 'Máy chủ không trả lời. Thử lại sau.', en: 'The server did not answer. Try again later.' }));
      } finally {
         setBusy(false);
      }
   };
   return (
      <form data-new-people-chat className="flex min-h-0 flex-col gap-3.5" onSubmit={(event) => (event.preventDefault(), !busy && picked.length && !apart && void create())}>
         <div>
            <h2 className="m-0 text-[17px] leading-6 font-semibold">{say({ vi: 'Chat mới', en: 'New chat' })}</h2>
            <p className="m-0 text-[13px] text-muted-foreground">{say({ vi: 'Chọn một người là chat riêng, từ hai người là nhóm.', en: 'One person makes a direct chat, two or more make a group.' })}</p>
         </div>
         <PeoplePicker known={known} picked={picked} onPick={setPicked} />
         {apart && <p role="alert" className="m-0 text-[13px] text-removed">{say({ vi: 'Những người này không cùng ở workspace nào, nên không lập được nhóm. Bỏ bớt người để tiếp tục.', en: 'These people share no workspace, so they cannot be in one group. Take someone out to go on.' })}</p>}
         {picked.length > 1 && (
            <label className="flex flex-col gap-1.5 text-[12.5px] font-medium">
               {say({ vi: 'Tên nhóm (không bắt buộc)', en: 'Group name (optional)' })}
               <input value={name} maxLength={80} onChange={({ target }) => setName(target.value)} className={FIELD} />
            </label>
         )}
         {wrong && <p role="alert" className="m-0 text-[13px] text-removed">{wrong}</p>}
         <div className="flex justify-end gap-2">
            <Button onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button type="submit" primary disabled={busy || !picked.length || apart}>{picked.length > 1 ? say({ vi: 'Tạo nhóm', en: 'Create group' }) : say({ vi: 'Nhắn tin', en: 'Message' })}</Button>
         </div>
      </form>
   );
}
export const toProjects = () => useApp.setState({ view: 'workspace' });
