// The tiles of a desk as rows, each with the newest line of what is in it: what a chat said last, the last line of a terminal, what Git
// lists, where a file is, the address of a page. A chat that gives work to others has them under it.
// VI: Các ô của một bàn thành từng dòng, mỗi dòng kèm nội dung mới nhất: câu cuối của chat, dòng cuối của terminal, những gì Git liệt kê, nơi
// VI: chứa file, địa chỉ của trang web. Chat giao việc cho chat khác thì có chúng ở bên dưới.
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { View } from 'react-native';
import { Bot } from './bot';
import { useChecksLine } from './checks';
import { Ring } from './effects';
import { isBroken, nowOf, say } from './flows';
import { groupOf, problemText, type Row } from './places';
import { useProcessesLine } from './processes';
import type { PhoneChanges, PhoneFlowRun } from './protocol';
import { botIn, botName, countsOf, liveIn, poseOf, waitsForYou, type RoomNow } from './room';
import { Rows } from './rows';
import { call, listen, navigate, openRoom, show, useStore, watch } from './store';
import { BranchLine, ListRow, TabRow } from './tab-row';
import { Text } from './text';
import { STATE, useColors } from './theme';
import { Icon } from './ui';
import { many, t } from './words';

const EVERY = 30_000;

type Shown = { hostId: string; row: Row; live: boolean; front?: boolean; here?: string[]; working?: boolean };

// What Git lists, asked again now and then while the list is looked at. The last answer is kept for a row that is made again, as when the
// phone is turned. VI: Những gì Git liệt kê, thỉnh thoảng hỏi lại trong lúc danh sách đang được xem. Câu trả lời cuối được giữ cho dòng được
// VI: tạo lại, như khi xoay máy.
const lists = new Map<string, string>();
export function useGit(hostId: string, tree: string | undefined, live: boolean) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const [say, setSay] = useState(lists.get(`${hostId} ${tree}`) ?? '');
   useEffect(() => {
      if (!live || !online || !tree) return;
      let mine = true;
      const tell = (words: string) => {
         lists.set(`${hostId} ${tree}`, words);
         setSay(words);
      };
      const ask = () =>
         call<PhoneChanges>(hostId, 'mobile.changes', tree).then(
            ({ staged, unstaged }) => {
               if (!mine) return;
               const files = [...new Map([...staged, ...unstaged].map((file) => [file.path, file])).values()];
               const sum = (pick: 'added' | 'removed') => files.reduce((all, file) => all + file[pick], 0);
               const [added, removed] = [sum('added'), sum('removed')];
               tell(files.length ? t('{0} changed', many(files.length, 'file')) + (added || removed ? `, +${added} −${removed}` : '') : t('No changes'));
            },
            (cause) => mine && setSay(problemText(cause))
         );
      void ask();
      const timer = setInterval(() => AppState.currentState === 'active' && void ask(), EVERY);
      return () => {
         mine = false;
         clearInterval(timer);
      };
   }, [live, online, hostId, tree]);
   return say;
}

// The last line of each terminal, kept because the computer sends it again only once it changes. VI: Dòng cuối của từng terminal, được giữ lại vì máy tính chỉ gửi lại khi nó đổi.
const tails = new Map<string, string>();
function useTail(hostId: string, ptyId: string | undefined, live: boolean) {
   const asked = useStore((state) => live && !!state.homes[hostId]?.desks) && !!ptyId;
   const [line, setLine] = useState(tails.get(ptyId ?? '') ?? '');
   useEffect(() => {
      if (!asked) return;
      const end = listen(hostId, (channel, values) => {
         if (channel !== 'mobile:tail' || values[0] !== ptyId || !Array.isArray(values[1])) return;
         const last = (values[1] as string[]).findLast((one) => /[\p{L}\p{N}]/u.test(one))?.trim() ?? '';
         tails.set(ptyId, last);
         setLine(last);
      });
      const stop = watch(hostId, 'tail', ptyId);
      return () => {
         stop();
         end();
      };
   }, [asked, hostId, ptyId]);
   return line;
}

