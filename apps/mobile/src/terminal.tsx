// A terminal of the computer on the phone, after Orca's terminal webview: xterm draws what the terminal
// printed with its colours and cursor (the recent output first, then live data), and the person types
// through a key row (Ctrl and Alt held for the next key or locked by two taps, Esc, Tab, arrows, paste, copy, letter size) and a command box. The phone never resizes the
// computer's terminal: the desktop stays as it is, and the phone fits its view to its own width. What a finger does on
// the text (select, tap a link, find, pinch) is in terminal-page.ts; the menus and sheets for it are here (DTD-2079).
// VI: Terminal của máy tính trên điện thoại, theo webview terminal của Orca: xterm vẽ những gì terminal đã in với
// VI: màu và con trỏ (output gần đây trước, rồi dữ liệu trực tiếp), và người dùng gõ qua hàng phím (Ctrl và Alt giữ cho
// VI: phím kế tiếp hoặc khoá bằng hai lần chạm, Esc, Tab, mũi tên, dán, chép, cỡ chữ) và ô lệnh. Điện thoại không bao giờ đổi cỡ terminal của máy tính: desktop giữ nguyên, điện
// VI: thoại tự vừa theo bề rộng của nó. Những gì ngón tay làm trên chữ (chọn, chạm link, tìm, chụm) nằm ở
// VI: terminal-page.ts; menu và bảng của chúng nằm ở đây (DTD-2079).
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, PanResponder, PixelRatio, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { WebView as NativeWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { FileSheet, openFile, type OpenFile } from './file-sheet';
import { LostAnswer } from './link';
import { press, typedChar, type Held } from './keys';
import { openLink } from './links';
import { chooseWords } from './overlay';
import { isLocalAddress, TERM_LINK, underRoot } from './places';
import { call, clearCommands, hostName, listen, rememberCommand, resynced, setSettings, toast, useStore, watch } from './store';
import { XTERM_SCRIPT, XTERM_STYLE } from './terminal-engine.generated';
import { page, type Look } from './terminal-page';
import { Text, TextInput } from './text';
import { MONO, STATE, useColors } from './theme';
import { ago, Button, Icon, IconButton, Sheet } from './ui';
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
   ['⇧tab', 'Tab', w('Shift Tab'), { shift: true }],
   ['^C', 'c', w('Ctrl C'), { ctrl: true }],
   ['↑', 'Up', w('Up arrow'), undefined, { label: 'pgup', key: 'PgUp', name: w('Page up') }],
   ['↓', 'Down', w('Down arrow'), undefined, { label: 'pgdn', key: 'PgDn', name: w('Page down') }],
   ['←', 'Left', w('Left arrow'), undefined, { label: 'home', key: 'Home', name: 'Home' }],
   ['→', 'Right', w('Right arrow'), undefined, { label: 'end', key: 'End', name: 'End' }],
   ['home', 'Home', 'Home'],
   ['end', 'End', 'End'],
   ['pgup', 'PgUp', w('Page up')],
   ['pgdn', 'PgDn', w('Page down')],
];
const SIZES = [8, 22] as const;
const TWICE_MS = 350;

// `slide` is what a slide up on the key does: while the finger is up the key shows that, and lifting it there sends it. The row
// itself scrolls sideways, so the two never compete. A screen reader has it as an action of the key.
// VI: `slide` là việc của cú vuốt lên trên phím: khi ngón tay đang ở trên thì phím hiện điều đó, nhấc tay ở đó thì gửi. Hàng phím
// VI: cuộn ngang, nên hai cử chỉ không tranh nhau. Trình đọc màn hình có nó như một thao tác của phím.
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
   icon?: 'History';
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
      <View {...pan.panHandlers}>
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
               minWidth: 44,
               height: 44,
               paddingHorizontal: 10,
               borderRadius: 8,
               alignItems: 'center',
               justifyContent: 'center',
               backgroundColor: lit ? colors.primary : pressed ? colors.border : colors.subtle,
               opacity: disabled ? 0.5 : 1,
            })}
         >
            {!!slide && !slid && (
               <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: MONO, fontSize: 9, lineHeight: 11, color: colors.muted }}>
                  {slide.label}
               </Text>
            )}
            {icon ? <Icon name={icon} size={18} color={colors.text} /> : <Text style={{ fontFamily: MONO, fontSize: 14, color: ink }}>{slid ? slide?.label : label}</Text>}
            {locked && <View style={{ position: 'absolute', bottom: 5, width: 18, height: 3, borderRadius: 2, backgroundColor: ink }} />}
         </Pressable>
      </View>
   );
}

type Selection = { top: number; bottom: number };

