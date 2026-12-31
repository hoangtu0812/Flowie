// A terminal of the computer on the phone, in a webview: xterm draws what the terminal
// printed with its colours and cursor (the recent output first, then live data), and the person types
// through a key row (Ctrl and Alt held for the next key or locked by two taps, Esc, Tab, arrows, paste, copy, letter size) and a command box. While it is on
// screen the computer's terminal has the phone's size, as a program draws for one width only, and gets its own back after
// (DTD-2139); the person may keep the computer's size and slide sideways instead. What a finger does on
// the text (select, tap a link, find, pinch) is in terminal-page.ts; the menus and sheets for it are here (DTD-2079).
// The box is the one place to type: its words go at Enter, or every letter at once with Live on (DTD-2140).
// VI: Terminal của máy tính trên điện thoại, trong một webview: xterm vẽ những gì terminal đã in với
// VI: màu và con trỏ (output gần đây trước, rồi dữ liệu trực tiếp), và người dùng gõ qua hàng phím (Ctrl và Alt giữ cho
// VI: phím kế tiếp hoặc khoá bằng hai lần chạm, Esc, Tab, mũi tên, dán, chép, cỡ chữ) và ô lệnh. Khi đang hiện trên màn, terminal của máy tính có cỡ của điện thoại, vì
// VI: chương trình chỉ vẽ cho một bề rộng, rồi nhận lại cỡ của nó (DTD-2139); người dùng có thể giữ cỡ của máy tính và trượt ngang. Những gì ngón tay làm trên chữ (chọn, chạm link, tìm, chụm) nằm ở
// VI: terminal-page.ts; menu và bảng của chúng nằm ở đây (DTD-2079).
// VI: Ô bên dưới là chỗ gõ duy nhất: chữ được gửi khi Enter, hoặc từng chữ ngay khi bật Trực tiếp (DTD-2140).
import * as Clipboard from 'expo-clipboard';
import { useContext, useEffect, useRef, useState, type ComponentRef } from 'react';
import { PanResponder, PixelRatio, Platform, ScrollView, StyleSheet, View, type TextInput as PlainInput } from 'react-native';
import { WebView as NativeWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { LEAST_TILE } from './board';
import { useRemade } from './remade';
import { canRunAgain, forAgent, type Ran } from './commands';
import { LostAnswer } from './link';
import { follow, press, retyped, typedChar, type Held } from './keys';
import { openLink } from './links';
import { giveCaret, hardKey, useCaret, useEmptied, useFront, useKeysOf, type HardKey } from './keyboard';
import { Covered, mayMove, OPEN_MS } from './motion';
import { chooseWords } from './overlay';
import { fileAt, isLocalAddress, TERM_LINK } from './places';
import { Pressable } from './press';
import { question } from './question';
import { ChatPicker } from './share';
import { call, changeDraft, clearCommands, hostName, listen, navigate, rememberCommand, resynced, setSettings, toast, useSide, useStore, watch } from './store';
import { XTERM_SCRIPT, XTERM_STYLE } from './terminal-engine.generated';
import { page, type Look } from './terminal-page';
import { canSendImages, TerminalImages } from './terminal-images';
import { Text, TextInput } from './text';
import { MONO, STATE, useColors } from './theme';
import { ago, Button, Icon, IconButton, InTile, Sheet, useTop } from './ui';
import { t, w } from './words';

const ENGINE = { script: XTERM_SCRIPT, style: XTERM_STYLE, font: MONO, links: TERM_LINK.source };
// Longer than this is a paste, not a command worth keeping. VI: Dài hơn mức này là đoạn dán, không phải lệnh đáng nhớ.
const LONGEST_COMMAND = 500;

// The webview's class types predate React 19's; used through a plain component type.
// VI: Kiểu class của webview có trước React 19; dùng qua một kiểu component thường.
type WebViewHandle = { injectJavaScript: (script: string) => void };
const WebView = NativeWebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebViewHandle> }>;

// The key row: what each key sends (keys.ts) and how a screen reader names it. VI: Hàng phím: mỗi phím gửi gì (keys.ts) và trình
// VI: đọc màn hình gọi nó là gì.
// `up` is what a slide up on the key sends. VI: `up` là thứ được gửi khi vuốt lên trên phím.
const KEYS: [label: string, key: string, name: string, held?: Held, up?: { label: string; key: string; name: string }][] = [
   ['esc', 'Esc', w('Escape')],
   ['tab', 'Tab', 'Tab'],
   ['^C', 'c', w('Ctrl C'), { ctrl: true }],
   ['↑', 'Up', w('Up arrow'), undefined, { label: 'pgup', key: 'PgUp', name: w('Page up') }],
   ['↓', 'Down', w('Down arrow'), undefined, { label: 'pgdn', key: 'PgDn', name: w('Page down') }],
   ['←', 'Left', w('Left arrow'), undefined, { label: 'home', key: 'Home', name: 'Home' }],
   ['→', 'Right', w('Right arrow'), undefined, { label: 'end', key: 'End', name: 'End' }],
];
// The rest, behind ⋯. VI: Các phím còn lại, sau nút ⋯.
const MORE: typeof KEYS = [
   ['⇧tab', 'Tab', w('Shift Tab'), { shift: true }],
   ['^D', 'd', 'Ctrl D', { ctrl: true }],
   ['home', 'Home', 'Home'],
   ['end', 'End', 'End'],
   ['pgup', 'PgUp', w('Page up')],
   ['pgdn', 'PgDn', w('Page down')],
];
const SIZES = [8, 22] as const;
const MOST_BIGGER = 8;
const MOST_SMALLER = 3;
const TWICE_MS = 350;
// Symbols far away on a phone's keyboard. VI: Các ký hiệu nằm sâu trên bàn phím điện thoại.
const SYMBOLS = [['/', w('Slash')], ['|', w('Pipe')], ['~', w('Tilde')]] as const;
// A pinch and a turn of the phone change the size many times; the computer is told the last. VI: Chụm ngón và xoay máy đổi cỡ nhiều lần; máy tính chỉ được báo lần cuối.
const SETTLE_MS = 150;
// As much of an output as a sheet lays out at once. VI: Phần output mà một bảng dàn ra một lúc.
const MOST_SHOWN = 8000;
// Computers already named as too old to tell a terminal's size. VI: Các máy tính đã được báo là quá cũ để cho biết cỡ terminal.
const toldOld = new Set<string>();
type Printed = { text: string; cols: number; rows: number };

