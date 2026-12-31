// A chat goes on in another worktree, asked for from the phone (DTD-2403): the branch under its name, the sheet to look at it or change it, what
// is said when the chat cannot go on where it is, and the way back after a move. The computer moves the chat and its files, and alone knows
// where a chat works. A computer without desks by project has none of this.
// VI: Chat sang làm tiếp ở worktree khác theo yêu cầu từ điện thoại (DTD-2403): nhánh nằm dưới tên chat, bảng để xem hoặc đổi nhánh, lời báo khi
// VI: chat không làm tiếp ở chỗ cũ được, và đường quay lại sau khi chuyển. Máy tính chuyển chat cùng file của nó, và chỉ máy tính biết chat đang
// VI: làm ở đâu. Máy tính chưa có bàn theo dự án thì không có phần này.
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useGit } from './desk-rows';
import { say } from './flows';
import { LostAnswer } from './link';
import { DESK, groupOf, isBranchName, problemText, repoOf, rowsOf, tabTitle, whereAt, wordsBranch } from './places';
import { useDesks } from './desks';
import { Pressable } from './press';
import type { PhoneBranches, PhoneMadeBranch, PhoneMisfit, PhoneMoveDone, PhoneMoveFile, PhoneMoveLook, PhoneMovePlace, PhoneNewWorktree } from './protocol';
import { call, callOnce, navigate, newOnce, openTab, refresh, toast, useStore } from './store';
import { Text, TextInput } from './text';
import { MONO, useColors } from './theme';
import { Button, Icon, IconButton, InTile, Sheet, SheetRow } from './ui';
import { many, t } from './words';

// What a chat says of its place. `stuck.said` has both languages, one a line, Vietnamese first; `held`: the computer is still putting a move
// back, and nothing else can be done until it has. VI: Chat cho biết gì về nơi nó làm. `stuck.said` có hai ngôn ngữ, mỗi thứ một dòng, tiếng Việt
// VI: trước; `held`: máy tính còn đang trả lại một lần chuyển, và chưa làm được gì khác cho tới khi xong.
export type MoveState = { worktreeId?: string; busy?: boolean; next?: { to: string }; stuck?: { to: string; made?: PhoneMadeBranch; files?: PhoneMisfit[]; said?: string; held?: true }; moving?: true };
export type MovedNote = { from: string; to: string; keep: 'take' | 'commit' | 'leave'; count: number; files?: string[]; back?: true };
// A worktree there is, or without `id` a branch to make first from where the chat is now; `made` when it was made for this very move. VI: Một worktree
// VI: đang có, hoặc khi không có `id` là một nhánh sẽ tạo trước từ chỗ chat đang làm; `made` khi nó được tạo cho chính lần chuyển này.
type Target = { id?: string; branch: string; made?: PhoneMadeBranch };
type Asked = { count: number; to?: Target; misfits?: PhoneMisfit[] };

const UNDO_MS = 12_000;
// Chats the person lets work beside another in one folder, until the app closes. VI: Các chat người dùng cho làm chung một thư mục với chat khác, tới khi app đóng.
const together = new Set<string>();

