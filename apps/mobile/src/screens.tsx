// The phone app's screens: pairing a computer, a chat, a terminal, and settings.
// VI: Các màn của app điện thoại: ghép đôi máy tính, một chat, một terminal, và cài đặt.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform, ScrollView, View } from 'react-native';
import { expo } from '../app.json';
import { Chat } from './chat';
import { useMove } from './chat-move';
import { useSpot } from './desks';
import { asText, clearErrors, errors, shareErrors } from './errors';
import { statusColor, statusLine } from './hosts';
import { ChatButton } from './home';
import { useHardKeyboard } from './keyboard';
import { LOCK_AFTER, turnLock } from './lock';
import { Markdown } from './markdown';
import { DESK } from './places';
import { Pressable } from './press';
import { checkUpdate, downloadInBrowser, forget, hostName, installUpdate, navigate, pair, reconnect, rename, setSettings, showHost, toast, useSide, useStore } from './store';
import { Terminal } from './terminal';
import { Text, TextInput } from './text';
import { themeOf } from './palette';
import { MONO, STATE, useColors } from './theme';
import { AddWorker, Crew } from './crew';
import { question } from './question';
import { ago, Button, Chip, Connection, Disclosure, Dot, Empty, Group, Icon, IconButton, OptionRow, Screen, Section, Segments, Sheet, SheetRow, Toggle } from './ui';
import { language, locale, t } from './words';

// ---- Pairing. VI: Ghép đôi.

export function Pair({ code: given = '' }: { code?: string }) {
   const { colors } = useColors();
   const [permission, ask, look] = useCameraPermissions();
   // Android no longer asks once the camera was refused twice: only its settings turn it on, and coming back looks again.
   // VI: Android không hỏi nữa khi camera đã bị từ chối hai lần: chỉ bật được trong cài đặt, và khi quay lại thì xem lại quyền.
   const blocked = !!permission && !permission.granted && !permission.canAskAgain;
   useEffect(() => {
      const front = AppState.addEventListener('change', (now) => now === 'active' && void look());
      return () => front.remove();
   }, []);
   const first = useStore((state) => state.stack[0].name === 'pair');
   const [code, setCode] = useState(given);
   const [problem, setProblem] = useState('');
   const [busy, setBusy] = useState(false);
   const lock = useRef(false);
   const use = (value: string) => {
      if (lock.current || !value.trim()) return;
      lock.current = true;
      setBusy(true);
      setProblem('');
      void pair(value)
         .then(({ hostId, problem: why }) => {
            if (hostId) showHost(hostId);
            else setProblem(why ?? '');
         })
         .finally(() => {
            lock.current = false;
            setBusy(false);
         });
   };
   return (
      // The first screen of a phone with no computer offers the chat between people, which needs none, and the settings, for its language.
      // VI: Màn đầu tiên trên điện thoại chưa có máy tính nào có nút Chat với đồng nghiệp, vì chat không cần máy tính, và nút Cài đặt, để chọn ngôn ngữ.
      <Screen right={first && <><ChatButton /><IconButton name="Settings" label={t('Settings')} onPress={() => navigate({ name: 'settings' })} /></>}>
         <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
            <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('Work with the agents on your computer from here. End-to-end encrypted: only paired devices can connect.')}</Text>
            <Section>{t('On your computer')}</Section>
            <Group>
               {[t('Open Flowie → AI Workspace → Mobile.'), t('Choose Local network or Tailscale.'), t('Show the one-time QR code.')].map(
                  (step, index) => (
                     <View
                        key={step}
                        style={{
                           flexDirection: 'row',
                           gap: 12,
                           padding: 16,
                           borderTopWidth: index ? 1 : 0,
                           borderColor: colors.border,
                        }}
                     >
                        <Text style={{ color: colors.muted, fontSize: 16, lineHeight: 22 }}>{index + 1}</Text>
                        <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: colors.text }}>{step}</Text>
                     </View>
                  )
               )}
            </Group>
            {permission?.granted ? (
               <View style={{ height: 280, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.terminal }}>
                  <CameraView
                     style={{ flex: 1 }}
                     barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                     onBarcodeScanned={({ data }) => use(data)}
                  />
               </View>
            ) : (
               <>
                  <Button wide variant="primary" label={blocked ? t('Open settings') : t('Scan QR code')} onPress={() => void (blocked ? Linking.openSettings() : ask())} />
                  {blocked && (
                     <Text prose style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('The camera is off for Flowie AI. Allow it in the phone’s settings to scan, or paste the code below.')}</Text>
                  )}
               </>
            )}
            <Section>{t('Or paste a pairing code')}</Section>
            <TextInput
               accessibilityLabel={t('Pairing code')}
               value={code}
               onChangeText={setCode}
               autoCapitalize="none"
               autoCorrect={false}
               placeholder="flowie://pair?code=…"
               placeholderTextColor={colors.muted}
               style={{
                  borderWidth: 1,
                  borderColor: problem ? STATE.failed : colors.border,
                  borderRadius: 12,
                  paddingHorizontal: 14,
                  minHeight: 48,
                  backgroundColor: colors.card,
                  color: colors.text,
                  fontSize: 16,
               }}
            />
            {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 14, lineHeight: 20 }}>{problem}</Text>}
            <Button
               wide
               variant="primary"
               label={busy ? t('Pairing…') : t('Pair computer')}
               busy={busy}
               disabled={!code.trim()}
               onPress={() => use(code)}
            />
            <Text prose style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Valid for 10 minutes. Never share this code. The computer can revoke access at any time.')}</Text>
            <Disclosure label={t('Trouble connecting?')}>
               <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>{t('Use the same Wi-Fi or enable Tailscale. Allow Flowie through the firewall. Generate a fresh code if the previous one was used or expired.')}</Text>
            </Disclosure>
         </ScrollView>
      </Screen>
   );
}

