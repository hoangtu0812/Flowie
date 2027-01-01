// Writing in Chat between people (DTD-2420): the box with the names it offers after "@", and under it the files, emoji and tasks that go into a message.
// VI: Viết trong Chat giữa người với người (DTD-2420): ô soạn cùng các tên nó gợi ý sau "@", và bên dưới là tệp, biểu tượng cảm xúc, task đưa vào tin.
import { ArrowUp, AtSign, File as FileMark, FileText, Image as ImageMark, LoaderCircle, Paperclip, Reply, Share2, Smile, SquareKanban, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { fileSize, plain, PICTURE, quoteOf, type Member } from '../ai/people-text';
import { attachFiles, BLANK, briefOf, detachFile, findTasks, sendMessage, setDraft, toMention, usePeople } from './people';
import { Face } from './PeopleFace';
import { ShareFrom } from './ShareDialog';
import { useSay } from './store';
import { cn, IconButton, MenuItem, menuKeys, MenuLabel, Popover } from './ui';

// Puts text where the caret is, as if it were typed, so undo takes it out again. VI: Đặt chữ vào chỗ con trỏ, như vừa gõ, nên hoàn tác thì bỏ ra được.
function type(box: HTMLTextAreaElement, text: string, from = box.selectionStart) {
   box.focus();
   box.setSelectionRange(from, box.selectionEnd);
   document.execCommand('insertText', false, text);
}
// With a space before it when it would touch a word. VI: Có dấu cách phía trước nếu nó dính vào chữ.
const typeWord = (box: HTMLTextAreaElement, text: string) => type(box, /(?:^|\s)$/.test(box.value.slice(0, box.selectionStart)) ? text : ` ${text}`);

// The box alone, for a new message and for one being changed. VI: Riêng ô soạn, cho tin mới và cho tin đang sửa.
export function WordsBox({ box, conversationId, label, placeholder = label, value, onChange, onPick, onEnter, onEscape, onFiles, autoFocus }: {
   box: RefObject<HTMLTextAreaElement | null>;
   conversationId: string;
   label: string;
   placeholder?: string;
   value: string;
   onChange: (text: string) => void;
   onPick: (person: string) => void;
   onEnter: () => void;
   // Says whether there was something to leave. VI: Cho biết có gì để thoát ra không.
   onEscape?: () => boolean;
   onFiles?: (files: File[]) => void;
   autoFocus?: boolean;
}) {
   const say = useSay();
   const [caret, setCaret] = useState(0);
   const [at, setAt] = useState(0);
   // The "@" whose list was sent away. VI: Dấu "@" mà danh sách của nó đã bị đóng.
   const [closed, setClosed] = useState<number>();
   const word = /(?:^|\s)@([^\s@]{0,30})$/.exec(value.slice(0, caret))?.[1];
   const start = word === undefined ? undefined : caret - word.length - 1;
   const offered = word === undefined || start === closed ? [] : toMention(conversationId).filter(({ name }) => plain(name).includes(plain(word)));
   const now = Math.min(at, offered.length - 1);
   const pick = ({ id, name }: Member) => {
      onPick(id);
      type(box.current!, `@${name} `, start);
   };
   return (
      <>
         <Popover open={!!offered.length} onClose={() => setClosed(start)} className="bottom-[calc(100%+6px)] left-0 max-h-64 w-[260px]">
            <div role="listbox" id={`names-${conversationId}`} aria-label={say({ vi: 'Nhắc ai', en: 'Mention' })}>
               {offered.map((one, index) => (
                  <button
                     key={one.id}
                     id={`name-${conversationId}-${index}`}
                     type="button"
                     role="option"
                     aria-selected={index === now}
                     tabIndex={-1}
                     ref={(row) => void (index === now && row?.scrollIntoView({ block: 'nearest' }))}
                     // The keys stay in the box. VI: Bàn phím vẫn ở trong ô soạn.
                     onMouseDown={(event) => event.preventDefault()}
                     onClick={() => pick(one)}
                     className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left text-[13px] hover:bg-foreground/8', index === now && 'bg-foreground/8')}
                  >
                     <Face name={one.name} size={24} online={one.isOnline} />
                     <span className="truncate">{one.name}</span>
                  </button>
               ))}
            </div>
         </Popover>
         <textarea
            ref={box}
            rows={1}
            autoFocus={autoFocus}
            value={value}
            maxLength={10_000}
            placeholder={placeholder}
            aria-label={label}
            aria-controls={offered.length ? `names-${conversationId}` : undefined}
            aria-activedescendant={offered.length ? `name-${conversationId}-${now}` : undefined}
            onChange={({ target }) => {
               setCaret(target.selectionStart);
               setAt(0);
               if (closed !== undefined && target.value[closed] !== '@') setClosed(undefined);
               onChange(target.value);
            }}
            onSelect={({ currentTarget }) => setCaret(currentTarget.selectionStart)}
            onPaste={(event) => {
               // A copied table comes as words and as a picture of them: the words are meant. VI: Bảng được chép tới dưới dạng chữ và cả ảnh của nó: người dùng muốn phần chữ.
               const files = [...event.clipboardData.files];
               if (!onFiles || !files.length || event.clipboardData.types.includes('text/plain')) return;
               event.preventDefault();
               onFiles(files);
            }}
            onKeyDown={(event) => {
               if (event.nativeEvent.isComposing) return;
               const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
               if (offered.length && step) setAt((now + step + offered.length) % offered.length);
               else if (offered.length && (event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) pick(offered[now]!);
               else if (event.key === 'Enter' && !event.shiftKey) onEnter();
               else if (event.key === 'Escape' && onEscape?.()) event.stopPropagation();
               else return;
               event.preventDefault();
            }}
            className="block max-h-40 min-h-6 w-full resize-none border-0 bg-transparent text-[14px] leading-6 @min-[1000px]/tile:text-[15px] [field-sizing:content] outline-none placeholder:text-muted-foreground"
         />
      </>
   );
}

export const BOX = 'relative rounded-xl border bg-card/70 px-3 pt-2.5 pb-2 focus-within:border-ring';
// How wide the messages, the box and what is said above it may be (DTD-2437). VI: Bề rộng tối đa của tin, ô soạn và dòng ngay trên nó (DTD-2437).
export const WIDTH = 'max-w-[820px] @min-[1000px]/tile:max-w-[1120px]';

export function Composer({ id, to, over, onSend }: { id: string; to: string; over: boolean; onSend: () => void }) {
   const say = useSay();
   const { text, picked, replyTo, files } = usePeople(({ drafts }) => drafts[id]) ?? BLANK;
   const me = usePeople(({ state }) => state.me?.id);
   const box = useRef<HTMLTextAreaElement>(null);
   const chooser = useRef<HTMLInputElement>(null);
   const ready = files.every(({ done }) => done) && !!(text.trim() || files.length);
   useEffect(() => {
      if (replyTo) box.current?.focus();
   }, [replyTo]);
   const send = () => {
      if (!ready) return;
      onSend();
      sendMessage(id);
      box.current?.focus();
   };
   const choose = (accept: string) => {
      chooser.current!.accept = accept;
      chooser.current!.click();
   };
   const label = say({ vi: `Nhắn tới ${to}`, en: `Message ${to}` });
   return (
      <div data-people-box className={cn('composer mx-auto mb-3.5 w-[calc(100%-48px)] shrink-0 @max-[470px]/tile:mb-2.5 @max-[470px]/tile:w-[calc(100%-20px)]', WIDTH, BOX, over ? 'border-dashed border-ring' : 'border-border')}>
         {replyTo && (
            <div className="mb-2 flex items-center gap-2 rounded-lg bg-hot/10 py-1 pr-1 pl-2.5 text-[12.5px]">
               <Reply aria-hidden className="size-3.5 shrink-0 text-hot" />
               <span className="min-w-0 flex-1 truncate">
                  {say({ vi: 'Trả lời', en: 'Replying to' })} <b className="font-medium">{replyTo.author.id === me ? say({ vi: 'chính bạn', en: 'yourself' }) : replyTo.author.name}</b>: <span className="text-muted-foreground">{briefOf(quoteOf(replyTo), say)}</span>
               </span>
               <IconButton label={say({ vi: 'Bỏ trả lời', en: 'Cancel reply' })} className="size-6 [&_svg]:size-3.5" onClick={() => setDraft(id, { replyTo: undefined })}><X /></IconButton>
            </div>
         )}
         {!!files.length && (
            <ul aria-label={say({ vi: 'Tệp đi cùng tin', en: 'Files of this message' })} className="m-0 mb-2 flex max-h-32 list-none flex-wrap gap-1.5 overflow-y-auto p-0 [scrollbar-width:thin]">
               {files.map(({ key, file, done }) => (
                  <li key={key} data-people-file={done ? 'ready' : 'uploading'} className="flex h-[38px] max-w-[270px] items-center gap-2 rounded-[10px] border border-border pr-1 pl-1.5 text-[13px] leading-4">
                     {!done ? <LoaderCircle aria-hidden className="mx-1 size-4 shrink-0 text-muted-foreground motion-safe:animate-[spin_1s_steps(8)_infinite]" /> : PICTURE.test(file.type) ? <Thumb file={file} /> : <FileText aria-hidden className="mx-1 size-4 shrink-0 text-muted-foreground" />}
                     <span className="min-w-0"><span className="block truncate">{file.name}</span><small className="block text-[11.5px] text-muted-foreground">{done ? fileSize(file.size) : say({ vi: 'Đang tải lên…', en: 'Uploading…' })}</small></span>
                     <IconButton label={say({ vi: `Bỏ ${file.name}`, en: `Remove ${file.name}` })} className="size-6 [&_svg]:size-3.5" onClick={() => detachFile(id, key)}><X /></IconButton>
                  </li>
               ))}
            </ul>
         )}
         <WordsBox
            box={box}
            conversationId={id}
            label={label}
            placeholder={over ? say({ vi: 'Thả tệp vào đây', en: 'Drop files here' }) : label}
            value={text}
            onChange={(words) => setDraft(id, { text: words })}
            onPick={(person) => setDraft(id, { picked: [...picked, person] })}
            onEnter={send}
            onEscape={() => !!replyTo && (setDraft(id, { replyTo: undefined }), true)}
            onFiles={(chosen) => attachFiles(id, chosen)}
         />
         <input ref={chooser} type="file" multiple hidden data-people-chooser onChange={({ target }) => (attachFiles(id, [...(target.files ?? [])]), (target.value = ''))} />
         <div className="-ml-1 flex items-center gap-0.5 pt-1.5">
            <Opens label={say({ vi: 'Đính kèm tệp hoặc ảnh', en: 'Attach files or pictures' })} icon={<Paperclip />}>
               {(close) => (
                  <Menu close={close}>
                     <MenuItem role="menuitem" onClick={() => choose('image/png,image/jpeg,image/gif,image/webp,image/avif')}><ImageMark />{say({ vi: 'Ảnh…', en: 'Picture…' })}</MenuItem>
                     <MenuItem role="menuitem" onClick={() => choose('')}><FileMark />{say({ vi: 'Tệp trên máy…', en: 'File on this computer…' })}</MenuItem>
                     <MenuLabel>{say({ vi: 'Hoặc kéo thả, dán ảnh. Tối đa 10 tệp, mỗi tệp 10 MB.', en: 'Or drop files, or paste a picture. Up to 10 files of 10 MB.' })}</MenuLabel>
                  </Menu>
               )}
            </Opens>
            <Opens label={say({ vi: 'Biểu tượng cảm xúc', en: 'Emoji' })} icon={<Smile />} className="w-[292px]">
               {(close) => <Emojis all={EMOJI} label={(one) => one} onPick={(one) => (close(), type(box.current!, one))} />}
            </Opens>
            <IconButton label={say({ vi: 'Nhắc ai đó', en: 'Mention someone' })} className={TOOL} onClick={() => typeWord(box.current!, '@')}><AtSign /></IconButton>
            <Opens label={say({ vi: 'Gắn task', en: 'Link a task' })} icon={<SquareKanban />} className="w-[320px]">
               {(close) => <TaskFinder from={id} onPick={(identifier) => (close(), typeWord(box.current!, `${identifier} `))} />}
            </Opens>
            <Opens label={say({ vi: 'Gửi từ máy này', en: 'Send from this computer' })} icon={<Share2 />} className="w-[300px]">
               {(close) => <ShareFrom to={id} close={close} />}
            </Opens>
            <span className="flex-1" />
            <button type="button" disabled={!ready} title={say({ vi: 'Gửi (Enter)', en: 'Send (Enter)' })} aria-label={say({ vi: 'Gửi', en: 'Send' })} onClick={send} className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity active:scale-[0.97] disabled:opacity-40 [&_svg]:size-4">
               <ArrowUp aria-hidden />
            </button>
         </div>
      </div>
   );
}
const TOOL = 'size-[26px] [&_svg]:size-[14.5px]';

// A button and what it opens above itself. VI: Một nút và thứ nó mở ra phía trên.
export function Opens({ label, icon, className, up = true, onOpen, children }: { label: string; icon: ReactNode; className?: string; up?: boolean; onOpen?: (open: boolean) => void; children: (close: () => void) => ReactNode }) {
   const [open, setOpen] = useState(false);
   const anchor = useRef<HTMLSpanElement>(null);
   const turn = (next: boolean) => {
      setOpen(next);
      onOpen?.(next);
   };
   return (
      <span ref={anchor} className="relative flex">
         <IconButton label={label} expanded={open} active={open} className={TOOL} onClick={() => turn(!open)}>{icon}</IconButton>
         <Popover open={open} anchor={anchor} onClose={() => turn(false)} className={cn(up ? 'bottom-[calc(100%+6px)] left-0' : 'top-[calc(100%+4px)] right-0', className)}>{children(() => turn(false))}</Popover>
      </span>
   );
}
// `data-stays` around an item: pressing it leads on instead of closing. VI: `data-stays` bọc một mục: bấm nó thì đi tiếp chứ không đóng.
export function Menu({ close, children }: { close: () => void; children: ReactNode }) {
   const list = useRef<HTMLDivElement>(null);
   useEffect(() => list.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true }), []);
   return <div ref={list} role="menu" onKeyDown={menuKeys(list)} onClick={(event) => (event.target as Element).closest('[role=menuitem]') && !(event.target as Element).closest('[data-stays]') && close()}>{children}</div>;
}

