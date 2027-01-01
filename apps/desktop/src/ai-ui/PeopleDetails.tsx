// What stands beside a conversation between people (DTD-2420), after the approved mockup (DTD-2418): its people, tasks and files, and what can be changed.
// VI: Phần đứng cạnh một cuộc trò chuyện giữa người với người (DTD-2420), theo bản mẫu đã duyệt (DTD-2418): người, task, tệp, và những gì đổi được.
import { ArrowLeft, Bell, BellOff, Check, ExternalLink, FileText, LogOut, MessageSquare, Pencil, UserMinus, UserPlus, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { clock, dayMonth, othersIn, PICTURE, plain, titleOf, type Conversation, type IssueCard, type Known, type SentFile } from '../ai/people-text';
import { choose, inCommon, jumpTo, knownPeople, leaveGroup, linkedTasks, manage, openProfile, openTask, sentFiles, showDetails, usePeople, whyNot, writeTo } from './people';
import { ConversationFace, Face } from './PeopleFace';
import { usePicture, useWrong } from './PeopleMessage';
import { useSay } from './store';
import { Button, cn, Dialog, IconButton } from './ui';

export const FIELD = 'h-8 w-full rounded-lg border border-border bg-transparent px-2.5 text-[13px] font-normal outline-none focus:border-ring';

// The people who can be written to, in every workspace of the account; with `from` those of the workspace of that conversation.
// VI: Những người nhắn được, ở mọi workspace của tài khoản; có `from` thì là người của workspace chứa cuộc trò chuyện đó.
export function useKnown(from?: string) {
   const [known, setKnown] = useState<{ people?: Known[]; failed?: 'all' | 'some' }>({});
   const load = () => {
      setKnown(({ people }) => ({ people }));
      void knownPeople(from).then(({ people, missing }) => setKnown({ people, failed: missing ? 'some' : undefined }), () => setKnown(({ people }) => ({ people, failed: 'all' })));
   };
   useEffect(load, []);
   return { ...known, load };
}
export function NotKnown({ failed, load }: ReturnType<typeof useKnown>) {
   const say = useSay();
   if (!failed) return null;
   return (
      <p role="alert" className="m-0 p-2 text-[13px] text-removed">
         {failed === 'all' ? say({ vi: 'Không tải được danh sách người.', en: 'Could not load the people.' }) : say({ vi: 'Chưa tải được người của một số workspace.', en: 'The people of some workspaces could not be loaded.' })}
         <button type="button" onClick={load} className="ml-2 underline">{say({ vi: 'Thử lại', en: 'Try again' })}</button>
      </p>
   );
}

export function PeoplePicker({ known, picked, onPick, not = [] }: { known: ReturnType<typeof useKnown>; picked: Known[]; onPick: (people: Known[]) => void; not?: string[] }) {
   const say = useSay();
   const { people, failed } = known;
   const [words, setWords] = useState('');
   const shown = useMemo(() => people?.filter((one) => !not.includes(one.id) && plain(one.name).includes(plain(words.trim()))), [people, words, not.join()]);
   return (
      <>
         {!!picked.length && (
            <div className="flex max-h-[70px] shrink-0 flex-wrap gap-1.5 overflow-y-auto [scrollbar-width:thin]">
               {picked.map((one) => (
                  <span key={one.id} className="flex h-7 max-w-full items-center gap-1.5 rounded-full bg-foreground/8 pr-1 pl-1 text-[12.5px]">
                     <Face name={one.name} size={20} />
                     <span className="truncate">{one.name}</span>
                     <IconButton label={say({ vi: `Bỏ ${one.name}`, en: `Remove ${one.name}` })} className="size-5 [&_svg]:size-3" onClick={() => onPick(picked.filter(({ id }) => id !== one.id))}><X /></IconButton>
                  </span>
               ))}
            </div>
         )}
         <input autoFocus value={words} onChange={({ target }) => setWords(target.value)} onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()} placeholder={say({ vi: 'Tìm người', en: 'Find people' })} aria-label={say({ vi: 'Tìm người', en: 'Find people' })} className={cn(FIELD, 'shrink-0')} />
         <div className="h-52 overflow-y-auto rounded-lg border border-border p-1 [scrollbar-width:thin]">
            <NotKnown {...known} />
            {failed && !shown ? null
            : !shown ? <div aria-busy className="space-y-3 p-2">{['60%', '45%', '70%'].map((width) => <span key={width} aria-hidden className="block h-6 animate-pulse rounded-xl bg-foreground/8" style={{ width }} />)}</div>
            : !shown.length ? <p className="p-2 text-center text-[13px] text-muted-foreground">{say({ vi: 'Không tìm thấy.', en: 'Nothing found.' })}</p>
            : shown.map((one) => {
               const on = picked.some(({ id }) => id === one.id);
               return (
                  <button key={one.id} type="button" role="checkbox" aria-checked={on} onClick={() => onPick(on ? picked.filter(({ id }) => id !== one.id) : [...picked, one])} className={cn('flex h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px]', on ? 'bg-foreground/8' : 'hover:bg-foreground/5')}>
                     <Face name={one.name} size={28} online={one.isOnline} />
                     <span className="min-w-0 flex-1 leading-[17px]"><span className="block truncate">{one.name}</span>{one.title && <small className="block truncate text-xs text-muted-foreground">{one.title}</small>}</span>
                     <span aria-hidden className={cn('grid size-4 place-items-center rounded-[5px] border-[1.5px]', on ? 'border-hot bg-hot text-background' : 'border-muted-foreground')}>{on && <Check className="size-3" />}</span>
                  </button>
               );
            })}
         </div>
      </>
   );
}