// What can be done with a paired computer: its name on this phone, trying the link again, and forgetting it.
// VI: Những gì làm được với một máy đã ghép: tên của nó trên điện thoại này, thử kết nối lại, và quên máy.
function HostMenu({ hostId, open, close }: { hostId?: string; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const [name, setName] = useState<string>();
   useEffect(() => setName(undefined), [open]);
   const save = () => {
      if (host && name !== undefined) void rename(host.id, name);
      close();
   };
   const remove = () => {
      close();
      if (!host) return;
      question(t('Forget {0}?', hostName(host)), t('This removes the pairing key. Scan a new code to reconnect.'), [
         { text: t('Cancel'), style: 'cancel' },
         {
            text: t('Forget'),
            style: 'destructive',
            onPress: () => void forget(host.id),
         },
      ]);
   };
   return (
      <Sheet title={host ? hostName(host) : ''} open={open && !!host} close={close}>
         {host && (
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{(host.label ? host.name + ' · ' : '') + t('Paired {0}', new Date(host.pairedAt).toLocaleDateString(locale()))}</Text>
               {name === undefined ? (
                  <Group>
                     <SheetRow icon={<Icon name="Pencil" color={colors.text} />} label={t('Rename')} onPress={() => setName(hostName(host))} />
                     <SheetRow
                        icon={<Icon name="RefreshCw" color={colors.text} />}
                        label={t('Reconnect')}
                        onPress={() => {
                           close();
                           reconnect(host.id);
                        }}
                     />
                     <SheetRow icon={<Icon name="X" color={colors.error} />} label={t('Forget…')} ink={colors.error} onPress={remove} />
                  </Group>
               ) : (
                  <>
                     <TextInput
                        autoFocus
                        accessibilityLabel={t('Computer name')}
                        value={name}
                        onChangeText={setName}
                        onSubmitEditing={save}
                        placeholder={host.name}
                        placeholderTextColor={colors.muted}
                        style={{ minHeight: 48, paddingHorizontal: 14, borderRadius: 12, fontSize: 16, color: colors.text, backgroundColor: colors.card }}
                     />
                     <Button wide variant="primary" label={t('Save')} onPress={save} />
                  </>
               )}
            </View>
         )}
      </Sheet>
   );
}

// ---- What is open on a desk. VI: Những gì đang mở trên một bàn.

// A chat, with the ones that work for it above its messages. VI: Một chat, với các chat làm việc cho nó ở trên các tin nhắn.
export function Session({ hostId, worktreeId, tabId }: { hostId: string; worktreeId: string; tabId?: string }) {
   const route = useMemo(() => ({ name: 'session' as const, hostId, worktreeId, tabId }), [hostId, worktreeId, tabId]);
   const spot = useSpot(route);
   // A chat opened from a notification may have no tab any more: it still opens. VI: Chat mở từ thông báo có thể không còn tab: vẫn mở được.
   const chatId = tabId ?? spot?.row.chatId;
   const view = useStore((state) => state.homes[hostId]);
   const [adding, setAdding] = useState(false);
   const lead = spot?.lead && spot.row.of;
   const move = useMove({ hostId, chatId, worktreeId: spot?.row.tree ?? worktreeId, title: spot?.row.title ?? t('Chat'), before: lead ? t('Worker of {0}', lead) : undefined, near: spot?.row.near });
   return (
      <Screen page subtitle={move.tag} menu={view?.crew && chatId ? [{ icon: 'Network', label: t('Add a worker'), onPress: () => setAdding(true) }] : []}>
         <Connection hostId={hostId} />
         {!!spot?.row.crew.length && <Crew hostId={hostId} lead={spot.row} add={() => setAdding(true)} />}
         {!!chatId && <AddWorker hostId={hostId} chatId={chatId} title={spot?.row.title ?? t('Chat')} worktreeId={worktreeId} open={adding} close={() => setAdding(false)} />}
         {chatId ? <Chat key={chatId} hostId={hostId} chatId={chatId} worktreeId={move.at} agent={spot?.row.agent} told={move.told} strip={move.strip} closed={move.gone} /> : <Empty title={t('No chats in this worktree')}>{t('Tap + to open one.')}</Empty>}
         {move.sheet}
      </Screen>
   );
}

export function TerminalScreen({ hostId, ptyId }: { hostId: string; ptyId: string }) {
   const [finding, setFinding] = useState(false);
   // Upright the terminal takes the phone's size; on its side the computer's whole width can be read, so that is kept. Each way has its own choice.
   // VI: Khi dựng đứng, terminal theo cỡ điện thoại; khi nằm ngang thì đọc được trọn bề rộng của máy tính nên giữ nguyên. Mỗi chiều có lựa chọn riêng.
   const side = useSide();
   const [kept, setKept] = useState({ up: false, side: true });
   const asComputer = side ? kept.side : kept.up;
   const tree = useStore((state) => state.homes[hostId]?.worktrees.find(({ tabs }) => tabs.some((tab) => tab.ptyId === ptyId)));
   // A real keyboard has the keys of the rows; paste, letter size and commands sent are still behind them. VI: Bàn phím thật đã có các phím của hàng phím; dán, cỡ chữ và lệnh đã gửi thì vẫn nằm trong đó.
   const hard = useHardKeyboard();
   const [rows, setRows] = useState(false);
   return (
      <Screen
         page
         menu={[
            { icon: 'Search', label: t('Find in output'), onPress: () => setFinding(true) },
            ...(hard ? [{ icon: 'Keyboard' as const, label: rows ? t('Hide the rows of keys') : t('Show the rows of keys'), onPress: () => setRows(!rows) }] : []),
            { icon: asComputer ? 'ArrowLeftRight' : 'Monitor', label: asComputer ? t('Fit to this phone') : t('Same size as the computer'), onPress: () => setKept({ ...kept, [side ? 'side' : 'up']: !asComputer }) },
         ]}
      >
         <Connection hostId={hostId} />
         <Terminal hostId={hostId} ptyId={ptyId} worktreeId={tree && tree.id !== DESK ? tree.id : undefined} finding={finding} closeFind={() => setFinding(false)} asComputer={asComputer} takenBack={() => setKept({ up: true, side: true })} bare={hard && !rows} />
      </Screen>
   );
}

// ---- Settings. VI: Cài đặt.

// Which version is here, whether there is a newer one, and what it brings. VI: Đang dùng bản nào, có bản mới hơn không, và bản đó có gì mới.
function AppUpdate() {
   const { colors } = useColors();
   const { found, checkedAt, failed } = useStore((state) => state.update);
   const checking = useStore((state) => state.checking);
   const fetching = useStore((state) => state.fetching);
   const [notes, setNotes] = useState(false);
   const isAndroid = Platform.OS === 'android';
   const state = !isAndroid
      ? t('New versions come through TestFlight.')
      : checking
      ? t('Checking…')
      : found
        ? t('Version {0} is available', found.version)
        : failed
          ? t('Could not check. Try again when you are online.')
          : checkedAt
            ? Date.now() - checkedAt < 60_000 ? t('Up to date · Checked just now') : t('Up to date · Checked {0} ago', ago(checkedAt))
            : t('Not checked yet');
   return (
      <View style={{ gap: 8 }}>
         <Section>{t('App update')}</Section>
         <Group>
            <View style={{ minHeight: 60, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
               <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22 }}>{`Flowie AI ${expo.version}`}</Text>
               <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                  {state}
               </Text>
            </View>
            {found && (
               <>
                  {!!found.notes && <OptionRow label={t("What's new in {0}", found.version)} onPress={() => setNotes(true)} />}
                  <LinkRow label={fetching === undefined ? t('Download and install') : t('Downloading… {0}%', fetching)} disabled={fetching !== undefined} onPress={() => void installUpdate()} />
                  <LinkRow label={t('Download in the browser')} onPress={() => downloadInBrowser(found.url)} />
               </>
            )}
            {isAndroid && <LinkRow label={t('Check for updates')} disabled={checking} onPress={() => void checkUpdate(true)} />}
         </Group>
         <Sheet title={`Flowie AI ${found?.version ?? ''}`} open={notes && !!found} close={() => setNotes(false)}>
            <View style={{ paddingHorizontal: 16 }}>{found && <Markdown text={(language() === 'vi' && found.vi) || found.notes} />}</View>
         </Sheet>
      </View>
   );
}

// A row of a group that does something at once. VI: Một dòng trong nhóm, bấm là làm ngay.
function LinkRow({ label, onPress, disabled, first }: { label: string; onPress: () => void; disabled?: boolean; first?: boolean }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={{ disabled: !!disabled }}
         disabled={disabled}
         onPress={onPress}
         style={{ minHeight: 56, justifyContent: 'center', paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border, opacity: disabled ? 0.5 : 1 }}
      >
         <Text style={{ color: colors.link, fontSize: 16, lineHeight: 22 }}>{label}</Text>
      </Pressable>
   );
}