// `slide` is what a slide up on the key does: while the finger is up the key shows that, and lifting it there sends it. A screen
// reader has it as an action of the key. Nine keys share the width, about 35 dp each on a phone 360 dp wide.
// VI: `slide` là việc của cú vuốt lên trên phím: khi ngón tay đang ở trên thì phím hiện điều đó, nhấc tay ở đó thì gửi. Trình đọc
// VI: màn hình có nó như một thao tác của phím. Chín phím chia nhau bề ngang, mỗi phím khoảng 35 dp trên điện thoại rộng 360 dp.
const SLIDE = 14;
function Key({
   label,
   icon,
   name,
   on,
   locked,
   disabled,
   slide,
   onPress,
   onLongPress,
}: {
   label?: string;
   icon?: 'History' | 'Image';
   name: string;
   on?: boolean;
   locked?: boolean;
   disabled?: boolean;
   slide?: { label: string; name: string; send: () => void };
   onPress: () => void;
   onLongPress?: () => void;
}) {
   const { colors } = useColors();
   const [slid, setSlid] = useState(false);
   const now = useRef({ slide, disabled });
   now.current = { slide, disabled };
   const [pan] = useState(() =>
      PanResponder.create({
         onMoveShouldSetPanResponder: (_, { dx, dy }) => !!now.current.slide && !now.current.disabled && dy < -SLIDE && -dy > Math.abs(dx),
         onPanResponderGrant: () => setSlid(true),
         onPanResponderMove: (_, { dy }) => setSlid(dy < -SLIDE),
         onPanResponderRelease: (_, { dy }) => {
            setSlid(false);
            if (dy < -SLIDE) now.current.slide?.send();
         },
         onPanResponderTerminate: () => setSlid(false),
      })
   );
   const lit = on || slid;
   const ink = lit ? colors.onPrimary : colors.text;
   return (
      <View {...pan.panHandlers} style={{ flex: 1 }}>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel={locked ? t('{0}, locked', t(name)) : t(name)}
            accessibilityState={{ selected: on, disabled: !!disabled }}
            accessibilityActions={slide && [{ name: 'slide', label: t(slide.name) }]}
            onAccessibilityAction={slide?.send}
            disabled={disabled}
            onPress={onPress}
            onLongPress={onLongPress}
            style={({ pressed }) => ({
               height: 44,
               borderRadius: 8,
               alignItems: 'center',
               justifyContent: 'center',
               backgroundColor: lit ? colors.primary : pressed ? colors.border : colors.subtle,
               opacity: disabled ? 0.5 : 1,
            })}
         >
            {!!slide && !slid && (
               <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: MONO, fontSize: 9 /* off the scale: a second mark on a key */, lineHeight: 11, color: colors.muted }}>
                  {slide.label}
               </Text>
            )}
            {icon ? <Icon name={icon} size={18} color={colors.text} /> : <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={{ fontFamily: MONO, fontSize: label && label.length > 3 ? 13 : 14, color: ink }}>{slid ? slide?.label : label}</Text>}
            {locked && <View style={{ position: 'absolute', bottom: 5, width: 18, height: 3, borderRadius: 999, backgroundColor: ink }} />}
         </Pressable>
      </View>
   );
}

type Selection = { top: number; bottom: number };

