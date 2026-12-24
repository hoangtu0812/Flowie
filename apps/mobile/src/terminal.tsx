// A terminal of the computer on the phone, after Orca's terminal webview: xterm draws what the terminal
// printed with its colours and cursor (the recent output first, then live data), and the person types
// through a key row (Ctrl and Alt held for the next key, Esc, Tab, arrows, paste, copy, letter size) and a command box. The phone never resizes the
// computer's terminal: the desktop stays as it is, and the phone fits its view to its own width.
// VI: Terminal của máy tính trên điện thoại, theo webview terminal của Orca: xterm vẽ những gì terminal đã in với
// VI: màu và con trỏ (output gần đây trước, rồi dữ liệu trực tiếp), và người dùng gõ qua hàng phím (Ctrl và Alt giữ cho
// VI: phím kế tiếp, Esc, Tab, mũi tên, dán, chép, cỡ chữ) và ô lệnh. Điện thoại không bao giờ đổi cỡ terminal của máy tính: desktop giữ nguyên, điện
// VI: thoại tự vừa theo bề rộng của nó.
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Alert, PixelRatio, Pressable, ScrollView, View } from 'react-native';
import { WebView as NativeWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { press, typedChar, type Held } from './keys';
import { call, listen, resynced, setSettings, toast, useStore, watch } from './store';
import { XTERM_SCRIPT, XTERM_STYLE } from './terminal-engine.generated';
import { Text, TextInput } from './text';
import { MONO, useColors } from './theme';
import { Button } from './ui';
import { t, w } from './words';

// The page is made once and then told what changes, as a new page would start empty. The font is loaded before xterm
// measures a letter with it.
// VI: Trang chỉ được tạo một lần rồi được báo những gì thay đổi, vì trang mới sẽ trống. Font được nạp trước khi xterm đo chữ
// VI: bằng font đó.
type Look = { background: string; foreground: string; fontSize: number };
const page = ({ background, foreground, fontSize }: Look) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>${XTERM_STYLE}
html,body{margin:0;height:100%;background:${background};overflow:hidden}
#t{position:absolute;inset:6px}
</style><script>${XTERM_SCRIPT}</script></head><body><div id="t"></div><script>
const say = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message));
const theme = (background, foreground) => ({ background, foreground, cursor: foreground, cursorAccent: background });
const term = new Terminal({ fontSize: ${fontSize}, lineHeight: 1.15, fontFamily: "'${MONO}', monospace", cursorBlink: true, scrollback: 5000,
  minimumContrastRatio: 4.5, theme: theme('${background}', '${foreground}'), convertEol: false });
