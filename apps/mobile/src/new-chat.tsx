// The page of a new chat on a project's desk, or on the shared one (DTD-2403): which agent, which repository when the project has several, on its
// main branch or on a branch of its own, and the first message. Nothing is opened on the computer until it is sent.
// VI: Trang chat mới trên bàn của một dự án, hoặc trên Bàn chung (DTD-2403): agent nào, repository nào khi dự án có nhiều, ở nhánh chính hay nhánh
// VI: riêng, và tin nhắn đầu tiên. Chưa gửi thì chưa mở gì trên máy tính.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useDesks } from './desks';
import { say } from './flows';
import { LostAnswer } from './link';
import { useMentions } from './mentions';
import { AGENT_NAMES, branchWords, DESK, groupOf, problemText, repoOf, rowsOf, taskDraft, taskIn } from './places';
import { Pressable } from './press';
import type { PhoneNewWorktree, PhoneOpenOptions, PhoneTask, PhoneTasks } from './protocol';
import { back, call, callOnce, changeDraft, EMPTY_DRAFT, getState, newOnce, openPlace, refresh, sendDraft, toast, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Button, Composer, Connection, Icon, Screen, Sheet, SheetRow, useTop, type IconName } from './ui';
import { t } from './words';

type Way = 'main' | 'here' | 'own';
function Segments<T extends string>({ label, parts, chosen, choose }: { label: string; parts: { id: T; name: string; icon?: IconName }[]; chosen: T; choose: (id: T) => void }) {
   const { colors } = useColors();
   return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
         <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', padding: 3, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
            {parts.map(({ id, name, icon }) => (
               <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: id === chosen }} hitSlop={{ top: 4, bottom: 4 }} onPress={() => choose(id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38, maxWidth: 220, paddingHorizontal: 12, borderRadius: 8, backgroundColor: id === chosen ? colors.subtle : undefined }}>
                  {icon && <Icon name={icon} size={15} color={id === chosen ? colors.text : colors.muted} />}
                  <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, color: id === chosen ? colors.text : colors.muted }}>{name}</Text>
               </Pressable>
            ))}
         </View>
      </ScrollView>
   );
}