const LINE = 'flex min-h-11 w-full items-center gap-[11px] rounded-lg px-1.5 py-1 text-left text-[13px] leading-[17px]';
const Head = ({ children }: { children: ReactNode }) => <h3 className="m-0 mt-5 mb-1 flex h-6 items-center px-1.5 text-xs font-medium text-muted-foreground">{children}</h3>;
const None = ({ children }: { children: ReactNode }) => <p className="m-0 px-1.5 py-0.5 text-[13px] text-muted-foreground">{children}</p>;

// More people than this are shown on request. VI: Đông hơn mức này thì phần còn lại chỉ hiện khi bấm xem.
const FEW = 8;
export function membersLine({ members, ownerId }: Conversation, say: ReturnType<typeof useSay>) {
   const owner = members.find(({ id }) => id === ownerId);
   return [say({ vi: `${members.length} thành viên`, en: `${members.length} members` }), owner && say({ vi: `${owner.name} là chủ nhóm`, en: `owned by ${owner.name}` })].filter(Boolean).join(' · ');
}
function Shot({ file, onClick }: { file: SentFile; onClick: () => void }) {
   const say = useSay();
   const { place, url, failed, fail } = usePicture(file.id);
   return (
      <button ref={place} type="button" title={`${file.filename} · ${say({ vi: 'Tới tin có ảnh này', en: 'Go to the message with this picture' })}`} aria-label={file.filename} onClick={onClick} className="aspect-[264/150] overflow-hidden rounded-[9px] border border-border bg-card text-[11px] text-muted-foreground hover:border-ring">
         {failed ? <span className="block truncate px-1">{file.filename}</span> : url && <img src={url} alt="" onError={fail} className="size-full object-cover" />}
      </button>
   );
}

