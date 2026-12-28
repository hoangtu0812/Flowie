// The workers of a chat, over its messages (DTD-2171): a tree of who gave work to whom, each with how it stands, what it does and for how
// long. From ⋯ the person writes to one, opens its chat or stops it, and "Add a worker" gives the chat one more. The computer does each as
// the chat itself would, so its limits on access and depth hold.
// VI: Các worker của một chat, nằm trên các tin nhắn (DTD-2171): cây ai giao việc cho ai, mỗi worker có tình trạng, việc đang làm và thời gian.
// VI: Từ ⋯ người dùng nhắn, mở chat hoặc dừng một worker, và "Thêm worker" giao thêm cho chat một worker. Máy tính làm mỗi việc như chính chat
// VI: đó làm, nên giới hạn về quyền và số tầng vẫn giữ.
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { buzz } from './haptics';
import { DESK, groupOf, onePerProject, problemText, sayOf, type Row } from './places';
import { Pressable } from './press';
import { Rows } from './rows';
import { callOnce, newOnce, refresh, show, toast, useStore } from './store';
import { standing, TabRow } from './tab-row';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { Button, Icon, IconButton, KindIcon, PickRow, Sheet, SheetRow } from './ui';
import { t } from './words';

// Words for one call. Sent again unchanged after a lost connection they are the same call, so the computer does it once.
// VI: Lời cho một lệnh. Gửi lại nguyên như cũ sau khi mất kết nối thì vẫn là lệnh đó, nên máy tính chỉ làm một lần.
export function useWords(hostId: string, done: () => void) {
   const [text, setText] = useState('');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const once = useRef('');
   const write = (next: string) => {
      once.current = '';
      setText(next);
   };
   const run = async (method: string, ...args: unknown[]) => {
      setBusy(true);
      setProblem('');
      try {
         await callOnce(hostId, (once.current ||= newOnce()), method, ...args);
         write('');
         refresh(hostId, 0);
         done();
      } catch (cause) {
         setProblem(problemText(cause));
      } finally {
         setBusy(false);
      }
   };
   return { text, write, busy, problem, run };
}

export function Words({ label, holder = label, tall, single, ...words }: { label: string; holder?: string; tall?: boolean; single?: boolean; text: string; write: (text: string) => void }) {
   const { colors } = useColors();
   return (
      <TextInput
         accessibilityLabel={label}
         placeholder={holder}
         placeholderTextColor={colors.muted}
         value={words.text}
         onChangeText={words.write}
         multiline={!single}
         style={{ flex: tall || single ? undefined : 1, minHeight: tall ? 110 : 48, maxHeight: 200, textAlignVertical: 'top', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, lineHeight: 22, color: colors.text, backgroundColor: colors.subtle }}
      />
   );
}

export function Problem({ text }: { text: string }) {
   const { colors } = useColors();
   // An open panel covers the message at the top. VI: Bảng đang mở che dòng thông báo ở trên.
   return text ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 14, lineHeight: 20 }}>{text}</Text> : null;
}

export function Crew({ hostId, lead, add }: { hostId: string; lead: Row; add: () => void }) {
   const { colors } = useColors();
   const [open, setOpen] = useState(true);
   const [chosen, setChosen] = useState<Row>();
   const [asking, setAsking] = useState(false);
   const view = useStore((state) => state.homes[hostId]);
   const may = view?.crew;
   const { crew } = lead;
   // The tab of one that is done closes after a while: it still counts. VI: Tab của worker đã xong tự đóng sau một lúc: nó vẫn được tính.
   const ids = [lead, ...crew].map(({ chatId }) => chatId);
   const closed = Object.entries(view?.workers ?? {}).filter(([id, { chatId, done }]) => done && !!chatId && ids.includes(chatId) && !ids.includes(id)).length;
   const count = crew.length + closed;
   const done = closed + crew.filter(({ state }) => groupOf(state) === 'done').length;
   return (
      <View style={{ marginHorizontal: 12, marginBottom: 4, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.card }}>
         <Pressable android_ripple={{ color: colors.border }} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 14 }}>
            <Icon name="Network" size={18} color={colors.text} />
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: colors.text }}>{count === 1 ? t('1 worker, {0} done', done) : t('{0} workers, {1} done', count, done)}</Text>
            <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={18} color={colors.muted} />
         </Pressable>
         {open && (
            <ScrollView style={{ maxHeight: 260, borderTopWidth: 1, borderColor: colors.border }} contentContainerStyle={{ padding: 3 }}>
               <Rows>
               {crew.map((worker) => (
                  <View key={worker.key} style={{ flexDirection: 'row', alignItems: 'center' }}>
                     <View style={{ flex: 1 }}>
                        <TabRow hostId={hostId} row={worker} small onPress={() => show(worker.route)} />
                     </View>
                     {may && (
                        <IconButton
                           name="Ellipsis"
                           label={t('More for {0}', worker.title)}
                           onPress={() => {
                              setChosen(worker);
                              setAsking(true);
                           }}
                        />
                     )}
                  </View>
               ))}
               </Rows>
               {may && <SheetRow icon={<Icon name="Plus" size={18} color={colors.link} />} label={t('Add a worker')} ink={colors.link} onPress={add} />}
            </ScrollView>
         )}
         {chosen && <WorkerSheet key={chosen.key} hostId={hostId} lead={lead} worker={crew.find(({ key }) => key === chosen.key) ?? chosen} open={asking} close={() => setAsking(false)} />}
      </View>
   );
}