const EMOJI = '😀 😄 😂 🙂 😉 😍 😘 😎 🤔 😅 😢 😭 😡 😱 🥳 😴 👍 👎 👌 👏 🙌 🙏 💪 🤝 👋 ✌️ 👀 🫡 ❤️ 🧡 💚 💙 🎉 🔥 ⭐ ✅ ❌ ⚠️ ❓ ❗ 💡 📌 📎 📅 ⏰ ☕ 🍻 🎂 🚀'.split(' ');
export const Emojis = ({ all, label, onPick }: { all: string[]; label: (emoji: string) => string; onPick: (emoji: string) => void }) => (
   <div className="grid grid-cols-8 gap-0.5 p-1">
      {all.map((one) => <button key={one} type="button" aria-label={label(one)} onClick={() => onPick(one)} className="h-[30px] rounded-[7px] text-center text-[17px] hover:bg-foreground/8">{one}</button>)}
   </div>
);

function Thumb({ file }: { file: File }) {
   const [url, setUrl] = useState<string>();
   useEffect(() => {
      const made = URL.createObjectURL(file);
      setUrl(made);
      return () => URL.revokeObjectURL(made);
   }, [file]);
   return <img src={url} alt="" className="h-7 w-[42px] shrink-0 rounded-[5px] object-cover" />;
}