// `narrow`: it lies over the conversation instead of standing beside it. `over`: then it takes the whole page, since no list stands there either. `apart`: a pane
// of its own, as the window's look has them. VI: `narrow`: nó nằm đè lên cuộc trò chuyện thay vì đứng bên cạnh. `over`: khi đó nó chiếm cả trang, vì cũng không
// VI: có danh sách nào đứng cạnh. `apart`: là một khung riêng, theo kiểu hiển thị của cửa sổ.
export function PeopleDetails({ id, narrow, over, apart }: { id: string; narrow: () => boolean; over: boolean; apart: boolean }) {
   const say = useSay();
   const conversation = usePeople(({ threads }) => threads[id]?.conversation);
   const me = usePeople(({ state }) => state.me?.id);
   // Its files and tasks are read again when a message brings or takes one. VI: Tệp và task được đọc lại khi có tin mang thêm hoặc bớt đi.
   const holds = usePeople(({ threads }) => threads[id]?.messages.reduce((sum, { issues, attachments }) => sum + issues.length + attachments.length, 0));
   const [files, setFiles] = useState<{ files: SentFile[]; more: boolean }>();
   const [tasks, setTasks] = useState<(IssueCard & { messageId: string })[]>();
   const [common, setCommon] = useState<Conversation[]>();
   const [asking, setAsking] = useState<Asked>();
   const [everyone, setEveryone] = useState(false);
   const [slides] = useState(() => !!usePeople.getState().slide);
   useEffect(() => usePeople.setState({ slide: false }), []);
   // Escape closes it while it lies over the conversation, unless the key belongs to a box or a dialog. VI: Escape đóng nó khi nó đang nằm đè lên cuộc trò chuyện, trừ khi phím thuộc về một ô nhập hoặc hộp thoại.
   useEffect(() => {
      const escape = (event: KeyboardEvent) => {
         if (event.key !== 'Escape' || event.defaultPrevented || !narrow() || (event.target as Element).closest('dialog,input,textarea')) return;
         event.preventDefault();
         showDetails(false);
      };
      addEventListener('keydown', escape);
      return () => removeEventListener('keydown', escape);
   }, []);
   const other = conversation?.kind === 'direct' ? othersIn(conversation, me)[0] : undefined;
   const ready = !!conversation;
   useEffect(() => {
      if (!ready) return;
      let current = true;
      void sentFiles(id).then((all) => current && setFiles(all), () => {});
      void linkedTasks(id).then((all) => current && setTasks(all as (IssueCard & { messageId: string })[]), () => {});
      return () => void (current = false);
   }, [id, ready, holds]);
   useEffect(() => {
      if (other) void inCommon(other.id, id).then(setCommon, () => {});
   }, [other?.id]);
   if (!conversation) return null;
   const { kind, members, ownerId, muted } = conversation;
   const group = kind === 'group';
   // Who is here comes first; otherwise the order of the server. VI: Người đang ở đây đứng trước; còn lại theo thứ tự của máy chủ.
   const people = [...members].sort((one, two) => Number(two.isOnline) - Number(one.isOnline));
   const pictures = files?.files.filter(({ mimeType }) => PICTURE.test(mimeType)) ?? [];
   const papers = files?.files.filter((file) => !pictures.includes(file)) ?? [];
   const more = files?.more ? '+' : '';
   const close = () => showDetails(false);
   const act = (name: 'mute' | 'takeOut', given: unknown) => void manage(id, name, given).catch(whyNot);
   const goTo = (messageId: string) => {
      if (narrow()) close();
      jumpTo(id, messageId);
   };
   return (
      <aside data-people-details aria-label={say({ vi: 'Thông tin', en: 'Details' })} className={cn('flex shrink-0 flex-col border-border', slides && 'people-slide', apart ? 'surface overflow-hidden rounded-xl border' : 'border-l', over ? 'w-full @max-[740px]/people:absolute @max-[740px]/people:inset-0 @min-[740px]/people:w-[320px]' : 'w-[320px] min-[1760px]:w-[372px] @max-[740px]/people:absolute @max-[740px]/people:inset-y-0 @max-[740px]/people:right-0 @max-[740px]/people:shadow-2xl', '@max-[740px]/people:z-10 @max-[740px]/people:[background:var(--background)]!')}>
         <div className="flex h-[52px] shrink-0 items-center gap-1 border-b border-border pr-2 pl-3.5">
            <IconButton label={say({ vi: 'Quay lại', en: 'Back' })} className={cn('-ml-2', over ? '@min-[740px]/people:hidden!' : 'hidden!')} onClick={close}><ArrowLeft /></IconButton>
            <b className="flex-1 text-[14px] font-semibold">{group ? say({ vi: 'Thông tin nhóm', en: 'Group details' }) : say({ vi: 'Thông tin', en: 'Details' })}</b>
            <IconButton label={say({ vi: 'Đóng', en: 'Close' })} className={cn(over && '@max-[740px]/people:hidden!')} onClick={close}><X /></IconButton>
         </div>
         <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 [scrollbar-width:thin]">
            <div className="flex flex-col items-center gap-1.5 px-2 pt-6 pb-3 text-center text-[13px]">
               <ConversationFace conversation={conversation} me={me} size={52} />
               <b className="max-w-full text-[16px] font-semibold [overflow-wrap:anywhere] min-[1760px]:text-[18px]">{titleOf(conversation, me)}</b>
               <span className="text-muted-foreground">
                  {group ? membersLine(conversation, say) : [other?.title, other?.isOnline ? 'Online' : 'Offline'].filter(Boolean).join(' · ')}
               </span>
               <div className="mt-2 flex gap-2">
                  <Button aria-pressed={muted} onClick={() => act('mute', !muted)}>{muted ? <Bell aria-hidden className="size-3.5" /> : <BellOff aria-hidden className="size-3.5" />}{muted ? say({ vi: 'Bật báo', en: 'Unmute' }) : say({ vi: 'Tắt báo', en: 'Mute' })}</Button>
                  {group ? <Button onClick={() => setAsking('rename')}><Pencil aria-hidden className="size-3.5" />{say({ vi: 'Đổi tên', en: 'Rename' })}</Button> : other && <Button onClick={() => openProfile(other.id, id)}><ExternalLink aria-hidden className="size-3.5" />{say({ vi: 'Hồ sơ', en: 'Profile' })}</Button>}
               </div>
            </div>
            {group && (
               <>
                  <Head><span className="flex-1">{say({ vi: 'Thành viên', en: 'Members' })} · {members.length}</span><button type="button" onClick={() => setAsking('add')} className="flex h-6 items-center gap-[5px] rounded-[7px] bg-foreground/8 px-2 text-xs font-medium text-foreground hover:bg-foreground/13"><UserPlus aria-hidden className="size-3.5" />{say({ vi: 'Thêm', en: 'Add' })}</button></Head>
                  {(everyone ? people : people.slice(0, FEW)).map(({ id: person, name, isOnline, active }) => (
                     <div key={person} data-member={person} className={cn(LINE, 'group relative hover:bg-foreground/5')}>
                        <Face name={name} online={isOnline} gone={!active} />
                        <span className="min-w-0 flex-1"><span className="block truncate">{name}{person === me && <span className="text-muted-foreground"> ({say({ vi: 'bạn', en: 'you' })})</span>}</span><small className="block text-xs text-muted-foreground">{!active ? say({ vi: 'Đã rời workspace', en: 'Left the workspace' }) : isOnline ? 'Online' : 'Offline'}</small></span>
                        {person === ownerId && <span className={cn('text-xs text-muted-foreground', person !== me && 'group-focus-within:opacity-0 group-hover:opacity-0')}>{say({ vi: 'Chủ nhóm', en: 'Owner' })}</span>}
                        {person !== me && (
                           <span className="absolute right-1.5 flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                              {active && <IconButton label={say({ vi: `Nhắn ${name}`, en: `Message ${name}` })} className="size-6 [&_svg]:size-3.5" onClick={() => void writeTo(person, conversation.workspaceId)}><MessageSquare /></IconButton>}
                              {ownerId === me && <IconButton label={say({ vi: `Đưa ${name} ra khỏi nhóm`, en: `Remove ${name} from the group` })} className="size-6 [&_svg]:size-3.5" onClick={() => act('takeOut', person)}><UserMinus /></IconButton>}
                           </span>
                        )}
                     </div>
                  ))}
                  {people.length > FEW && <button type="button" aria-expanded={everyone} onClick={() => setEveryone(!everyone)} className={cn(LINE, 'justify-center text-muted-foreground hover:bg-foreground/5')}>{everyone ? say({ vi: 'Thu gọn', en: 'Show less' }) : say({ vi: `Xem hết ${people.length} người`, en: `Show all ${people.length} people` })}</button>}
               </>
            )}
            <Head>{say({ vi: 'Task liên quan', en: 'Linked tasks' })}{!!tasks?.length && ` · ${tasks.length}`}</Head>
            {tasks && !tasks.length && <None>{say({ vi: 'Chưa có task liên quan.', en: 'No linked tasks yet.' })}</None>}
            {tasks?.map(({ id: task, workspaceSlug, identifier, accessible, title, status, assignee, messageId }) => (
               <button key={task ?? identifier} type="button" onClick={() => (accessible ? openTask({ identifier, workspaceSlug }) : goTo(messageId))} className={cn(LINE, 'hover:bg-foreground/5')}>
                  <i aria-hidden className="size-[9px] shrink-0 rounded-full bg-muted-foreground" style={{ background: status?.color }} />
                  <span className="min-w-0 flex-1"><span className="block truncate">{identifier} {title}</span><small className="block truncate text-xs text-muted-foreground">{accessible ? [status?.name, assignee?.name].filter(Boolean).join(' · ') : say({ vi: 'Bạn không có quyền xem', en: 'No access' })}</small></span>
               </button>
            ))}
            {!!pictures.length && (
               <>
                  <Head>{say({ vi: 'Ảnh đã gửi', en: 'Shared pictures' })} · {pictures.length}{more}</Head>
                  <div className="grid grid-cols-3 gap-1.5 px-1">{pictures.map((file) => <Shot key={file.id} file={file} onClick={() => goTo(file.messageId)} />)}</div>
               </>
            )}
            <Head>{say({ vi: 'Tệp đã gửi', en: 'Shared files' })}{!!papers.length && ` · ${papers.length}${more}`}</Head>
            {files && !papers.length && <None>{say({ vi: 'Chưa có tệp nào.', en: 'No files yet.' })}</None>}
            {papers.map(({ id: file, filename, uploadedBy, createdAt, messageId }) => (
               <button key={file} type="button" title={say({ vi: 'Tới tin có tệp này', en: 'Go to the message with this file' })} onClick={() => goTo(messageId)} className={cn(LINE, 'hover:bg-foreground/5')}>
                  <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1"><span className="block truncate">{filename}</span><small className="block truncate text-xs text-muted-foreground">{uploadedBy.name} · {dayMonth(createdAt)} {clock(createdAt)}</small></span>
               </button>
            ))}
            {files?.more && <button type="button" onClick={() => void sentFiles(id, files.files.at(-1)!.id).then((next) => setFiles({ files: [...files.files, ...next.files], more: next.more }), whyNot)} className={cn(LINE, 'justify-center text-muted-foreground hover:bg-foreground/5')}>{say({ vi: 'Xem thêm', en: 'Show more' })}</button>}
            {other && (
               <>
                  <Head>{say({ vi: 'Nhóm chung', en: 'Groups in common' })}</Head>
                  {common && !common.length && <None>{say({ vi: 'Không có nhóm chung.', en: 'No groups in common.' })}</None>}
                  {common?.map((one) => <button key={one.id} type="button" onClick={() => choose(one.id)} className={cn(LINE, 'hover:bg-foreground/5')}><ConversationFace conversation={one} me={me} size={28} /><span className="truncate">{titleOf(one, me)}</span></button>)}
               </>
            )}
            {group && <button type="button" onClick={() => setAsking('leave')} className="mt-4 flex h-8 items-center gap-[7px] rounded-lg px-2 text-[13px] font-medium text-destructive hover:bg-destructive/10"><LogOut aria-hidden className="size-4" />{say({ vi: 'Rời nhóm…', en: 'Leave group…' })}</button>}
         </div>
         <AskAbout asking={asking} conversation={conversation} onClose={() => setAsking(undefined)} />
      </aside>
   );
}