export function useMove({ hostId, chatId, worktreeId, title, before, near }: { hostId: string; chatId?: string; worktreeId: string; title: string; before?: string; near?: { chatId?: string; title: string } }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const [state, setState] = useState<MoveState>({});
   const [asked, setAsked] = useState<Asked>({ count: 0 });
   const [open, setOpen] = useState(false);
   const [moved, setMoved] = useState<string>();
   const was = useRef<string>(undefined);
   const undoing = useRef(false);
   const at = state.worktreeId ?? worktreeId;
   const where = chatId && at !== DESK ? whereAt(view, at) : undefined;
   const tree = view?.worktrees.find(({ id }) => id === at);
   // Said when it moves before the person's eyes, whoever asked for it, also at the end of a turn. VI: Báo khi chat chuyển trước mắt người dùng, dù ai yêu
   // VI: cầu, kể cả lúc hết lượt.
   useEffect(() => {
      if (!state.worktreeId) return;
      if (was.current && was.current !== state.worktreeId) {
         setMoved(undoing.current ? undefined : state.worktreeId);
         undoing.current = false;
         refresh(hostId, 0);
      }
      was.current = state.worktreeId;
   }, [state.worktreeId]);
   useEffect(() => {
      if (!moved) return;
      const timer = setTimeout(() => setMoved(undefined), UNDO_MS);
      return () => clearTimeout(timer);
   }, [moved]);
   const branchAt = (id: string) => whereAt(view, id)?.branch ?? id.split(/[\\/]/).at(-1)!;
   const ask = (to?: Target, misfits?: PhoneMisfit[]) => {
      setAsked(({ count }) => ({ count: count + 1, to, misfits }));
      setOpen(true);
   };
   const act = (method: string) => void call(hostId, method, chatId).catch((cause) => toast(problemText(cause)));
   if (!chatId || !where?.branch) return { at, told: setState };
   const main = view!.projects!.flatMap(({ repos }) => repos).find(({ id }) => id === repoOf(at))?.main;
   const { stuck } = state;
   const beside = near && !state.next && !together.has(`${hostId} ${chatId} ${at}`) ? near : undefined;
   const small = { small: true as const };
   const strip = state.moving ? (
      <Strip>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <ActivityIndicator color={colors.muted} />
            <Words>{t('Moving the chat to another worktree. A message sent now waits.')}</Words>
         </View>
      </Strip>
   ) : stuck?.held ? (
      <Strip bad buttons={<Button {...small} variant="primary" label={t('Try again now')} onPress={() => act('chat.moveRetry')} />}>
         <Words>{saidOf(stuck.said)}</Words>
      </Strip>
   ) : stuck ? (
      <Strip
         bad
         buttons={
            <>
               <Button {...small} variant="primary" label={t('Choose again')} onPress={() => ask({ id: stuck.to, branch: branchAt(stuck.to), made: stuck.made }, stuck.files)} />
               <Button {...small} variant="secondary" label={t('Stay on this branch')} onPress={() => act('chat.moveCancel')} />
            </>
         }
      >
         <Words bold>{t('Not moved to {0}; nothing has changed.', branchAt(stuck.to))}</Words>
         <Words>{stuck.files?.length ? t('The changes in {0} cannot go there.', pathsOf(stuck.files)) : saidOf(stuck.said)}</Words>
      </Strip>
   ) : tree?.gone ? (
      <GoneStrip hostId={hostId} at={at} main={main !== at ? main : undefined} mainBranch={main && branchAt(main)} ask={ask} />
   ) : moved && moved === at ? (
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 4, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
         <View style={{ flex: 1 }}><Words>{t('“{0}” now works on {1}', title, branchAt(moved))}</Words></View>
         {!state.busy && (
            <Button
               {...small}
               variant="secondary"
               label={t('Undo')}
               onPress={() => {
                  undoing.current = true;
                  setMoved(undefined);
                  void callOnce(hostId, newOnce(), 'chat.moveUndo', chatId).catch((cause) => {
                     undoing.current = false;
                     toast(problemText(cause));
                  });
               }}
            />
         )}
         <IconButton name="X" size={18} label={t('Close')} onPress={() => setMoved(undefined)} />
      </View>
   ) : beside ? (
      <BesideStrip
         hostId={hostId}
         chatId={chatId}
         at={at}
         branch={where.branch}
         near={beside}
         own={() => ask({ branch: wordsBranch(title) || `chat-${chatId.slice(0, 6)}` })}
         allow={() => {
            together.add(`${hostId} ${chatId} ${at}`);
            setState((now) => ({ ...now }));
         }}
      />
   ) : undefined;
   return {
      at,
      gone: !!tree?.gone,
      told: setState,
      strip,
      tag: <BranchTag before={before ?? where.before} branch={where.branch} own={at !== main} gone={!!tree?.gone} shared={!!near} next={state.next && branchAt(state.next.to)} press={() => ask()} />,
      sheet: <MoveSheet key={asked.count} hostId={hostId} chatId={chatId} title={title} at={at} here={where.branch} pr={where.pr} isMain={at === main} gone={!!tree?.gone} next={state.next && branchAt(state.next.to)} asked={asked} open={open} close={() => setOpen(false)} />,
   };
}

