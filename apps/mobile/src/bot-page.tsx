// A bot's page as Orca's phone draws it: its name and agent on the header, then Items (what needs you,
// answered in the card, the open and closed items, its automations and suggestions) and Chats (its Home
// Chat, other chats and workers, and a new chat).
// VI: Trang của một bot như điện thoại Orca vẽ: tên và agent trên header, rồi Items (việc cần bạn, trả lời ngay trong
// VI: thẻ, các item đang mở và đã đóng, automation và gợi ý) và Chats (Home Chat, các chat và worker khác, và chat mới).
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { BotPicture, MOODS, moodWord, type Mood } from './bot-picture';
import { CLOSED, needKey, type NeedItem } from './protocol';
import { newestOnly, safeLink } from './places';
import { NeedRow, Questions } from './needs';
import { Markdown } from './markdown';
import { openLink } from './links';
import { back, call, hostName, isOld, navigate, openPlace, refresh, reload, toast, useStore } from './store';
import { AutomationRow, Connection, NewAutomationSheet, startChat } from './tabs';
import { Text, TextInput } from './text';
import { MONO, STATE, useColors } from './theme';
import { AGENT_NAMES, AgentIcon, ago, Badge, Button, Dot, Empty, Group, Heading, Icon, IconButton, Screen, Sheet, Skeleton, usePull } from './ui';
import { locale, t } from './words';

const domain = (link: string) => link.replace(/^(https?:\/\/|mailto:)/i, '').split(/[/?#]/)[0];

// Orca's segmented tabs: a white track with the chosen one on grey. VI: Tab phân đoạn của Orca: rãnh trắng, tab đang chọn nền xám.
function Tabs<T extends string>({ tabs, chosen, choose }: { tabs: [T, string, number][]; chosen: T; choose: (tab: T) => void }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', margin: 16, marginTop: 4, padding: 4, borderRadius: 12, backgroundColor: colors.subtle }}>
         {tabs.map(([key, label, count]) => (
            <Pressable
               key={key}
               accessibilityRole="tab"
               accessibilityLabel={count ? `${label}, ${count}` : label}
               accessibilityState={{ selected: key === chosen }}
               onPress={() => choose(key)}
               style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  minHeight: 44,
                  borderRadius: 12,
                  backgroundColor: key === chosen ? colors.chosen : 'transparent',
               }}
            >
               <Text style={{ fontSize: 16, fontWeight: '600', color: key === chosen ? colors.text : colors.muted }}>{label}</Text>
               <Badge count={count} />
            </Pressable>
         ))}
      </View>
   );
}

// A bot's question as Orca's card: the ? mark, #n and title, the question, its age, its choices, and an
// Answer box that sends any other words.
// VI: Câu hỏi của bot như thẻ của Orca: dấu ?, #n và tiêu đề, câu hỏi, thời gian, các lựa chọn, và ô Answer gửi câu
// VI: trả lời khác.
function Question({ hostId, need }: { hostId: string; need: Extract<NeedItem, { kind: 'bot' }> }) {
   const { colors } = useColors();
   const [text, setText] = useState('');
   const [busy, setBusy] = useState(false);
   const answer = (words: string) => send('bots.answer', words, need.question, need.version);
   const send = (method: string, ...rest: unknown[]) => {
      setBusy(true);
      void call(hostId, method, need.botId, need.number, ...rest)
         .then(
            () => {
               setText('');
               refresh(hostId, 0);
            },
            (cause: Error) => (cause.message === CLOSED ? refresh(hostId, 0) : toast(t('Could not send: {0}', cause.message)))
         )
         .finally(() => setBusy(false));
   };
   return (
      <Group>
         <View style={{ flexDirection: 'row', gap: 14, padding: 16 }}>
            <View style={{ paddingTop: 30 }}>
               <Icon name="CircleHelp" size={24} color={STATE.needs} />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
               <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>
                  <Text style={{ color: colors.muted }}>#{need.number} </Text>
                  {need.title}
               </Text>
               {need.asks ? (
                  <Questions key={need.version} number={need.number} asks={need.asks} busy={busy} send={(picks) => send('bots.answerQuestions', picks, need.version)} />
               ) : (
                  <>
                     <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, color: colors.text }}>
                           {(need.questions ?? 1) > 1 ? `${(need.question ?? 0) + 1}/${need.questions} · ` : ''}
                           {need.ask}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center' }}>
                           <Dot color={colors.text} size={6} />
                           <Text style={{ color: colors.muted, fontSize: 14 }}>{ago(need.at)}</Text>
                        </View>
                     </View>
                     {!!need.options.length && (
                        <View style={{ gap: 8, paddingTop: 4 }}>
                           {need.options.map((option, index) => (
                              <Button
                                 key={option}
                                 wide
                                 variant={need.recommended === index + 1 ? 'primary' : 'secondary'}
                                 label={option}
                                 disabled={busy}
                                 onPress={() => answer(option)}
                              />
                           ))}
                        </View>
                     )}
                     <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <TextInput
                           accessibilityLabel={t('Answer #{0}', need.number)}
                           value={text}
                           onChangeText={setText}
                           placeholder={t('Answer…')}
                           placeholderTextColor={colors.muted}
                           multiline
                           style={{ flex: 1, fontSize: 16, fontWeight: '500', color: colors.text, paddingVertical: 8 }}
                        />
                        {!!text.trim() && <IconButton name="ArrowUp" label={t('Send answer')} primary round disabled={busy} onPress={() => answer(text.trim())} />}
                     </View>
                  </>
               )}
            </View>
         </View>
      </Group>
   );
}

