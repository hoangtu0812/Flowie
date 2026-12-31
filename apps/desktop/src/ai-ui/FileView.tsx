// A file tab (DTD-2015, DTD-2157): code in colour with what changed since the index and quick editing, Markdown as a page whose
// tasks can be ticked, pictures, and PDFs in a page of their own. A save never goes over a file that changed meanwhile, for
// example by an agent; a file that changes while it is seen is shown again with the reading place kept.
// VI: Tab file (DTD-2015, DTD-2157): code tô màu kèm những gì đã đổi so với index và sửa nhanh, Markdown dạng trang có việc tích
// VI: được, ảnh, và PDF trong một trang riêng. Lưu không bao giờ đè lên file đã đổi trong lúc đó, ví dụ do agent; file đổi trong lúc
// VI: đang xem thì được hiện lại mà giữ nguyên chỗ đang đọc.
import { ChevronLeft, ChevronRight, Code, ExternalLink, Eye, FileCode2, FileText, Pencil, Save, Scan, Search, Share2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { changedPlaces, fileRows, movedBy, tickAt } from '../ai/file-rows';
import { diffLines, type CodeLine } from '../ai/quote';
import type { OpenedFile, Tab } from '../ai/types';
import { api } from './api';
import { drawnHeadings, FileFolder, headingsOf, InPage, Markdown, OpenFile, type FilePage, type Heading } from './chat/Markdown';
import { CodeRows, QuoteButton, reasonOf } from './CodeView';
import { changeEdit, dropEdit, isDirty, saveEdit, setEdit, useEdits } from './edits';
import { useChanged } from './git-status';
import { caretAt, FileBox, FileRows, offsetOf, placeAt, Position, Ruler, START, TOP, topOf, type Caret } from './FileCode';
import { FileOutline } from './FileOutline';
import { Guest } from './Guest';
import { TURN_KEYS, turnOf } from './keys';
import { move } from './motion';
import { Explorer } from './RightPanels';
import { findInTab, frontTab, showProblem, unseen, useSay } from './store';
import { shareFile, useCanShare } from './share';
import { PaneBar, Views } from './Tile';
import { cn, IconButton } from './ui';
import { goBack, goTo, trailOf, useVisits, type Stop } from './visits';

const CHECKER = { background: 'repeating-conic-gradient(color-mix(in srgb, var(--foreground) 7%, transparent) 0 25%, transparent 0 50%) 0 0 / 20px 20px' };
const save = navigator.userAgent.includes('Macintosh') ? '⌘S' : 'Ctrl S';
const sizeOf = (bytes: number) => (bytes < 1000 ? `${bytes} B` : bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);
const TOP_LEFT: Caret = { line: 1, column: 1 };
// Git answers in a tenth of a second; a slow one must not keep the file from being read. VI: Git trả lời trong một phần mười giây; git chậm không được làm file chậm hiện.
const MOST_WAIT = 500;
const MOST_LIT = 500;
const LIT = [{ backgroundColor: 'color-mix(in srgb, var(--hot) 45%, transparent)' }, {}];
// Above a heading of a page that was gone to. VI: Khoảng trống phía trên một đề mục của trang vừa nhảy tới.
const ABOVE = 12;
// A heading this near the top of a page is the one being read: the page itself starts 26 px down.
// VI: Đề mục cách mép trên của trang chừng này là đề mục đang đọc: chính trang bắt đầu ở 26 px.
const NEAR = 40;

const barButton = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border px-2 font-medium text-foreground hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50';

export function FileView({ tab, visible, onQuote }: { tab: Tab; visible: boolean; onQuote: (quote: string) => void }) {
   const say = useSay();
   const path = tab.path!;
   const { worktreeId } = tab;
   const svg = /\.svg$/i.test(path);
   const markdown = /\.(?:md|markdown)$/i.test(path);
   const drawable = svg || markdown;
   const [{ file, diff }, setShown] = useState<{ file?: OpenedFile; diff: string }>({ diff: '' });
   const [problem, setProblem] = useState('');
   // Opened at a line, the line is what to see. VI: Mở tới một dòng thì dòng đó là thứ cần thấy.
   const [source, setSource] = useState(!!tab.location);
   const [fit, setFit] = useState<'fit' | 'full'>('fit');
   const [natural, setNatural] = useState('');
   const [compared, setCompared] = useState<CodeLine[]>();
   const [busy, setBusy] = useState(false);
   const [asked, setAsked] = useState<Caret>(TOP_LEFT);
   // The headings, with the text they are of. VI: Các đề mục, kèm chữ mà chúng thuộc về.
   const [outline, setOutline] = useState<{ text?: string; headings: Heading[] }>({ headings: [] });
   // Another file in the same tile starts afresh, or as it was left when it is come back to.
   // VI: File khác trong cùng ô thì bắt đầu lại từ đầu, hoặc đúng như lúc rời đi khi quay lại nó.
   const [at, setAt] = useState(path);
   if (at !== path) {
      const { here } = trailOf(tab.id);
      setAt(path);
      setShown({ diff: '' });
      setProblem('');
      setSource(here?.source ?? !!tab.location);
      setFit('fit');
      setNatural('');
      setCompared(undefined);
      setAsked(here?.caret ?? TOP_LEFT);
      setOutline({ headings: [] });
   }
   const trail = useVisits((all) => all[tab.id]);
   const edit = useEdits((edits) => edits[tab.id]);
   const scroller = useRef<HTMLDivElement>(null);
   const body = useRef<HTMLDivElement>(null);
   const box = useRef<HTMLTextAreaElement>(null);
   const start = useRef<number>(undefined);
   const asText = svg && source;
   const text = file?.kind === 'text' ? file.text : undefined;
   const rows = useMemo(() => (text === undefined ? undefined : fileRows(text, diff)), [text, diff]);
   const places = useMemo(() => (rows ? changedPlaces(rows) : []), [rows]);
   const changes = useMemo(() => rows?.filter(({ kind }) => kind !== 'same').length ?? 0, [rows]);
   // Kept inside the file, which may have fewer lines than a link or the last reading says. While typing the box has its own.
   // VI: Giữ trong phạm vi file, vì file có thể ít dòng hơn lời của link hay lần đọc trước. Khi đang gõ thì ô soạn tự biết.
   const caret = useMemo((): Caret => {
      if (edit || text === undefined) return asked;
      const lines = text.split('\n');
      const line = Math.min(asked.line, lines.length);
      return { line, column: Math.min(asked.column, lines[line - 1]!.length + 1) };
   }, [asked, text, !edit]);
   const preview = drawable && !source && !edit;
   const code = !compared && !preview && (!!edit || !!rows);

   // What is shown now, for what goes on between two drawings. VI: Thứ đang hiện, cho những việc diễn ra giữa hai lần vẽ.
   const shown = useRef<OpenedFile>(undefined);
   const place = useRef(START);
   const page = useRef(0);
   const lit = useRef<number[]>([]);
   const reveal = useRef<'center' | 'near'>(undefined);
   const mark = useRef<string>(undefined);
   const turn = useRef(0);
   const reading = useRef<Promise<void>>(undefined);
   const waiting = useRef(false);
   const twice = useRef<ReturnType<typeof setTimeout>>(undefined);
   // The file the tile is at, nothing once it is closed. What waited must look here before it writes or edits: else the words of the
   // file now shown would go under the path of the one before.
   // VI: File mà ô đang ở, không có gì khi ô đã đóng. Việc nào vừa phải chờ thì phải xem ở đây trước khi ghi hay sửa: nếu không, chữ của
   // VI: file đang hiện sẽ đi vào đường dẫn của file trước đó.
   const standing = useRef<string>(undefined);
   const put = (file: OpenedFile | undefined, diff: string | undefined) => {
      const before = shown.current;
      // The same text keeps its rows, so a tab shown again is not drawn again. VI: Chữ không đổi thì giữ các dòng, nên tab hiện lại không bị vẽ lại.
      const same = before?.kind === 'text' && file?.kind === 'text' && before.version === file.version;
      const next = same ? before : file;
      shown.current = next;
      setShown((old) => ({ file: next, diff: diff ?? (same ? old.diff : '') }));
   };

   // Reads the file with its changes. `again` asks whether anything moved since the last look, and then keeps the reading
   // place, takes the caret along and lights the lines that are new. `mine`: the person wrote it, so nothing lights.
   // VI: Đọc file cùng các thay đổi. `again` hỏi có gì đổi từ lần nhìn trước không, nếu có thì giữ chỗ đang đọc, đưa con trỏ đi theo và
   // VI: làm sáng các dòng mới. `mine`: chính người dùng ghi, nên không làm sáng gì.
   const read = ({ again = false, mine = false } = {}) => {
      if (standing.current !== path) return;
      const now = ++turn.current;
      waiting.current = true;
      const open = () => api.files.open(worktreeId, path, asText).then((file) => ({ file, cause: undefined }), (cause: unknown) => ({ file: undefined, cause }));
      const look = api.files.look(worktreeId, path, again ? mark.current : undefined).catch(() => undefined);
      const opening = again ? undefined : open();
      const done = (async () => {
         const seen = await (again ? look : Promise.race([look, new Promise<undefined>((done) => setTimeout(done, MOST_WAIT))]));
         if (again && !seen) return;
         const { file, cause } = await (opening ?? open());
         const before = shown.current;
         const moved =
            !mine && now === turn.current && file?.kind === 'text' && before?.kind === 'text' && before.version !== file.version
               ? await api.files.compare(worktreeId, path, before.text).then(movedBy, () => undefined)
               : undefined;
         if (now !== turn.current) return;
         // One that could not be read is read again at the next look. VI: Lần đọc bị lỗi thì lần nhìn kế tiếp đọc lại.
         mark.current = cause === undefined ? seen?.mark : undefined;
         setProblem(cause === undefined ? '' : reasonOf(cause));
         if (moved) {
            lit.current = moved.fresh;
            place.current = { ...place.current, line: moved.lineOf(place.current.line) };
            setAsked((caret) => ({ ...caret, line: moved.lineOf(caret.line) }));
         }
         put(file, seen?.diff);
      })().finally(() => {
         if (now === turn.current) waiting.current = false;
      });
      // Only asking whether it changed keeps nobody from editing. VI: Chỉ hỏi xem có đổi không thì không cản ai sửa.
      if (!again) reading.current = done;
   };
   useLayoutEffect(() => {
      const { here } = trailOf(tab.id);
      standing.current = path;
      // A reading still under way is of the file before. VI: Lần đọc còn đang chạy là của file trước.
      turn.current++;
      shown.current = undefined;
      mark.current = undefined;
      place.current = here?.path === path ? here.place : START;
      page.current = here?.path === path ? here.page : 0;
      return () => {
         standing.current = undefined;
         clearTimeout(twice.current);
      };
   }, [path]);
   useEffect(() => {
      if (visible) read();
   }, [visible, tab.id, path, asText]);
   // An agent may change it while it is seen; what is being typed is compared when it is saved.
   // VI: Agent có thể sửa nó trong lúc đang xem; chữ đang gõ thì so khi lưu.
   const still = file?.kind === 'pdf' || file?.kind === 'large';
   useEffect(() => {
      if (!visible || !!edit || still) return;
      const timer = setInterval(() => !waiting.current && !unseen(tab.worktreeId) && read({ again: true }), 1000);
      return () => clearInterval(timer);
   }, [visible, path, asText, !!edit, still]);
   useEffect(() => {
      if (!tab.location) return;
      setSource(true);
      reveal.current = 'center';
      setAsked({ line: tab.location.line, column: tab.location.column ?? 1 });
   }, [tab.location]);

   // The place read is kept over new rows, over the change between reading and typing, and per file.
   // VI: Chỗ đang đọc được giữ qua các dòng mới, qua việc chuyển giữa đọc và gõ, và theo từng file.
   useLayoutEffect(() => {
      const view = scroller.current!;
      if (code) view.scrollTop = topOf(place.current, edit ? undefined : rows);
      else if (preview && text !== undefined) view.scrollTop = page.current;
      const fresh = new Set(lit.current);
      lit.current = [];
      if (!code || edit || !fresh.size) return;
      let left = MOST_LIT;
      rows!.forEach(({ now }, index) => {
         if (!now || !fresh.has(now) || left-- <= 0) return;
         move(body.current?.children[index], LIT, 900, { easing: 'ease-out' });
      });
   }, [rows, !edit, code, preview, path]);
   useLayoutEffect(() => {
      const mark = visible && reveal.current && code && !edit ? body.current?.querySelector('[data-caret]') : undefined;
      if (!mark) return;
      const { top, bottom } = mark.getBoundingClientRect();
      const view = scroller.current!.getBoundingClientRect();
      if (reveal.current === 'center' || top < view.top || bottom > view.bottom) mark.scrollIntoView({ block: 'center', inline: 'nearest' });
      reveal.current = undefined;
   }, [caret, rows, visible, code]);
   // Read from the page when it is drawn; from the text only when no page of it was, and after the rows are seen.
   // VI: Đọc từ trang khi trang đã vẽ; chỉ đọc từ chữ khi chưa có trang nào của nó, và sau khi các dòng đã hiện.
   useLayoutEffect(() => {
      if (!markdown || text === undefined || outline.text === text) return;
      if (preview) return setOutline({ text, headings: drawnHeadings(scroller.current!) });
      const later = setTimeout(() => setOutline({ text, headings: headingsOf(text) }), 50);
      return () => clearTimeout(later);
   }, [markdown, text, preview, outline]);
   // The heading just gone to is the one read until the view moves: near the end it cannot reach the top.
   // VI: Đề mục vừa nhảy tới là đề mục đang đọc cho tới khi vùng nhìn dời đi: ở gần cuối file nó không lên tới đầu được.
   const went = useRef<{ at: number; top: number }>(undefined);
   const headingHere = () => {
      const view = scroller.current!;
      if (went.current?.top === view.scrollTop) return went.current.at;
      const edge = view.getBoundingClientRect().top + NEAR;
      const end = preview ? 0 : offsetOf(text!, { line: placeAt(view.scrollTop + TOP, rows).line, column: Infinity });
      const passed = preview
         ? [...view.querySelectorAll('[data-heading]')].filter((one) => one.getBoundingClientRect().top <= edge).length
         : outline.headings.filter(({ at }) => at <= end).length;
      return outline.headings[passed - 1]?.at;
   };
   const goToHeading = ({ at }: Heading) => {
      const view = scroller.current!;
      const line = caretAt(text!, at).line;
      const one = view.querySelector<HTMLElement>(preview ? `[data-heading="${at}"]` : `[data-line="${line}"]`);
      if (!one) return;
      if (preview) {
         view.scrollTop += one.getBoundingClientRect().top - view.getBoundingClientRect().top - ABOVE;
         one.tabIndex = -1;
      } else {
         view.scrollTop = topOf({ line, past: -TOP }, rows);
         setAsked({ line, column: 1 });
      }
      went.current = { at, top: view.scrollTop };
      (preview ? one : body.current)?.focus({ preventScroll: true });
      move(one, LIT, 900, { easing: 'ease-out' });
   };
   const scrolled = () => {
      const { scrollTop } = scroller.current!;
      if (code) place.current = placeAt(scrollTop, edit ? undefined : rows);
      else if (preview && text !== undefined) page.current = scrollTop;
   };

   // Right after a save the rows are still the old ones, so the edit begins from the read under way.
   // VI: Ngay sau khi lưu, các dòng vẫn là bản cũ, nên việc sửa bắt đầu từ lần đọc đang chạy.
   const begin = async (from: Caret) => {
      await reading.current;
      const file = shown.current;
      if (standing.current !== path || file?.kind !== 'text' || !file.editable || useEdits.getState()[tab.id]) return;
      setSource(true);
      start.current = offsetOf(file.text, from);
      setEdit({ tab, base: file.text, text: file.text, version: file.version });
   };
   // From the button: at the caret, or at the first line in sight when the caret is not. VI: Từ nút: tại con trỏ, hoặc tại dòng đầu đang thấy khi không thấy con trỏ.
   const beginHere = () => {
      const view = scroller.current!;
      const top = rows ? topOf({ line: caret.line, past: 0 }, rows) - view.scrollTop : 0;
      void begin(preview || (top >= 0 && top < view.clientHeight - 20) ? caret : { line: place.current.line + (place.current.past > 0 ? 1 : 0), column: 1 });
   };
   // The caret is placed before the box is first seen: later, it would move under what is already being typed.
   // VI: Đặt con trỏ trước khi ô soạn hiện ra: muộn hơn thì con trỏ sẽ nhảy trong lúc người dùng đã bắt đầu gõ.
   useLayoutEffect(() => {
      if (!edit || start.current === undefined) return;
      const at = start.current;
      start.current = undefined;
      box.current?.focus({ preventScroll: true });
      box.current?.setSelectionRange(at, at);
   }, [edit]);
   const leave = () => {
      setCompared(undefined);
      dropEdit(tab.id);
      read({ mine: true });
   };
   const write = (over = false) => {
      if (busy) return;
      setBusy(true);
      void saveEdit(tab.id, over)
         .then((saved) => {
            if (!saved) return;
            setCompared(undefined);
            read({ mine: true });
         }, showProblem)
         .finally(() => setBusy(false));
   };
   const compare = () =>
      void api.files.compare(worktreeId, path, edit!.text).then((diff) => setCompared(diffLines(diff)), showProblem);

   const here = useRef<() => Stop>(undefined);
   here.current = () => ({ path, source, caret, place: place.current, page: page.current });
   const visit = useCallback((to: { path: string; line?: number; column?: number }) => void goTo(tab, here.current!(), to), [tab]);
   const turnTo = (by: 'back' | 'ahead') => void goBack(tab, here.current!(), by);
   useEffect(() => {
      if (!visible) return;
      const keys = (event: KeyboardEvent) => {
         const by = turnOf(event);
         if (!by || frontTab()?.id !== tab.id || document.querySelector('[role=dialog]') || (event.target instanceof Element && event.target.closest('.xterm'))) return;
         event.preventDefault();
         turnTo(by);
      };
      addEventListener('keydown', keys, true);
      return () => removeEventListener('keydown', keys, true);
   });

   // One after another, each from the text the last one wrote. A file that changed meanwhile is not written: the words become an
   // edit in conflict, which asks as a save does.
   // VI: Lần lượt từng việc, mỗi lần từ chữ mà lần trước đã ghi. File đã đổi trong lúc đó thì không ghi: chữ mới thành một lần sửa đang
   // VI: xung đột, và hỏi như khi lưu.
   const ticking = useRef(Promise.resolve());
   const tick = useCallback(
      (at: number) => {
         ticking.current = ticking.current
            .then(async () => {
               if (standing.current !== path) return;
               const now = shown.current;
               const next = now?.kind === 'text' ? tickAt(now.text, at) : undefined;
               if (now?.kind !== 'text' || next === undefined) return;
               const saved = await api.files.save(worktreeId, path, next, now.version);
               if (standing.current !== path) return;
               // Said also when the page shows the newer text by now; an edit begun meanwhile is kept, and asks when it is saved.
               // VI: Vẫn báo cả khi trang đã hiện chữ mới hơn; lần sửa vừa bắt đầu trong lúc đó được giữ, và sẽ hỏi khi lưu.
               if (saved.conflict) return useEdits.getState()[tab.id] ? undefined : setEdit({ tab, base: now.text, text: next, version: now.version, conflict: saved.version });
               if (shown.current !== now) return;
               // A reading under way is of the text before. VI: Lần đọc đang chạy là của chữ trước đó.
               turn.current++;
               waiting.current = false;
               put({ ...now, text: next, version: saved.version }, undefined);
            })
            .catch(showProblem);
      },
      [tab, path]
   );
   const editable = file?.kind === 'text' && file.editable;
   const filePage = useMemo((): FilePage => ({ open: visit, tick: editable ? tick : undefined }), [visit, tick, editable]);

   const outside = (
      <button type="button" className={barButton} onClick={() => void api.files.openOutside(worktreeId, path).catch(showProblem)}>
         <ExternalLink className="size-3" />
         {say({ vi: 'Mở bên ngoài', en: 'Open outside' })}
      </button>
   );
   const dirty = isDirty(edit);
   const marks = useChanged(worktreeId, visible);
   const canShare = useCanShare();
   const icon = 'size-7 [&_svg]:size-[17px]';
   const turnButton = 'h-[26px] w-6 rounded-md [&_svg]:size-[15px] disabled:opacity-30!';
   const name = path.split('/').pop()!;
   const Icon = markdown ? FileText : FileCode2;

   return (
      <div data-file={path} data-pane={tab.id} className="@container absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <PaneBar named={false}>
            <Icon className="size-[18px] shrink-0 text-hot" />
            <span className="-mx-1 flex shrink-0">
               <IconButton label={say({ vi: `Lùi (${TURN_KEYS.back})`, en: `Back (${TURN_KEYS.back})` })} className={turnButton} disabled={!trail?.back.length} onClick={() => turnTo('back')}><ChevronLeft /></IconButton>
               <IconButton label={say({ vi: `Tới (${TURN_KEYS.ahead})`, en: `Forward (${TURN_KEYS.ahead})` })} className={turnButton} disabled={!trail?.ahead.length} onClick={() => turnTo('ahead')}><ChevronRight /></IconButton>
            </span>
            {/* A name too long for the tile loses its beginning. VI: Tên quá dài so với ô thì mất phần đầu. */}
            <span title={path} dir="rtl" data-file-name className="min-w-0 truncate text-[12.5px]">
               <bdi>
                  <span className="@max-[450px]/tile:hidden">{path.slice(0, -name.length)}</span>
                  <strong className="text-sm font-medium text-foreground">{name}</strong>
               </bdi>
            </span>
            <span className="min-w-0 flex-1 truncate font-mono">
               {file && file.kind !== 'text' && ` · ${natural ? `${natural} · ` : ''}${sizeOf(file.size)}`}
            </span>
            {code && !edit && changes > 0 && (
               <button
                  type="button"
                  data-changes={changes}
                  title={say({ vi: `${changes} dòng đổi ở ${places.length} chỗ. Bấm để tới chỗ kế tiếp`, en: `${changes} lines changed in ${places.length} places. Press for the next one` })}
                  onClick={() => {
                     reveal.current = 'near';
                     setAsked({ line: places.find((line) => line > caret.line) ?? places[0]!, column: 1 });
                  }}
                  className={cn('inline-flex h-[22px] shrink-0 items-center rounded-[7px] bg-agent-working/11 px-2 text-xs whitespace-nowrap text-agent-working hover:bg-agent-working/20 focus-visible:outline-2 focus-visible:outline-ring @max-[350px]/tile:hidden', drawable && '@max-[450px]/tile:hidden')}
               >
                  {say({ vi: `${changes} so với index`, en: `${changes} vs index` })}
               </button>
            )}
            {code && (edit || file?.kind === 'text') && (
               <Position caret={caret} endings={file?.kind === 'text' ? file.endings : undefined} body={body} box={box} className={cn('shrink-0 font-mono whitespace-nowrap @max-[545px]/tile:hidden', (drawable || edit) && '@max-[700px]/tile:hidden')} />
            )}
            {edit ? (
               <>
                  {dirty && <span>{say({ vi: 'Chưa lưu', en: 'Unsaved' })}</span>}
                  <button type="button" className={barButton} disabled={busy} onClick={leave}>
                     {dirty ? say({ vi: 'Bỏ thay đổi', en: 'Discard' }) : say({ vi: 'Xong', en: 'Done' })}
                  </button>
                  <IconButton label={say({ vi: `Lưu (${save})`, en: `Save (${save})` })} className={icon} disabled={busy || !dirty || edit.conflict !== undefined} onClick={() => write()}><Save /></IconButton>
               </>
            ) : (
               <>
                  <span className="contents @max-[300px]/tile:hidden">
                     {drawable && (file?.kind === 'text' || file?.kind === 'picture') && (
                        <Views
                           value={source ? 'source' : 'preview'}
                           options={[
                              ['preview', markdown ? say({ vi: 'Trang', en: 'Rendered' }) : say({ vi: 'Xem trước', en: 'Preview' }), <Eye />],
                              ['source', markdown ? say({ vi: 'Chữ gốc', en: 'Source' }) : say({ vi: 'Mã nguồn', en: 'Source' }), <Code />],
                           ]}
                           onChange={(value) => setSource(value === 'source')}
                        />
                     )}
                     {file?.kind === 'picture' && (
                        <span className="contents @max-[330px]/tile:hidden">
                           <Views value={fit} options={[['fit', say({ vi: 'Vừa khung', en: 'Fit' }), <Scan />], ['full', '100%']]} onChange={setFit} />
                        </span>
                     )}
                     {file?.kind === 'pdf' && outside}
                     {file?.kind === 'text' && !preview && (
                        <QuoteButton body={body} tab={tab} lines={rows} visible={visible} onQuote={onQuote} onProblem={setProblem} />
                     )}
                  </span>
                  {file?.kind === 'text' && outline.headings.length > 0 && <FileOutline headings={outline.headings} view={scroller} here={headingHere} onPick={goToHeading} className={cn(icon, '@max-[240px]/tile:hidden')} />}
                  {file?.kind === 'text' && <IconButton label={say({ vi: 'Tìm trong file này', en: 'Find in this file' })} className={cn(icon, !outline.headings.length ? '@max-[330px]/tile:hidden' : preview ? '@max-[400px]/tile:hidden' : '@max-[560px]/tile:hidden')} onClick={findInTab}><Search /></IconButton>}
                  {canShare && file?.kind === 'text' && <IconButton label={say({ vi: `Gửi ${name} cho đồng nghiệp…`, en: `Send ${name} to a colleague…` })} className={cn(icon, '@max-[560px]/tile:hidden')} onClick={() => void shareFile(worktreeId, path)}><Share2 /></IconButton>}
                  {editable && <IconButton label={say({ vi: 'Sửa', en: 'Edit' })} className={icon} onClick={beginHere}><Pencil /></IconButton>}
               </>
            )}
         </PaneBar>
         {edit?.conflict !== undefined && (
            <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-agent-question/10 px-3 py-1.5 text-[13px]">
               <span className="min-w-52 flex-1">
                  <b>{edit.conflict ? say({ vi: 'File này đã đổi trên đĩa', en: 'This file changed on disk' }) : say({ vi: 'File này không còn trên đĩa', en: 'This file is gone from disk' })}</b>
                  {say({ vi: ' trong lúc bạn sửa, ví dụ do agent. Chưa ghi đè gì.', en: ' while you were editing, for example by an agent. Nothing was overwritten.' })}
               </span>
               <button type="button" className={barButton} onClick={() => (compared ? setCompared(undefined) : compare())}>
                  {compared ? say({ vi: 'Quay lại sửa', en: 'Back to editing' }) : say({ vi: 'So sánh', en: 'Compare' })}
               </button>
               <button type="button" className={barButton} disabled={busy} onClick={leave}>{say({ vi: 'Dùng file trên đĩa', en: 'Use the file on disk' })}</button>
               <button type="button" className={cn(barButton, 'text-destructive!')} disabled={busy} onClick={() => write(true)}>
                  {say({ vi: 'Ghi đè bằng bản của tôi', en: 'Overwrite with mine' })}
               </button>
            </div>
         )}
         <div className="flex min-h-0 flex-1">
         {/* The files beside it when the tile is wide enough, as in the mockup. VI: Các file ở bên cạnh khi ô đủ rộng, như mockup. */}
         {visible && (
            <nav aria-label={say({ vi: 'Các file', en: 'Files' })} className="hidden w-[190px] shrink-0 border-r border-border px-1.5 text-[13px] @[560px]:flex">
               <Explorer worktreeId={worktreeId} current={path} marks={marks} onOpen={(path) => visit({ path })} />
            </nav>
         )}
         <div
            ref={scroller}
            data-find
            onScroll={scrolled}
            className={cn('relative min-h-0 min-w-0 flex-1 overflow-auto', !preview && 'select-text', compared && 'py-2 font-mono text-[12px] leading-5')}
            style={file?.kind === 'picture' && !edit ? CHECKER : undefined}
         >
            {problem && !edit && <p className="px-4 pt-2 text-muted-foreground">{problem}</p>}
            {compared ? (
               <CodeRows path={path} lines={compared} body={body} />
            ) : edit ? (
               <FileBox
                  path={path}
                  text={edit.text}
                  busy={busy}
                  box={box}
                  caret={caret}
                  onCaret={setAsked}
                  onChange={(text) => changeEdit(tab.id, { text })}
                  onSave={() => dirty && edit.conflict === undefined && write()}
               />
            ) : file?.kind === 'picture' ? (
               <div className={cn('flex p-4', fit === 'fit' ? 'size-full items-center justify-center' : 'min-h-full w-max min-w-full items-center justify-center')}>
                  <img
                     src={file.data}
                     alt={path}
                     onLoad={({ currentTarget }) => setNatural(`${currentTarget.naturalWidth} × ${currentTarget.naturalHeight}`)}
                     onError={() => setProblem(say({ vi: 'Không đọc được ảnh này.', en: 'This picture cannot be read.' }))}
                     className={cn(fit === 'fit' ? 'max-h-full max-w-full object-contain' : 'max-w-none')}
                  />
               </div>
            ) : file?.kind === 'pdf' ? (
               <Guest key={path} partition="flowie-pdf" onReady={(guest) => void api.files.showPdf(worktreeId, path, guest).catch((cause) => setProblem(reasonOf(cause)))} />
            ) : file?.kind === 'large' ? (
               <div className="flex flex-col items-start gap-2 px-4 pt-2">
                  <p className="m-0 text-muted-foreground">{say({ vi: 'File quá lớn để hiện ở đây.', en: 'This file is too large to show here.' })}</p>
                  {outside}
               </div>
            ) : preview && text !== undefined ? (
               <div className="file-page">
                  <OpenFile.Provider value={worktreeId}>
                     <FileFolder.Provider value={path.split('/').slice(0, -1).join('/')}>
                        <InPage.Provider value={filePage}>
                           <Markdown text={text} />
                        </InPage.Provider>
                     </FileFolder.Provider>
                  </OpenFile.Provider>
               </div>
            ) : (
               rows && (
                  <div
                     // A third click picks the whole line, so a double click waits a moment. VI: Bấm lần thứ ba là chọn cả dòng, nên bấm đúp chờ một chút.
                     onClick={({ detail, target }) => {
                        clearTimeout(twice.current);
                        const line = detail === 2 && (target as HTMLElement).closest<HTMLElement>('[data-line]')?.dataset.line;
                        if (line) twice.current = setTimeout(() => void begin(caret.line === Number(line) ? caret : { line: Number(line), column: 1 }), 300);
                     }}
                  >
                     <FileRows path={path} rows={rows} caret={caret} target={tab.location?.line} body={body} onCaret={setAsked} onEdit={editable ? (from) => void begin(from) : undefined} />
                  </div>
               )
            )}
         </div>
         {code && !edit && changes > 0 && <Ruler rows={rows!} />}
         </div>
      </div>
   );
}
