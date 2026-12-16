// Flowie AI on the phone, after Orca's mobile app: pair with the computer by its QR code, see each
// worktree's chats and terminals with what needs you, chat with an agent and answer its permission
// requests, and watch or type into a terminal.
// VI: Flowie AI trên điện thoại, theo app mobile của Orca: ghép đôi với máy tính bằng mã QR, xem chat và terminal
// VI: của từng worktree cùng việc cần bạn, chat với agent và trả lời xin quyền, và xem hoặc gõ vào terminal.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
   ActivityIndicator,
   FlatList,
   Platform,
   Pressable,
   RefreshControl,
   SafeAreaView,
   ScrollView,
   StyleSheet,
   Text,
   TextInput,
   useColorScheme,
   View,
} from 'react-native';
import {
   forgetPairing,
   Link,
   loadPairing,
   pairingFrom,
   savePairing,
   type LinkStatus,
   type Pairing,
} from './link';
import type { ScrollViewInstance } from 'react-native';
import type { OverviewTab, OverviewWorktree } from './protocol';

type Record = {
   kind: string;
   id: string;
   text?: string;
   name?: string;
   input?: { [key: string]: unknown };
   toolName?: string;
   state?: string;
   result?: string;
   event?: string;
   worker?: string;
};
type Screen = { name: 'home' } | { name: 'chat'; tab: OverviewTab; worktree: string } | { name: 'terminal'; tab: OverviewTab };

const AGENT: { [agent: string]: string } = {
   claude: 'Claude Code',
   codex: 'Codex',
   antigravity: 'Antigravity',
};

function palette(dark: boolean) {
   return dark
      ? { bg: '#0b0b0c', card: '#17171a', text: '#ececee', muted: '#8d8d95', line: '#2a2a2f', accent: '#f2a03d', ok: '#3fb950', bad: '#f85149' }
      : { bg: '#ffffff', card: '#f4f4f6', text: '#17171a', muted: '#6b6b73', line: '#e2e2e6', accent: '#c26d00', ok: '#1a7f37', bad: '#cf222e' };
}

// Terminal output as plain lines: colours and cursor moves dropped. VI: Output terminal thành dòng chữ thường.
export function plainTerminal(text: string) {
   return text
      .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
      .replace(/\x1b[()][A-Z0-9]/g, '')
      .replace(/\x1b[=>78]/g, '')
      .replace(/\r+\n/g, '\n')
      .split('\n')
      .map((line) => line.split('\r').at(-1) ?? '')
      .slice(-400)
      .join('\n');
}

export function App() {
   const dark = useColorScheme() === 'dark';
   const colors = palette(dark);
   const [pairing, setPairing] = useState<Pairing | null | undefined>(undefined);
   const [status, setStatus] = useState<LinkStatus>('offline');
   const [screen, setScreen] = useState<Screen>({ name: 'home' });
   const [overview, setOverview] = useState<OverviewWorktree[]>([]);
   const link = useRef<Link | undefined>(undefined);
   const listeners = useRef(new Set<(channel: string, values: unknown[]) => void>());

   const refresh = useCallback(() => {
      void link.current?.call<OverviewWorktree[]>('mobile.overview').then(setOverview, () => {});
   }, []);

   const start = useCallback(
      (saved: Pairing, ticket?: string) => {
         link.current?.close();
         const made = new Link(
            saved,
            (channel, values) => {
               if (channel === 'ai:chat:state' || channel === 'ai:pty:exit') refresh();
               for (const listen of listeners.current) listen(channel, values);
            },
            (next, device) => {
               setStatus(next);
               if (next === 'online') {
                  if (device && device !== saved.device) void savePairing({ ...saved, device });
                  refresh();
               }
            }
         );
         link.current = made;
         return made.connect(ticket);
      },
      [refresh]
   );

   useEffect(() => {
      void loadPairing().then((saved) => {
         setPairing(saved ?? null);
         if (saved) void start(saved);
      });
      return () => link.current?.close();
   }, [start]);

   const listen = useCallback((handler: (channel: string, values: unknown[]) => void) => {
      listeners.current.add(handler);
      return () => void listeners.current.delete(handler);
   }, []);

   if (pairing === undefined) {
      return (
         <View style={[styles.center, { backgroundColor: colors.bg }]}>
            <ActivityIndicator />
         </View>
      );
   }

   if (!pairing || status === 'refused') {
      return (
         <PairScreen
            colors={colors}
            refused={status === 'refused'}
            onCode={async (code) => {
               const { pairing: made, ticket } = pairingFrom(code);
               const welcomed = await start(made, ticket);
               if (!welcomed) throw new Error('The computer refused this code. Make a new one.');
               await savePairing(made);
               setPairing(made);
            }}
         />
      );
   }

   const needs = overview.flatMap(({ tabs }) => tabs).filter(({ status: state }) => state === 'waiting').length;
   return (
      <SafeAreaView style={[styles.fill, { backgroundColor: colors.bg }]}>
         <StatusBar style={dark ? 'light' : 'dark'} />
         <View style={[styles.bar, { borderColor: colors.line }]}>
            {screen.name !== 'home' && (
               <Pressable onPress={() => setScreen({ name: 'home' })} hitSlop={12}>
                  <Text style={[styles.back, { color: colors.accent }]}>‹ Back</Text>
               </Pressable>
            )}
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
               {screen.name === 'home' ? pairing.name : screen.tab.label}
            </Text>
            <Text style={{ color: status === 'online' ? colors.ok : colors.muted }}>
               {status === 'online' ? '● online' : status === 'connecting' ? '… connecting' : '○ offline'}
            </Text>
         </View>
         {screen.name === 'home' && (
            <Home
               colors={colors}
               overview={overview}
               needs={needs}
               onRefresh={refresh}
               onOpen={(tab, worktree) =>
                  setScreen(tab.kind === 'chat' ? { name: 'chat', tab, worktree } : { name: 'terminal', tab })
               }
               onUnpair={async () => {
                  link.current?.close();
                  await forgetPairing();
                  setPairing(null);
               }}
            />
         )}
         {screen.name === 'chat' && link.current && (
            <ChatScreen colors={colors} link={link.current} tab={screen.tab} worktree={screen.worktree} listen={listen} />
         )}
         {screen.name === 'terminal' && link.current && (
            <TerminalScreen colors={colors} link={link.current} tab={screen.tab} listen={listen} />
         )}
      </SafeAreaView>
   );
}