export function SwitchRow({ title, hint, value, onChange, first }: { title: string; hint?: string; value: boolean; onChange: (on: boolean) => void; first?: boolean }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 6, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22 }}>{title}</Text>
            {!!hint && <Text prose style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{hint}</Text>}
         </View>
         <Toggle accessibilityLabel={title} value={value} onValueChange={onChange} />
      </View>
   );
}

// The errors this phone kept, to read, share or delete. VI: Các lỗi điện thoại này đã giữ, để đọc, chia sẻ hoặc xoá.
function Problems() {
   const { colors } = useColors();
   const [all, setAll] = useState(errors);
   const [open, setOpen] = useState(false);
   return (
      <View style={{ gap: 8 }}>
         <Section>{t('Problems')}</Section>
         <Group>
            <OptionRow first label={t('Recorded errors')} value={String(all.length)} onPress={() => (all.length ? setOpen(true) : toast(t('No errors recorded.')))} />
         </Group>
         <Text prose style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Kept on this phone. You choose when to share them.')}</Text>
         <Sheet open={open} close={() => setOpen(false)} title={t('Recorded errors')}>
            <View style={{ gap: 12, paddingHorizontal: 16 }}>
               <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19 }}>{t('This is all that is shared. Read it first: an error can quote a name or a path.')}</Text>
               <Text style={{ color: colors.text, fontFamily: MONO, fontSize: 13, lineHeight: 19 }}>{asText(all)}</Text>
               <Button wide variant="primary" label={t('Share')} onPress={() => void shareErrors(all).catch(() => {})} />
               <Button
                  wide
                  variant="secondary"
                  label={t('Delete')}
                  onPress={() =>
                     question(t('Delete recorded errors?'), t('They cannot be brought back.'), [
                        { text: t('Cancel'), style: 'cancel' },
                        {
                           text: t('Delete'),
                           style: 'destructive',
                           onPress: () => {
                              setOpen(false);
                              setAll([]);
                              void clearErrors();
                           },
                        },
                     ])
                  }
               />
            </View>
         </Sheet>
      </View>
   );
}

