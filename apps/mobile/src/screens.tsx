// The phone app's screens: pairing a computer, a chat, a terminal, a bot, and settings.
// VI: Các màn của app điện thoại: ghép đôi máy tính, một chat, một terminal, một bot, và cài đặt.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { expo } from '../app.json';
import { BotPicture, moodWord } from './bot-picture';
import { Chat } from './chat';
import { download, statusColor, statusLine } from './drawer';
import { asText, clearErrors, errors, shareErrors } from './errors';
import { LOCK_AFTER, turnLock } from './lock';
import { Markdown } from './markdown';
import { startChat } from './open';
import { botMood, DESK } from './places';
import { checkUpdate, forget, hostName, navigate, openDrawer, openNew, openPlace, pair, reconnect, rename, setSettings, showHost, toast, useStore, useWide } from './store';
import { Terminal } from './terminal';
import { Text, TextInput } from './text';
import { MONO, STATE, useColors } from './theme';
import { AgentIcon, ago, Button, Chip, Connection, Disclosure, Dot, Empty, Group, Icon, IconButton, OptionRow, Screen, Section, Segments, Sheet, SheetRow, Skeleton, Toggle, type MenuItem } from './ui';
import { language, locale, t, w } from './words';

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
      // The first screen of a new phone offers the settings, for its language. VI: Màn đầu tiên trên điện thoại mới có nút Cài đặt, để chọn ngôn ngữ.
      <Screen right={first && <IconButton name="Settings" label={t('Settings')} onPress={() => navigate({ name: 'settings' })} />}>
         <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
            <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 20 }}>{t('Work with the agents on your computer from here. End-to-end encrypted: only paired devices can connect.')}</Text>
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
                     <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('The camera is off for Flowie AI. Allow it in the phone’s settings to scan, or paste the code below.')}</Text>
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
                  borderRadius: 10,
                  paddingHorizontal: 14,
                  minHeight: 48,
                  backgroundColor: colors.card,
                  color: colors.text,
                  fontSize: 16,
               }}
            />
            {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 15, lineHeight: 20 }}>{problem}</Text>}
            <Button
               wide
               variant="primary"
               label={busy ? t('Pairing…') : t('Pair computer')}
               busy={busy}
               disabled={!code.trim()}
               onPress={() => use(code)}
            />
            <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Valid for 10 minutes. Never share this code. The computer can revoke access at any time.')}</Text>
            <Disclosure label={t('Trouble connecting?')}>
               <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20 }}>{t('Use the same Wi-Fi or enable Tailscale. Allow Flowie through the firewall. Generate a fresh code if the previous one was used or expired.')}</Text>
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
      Alert.alert(t('Forget {0}?', hostName(host)), t('This removes the pairing key. Scan a new code to reconnect.'), [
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
               <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 20, textAlign: 'center' }}>{(host.label ? host.name + ' · ' : '') + t('Paired {0}', new Date(host.pairedAt).toLocaleDateString(locale()))}</Text>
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
                        style={{ minHeight: 48, paddingHorizontal: 14, borderRadius: 10, fontSize: 16, color: colors.text, backgroundColor: colors.card }}
                     />
                     <Button wide variant="primary" label={t('Save')} onPress={save} />
                  </>
               )}
            </View>
         )}
      </Sheet>
   );
}

// ---- A worktree: its chats and terminals. VI: Một worktree: các chat và terminal của nó.