type Colors = ReturnType<typeof palette>;

function PairScreen({ colors, refused, onCode }: { colors: Colors; refused: boolean; onCode: (code: string) => Promise<void> }) {
   const [permission, ask] = useCameraPermissions();
   const [pasted, setPasted] = useState('');
   const [problem, setProblem] = useState(refused ? 'This phone was revoked or refused. Pair it again.' : '');
   const busy = useRef(false);
   const use = (code: string) => {
      if (busy.current) return;
      busy.current = true;
      setProblem('');
      onCode(code)
         .catch((cause: Error) => setProblem(cause.message))
         .finally(() => (busy.current = false));
   };
   return (
      <SafeAreaView style={[styles.fill, { backgroundColor: colors.bg, padding: 20, gap: 14 }]}>
         <Text style={[styles.heading, { color: colors.text }]}>Pair with computer</Text>
         <Text style={{ color: colors.muted }}>
            On your computer open Flowie › AI Workspace › Mobile and scan the code. It works once and ends after 10 minutes.
         </Text>
         {permission?.granted ? (
            <CameraView
               style={styles.camera}
               barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
               onBarcodeScanned={({ data }) => use(data)}
            />
         ) : (
            <Pressable onPress={() => void ask()} style={[styles.button, { backgroundColor: colors.accent }]}>
               <Text style={styles.buttonText}>Use the camera</Text>
            </Pressable>
         )}
         <TextInput
            placeholder="…or paste flowie://pair?code=…"
            placeholderTextColor={colors.muted}
            value={pasted}
            onChangeText={setPasted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { color: colors.text, borderColor: colors.line }]}
         />
         <Pressable disabled={!pasted} onPress={() => use(pasted)} style={[styles.button, { backgroundColor: colors.card }]}>
            <Text style={{ color: colors.text }}>Pair</Text>
         </Pressable>
         {!!problem && <Text style={{ color: colors.bad }}>{problem}</Text>}
      </SafeAreaView>
   );
}

function Home({
   colors,
   overview,
   needs,
   onRefresh,
   onOpen,
   onUnpair,
}: {
   colors: Colors;
   overview: OverviewWorktree[];
   needs: number;
   onRefresh: () => void;
   onOpen: (tab: OverviewTab, worktree: string) => void;
   onUnpair: () => void;
}) {
   return (
      <ScrollView refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} />} contentContainerStyle={{ padding: 14, gap: 12 }}>
         {needs > 0 && (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.accent }]}>
               <Text style={{ color: colors.accent, fontWeight: '600' }}>{needs} need you</Text>
            </View>
         )}
         {!overview.length && <Text style={{ color: colors.muted }}>No open chats or terminals on the computer yet.</Text>}
         {overview.map((worktree) => (
            <View key={worktree.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.line }]}>
               <Text style={{ color: colors.text, fontWeight: '600' }}>{worktree.name}</Text>
               <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 6 }}>{worktree.repo}</Text>
               {worktree.tabs.map((tab) => (
                  <Pressable key={tab.id} onPress={() => onOpen(tab, worktree.id)} style={styles.row}>
                     <Text style={{ color: tab.status === 'waiting' ? colors.accent : tab.status === 'working' || tab.status === 'running' ? colors.ok : colors.muted }}>
                        {tab.status === 'waiting' ? '?' : tab.status === 'working' || tab.status === 'starting' ? '◐' : '●'}
                     </Text>
                     <Text style={{ color: colors.text, flex: 1 }} numberOfLines={1}>
                        {tab.kind === 'chat' ? AGENT[tab.agent ?? ''] ?? 'Chat' : 'Terminal'} · {tab.label}
                     </Text>
                     <Text style={{ color: colors.muted, fontSize: 12 }}>{tab.status}</Text>
                  </Pressable>
               ))}
            </View>
         ))}
         <Pressable onPress={onUnpair} style={{ padding: 12, alignItems: 'center' }}>
            <Text style={{ color: colors.bad }}>Unpair this phone</Text>
         </Pressable>
      </ScrollView>
   );
}