// `worktreeId` is where a tapped file path is read from; the shared desk has none. VI: `worktreeId` là nơi đọc đường dẫn
// VI: file được chạm; Bàn chung không có.
export function Terminal({ hostId, ptyId, worktreeId, finding, closeFind }: { hostId: string; ptyId: string; worktreeId?: string; finding: boolean; closeFind: () => void }) {
   const { colors } = useColors();
   const size = useStore((state) => state.settings.terminalSize);
   const view = useRef<WebViewHandle>(null);
   const ready = useRef(false);
   const waiting = useRef<Parameters<typeof show>[]>([]);
   const loaded = useRef(false);
   // The system's text size goes into xterm's own size: the webview's zoom would enlarge the letters but not
   // the rows xterm measured, and cut them.
   // VI: Cỡ chữ hệ thống đi vào cỡ chữ của xterm: zoom của webview chỉ phóng chữ mà không phóng hàng xterm đã đo, nên
   // VI: chữ bị cắt.
   const look: Look = { background: colors.terminal, foreground: colors.terminalText, fontSize: Math.round(size * PixelRatio.getFontScale()), link: colors.link, done: STATE.done, failed: colors.error };
   const [html] = useState(() => page(ENGINE, look));
   const run = (script: string) => ready.current && view.current?.injectJavaScript(`${script};true;`);
   const restyle = () => run(`window.look(${[look.background, look.foreground, look.fontSize, look.link, look.done, look.failed].map((value) => JSON.stringify(value)).join()})`);
   useEffect(() => void restyle(), [look.background, look.foreground, look.fontSize, look.link]);
   // Back closes the keyboard but leaves xterm's text box focused, and Android would open it again at the next long press.
   // VI: Back đóng bàn phím nhưng ô chữ của xterm vẫn còn focus, và Android sẽ mở lại bàn phím ở lần giữ lâu kế tiếp.
   useEffect(() => {
      const closed = Keyboard.addListener('keyboardDidHide', () => run('document.activeElement.blur()'));
      return () => closed.remove();
   }, []);
   const [selection, setSelection] = useState<Selection>();
   useEffect(() => {
      chooseWords(!!selection);
      return () => chooseWords(false);
   }, [selection]);
   const [link, setLink] = useState<string>();
   const [file, setFile] = useState<OpenFile>();
   const [query, setQuery] = useState('');
   const [found, setFound] = useState({ at: 0, total: 0 });
   const [history, setHistory] = useState(false);
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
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
   const [app, setApp] = useState(false);
   const [text, setText] = useState('');

   const show = (data: string, replay = false) => {
      if (!ready.current) {
         waiting.current.push([data, replay]);
         return;
      }
      run(`window.write(${JSON.stringify(data)}, ${replay})`);
   };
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
         void call<{ alive: boolean; replay: string }>(hostId, 'pty.history', ptyId).then(
            ({ alive: on, replay }) => {
               setAlive(on);
               setProblem('');
               show(loaded.current ? `\x1bc${replay}` : replay, true);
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
         if (channel === 'ai:pty:exit') {
            setAlive(false);
            show(`\r\n\x1b[2m[${t('the terminal has ended')}]\x1b[0m\r\n`);
         }
      });
      return () => {
         unwatch();
         unlisten();
      };
   }, [hostId, ptyId, online]);

   const tap = (key: string, more?: Held) => {
      typed(press(key, { ...held, ...more }, app));
      setHeld(locked);
   };
   // With Ctrl or Alt down, a letter goes at once and never into the box. VI: Khi giữ Ctrl hoặc Alt, chữ gõ được gửi ngay và không vào ô.
   const change = (words: string) => {
      const char = held.ctrl || held.alt ? typedChar(text, words) : undefined;
      if (!char) return setText(words);
      tap(char);
      setText(text);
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
      send(text);
      setText('');
   };
   // One line goes into the box, to be read before Enter; several could run line by line, so the person is asked first.
   // VI: Một dòng thì vào ô, để đọc lại trước khi Enter; nhiều dòng có thể chạy lần lượt, nên hỏi trước.
   const paste = async () => {
      const words = await Clipboard.getStringAsync().catch(() => '');
      const lines = words.replace(/[\r\n]+$/, '').split(/\r\n|\r|\n/);
      if (!words) return toast(t('Nothing to paste.'));
      if (lines.length === 1) return setText((now) => now + lines[0]);
      Alert.alert(t('Paste {0} lines?', lines.length), t('The terminal may run each line as it arrives.'), [
         { text: t('Cancel'), style: 'cancel' },
         { text: t('Paste'), onPress: () => run(`window.paste(${JSON.stringify(words)})`) },
      ]);
   };
   const resize = (by: number) => void setSettings({ terminalSize: Math.min(SIZES[1], Math.max(SIZES[0], size + by)) });

   const open = alive && online;
   return (
      <View style={{ flex: 1 }}>
         <View style={{ flex: 1 }}>
            <WebView
               ref={view}
               originWhitelist={['*']}
               source={{ html }}
               textZoom={100}
               style={{ flex: 1, backgroundColor: colors.terminal }}
               onMessage={(event: WebViewMessageEvent) => {
                  const message = JSON.parse(event.nativeEvent.data) as { type: string; data?: string; app?: boolean; by?: number; on?: boolean; at?: number; total?: number } & Partial<Selection>;
                  if (message.type === 'ready') {
                     ready.current = true;
                     restyle();
                     for (const data of waiting.current.splice(0)) show(...data);
                  }
                  if (message.type === 'input' && message.data) type(message.data);
                  if (message.type === 'cursor') setApp(!!message.app);
                  if (message.type === 'selection') setSelection(message.on ? { top: message.top!, bottom: message.bottom! } : undefined);
                  if (message.type === 'link') setLink(message.data);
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
                           <Text style={{ color: colors.onPrimary, fontSize: 15, fontWeight: '500' }}>{name}</Text>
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
                     style={{ flex: 1, minHeight: 44, fontFamily: MONO, fontSize: 15, color: colors.text }}
                  />
                  {!!query && <Text style={{ color: colors.muted, fontSize: 13 }}>{`${found.at}/${found.total}`}</Text>}
               </View>
               <IconButton name="ChevronUp" label={t('Previous match')} disabled={!found.total} onPress={() => run('window.step(-1)')} />
               <IconButton name="ChevronDown" label={t('Next match')} disabled={!found.total} onPress={() => run('window.step(1)')} />
               <Button variant="primary" label={t('Done')} onPress={closeFind} />
            </View>
         ) : (
            <>
            <ScrollView
               horizontal
               showsHorizontalScrollIndicator={false}
               keyboardShouldPersistTaps="handled"
               style={{ flexGrow: 0, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
               contentContainerStyle={{ gap: 6, padding: 8 }}
            >
               <Key icon="History" name={w('Commands sent')} onPress={() => setHistory(true)} />
               {(['ctrl', 'alt'] as const).map((key) => (
                  <Key key={key} label={key} name={key === 'ctrl' ? 'Ctrl' : 'Alt'} on={held[key]} locked={locked[key]} disabled={!open} onPress={() => hold(key)} />
               ))}
               {KEYS.map(([label, key, name, more, up]) => (
                  <Key
                     key={label}
                     label={label}
                     name={name}
                     disabled={!open}
                     slide={up && { ...up, send: () => tap(up.key) }}
                     onPress={() => tap(key, more)}
                     onLongPress={key === 'Up' ? () => setHistory(true) : undefined}
                  />
               ))}
               <Key label="paste" name={w('Paste')} disabled={!open} onPress={() => void paste()} />
               <Key label="copy" name={w('Copy the screen')} onPress={() => run('window.screenText()')} />
               <Key label="A−" name={w('Smaller letters')} disabled={size <= SIZES[0]} onPress={() => resize(-1)} />
               <Key label="A+" name={w('Larger letters')} disabled={size >= SIZES[1]} onPress={() => resize(1)} />
            </ScrollView>
            <View
               style={{
                  flexDirection: 'row',
                  gap: 8,
                  paddingHorizontal: 8,
                  paddingBottom: 8,
                  backgroundColor: colors.card,
               }}
            >
               <TextInput
                  accessibilityLabel={t('Command')}
                  value={text}
                  onChangeText={change}
                  editable={open}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={alive ? (locked.ctrl || locked.alt ? t('Every letter goes at once') : held.ctrl || held.alt ? t('Type one letter') : t('Type a command')) : t('Session ended')}
                  placeholderTextColor={colors.muted}
                  onSubmitEditing={submit}
                  style={{
                     flex: 1,
                     fontFamily: MONO,
                     fontSize: 15,
                     borderRadius: 8,
                     paddingHorizontal: 10,
                     color: colors.text,
                     minHeight: 44,
                     backgroundColor: colors.subtle,
                  }}
               />
               <Button variant="primary" label={t('Enter')} disabled={!open} onPress={submit} />
            </View>
            </>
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
                        setText(one.text);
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
                              openFile(hostId, worktreeId, underRoot(worktreeId, link.replace(/(:\d+)+$/, '')), setFile);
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
         <FileSheet file={file} close={() => setFile(undefined)} />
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
