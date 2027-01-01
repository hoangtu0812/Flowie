// The Team tile (DTD-2281, DTD-2329, DTD-2429): the room of the project's PM (PmRoom.tsx), or of the desk's team where there is no PM, as on the
// shared desk (TeamRoom.tsx), and the board where the flows of its project are set up.
// VI: Ô Đội (DTD-2281, DTD-2329, DTD-2429): phòng PM của dự án (PmRoom.tsx), hoặc phòng của đội ở nơi không có PM, như Bàn chung (TeamRoom.tsx),
// VI: và bảng thiết lập các quy trình của dự án.
import { Check, ChevronLeft, TriangleAlert, Workflow, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Words } from '../ai/flow';
import { DESK, type Tab } from '../ai/types';
import { change, isDirty, load, save, speak, useSetups, wordsOf } from './flow-setup';
import { FlowSetup, TryOut } from './FlowSetup';
import { needsGit, pmRoomsAt, roomOf, useFlows } from './flows';
import { refreshRooms, usePm } from './pm-room';
import { PmRoomView } from './PmRoom';
import { addRepo, allWorktrees, isGit, newTab, showProblem, useApp, useSay, worktreeById } from './store';
import { TeamRoom } from './TeamRoom';
import { PaneBar, PmPicture } from './Tile';
import { isZoomed, zoomOn } from './tile-actions';
import { Button, IconButton, Running } from './ui';

export function FlowView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const [mode, setMode] = useState<'room' | 'setup'>('room');
   // In the set-up: the team, or the board of one flow. VI: Trong phần thiết lập: đội, hoặc bảng vẽ của một quy trình.
   const [team, setTeam] = useState(false);
   // The project whose flows are set up: this tile's, or on the shared desk the one chosen. VI: Dự án đang thiết lập quy trình: của ô này, hoặc ở Bàn chung thì dự án được chọn.
   const mains = useApp(() => (tab.worktreeId === DESK ? allWorktrees().filter(({ id, isMainWorktree }) => isMainWorktree && isGit(id)).map(({ id }) => id).join('\n') : tab.worktreeId)).split('\n').filter(Boolean);
   const [chosen, setChosen] = useState('');
   const place = mains.includes(chosen) ? chosen : (mains[0] ?? '');
   const asked = useFlows((state) => state.setUp);
   // The board takes the whole desk, and gives it back if it was not so before. VI: Bảng vẽ chiếm cả bàn, và trả lại nếu trước đó không phải vậy.
   const grew = useRef(false);
   const go = (next: 'room' | 'setup') => {
      if (next === mode) return;
      if (next === 'setup') {
         grew.current = !isZoomed(tab);
         zoomOn(tab, true);
      } else if (grew.current) zoomOn(tab, false);
      setMode(next);
   };
   useEffect(() => {
      if (!visible || !asked) return;
      const project = asked.split('::')[0];
      const own = mains.find((id) => id.split('::')[0] === project);
      if (!own) return;
      if (tab.worktreeId === DESK) setChosen(own);
      setTeam(false);
      go('setup');
      useFlows.setState({ setUp: undefined });
   });
   // A task given while the board is open brings the room back. VI: Giao task khi bảng vẽ đang mở thì phòng trở lại.
   const rooms = usePm((state) => state.rooms);
   useApp((state) => state.deskOfRepo);
   // A run from before still shows in its room. VI: Lần chạy có từ trước vẫn hiện trong phòng của nó.
   const plain = useApp(() => needsGit(tab.worktreeId));
   const ran = useFlows(({ runs }) => runs.some((run) => roomOf(run) === tab.worktreeId));
   const pms = pmRoomsAt(tab.worktreeId);
   const called = usePm(({ call }) => !!call && pmRoomsAt(tab.worktreeId).some(({ desk }) => desk === call));
   const asks = useFlows(({ show, runs }) => !!show && runs.some((run) => run.id === show && roomOf(run) === tab.worktreeId));
   useEffect(() => {
      if (visible && (asks || called)) go('room');
   });
   return (
      <div data-pane={tab.id} data-flow={mode} data-still={!visible || undefined} className="flow absolute inset-0 flex flex-col bg-background text-[13px]" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         {/* Nothing for the moment it takes to know which room it is. VI: Để trống trong khoảnh khắc chưa biết là phòng nào. */}
         {mode === 'room' ? (!rooms ? null : pms.length ? <PmRoomView tab={tab} rooms={pms} visible={visible} onSetup={() => (setTeam(false), go('setup'))} /> : plain && !ran ? <NeedsGit tab={tab} /> : <TeamRoom tab={tab} visible={visible} onSetup={(who) => (setTeam(who === 'team'), go('setup'))} />) : <Board desk={tab.worktreeId} team={team} onTeam={setTeam} places={mains} place={place} onPlace={setChosen} visible={visible} views={<Back onBack={() => go('room')} />} />}
      </div>
   );
}