// The code goes into the message, and the server turns it into a card. VI: Mã task vào tin nhắn, và máy chủ đổi nó thành thẻ.
function TaskFinder({ from, onPick }: { from: string; onPick: (identifier: string) => void }) {
   const say = useSay();
   const [words, setWords] = useState('');
   const [found, setFound] = useState<{ words: string; tasks?: Awaited<ReturnType<typeof findTasks>> }>();
   const wanted = words.trim();
   useEffect(() => {
      if (!wanted) return;
      let current = true;
      const timer = setTimeout(() => void findTasks(wanted, from).then((tasks) => current && setFound({ words: wanted, tasks }), () => current && setFound({ words: wanted })), 200);
      return () => {
         current = false;
         clearTimeout(timer);
      };
   }, [wanted]);
   const now = found?.words === wanted ? found : undefined;
   const label = say({ vi: 'Tìm task theo mã hoặc tiêu đề', en: 'Search tasks by code or title' });
   return (
      <div className="p-1">
         <input
            autoFocus
            value={words}
            onChange={({ target }) => setWords(target.value)}
            onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && now?.tasks?.[0] && (event.preventDefault(), onPick(now.tasks[0].identifier))}
            placeholder={label}
            aria-label={label}
            className="h-8 w-full rounded-lg border border-border bg-transparent px-2.5 text-[13px] outline-none focus:border-ring"
         />
         {wanted && now?.tasks?.map(({ id, identifier, title }) => (
            <button key={id} type="button" onClick={() => onPick(identifier)} className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-foreground/8">
               <span className="shrink-0 font-mono text-xs text-muted-foreground">{identifier}</span><span className="truncate">{title}</span>
            </button>
         ))}
         {wanted && !now?.tasks?.length && <p role="status" className="m-0 px-2 pt-2 pb-1 text-xs text-muted-foreground">{!now ? say({ vi: 'Đang tìm…', en: 'Searching…' }) : now.tasks ? say({ vi: 'Không tìm thấy.', en: 'Nothing found.' }) : say({ vi: 'Không tìm được. Thử lại sau.', en: 'The search failed. Try again later.' })}</p>}
      </div>
   );
}