export function NewChat({ hostId, desk, tree: given }: { hostId: string; desk: string; tree?: string }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const rows = rowsOf(useDesks(hostId));
   // Kept like the words of any chat, so they are there again after leaving, and after a computer that did not do it.
   // VI: Được giữ như chữ của mọi chat, nên vẫn còn khi rời trang rồi quay lại, hoặc khi máy tính không làm được.
   const box = `new:${desk}`;
   const { text } = useStore((state) => state.drafts[`${hostId}:${box}`]) ?? EMPTY_DRAFT;
   const setText = (words: string) => changeDraft(hostId, box, () => ({ text: words }));
   const project = view?.projects?.find(({ id }) => id === desk);
   const repos = project?.repos ?? [];
   const [repoId, setRepo] = useState(given && repoOf(given));
   const repo = repos.find(({ id }) => id === repoId) ?? repos[0];
   const treeAt = (id?: string) => view?.worktrees.find((tree) => tree.id === id);
   const main = treeAt(repo?.main);
   // The branch it was opened from, offered beside the two. VI: Nhánh mà từ đó trang được mở, đưa ra cạnh hai lựa chọn kia.
   const from = given && given !== repo?.main && repo && repoOf(given) === repo.id ? treeAt(given) : undefined;
   const [chosen, setWay] = useState<Way>(from && !from.gone ? 'here' : 'main');
   const way = chosen === 'here' && !from ? 'main' : chosen;
   const place = !repo ? DESK : way === 'here' ? from!.id : repo.main;
   const wordsOf = (tree: typeof main) => (tree && project && branchWords(tree, project)) ?? '';
   const [agents, setAgents] = useState<PhoneOpenOptions['agents']>();
   const [agent, setAgent] = useState<string>();
   const [picking, setPicking] = useState<'agent' | 'task'>();
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const kind = agent ?? agents?.[0]?.id;
   useEffect(() => {
      if (online && !agents) call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then((options) => (setProblem(options.agents.length ? '' : t('No agent is set up on this computer.')), setAgents(options.agents)), (cause) => setProblem(problemText(cause)));
   }, [online]);
   const mentions = useMentions({ hostId, worktreeId: place, text, setText });
   const near = way === 'own' || place === DESK ? undefined : rows.find((row) => row.kind === 'chat' && row.tree === place && ['working', 'waiting'].includes(groupOf(row.state)));
   const task = taskIn(text);

   // A branch and its folder may take minutes. Who went elsewhere meanwhile is told, not taken there. VI: Tạo nhánh và thư mục có thể mất vài phút. Ai đã sang
   // VI: chỗ khác trong lúc đó thì được báo, không bị kéo về.
   const top = useTop();
   const front = useRef(top);
   front.current = top;
   useEffect(() => () => void (front.current = false), []);
   const kept = useRef<{ what: string; once: string }>(undefined);
   const once = (what: string) => (kept.current?.what === what ? kept.current : (kept.current = { what, once: newOnce() })).once;
   const send = async () => {
      const words = (getState().drafts[`${hostId}:${box}`] ?? EMPTY_DRAFT).text.trim();
      if (!words || !kind || busy || !online) return;
      setBusy(true);
      setProblem('');
      const given = taskIn(words);
      try {
         let at = place;
         let chatId: string | undefined;
         if (way === 'own') {
            const name = words.split('\n').map((line) => line.trim()).filter((line) => line && taskIn(line) !== given).at(0);
            const asked = { name: [given, name].filter(Boolean).join(' ').slice(0, 60), kind, message: words };
            const made = await callOnce<PhoneNewWorktree>(hostId, once(JSON.stringify([place, asked])), 'mobile.newWorktree', place, asked);
            ({ worktreeId: at, chatId } = made);
            if (made.behind) toast(t('The newest {0} could not be fetched, so the branch starts from what the computer has.', made.behind));
            if (made.unsent && chatId) {
               changeDraft(hostId, chatId, () => ({ text: words }));
               toast(t('The chat is open, but your message was not sent: {0}', say(made.unsent)));
            }
         } else {
            ({ chatId } = await call<{ chatId?: string }>(hostId, 'mobile.openTab', place, kind));
            if (chatId) {
               changeDraft(hostId, chatId, () => ({ text: words }));
               // The chat shows it on its way, and has the words back in its box if it fails. VI: Chat hiện tin đang gửi, và nhận lại chữ vào ô nhập nếu lỗi.
               void sendDraft(hostId, chatId, undefined, 'chat.message', chatId, words, ...(given ? [[], given] : []));
            }
         }
         kept.current = undefined;
         changeDraft(hostId, box, () => EMPTY_DRAFT);
         setTimeout(() => refresh(hostId, 0), 1000);
         if (!front.current) toast(t('The new chat is open: {0}', words.split('\n')[0].slice(0, 60)));
         else if (chatId) openPlace(hostId, at, chatId);
         else back();
      } catch (cause) {
         if (!(cause instanceof LostAnswer)) kept.current = undefined;
         setProblem(cause instanceof LostAnswer ? t('The connection dropped. The chat may be open already: look on the desk before you send again.') : problemText(cause));
      } finally {
         setBusy(false);
      }
   };
   const note = place === DESK
      ? t('On the shared desk, in no project.')
      : way === 'own'
        ? t('Flowie makes a branch, named after your first message, from the newest version of the usual branch when you send. The main folder is left alone.')
        : way === 'here'
          ? t('Works on the branch {0}, beside what is open there.', wordsOf(from))
          : t('Works right in the main folder, on {0}.', wordsOf(main));
   return (
      <Screen
         page
         footer={
            <View style={{ gap: 8, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 }}>
               {!!problem && <Text accessibilityLiveRegion="polite" style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 20, color: colors.error }}>{problem}</Text>}
               {busy && <Text accessibilityLiveRegion="polite" style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 20, color: colors.muted }}>{way === 'own' ? t('Making the branch and its folder. This can take a while.') : t('Opening…')}</Text>}
               <Composer value={text} onChange={setText} send={() => void send()} ready={!!text.trim() && !!kind && !busy && online} placeholder={t('Message {0}, @ to mention files', AGENT_NAMES[kind ?? ''] ?? t('the agent'))} {...mentions} hold={!!picking} />
            </View>
         }
      >
         <Connection hostId={hostId} />
         <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: 10, paddingHorizontal: 16, paddingVertical: 12 }}>
            <Pressable accessibilityRole="button" accessibilityHint={t('Choose another agent')} disabled={!agents || agents.length < 2} onPress={() => setPicking('agent')} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
               {!!kind && <AgentIcon agent={kind} size={24} />}
               <Text style={{ fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text }}>{kind ? AGENT_NAMES[kind] ?? kind : '…'}</Text>
               {(agents?.length ?? 0) > 1 && <Icon name="ChevronDown" size={18} color={colors.muted} />}
            </Pressable>
            {repos.length > 1 && <Segments label={t('Repository')} parts={repos.map(({ id, name }) => ({ id, name }))} chosen={repo!.id} choose={setRepo} />}
            {!!repo && (
               <Segments<Way>
                  label={t('Branch')}
                  parts={[{ id: 'main', name: t('Main branch'), icon: 'GitBranch' }, ...(from && !from.gone ? [{ id: 'here' as const, name: from.branch || from.name, icon: 'GitBranch' as const }] : []), { id: 'own', name: t('Own branch'), icon: 'Plus' }]}
                  chosen={way}
                  choose={setWay}
               />
            )}
            {!!view?.tasks && !!repo && <Button variant="secondary" icon="SquareKanban" label={task ?? t('Link a task')} onPress={() => setPicking('task')} style={{ alignSelf: 'flex-start' }} />}
            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.muted }}>{note}</Text>
            {!!near && <Text style={{ fontSize: 13, lineHeight: 19, color: colors.attention }}>{t('“{0}” is at work there. Choose “Own branch” so the two do not write over each other.', near.title)}</Text>}
         </ScrollView>
         <Sheet title={t('Agent')} open={picking === 'agent'} close={() => setPicking(undefined)}>
            {agents?.map(({ id, name }) => <SheetRow key={id} icon={<AgentIcon agent={id} size={24} />} label={name} checked={id === kind} onPress={() => (setAgent(id), setPicking(undefined))} />)}
         </Sheet>
         <TaskSheet hostId={hostId} worktreeId={place} open={picking === 'task'} close={() => setPicking(undefined)} pick={({ id }) => setText(taskDraft(id, text))} />
      </Screen>
   );
}