// A folder without Git has no PM: why, and how it gets one. Nothing is run in the folder for the person, as a first commit takes in every file of it.
// VI: Thư mục không có Git thì không có PM: vì sao, và làm sao để có. App không tự chạy gì trong thư mục, vì commit đầu tiên gom mọi file ở đó.
function NeedsGit({ tab }: { tab: Tab }) {
   const say = useSay();
   const [busy, setBusy] = useState(false);
   const check = async () => {
      setBusy(true);
      await addRepo(worktreeById(tab.worktreeId)!.path, true).then(refreshRooms).catch(showProblem);
      setBusy(false);
   };
   return (
      <>
         <PaneBar />
         <div data-needs-git className="m-auto grid max-w-[470px] justify-items-center gap-3 overflow-auto p-5 text-center leading-normal">
            <PmPicture pose="wait" className="size-14" />
            <h2 className="m-0 text-[17px] font-semibold">{say({ vi: 'PM cần dự án có Git', en: 'The PM needs a project with Git' })}</h2>
            <p className="m-0 text-muted-foreground">{say({ vi: 'Mỗi việc được làm trên một nhánh riêng, nên thư mục này phải là dự án Git và có ít nhất một commit. Chat và Terminal vẫn dùng được như thường.', en: 'Each job is done on a branch of its own, so this folder must be a Git project with at least one commit. Chats and terminals work as usual.' })}</p>
            <p className="m-0 text-muted-foreground">{say({ vi: 'Mở Terminal, chạy ', en: 'Open a terminal, run ' })}<code className="select-text">git init</code>{say({ vi: ', tạo commit đầu tiên rồi bấm Kiểm tra lại.', en: ', make the first commit, then press Check again.' })}</p>
            <div className="flex flex-wrap justify-center gap-2">
               <Button onClick={() => void newTab(tab.worktreeId).catch(showProblem)}>{say({ vi: 'Mở Terminal', en: 'Open a terminal' })}</Button>
               <Button disabled={busy} onClick={() => void check()}>{say({ vi: 'Kiểm tra lại', en: 'Check again' })}</Button>
            </div>
         </div>
      </>
   );
}

const Back = ({ onBack }: { onBack: () => void }) => {
   const say = useSay();
   return <Button className="h-7 shrink-0" onClick={onBack}><ChevronLeft className="size-4" />{say({ vi: 'Về phòng chat', en: 'Back to the room' })}</Button>;
};
const Title = () => {
   const say = useSay();
   return (
      <>
         <Workflow className="size-[17px] shrink-0 text-hot @max-[220px]/tile:hidden" />
         <strong className="shrink-0 text-sm font-medium text-foreground @max-[620px]/tile:hidden">{say({ vi: 'Thiết lập', en: 'Set-up' })}</strong>
      </>
   );
};