// Fits the view to the phone's width from one character's size. VI: Vừa khung theo bề rộng điện thoại từ cỡ một ký tự.
function fit() {
  const box = document.getElementById('t');
  const cell = term._core && term._core._renderService && term._core._renderService.dimensions.css.cell;
  const width = cell && cell.width ? cell.width : 6.6, height = cell && cell.height ? cell.height : 13;
  term.resize(Math.max(20, Math.floor(box.clientWidth / width)), Math.max(5, Math.floor(box.clientHeight / height)));
}
let app = false;
window.write = (data) => term.write(data, () => {
  if (term.modes.applicationCursorKeysMode !== app) say({ type: 'cursor', app: (app = !app) });
});
window.paste = (text) => term.paste(text);
window.look = (background, foreground, fontSize) => {
  document.documentElement.style.background = document.body.style.background = background;
  term.options.theme = theme(background, foreground);
  term.options.fontSize = fontSize;
  setTimeout(fit, 50);
};
// What is on the screen now, a wrapped line as the one line it is. VI: Những gì đang hiện trên màn, dòng bị ngắt được nối lại.
window.screenText = () => {
  const { active } = term.buffer, lines = [];
  for (let at = active.viewportY; at < active.viewportY + term.rows; at += 1) {
    const line = active.getLine(at);
    if (!line) continue;
    if (line.isWrapped && lines.length) lines[lines.length - 1] += line.translateToString(true);
    else lines.push(line.translateToString(true));
  }
  say({ type: 'screen', data: lines.join('\\n').trimEnd() });
};
const start = () => {
  term.open(document.getElementById('t'));
  window.addEventListener('resize', fit); setTimeout(fit, 50);
  term.onData((data) => say({ type: 'input', data }));
  say({ type: 'ready' });
};
Promise.all([400, 700].map((weight) => document.fonts.load(weight + " 12px '${MONO}'"))).then(start, start);
</script></body></html>`;

// The webview's class types predate React 19's; used through a plain component type.
// VI: Kiểu class của webview có trước React 19; dùng qua một kiểu component thường.
type WebViewHandle = { injectJavaScript: (script: string) => void };
const WebView = NativeWebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebViewHandle> }>;

// The key row: what each key sends (keys.ts) and how a screen reader names it. VI: Hàng phím: mỗi phím gửi gì (keys.ts) và trình
// VI: đọc màn hình gọi nó là gì.
const KEYS: [label: string, key: string, name: string, held?: Held][] = [
   ['esc', 'Esc', w('Escape')],
   ['tab', 'Tab', 'Tab'],
   ['⇧tab', 'Tab', w('Shift Tab'), { shift: true }],
   ['^C', 'c', w('Ctrl C'), { ctrl: true }],
   ['↑', 'Up', w('Up arrow')],
   ['↓', 'Down', w('Down arrow')],
   ['←', 'Left', w('Left arrow')],
   ['→', 'Right', w('Right arrow')],
   ['home', 'Home', 'Home'],
   ['end', 'End', 'End'],
   ['pgup', 'PgUp', w('Page up')],
   ['pgdn', 'PgDn', w('Page down')],
];
const SIZES = [8, 22] as const;

function Key({ label, name, on, disabled, onPress }: { label: string; name: string; on?: boolean; disabled?: boolean; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         accessibilityRole="button"
         accessibilityLabel={t(name)}
         accessibilityState={{ selected: on, disabled: !!disabled }}
         disabled={disabled}
         onPress={onPress}
         style={({ pressed }) => ({
            minWidth: 44,
            height: 44,
            paddingHorizontal: 10,
            borderRadius: 8,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: on ? colors.primary : pressed ? colors.border : colors.subtle,
            opacity: disabled ? 0.5 : 1,
         })}
      >
         <Text style={{ fontFamily: MONO, fontSize: 14, color: on ? colors.onPrimary : colors.text }}>{label}</Text>
      </Pressable>
   );
}

export function Terminal({ hostId, ptyId }: { hostId: string; ptyId: string }) {
   const { colors } = useColors();
   const size = useStore((state) => state.settings.terminalSize);
   const view = useRef<WebViewHandle>(null);
   const ready = useRef(false);
   const waiting = useRef<string[]>([]);
   const loaded = useRef(false);
   // The system's text size goes into xterm's own size: the webview's zoom would enlarge the letters but not
   // the rows xterm measured, and cut them.
   // VI: Cỡ chữ hệ thống đi vào cỡ chữ của xterm: zoom của webview chỉ phóng chữ mà không phóng hàng xterm đã đo, nên
   // VI: chữ bị cắt.
   const look: Look = { background: colors.terminal, foreground: colors.terminalText, fontSize: Math.round(size * PixelRatio.getFontScale()) };
   const [html] = useState(() => page(look));
   const run = (script: string) => ready.current && view.current?.injectJavaScript(`${script};true;`);
   const restyle = () => run(`window.look(${JSON.stringify(look.background)},${JSON.stringify(look.foreground)},${look.fontSize})`);
   useEffect(() => void restyle(), [look.background, look.foreground, look.fontSize]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const [alive, setAlive] = useState(true);
   const [problem, setProblem] = useState('');
   // Ctrl and Alt stay down for the next key or letter. VI: Ctrl và Alt giữ cho phím hoặc chữ kế tiếp.
   const [held, setHeld] = useState<Held>({});
   const [app, setApp] = useState(false);
   const [text, setText] = useState('');

   const show = (data: string) => {
      if (!ready.current) {
         waiting.current.push(data);
         return;
      }
      run(`window.write(${JSON.stringify(data)})`);
   };
   const type = (data: string) => void call(hostId, 'pty.write', ptyId, data).catch(() => {});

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
               show(loaded.current ? `\x1bc${replay}` : replay);
               loaded.current = true;
            },
            (cause: Error) => setProblem(t('Could not load the terminal: {0}', cause.message))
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
      type(press(key, { ...held, ...more }, app));
      setHeld({});
   };
   // With Ctrl or Alt down, a letter goes at once and never into the box. VI: Khi giữ Ctrl hoặc Alt, chữ gõ được gửi ngay và không vào ô.
   const change = (words: string) => {
      const char = held.ctrl || held.alt ? typedChar(text, words) : undefined;
      if (!char) return setText(words);
      tap(char);
      setText(text);
   };
   const submit = () => {
      type(`${text}\r`);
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
         <WebView
            ref={view}
            originWhitelist={['*']}
            source={{ html }}
            textZoom={100}
            style={{ flex: 1, backgroundColor: colors.terminal }}
            onMessage={(event: WebViewMessageEvent) => {
               const message = JSON.parse(event.nativeEvent.data) as { type: string; data?: string; app?: boolean };
               if (message.type === 'ready') {
                  ready.current = true;
                  restyle();
                  for (const data of waiting.current.splice(0)) show(data);
               }
               if (message.type === 'input' && message.data) type(message.data);
               if (message.type === 'cursor') setApp(!!message.app);
               if (message.type === 'screen') {
                  if (!message.data) return toast(t('Nothing on the screen to copy.'));
                  void Clipboard.setStringAsync(message.data).then(() => toast(t('Screen copied')));
               }
            }}
         />
         <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
            contentContainerStyle={{ gap: 6, padding: 8 }}
         >
            {(['ctrl', 'alt'] as const).map((key) => (
               <Key key={key} label={key} name={key === 'ctrl' ? 'Ctrl' : 'Alt'} on={held[key]} disabled={!open} onPress={() => setHeld({ ...held, [key]: !held[key] })} />
            ))}
            {KEYS.map(([label, key, name, more]) => (
               <Key key={label} label={label} name={name} disabled={!open} onPress={() => tap(key, more)} />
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
               placeholder={alive ? (held.ctrl || held.alt ? t('Type one letter') : t('Type a command')) : t('Session ended')}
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
