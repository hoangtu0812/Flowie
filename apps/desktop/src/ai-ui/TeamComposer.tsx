// The message box of the team's room (DTD-2329), one for each task at work. A message goes to the PM; @ with a bot's name sends it to that
// bot. It is an ordinary message in the bot's own chat, so it approves nothing.
// VI: Ô nhập của phòng đội (DTD-2329), mỗi task đang làm một ô. Tin nhắn tới PM; gõ @ kèm tên một bot thì tới bot đó. Đó là tin nhắn thường trong
// VI: chat của chính bot, nên không duyệt được điều gì.
import { ArrowUp, AtSign, Paperclip } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { RunView } from '../ai/flow-runs';
import { KINDS } from '../ai/flow';
import { api } from './api';
import { AttachmentChip, useAttached } from './chat/Attachment';
import { giveTask } from './flows';
import { plain } from './palette-match';
import { showFailure, showProblem, useSay } from './store';
import { Bot } from './TeamBot';
import { inWords } from './pm-room';
import { addressed, teamName, teamOf } from './team-room';
import { cn } from './ui';

// Words not sent, by task, kept while the room is closed. VI: Chữ chưa gửi, theo task, được giữ khi phòng đang đóng.
const unsent = new Map<string, string>();
const TOOL = 'grid size-8 shrink-0 place-items-center rounded-[10px] text-muted-foreground hover:bg-foreground/7 hover:text-foreground [&_svg]:size-4';
const CARD = 'rounded-[18px] border border-border bg-card px-2.5 pt-2 pb-1.5 shadow-[0_1px_3px_rgb(0_0_0/0.06)] focus-within:border-ring/60 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ring)_12%,transparent)]';
const WORDS = 'block max-h-40 min-h-[38px] w-full resize-none border-0 bg-transparent px-1.5 py-1 text-[13px] leading-normal [field-sizing:content] outline-none placeholder:text-muted-foreground';
const SEND = 'ml-2.5 grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-45';