export function Settings() {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const settings = useStore((state) => state.settings);
   const [menu, setMenu] = useState<string>();
   const [asking, setAsking] = useState(false);
   const [after, setAfter] = useState(false);
   return (
      <Screen>
         <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 24 }}>
            <AppUpdate />
            <View style={{ gap: 8 }}>
               <Section>{t('Paired computers')}</Section>
               <Group>
                  {hosts.map((host, index) => (
                     <Pressable
                        key={host.id}
                        android_ripple={{ color: colors.border }}
                        accessibilityRole="button"
                        accessibilityLabel={`${hostName(host)}, ${statusLine(status[host.id])}`}
                        onPress={() => {
                           setMenu(host.id);
                           setAsking(true);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}
                     >
                        <Dot color={statusColor(status[host.id])} size={9} />
                        <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16, lineHeight: 22 }}>
                           {hostName(host)}
                        </Text>
                        <Icon name="ChevronRight" size={18} color={colors.muted} />
                     </Pressable>
                  ))}
                  <LinkRow first={!hosts.length} label={t('Pair a computer')} onPress={() => navigate({ name: 'pair' })} />
               </Group>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Security')}</Section>
               <Group>
                  <SwitchRow first title={t('Lock the app')} hint={t('Fingerprint, face or the phone’s code')} value={settings.lock.on} onChange={(on) => void turnLock(on)} />
                  {settings.lock.on && <OptionRow label={t('Lock after')} value={t(LOCK_AFTER.find(([minutes]) => minutes === settings.lock.after)?.[1] ?? '')} onPress={() => setAfter(true)} />}
               </Group>
               {settings.lock.on && (
                  <Text prose style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Screenshots of the app are off while the lock is on. Notifications still show what an agent asks.')}</Text>
               )}
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Notifications')}</Section>
               <Group>
                  {(
                     [
                        ...(Platform.OS === 'android' ? [['live', t('Progress on the lock screen'), t('One notice that updates itself and keeps the connection while agents work')] as const] : []),
                        ['needs', t('Agent needs you'), t('Permissions, questions and plans')],
                        ['done', t('Agent finished'), ''],
                        ['failed', t('Turn failed'), ''],
                        ['quiet', t('Quiet while I use the computer'), t('Tells you 2 minutes after you leave it, if something still waits')],
                     ] as const
                  ).map(([key, title, hint], index) => (
                     <SwitchRow
                        key={key}
                        first={!index}
                        title={title}
                        hint={hint}
                        value={settings.notify[key]}
                        onChange={(on) => void setSettings({ notify: { ...settings.notify, [key]: on } })}
                     />
                  ))}
                  {Platform.OS === 'android' && <LinkRow label={t('Allow in the background')} onPress={() => void Linking.openSettings()} />}
               </Group>
               <Text prose style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Tap a notification to open its chat. A command to run has Allow and Deny on it while the app lock is off. Notifications require the app to be running, even in the background.')}
                  {Platform.OS === 'android' &&
                     ' ' + t('With no agent at work, or with the progress notice off, newer Android versions cut its connection seconds after you leave it. To stay connected all day, open “Allow in the background”, then Battery, and choose Unrestricted.')}
