// The PR tab of the Git screen (DTD-2169): the branch's pull request with its reviews, checks and open comments. A failed check shows the
// end of its log and can go to an agent's message box; a merge always asks, and the computer looks at the pull request again before it.
// VI: Tab PR của màn Git (DTD-2169): pull request của nhánh kèm lượt duyệt, check và nhận xét còn mở. Check lỗi hiện phần cuối của log và đưa
// VI: được vào ô nhập của một agent; merge luôn hỏi trước, và máy tính xem lại pull request ngay trước khi làm.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, View } from 'react-native';
import { problemText } from './places';
import type { PhoneCheck, PhoneCheckLog, PhoneMergeWay, PhoneNote, PhonePull } from './protocol';
import { checkForAgent, noteForAgent, placeOf, PULL_STATES, stuck, type Pull } from './pulls';
import { ChatPicker } from './share';
import { call, changeDraft, toast } from './store';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { Button, Empty, Group, Icon, LineRow, Section, Sheet, SheetRow, Skeleton, usePull, type IconName } from './ui';
import { t, w } from './words';

// As often as the Checks panel on the computer. VI: Cùng nhịp với panel Checks trên máy tính.
const AGAIN_MS = 30_000;
const MOST_SHOWN = 8000;
const CHECKS: Record<PhoneCheck['state'], [IconName, string]> = {
   success: ['Check', w('Passed')],
   failure: ['X', w('Failed')],
   pending: ['History', w('Running')],
   skipped: ['ChevronsRight', w('Skipped')],
};
const REVIEWS = { approved: w('{0} approved'), changes: w('{0} asks for changes'), waiting: w('Waiting for {0}') };
const WAYS: Record<PhoneMergeWay, [string, string]> = {
   merge: [w('Merge commit'), w('Keeps each commit and adds a merge commit')],
   squash: [w('Squash into one commit'), w('All commits become one')],
   rebase: [w('Rebase'), w('Puts each commit on top of the target branch')],
};
const took = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`);

export function PullRequest({ hostId, worktreeId, online, mayMerge }: { hostId: string; worktreeId: string; online: boolean; mayMerge: boolean }) {
   const { colors } = useColors();
   const [view, setView] = useState<PhonePull>();
   const [notes, setNotes] = useState<PhoneNote[]>([]);
   const [problem, setProblem] = useState('');
   const [notesProblem, setNotesProblem] = useState('');
   const [check, setCheck] = useState<PhoneCheck>();
   const [log, setLog] = useState<PhoneCheckLog | string>();
   const [note, setNote] = useState<PhoneNote>();
   const [giving, setGiving] = useState<string>();
   // The pull request as it was when asked about. VI: Pull request đúng như lúc hỏi.
   const [merging, setMerging] = useState<Pull>();
   const [ways, setWays] = useState<PhoneMergeWay[]>();
   const [way, setWay] = useState<PhoneMergeWay>();
   const [refusal, setRefusal] = useState('');
   const [busy, setBusy] = useState<'rerun' | 'merge'>();
   // Only the newest answer counts. VI: Chỉ câu trả lời mới nhất được tính.
   const turn = useRef(0);
   const reading = useRef('');

   const load = async () => {
      const mine = ++turn.current;
      try {
         const next = await call<PhonePull>(hostId, 'mobile.pr', worktreeId);
         if (mine !== turn.current) return;
         setProblem(next.problem ?? '');
         if (!next.problem) setView(next);
      } catch (cause) {
         if (mine === turn.current) setProblem(problemText(cause));
      }
   };
   const loadNotes = () =>
      call<PhoneNote[]>(hostId, 'mobile.prNotes', worktreeId).then(
         (found) => {
            setNotes(found);
            setNotesProblem('');
         },
         (cause) => setNotesProblem(problemText(cause))
      );
   const pull = usePull(() => Promise.all([load(), loadNotes()]));
   useEffect(() => {
      if (!online) return;
      void load();
      void loadNotes();
      const timer = setInterval(() => void load(), AGAIN_MS);
      return () => clearInterval(timer);
   }, [hostId, worktreeId, online]);

   const act = async (doing: 'rerun' | 'merge', method: string, ...args: unknown[]) => {
      const mine = ++turn.current;
      setBusy(doing);
      setRefusal('');
      try {
         const next = await call<PhonePull>(hostId, method, worktreeId, ...args);
         if (mine === turn.current) setView(next);
         return true;
      } catch (cause) {
         if (doing === 'merge') setRefusal(problemText(cause));
         else toast(problemText(cause));
         void load();
         return false;
      } finally {
         setBusy(undefined);
      }
   };
   const openCheck = (one: PhoneCheck) => {
      setCheck(one);
      setLog(undefined);
      reading.current = one.name;
      if (one.state !== 'failure') return;
      call<PhoneCheckLog>(hostId, 'mobile.prLog', worktreeId, one.name).then(
         (found) => reading.current === one.name && setLog(found),
         (cause) => reading.current === one.name && setLog(problemText(cause))
      );
   };
   const openMerge = () => {
      setMerging(pr);
      setRefusal('');
      setWays(undefined);
      call<PhoneMergeWay[]>(hostId, 'mobile.mergeWays', worktreeId).then(
         (found) => {
            setWays(found);
            setWay(found[0]);
         },
         (cause) => setRefusal(problemText(cause))
      );
   };

   const pr = view?.pr;
   const failed = pr?.checks.filter(({ state }) => state === 'failure').length ?? 0;
   const inks = { success: colors.added, failure: colors.error, pending: colors.attention, skipped: colors.muted };
   const why = pr && stuck(pr);
   const link = (url?: string) => /^https:\/\//.test(url ?? '') && <Button wide variant="secondary" label={t('Open its page')} onPress={() => void Linking.openURL(url!)} />;
   const body = (text: string) => (
      <View style={{ borderRadius: 12, padding: 12, backgroundColor: colors.subtle }}>
         <Text selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.text }}>{text}</Text>
      </View>
   );
   return (
      <>
         <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 20 }} refreshControl={pull}>
            {!!problem && <Text accessibilityRole="alert" selectable style={{ fontSize: 14, lineHeight: 20, color: colors.error }}>{problem}</Text>}
            {!view ? (
               online && !problem && <Skeleton />
            ) : !pr ? (
               <Empty title={t('No pull request yet')}>{t('Push the branch, then open one on the computer or ask an agent to.')}</Empty>
            ) : (
               <>
                  <Group>
                     <View style={{ gap: 6, padding: 16 }}>
                        <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{`#${pr.number} · ${view.branch} → ${pr.base ?? '?'}`}</Text>
                        <Text selectable style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>{pr.title}</Text>
                        <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>
                           {[t(PULL_STATES[pr.state]), ...pr.reviews.map(({ who, state }) => t(REVIEWS[state], who))].join(' · ')}
                        </Text>
                        {(pr.state === 'open' || pr.state === 'draft') && (
                           <View style={{ gap: 8, paddingTop: 6 }}>
                              {!!why && <Text style={{ fontSize: 14, lineHeight: 20, color: colors.attention }}>{t('Not ready to merge.')} {t(why)}</Text>}
                              {mayMerge && <Button wide variant="primary" label={t('Merge…')} disabled={!online || !!why || !!busy} onPress={openMerge} />}
                              {link(pr.url)}
                           </View>
                        )}
                     </View>
                  </Group>
                  <View>
                     <Section>{t('Checks')}</Section>
                     {pr.checks.length ? (
                        <Group>
                           {pr.checks.map((one, index) => (
                              <LineRow
                                 key={`${one.name}${index}`}
                                 lead={<Icon name={CHECKS[one.state][0]} size={18} color={inks[one.state]} />}
                                 title={one.name}
                                 text={<Text style={{ color: inks[one.state] }}>{t(CHECKS[one.state][1])}</Text>}
                                 age={one.tookMs && one.state !== 'pending' ? took(one.tookMs) : undefined}
                                 onPress={() => openCheck(one)}
                              />
                           ))}
                        </Group>
                     ) : (
                        <Text style={{ fontSize: 14, color: colors.muted }}>{t('No checks yet.')}</Text>
                     )}
                  </View>
                  {(!!notes.length || !!notesProblem) && (
                     <View>
                        <Section>{t('Open comments')}</Section>
                        {!!notesProblem && <Text style={{ fontSize: 14, lineHeight: 20, color: colors.error }}>{notesProblem}</Text>}
                        <Group>
                           {notes.map((one) => (
                              <LineRow
                                 key={one.id}
                                 lead={<Icon name="MessageSquare" size={18} color={colors.muted} />}
                                 title={[one.who, one.path?.split('/').at(-1)].filter(Boolean).join(' · ')}
                                 text={one.text.replace(/\s+/g, ' ')}
                                 onPress={() => setNote(one)}
                              />
                           ))}
                        </Group>
                     </View>
                  )}
               </>
            )}
         </ScrollView>
         <Sheet
            title={check?.name ?? ''}
            open={!!check}
            close={() => setCheck(undefined)}
            footer={
               <View style={{ gap: 8, paddingHorizontal: 16, paddingTop: 12 }}>
                  {check?.state === 'failure' && (
                     <Button
                        wide
                        variant="primary"
                        label={t('Ask an agent to fix it')}
                        disabled={!log}
                        onPress={() => {
                           setCheck(undefined);
                           setGiving(checkForAgent(pr!.number, check.name, typeof log === 'object' ? log : { places: [], log: '' }, check.url));
                        }}
                     />
                  )}
                  {check?.state === 'failure' && check.again && (
                     <Button
                        wide
                        variant="secondary"
                        label={failed > 1 ? t('Run the failed checks again') : t('Run it again')}
                        busy={busy === 'rerun'}
                        disabled={!online}
                        onPress={() => void act('rerun', 'mobile.rerunChecks').then((done) => done && setCheck(undefined))}
                     />
                  )}
                  {link(check?.url)}
               </View>
            }
         >
            {check && (
               <View style={{ gap: 10, paddingHorizontal: 16 }}>
                  <Text style={{ fontSize: 14, lineHeight: 20, color: inks[check.state] }}>{[t(CHECKS[check.state][1]), check.tookMs && took(check.tookMs)].filter(Boolean).join(' · ')}</Text>
                  {check.state === 'failure' &&
                     (!log ? (
                        <ActivityIndicator accessibilityLabel={t('Loading')} color={colors.muted} />
                     ) : typeof log === 'string' ? (
                        <Text selectable style={{ fontSize: 14, lineHeight: 20, color: colors.error }}>{log}</Text>
                     ) : (
                        <>
                           {!!log.places.length && body(log.places.map((place) => `${placeOf(place)}\n${place.text}`).join('\n\n'))}
                           {log.log ? body(log.log.slice(-MOST_SHOWN)) : !log.places.length && <Text style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('This check keeps its log on its own page.')}</Text>}
                        </>
                     ))}
               </View>
            )}
         </Sheet>
         <Sheet
            title={note?.who ?? ''}
            open={!!note}
            close={() => setNote(undefined)}
            footer={
               <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
                  <Button
                     wide
                     variant="primary"
                     label={t('Give to an agent')}
                     onPress={() => {
                        setGiving(noteForAgent(pr!.number, note!));
                        setNote(undefined);
                     }}
                  />
               </View>
            }
         >
            {note && (
               <View style={{ gap: 10, paddingHorizontal: 16 }}>
                  {!!note.path && <Text selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.muted }}>{placeOf(note)}</Text>}
                  <Text prose selectable style={{ fontSize: 16, lineHeight: 23, color: colors.text }}>{note.text}</Text>
               </View>
            )}
         </Sheet>
         <Sheet
            title={merging ? t('Merge #{0} into {1}?', merging.number, merging.base ?? '?') : ''}
            open={!!merging}
            close={() => busy !== 'merge' && setMerging(undefined)}
            footer={
               <View style={{ gap: 8, paddingHorizontal: 16, paddingTop: 12 }}>
                  {/* An open panel covers the message at the top. VI: Bảng đang mở che dòng thông báo ở trên. */}
                  {!!refusal && <Text accessibilityRole="alert" selectable style={{ fontSize: 14, lineHeight: 20, color: colors.error }}>{refusal}</Text>}
                  <Button wide variant="primary" label={t('Merge')} busy={busy === 'merge'} disabled={!online || !way || !!refusal} onPress={() => void act('merge', 'mobile.mergePr', view!.branch, merging!.head, way).then((done) => done && setMerging(undefined))} />
                  <Button wide variant="secondary" label={t('Cancel')} disabled={busy === 'merge'} onPress={() => setMerging(undefined)} />
               </View>
            }
         >
            {merging && (
               <View style={{ gap: 6 }}>
                  <Text style={{ paddingHorizontal: 16, textAlign: 'center', fontSize: 14, lineHeight: 21, color: colors.muted }}>
                     {merging.title}
                     {'\n'}
                     {t('At commit {0}. The branch is kept.', merging.head?.slice(0, 9))}
                  </Text>
                  {!ways && !refusal && <ActivityIndicator accessibilityLabel={t('Loading')} color={colors.muted} />}
                  {ways?.map((one) => <SheetRow key={one} icon={<Icon name="GitBranch" color={colors.muted} />} label={t(WAYS[one][0])} about={t(WAYS[one][1])} checked={one === way} onPress={() => setWay(one)} />)}
               </View>
            )}
         </Sheet>
         {/* It waits in the message box of the chat, to be read and sent by the person. VI: Nó nằm chờ trong ô nhập của chat, để người dùng đọc rồi tự gửi. */}
         <ChatPicker
            title={t('Give to an agent')}
            open={!!giving}
            close={() => setGiving(undefined)}
            none={t('No chat is open. Open one first.')}
            pick={(to, { chatId }) => giving && changeDraft(to, chatId!, (now) => ({ text: [now.text.trimEnd(), giving].filter(Boolean).join('\n\n') }))}
         />
      </>
   );
}