export function BotPage({ hostId, botId }: { hostId: string; botId: string }) {
   const { colors } = useColors();
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const bot = useStore((state) => state.homes[hostId]?.bots.find(({ id }) => id === botId));
   const needs = useStore((state) => state.homes[hostId]?.needs);
   const [tab, setTab] = useState<'items' | 'chats' | 'files'>('items');
   const [open, setOpen] = useState({ needs: true, active: false, closed: false });
   const [suggestion, setSuggestion] = useState<string>();
   const [adding, setAdding] = useState(false);
   const pull = usePull(() => Promise.resolve(reload(hostId)));
   if (!bot) {
      return (
         <Screen onBack={back} center title={t('Bot')}>
            <Empty title={t('Bot not found')} />
         </Screen>
      );
   }
   const questions = (needs ?? []).filter((need): need is Extract<NeedItem, { kind: 'bot' }> => need.kind === 'bot' && need.botId === botId);
   // Permission cards from the bot's own chats wait here too. VI: Thẻ xin quyền từ các chat của chính bot cũng chờ ở đây.
   const asks = (needs ?? []).filter((need) => need.kind === 'approval' && need.worktreeId === 'bot::' + bot.folder);
   const waiting = questions.length + asks.length;
   const items = bot.items ?? [];
   const active = items.filter(({ status }) => status === 'planned' || status === 'working' || status === 'waiting');
   const closed = items.filter(({ status }) => status === 'done' || status === 'canceled');
   const act = (method: string, id: string) =>
      void call(hostId, method, id).then(
         () => refresh(hostId, 0),
         (cause: Error) => toast(t('Could not send: {0}', cause.message))
      );
   const toggle = (key: keyof typeof open) => setOpen({ ...open, [key]: !open[key] });
   const fold = (key: keyof typeof open) => (
      <IconButton name={open[key] ? 'ChevronDown' : 'ChevronRight'} label={open[key] ? t('Hide') : t('Show')} onPress={() => toggle(key)} />
   );
   const itemRow = ({ number, title, status, at }: (typeof items)[number], index: number) => (
      <View key={number} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
         <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, color: colors.text }}>
            <Text style={{ color: colors.muted }}>#{number} </Text>
            {title}
         </Text>
         <Text style={{ color: colors.muted, fontSize: 13 }}>
            {status === 'canceled' ? t('Canceled') + ' · ' : status === 'working' ? t('Working') + ' · ' : status === 'waiting' ? t('Waiting') + ' · ' : ''}
            {ago(at)}
         </Text>
      </View>
   );
   const looked = bot.lookedAt ? new Date(bot.lookedAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : '';
   return (
      <Screen
         onBack={back}
         center
         title={bot.name}
         subtitle={`${AGENT_NAMES[bot.agent] ?? bot.agent} · ${hostName(host)}`}
         right={<View style={{ width: 44 }} />}
      >
         <Connection hostId={hostId} />
         <Tabs
            tabs={[
               ['items', t('Items'), waiting],
               ['chats', t('Chats'), 0],
               ['files', t('Files'), 0],
            ]}
            chosen={tab}
            choose={setTab}
         />
         {tab === 'items' ? (
            <ScrollView refreshControl={pull} contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
               <Heading title={t('Needs you')} attention={!!waiting} count={waiting} right={fold('needs')} />
               {open.needs && questions.map((need) => <Question key={needKey(need)} hostId={hostId} need={need} />)}
               {open.needs && !!asks.length && <Group>{asks.map((need) => <NeedRow key={needKey(need)} hostId={hostId} need={need} />)}</Group>}
               {open.needs && !waiting && <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 20, paddingHorizontal: 4 }}>{t('Nothing needs you')}</Text>}
               {!!active.length && (
                  <>
                     <Heading title={t('In progress')} count={active.length} right={fold('active')} />
                     {open.active && <Group>{active.map(itemRow)}</Group>}
                  </>
               )}
               <Heading title={t('Closed')} count={closed.length} right={fold('closed')} />
               {open.closed && !!closed.length && <Group>{closed.map(itemRow)}</Group>}
               {!!bot.automations && (
                  <>
                     <Heading title={t('Automations')} />
                     <Group>
                        {bot.automations.map((automation, index) => (
                           <AutomationRow key={automation.id} hostId={hostId} automation={automation} first={!index} />
                        ))}
                        <Pressable
                           android_ripple={{ color: colors.border }}
                           accessibilityRole="button"
                           onPress={() => setAdding(true)}
                           style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, borderTopWidth: bot.automations.length ? 1 : 0, borderColor: colors.border }}
                        >
                           <Icon name="Plus" color={colors.text} />
                           <Text style={{ fontSize: 16, color: colors.text }}>{t('New automation')}</Text>
                        </Pressable>
                     </Group>
                  </>
               )}
               <Heading title={t('Suggestions')} right={!!looked && <Text style={{ color: colors.muted, fontSize: 14, fontWeight: '600' }}>{t('Looked {0}', looked)}</Text>} />
               <Group>
                  {bot.suggestions.map((one, index) => {
                     const link = safeLink(one.link);
                     return (
                        <Pressable
                           key={one.id}
                           android_ripple={{ color: colors.border }}
                           accessibilityRole="button"
                           accessibilityState={{ expanded: suggestion === one.id }}
                           onPress={() => setSuggestion(suggestion === one.id ? undefined : one.id)}
                           style={{ paddingLeft: 56 }}
                        >
                           <View style={{ gap: 4, paddingVertical: 14, paddingRight: 16, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                 <Text numberOfLines={2} style={{ flex: 1, fontSize: 17, fontWeight: '600', color: colors.text }}>
                                    {one.title}
                                 </Text>
                                 {link && (
                                    <Pressable accessibilityRole="link" accessibilityLabel={t('Open {0}', domain(link))} onPress={() => openLink(link)} hitSlop={8}>
                                       <Text style={{ color: colors.muted, fontSize: 14 }}>{domain(link)} ↗</Text>
                                    </Pressable>
                                 )}
                              </View>
                              {!!one.why && (
                                 <Text numberOfLines={suggestion === one.id ? undefined : 2} style={{ fontSize: 15, color: colors.muted }}>
                                    {one.why}
                                 </Text>
                              )}
                              {suggestion === one.id && (
                                 <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
                                    <Button small variant="primary" label={t('Start')} onPress={() => act('bots.startSuggestion', one.id)} />
                                    <Button small label={t('Dismiss')} onPress={() => act('bots.dismissSuggestion', one.id)} />
                                 </View>
                              )}
                           </View>
                        </Pressable>
                     );
                  })}
                  {!bot.suggestions.length && <Text style={{ color: colors.muted, padding: 16 }}>{t('No suggestions')}</Text>}
               </Group>
            </ScrollView>
         ) : tab === 'files' ? (
            <Files hostId={hostId} worktreeId={'bot::' + bot.folder} />
         ) : (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
               <Group>
                  <ChatRow
                     icon={<BotPicture bot={bot} size={32} />}
                     title={t('Home Chat')}
                     about={`${moodWord(bot.mood ?? 'idle')} · ${ago(bot.lastActivityAt)}`}
                     onPress={() => navigate({ name: 'bot', hostId, botId })}
                     first
                  />
                  {(bot.sessions ?? []).map((session) => {
                     const state = session.state in MOODS ? (session.state as Mood) : 'idle';
                     return (
                        <ChatRow
                           key={session.chatId}
                           icon={<AgentIcon agent={session.agent} size={24} />}
                           title={session.title || t('Chat')}
                           about={`${session.worker ? t('Worker') + ' · ' : ''}${moodWord(state)} · ${ago(session.at)}`}
                           dot={MOODS[state][1]}
                           onPress={() => openPlace(hostId, session.worktreeId, session.chatId)}
                        />
                     );
                  })}
                  <ChatRow icon={<Icon name="Plus" color={colors.text} />} title={t('New chat')} onPress={() => void startChat(hostId, bot)} />
               </Group>
            </ScrollView>
         )}
         <NewAutomationSheet open={adding} close={() => setAdding(false)} hostId={hostId} botId={botId} />
      </Screen>
   );
}

