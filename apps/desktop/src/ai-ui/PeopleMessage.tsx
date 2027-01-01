// One message between people (DTD-2419, DTD-2420), after the approved mockup (DTD-2418), and what can be done with it. Its words are only ever drawn as
// text: nothing in them becomes HTML, and a link opens in the browser.
// VI: Một tin nhắn giữa người với người (DTD-2419, DTD-2420), theo bản mẫu đã duyệt (DTD-2418), và những gì làm được với nó. Chữ trong tin chỉ được vẽ
// VI: như chữ: không gì trong đó thành HTML, và liên kết mở bằng trình duyệt.
import { ArrowRight, Bot, CircleAlert, Clock, Copy, Download, Ellipsis, File, FileText, Link, Pencil, RefreshCw, Reply, SmilePlus, SquareKanban, Trash2 } from 'lucide-react';
import { Fragment, memo, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { clock, dayMonth, fileSize, onlyEmoji, partsOf, PICTURE, quoteOf, type ChatFile, type IssueCard, type Message } from '../ai/people-text';
import { api } from './api';
import { briefOf, copyLink, dropMessage, editMessage, jumpTo, openTask, react, readPicture, readWords, type Refused, removeMessage, retryMessage, saveFile, setDraft, usePeople, type Outgoing } from './people';
import { BOX, Emojis, Menu, Opens, WordsBox } from './PeopleComposer';
import { Face } from './PeopleFace';
import { TaskFrom } from './PeopleTask';
import { KINDS, type ShareKind } from './share';
import { GiveTo } from './GiveTo';
import { KIND_ICONS, piecesSent, SharedText } from './ShareDialog';
import { showProblem, useSay } from './store';
import { Button, cn, Dialog, IconButton, MenuItem } from './ui';

// The room a message may take, with some left for the time beside it; a line of words ends within 640 px in any pane.
// VI: Chỗ một tin được dùng, chừa phần cho giờ đứng cạnh; một dòng chữ không quá 640 px ở mọi khung.
const COLUMN = 'flex min-w-0 flex-col gap-[3px]';
const OWN = 'max-w-[min(calc(100%-60px),640px)] items-end @max-[470px]/tile:max-w-[calc(100%-52px)]';
const ROW = 'group/message relative flex gap-3 @max-[470px]/tile:gap-[9px]';
// `top`: a line with a day, or the start of the conversation, stands right above. VI: `top`: ngay phía trên là vạch ngày hoặc phần mở đầu.
const above = (first: boolean, top: boolean) => (!first ? 'mt-[3px]' : top ? 'mt-1.5' : 'mt-4 @min-[1000px]/tile:mt-5');
const round = (mine: boolean, first: boolean, end: boolean) => cn('rounded-2xl', mine ? [!first && 'rounded-tr-[5px]', !end && 'rounded-br-[5px]'] : ['rounded-tl-[5px]', !end && 'rounded-bl-[5px]']);
const SMALL = 'inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-foreground hover:bg-foreground/8 disabled:opacity-40 [&_svg]:size-3';
const CARD = 'flex max-w-full min-w-0 items-center rounded-[14px] border border-border bg-card text-left text-[13px] leading-[17px]';
const CHIP = 'h-[50px] gap-[9px] pr-3.5 pl-[13px]';
const QUICK = ['👍', '❤️', '😂'];
const REACTIONS = '👍 ❤️ 😂 🎉 👀 🙏 ✅ 🚀 😮 😢 🔥 👏 💯 🤔 🙌 👎'.split(' ');

// What went wrong, for a place that shows it itself. VI: Chuyện gì đã sai, cho nơi tự hiện nó.
export function useWrong() {
   const say = useSay();
   const [wrong, setWrong] = useState<string>();
   return [wrong, (cause: unknown) => setWrong(cause === undefined ? undefined : (cause as Refused).message || say({ vi: 'Máy chủ không trả lời. Thử lại sau.', en: 'The server did not answer. Try again later.' }))] as const;
}

// `names`: who it was told to, one to a line; only they have a colour. VI: `names`: tin được báo cho ai, mỗi dòng một tên; chỉ các tên đó có màu.
// `issues`: the tasks it names; those the person may open are links. VI: `issues`: các task được nhắc tới; task nào người dùng mở được thì là liên kết.
function Words({ content, names, called, own, edited, issues = [] }: { content: string; names: string; called?: string; own: boolean; edited?: boolean; issues?: IssueCard[] }) {
   const say = useSay();
   const deep = 'text-[color-mix(in_srgb,var(--hot)_38%,var(--foreground))]';
   const hot = own ? deep : 'text-[color-mix(in_srgb,var(--hot)_62%,var(--foreground))]';
   const link = cn(hot, 'underline decoration-hot/45 underline-offset-2');
   const tasks = issues.filter(({ accessible, identifier }) => accessible && /^[\w-]+$/.test(identifier));
   const codes = tasks.length ? new RegExp(`(?<![\\w-])(${tasks.map(({ identifier }) => identifier).join('|')})(?![\\w-])`) : undefined;
   const linked = (text: string) => (codes ? text.split(codes).map((one, at) => (at % 2 ? <button key={at} type="button" className={cn(link, 'select-text')} onClick={() => openTask(tasks.find(({ identifier }) => identifier === one)!)}>{one}</button> : one)) : text);
   return (
      <p data-words className="m-0 [overflow-wrap:anywhere] whitespace-pre-wrap select-text">
         {partsOf(content, names.split('\n')).map(({ kind, text }, at) =>
            kind === 'text' ? <Fragment key={at}>{linked(text)}</Fragment>
            : kind === 'bold' ? <strong key={at} className="font-semibold">{text}</strong>
            : kind === 'code' ? <code key={at} className="rounded-[5px] bg-foreground/9 px-[5px] py-px font-mono text-[12.5px]">{text}</code>
            : kind === 'mention' ? <span key={at} data-mention className={cn('font-medium', text === called ? [deep, 'rounded-[5px] bg-hot/16 px-1'] : hot)}>{text}</span>
            : <a key={at} href={text} title={text} onClick={(event) => (event.preventDefault(), api.app.openLink(text))} onAuxClick={(event) => event.preventDefault()} className={link}>{text}</a>
         )}
         {edited && <span className="ml-1.5 text-[11.5px] leading-4 text-muted-foreground">{say({ vi: 'đã sửa', en: 'edited' })}</span>}
      </p>
   );
}
function QuoteLine({ who, brief, onClick }: { who: string; brief: string; onClick?: () => void }) {
   return (
      <button type="button" disabled={!onClick} onClick={onClick} className="mt-px block w-full rounded-[5px] border-l-3 border-hot/55 bg-foreground/6 px-2.5 py-1 text-left text-[12.5px] leading-[18px] text-[color-mix(in_srgb,var(--muted-foreground)_30%,var(--foreground))] enabled:hover:text-foreground">
         <b className="font-medium text-foreground">{who}</b>
         <span className="block truncate">{brief}</span>
      </button>
   );
}

// The words with what they answer. VI: Chữ của tin cùng phần nó trả lời.
function Say({ own, first, end, low, quote, content, children }: { own: boolean; first: boolean; end: boolean; low?: boolean; quote?: ReactNode; content: string; children?: ReactNode }) {
   if (!quote && onlyEmoji(content)) return <div className="px-0.5 text-[30px] leading-[38px]">{children}</div>;
   return (
      <div data-bubble={own ? 'own' : 'other'} className={cn('max-w-full min-w-0 px-3.5 pt-2 @min-[1000px]/tile:px-4 @min-[1000px]/tile:pt-[9px]', low ? 'pb-3.5' : 'pb-2 @min-[1000px]/tile:pb-[9px]', own ? 'people-own' : 'people-bubble', round(own, first, end))}>
         {quote && <div className={cn(children && 'mb-1.5')}>{quote}</div>}
         {children}
      </div>
   );
}
// The parts of a message under each other; the time stands beside the last one and takes no line of its own. VI: Các phần của một tin xếp dưới nhau; giờ đứng cạnh phần cuối và không chiếm dòng riêng.
const Parts = ({ own, parts, time }: { own: boolean; parts: ReactElement[]; time?: ReactNode }) => parts.map((part, at) => (
   <div key={part.key} className={cn('relative flex max-w-full min-w-0', own && 'justify-end')}>
      {part}
      {at === parts.length - 1 && time}
   </div>
));

// One message at a time shows its buttons: the one the mouse or the keys came to last. VI: Mỗi lúc chỉ một tin hiện các nút của nó: tin mà chuột hoặc bàn phím vừa tới sau cùng.
let last: ((near: boolean) => void) | undefined;

export const Bubble = memo(function Bubble({ message, mine, me, called, first, end, top, names, readOnly, flash }: { message: Message; mine: boolean; me?: string; called: string; first: boolean; end: boolean; top: boolean; names: string; readOnly: boolean; flash: boolean }) {
   const say = useSay();
   const { author, content, conversationId, replyTo, reactions, attachments, issues, createdAt, editedAt, deletedAt } = message;
   const at = clock(createdAt);
   // The mouse or the keys are on it: until then one button stands for all the others, so a long chat stays light and quick to go through with Tab.
   // VI: Chuột hoặc bàn phím đang ở đây: trước đó một nút đại diện cho mọi nút khác, để cuộc trò chuyện dài vẫn nhẹ và đi qua nhanh bằng Tab.
   const [near, setNear] = useState(false);
   const [open, setOpen] = useState(false);
   const [editing, setEditing] = useState(false);
   const [giving, setGiving] = useState(false);
   const [asking, setAsking] = useState<'delete' | 'task'>();
   const shown = near || open;
   const reacted = !deletedAt && !!reactions.length;
   const pictures = attachments.filter(({ mimeType }) => PICTURE.test(mimeType));
   const parts = deletedAt ? [<p key="gone" className={cn('m-0 border border-dashed border-border px-3.5 py-2 text-muted-foreground italic', round(mine, first, end))}>{say({ vi: 'Tin nhắn đã bị xoá.', en: 'Message deleted.' })}</p>] : [
      ...(content || replyTo ? [
         <Say key="words" own={mine} first={first} end={end} low={reacted && !attachments.length && !issues.length} content={content} quote={replyTo && <QuoteLine who={replyTo.authorId === me ? say({ vi: 'Bạn', en: 'You' }) : replyTo.authorName} brief={briefOf(replyTo, say)} onClick={() => jumpTo(conversationId, replyTo.id)} />}>
            {content && <Words content={content} names={names} called={called} own={mine} edited={!!editedAt} issues={issues} />}
         </Say>,
      ] : []),
      ...(pictures.length ? [
         <div key="pictures" className={cn('flex max-w-full flex-wrap gap-1', mine && 'justify-end', pictures.length > 1 && 'w-[600px]')}>
            {pictures.map((file) => <Picture key={file.id} file={file} className={pictures.length > 1 ? 'w-[calc(50%-2px)] min-w-[180px] flex-1 @max-[470px]/tile:min-w-[130px]' : 'w-[340px]'} />)}
         </div>,
      ] : []),
      ...attachments.filter((file) => !pictures.includes(file)).map((file) => (kindOf(file) ? <WordsCard key={file.id} file={file} message={message} mine={mine} /> : <FileCard key={file.id} file={file} />)),
      ...issues.map((issue) => <TaskCard key={issue.id ?? issue.identifier} issue={issue} />),
   ];
   const come = () => {
      if (last !== setNear) last?.(false);
      last = setNear;
      setNear(true);
   };
   return (
      <div
         title={at}
         // Not "enter": React leaves that out when what was under the mouse went away, such as a reaction taken back, and this message came in its place.
         // VI: Không dùng "enter": React bỏ qua nó khi thứ đang ở dưới chuột biến mất, như một cảm xúc vừa bỏ, và tin này tới đúng chỗ đó.
         onPointerOver={come}
         // The keys hold it, a press of the mouse does not. VI: Bàn phím giữ nó lại, còn cú bấm chuột thì không.
         onPointerLeave={({ currentTarget }) => setNear(last === setNear && !!currentTarget.querySelector(':focus-visible'))}
         onFocus={({ target }) => target.matches(':focus-visible') && come()}
         // Reply takes the keys to the box while the mouse is still here. VI: Nút Trả lời đưa bàn phím xuống ô soạn trong khi chuột vẫn ở đây.
         onBlur={({ currentTarget, relatedTarget }) => !currentTarget.contains(relatedTarget) && setNear(last === setNear && currentTarget.matches(':hover'))}
         className={cn(ROW, above(first, top), mine ? 'justify-end' : !first && 'pl-11 @max-[470px]/tile:pl-[37px]', flash && 'people-flash')}
      >
         {!mine && first && <span className="@max-[470px]/tile:[zoom:.875]"><Face name={author.name} /></span>}
         <div className={cn(COLUMN, mine ? OWN : ['items-start', first ? 'max-w-[min(calc(100%-104px),640px)] @max-[470px]/tile:max-w-[calc(100%-42px)]' : 'max-w-[min(calc(100%-60px),640px)] @max-[470px]/tile:max-w-[calc(100%-8px)]'], editing && 'w-full max-w-[520px]!')}>
            {!mine && first && <div className="mb-0.5 flex items-baseline gap-2 leading-4"><b className="text-[13px] font-semibold @min-[1000px]/tile:text-[13.5px]">{author.name}</b><time dateTime={createdAt} className="text-[11.5px] text-muted-foreground tabular-nums">{at}</time></div>}
            {editing ? <Edit message={message} onDone={() => setEditing(false)} /> : (
               <>
                  <Parts own={mine} parts={parts} time={(mine || !first) && <time dateTime={createdAt} className={cn('absolute text-[11.5px] leading-4 whitespace-nowrap text-muted-foreground tabular-nums transition-opacity duration-[120ms]', reacted ? 'bottom-3' : 'bottom-[7px]', mine ? 'right-[calc(100%+9px)]' : 'left-[calc(100%+9px)] @max-[470px]/tile:hidden', !(mine && end) && 'opacity-0 group-focus-within/message:opacity-100 group-hover/message:opacity-100')}>{at}</time>} />
                  {reacted && <Reactions message={message} readOnly={readOnly} />}
               </>
            )}
         </div>
         {!deletedAt && !editing && (
            // Follows the top of what is in sight, for a message taller than the pane. VI: Bám theo mép trên phần đang thấy, cho tin cao hơn khung.
            <div className={cn('pointer-events-none absolute bottom-0 z-[4]', mine ? 'top-[-30px] right-0' : ['left-[min(calc(100%-220px),420px)] @max-[470px]/tile:right-0 @max-[470px]/tile:left-auto', first ? 'top-[-14px]' : 'top-[-20px]'])}>
               <div role="toolbar" aria-label={say({ vi: 'Thao tác với tin', en: 'Message actions' })} className={cn('sticky top-1 flex rounded-[9px] border border-border bg-card p-0.5 shadow-md', shown ? 'pointer-events-auto' : 'opacity-0')}>
                  {shown && !readOnly && (
                     <>
                        {QUICK.map((emoji) => <button key={emoji} type="button" title={say({ vi: `Thả ${emoji}`, en: `React with ${emoji}` })} aria-label={say({ vi: `Thả ${emoji}`, en: `React with ${emoji}` })} onClick={() => react(message, emoji)} className="size-[26px] rounded-md text-center text-sm leading-none hover:bg-foreground/8">{emoji}</button>)}
                        <Opens up={false} onOpen={setOpen} label={say({ vi: 'Cảm xúc khác', en: 'More reactions' })} icon={<SmilePlus />} className="w-[292px]">
                           {(close) => <Emojis all={REACTIONS} label={(emoji) => say({ vi: `Thả ${emoji}`, en: `React with ${emoji}` })} onPick={(emoji) => (close(), react(message, emoji))} />}
                        </Opens>
                        <IconButton label={say({ vi: 'Trả lời', en: 'Reply' })} className="size-[26px] [&_svg]:size-[14.5px]" onClick={() => setDraft(conversationId, { replyTo: message })}><Reply /></IconButton>
                     </>
                  )}
                  <Opens up={false} onOpen={(next) => (setOpen(next), setGiving(false))} label={say({ vi: 'Thao tác khác', en: 'More' })} icon={<Ellipsis />}>
                     {(close) => giving ? <GiveTo message={message} close={close} /> : (
                        <Menu close={close}>
                           {!readOnly && <MenuItem role="menuitem" onClick={() => setDraft(conversationId, { replyTo: message })}><Reply />{say({ vi: 'Trả lời', en: 'Reply' })}</MenuItem>}
                           <span data-stays><MenuItem role="menuitem" onClick={() => setGiving(true)}><Bot />{say({ vi: 'Đưa cho agent…', en: 'Give to an agent…' })}</MenuItem></span>
                           {content && <MenuItem role="menuitem" onClick={() => void navigator.clipboard.writeText(content).catch(showProblem)}><Copy />{say({ vi: 'Sao chép nội dung', en: 'Copy text' })}</MenuItem>}
                           <MenuItem role="menuitem" onClick={() => copyLink(message)}><Link />{say({ vi: 'Sao chép link tới tin', en: 'Copy link to message' })}</MenuItem>
                           {!readOnly && <MenuItem role="menuitem" onClick={() => setAsking('task')}><SquareKanban />{say({ vi: 'Tạo task…', en: 'Create task…' })}</MenuItem>}
                           {mine && <div className="m-1 h-px bg-border" />}
                           {mine && content && !readOnly && <MenuItem role="menuitem" onClick={() => setEditing(true)}><Pencil />{say({ vi: 'Sửa', en: 'Edit' })}</MenuItem>}
                           {mine && <MenuItem role="menuitem" onClick={() => setAsking('delete')}><Trash2 className="text-removed" /><span className="text-removed">{say({ vi: 'Xoá…', en: 'Delete…' })}</span></MenuItem>}
                        </Menu>
                     )}
                  </Opens>
               </div>
            </div>
         )}
         <Dialog open={!!asking && !deletedAt} role={asking === 'delete' ? 'alertdialog' : 'dialog'} width={asking === 'delete' ? 'w-[460px]' : undefined} onClose={() => setAsking(undefined)}>
            {asking === 'task' ? <TaskFrom message={message} onClose={() => setAsking(undefined)} /> : <Remove message={message} onClose={() => setAsking(undefined)} />}
         </Dialog>
      </div>
   );
});

function Remove({ message, onClose }: { message: Message; onClose: () => void }) {
   const say = useSay();
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useWrong();
   return (
      <>
         <h2 className="m-0 text-[17px] font-semibold">{say({ vi: 'Xoá tin nhắn này?', en: 'Delete this message?' })}</h2>
         <p className="m-0 text-[13px] text-muted-foreground">{say({ vi: 'Nội dung, tệp và cảm xúc mất khỏi máy chủ, không khôi phục được. Mọi người sẽ thấy “Tin nhắn đã bị xoá.”', en: 'Its text, files and reactions are removed from the server for good. Everyone will see “Message deleted.”' })}</p>
         {wrong && <p role="alert" className="m-0 text-[13px] text-removed">{wrong}</p>}
         <div className="flex justify-end gap-2">
            <Button autoFocus onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button
               className="text-destructive"
               disabled={busy}
               onClick={() => {
                  setBusy(true);
                  void removeMessage(message).then(onClose, setWrong).finally(() => setBusy(false));
               }}
            >
               {say({ vi: 'Xoá', en: 'Delete' })}
            </Button>
         </div>
      </>
   );
}

function Edit({ message, onDone }: { message: Message; onDone: () => void }) {
   const say = useSay();
   const box = useRef<HTMLTextAreaElement>(null);
   const [text, setText] = useState(message.content);
   const [picked, setPicked] = useState<string[]>([]);
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useWrong();
   useEffect(() => box.current?.setSelectionRange(text.length, text.length), []);
   const ready = !busy && !!(text.trim() || message.attachments.length);
   const save = () => {
      if (!ready) return;
      if (text.trim() === message.content) return onDone();
      setBusy(true);
      void editMessage(message, text, picked).then(onDone, (cause) => (setWrong(cause), setBusy(false)));
   };
   return (
      <div className={cn('w-full border-border', BOX)}>
         <WordsBox box={box} autoFocus conversationId={message.conversationId} label={say({ vi: 'Sửa tin nhắn', en: 'Edit message' })} value={text} onChange={setText} onPick={(person) => setPicked((all) => [...all, person])} onEnter={save} onEscape={() => (onDone(), true)} />
         {wrong && <p role="alert" className="m-0 pt-1 text-xs text-removed">{wrong}</p>}
         <div className="flex justify-end gap-1.5 pt-2">
            <button type="button" className={SMALL} onClick={onDone}>{say({ vi: 'Huỷ', en: 'Cancel' })}</button>
            <button type="button" className={cn(SMALL, 'bg-primary text-primary-foreground hover:bg-primary')} disabled={!ready} onClick={save}>{say({ vi: 'Lưu', en: 'Save' })}</button>
         </div>
      </div>
   );
}

function Reactions({ message, readOnly }: { message: Message; readOnly: boolean }) {
   const members = usePeople(({ threads }) => threads[message.conversationId]?.conversation?.members);
   return (
      <div className="relative z-[1] mx-3 -mt-[9px] flex flex-wrap gap-1">
         {message.reactions.map(({ emoji, count, reacted, userIds }) => (
            <button key={emoji} type="button" disabled={readOnly} aria-pressed={reacted} title={members?.filter(({ id }) => userIds.includes(id)).map(({ name }) => name).join(', ')} onClick={() => react(message, emoji)} className={cn('h-[25px] rounded-full border px-2 text-[12.5px] tabular-nums shadow-xs enabled:hover:border-ring', reacted ? 'border-hot/55 bg-[color-mix(in_oklab,var(--hot)_20%,var(--card))]' : 'border-border bg-card')}>{emoji} {count}</button>
         ))}
      </div>
   );
}

function FileCard({ file }: { file: ChatFile }) {
   const say = useSay();
   const label = say({ vi: `Tải về ${file.filename}`, en: `Download ${file.filename}` });
   return (
      <button type="button" title={label} aria-label={label} onClick={() => saveFile(file.id)} className={cn(CARD, CHIP, 'w-max max-w-[min(340px,100%)] min-w-[240px] hover:border-ring @max-[470px]/tile:min-w-0')}>
         {/\.(?:pdf|docx?|md|txt)$/i.test(file.filename) ? <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" /> : <File aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
         <span className="min-w-0 flex-1"><span className="block truncate">{file.filename}</span><small className="block text-[11.5px] text-muted-foreground">{fileSize(file.size)}</small></span>
         <Download aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
   );
}
// What is drawn as words in the message, by its ending: what a Desktop sent (share.ts), and any other small text.
// VI: Tệp nào được vẽ thành chữ trong tin, theo đuôi của nó: thứ một Desktop đã gửi (share.ts), và mọi tệp chữ nhỏ khác.
const CARD_MOST = 256 * 1024;
const kindOf = ({ filename, size }: ChatFile): ShareKind | undefined =>
   size > CARD_MOST ? undefined
   : /\.chat\.txt$/i.test(filename) ? 'agent'
   : /\.(?:diff|patch)$/i.test(filename) ? 'diff'
   : /\.log$/i.test(filename) ? 'terminal'
   : /\.(?:txt|md|markdown|json|jsonc|ya?ml|toml|ini|csv|tsv|xml|html?|css|scss|[cm]?[jt]sx?|py|go|rs|java|kt|cs|c|h|cpp|hpp|rb|php|sh|ps1|sql|prisma|vue|svelte|swift)$/i.test(filename) ? 'file' : undefined;
export const isWords = (file: ChatFile) => !!kindOf(file);
const FEW_LINES = 7;
function WordsCard({ file, message, mine }: { file: ChatFile; message: Message; mine: boolean }) {
   const say = useSay();
   const place = useRef<HTMLDivElement>(null);
   const [words, setWords] = useState<string>();
   const [failed, setFailed] = useState(false);
   const [all, setAll] = useState(false);
   useEffect(() => {
      let left = false;
      const near = new IntersectionObserver(
         ([one]) => {
            if (!one!.isIntersecting) return;
            near.disconnect();
            void readWords(file.id).then((text) => !left && setWords(text), () => !left && setFailed(true));
         },
         { rootMargin: '600px' }
      );
      near.observe(place.current!);
      return () => {
         left = true;
         near.disconnect();
      };
   }, [file.id]);
   if (failed) return <FileCard file={file} />;
   const kind = kindOf(file)!;
   const Icon = KIND_ICONS[kind];
   const lines = words?.replace(/\n$/, '').split('\n') ?? [];
   const small = 'size-7 [&_svg]:size-[14.5px]';
   return (
      <div ref={place} data-words-card={kind} className="w-[640px] max-w-full rounded-[14px] border border-border bg-card text-left text-[13px]">
         <div className="flex min-h-[46px] items-center gap-2.5 py-1.5 pr-1.5 pl-3">
            <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 leading-[17px]"><span className="block truncate font-medium">{file.filename}</span><small className="block truncate text-xs text-muted-foreground">{kind === 'file' ? say({ vi: 'Tệp', en: 'File' }) : say(KINDS[kind])} · {fileSize(file.size)}</small></span>
            <IconButton label={say({ vi: 'Sao chép', en: 'Copy' })} className={small} disabled={words === undefined} onClick={() => void navigator.clipboard.writeText(words!).catch(showProblem)}><Copy /></IconButton>
            {!mine && <Opens up={false} label={say({ vi: 'Đưa cho agent', en: 'Give to an agent' })} icon={<Bot />} className="w-[300px]">{(close) => <GiveTo message={message} close={close} />}</Opens>}
            <IconButton label={say({ vi: `Tải về ${file.filename}`, en: `Download ${file.filename}` })} className={small} onClick={() => saveFile(file.id)}><Download /></IconButton>
         </div>
         <pre tabIndex={0} aria-busy={words === undefined} className={cn('m-0 overflow-auto border-t border-border bg-background/45 last:rounded-b-[13px] px-3 py-2 leading-[18px] wrap-anywhere whitespace-pre-wrap select-text', kind === 'agent' ? 'font-sans text-[13px]' : 'font-mono text-xs', all ? 'max-h-[360px]' : 'max-h-36', words === undefined && 'h-36')}>
            <SharedText pieces={piecesSent((all ? lines : lines.slice(0, FEW_LINES)).join('\n'))} diff={kind === 'diff'} />
         </pre>
         {lines.length > FEW_LINES && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="h-7 w-full rounded-b-[13px] border-t border-border text-center text-xs text-muted-foreground hover:bg-foreground/5 hover:text-foreground">{all ? say({ vi: 'Thu gọn', en: 'Show less' }) : say({ vi: `Xem hết ${lines.length} dòng`, en: `Show all ${lines.length} lines` })}</button>}
      </div>
   );
}
// Asked for when it comes near the screen, and let go of with what shows it. VI: Chỉ xin khi nó tới gần màn hình, và bỏ đi cùng thứ đang hiện nó.
export function usePicture(id: string) {
   const place = useRef<HTMLButtonElement>(null);
   const [url, setUrl] = useState<string>();
   const [failed, setFailed] = useState(false);
   useEffect(() => {
      let made: string | undefined;
      let left = false;
      const near = new IntersectionObserver(
         ([one]) => {
            if (!one!.isIntersecting) return;
            near.disconnect();
            void readPicture(id).then((picture) => !left && setUrl((made = URL.createObjectURL(picture))), () => !left && setFailed(true));
         },
         { rootMargin: '600px' }
      );
      near.observe(place.current!);
      return () => {
         left = true;
         near.disconnect();
         if (made) URL.revokeObjectURL(made);
      };
   }, [id]);
   return { place, url, failed, fail: () => setFailed(true) };
}
// Its box has one shape, so nothing moves when it arrives. VI: Khung có một hình dạng, nên không gì xê dịch khi ảnh tới.
function Picture({ file, className }: { file: ChatFile; className: string }) {
   const say = useSay();
   const { place, url, failed, fail } = usePicture(file.id);
   const [large, setLarge] = useState(false);
   if (failed) return <FileCard file={file} />;
   return (
      <>
         <button ref={place} type="button" disabled={!url} onClick={() => setLarge(true)} title={file.filename} aria-label={say({ vi: `Xem ảnh ${file.filename}`, en: `View picture ${file.filename}` })} className={cn('block aspect-[264/150] max-w-full overflow-hidden rounded-[14px] border border-border bg-card', className)}>
            {url && <img src={url} alt="" onError={fail} className="size-full object-cover" />}
         </button>
         <Dialog open={large} width="max-w-[92vw]" onClose={() => setLarge(false)}>
            <img src={url} alt={file.filename} className="min-h-0 max-w-full rounded-lg object-contain" />
            <div className="flex items-center gap-2 text-[13px]">
               <span className="min-w-0 flex-1 truncate">{file.filename} <span className="text-muted-foreground">· {fileSize(file.size)}</span></span>
               <Button onClick={() => saveFile(file.id)}>{say({ vi: 'Tải về', en: 'Download' })}</Button>
               <Button onClick={() => setLarge(false)}>{say({ vi: 'Đóng', en: 'Close' })}</Button>
            </div>
         </Dialog>
      </>
   );
}
function TaskCard({ issue }: { issue: IssueCard }) {
   const { identifier, accessible, title, status, assignee, dueDate } = issue;
   const say = useSay();
   if (!accessible) return <span className={cn(CARD, 'min-h-[50px] w-[520px] gap-2.5 px-3 py-2')}><SquareKanban aria-hidden className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0"><span className="block font-mono text-[12.5px]">{identifier}</span><small className="block text-xs text-muted-foreground">{say({ vi: 'Bạn không có quyền xem task này', en: 'You cannot see this task' })}</small></span></span>;
   return (
      <button type="button" data-task-card={identifier} title={say({ vi: 'Mở task trên trình duyệt', en: 'Open the task in your browser' })} onClick={() => openTask(issue)} className={cn(CARD, 'min-h-[50px] w-[520px] gap-2.5 py-2 pr-3 pl-3 hover:border-ring')}>
         <i aria-hidden className="size-[9px] shrink-0 rounded-full" style={{ background: status?.color }} />
         <span className="min-w-0 flex-1">
            <span className="block truncate"><span className="text-muted-foreground">{identifier}</span> {title}</span>
            <small className="block truncate text-xs text-muted-foreground">{[status?.name, assignee?.name ?? say({ vi: 'Chưa giao', en: 'Unassigned' }), dueDate && say({ vi: `Hạn ${dayMonth(dueDate)}`, en: `Due ${dayMonth(dueDate)}` })].filter(Boolean).join(' · ')}</small>
         </span>
         <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
   );
}

export function Unsent({ message, me, names, first, end, top, online }: { message: Outgoing; me?: string; names: string; first: boolean; end: boolean; top: boolean; online: boolean }) {
   const say = useSay();
   const { clientKey, content, replyTo, files, error } = message;
   const parts = [
      ...(content || replyTo ? [
         <Say key="words" own first={first} end={end} content={content} quote={replyTo && <QuoteLine who={replyTo.author.id === me ? say({ vi: 'Bạn', en: 'You' }) : replyTo.author.name} brief={briefOf(quoteOf(replyTo), say)} />}>
            {content && <Words content={content} names={names} own />}
         </Say>,
      ] : []),
      ...files.map(({ id, filename, size }) => <span key={id} className={cn(CARD, CHIP)}><File aria-hidden className="size-4 shrink-0 text-muted-foreground" /><span className="truncate">{filename}</span><small className="text-muted-foreground">{fileSize(size)}</small></span>),
   ];
   return (
      <div data-unsent={error === undefined ? 'waiting' : 'refused'} className={cn(ROW, 'justify-end', above(first, top))}>
         <div className={cn(COLUMN, OWN)}>
            <div className={cn(COLUMN, 'max-w-full items-end', error === undefined && 'opacity-55')}><Parts own parts={parts} /></div>
            {error === undefined ? (
               <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground"><Clock aria-hidden className="size-[13px]" />{online ? say({ vi: 'Đang gửi…', en: 'Sending…' }) : say({ vi: 'Chờ gửi', en: 'Waiting to send' })}</span>
            ) : (
               <span role="alert" className="mt-0.5 flex flex-wrap items-center justify-end gap-1.5 text-xs text-removed">
                  <CircleAlert aria-hidden className="size-[13px]" />
                  <span title={error}>{say({ vi: 'Chưa gửi được.', en: 'Not sent.' })}</span>
                  <button type="button" className={SMALL} onClick={() => retryMessage(clientKey)}><RefreshCw aria-hidden />{say({ vi: 'Gửi lại', en: 'Retry' })}</button>
                  <button type="button" className={SMALL} onClick={() => dropMessage(clientKey)}>{say({ vi: 'Xoá', en: 'Delete' })}</button>
               </span>
            )}
         </div>
      </div>
   );
}