const pathsOf = (files: { path: string }[]) => files.slice(0, 3).map(({ path }) => path).join(', ') + (files.length > 3 ? ` (+${files.length - 3})` : '');
const saidOf = (said = '') => {
   const [vi, en = vi] = said.split('\n');
   return say({ vi, en });
};

// The chat can be read but not go on: its folder was deleted. Its branch is most often still there, as Flowie names the folder after it.
// VI: Chat đọc được nhưng không làm tiếp được: thư mục của nó đã bị xoá. Nhánh của nó thường vẫn còn, vì Flowie đặt tên thư mục theo nhánh.
function GoneStrip({ hostId, at, main, mainBranch, ask }: { hostId: string; at: string; main?: string; mainBranch?: string; ask: (to?: Target) => void }) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const [branch, setBranch] = useState<string>();
   const [busy, setBusy] = useState(false);
   // Asked again after the connection dropped, it is the same request. VI: Hỏi lại sau khi mất kết nối thì vẫn là cùng một yêu cầu.
   const once = useRef<string>(undefined);
   const folder = at.split(/[\\/]/).at(-1)!;
   useEffect(() => {
      if (!main || !online) return;
      let mine = true;
      call<PhoneBranches>(hostId, 'mobile.branches', main).then(({ names }) => mine && setBranch(names.find((name) => name === folder) ?? names.find((name) => name.split('/').at(-1) === folder)), () => {});
      return () => void (mine = false);
   }, [main, online, folder]);
   const again = async () => {
      setBusy(true);
      once.current ??= newOnce();
      try {
         const made = await callOnce<PhoneNewWorktree>(hostId, once.current, 'mobile.newWorktree', main, { branch, again: true });
         once.current = undefined;
         refresh(hostId, 0);
         // In the old folder it is where the chat works already. VI: Nằm đúng thư mục cũ thì đó chính là nơi chat đang làm.
         if (made.worktreeId === at) toast(t('The worktree of {0} is back', made.branch));
         else ask({ id: made.worktreeId, branch: made.branch });
      } catch (cause) {
         if (!(cause instanceof LostAnswer)) once.current = undefined;
         toast(problemText(cause));
      } finally {
         setBusy(false);
      }
   };
   return (
      <Strip
         bad
         buttons={
            <>
               {!!main && <Button small variant="primary" disabled={busy || !online} label={t('Go on in {0}', mainBranch!)} onPress={() => ask({ id: main, branch: mainBranch! })} />}
               {branch ? <Button small variant="secondary" busy={busy} disabled={!online} label={t('Bring the branch back')} onPress={() => void again()} /> : <Button small variant="secondary" label={t('Choose another branch')} onPress={() => ask()} />}
            </>
         }
      >
         <Words bold>{t('The worktree of this chat is gone.')}</Words>
         <Words>{t('You can still read it. To go on, choose where the chat works.')}</Words>
      </Strip>
   );
}