// `worktreeId` is where a tapped file path is read from; the shared desk has none. VI: `worktreeId` là nơi đọc đường dẫn
// VI: file được chạm; Bàn chung không có.
// `asComputer` keeps the computer's own size, and `takenBack` says that the person there wants it back.
// `bare` with a real keyboard: its letters go straight into the terminal, and the rows of keys and the box are out of sight.
// VI: `asComputer` giữ cỡ của chính máy tính, còn `takenBack` báo rằng người ngồi ở đó muốn lấy lại cỡ.
// VI: `bare` khi có bàn phím thật: chữ của nó đi thẳng vào terminal, còn hàng phím và ô nhập thì khuất đi.
export function Terminal({ hostId, ptyId, worktreeId, finding, closeFind, asComputer, takenBack, bare }: { hostId: string; ptyId: string; worktreeId?: string; finding: boolean; closeFind: () => void; asComputer: boolean; takenBack: () => void; bare: boolean }) {
   const { colors, ansi } = useColors();
   const size = useStore((state) => state.settings.terminalSize);
   const view = useRef<WebViewHandle>(null);
   const ready = useRef(false);
   const waiting = useRef<string[]>([]);
   // Android stops drawing while it makes a webview, which would swallow the page's slide: the webview comes right after it.
   // VI: Android ngừng vẽ trong lúc tạo webview, sẽ nuốt mất cú trượt của trang: webview được tạo ngay sau đó.
   const [settled, setSettled] = useState(() => !mayMove());
   useEffect(() => {
      const timer = setTimeout(() => setSettled(true), OPEN_MS);
      return () => clearTimeout(timer);
   }, []);
   const loaded = useRef(false);
   // The system's text size goes into xterm's own size: the webview's zoom would enlarge the letters but not
   // the rows xterm measured, and cut them.
   // VI: Cỡ chữ hệ thống đi vào cỡ chữ của xterm: zoom của webview chỉ phóng chữ mà không phóng hàng xterm đã đo, nên
   // VI: chữ bị cắt.
   const look: Look = { background: colors.terminal, foreground: colors.terminalText, fontSize: Math.round(size * PixelRatio.getFontScale()), link: colors.link, done: STATE.done, failed: colors.error, ansi };
   const [html] = useState(() => page(ENGINE, look));
   const run = (script: string) => ready.current && view.current?.injectJavaScript(`${script};true;`);
   const restyle = () => run(`window.look(${[look.background, look.foreground, look.fontSize, look.link, look.done, look.failed, look.ansi].map((value) => JSON.stringify(value)).join()})`);
   useEffect(() => void restyle(), [look.background, look.foreground, look.fontSize, look.link, ansi]);
   const [selection, setSelection] = useState<Selection>();
   useEffect(() => {
      chooseWords(!!selection);
      return () => chooseWords(false);
   }, [selection]);
   const [link, setLink] = useState<string>();
   const [query, setQuery] = useState('');
   const [found, setFound] = useState({ at: 0, total: 0 });
   const [history, setHistory] = useState(false);
   // The command that was tapped, the one being given to an agent, and whether the terminal has any to go to.
   // VI: Lệnh vừa được chạm, lệnh đang đưa cho agent, và terminal có lệnh nào để nhảy tới không.
   const [ran, setRan] = useState<Ran>();
   const [giving, setGiving] = useState<Ran>();
   const [marked, setMarked] = useState(false);
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   // `machine` ends in the computer's system. VI: `machine` kết thúc bằng hệ điều hành của máy tính.
   const windows = useStore((state) => !!state.homes[hostId]?.machine?.endsWith('Windows'));
   const commands = useStore((state) => state.settings.commands);
   const sent = commands.filter((one) => one.hostId === hostId);
   const search = (words: string) => {
      setQuery(words);
      run(`window.find(${JSON.stringify(words)})`);
   };
   useEffect(() => {
      if (!finding) search('');
   }, [finding]);
   const copy = (words: string) => void Clipboard.setStringAsync(words).then(() => toast(t('Copied')));
   const online = useStore((state) => state.status[hostId] === 'online');
   const [alive, setAlive] = useState(true);
   const [problem, setProblem] = useState('');
   // Ctrl and Alt stay down for the next key or letter. VI: Ctrl và Alt giữ cho phím hoặc chữ kế tiếp.
   const [held, setHeld] = useState<Held>({});
   // Tapped twice, they stay down until tapped again. VI: Chạm hai lần thì giữ luôn tới khi chạm lần nữa.
   const [locked, setLocked] = useState<Held>({});
   const tapped = useRef({ key: '', at: 0 });
   const hold = (key: 'ctrl' | 'alt') => {
      const twice = tapped.current.key === key && Date.now() - tapped.current.at < TWICE_MS;
      tapped.current = { key, at: Date.now() };
      setLocked({ ...locked, [key]: twice });
      setHeld({ ...held, [key]: twice || !held[key] });
   };
   // On its side the computer's columns are all in view, whatever size the letters have upright; larger letters are for this visit only.
   // VI: Khi nằm ngang thì thấy đủ số cột của máy tính, bất kể cỡ chữ khi dựng đứng; chữ to hơn chỉ có tác dụng trong lần xem này.
   const side = useSide();
   const [across, setAcross] = useState(0);
   const whole = asComputer && side;
   const [bigger, setBigger] = useState(0);
   const widen = () => run(`window.whole(${whole}, ${bigger})`);
   useEffect(() => {
      widen();
      if (whole) setRoom(undefined);
   }, [whole, bigger]);
   const [app, setApp] = useState(false);
   const [more, setMore] = useState(false);
   const box = useRef<ComponentRef<typeof PlainInput>>(null);
   const atOnce = useStore((state) => state.settings.terminalLive);
   const live = atOnce || bare;
   // What the box last held, which two quick changes may both need before the next drawing. VI: Nội dung gần nhất của ô; hai thay đổi nhanh liền nhau có thể cùng cần nó trước lần vẽ sau.
   // Words not sent yet outlive the making anew of a screen that folds; those sent at once do not come back. VI: Chữ chưa gửi còn nguyên khi màn hình được tạo lại lúc gập máy; chữ đã gửi ngay thì không hiện lại.
   const kept: string = useRemade(`terminal:${hostId}:${ptyId}`, () => (live ? undefined : was.current)) ?? '';
   const was = useRef(kept);
   const [text, setText] = useState(kept);
   const fill = (words: string) => setText((was.current = words));

   const later = (script: string) => void (ready.current ? run(script) : waiting.current.push(script));
   const show = (data: string, replay = false) => later(`window.write(${JSON.stringify(data)}, ${replay})`);

   // The size this phone has room for, asked of the computer while the terminal is what the person looks at.
   // VI: Cỡ mà điện thoại này chứa được, xin máy tính khi terminal đang là thứ người dùng nhìn.
   const [room, setRoom] = useState<{ cols: number; rows: number }>();
   const [sized, setSized] = useState(false);
   const front = useFront();
   const isTop = useTop();
   const isCovered = useContext(Covered);
   const top = isTop && !isCovered;
   const lent = useRef(false);
   const wants = sized && online && alive && front && top && !asComputer;
   useEffect(() => {
      if (!wants) return;
      return () => {
         lent.current = false;
         void call(hostId, 'mobile.fitTerminal', ptyId).catch(() => {});
      };
   }, [hostId, ptyId, wants]);
   useEffect(() => {
      if (!wants || !room) return;
      let gone = false;
      const timer = setTimeout(
         () => void call<boolean>(hostId, 'mobile.fitTerminal', ptyId, room.cols, room.rows).then((on) => !gone && (lent.current = on), () => {}),
         SETTLE_MS
      );
      return () => {
         gone = true;
         clearTimeout(timer);
      };
   }, [hostId, ptyId, wants, room]);
   const type = (data: string) => void call(hostId, 'pty.write', ptyId, data).catch(() => {});
   // What the person types is answered at the end, so a terminal scrolled up goes back there. VI: Thứ người dùng gõ được đáp ở cuối, nên terminal đang cuộn lên thì về lại đó.
   const typed = (data: string) => {
      run('window.goTo()');
      type(data);
   };

   useEffect(() => {
      if (!online) return;
      // The whole screen again: at first, after a reconnect, and after the computer skipped output for a
      // slow connection. VI: Cả màn hình lần nữa: lúc đầu, sau khi kết nối lại, và sau khi máy tính bỏ qua output vì
      // VI: kết nối chậm.
      const load = () =>
         void call<{ alive: boolean; replay: string; parts?: Printed[]; cols: number; rows: number }>(hostId, 'pty.history', ptyId, true).then(
            ({ alive: on, replay, parts, cols, rows }) => {
               setAlive(on);
               setProblem('');
               setSized(!!parts);
               if (parts) later(`window.replay(${JSON.stringify(parts)}, ${cols}, ${rows}, ${loaded.current}, ${windows})`);
               else {
                  // Flowie Desktop up to 0.46.0. VI: Flowie Desktop tới bản 0.46.0.
                  show(loaded.current ? `\x1bc${replay}` : replay, true);
                  if (!toldOld.has(hostId)) toast(t('Update Flowie Desktop on {0} so its terminals fit this phone.', hostName(host)));
                  toldOld.add(hostId);
               }
               loaded.current = true;
            },
            // Cut off, it is read again once connected. VI: Bị ngắt giữa chừng thì được đọc lại khi có kết nối.
            (cause: Error) => cause instanceof LostAnswer || setProblem(t('Could not load the terminal: {0}', cause.message))
         );
      load();
      const unwatch = watch(hostId, 'pty', ptyId);
      const unlisten = listen(hostId, (channel, values) => {
         if (resynced(channel, values, `pty:${ptyId}`)) return load();
         if (values[0] !== ptyId) return;
         if (channel === 'ai:pty:data') show(String(values[1]));
         if (channel === 'ai:pty:size') {
            later(`window.size(${Number(values[1])}, ${Number(values[2])})`);
            // No phone holds it any more though this one did: the person at the computer took it back. VI: Không điện thoại nào còn giữ dù máy này vừa giữ: người ngồi ở máy tính đã lấy lại.
            if (values[3] == null && lent.current) {
               lent.current = false;
               takenBack();
               toast(t('The computer took its size back. Slide sideways, or choose “Fit to this phone” in the menu.'));
            }
         }
         if (channel === 'ai:pty:exit') {
            setAlive(false);
            show(`\r\n\x1b[2m[${t('the terminal has ended')}]\x1b[0m\r\n`);
         }
      });
      return () => {
         unwatch();
         unlisten();
      };
   }, [hostId, ptyId, online, windows]);

   const tap = (key: string, more?: Held) => {
      typed(press(key, { ...held, ...more }, app));
      setHeld(locked);
      // The line in the terminal may be another now, so the box no longer speaks of it. VI: Dòng lệnh trong terminal có thể đã khác, nên ô không còn nói về nó nữa.
      if (live) fill('');
   };
   const { emptied, heard } = useEmptied();
   const afterLetters = (act: () => void) => (bare || !focused ? act() : emptied(act));
   // With Ctrl or Alt down, a letter goes at once and never into the box. VI: Khi giữ Ctrl hoặc Alt, chữ gõ được gửi ngay và không vào ô.
   const change = (words: string) => {
      if (heard(words)) return;
      const before = was.current;
      const char = held.ctrl || held.alt ? typedChar(before, words) : undefined;
      if (char) {
         tap(char);
         return fill(live ? '' : before);
      }
      const news = live ? retyped(before, words) : '';
      fill(words);
      if (news) typed(news);
   };
   const add = (words: string) => (bare ? typed(words) : change(was.current + words));
   const switchLive = () => {
      // What waits in the box stays there to be sent, or goes along now. VI: Chữ đang chờ trong ô được gửi theo ngay khi bật.
      if (!live && was.current) typed(was.current);
      void setSettings({ terminalLive: !live });
      if (live) fill('');
   };
   // A command sent from the phone is kept here only once the terminal has shown it back, so a password never is.
   // VI: Lệnh gửi từ điện thoại chỉ được giữ ở đây khi terminal đã hiện lại nó, nên mật khẩu không bao giờ bị lưu.
   const send = (command: string) => {
      run('window.mark()');
      typed(`${command}\r`);
      const words = command.trim();
      if (words && words.length <= LONGEST_COMMAND) setTimeout(() => run(`window.echoed(${JSON.stringify(words)})`), 1500);
   };
   const submit = () => {
      if (bare) return typed('\r');
      if (live) typed('\r');
      else send(was.current);
      fill('');
   };
   const row = (key: string, more?: Held) => (live && !bare ? afterLetters(() => tap(key, more)) : tap(key, more));
   // One line goes into the box, to be read before Enter; several could run line by line, so the person is asked first.
   // VI: Một dòng thì vào ô, để đọc lại trước khi Enter; nhiều dòng có thể chạy lần lượt, nên hỏi trước.
   const paste = async () => {
      const words = await Clipboard.getStringAsync().catch(() => '');
      const lines = words.replace(/[\r\n]+$/, '').split(/\r\n|\r|\n/);
      if (!words) return toast(t('Nothing to paste.'));
      if (lines.length === 1) return add(lines[0]);
      question(t('Paste {0} lines?', lines.length), t('The terminal may run each line as it arrives.'), [
         { text: t('Cancel'), style: 'cancel' },
         { text: t('Paste'), onPress: () => {
            run(`window.paste(${JSON.stringify(words)})`);
            if (live) fill('');
         } },
      ]);
   };
   const [choosing, setChoosing] = useState(false);
   const active = useContext(InTile)?.active ?? true;
   const open = alive && online;
   const [focused, setFocused] = useState(false);
   useCaret(box, bare && open && active && top && !finding);
   // The keys the box has no use for. Letters come through the box, where the person's input method has put them together.
   // VI: Các phím mà ô nhập không dùng tới. Chữ cái đi qua ô nhập, nơi bộ gõ của người dùng đã ghép chúng lại.
   useKeysOf('terminal', bare && focused);
   // Nothing here writes into the box meanwhile: written late, it would bring back letters or lose them. VI: Trong lúc đó không gì ở đây ghi vào ô: ghi muộn thì chữ cũ hiện lại hoặc chữ mới mất.
   const hear = (step: { text: string } | HardKey) => {
      if ('key' in step && step.ctrl && step.shift && /^[cv]$/i.test(step.key)) return step.key.toLowerCase() === 'c' ? run('window.copySelection()') : void paste();
      const next = follow(was.current, step, app);
      was.current = next.was;
      if (next.send && open) typed(next.send);
   };
   // What waits in the box as a keyboard is connected goes along, as with Live. VI: Chữ đang chờ trong ô lúc bàn phím được nối thì gửi theo, như khi bật Trực tiếp.
   const wasBare = useRef(false);
   useEffect(() => {
      if (bare === wasBare.current) return;
      wasBare.current = bare;
      if (bare && !atOnce && was.current) typed(was.current);
      fill('');
   }, [bare]);
   const resize = (by: number) => void (whole ? setBigger(Math.min(MOST_BIGGER, Math.max(-MOST_SMALLER, bigger + by))) : setSettings({ terminalSize: Math.min(SIZES[1], Math.max(SIZES[0], size + by)) }));

   const keyOf = ([label, key, name, more, up]: (typeof KEYS)[number]) => (
      <Key key={label} label={label} name={name} disabled={!open} slide={up && { ...up, send: () => row(up.key) }} onPress={() => row(key, more)} onLongPress={key === 'Up' ? () => setHistory(true) : undefined} />
   );
   // In a narrow tile the keys move sideways under the finger, and this switch is among them, so the box has room for a command.
   // VI: Ở ô hẹp, hàng phím trượt ngang theo ngón tay và nút này nằm trong đó, để ô nhập đủ chỗ cho một lệnh.
   const tight = !side && across > 0 && across < LEAST_TILE;
   const liveSwitch = (
      <Pressable
         accessibilityRole="switch"
         accessibilityLabel={t('Send every letter at once')}
         accessibilityState={{ checked: live, disabled: !open }}
         disabled={!open}
         onPress={switchLive}
         style={{ minHeight: 44, paddingHorizontal: 10, borderRadius: 8, justifyContent: 'center', backgroundColor: live ? colors.primary : colors.subtle, opacity: open ? 1 : 0.5 }}
      >
         <Text maxFontSizeMultiplier={1.2} style={{ fontSize: 14, fontWeight: '500', color: live ? colors.onPrimary : colors.text }}>{t('Live')}</Text>
      </Pressable>
   );
   return (
      <View style={{ flex: 1 }} onLayout={({ nativeEvent }) => setAcross(nativeEvent.layout.width)}>
         <View style={{ flex: 1 }}>
            {settled && (
               <WebView
                  ref={view}
                  originWhitelist={['*']}
                  source={{ html }}
                  textZoom={100}
                  style={{ flex: 1, backgroundColor: colors.terminal }}
                  onMessage={(event: WebViewMessageEvent) => {
                     const message = JSON.parse(event.nativeEvent.data) as { type: string; data?: string; app?: boolean; by?: number; on?: boolean; at?: number; total?: number; cols?: number; rows?: number; command?: Ran } & Partial<Selection>;
                     if (message.type === 'ready') {
                        ready.current = true;
                        restyle();
                        widen();
                        for (const script of waiting.current.splice(0)) run(script);
                     }
                     if (message.type === 'room') setRoom({ cols: message.cols!, rows: message.rows! });
                     if (message.type === 'input' && message.data) type(message.data);
                     if (message.type === 'cursor') setApp(!!message.app);
                     if (message.type === 'selection') setSelection(message.on ? { top: message.top!, bottom: message.bottom! } : undefined);
                     if (message.type === 'link') setLink(message.data);
                     if (message.type === 'command') setRan(message.command);
                     if (message.type === 'commands') setMarked(!!message.on);
                     // The page tells of a tap late, when another tile may have been touched since. VI: Trang báo cú chạm muộn, lúc đó có thể ô khác đã được chạm.
                     if (message.type === 'tap' && active) giveCaret(box.current);
                     if (message.type === 'found') setFound({ at: message.at!, total: message.total! });
                     if (message.type === 'size') resize(message.by!);
                     if (message.type === 'echoed') void rememberCommand(hostId, message.data!);
                     if (message.type === 'copy' && message.data) copy(message.data);
                     if (message.type === 'screen') {
                        if (!message.data) return toast(t('Nothing on the screen to copy.'));
                        void Clipboard.setStringAsync(message.data).then(() => toast(t('Screen copied')));
                     }
                  }}
               />
            )}
            {selection && (
               // Above the selection and its handle, or below them when that is at the top; the room before it gives way when all is selected.
               // VI: Trên chỗ chọn và tay cầm của nó, hoặc dưới khi chỗ chọn ở sát đỉnh; khoảng trống phía trước co lại khi chọn tất cả.
               <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { alignItems: 'center', paddingBottom: 8 }]}>
                  <View pointerEvents="none" style={{ flexShrink: 1, height: selection.top > 88 ? selection.top - 84 : Math.max(0, selection.bottom) + 36 }} />
                  <View style={{ flexDirection: 'row', borderRadius: 12, overflow: 'hidden', backgroundColor: colors.primary, elevation: 6 }}>
                     {[
                        [t('Copy'), 'window.copySelection()'],
                        [t('Select line'), 'window.selectLine()'],
                        [t('Select all'), 'window.selectAll()'],
                     ].map(([name, script]) => (
                        <Pressable key={script} accessibilityRole="button" onPress={() => run(script)} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                           <Text style={{ color: colors.onPrimary, fontSize: 14, fontWeight: '500' }}>{name}</Text>
                        </Pressable>
                     ))}
                  </View>
               </View>
            )}
         </View>
         {finding ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 8, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
               <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 8, paddingHorizontal: 10, backgroundColor: colors.subtle }}>
                  <TextInput
                     autoFocus
                     accessibilityLabel={t('Find in output')}
                     value={query}
                     onChangeText={search}
                     onSubmitEditing={() => run('window.step(-1)')}
                     autoCapitalize="none"
                     autoCorrect={false}
                     placeholder={t('Find in output')}
                     placeholderTextColor={colors.muted}
                     style={{ flex: 1, minHeight: 44, fontFamily: MONO, fontSize: 14, color: colors.text }}
                  />
                  {!!query && <Text style={{ color: colors.muted, fontSize: 13 }}>{`${found.at}/${found.total}`}</Text>}
               </View>
               <IconButton name="ChevronUp" label={t('Previous match')} disabled={!found.total} onPress={() => run('window.step(-1)')} />
               <IconButton name="ChevronDown" label={t('Next match')} disabled={!found.total} onPress={() => run('window.step(1)')} />
               <Button variant="primary" label={t('Done')} onPress={closeFind} />
            </View>
         ) : (
            <View pointerEvents={bare ? 'none' : 'auto'} importantForAccessibility={bare ? 'no-hide-descendants' : 'auto'} style={bare ? { position: 'absolute', left: 0, right: 0, bottom: 0, opacity: 0 } : { borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
               {more && !bare && (
                  <View style={{ flexDirection: side ? 'row' : 'column', gap: 4, paddingTop: 4, paddingHorizontal: 4 }}>
                     <View style={{ flex: side ? 8 : undefined, flexDirection: 'row', gap: 4 }}>
                        {(['ctrl', 'alt'] as const).map((key) => (
                           <Key key={key} label={key} name={key === 'ctrl' ? 'Ctrl' : 'Alt'} on={held[key]} locked={locked[key]} disabled={!open} onPress={() => hold(key)} />
                        ))}
                        {MORE.map(keyOf)}
                     </View>
                     <View style={{ flex: side ? 8 : undefined, flexDirection: 'row', gap: 4 }}>
                        {SYMBOLS.map(([char, name]) => (
                           <Key key={char} label={char} name={name} disabled={!open} onPress={() => add(char)} />
                        ))}
                        <Key icon="History" name={w('Commands sent')} onPress={() => setHistory(true)} />
                        <Key label="paste" name={w('Paste')} disabled={!open} onPress={() => void paste()} />
                        <Key label="copy" name={w('Copy the screen')} onPress={() => run('window.screenText()')} />
                        <Key label="A−" name={w('Smaller letters')} disabled={whole ? bigger <= -MOST_SMALLER : size <= SIZES[0]} onPress={() => resize(-1)} />
                        <Key label="A+" name={w('Larger letters')} disabled={whole ? bigger >= MOST_BIGGER : size >= SIZES[1]} onPress={() => resize(1)} />
                     </View>
                     {marked && (
                        <View style={{ flex: side ? 4 : undefined, flexDirection: 'row', gap: 4 }}>
                           <Key label={t('↑ command')} name={w('Previous command')} onPress={() => run('window.jump(-1)')} />
                           <Key label={t('↓ command')} name={w('Next command')} onPress={() => run('window.jump(1)')} />
                        </View>
                     )}
                  </View>
               )}
               {/* A path stands after the letters sent live, so the box lets go of them: else a letter taken back in it would take back the path's.
                   VI: Đường dẫn đứng sau các chữ đã gửi trực tiếp, nên ô không giữ chúng nữa: nếu không, xoá một chữ trong ô sẽ xoá chữ của đường dẫn. */}
               <TerminalImages hostId={hostId} ptyId={ptyId} choosing={choosing} close={() => setChoosing(false)} arrived={() => (live || bare) && afterLetters(() => fill(''))} />
               {/* The same views either way, so turning the phone keeps what is typed. VI: Dù chiều nào cũng cùng các view, nên xoay máy vẫn giữ chữ đang gõ. */}
               <View style={{ flexDirection: side ? 'row' : 'column' }}>
               <View style={{ width: side ? '52%' : undefined, flexDirection: 'row', gap: 4, padding: 4 }}>
                  {tight ? (
                     <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ flexGrow: 4, flexBasis: 0 }} contentContainerStyle={{ gap: 4 }}>
                        <View style={{ flexDirection: 'row', gap: 4, width: KEYS.length * 44 }}>{KEYS.map(keyOf)}</View>
                        {liveSwitch}
                     </ScrollView>
                  ) : KEYS.map(keyOf)}
                  <Key icon="Image" name={w('Send images')} disabled={!open} onPress={() => setChoosing(canSendImages(hostId, ptyId))} />
                  {/* Lit while Ctrl or Alt is down too, as they are behind it. VI: Cũng sáng khi Ctrl hoặc Alt đang giữ, vì chúng nằm sau nút này. */}
                  <Key label="⋯" name={w('More keys')} on={more || !!held.ctrl || !!held.alt} onPress={() => setMore(!more)} />
               </View>
               <View style={side ? { flex: 1, flexDirection: 'row', gap: 4, padding: 4, paddingLeft: 0 } : { flexDirection: 'row', gap: 8, paddingHorizontal: 8, paddingBottom: 8 }}>
               {!tight && liveSwitch}
               <TextInput
                  key={bare ? 'bare' : 'box'}
                  ref={box}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  // iOS keeps its own keyboard away by itself beside a real one, and shows it again when that one goes. VI: iOS tự cất bàn phím ảo khi có bàn phím thật, và hiện lại khi bàn phím thật rời đi.
                  showSoftInputOnFocus={!bare || Platform.OS === 'ios'}
                  accessibilityLabel={t('Command')}
                  // The deletes of an empty box are for the terminal's own line. VI: Phím xoá ở ô trống là dành cho dòng lệnh của chính terminal.
                  onKeyPress={({ nativeEvent }) => {
                     const key = hardKey(nativeEvent);
                     if (key) hear(key);
                     else if (live && !bare && nativeEvent.key === 'Backspace' && !was.current) typed('\x7f');
                  }}
                  value={bare ? undefined : text}
                  onChangeText={bare ? (words) => hear({ text: words }) : change}
                  editable={open}
                  autoCapitalize="none"
                  autoCorrect={false}
                  submitBehavior="submit"
                  placeholder={alive ? (locked.ctrl || locked.alt || (live && !held.ctrl && !held.alt) ? t('Letters go at once') : held.ctrl || held.alt ? t('Type one letter') : t('Type a command')) : t('Session ended')}
                  placeholderTextColor={colors.muted}
                  onSubmitEditing={() => afterLetters(submit)}
                  style={{
                     flex: 1,
                     fontFamily: MONO,
                     fontSize: 14,
                     borderRadius: 8,
                     paddingHorizontal: 10,
                     color: colors.text,
                     minHeight: 44,
                     backgroundColor: colors.subtle,
                  }}
               />
               <Button variant="primary" label={t('Enter')} disabled={!open} onPress={() => afterLetters(submit)} />
               </View>
               </View>
            </View>
         )}
         <Sheet title={t('Commands sent')} open={history} close={() => setHistory(false)}>
            {sent.map((one) => (
               <View key={one.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 16 }}>
                  <View style={{ flex: 1 }}>
                     <Text numberOfLines={2} style={{ fontFamily: MONO, fontSize: 14, color: colors.text }}>
                        {one.text}
                     </Text>
                     <Text style={{ fontSize: 13, color: colors.muted }}>{ago(one.at)}</Text>
                  </View>
                  <Button
                     small
                     variant="secondary"
                     label={t('Insert')}
                     onPress={() => {
                        setHistory(false);
                        change(one.text);
                        closeFind();
                     }}
                  />
                  <Button
                     small
                     variant="secondary"
                     label={t('Run')}
                     disabled={!open}
                     onPress={() => {
                        setHistory(false);
                        send(one.text);
                     }}
                  />
               </View>
            ))}
            {sent.length ? (
               <Button variant="ghost" label={t('Clear history')} onPress={() => void clearCommands(hostId)} />
            ) : (
               <Text style={{ color: colors.muted, paddingHorizontal: 16, paddingVertical: 8 }}>{t('Commands you send from the box below are listed here.')}</Text>
            )}
         </Sheet>
         <Sheet title={!link ? '' : !/^https?:/i.test(link) ? link : isLocalAddress(link) ? t('Address on the computer') : t('Open this link?')} open={!!link} close={() => setLink(undefined)}>
            {!!link && (
               <View style={{ gap: 10, paddingHorizontal: 16 }}>
                  {/^https?:/i.test(link) ? (
                     <>
                        {/* The whole address, as the terminal's output is not to be trusted. VI: Cả địa chỉ, vì output của terminal không đáng tin. */}
                        <Text selectable style={{ fontFamily: MONO, fontSize: 14, lineHeight: 20, color: colors.text }}>
                           {link}
                        </Text>
                        {isLocalAddress(link) ? (
                           <Text style={{ color: colors.muted, fontSize: 14 }}>{t('Only opens on {0}', hostName(host))}</Text>
                        ) : (
                           <Button
                              wide
                              variant="primary"
                              label={t('Open on this phone')}
                              onPress={() => {
                                 setLink(undefined);
                                 openLink(link);
                              }}
                           />
                        )}
                     </>
                  ) : (
                     !!worktreeId && (
                        <Button
                           wide
                           variant="primary"
                           label={t('View file')}
                           onPress={() => {
                              setLink(undefined);
                              navigate({ name: 'file', hostId, worktreeId, ...fileAt(worktreeId, link)! });
                           }}
                        />
                     )
                  )}
                  <Button
                     wide
                     variant="secondary"
                     label={/^https?:/i.test(link) ? t('Copy') : t('Copy path')}
                     onPress={() => {
                        setLink(undefined);
                        copy(link);
                     }}
                  />
               </View>
            )}
         </Sheet>
         <Sheet
            title={t('Command')}
            open={!!ran}
            close={() => setRan(undefined)}
            footer={
               ran && (
                  <View style={{ gap: 8, paddingHorizontal: 16, paddingTop: 12 }}>
                     <Button
                        wide
                        variant="primary"
                        label={t('Give to an agent')}
                        onPress={() => {
                           setRan(undefined);
                           setGiving(ran);
                        }}
                     />
                     <View style={{ flexDirection: 'row', gap: 8 }}>
                        <Button wide variant="secondary" style={{ flex: 1 }} label={t('Copy output')} disabled={!ran.output} onPress={() => copy(ran.output)} />
                        {/* Not after a line half typed in the terminal: the two would run as one. VI: Không chạy khi terminal đang có dòng gõ dở: hai lệnh sẽ dính thành một. */}
                        <Button
                           wide
                           variant="secondary"
                           style={{ flex: 1 }}
                           label={t('Run again')}
                           disabled={!open || !canRunAgain(ran)}
                           onPress={() => {
                              if (!ran.idle || (live && text)) return toast(t('Run it again once the terminal waits at an empty prompt.'));
                              setRan(undefined);
                              send(ran.text);
                           }}
                        />
                     </View>
                  </View>
               )
            }
         >
            {ran && (
               <View style={{ gap: 10, paddingHorizontal: 16 }}>
                  <Text selectable style={{ fontFamily: MONO, fontSize: 14, lineHeight: 20, color: colors.text }}>{ran.text}</Text>
                  <Text style={{ fontSize: 14, lineHeight: 20, color: ran.ended === 'failed' ? colors.error : colors.muted }}>
                     {[ran.ended === 'failed' ? t('Failed, code {0}', ran.code) : ran.ended === 'stopped' ? t('Stopped with Ctrl C') : t('Finished'), ran.time].filter(Boolean).join(' · ')}
                  </Text>
                  <View style={{ borderRadius: 12, padding: 12, backgroundColor: colors.subtle }}>
                     {ran.output.length > MOST_SHOWN && <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('Only the end is shown. Copying takes all of it.')}</Text>}
                     <Text selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: ran.output ? colors.text : colors.muted }}>{ran.output.slice(-MOST_SHOWN) || t('It printed nothing.')}</Text>
                  </View>
               </View>
            )}
         </Sheet>
         {/* It waits in the message box of the chat, after what is there, to be read and sent by the person.
             VI: Nó nằm chờ trong ô nhập của chat, sau phần đang có, để người dùng đọc rồi tự gửi. */}
         <ChatPicker
            title={t('Give to an agent')}
            open={!!giving}
            close={() => setGiving(undefined)}
            none={t('No chat is open. Open one first.')}
            pick={(to, { chatId }) => giving && changeDraft(to, chatId!, (now) => ({ text: [now.text.trimEnd(), forAgent(giving)].filter(Boolean).join('\n\n') }))}
         />
         {(!!problem || !alive) && (
            <Text
               style={{ color: problem ? colors.error : colors.muted, textAlign: 'center', padding: 8, backgroundColor: colors.card }}
            >
               {problem || t('Session ended. Reopen it on your computer.')}
            </Text>
         )}
      </View>
   );
}