</Text>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Appearance')}</Section>
               <Group>
                  <OptionRow first label={t('Theme and letters')} value={settings.theme === 'desk' ? t('Like the computer') : settings.theme === 'phone' ? t('Like the phone') : themeOf(settings.theme)?.label} onPress={() => navigate({ name: 'look' })} />
               </Group>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Language')}</Section>
               <Segments>
                  {(
                     [
                        ['en', 'English'],
                        ['vi', 'Tiếng Việt'],
                     ] as const
                  ).map(([value, label]) => (
                     <Chip key={value} selected={settings.language === value} onPress={() => void setSettings({ language: value })}>
                        {label}
                     </Chip>
                  ))}
               </Segments>
               <Text prose style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('For this app only. What agents write stays as it is.')}</Text>
            </View>
            <Problems />
            <Group>
               <OptionRow first label={t('Credits and licences')} onPress={() => navigate({ name: 'notices' })} />
            </Group>
         </ScrollView>
         <HostMenu hostId={menu} open={asking} close={() => setAsking(false)} />
         <Sheet open={after} close={() => setAfter(false)} title={t('Lock after')}>
            {LOCK_AFTER.map(([minutes, label]) => (
               <SheetRow
                  key={minutes}
                  icon={null}
                  label={t(label)}
                  checked={settings.lock.after === minutes}
                  onPress={() => {
                     void setSettings({ lock: { ...settings.lock, after: minutes } });
                     setAfter(false);
                  }}
               />
            ))}
         </Sheet>
      </Screen>
   );
}