function ChatScreen({
   colors,
   link,
   tab,
   worktree,
   listen,
}: {
   colors: Colors;
   link: Link;
   tab: OverviewTab;
   worktree: string;
   listen: (handler: (channel: string, values: unknown[]) => void) => () => void;
}) {
   const [records, setRecords] = useState<Record[]>([]);
   const [state, setState] = useState<string>('idle');
   const [text, setText] = useState('');
   const chatId = tab.chatId!;
   useEffect(() => {
      void link
         .call<{ records: Record[]; status: string }>('chat.open', chatId, worktree, tab.agent ?? 'claude')
         .then(({ records: all, status }) => {
            setRecords(all);
            setState(status);
         }, () => {});
      return listen((channel, values) => {
         if (values[0] !== chatId) return;
         if (channel === 'ai:chat:state') setState((values[1] as { status: string }).status);
         if (channel === 'ai:chat:record') {
            const record = values[1] as Record;
            setRecords((before) => {
               const at = before.findIndex(({ id }) => id === record.id);
               return at >= 0 ? before.map((one, index) => (index === at ? record : one)) : [...before, record];
            });
         }
      });
   }, [chatId]);
   const approval = [...records].reverse().find((record) => record.kind === 'approval' && record.state === 'pending');
   const working = state === 'working' || state === 'starting' || state === 'waiting';
   return (
      <View style={styles.fill}>
         <FlatList
            data={records.filter((record) => ['user', 'text', 'tool', 'notice', 'orchestration'].includes(record.kind))}
            keyExtractor={(record) => record.id}
            contentContainerStyle={{ padding: 14, gap: 10 }}
            renderItem={({ item }) =>
               item.kind === 'user' ? (
                  <Text style={[styles.bubble, { backgroundColor: colors.card, color: colors.text }]}>{item.text}</Text>
               ) : item.kind === 'tool' ? (
                  <Text style={{ color: colors.muted, fontSize: 13 }} numberOfLines={1}>
                     ⚙ {item.name} {String(item.input?.command ?? item.input?.file_path ?? '')}
                  </Text>
               ) : item.kind === 'orchestration' ? (
                  <Text style={{ color: colors.muted }}>
                     {item.event === 'started' ? 'Started worker' : item.event === 'update' ? 'Update from worker' : 'Task from coordinator'} {item.worker}: {item.text}
                  </Text>
               ) : (
                  <Text style={{ color: item.kind === 'notice' ? colors.bad : colors.text }} selectable>
                     {item.text}
                  </Text>
               )
            }
         />
         {approval ? (
            <View style={[styles.card, { margin: 12, backgroundColor: colors.card, borderColor: colors.accent, gap: 8 }]}>
               <Text style={{ color: colors.text, fontWeight: '600' }}>
                  {approval.toolName === 'Bash' ? 'Run a command?' : approval.toolName === 'ExitPlanMode' ? 'Ready to start?' : `Use ${approval.toolName}?`}
               </Text>
               <Text style={{ color: colors.muted }} numberOfLines={6}>
                  {String(approval.input?.command ?? approval.input?.file_path ?? approval.input?.plan ?? '')}
               </Text>
               <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {(
                     [
                        ['allow', 'Allow'],
                        ['allow-session', 'Allow for this session'],
                        ['deny', 'Deny'],
                     ] as const
                  ).map(([decision, label]) => (
                     <Pressable
                        key={decision}
                        onPress={() => void link.call('chat.answer', chatId, approval.id, { decision }).catch(() => {})}
                        style={[styles.button, { backgroundColor: decision === 'allow' ? colors.accent : colors.bg }]}
                     >
                        <Text style={{ color: decision === 'allow' ? '#fff' : colors.text }}>{label}</Text>
                     </Pressable>
                  ))}
               </View>
            </View>
         ) : (
            <View style={[styles.composer, { borderColor: colors.line }]}>
               <TextInput
                  value={text}
                  onChangeText={setText}
                  placeholder={`Ask ${AGENT[tab.agent ?? ''] ?? 'the agent'}…`}
                  placeholderTextColor={colors.muted}
                  multiline
                  style={[styles.input, styles.fill, { color: colors.text, borderColor: colors.line }]}
               />
               {working && !text ? (
                  <Pressable onPress={() => void link.call('chat.stop', chatId).catch(() => {})} style={[styles.button, { backgroundColor: colors.bad }]}>
                     <Text style={styles.buttonText}>Stop</Text>
                  </Pressable>
               ) : (
                  <Pressable
                     disabled={!text.trim()}
                     onPress={() => {
                        const message = text.trim();
                        setText('');
                        void link.call('chat.message', chatId, message).catch(() => {});
                     }}
                     style={[styles.button, { backgroundColor: colors.accent }]}
                  >
                     <Text style={styles.buttonText}>Send</Text>
                  </Pressable>
               )}
            </View>
         )}
      </View>
   );
}