// Another agent is at work in the same folder; once both have written one file, that file is named. VI: Có agent khác đang làm trong cùng thư mục; khi cả
// VI: hai đã ghi cùng một file thì nêu tên file đó.
function BesideStrip({ hostId, chatId, at, branch, near, own, allow }: { hostId: string; chatId: string; at: string; branch: string; near: { chatId?: string; title: string }; own: () => void; allow: () => void }) {
   // Asked again when what is not committed there changes. VI: Hỏi lại khi phần chưa commit ở đó thay đổi.
   const changed = useGit(hostId, at, true);
   const [both, setBoth] = useState<PhoneMoveFile[]>([]);
   useEffect(() => {
      if (!near.chatId) return setBoth([]);
      let mine = true;
      call<PhoneMoveLook>(hostId, 'mobile.moveLook', chatId).then(({ files }) => mine && setBoth(files.filter((file) => file.mine && file.others.includes(near.chatId!))), () => {});
      return () => void (mine = false);
   }, [near.chatId, changed]);
   const move = <Button small variant="primary" label={t('Move this chat to its own branch')} onPress={own} />;
   return both.length ? (
      <Strip
         bad
         buttons={
            <>
               {move}
               <Button small variant="secondary" label={t('See the changes')} onPress={() => navigate({ name: 'changes', hostId, worktreeId: at, chatId })} />
               <Button small variant="secondary" label={t('Stop “{0}”', near.title)} onPress={() => void call(hostId, 'chat.stop', near.chatId).catch((cause) => toast(problemText(cause)))} />
            </>
         }
      >
         <Words bold>{t('Both agents changed {0}.', pathsOf(both))}</Words>
         <Words>{t('Look before you commit: both parts are in the same file.')}</Words>
      </Strip>
   ) : (
      <Strip buttons={<>{move}<Button small variant="secondary" label={t('Work side by side')} onPress={allow} /></>}>
         <Words>{t('“{0}” is also at work on {1}. The two can write over each other.', near.title, branch)}</Words>
      </Strip>
   );
}

function Words({ bold, children }: { bold?: boolean; children: string }) {
   const { colors } = useColors();
   return <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: bold ? '600' : '400', color: colors.text }}>{children}</Text>;
}
function Strip({ bad, buttons, children }: { bad?: boolean; buttons?: ReactNode; children: ReactNode }) {
   const { colors } = useColors();
   const ink = bad ? colors.error : colors.attention;
   return (
      <View accessibilityLiveRegion="polite" style={{ gap: 4, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: ink + '55', backgroundColor: ink + '17' }}>
         {children}
         {buttons && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 6 }}>{buttons}</View>}
      </View>
   );
}

// The branch under a chat's name. In a tile the bar above names the project. VI: Nhánh dưới tên chat. Trong ô thì thanh phía trên đã nêu dự án.
function BranchTag({ before, branch, own, gone, shared, next, press }: { before: string; branch: string; own: boolean; gone: boolean; shared: boolean; next?: string; press: () => void }) {
   const { colors } = useColors();
   const tile = useContext(InTile);
   const ink = gone ? colors.error : shared ? colors.attention : colors.text;
   const isInline = !!tile && !tile.page;
   // Of a project with several repositories the branch is told with its repository; one just named beside it is not told twice.
   // VI: Với dự án nhiều repo, nhánh được nêu kèm repo; repo vừa nêu ngay bên cạnh thì không nêu lại.
   const words = next ? `→ ${next}` : isInline || !branch.startsWith(`${before} · `) ? branch : branch.slice(before.length + 3);
   return (
      <View style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
         {!isInline && <Text numberOfLines={1} style={{ flexShrink: 1, maxWidth: '45%', fontSize: 13, lineHeight: 18, color: colors.muted }}>{before}</Text>}
         <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Branch {0}', next ? `${branch}, ${t('moves to {0} when this turn ends', next)}` : shared ? `${branch}, ${t('another agent works there too')}` : branch)}
            accessibilityHint={t('Look at it or change it')}
            hitSlop={{ top: 10, bottom: 10, left: 4, right: 8 }}
            onPress={press}
            style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 26, paddingHorizontal: 8, borderRadius: 8, backgroundColor: gone ? colors.error + '1f' : shared ? colors.attention + '1f' : own ? colors.link + '1f' : colors.subtle }}
         >
            <Icon name={gone ? 'CircleAlert' : next ? 'Timer' : 'GitBranch'} size={13} color={ink} />
            {/* Cut at its start, so the repository goes before the branch does. VI: Cắt từ đầu, nên tên repo mất trước tên nhánh. */}
            {!(isInline && tile.tight === 2) && <Text numberOfLines={1} ellipsizeMode="head" style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: ink }}>{words}</Text>}
            <Icon name="ChevronDown" size={12} color={colors.muted} />
         </Pressable>
      </View>
   );
}