// A chat of a worktree or of a bot, with the chat that gave it its work one tap away. VI: Một chat của worktree hoặc của bot, kèm chat đã giao việc cho nó cách một lần chạm.
export function Session({ hostId, worktreeId, tabId }: { hostId: string; worktreeId: string; tabId?: string }) {
   const { colors } = useColors();
   const worktree = useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));
   const bots = useStore((state) => state.homes[hostId]?.bots);
   const changes = useStore((state) => state.homes[hostId]?.changes);
   const chats = (worktree?.tabs ?? []).filter(({ kind }) => kind === 'chat');
   // A chat opened from Activity may have no tab any more: it still opens, not the first tab in its place.
   // VI: Chat mở từ Activity có thể không còn tab: vẫn mở đúng chat đó, không thay bằng tab đầu tiên.
   const current = tabId ? chats.find(({ chatId }) => chatId === tabId) : chats[0];
   const chatId = current?.chatId ?? tabId;
   const session = (bots ?? []).flatMap((bot) => bot.sessions ?? []).find((one) => one.chatId === chatId);
   // A bot's chat not listed yet (one just started from the phone) runs with its bot's agent.
   // VI: Chat của bot chưa có trong danh sách (vừa mở từ điện thoại) chạy bằng agent của bot.
   const owner = (bots ?? []).find(({ folder }) => worktreeId === 'bot::' + folder);
   const agent = current?.agent ?? session?.agent ?? owner?.agent;
   const from = useStore((state) => (chatId ? state.homes[hostId]?.workers?.[chatId] : undefined));
   const fromPlace = useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === from?.worktreeId)?.name);
   return (
      <Screen
         page
         lead={<AgentIcon agent={agent} size={16} />}
         menu={
            owner
               ? [itemsOf(hostId, owner.id), { icon: 'Plus', label: t('New chat with {0}', owner.name), onPress: () => void startChat(hostId, owner) }]
               : worktree
                 ? projectMenu(hostId, worktreeId, changes, chatId)
                 : []
         }
      >
         <Connection hostId={hostId} />
         {from && (
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               accessibilityLabel={t('Worker of {0}', from.coordinator)}
               disabled={!from.chatId}
               onPress={() => openPlace(hostId, from.worktreeId ?? '', from.chatId)}
               style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: colors.border }}
            >
               <Icon name="Bot" size={16} color={colors.muted} />
               <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 14 }}>
                  {t('Worker of')} <Text style={{ color: colors.text, fontWeight: '600' }}>{from.coordinator}</Text>
                  {from.waitsFor ? ` · ${t('Waits for {0}', from.waitsFor.join(', '))}` : fromPlace ? ` · ${fromPlace}` : ''}
               </Text>
               {!!from.chatId && <Icon name="ChevronRight" size={16} color={colors.muted} />}
            </Pressable>
         )}
         {chatId ? (
            <Chat key={chatId} hostId={hostId} chatId={chatId} worktreeId={worktreeId} agent={agent} />
         ) : (
            <Empty title={t('No chats in this worktree')}>{t('Tap + to open one.')}</Empty>
         )}
      </Screen>
   );
}

// What ⋯ offers in a worktree: its changes and its files, over the tab so Back returns to it. The shared desk has neither.
// VI: Những gì ⋯ đưa ra trong một worktree: thay đổi và file của nó, đặt trên tab để Back quay lại đúng tab. Bàn chung không có.
const projectMenu = (hostId: string, worktreeId: string, changes?: boolean, chatId?: string): MenuItem[] =>
   worktreeId === DESK
      ? []
      : [
           ...(changes ? [{ icon: 'GitBranch' as const, label: t('Changes and commits'), onPress: () => navigate({ name: 'changes', hostId, worktreeId, chatId }) }] : []),
           { icon: 'Folder', label: t('Project files'), onPress: () => navigate({ name: 'files', hostId, worktreeId }) },
        ];
const itemsOf = (hostId: string, botId: string): MenuItem => ({ icon: 'ListChecks', label: t('Items, chats and files'), onPress: () => navigate({ name: 'botPage', hostId, botId }) });

export function TerminalScreen({ hostId, ptyId }: { hostId: string; ptyId: string }) {
   const [finding, setFinding] = useState(false);
   const tree = useStore((state) => state.homes[hostId]?.worktrees.find(({ tabs }) => tabs.some((tab) => tab.ptyId === ptyId)));
   const changes = useStore((state) => state.homes[hostId]?.changes);
   return (
      <Screen page menu={[{ icon: 'Search', label: t('Find in output'), onPress: () => setFinding(true) }, ...(tree ? projectMenu(hostId, tree.id, changes) : [])]}>
         <Connection hostId={hostId} />
         <Terminal hostId={hostId} ptyId={ptyId} worktreeId={tree && tree.id !== DESK ? tree.id : undefined} finding={finding} closeFind={() => setFinding(false)} />
      </Screen>
   );
}

// Shown for a computer until something of it is opened. VI: Hiện cho một máy tới khi có thứ gì đó của nó được mở.
export function Start({ hostId }: { hostId: string }) {
   const wide = useWide();
   return (
      <Screen>
         <Connection hostId={hostId} />
         <Empty title={t('Nothing open')}>
            {!wide && <Button wide variant="primary" label={t('Choose a tab')} onPress={openDrawer} />}
            <Button wide variant="secondary" label={t('Open new')} onPress={() => openNew()} />
         </Empty>
      </Screen>
   );
}

