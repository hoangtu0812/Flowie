// A terminal of the computer on the phone, after Orca's terminal webview: xterm draws what the terminal
// printed with its colours and cursor (the recent output first, then live data), and the person types
// through a key row (Esc, Tab, Ctrl, Ctrl-C, arrows) and a command box. The phone never resizes the
// computer's terminal: the desktop stays as it is, and the phone fits its view to its own width.
// VI: Terminal của máy tính trên điện thoại, theo webview terminal của Orca: xterm vẽ những gì terminal đã in với
// VI: màu và con trỏ (output gần đây trước, rồi dữ liệu trực tiếp), và người dùng gõ qua hàng phím (Esc, Tab, Ctrl,
// VI: Ctrl-C, mũi tên) và ô lệnh. Điện thoại không bao giờ đổi cỡ terminal của máy tính: desktop giữ nguyên, điện
// VI: thoại tự vừa theo bề rộng của nó.
import { useEffect, useRef, useState } from 'react';
import { PixelRatio, ScrollView, Text, TextInput, View } from 'react-native';
import { WebView as NativeWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { call, listen, resynced, useStore, watch } from './store';
import { XTERM_SCRIPT, XTERM_STYLE } from './terminal-engine.generated';
import { MONO, useColors } from './theme';
import { Button } from './ui';

const page = (background: string, foreground: string, fontSize: number) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>${XTERM_STYLE}
html,body{margin:0;height:100%;background:${background};overflow:hidden}
#t{position:absolute;inset:4px}
</style><script>${XTERM_SCRIPT}</script></head><body><div id="t"></div><script>
const term = new Terminal({ fontSize: ${fontSize}, fontFamily: 'monospace', cursorBlink: true, scrollback: 5000,
  theme: { background: '${background}', foreground: '${foreground}' }, convertEol: false });
term.open(document.getElementById('t'));
// Fits the view to the phone's width from one character's size. VI: Vừa khung theo bề rộng điện thoại từ cỡ một ký tự.
function fit() {
  const box = document.getElementById('t');
  const cell = term._core && term._core._renderService && term._core._renderService.dimensions.css.cell;
  const width = cell && cell.width ? cell.width : 6.6, height = cell && cell.height ? cell.height : 13;
  term.resize(Math.max(20, Math.floor(box.clientWidth / width)), Math.max(5, Math.floor(box.clientHeight / height)));
}
window.addEventListener('resize', fit); setTimeout(fit, 50);
window.write = (data) => term.write(data);
term.onData((data) => window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'input', data })));
window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready' }));
</script></body></html>`;

// The webview's class types predate React 19's; used through a plain component type.
// VI: Kiểu class của webview có trước React 19; dùng qua một kiểu component thường.
type WebViewHandle = { injectJavaScript: (script: string) => void };
const WebView = NativeWebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebViewHandle> }>;

const arrows: Record<string, string> = { '↑': 'Up arrow', '↓': 'Down arrow', '←': 'Left arrow', '→': 'Right arrow' };
const KEYS: [string, string][] = [
   ['Esc', '\x1b'],
   ['Tab', '\t'],
   ['Ctrl', ''],
   ['Ctrl-C', '\x03'],
   ['↑', '\x1b[A'],
   ['↓', '\x1b[B'],
   ['←', '\x1b[D'],
   ['→', '\x1b[C'],
];

export function Terminal({ hostId, ptyId }: { hostId: string; ptyId: string }) {
   const { colors } = useColors();
   const view = useRef<WebViewHandle>(null);
   const ready = useRef(false);
   const waiting = useRef<string[]>([]);
   const loaded = useRef(false);
   // The system's text size goes into xterm's own size: the webview's zoom would enlarge the letters but not
   // the rows xterm measured, and cut them. Kept for the screen's life, as a new page would start empty.
   // VI: Cỡ chữ hệ thống đi vào cỡ chữ của xterm: zoom của webview chỉ phóng chữ mà không phóng hàng xterm đã đo, nên
   // VI: chữ bị cắt. Giữ nguyên suốt đời màn hình, vì trang mới sẽ trống.
   const [fontSize] = useState(() => Math.round(11 * PixelRatio.getFontScale()));
   const online = useStore((state) => state.status[hostId] === 'online');
   const [alive, setAlive] = useState(true);
   const [problem, setProblem] = useState('');
   const [ctrl, setCtrl] = useState(false);
   const [text, setText] = useState('');

   const show = (data: string) => {
      if (!ready.current) {
         waiting.current.push(data);
         return;
      }
      view.current?.injectJavaScript(`window.write(${JSON.stringify(data)});true;`);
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
            (cause: Error) => setProblem(`Could not load the terminal: ${cause.message}`)
         );
      load();
      const unwatch = watch(hostId, 'pty', ptyId);
      const unlisten = listen(hostId, (channel, values) => {
         if (resynced(channel, values, `pty:${ptyId}`)) return load();
         if (values[0] !== ptyId) return;
         if (channel === 'ai:pty:data') show(String(values[1]));
         if (channel === 'ai:pty:exit') {
            setAlive(false);
            show('\r\n\x1b[2m[the terminal has ended]\x1b[0m\r\n');
         }
      });
      return () => {
         unwatch();
         unlisten();
      };
   }, [hostId, ptyId, online]);

   // Ctrl with a letter sends that control character. VI: Ctrl kèm một chữ gửi ký tự điều khiển tương ứng.
   const submit = () => {
      if (ctrl && text.length === 1 && /[a-z]/i.test(text)) {
         type(String.fromCharCode(text.toUpperCase().charCodeAt(0) - 64));
         setCtrl(false);
      } else {
         type(`${text}\r`);
      }
      setText('');
   };

   const open = alive && online;
   return (
      <View style={{ flex: 1 }}>
         <WebView
            ref={view}
            originWhitelist={['*']}
            source={{ html: page(colors.terminal, colors.terminalText, fontSize) }}
            textZoom={100}
            style={{ flex: 1, backgroundColor: colors.terminal }}
            onMessage={(event: WebViewMessageEvent) => {
               const message = JSON.parse(event.nativeEvent.data) as { type: string; data?: string };
               if (message.type === 'ready') {
                  ready.current = true;
                  for (const data of waiting.current.splice(0)) show(data);
               }
               if (message.type === 'input' && message.data) type(message.data);
            }}
         />
         <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
            contentContainerStyle={{ gap: 6, padding: 8 }}
         >
            {KEYS.map(([label, data]) =>
               label === 'Ctrl' ? (
                  <Button
                     key={label}
                     small
                     variant={ctrl ? 'primary' : 'outline'}
                     label={label}
                     selected={ctrl}
                     disabled={!open}
                     onPress={() => setCtrl(!ctrl)}
                  />
               ) : (
                  <Button
                     key={label}
                     small
                     label={label}
                     accessibilityLabel={arrows[label] ?? label}
                     disabled={!open}
                     onPress={() => type(data)}
                  />
               )
            )}
         </ScrollView>
         <View
            style={{
               flexDirection: 'row',
               gap: 8,
               padding: 10,
               backgroundColor: colors.card,
               borderTopWidth: 1,
               borderColor: colors.border,
            }}
         >
            <TextInput
               accessibilityLabel="Command"
               value={text}
               onChangeText={setText}
               editable={open}
               autoCapitalize="none"
               autoCorrect={false}
               placeholder={alive ? (ctrl ? 'Ctrl + letter, e.g. c' : 'Type a command') : 'Session ended'}
               placeholderTextColor={colors.muted}
               onSubmitEditing={submit}
               style={{
                  flex: 1,
                  fontFamily: MONO,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 8,
                  paddingHorizontal: 10,
                  color: colors.text,
                  minHeight: 44,
                  backgroundColor: colors.subtle,
               }}
            />
            <Button variant="primary" label="Enter" disabled={!open} onPress={submit} />
         </View>
         {(!!problem || !alive) && (
            <Text
               style={{ color: problem ? colors.error : colors.muted, textAlign: 'center', padding: 8, backgroundColor: colors.card }}
            >
               {problem || 'Session ended. Reopen it on your computer.'}
            </Text>
         )}
      </View>
   );
}