function TaskSheet({ hostId, worktreeId, open, close, pick }: { hostId: string; worktreeId: string; open: boolean; close: () => void; pick: (task: PhoneTask) => void }) {
   const { colors } = useColors();
   const [read, setRead] = useState<{ at: string; tasks?: PhoneTask[]; problem?: string }>();
   useEffect(() => {
      if (!open) return;
      let mine = true;
      call<PhoneTasks>(hostId, 'mobile.tasks', worktreeId, false).then(
         ({ columns }) => mine && setRead({ at: worktreeId, tasks: columns.filter(({ category }) => category !== 'COMPLETED' && category !== 'CANCELED').flatMap(({ tasks }) => tasks) }),
         (cause) => mine && setRead({ at: worktreeId, problem: problemText(cause) })
      );
      return () => void (mine = false);
   }, [open, worktreeId]);
   const now = read?.at === worktreeId ? read : undefined;
   return (
      <Sheet title={t('Flowie tasks of this project')} open={open} close={close}>
         {now?.tasks?.length ? (
            now.tasks.map((task) => <SheetRow key={task.id} icon={<Icon name="SquareKanban" color={colors.muted} />} label={task.title} about={task.id} onPress={() => (pick(task), close())} />)
         ) : (
            <Text style={{ paddingHorizontal: 16, fontSize: 14, lineHeight: 20, color: now?.problem ? colors.error : colors.muted }}>{now?.problem ?? (now ? t('No open tasks') : t('Loading…'))}</Text>
         )}
      </Sheet>
   );
}