// The flow of a desk with tasks running through it, first of its rows: the step at work, or what it waits for. VI: Quy trình của bàn đang có task
// VI: chạy qua, đứng đầu các dòng của bàn: bước đang làm, hoặc điều nó đang chờ.
// `byBranch` on the desk of a project: it says where the task is done, unless the run broke, which its step explains. VI: `byBranch` trên bàn của một dự
// VI: án: nêu task đang làm ở đâu, trừ khi lần chạy bị hỏng, khi đó bước của nó giải thích.
export function FlowRow({ hostId, runs, byBranch }: { hostId: string; runs: PhoneFlowRun[]; byBranch?: boolean }) {
   const { colors } = useColors();
   const [first] = runs;
   const { state } = first;
   const waits = state === 'ask';
   const broken = isBroken(first);
   const word = waits ? t('Needs you') : broken ? t('Failed') : first.waiting ? t('Waiting') : state === 'run' ? t('Working') : state === 'done' ? t('Done') : t('Stopped');
   return (
      <ListRow
         icon={
            <View style={{ width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.subtle, borderWidth: waits ? 1.5 : 0, borderColor: colors.attention }}>
               {state === 'run' && !first.waiting && !broken && <Ring kind="work" color={STATE.working} radius={8} fill={colors.subtle} />}
               <Icon name="Workflow" size={18} color={colors.text} />
            </View>
         }
         title={t('Flow')}
         about={byBranch && !broken ? <BranchLine before={runs.length > 1 ? t('{0} tasks', runs.length) : (first.task.identifier ?? first.task.title)} branch={runs.length > 1 ? undefined : first.branch} /> : [runs.length > 1 ? t('{0} tasks', runs.length) : first.task.identifier, nowOf(first)].filter(Boolean).join(' · ')}
         attention={waits}
         right={<Text style={{ fontSize: 13, lineHeight: 17, color: waits ? colors.attention : broken ? colors.error : first.waiting ? colors.muted : state === 'run' ? colors.caution : state === 'done' ? colors.added : colors.muted }}>{word}</Text>}
         onPress={() => navigate({ name: 'flow', hostId, worktreeId: first.worktreeId, runId: first.id })}
      />
   );
}

// The PM of a desk's project, in the place of its flow: how many jobs there are and what waits, and the way to its room (DTD-2431).
// VI: PM của dự án trên bàn, đứng ở chỗ của dòng Quy trình: có bao nhiêu việc, điều gì đang chờ, và lối vào phòng của nó (DTD-2431).
export function PmRow({ hostId, room }: { hostId: string; room: RoomNow }) {
   const { colors } = useColors();
   const waits = waitsForYou(room);
   return (
      <ListRow
         here
         icon={<Bot cell={botIn(room, undefined, liveIn(room).length || waits ? poseOf(room) : 'sleep')} />}
         title={say(botName(room))}
         about={say(countsOf(room))}
         attention={waits}
         right={<Icon name="ChevronRight" size={16} color={colors.muted} />}
         onPress={() => openRoom(hostId, room.desk)}
      />
   );
}

export function DeskRow({ hostId, row, live, front, here, working }: Shown) {
   const git = useGit(hostId, row.kind === 'git' ? row.tree : undefined, live);
   const tail = useTail(hostId, row.kind === 'terminal' ? row.tab?.ptyId : undefined, live);
   const checks = useChecksLine(hostId, row.tree, live && row.kind === 'checks');
   const processes = useProcessesLine(hostId, row.tree, live && row.kind === 'processes');
   const path = row.tab?.path ?? '';
   const say =
      row.kind === 'git' ? git
      : row.kind === 'terminal' ? tail
      : row.kind === 'file' ? path.split('/').slice(0, -1).join('/')
      : row.kind === 'browser' ? path.replace(/^https?:\/\//, '').replace(/\/$/, '')
      : row.kind === 'diff' ? path
      : row.kind === 'chat' ? undefined
      : row.kind === 'checks' ? checks
      : row.kind === 'processes' ? processes
      : t('Shown on the computer only');
   return (
      <Rows>
         <TabRow key={row.key} hostId={hostId} row={row} say={say} front={front} here={here?.includes(row.key)} onPress={() => show(row.route)} />
         {row.crew.filter((worker) => !working || groupOf(worker.state) === 'working').map((worker) => (
            <TabRow key={worker.key} hostId={hostId} row={worker} small here={here?.includes(worker.key)} onPress={() => show(worker.route)} />
         ))}
      </Rows>
   );
}