type SheetGiven = { hostId: string; chatId: string; title: string; at: string; here: string; pr?: number; isMain: boolean; gone: boolean; next?: string; asked: Asked; open: boolean; close: () => void };
// Where the chat is and where it may go; then, when files are not committed or the agent is at work, what to do about them.
// VI: Chat đang ở đâu và sang được đâu; sau đó, khi còn file chưa commit hoặc agent đang làm, thì hỏi cách xử lý.
function MoveSheet({ hostId, chatId, title, at, here, pr, isMain, gone, next, asked, open, close }: SheetGiven) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const rows = rowsOf(useDesks(hostId));
   const [look, setLook] = useState<PhoneMoveLook>();
   const [to, setTo] = useState<Target>();
   const [now, setNow] = useState(false);
   const [keep, setKeep] = useState<'take' | 'commit' | 'leave'>('leave');
   const [files, setFiles] = useState<string[]>([]);
   const [bad, setBad] = useState(asked.misfits ?? []);
   const [name, setName] = useState(() => wordsBranch(title));
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   // Asked again after the connection dropped, it is the same request, so the computer does not do it twice. VI: Hỏi lại sau khi mất kết nối thì vẫn là
   // VI: cùng một yêu cầu, nên máy tính không làm hai lần.
   const kept = useRef<{ what: string; once: string }>(undefined);
   const sure = async <T,>(method: string, ...args: unknown[]) => {
      const what = JSON.stringify([method, args]);
      if (kept.current?.what !== what) kept.current = { what, once: newOnce() };
      try {
         const done = await callOnce<T>(hostId, kept.current.once, method, ...args);
         kept.current = undefined;
         return done;
      } catch (cause) {
         if (!(cause instanceof LostAnswer)) kept.current = undefined;
         throw cause;
      }
   };
   const changed = useGit(hostId, gone ? undefined : at, open);
   useEffect(() => {
      if (!open || !online || look) return;
      let mine = true;
      call<PhoneMoveLook>(hostId, 'mobile.moveLook', chatId).then(
         (found) => {
            if (!mine) return;
            setProblem('');
            setLook(found);
            if (asked.to && !found.no) choose(asked.to, found);
         },
         (cause) => mine && setProblem(problemText(cause))
      );
      return () => void (mine = false);
   }, [open, online]);
   const go = async (target: Target, how: { keep: typeof keep; files: string[] }, found: PhoneMoveLook, stop: boolean) => {
      setBusy(true);
      setProblem('');
      let place = target;
      try {
         if (!place.id) {
            // Made before anything of the chat changes, and it is the place from then on: asking again makes no second one.
            // VI: Được tạo trước khi chat có gì thay đổi, và từ đó chính là nơi chuyển tới: hỏi lại không tạo thêm nhánh nữa.
            const made = await sure<PhoneNewWorktree>('mobile.newWorktree', at, { branch: place.branch, here: true });
            place = { id: made.worktreeId, branch: made.branch, made: made.made };
            setTo((shown) => shown && place);
            refresh(hostId, 0);
         }
         const done = await sure<PhoneMoveDone>('chat.move', chatId, { to: place.id, ...how, made: place.made, seen: found.files.map(({ path }) => path), message: title }, stop);
         if (done.misfits?.length) return setBad(done.misfits);
         close();
         if (done.waits) toast(found.behind ? t('The chat moves to {0} when the work in the background ends.', place.branch) : t('The chat moves to {0} when this turn ends.', place.branch));
      } catch (cause) {
         // The branch is there by now, so the next press goes on to it and makes no other. VI: Lúc này nhánh đã có, nên lần bấm sau chuyển thẳng tới đó, không tạo nữa.
         if (!target.id && place.id) setTo(place);
         setProblem(cause instanceof LostAnswer ? t('The connection dropped. See which branch is under the chat’s name before you try again.') : problemText(cause));
      } finally {
         setBusy(false);
      }
   };
   const isOther = (target: Target) => !!target.id && repoOf(target.id) !== repoOf(at);
   const choose = (target: Target, found = look!) => {
      const mine = found.files.filter((file) => file.mine).map(({ path }) => path);
      // Files whose names are not shown are spoken of too, before the chat leaves them. VI: File không hiện tên cũng được nhắc tới trước khi chat để chúng lại.
      if (!found.busy && !found.files.length && !found.hidden) return void go(target, { keep: 'leave', files: [] }, found, false);
      setTo(target);
      setKeep(mine.length && !isOther(target) ? 'take' : 'leave');
      setFiles(mine);
      setNow(false);
   };
   const make = () => {
      const branch = name.trim();
      if (!isBranchName(branch)) return setProblem(t('A branch name cannot be empty or hold spaces or ~ ^ : ? *'));
      if (look?.places.some((place) => place.branch === branch && repoOf(place.id) === repoOf(at))) return setProblem(t('The branch {0} exists. Choose it in the list above.', branch));
      choose({ branch });
   };
   const chatsAt = (id: string) => rows.filter((row) => row.kind === 'chat' && row.tree === id && row.chatId !== chatId);
   const near = chatsAt(at).filter(({ state }) => groupOf(state) === 'working' || groupOf(state) === 'waiting');
   const repos = [...new Set(look?.places.map(({ repo }) => repo))];
   const held = busy || !online || !!look?.no;
   const error = !!problem && <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: colors.error }}>{problem}</Text>;
   const label = (words: string) => <Text style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4, fontSize: 13, lineHeight: 18, color: colors.muted }}>{words}</Text>;

   if (to && look) {
      const stops = keep === 'take' ? bad.filter(({ path }) => files.includes(path)) : [];
      const all = look.files;
      const there = to.branch;
      return (
         <Sheet
            title={t('Move to {0}', there)}
            open={open}
            close={() => busy || close()}
            footer={
               <View style={{ gap: 8, padding: 16, paddingBottom: 4 }}>
                  {error}
                  {busy && <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{to.id ? t('Moving…') : t('Making the branch and its folder. This can take a while.')}</Text>}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                     <Button wide variant="secondary" label={t('Cancel')} disabled={busy} onPress={close} style={{ flex: 1 }} />
                     <Button wide variant="primary" label={look.busy && !now ? t('Move when done') : t('Move')} busy={busy} disabled={!online || !!stops.length || (!!all.length && keep !== 'leave' && !files.length)} onPress={() => void go(to, { keep: all.length ? keep : 'leave', files: keep === 'leave' ? [] : files }, look, now)} style={{ flex: 1 }} />
                  </View>
               </View>
            }
         >
            <View style={{ gap: 8, paddingHorizontal: 16 }}>
               {!!stops.length && (
                  <Strip bad buttons={<Button small variant="secondary" label={stops.length === 1 ? t('Leave that file here') : t('Leave those {0} files here', stops.length)} onPress={() => setFiles(files.filter((path) => !stops.some((one) => one.path === path)))} />}>
                     <Words bold>{t('Nothing was moved, and nothing has changed.')}</Words>
                     <Words>{t('The changes in {0} cannot go to {1}.', pathsOf(stops), there)}</Words>
                  </Strip>
               )}
               {look.busy && (
                  <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
                     <Words>{look.behind ? t('The agent still has work running in the background') : t('The agent is in the middle of a turn')}</Words>
                     <Choice on={!now} press={() => setNow(false)} title={look.behind ? t('Move when that work ends') : t('Move when this turn ends')} about={t('It finishes on {0}. The branch under the chat’s name says where it goes next.', here)} />
                     <Choice on={now} press={() => setNow(true)} title={look.behind ? t('Stop that work and move now') : t('Stop this turn and move now')} about={t('What it is doing stops; files already changed are kept.')} />
                  </View>
               )}
               {!!all.length && (
                  <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
                     <Words>{t('{0} has {1} not committed', here, many(all.length, 'file'))}</Words>
                     <Choice on={keep === 'take'} disabled={isOther(to)} press={() => setKeep('take')} title={t('Bring the chosen files')} about={isOther(to) ? t('Another repository, so files cannot go along.') : t('They leave {0} and lie on {1}, still not committed. The rest stay.', here, there)} />
                     <Choice on={keep === 'commit'} press={() => setKeep('commit')} title={t('Commit the chosen files to {0}, then move', here)} about={t('For when the work here is done.')} />
                     <Choice on={keep === 'leave'} press={() => setKeep('leave')} title={t('Leave them all on {0}', here)} about={t('No file is touched. The agent starts on the other branch without them.')} />
                  </View>
               )}
               {!!all.length && keep !== 'leave' && (
                  <>
                     <View style={{ borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
                        {all.map((file) => (
                           <FileRow key={file.path} file={file} on={files.includes(file.path)} there={there} why={stops.find(({ path }) => path === file.path)?.why} owner={(id) => rows.find((row) => row.chatId === id)?.title} press={() => setFiles(files.includes(file.path) ? files.filter((path) => path !== file.path) : [...files, file.path])} />
                        ))}
                     </View>
                     <Hint>{all.some(({ mine, others }) => mine && others.length) ? t('A file two chats edited goes whole, with the other chat’s part.') : t('Files the agent edited with its own tools are chosen. Flowie cannot tell who changed a file through a shell command; choose those yourself.')}</Hint>
                  </>
               )}
               {!!look.hidden && <Hint>{look.hidden === 1 ? t('1 more file may hold secrets, so its name is not shown here and it stays on {0}. Move it on the computer.', here) : t('{0} more files may hold secrets, so their names are not shown here and they stay on {1}. Move them on the computer.', look.hidden, here)}</Hint>}
            </View>
         </Sheet>
      );
   }
   return (
      <Sheet title={here} open={open} close={() => busy || close()} right={busy && <ActivityIndicator accessibilityLabel={t('Moving…')} color={colors.muted} style={{ width: 44 }} />}>
         <View style={{ paddingHorizontal: 16, paddingBottom: 4, gap: 4 }}>
            <Hint>{gone ? t('The worktree is gone') : [isMain ? t('The main folder') : t('Its own worktree'), changed, pr && `#${pr}`].filter(Boolean).join(' · ')}</Hint>
            {!!near.length && <Hint>{t('At work here too: {0}', near.map((row) => (row.tab && tabTitle(row.tab)) || row.title).join(', '))}</Hint>}
            {error}
            {busy && <Hint>{t('This can take a while. The chat stays where it is until then.')}</Hint>}
         </View>
         {!!next && (
            <SheetRow
               icon={<Icon name="X" color={colors.text} />}
               label={t('Do not move to {0}', next)}
               onPress={() => {
                  close();
                  void call(hostId, 'chat.moveCancel', chatId).catch((cause) => toast(problemText(cause)));
               }}
            />
         )}
         {!gone && (
            <>
               <SheetRow icon={<Icon name="FileDiff" color={colors.text} />} label={t('See the changes')} onPress={() => (close(), navigate({ name: 'changes', hostId, worktreeId: at, chatId }))} />
               <SheetRow icon={<Icon name="SquareTerminal" color={colors.text} />} label={t('New terminal here')} disabled={!online} onPress={() => (close(), void openTab(hostId, at, 'terminal', here).catch((cause) => toast(problemText(cause))))} />
            </>
         )}
         {label(t('Move this chat to'))}
         {!!look?.no && <View style={{ paddingHorizontal: 16, paddingBottom: 4 }}><Text style={{ fontSize: 14, lineHeight: 20, color: colors.attention }}>{say(look.no)}</Text></View>}
         {!look && !problem && <ActivityIndicator color={colors.muted} style={{ alignSelf: 'flex-start', margin: 16 }} />}
         {repos.map((repo) => (
            <View key={repo}>
               {repos.length > 1 && label(repo)}
               {look!.places.filter((place) => place.repo === repo).map((place) => <Place key={place.id} place={place} here={place.id === at} chats={chatsAt(place.id).length} disabled={held} press={() => choose(place)} />)}
            </View>
         ))}
         {!!look && !gone && (
            <>
               {label(t('A new branch, from where the chat is now'))}
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
                  <TextInput
                     accessibilityLabel={t('Name of the new branch')}
                     value={name}
                     onChangeText={setName}
                     editable={!held}
                     autoCapitalize="none"
                     autoCorrect={false}
                     onSubmitEditing={make}
                     style={{ flex: 1, minHeight: 48, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, color: colors.text, backgroundColor: colors.subtle }}
                  />
                  <Button variant="primary" label={t('Move')} disabled={held || !name.trim()} onPress={make} />
               </View>
            </>
         )}
      </Sheet>
   );
}

function Hint({ children }: { children: string }) {
   const { colors } = useColors();
   return <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{children}</Text>;
}

function Place({ place, here, chats, disabled, press }: { place: PhoneMovePlace; here: boolean; chats: number; disabled: boolean; press: () => void }) {
   const { colors } = useColors();
   return <SheetRow icon={<Icon name={here ? 'Check' : 'GitBranch'} color={colors.muted} />} label={place.branch} about={here ? t('here now') : chats ? many(chats, 'chat') : undefined} disabled={disabled || here} onPress={press} />;
}

function Choice({ on, disabled, title, about, press }: { on: boolean; disabled?: boolean; title: string; about: string; press: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         accessibilityRole="radio"
         accessibilityState={{ checked: on, disabled: !!disabled }}
         disabled={disabled}
         onPress={press}
         style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 16, borderWidth: on ? 2 : 1, margin: on ? 0 : 1, borderColor: on ? colors.link : colors.border, opacity: disabled ? 0.5 : 1 }}
      >
         <View style={{ width: 18, height: 18, marginTop: 2, borderRadius: 999, borderWidth: on ? 5 : 1.5, borderColor: on ? colors.link : colors.muted }} />
         <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: '500', color: colors.text }}>{title}</Text>
            <Hint>{about}</Hint>
         </View>
      </Pressable>
   );
}

