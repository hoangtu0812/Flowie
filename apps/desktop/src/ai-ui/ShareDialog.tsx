// Sending something of this computer to a colleague (DTD-2422), after the approved mockup (DTD-2418): the review, with exactly what goes out and
// every place that looks secret hidden until the person opens it; the menu it starts from in Chat; and the word that it went.
// VI: Gửi thứ gì đó của máy này cho đồng nghiệp (DTD-2422), theo bản mẫu đã duyệt (DTD-2418): bước xem lại, với đúng những gì sẽ gửi và mọi chỗ giống
// VI: bí mật được che cho tới khi người dùng mở; menu bắt đầu từ Chat; và lời báo là đã gửi.
import { Bot, Check, ChevronLeft, Eye, EyeOff, FileDiff, FileText, Pencil, ShieldCheck, SquareTerminal, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { othersIn, plain, titleOf } from '../ai/people-text';
import { fileNameOf, HIDDEN, HIDDEN_MARK, homeless, piecesOf, secretsIn, type Piece } from '../ai/secrets';
import { api } from './api';
import { choose, openPeople, sendShared, usePeople } from './people';
import { ConversationFace } from './PeopleFace';
import { FIELD } from './PeopleDetails';
import { useWrong } from './PeopleMessage';
import { chatsToShare, inProject, KINDS, placeName, shareChat, shareDiff, shareFile, shareOutput, terminalsToShare, useCanShare, useShare, type Share, type ShareKind } from './share';
import { frontTab, inSight, placeOf, useApp, useSay, workOf } from './store';
import { TabIcon, tabTitle } from './Tile';
import { Button, cn, Dialog, IconButton, Leave, MenuItem, MenuLabel } from './ui';

export const KIND_ICONS: Record<ShareKind, LucideIcon> = { agent: Bot, diff: FileDiff, file: FileText, terminal: SquareTerminal };
// More than this nobody reads through; a file goes as an attachment instead. VI: Nhiều hơn mức này thì không ai đọc lại hết; tệp thì gửi bằng nút đính kèm.
const MOST = 200_000;
const SMALL = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-foreground/7 px-2 text-xs font-medium hover:bg-foreground/12 [&_svg]:size-3';

// What is hidden and what is opened stand out; the lines of a diff have its colours. VI: Chỗ được che và chỗ được mở đều nổi lên; các dòng của diff có màu của nó.
export function SharedText({ pieces, diff }: { pieces: Piece[]; diff: boolean }) {
   const draw = ({ text, secret }: Piece, key: number) =>
      secret ? <span key={key} data-secret={secret} className={cn('rounded-[4px]', secret === 'open' ? 'bg-destructive/18 px-0.5 text-destructive' : 'bg-agent-question/18 px-1 text-[color-mix(in_srgb,var(--agent-question)_70%,var(--foreground))]')}>{text}</span> : <Fragment key={key}>{text}</Fragment>;
   if (!diff) return pieces.map(draw);
   const lines: Piece[][] = [[]];
   for (const piece of pieces)
      piece.text.split('\n').forEach((text, at) => {
         if (at) lines.push([]);
         lines.at(-1)!.push({ ...piece, text });
      });
   return lines.map((line, at) => {
      const start = line[0]?.text ?? '';
      const colour = /^(?:\+\+\+|---|diff |index )/.test(start) ? 'text-muted-foreground' : start[0] === '+' ? 'text-added' : start[0] === '-' ? 'text-removed' : start.startsWith('@@') ? 'text-hot' : undefined;
      return <Fragment key={at}>{at > 0 && '\n'}<span className={colour}>{line.map(draw)}</span></Fragment>;
   });
}
export const piecesSent = (text: string): Piece[] => text.split(HIDDEN_MARK).map((one, at) => (at % 2 ? { text: one, secret: 'hidden' } : { text: one }));

export function ShareDialog() {
   const now = useShare((state) => state.now);
   const open = useCanShare();
   const close = () => useShare.setState({ now: undefined });
   return (
      <>
         <Dialog open={!!now && open} width="w-[720px] max-w-[94vw]" onClose={close}>{now && <Review key={now.kind + now.name} share={now} onClose={close} />}</Dialog>
         <Sent />
      </>
   );
}

function Review({ share, onClose }: { share: Share; onClose: () => void }) {
   const say = useSay();
   const { kind, name, ending, head, parts, home } = share;
   const me = usePeople(({ state }) => state.me?.id);
   const all = usePeople(({ conversations }) => conversations);
   const reachable = useMemo(() => (all ?? []).filter((one) => one.kind === 'group' || othersIn(one, me)[0]?.active !== false), [all, me]);
   const [to, setTo] = useState(() => {
      const { view } = useApp.getState();
      const front = frontTab();
      return share.to ?? (view === 'people' ? usePeople.getState().chosen : front?.contentType === 'people' ? front.path : undefined) ?? reachable[0]?.id;
   });
   const [words, setWords] = useState('');
   const [pick, setPick] = useState(share.pick);
   const [read, setRead] = useState<Record<string, string>>({});
   // What the person wrote over it; the parts can no longer be chosen then. VI: Chữ người dùng đã sửa; khi đó không chọn phần được nữa.
   const [written, setWritten] = useState<string>();
   const [editing, setEditing] = useState(false);
   const [opened, setOpened] = useState<string[]>([]);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useWrong();
   const there = useRef(true);
   useEffect(() => {
      there.current = true;
      return () => void (there.current = false);
   }, []);

   const missing = pick.filter((key) => read[key] === undefined);
   useEffect(() => {
      for (const key of missing)
         void Promise.resolve(parts.find((part) => part.key === key)!.read()).then(
            (text) => setRead((before) => ({ ...before, [key]: text })),
            (cause) => {
               setPick((before) => before.filter((one) => one !== key));
               setWrong(cause);
            }
         );
   }, [missing.join('\n')]);
   const chosen = parts.filter(({ key }) => pick.includes(key));
   const ready = written !== undefined || (!!chosen.length && !missing.length);
   const text = useMemo(() => homeless(written ?? (ready ? [head, chosen.map(({ key }) => read[key]).join(kind === 'agent' ? '\n\n' : '\n')].filter(Boolean).join('\n\n') : ''), home), [written, ready, pick, read]);
   const long = text.length > MOST;
   const secrets = useMemo(() => (long ? [] : secretsIn(text)), [text]);
   const pieces = useMemo(() => (long ? [{ text: text.slice(0, MOST) }] : piecesOf(text, opened, say(HIDDEN))), [text, opened]);
   const bare = secrets.filter(({ value }) => opened.includes(value)).length;
   const single = chosen.length === 1 ? chosen[0]!.file : undefined;
   // The name goes out too, so nothing is opened in it. VI: Tên tệp cũng được gửi đi, nên không mở chỗ nào trong đó.
   const file = fileNameOf(piecesOf(homeless(single ?? name, home), [], 'x').map((one) => one.text).join(''), ending);

   const target = reachable.find(({ id }) => id === to);
   const found = reachable.filter((one) => plain(titleOf(one, me)).includes(plain(words.trim()))).slice(0, words.trim() ? 8 : 4);
   const shown = target && !found.includes(target) ? [target, ...found.slice(0, 7)] : found;
   const send = async () => {
      setBusy(true);
      setWrong(undefined);
      try {
         if (await sendShared(target!.id, { name: file, text: pieces.map((one) => one.text).join(''), note }, () => there.current)) {
            useShare.setState({ sent: target!.id });
            onClose();
         }
      } catch (cause) {
         setWrong(cause);
         setBusy(false);
      }
   };
   const Icon = KIND_ICONS[kind];
   const label = 'm-0 text-[12.5px] leading-[18px]';
   return (
      <div data-share={kind} className="flex min-h-0 flex-col gap-3.5 text-[13px]">
         <div className="flex items-center gap-2.5">
            <h2 className="m-0 min-w-0 flex-1 text-[17px] font-semibold">{say({ vi: 'Gửi cho đồng nghiệp', en: 'Send to a colleague' })}</h2>
            <span className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground [&_svg]:size-3.5"><Icon aria-hidden />{say(KINDS[kind])}</span>
         </div>
         <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">{say({ vi: 'Tới', en: 'To' })}</span>
            {shown.map((one) => (
               <button key={one.id} type="button" data-to={one.id} aria-pressed={one.id === to} autoFocus={one.id === to} onClick={() => setTo(one.id)} className={cn('flex h-8 max-w-56 items-center gap-1.5 rounded-full border py-0.5 pr-3 pl-1.5', one.id === to ? 'border-hot/60 bg-hot/16' : 'border-border hover:bg-foreground/5')}>
                  <ConversationFace conversation={one} me={me} size={20} dot={false} /><span className="truncate">{titleOf(one, me)}</span>
               </button>
            ))}
            {reachable.length > 4 && <input value={words} onChange={({ target }) => setWords(target.value)} placeholder={say({ vi: 'Tìm người hoặc nhóm', en: 'Search people or groups' })} aria-label={say({ vi: 'Tìm người hoặc nhóm', en: 'Search people or groups' })} className={cn(FIELD, 'w-44!')} />}
            {!reachable.length && <span role="status">{all ? say({ vi: 'Chưa có cuộc trò chuyện nào. Tạo một cuộc trong Chat trước.', en: 'There is no chat yet. Start one in Chat first.' }) : say({ vi: 'Đang tải…', en: 'Loading…' })}</span>}
         </div>
         {(kind === 'agent' || parts.length > 1) && (
            <div role="group" aria-label={say({ vi: 'Chọn phần sẽ gửi', en: 'What to send' })} ref={(box) => void box?.querySelector('[aria-checked=true]')?.scrollIntoView({ block: 'nearest' })} className="max-h-[148px] shrink-0 overflow-auto rounded-[10px] border border-border p-1 [scrollbar-width:thin]">
               {parts.map((part) => {
                  const on = pick.includes(part.key);
                  return (
                     <button key={part.key} type="button" role="checkbox" aria-checked={on} disabled={written !== undefined} onClick={() => setPick(on ? pick.filter((key) => key !== part.key) : [...pick, part.key])} className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-foreground/5 disabled:opacity-50 [content-visibility:auto] [contain-intrinsic-size:auto_28px]">
                        <span aria-hidden className={cn('grid size-4 shrink-0 place-items-center rounded-[5px] border-[1.5px]', on ? 'border-hot bg-hot text-background' : 'border-muted-foreground')}>{on && <Check className="size-3" />}</span>
                        <span className="min-w-0 flex-1 truncate">{part.who && <b className="mr-1.5 font-medium">{part.who}</b>}<span className={cn(part.mono && 'font-mono text-xs')}>{part.label.slice(0, 200)}</span></span>
                        {part.note && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{part.note}</span>}
                     </button>
                  );
               })}
            </div>
         )}
         <div className="shrink-0 overflow-hidden rounded-[10px] border border-border">
            <div className="flex min-h-9 items-center gap-2 border-b border-border pr-1.5 pl-3 text-[12.5px]">
               <span className="min-w-0 flex-1 truncate"><b className="font-medium">{say({ vi: 'Đúng những gì sẽ gửi', en: 'Exactly what will be sent' })}</b> <span className="text-muted-foreground">· <span data-share-name>{file}</span> · {text ? text.split('\n').length : 0} {say({ vi: 'dòng', en: 'lines' })}</span></span>
               <button type="button" disabled={!ready} className={SMALL} onClick={() => (editing || setWritten(text), setEditing(!editing))}>{editing ? <Eye aria-hidden /> : <Pencil aria-hidden />}{editing ? say({ vi: 'Xem lại', en: 'Preview' }) : say({ vi: 'Sửa', en: 'Edit' })}</button>
            </div>
            {editing ? (
               <textarea autoFocus value={written} onChange={({ target }) => setWritten(target.value)} aria-label={say({ vi: 'Nội dung sẽ gửi', en: 'What will be sent' })} className="block h-[min(230px,30vh)] w-full resize-y border-0 bg-background/60 px-3 py-2.5 font-mono text-xs leading-[18px] outline-none" />
            ) : (
               <pre tabIndex={0} data-share-text className="m-0 max-h-[min(230px,30vh)] overflow-auto bg-background/60 px-3 py-2.5 font-mono text-xs leading-[18px] wrap-anywhere whitespace-pre-wrap select-text">
                  {ready ? <SharedText pieces={pieces} diff={kind === 'diff'} /> : <span className="text-muted-foreground">{missing.length ? say({ vi: 'Đang đọc…', en: 'Reading…' }) : say({ vi: 'Chưa chọn gì để gửi.', en: 'Nothing is chosen.' })}</span>}
               </pre>
            )}
         </div>
         {long ? (
            <Verdict tone="bad" icon={<TriangleAlert aria-hidden />}><p className={label}>{say({ vi: 'Nội dung quá dài để xem lại. Hãy bớt phần đã chọn, hoặc đính kèm tệp trong Chat.', en: 'This is too long to review. Choose less, or attach the file in Chat.' })}</p></Verdict>
         ) : secrets.length ? (
            <Verdict tone={bare ? 'bad' : 'hidden'} icon={bare ? <TriangleAlert aria-hidden /> : <EyeOff aria-hidden />}>
               <p className={label}>
                  <b className="font-semibold">
                     {bare ? say({ vi: `${bare} chỗ giống bí mật sẽ được gửi nguyên văn.`, en: bare > 1 ? `${bare} places that look secret will be sent as they are.` : '1 place that looks secret will be sent as it is.' })
                        : say({ vi: `Đã che ${secrets.length} chỗ giống bí mật.`, en: secrets.length > 1 ? `${secrets.length} places that look secret are hidden.` : '1 place that looks secret is hidden.' })}
                  </b>{' '}
                  {say({ vi: 'App không nhận ra được mọi bí mật, bạn vẫn cần đọc lại.', en: 'The app cannot recognise every secret, so please read it yourself.' })}
               </p>
               <ul className="m-0 mt-1 max-h-24 list-none overflow-auto p-0">
                  {secrets.map(({ value, why }) => {
                     const on = opened.includes(value);
                     return (
                        <li key={value} className="flex min-h-7 items-center gap-2">
                           <span className="min-w-0 flex-1 truncate">{say(why)} <code className="font-mono text-xs text-muted-foreground">{value.slice(0, value.length > 8 ? 4 : 1)}…</code></span>
                           <button type="button" aria-pressed={on} className={SMALL} onClick={() => setOpened(on ? opened.filter((one) => one !== value) : [...opened, value])}>{on ? say({ vi: 'Che lại', en: 'Hide it' }) : say({ vi: 'Gửi nguyên văn', en: 'Send as it is' })}</button>
                        </li>
                     );
                  })}
               </ul>
            </Verdict>
         ) : (
            <Verdict tone="ok" icon={<ShieldCheck aria-hidden />}><p className={label}>{say({ vi: 'Không thấy chỗ nào giống mật khẩu hay mã truy cập. App không nhận ra được mọi bí mật, bạn vẫn cần đọc lại.', en: 'Nothing looks like a password or token. The app cannot recognise every secret, so please read it yourself.' })}</p></Verdict>
         )}
         <input value={note} maxLength={2000} onChange={({ target }) => setNote(target.value)} placeholder={say({ vi: 'Lời nhắn kèm theo (không bắt buộc)', en: 'A message with it (optional)' })} aria-label={say({ vi: 'Lời nhắn kèm theo', en: 'A message with it' })} className={cn(FIELD, 'shrink-0')} />
         {wrong && <p role="alert" className="m-0 text-removed">{wrong}</p>}
         <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="min-w-[180px] flex-1 text-[12.5px] leading-[17px] text-muted-foreground">
               {target && (target.kind === 'group'
                  ? say({ vi: `${target.memberCount - 1} người trong nhóm và ai vào nhóm sau này đều đọc được.`, en: `${target.memberCount - 1} ${target.memberCount === 2 ? 'person' : 'people'} in the group, and anybody who joins later, can read it.` })
                  : say({ vi: `${titleOf(target, me)} đọc được. Xoá tin sau đó không lấy lại được thứ đã đọc.`, en: `${titleOf(target, me)} can read it. Deleting it later does not take back what was read.` }))}
            </span>
            <Button onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary={!bare} className={bare ? 'text-destructive' : undefined} disabled={busy || long || !ready || !target || !text.trim()} onClick={() => void send()}>{busy ? say({ vi: 'Đang gửi…', en: 'Sending…' }) : bare ? say({ vi: 'Vẫn gửi', en: 'Send anyway' }) : say({ vi: 'Gửi', en: 'Send' })}</Button>
         </div>
      </div>
   );
}
const TONES = {
   ok: 'border-border bg-foreground/5 [&>svg]:text-muted-foreground',
   hidden: 'border-agent-question/30 bg-agent-question/9 [&>svg]:text-agent-question',
   bad: 'border-destructive/34 bg-destructive/9 [&>svg]:text-destructive',
};
const Verdict = ({ tone, icon, children }: { tone: keyof typeof TONES; icon: ReactNode; children: ReactNode }) => (
   <div role="status" data-share-check={tone} className={cn('flex shrink-0 gap-2.5 rounded-[10px] border px-3 py-2 [&>svg]:mt-px [&>svg]:size-4 [&>svg]:shrink-0', TONES[tone])}>{icon}<div className="min-w-0 flex-1">{children}</div></div>
);

// Said where the conversation is out of sight. VI: Báo ở nơi không thấy cuộc trò chuyện đó.
function Sent() {
   const say = useSay();
   const id = useShare((state) => state.sent);
   const conversation = usePeople(({ conversations }) => conversations?.find((one) => one.id === id));
   const me = usePeople(({ state }) => state.me?.id);
   const close = () => useShare.setState({ sent: undefined });
   const seen = useApp((state) => (state.view === 'people' ? usePeople.getState().chosen === id : Object.values(state.tabsByWorktree).flat().some((tab) => tab.contentType === 'people' && tab.path === id && inSight(state, tab.id))));
   useEffect(() => {
      if (!id) return;
      const timer = setTimeout(close, seen ? 0 : 8000);
      return () => clearTimeout(timer);
   }, [id, seen]);
   if (!conversation || seen) return null;
   return createPortal(
      <div role="status" data-share-sent className="pop-in glass fixed right-4 bottom-12 z-50 flex max-w-[420px] items-center gap-2 rounded-xl border border-border py-1.5 pr-1.5 pl-3 text-[13px]">
         <span className="min-w-0 flex-1">{say({ vi: `Đã gửi tới ${titleOf(conversation, me)}.`, en: `Sent to ${titleOf(conversation, me)}.` })}</span>
         <Button className="h-7 px-2" onClick={() => (close(), openPeople(), choose(conversation.id))}>{say({ vi: 'Mở chat', en: 'Open chat' })}</Button>
         <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={close}><X /></IconButton>
         <Leave to={8} />
      </div>,
      document.body
   );
}

// The menu in Chat's box: what kind, then which one when there are several. VI: Menu ở ô soạn của Chat: loại nào, rồi cái nào khi có nhiều.
export function ShareFrom({ to, close }: { to: string; close: () => void }) {
   const say = useSay();
   const [step, setStep] = useState<ShareKind>();
   const worktreeId = useApp((state) => { const tab = frontTab(state); return tab && inProject(tab.worktreeId) ? workOf(state) : placeOf(state); });
   const [files, setFiles] = useState<string[]>();
   const [words, setWords] = useState('');
   const list = useRef<HTMLDivElement>(null);
   const [chats, terminals] = useMemo(() => [chatsToShare(), terminalsToShare()], []);
   useEffect(() => {
      if (step === 'file') void api.files.list(worktreeId).then(setFiles, () => setFiles([]));
      else list.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
   }, [step]);
   const project = inProject(worktreeId);
   const place = project ? placeName(worktreeId) : say({ vi: 'Mở một dự án trước', en: 'Open a project first' });
   const go = (run: () => unknown) => () => (close(), void run());
   const item = (kind: ShareKind, name: string, what: string, usable: boolean, run: () => void) => {
      const Icon = KIND_ICONS[kind];
      return <MenuItem disabled={!usable} onClick={run}><Icon className="shrink-0" /><span className="min-w-0 flex-1"><span className="block truncate">{name}</span><small className="block truncate text-xs text-muted-foreground">{what}</small></span></MenuItem>;
   };
   if (!step)
      return (
         <div ref={list} data-share-from>
            <MenuLabel>{say({ vi: 'Gửi từ máy này', en: 'Send from this computer' })}</MenuLabel>
            {item('agent', say({ vi: 'Đoạn chat agent…', en: 'Part of an agent chat…' }), chats.length === 1 ? tabTitle(chats[0]!) : chats.length ? say({ vi: `${chats.length} chat đang mở`, en: `${chats.length} open chats` }) : say({ vi: 'Chưa có chat agent nào đang mở', en: 'No agent chat is open' }), !!chats.length, () => (chats.length === 1 ? go(() => shareChat(chats[0]!, { to }))() : setStep('agent')))}
            {item('diff', 'Diff…', place, project, go(() => shareDiff(worktreeId, { to })))}
            {item('file', say({ vi: 'Tệp trong dự án…', en: 'File of the project…' }), place, project, () => setStep('file'))}
            {item('terminal', say({ vi: 'Kết quả terminal…', en: 'Terminal output…' }), terminals.length === 1 ? tabTitle(terminals[0]!) : terminals.length ? say({ vi: `Lệnh cuối của ${terminals.length} terminal`, en: `The last command of ${terminals.length} terminals` }) : say({ vi: 'Chưa có lệnh nào chạy xong', en: 'No command has finished' }), !!terminals.length, () => (terminals.length === 1 ? go(() => shareOutput(terminals[0]!, { to }))() : setStep('terminal')))}
            <MenuLabel>{say({ vi: 'Luôn có bước xem lại trước khi gửi.', en: 'You always review it before it goes.' })}</MenuLabel>
         </div>
      );
   const wanted = plain(words.trim());
   const hits = files?.filter((path) => plain(path).includes(wanted)).slice(0, 30);
   const find = say({ vi: 'Tìm tệp theo tên', en: 'Search files by name' });
   return (
      <div ref={list} data-share-from={step}>
         <MenuItem onClick={() => setStep(undefined)}><ChevronLeft />{say(KINDS[step])}</MenuItem>
         {step === 'file' && <input autoFocus value={words} onChange={({ target }) => setWords(target.value)} placeholder={find} aria-label={find} className={cn(FIELD, 'mb-1')} />}
         <div className="max-h-64 overflow-auto">
            {step === 'file'
               ? hits?.map((path) => <MenuItem key={path} onClick={go(() => shareFile(worktreeId, path, { to }))}><FileText className="shrink-0" /><span className="min-w-0 truncate font-mono text-xs">{path}</span></MenuItem>)
               : (step === 'agent' ? chats : terminals).map((tab) => (
                  <MenuItem key={tab.id} onClick={go(() => (step === 'agent' ? shareChat(tab, { to }) : shareOutput(tab, { to })))}><TabIcon tab={tab} /><span className="min-w-0 flex-1"><span className="block truncate">{tabTitle(tab)}</span><small className="block truncate text-xs text-muted-foreground">{placeName(tab.worktreeId)}</small></span></MenuItem>
               ))}
            {step === 'file' && !hits?.length && <p role="status" className="m-0 px-2 py-1.5 text-xs text-muted-foreground">{hits ? say({ vi: 'Không tìm thấy.', en: 'Nothing found.' }) : say({ vi: 'Đang đọc…', en: 'Reading…' })}</p>}
         </div>
      </div>
   );
}