export type Asked = 'add' | 'rename' | 'leave';
export const AskAbout = ({ asking, conversation, onClose }: { asking?: Asked; conversation: Conversation; onClose: () => void }) => (
   <Dialog open={!!asking} role={asking === 'leave' ? 'alertdialog' : 'dialog'} width={asking === 'add' ? undefined : 'w-[440px]'} onClose={onClose}>
      {asking && <Ask key={asking} what={asking} conversation={conversation} onClose={onClose} />}
   </Dialog>
);
function Ask({ what, conversation, onClose }: { what: Asked; conversation: Conversation; onClose: () => void }) {
   const say = useSay();
   const me = usePeople(({ state }) => state.me?.id);
   const { id, members } = conversation;
   const [name, setName] = useState(conversation.name ?? '');
   const [picked, setPicked] = useState<Known[]>([]);
   const known = useKnown(id);
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useWrong();
   const title = titleOf(conversation, me);
   const submit = (event: FormEvent) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      void (what === 'leave' ? leaveGroup(id) : what === 'rename' ? manage(id, 'rename', name) : manage(id, 'add', picked.map((one) => one.id))).then(onClose, (cause) => (setWrong(cause), setBusy(false)));
   };
   const { head, about, go } = {
      add: { head: { vi: 'Thêm người', en: 'Add people' }, about: { vi: 'Người mới đọc được toàn bộ tin cũ và tệp đã gửi trong nhóm.', en: 'New people can read every earlier message and file of the group.' }, go: { vi: 'Thêm vào nhóm', en: 'Add to the group' } },
      rename: { head: { vi: 'Đổi tên nhóm', en: 'Rename group' }, about: { vi: 'Ai trong nhóm cũng đổi được tên. Để trống thì hiện tên các thành viên.', en: 'Anybody in the group can rename it. Left empty, it shows the members’ names.' }, go: { vi: 'Lưu', en: 'Save' } },
      leave: { head: { vi: `Rời ${title}?`, en: `Leave ${title}?` }, about: { vi: 'Bạn sẽ không còn thấy cuộc trò chuyện này, kể cả tin cũ và tệp.', en: 'You stop seeing this chat, with its earlier messages and files.' }, go: { vi: 'Rời nhóm', en: 'Leave' } },
   }[what];
   return (
      <form className="flex min-h-0 flex-col gap-3.5" onSubmit={submit}>
         <div>
            <h2 className="m-0 text-[17px] leading-6 font-semibold [overflow-wrap:anywhere]">{say(head)}</h2>
            <p className="m-0 text-[13px] text-muted-foreground">{say(about)}</p>
         </div>
         {what === 'rename' && <input autoFocus value={name} maxLength={80} onChange={({ target }) => setName(target.value)} aria-label={say({ vi: 'Tên nhóm', en: 'Group name' })} className={FIELD} />}
         {what === 'add' && <PeoplePicker known={known} picked={picked} onPick={setPicked} not={members.map((one) => one.id)} />}
         {wrong && <p role="alert" className="m-0 text-[13px] text-removed">{wrong}</p>}
         <div className="flex justify-end gap-2">
            <Button autoFocus={what === 'leave'} onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button type="submit" primary={what !== 'leave'} className={what === 'leave' ? 'text-destructive' : undefined} disabled={busy || (what === 'add' && !picked.length)}>{say(go)}</Button>
         </div>
      </form>
   );
}