function FileRow({ file: { path, mine, others }, on, there, why, owner, press }: { file: PhoneMoveFile; on: boolean; there: string; why?: PhoneMisfit['why']; owner: (chatId: string) => string | undefined; press: () => void }) {
   const { colors } = useColors();
   const whys = { conflict: () => t('does not fit the version on {0}', there), dirty: () => t('{0} has changes in it too', there), taken: () => t('{0} has a file of that name', there), kind: () => t('not an ordinary file'), big: () => t('over 64 MB') };
   const owners = [mine && t('this chat'), ...others.map((id) => owner(id) ?? t('another chat'))].filter(Boolean);
   const words = why ? whys[why]() : owners.join(', ') || t('unknown whose');
   return (
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${path}, ${words}`} android_ripple={{ color: colors.border }} onPress={press} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 6 }}>
         <View style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: on ? 0 : 1.5, borderColor: colors.muted, backgroundColor: on ? colors.link : undefined }}>{on && <Icon name="Check" size={14} color={colors.card} />}</View>
         <View style={{ flex: 1 }}>
            <Text numberOfLines={1} ellipsizeMode="head" style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: why ? colors.error : colors.text }}>{path}</Text>
            <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: why ? colors.error : owners.length > 1 ? colors.attention : colors.muted }}>{words}</Text>
         </View>
      </Pressable>
   );
}
