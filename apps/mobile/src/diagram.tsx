// A Mermaid diagram in a chat (DTD-2045). A page with the library, and no way out to the network, draws it once; after that
// only the finished picture is shown. A tap opens it large, where two fingers zoom. What is not a diagram shows its source.
// VI: Sơ đồ Mermaid trong chat (DTD-2045). Một trang có thư viện, không có đường ra mạng, vẽ nó một lần; sau đó chỉ hiện ảnh
// VI: đã vẽ. Chạm để mở lớn, dùng hai ngón để phóng to. Thứ không phải sơ đồ thì hiện mã nguồn.
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as NativeWebView, type WebViewProps } from 'react-native-webview';
import { Cover } from './cover';
import { MERMAID_SCRIPT } from './diagram-engine.generated';
import { Pressable } from './press';
import { Text } from './text';
import { useColors } from './theme';
import { usePanel } from './overlay';
import { IconButton } from './ui';
import { t } from './words';

const WebView = NativeWebView as unknown as React.ComponentType<WebViewProps>;
const MOST_SOURCE = 50_000;
type Drawn = { svg: string; width: number; height: number };
// By theme and source, so a row that scrolls back is not drawn again. VI: Theo theme và mã nguồn, để dòng cuộn trở lại không phải vẽ lại.
const drawn = new Map<string, Drawn | 'failed'>();

const RULES = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'unsafe-inline'">`;
// `<` never ends the script early. VI: `<` không bao giờ kết thúc sớm thẻ script.
const quoted = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');

// The settings are Desktop's (diagram-page.ts). VI: Thiết lập giống Desktop (diagram-page.ts).
const engine = (code: string, dark: boolean) => `<!doctype html><html><head>${RULES}<script>${MERMAID_SCRIPT}</script></head><body><script>
(async () => {
  const code = ${quoted(code)};
  const say = (value) => window.ReactNativeWebView.postMessage(JSON.stringify(value));
  try {
    mermaid.initialize({ startOnLoad: false, theme: ${dark ? "'dark'" : "'default'"}, securityLevel: 'strict', suppressErrorRendering: true,
      fontFamily: 'system-ui, sans-serif', themeCSS: 'foreignObject p { margin: 0; } foreignObject * { box-sizing: border-box; }',
      secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering', 'dompurifyConfig', 'themeCSS'] });
    const { svg } = await mermaid.render('d1', code).catch((problem) => {
      if (!code.includes(';')) throw problem;
      return mermaid.render('d2', code.replaceAll(';', '#59;'));
    });
    const root = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg');
    const size = (root.getAttribute('viewBox') || '').trim().split(/[\\s,]+/).map(Number);
    if (!(size[2] > 0 && size[3] > 0)) throw new Error('no size');
    root.setAttribute('width', size[2]); root.setAttribute('height', size[3]); root.removeAttribute('style');
    say({ svg: new XMLSerializer().serializeToString(root), width: size[2], height: size[3] });
  } catch { say('failed'); }
})();
</script></body></html>`;

// The picture alone, with no script in the page. VI: Chỉ có ảnh, trang không có script nào.
const picture = ({ svg }: Drawn, zoom: boolean) => `<!doctype html><html><head>${RULES.replace("; script-src 'unsafe-inline'", '')}
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=${zoom ? 8 : 1}${zoom ? '' : ',user-scalable=no'}">
<style>html,body{margin:0;height:100%}body{display:flex;align-items:center;justify-content:center}img{max-width:100%;max-height:100%}</style></head>
<body><img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}"></body></html>`;

export function Diagram({ code, source }: { code: string; source: ReactNode }) {
   const { colors, dark } = useColors();
   const { height: tall } = useWindowDimensions();
   const key = `${dark}:${code}`;
   const [, redraw] = useState(0);
   const [wide, setWide] = useState(0);
   const [open, setOpen] = useState(false);
   usePanel(open);
   const done = code.length > MOST_SOURCE ? 'failed' : drawn.get(key);
   if (done === 'failed') return source;
   const page = { originWhitelist: ['about:blank'], setSupportMultipleWindows: false, style: { flex: 1, backgroundColor: 'transparent' } };
   if (!done) {
      return (
         <View accessible accessibilityLabel={t('Drawing the diagram')} style={{ height: 120, borderRadius: 12, backgroundColor: colors.subtle, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={colors.muted} />
            {/* Laid out at a real size, since Mermaid measures its words. VI: Có kích thước thật, vì Mermaid đo chữ. */}
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0 }}>
               <WebView
                  {...page}
                  key={key}
                  source={{ html: engine(code, dark) }}
                  onMessage={({ nativeEvent }) => {
                     drawn.set(key, JSON.parse(nativeEvent.data) as Drawn | 'failed');
                     redraw((now) => now + 1);
                  }}
                  onError={() => {
                     drawn.set(key, 'failed');
                     redraw((now) => now + 1);
                  }}
               />
            </View>
         </View>
      );
   }
   const height = Math.min((Math.min(wide, done.width) * done.height) / done.width, tall * 0.6);
   return (
      <>
         <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={t('Diagram')}
            accessibilityHint={t('Opens it large')}
            onPress={() => setOpen(true)}
            onLayout={({ nativeEvent }) => setWide(nativeEvent.layout.width)}
         >
            <View pointerEvents="none" style={{ height: Math.max(height, 40) }}>
               {!!wide && <WebView {...page} javaScriptEnabled={false} scrollEnabled={false} source={{ html: picture(done, false) }} />}
            </View>
         </Pressable>
         <Modal visible={open} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
            {/* A tile on a tablet has no safe edges of its own; this covers the whole screen, so it measures them again.
                VI: Ô trên máy tính bảng không có lề an toàn riêng; phần này phủ cả màn hình nên đo lại. */}
            <SafeAreaProvider>
               <Large close={() => setOpen(false)}>
                  <WebView {...page} javaScriptEnabled={false} scalesPageToFit setBuiltInZoomControls setDisplayZoomControls={false} source={{ html: picture(done, true) }} />
               </Large>
            </SafeAreaProvider>
            <Cover />
         </Modal>
      </>
   );
}

function Large({ close, children }: { close: () => void; children: ReactNode }) {
   const { colors } = useColors();
   const { top, right, bottom, left } = useSafeAreaInsets();
   return (
      <View style={{ flex: 1, backgroundColor: colors.page, paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left }}>
         <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 }}>
            <Text style={{ flex: 1, paddingLeft: 8, color: colors.text, fontSize: 17, fontWeight: '600' }}>{t('Diagram')}</Text>
            <IconButton name="X" label={t('Close')} onPress={close} />
         </View>
         {children}
      </View>
   );
}