function Board({ desk, team, onTeam, places, place, onPlace, visible, views }: { desk: string; team: boolean; onTeam: (on: boolean) => void; places: string[]; place: string; onPlace: (place: string) => void; visible: boolean; views: ReactNode }) {
   const say = useSay();
   const project = place.split('::')[0]!;
   const setup = useSetups((all) => all[project]);
   const names = useApp((state) => state.listings);
   const nameOf = (id: string) => names.find(({ repo }) => repo.id === id.split('::')[0])?.repo.displayName ?? worktreeById(id)?.displayName ?? '';
   const [saving, setSaving] = useState(false);
   const [, late] = useState(0);
   const elsewhere = useFlows(({ saved }) => saved);
   // Reading them takes a moment the first time, as the agents on this computer are looked for. VI: Lần đầu đọc mất một lúc, vì phải tìm các agent có trên máy này.
   const [failed, setFailed] = useState<{ project: string; why: Words }>();
   const read = () => {
      setFailed(undefined);
      load(project, place).catch((cause) => (useSetups.getState()[project] ? showProblem(cause) : setFailed({ project, why: wordsOf(cause) })));
   };
   useEffect(() => void (visible && place && read()), [visible, project, place, elsewhere]);
   const lang = useApp((state) => state.lang);
   useEffect(() => speak(project, lang), [project, lang, setup?.rev]);
   const fresh = !!setup?.savedAt && Date.now() - setup.savedAt < 3500;
   useEffect(() => {
      if (!fresh) return;
      const timer = setTimeout(() => late((count) => count + 1), 3600);
      return () => clearTimeout(timer);
   }, [setup?.savedAt, fresh]);
   const dirty = !!setup && isDirty(setup);
   const keep = () => {
      setSaving(true);
      void save(project, place).finally(() => setSaving(false));
   };
   return (
      <>
         <PaneBar named={false}>
            <Title />
            {views}
            <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
               {places.length > 1 ? (
                  <select aria-label={say({ vi: 'Dự án', en: 'Project' })} value={place} onChange={(event) => onPlace(event.target.value)} className="h-7 min-w-0 rounded-md border border-border bg-background px-1.5">
                     {places.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
                  </select>
               ) : <span className="truncate @max-[620px]/tile:hidden">{say({ vi: `của dự án ${nameOf(place)}`, en: `of ${nameOf(place)}` })}</span>}
            </span>
            {setup && (
               <>
                  {!team && <TryOut project={project} setup={setup} />}
                  <Button className="h-7 shrink-0" disabled={!dirty && !setup.problem} onClick={() => void load(project, place, true).catch(showProblem)}>{say({ vi: 'Bỏ thay đổi', en: 'Discard' })}</Button>
                  <Button primary className="h-7 shrink-0" disabled={!dirty || saving || !!setup.offer} onClick={keep}>{say({ vi: 'Lưu', en: 'Save' })}</Button>
               </>
            )}
         </PaneBar>
         {setup?.problem && (
            <p role="alert" className="m-0 flex shrink-0 items-center gap-2 border-b border-border bg-destructive/8 px-3.5 py-2 text-destructive">
               <TriangleAlert className="size-4 shrink-0" /><span className="flex-1">{say(setup.problem)}</span>
               <IconButton label={say({ vi: 'Đóng', en: 'Close' })} className="size-6" onClick={() => change(project, { problem: undefined })}><X /></IconButton>
            </p>
         )}
         {setup?.note && <p role="status" className="m-0 shrink-0 border-b border-border bg-agent-question/8 px-3.5 py-2">{say(setup.note)}</p>}
         {setup ? <FlowSetup key={project} project={project} place={place} desk={desk} setup={setup} visible={visible} team={team} onTeam={onTeam} /> : place ? (failed?.project === project ? (
            <div role="alert" className="grid justify-items-start gap-2.5 px-4 pt-4">
               <p className="m-0 text-destructive">{say({ vi: 'Chưa đọc được quy trình của dự án.', en: 'The flows of the project could not be read.' })} {say(failed.why)}</p>
               <Button onClick={read}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>
            </div>
         ) : <p role="status" className="m-0 flex items-center gap-2 px-4 pt-4 text-muted-foreground"><Running className="size-4" />{say({ vi: 'Đang tải đội và quy trình…', en: 'Loading the team and the flows…' })}</p>) : <p className="m-0 px-4 pt-4 text-muted-foreground">{say({ vi: 'Quy trình thuộc về một dự án Git. Thêm dự án ở danh sách bên trái trước.', en: 'A flow belongs to a Git project. Add one in the list on the left first.' })}</p>}
         {fresh && <p role="status" data-flow-saved className="glass absolute bottom-[18px] left-1/2 z-20 m-0 flex w-max max-w-[90%] -translate-x-1/2 items-center gap-2 rounded-[11px] px-[15px] py-[9px]"><Check className="size-4 text-agent-done" />{say({ vi: 'Đã lưu. Áp dụng từ task kế tiếp.', en: 'Saved. It is used from the next task on.' })}</p>}
      </>
   );
}