// A bot's files as Orca's Files tab: the files of its home, narrowed by a search on the computer
// (`mobile.files`), each opening its text (`mobile.readFile`); Markdown shows formatted.
// VI: Các file của bot như tab Files của Orca: file trong nhà của bot, lọc bằng ô tìm trên máy (`mobile.files`), bấm để
// VI: xem nội dung (`mobile.readFile`); Markdown hiện có định dạng.
function Files({ hostId, worktreeId }: { hostId: string; worktreeId: string }) {
   const { colors } = useColors();
   const [query, setQuery] = useState('');
   const [files, setFiles] = useState<string[] | 'old'>();
   const [open, setOpen] = useState<{ path: string; text?: string; problem?: string }>();
   const [ask] = useState(newestOnly);
   useEffect(() => {
      ask.drop();
      const timer = setTimeout(
         () => ask(call<string[]>(hostId, 'mobile.files', worktreeId, query.trim()), setFiles, (cause) => setFiles(isOld(cause) ? 'old' : [])),
         150
      );
      return () => clearTimeout(timer);
   }, [query]);
   const read = (path: string) => {
      setOpen({ path });
      void call<string>(hostId, 'mobile.readFile', worktreeId, path).then(
         (text) => setOpen({ path, text }),
         (cause: Error) => setOpen({ path, problem: isOld(cause) ? t('Update Flowie Desktop on this computer to open files.') : cause.message })
      );
   };
   if (files === 'old') return <Empty title={t('Update Flowie Desktop')}>{t("This computer's Flowie Desktop is too old to list files on the phone.")}</Empty>;
   return (
      <View style={{ flex: 1 }}>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, margin: 16, height: 48, paddingLeft: 16, borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
            <Icon name="Search" size={18} color={colors.muted} />
            <TextInput
               accessibilityLabel={t('Search files')}
               value={query}
               onChangeText={setQuery}
               placeholder={t('Search files')}
               placeholderTextColor={colors.muted}
               autoCapitalize="none"
               autoCorrect={false}
               style={{ flex: 1, fontSize: 16, color: colors.text }}
            />
         </View>
         <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
            <Group>
               {(files ?? []).map((path, index) => (
                  <Pressable
                     key={path}
                     android_ripple={{ color: colors.border }}
                     accessibilityRole="button"
                     onPress={() => read(path)}
                     style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}
                  >
                     <Icon name="FileCheck" size={20} color={colors.muted} />
                     <Text numberOfLines={1} ellipsizeMode="head" style={{ flex: 1, fontSize: 15, color: colors.text }}>
                        {path}
                     </Text>
                     <Icon name="ChevronRight" color={colors.muted} />
                  </Pressable>
               ))}
               {!files && <Skeleton />}
               {files && !files.length && <Text style={{ color: colors.muted, padding: 16 }}>{query.trim() ? t('No matching files') : t('No files')}</Text>}
            </Group>
         </ScrollView>
         <Sheet title={open?.path.split('/').at(-1) ?? ''} open={!!open} close={() => setOpen(undefined)}>
            <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
               {open?.problem ? (
                  <Text style={{ color: colors.error }}>{open.problem}</Text>
               ) : open?.text === undefined ? (
                  <Skeleton rows={3} />
               ) : /\.(md|markdown)$/i.test(open.path) ? (
                  <Markdown selectable text={open.text} />
               ) : (
                  <Text selectable style={{ color: colors.text, fontFamily: MONO, fontSize: 13, lineHeight: 19 }}>
                     {open.text.slice(0, 200_000)}
                  </Text>
               )}
            </View>
         </Sheet>
      </View>
   );
}

function ChatRow({ icon, title, about, dot, onPress, first }: { icon: ReactNode; title: string; about?: string; dot?: string; onPress: () => void; first?: boolean }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}
      >
         {icon}
         <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, fontWeight: '500', color: colors.text }}>
               {title}
            </Text>
            {!!about && <Text style={{ fontSize: 15, lineHeight: 20, color: colors.muted }}>{about}</Text>}
         </View>
         {dot && <Dot color={dot} />}
         <Icon name="ChevronRight" color={colors.muted} />
      </Pressable>
   );
}