// ---- A bot. VI: Một bot.

export function Bot({ hostId, botId }: { hostId: string; botId: string }) {
   const view = useStore((state) => state.homes[hostId]);
   const bot = view?.bots.find(({ id }) => id === botId);
   if (!bot) {
      return (
         <Screen page>
            <Connection hostId={hostId} />
            {view ? <Empty title={t('Bot not found')} /> : <Skeleton />}
         </Screen>
      );
   }
   const waiting = view!.needs.filter((need) => need.kind === 'bot' && need.botId === botId).length;
   return (
      <Screen
         page
         lead={<BotPicture bot={bot} size={20} />}
         subtitle={t('Home · {0}', moodWord(botMood(bot)))}
         menu={[
            { ...itemsOf(hostId, botId), about: waiting ? t(waiting === 1 ? w('{0} needs you') : w('{0} need you'), waiting) : undefined },
            { icon: 'Plus', label: t('New chat with {0}', bot.name), onPress: () => void startChat(hostId, bot) },
         ]}
      >
         <Connection hostId={hostId} />
         <Chat key={bot.homeChatId} hostId={hostId} chatId={bot.homeChatId} worktreeId={'bot::' + bot.folder} agent={bot.agent} bot={bot} />
      </Screen>
   );
}

// ---- Settings. VI: Cài đặt.

// Which version is here, whether there is a newer one, and what it brings. VI: Đang dùng bản nào, có bản mới hơn không, và bản đó có gì mới.
function AppUpdate() {
   const { colors } = useColors();
   const { found, checkedAt, failed } = useStore((state) => state.update);
   const checking = useStore((state) => state.checking);
   const [notes, setNotes] = useState(false);
   const state = checking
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
               <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: 15, lineHeight: 20 }}>
                  {state}
               </Text>
            </View>
            {found && (
               <>
                  {!!found.notes && <OptionRow label={t("What's new in {0}", found.version)} onPress={() => setNotes(true)} />}
                  <LinkRow label={t('Download update')} onPress={() => download(found.url)} />
               </>
            )}
            <LinkRow label={t('Check for updates')} disabled={checking} onPress={() => void checkUpdate(true)} />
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

function SwitchRow({ title, hint, value, onChange, first }: { title: string; hint?: string; value: boolean; onChange: (on: boolean) => void; first?: boolean }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 6, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22 }}>{title}</Text>
            {!!hint && <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{hint}</Text>}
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
         <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Kept on this phone. You choose when to share them.')}</Text>
         <Sheet open={open} close={() => setOpen(false)} title={t('Recorded errors')}>
            <View style={{ gap: 12, paddingHorizontal: 16 }}>
               <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19 }}>{t('This is all that is shared. Read it first: an error can quote a name or a path.')}</Text>
               <Text style={{ color: colors.text, fontFamily: MONO, fontSize: 11, lineHeight: 16 }}>{asText(all)}</Text>
               <Button wide variant="primary" label={t('Share')} onPress={() => void shareErrors(all).catch(() => {})} />
               <Button
                  wide
                  variant="secondary"
                  label={t('Delete')}
                  onPress={() =>
                     Alert.alert(t('Delete recorded errors?'), t('They cannot be brought back.'), [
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
                  <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Screenshots of the app are off while the lock is on. Notifications still show what an agent asks.')}</Text>
               )}
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Notifications')}</Section>
               <Group>
                  {(
                     [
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
               <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Tap a notification to open its chat. A command to run has Allow and Deny on it while the app lock is off. Notifications require the app to be running, even in the background.')}
                  {Platform.OS === 'android' &&
                     ' ' + t('Newer Android versions cut its connection seconds after you leave it: under “Allow in the background”, open Battery and choose Unrestricted.')}
</Text>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Appearance')}</Section>
               <Segments>
                  {(
                     [
                        ['system', t('System')],
                        ['light', t('Light')],
                        ['dark', t('Dark')],
                     ] as const
                  ).map(([value, label]) => (
                     <Chip key={value} selected={settings.theme === value} onPress={() => void setSettings({ theme: value })}>
                        {label}
                     </Chip>
                  ))}
               </Segments>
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
               <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('For this app only. What agents write and what the computer answers stay as they are.')}</Text>
            </View>
            <Problems />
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