function WorkerSheet({ hostId, lead, worker, open, close }: { hostId: string; lead: Row; worker: Row; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const words = useWords(hostId, close);
   const stop = useWords(hostId, () => {
      close();
      toast(t('{0} stopped. “{1}” is told.', worker.title, lead.title));
   });
   // Those it gave work to, itself or through them, come right after it. VI: Các worker nó giao việc, trực tiếp hay qua chúng, đứng ngay sau nó.
   const after = lead.crew.slice(lead.crew.findIndex(({ key }) => key === worker.key) + 1);
   const end = after.findIndex(({ depth = 0 }) => depth <= (worker.depth ?? 0));
   const under = after.slice(0, end < 0 ? undefined : end).filter(({ running }) => running);
   const { text, step } = sayOf(worker, view);
   const about = [standing(worker), step ?? text].filter(Boolean).join(' · ');
   const halt = (all: boolean) => void stop.run('mobile.stopWorker', lead.chatId, worker.chatId, all);
   const icon = <Icon name="Square" color={colors.error} />;
   return (
      <Sheet title={worker.title} open={open} close={close}>
         <View style={{ gap: 10, paddingHorizontal: 16, paddingBottom: 6 }}>
            {!!about && <Text numberOfLines={4} style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{about}</Text>}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
               <Words label={t('Write to this worker')} text={words.text} write={words.write} />
               <IconButton
                  name="ArrowUp"
                  label={t('Send')}
                  primary
                  round
                  disabled={words.busy || !words.text.trim()}
                  onPress={() => {
                     buzz();
                     void words.run('mobile.tellWorker', lead.chatId, worker.chatId, words.text.trim());
                  }}
               />
            </View>
            <Problem text={words.problem || stop.problem} />
         </View>
         <SheetRow
            icon={<KindIcon row={worker} size={22} />}
            label={t('Open its chat')}
            onPress={() => {
               close();
               show(worker.route);
            }}
         />
         {worker.running && !!under.length && (
            <SheetRow icon={icon} disabled={stop.busy} label={t('Stop it and the {0} under it', under.length)} about={under.map(({ title }) => title).join(', ')} onPress={() => halt(true)} />
         )}
         {worker.running && (
            <SheetRow icon={icon} disabled={stop.busy} label={under.length ? t('Stop only this one') : t('Stop this worker')} about={t('“{0}” is told. The other workers go on.', lead.title)} onPress={() => halt(false)} />
         )}
      </Sheet>
   );
}

// A chat of the shared desk belongs to no project, so there the person chooses one. VI: Chat của Bàn chung không thuộc dự án nào, nên ở đó người dùng chọn dự án.
export function AddWorker({ hostId, chatId, title, worktreeId, open, close }: { hostId: string; chatId: string; title: string; worktreeId: string; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const words = useWords(hostId, close);
   const [picked, setPicked] = useState<string>();
   const [choosing, setChoosing] = useState(false);
   const projects = worktreeId === DESK ? onePerProject(view) : [];
   const project = projects.find(({ id }) => id === picked) ?? projects[0];
   return (
      <Sheet
         title={choosing ? t('Project') : t('Add a worker')}
         open={open}
         close={() => (choosing ? setChoosing(false) : close())}
         left={choosing && <IconButton name="ChevronLeft" label={t('Back')} onPress={() => setChoosing(false)} />}
         footer={
            !choosing && (
               <View style={{ padding: 16, paddingBottom: 4, gap: 8 }}>
                  <Problem text={words.problem} />
                  <Button
                     wide
                     variant="primary"
                     label={t('Start the worker')}
                     busy={words.busy}
                     disabled={!words.text.trim() || (worktreeId === DESK && !project)}
                     onPress={() => {
                        buzz();
                        void words.run('mobile.startWorker', chatId, words.text.trim(), ...(project ? [project.id] : []));
                     }}
                  />
               </View>
            )
         }
      >
         {choosing ? (
            projects.map(({ id, repo }) => (
               <SheetRow
                  key={id}
                  icon={<Icon name="Folder" color={colors.muted} />}
                  label={repo}
                  checked={id === project?.id}
                  onPress={() => {
                     setPicked(id);
                     setChoosing(false);
                  }}
               />
            ))
         ) : (
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <Words tall label={t('What should this worker do?')} text={words.text} write={words.write} />
               {project && <PickRow label={t('Project')} value={project.repo} onPress={() => setChoosing(true)} />}
               <Text style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('It works in a worktree of its own and reports to “{0}”.', title)}</Text>
            </View>
         )}
      </Sheet>
   );
}