function TerminalScreen({
   colors,
   link,
   tab,
   listen,
}: {
   colors: Colors;
   link: Link;
   tab: OverviewTab;
   listen: (handler: (channel: string, values: unknown[]) => void) => () => void;
}) {
   const [output, setOutput] = useState('');
   const [alive, setAlive] = useState(true);
   const [text, setText] = useState('');
   const scroller = useRef<ScrollViewInstance>(null);
   const ptyId = tab.ptyId!;
   useEffect(() => {
      void link.call<{ alive: boolean; replay: string }>('pty.history', ptyId).then(({ alive: on, replay }) => {
         setAlive(on);
         setOutput(replay);
      }, () => {});
      return listen((channel, values) => {
         if (values[0] !== ptyId) return;
         if (channel === 'ai:pty:data') setOutput((before) => (before + String(values[1])).slice(-200_000));
         if (channel === 'ai:pty:exit') setAlive(false);
      });
   }, [ptyId]);
   const type = (data: string) => void link.call('pty.write', ptyId, data).catch(() => {});
   return (
      <View style={styles.fill}>
         <ScrollView ref={scroller} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })} style={{ backgroundColor: '#0b0b0c' }} contentContainerStyle={{ padding: 10 }}>
            <Text style={styles.mono} selectable>
               {plainTerminal(output)}
               {!alive && '\n[the terminal has ended]'}
            </Text>
         </ScrollView>
         <View style={[styles.keys, { borderColor: colors.line }]}>
            {(
               [
                  ['Ctrl-C', '\x03'],
                  ['Tab', '\t'],
                  ['Esc', '\x1b'],
                  ['↑', '\x1b[A'],
                  ['↓', '\x1b[B'],
               ] as const
            ).map(([label, data]) => (
               <Pressable key={label} onPress={() => type(data)} style={[styles.key, { backgroundColor: colors.card }]}>
                  <Text style={{ color: colors.text }}>{label}</Text>
               </Pressable>
            ))}
         </View>
         <View style={[styles.composer, { borderColor: colors.line }]}>
            <TextInput
               value={text}
               onChangeText={setText}
               placeholder="Type a command"
               placeholderTextColor={colors.muted}
               autoCapitalize="none"
               autoCorrect={false}
               onSubmitEditing={() => {
                  type(`${text}\r`);
                  setText('');
               }}
               style={[styles.input, styles.fill, styles.mono, { color: colors.text, borderColor: colors.line }]}
            />
            <Pressable
               onPress={() => {
                  type(`${text}\r`);
                  setText('');
               }}
               style={[styles.button, { backgroundColor: colors.accent }]}
            >
               <Text style={styles.buttonText}>Enter</Text>
            </Pressable>
         </View>
      </View>
   );
}

const styles = StyleSheet.create({
   fill: { flex: 1 },
   center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
   bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
   back: { fontSize: 16 },
   title: { flex: 1, fontSize: 16, fontWeight: '600' },
   heading: { fontSize: 22, fontWeight: '700' },
   camera: { height: 300, borderRadius: 12, overflow: 'hidden' },
   card: { borderWidth: 1, borderRadius: 12, padding: 12 },
   row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
   bubble: { alignSelf: 'flex-end', maxWidth: '85%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7, overflow: 'hidden' },
   composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10, borderTopWidth: StyleSheet.hairlineWidth },
   input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: Platform.OS === 'ios' ? 10 : 6, maxHeight: 140 },
   button: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center' },
   buttonText: { color: '#fff', fontWeight: '600' },
   mono: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12, color: '#ececee' },
   keys: { flexDirection: 'row', gap: 6, paddingHorizontal: 10, paddingTop: 8 },
   key: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
});