export function TeamComposer({ run, hidden, narrow }: { run: RunView; hidden: boolean; narrow: boolean }) {
   const say = useSay();
   const [text, setText] = useState(unsent.get(run.id) ?? '');
   const [caret, setCaret] = useState(0);
   const [pick, setPick] = useState(0);
   const [shut, setShut] = useState(false);
   const [busy, setBusy] = useState(false);
   const { attached, attach, setAttached } = useAttached(run.lead);
   const box = useRef<HTMLTextAreaElement>(null);
   const picker = useRef<HTMLInputElement>(null);
   const list = useId();
   useEffect(() => void (text ? unsent.set(run.id, text) : unsent.delete(run.id)), [text, run.id]);
   // A bot that has not begun has no chat yet: its words wait for its brief, so there is none to write to once the task has ended.
   // VI: Bot chưa bắt đầu thì chưa có chat: lời nhắn chờ đề bài của nó, nên khi task đã kết thúc thì không nhắn được nữa.
   const bots = teamOf(run.steps).flatMap((step) => {
      const chatId = step.kind === 'in' ? run.lead : step.chatId;
      return chatId || !run.endedAt ? [{ id: step.id, step, chatId, name: say(teamName(step)) }] : [];
   });
   const lead = bots.find(({ step }) => step.kind === 'in')!;
   const pm = inWords(teamName(lead.step));
   const { id, text: words } = addressed(text, bots);
   const to = bots.find((one) => one.id === id) ?? lead;
   const typed = shut ? undefined : /(?:^|\s)@([\p{L}\p{N} ]{0,24})$/u.exec(text.slice(0, caret))?.[1];
   const options = typed === undefined ? [] : bots.filter(({ name }) => plain(name).startsWith(plain(typed)));
   const at = Math.min(pick, options.length - 1);
   const of = run.task.identifier;
   // Before the next letter is typed, else that letter lands elsewhere. VI: Trước khi chữ kế tiếp được gõ, nếu không chữ đó rơi vào chỗ khác.
   const moved = useRef<number>(undefined);
   useLayoutEffect(() => {
      if (moved.current === undefined) return;
      box.current!.focus();
      box.current!.setSelectionRange(moved.current, moved.current);
      moved.current = undefined;
   });

   const put = (next: string, place: number) => {
      setText(next);
      setCaret(place);
      moved.current = place;
   };
   const choose = (name: string) => {
      const from = caret - typed!.length;
      put(`${text.slice(0, from)}${name} ${text.slice(caret)}`, from + name.length + 1);
      setShut(true);
   };
   const mention = () => {
      const start = `${text.slice(0, caret)}${caret && !/\s$/.test(text.slice(0, caret)) ? ' ' : ''}@`;
      setShut(false);
      put(start + text.slice(caret), start.length);
   };
   const send = async () => {
      if (busy || (!words && !attached.length)) return;
      if (!to.chatId && attached.length) return showFailure({ vi: `${to.name} chưa bắt đầu nên chưa nhận được file. Bỏ file ra rồi gửi, hoặc gửi file cho ${pm.vi}.`, en: `${to.name} has not begun, so it cannot take a file yet. Send the words without it, or send the file to ${pm.en}.` });
      setBusy(true);
      try {
         await (to.chatId ? api.chat.send(to.chatId, words, attached.map(({ file }) => file)) : api.flows.tell(run.id, to.id, words));
         // What was typed meanwhile stays. VI: Chữ gõ thêm trong lúc đó vẫn còn.
         setText((now) => (now === text ? '' : now));
         setAttached([]);
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
      }
   };
   return (
      <div data-team-composer={run.id} hidden={hidden} className={cn('relative mx-auto w-full max-w-[896px] shrink-0', narrow ? 'px-2.5 pt-2 pb-2.5' : 'px-6 pb-3')}>
         {!!options.length && (
            <div id={list} role="listbox" aria-label={say({ vi: 'Nhắn cho bot nào', en: 'Which bot' })} className={cn('glass absolute bottom-[calc(100%-4px)] z-[6] w-[270px] rounded-xl border border-border p-[5px]', narrow ? 'left-2.5' : 'left-6')}>
               {options.map((one, index) => (
                  <button key={one.id} id={`${list}-${one.id}`} type="button" role="option" tabIndex={-1} aria-selected={index === at} onMouseDown={(event) => (event.preventDefault(), choose(one.name))} className={cn('flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left', index === at ? 'bg-hot/14' : 'hover:bg-foreground/6')}>
                     <Bot steps={run.steps} id={one.id} className="size-[27px]" />
                     <span className="min-w-0 flex-1 truncate">{one.name}</span>
                     <small className="shrink-0 text-muted-foreground">{one.chatId ? say(KINDS[one.step.kind].name) : say({ vi: 'chưa bắt đầu', en: 'not begun' })}</small>
                  </button>
               ))}
            </div>
         )}
         <form
            onSubmit={(event) => (event.preventDefault(), void send())}
            className={CARD}
         >
            {!!attached.length && <div className="flex flex-wrap gap-1.5 pb-1">{attached.map(({ file, preview }) => <AttachmentChip key={file.path} file={file} preview={preview} onRemove={() => setAttached((before) => before.filter((one) => one.file !== file))} />)}</div>}
            <textarea
               ref={box}
               rows={1}
               value={text}
               data-team-input
               aria-label={say({ vi: 'Tin nhắn', en: 'Message' })}
               aria-controls={options.length ? list : undefined}
               aria-activedescendant={options.length ? `${list}-${options[at]!.id}` : undefined}
               placeholder={say({ vi: `Nhắn ${pm.vi}${of ? ` của ${of}` : ''}, @ để nhắn bot khác`, en: `Message ${pm.en}${of ? ` of ${of}` : ''}, @ for another bot` })}
               onChange={({ target }) => (setText(target.value), setCaret(target.selectionStart), setPick(0), setShut(false))}
               onSelect={({ currentTarget }) => setCaret(currentTarget.selectionStart)}
               onPaste={(event) => {
                  const files = [...event.clipboardData.files];
                  if (!files.length) return;
                  event.preventDefault();
                  void attach(files);
               }}
               onDragOver={(event) => event.dataTransfer.types.includes('Files') && event.preventDefault()}
               onDrop={(event) => {
                  const files = [...event.dataTransfer.files];
                  if (!files.length) return;
                  event.preventDefault();
                  void attach(files);
               }}
               onKeyDown={(event) => {
                  // Not while an input method is still composing a word. VI: Không khi bộ gõ còn đang ghép chữ.
                  if (event.nativeEvent.isComposing) return;
                  if (options.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
                     event.preventDefault();
                     return setPick((at + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
                  }
                  if (options.length && ['Enter', 'Tab'].includes(event.key)) {
                     event.preventDefault();
                     return choose(options[at]!.name);
                  }
                  if (options.length && event.key === 'Escape') {
                     event.preventDefault();
                     return setShut(true);
                  }
                  if (event.key === 'Enter' && !event.shiftKey) {
                     event.preventDefault();
                     void send();
                  }
               }}
               className={WORDS}
            />
            <div className="mt-1 flex items-center gap-0.5">
               <input ref={picker} type="file" multiple hidden onChange={({ target }) => (void attach([...(target.files ?? [])]), (target.value = ''))} />
               <button type="button" className={TOOL} aria-label={say({ vi: 'Đính kèm file hoặc ảnh', en: 'Attach files or pictures' })} title={say({ vi: 'Đính kèm file hoặc ảnh', en: 'Attach files or pictures' })} onClick={() => picker.current?.click()}><Paperclip /></button>
               <button type="button" className={TOOL} aria-label={say({ vi: 'Nhắn bot khác', en: 'Message another bot' })} title={say({ vi: 'Nhắn bot khác', en: 'Message another bot' })} onClick={mention}><AtSign /></button>
               <span data-to={to.id} className="ml-auto min-w-0 truncate text-xs text-muted-foreground">{say({ vi: 'Tới', en: 'To' })} <b className="font-medium text-foreground">{[to.name, of].filter(Boolean).join(' · ')}</b></span>
               <button type="submit" disabled={busy || (!words && !attached.length)} aria-label={say({ vi: 'Gửi', en: 'Send' })} className={SEND}><ArrowUp className="size-4" /></button>
            </div>
         </form>
      </div>
   );
}

// The box before the first task of a desk: there is no PM to write to yet, so the words go to "Give a task", where the person chooses the way,
// the place and the access. They stay here till a task was given with them.
// VI: Ô nhập trước task đầu tiên của một bàn: chưa có PM để nhắn, nên lời viết sang hộp Giao task, nơi người dùng chọn đường đi, chỗ làm và
// VI: quyền. Chúng ở lại đây cho tới khi đã giao được task.
export function FirstWords({ desk, narrow }: { desk: string; narrow: boolean }) {
   const say = useSay();
   const [text, setText] = useState(unsent.get(desk) ?? '');
   useEffect(() => void (text ? unsent.set(desk, text) : unsent.delete(desk)), [text, desk]);
   const words = text.replace(/\s+/g, ' ').trim();
   const send = () => words && giveTask({ place: desk, words, given: () => (unsent.delete(desk), setText('')) });
   return (
      <form data-first-words onSubmit={(event) => (event.preventDefault(), send())} className={cn('mx-auto w-full max-w-[896px] shrink-0', narrow ? 'px-2.5 pt-2 pb-2.5' : 'px-6 pb-3')}>
         <div className={CARD}>
            <textarea
               rows={1} maxLength={300} value={text} aria-label={say({ vi: 'Việc giao cho đội', en: 'What the team is to do' })} placeholder={say({ vi: 'Việc cần làm, hoặc mã task Flowie', en: 'What to do, or a Flowie task number' })}
               onChange={({ target }) => setText(target.value)}
               onKeyDown={(event) => event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && (event.preventDefault(), send())}
               className={WORDS}
            />
            <div className="mt-1 flex items-center">
               <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">{say({ vi: 'Mở hộp Giao task, chưa chạy gì', en: 'Opens “Give a task”; nothing starts yet' })}</span>
               <button type="submit" disabled={!words} aria-label={say({ vi: 'Giao việc này', en: 'Give this task' })} className={SEND}><ArrowUp className="size-4" /></button>
            </div>
         </div>
      </form>
   );
}
