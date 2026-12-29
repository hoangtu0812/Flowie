// The flows of each project as they are being set up (DTD-2282): what is on the board, what can be undone, the talk with the agent
// that builds, and the trial. Kept beside the tile, so a tile that is moved or closed loses nothing; only Save sends it to the daemon.
// VI: Các quy trình của mỗi dự án trong lúc thiết lập (DTD-2282): thứ đang trên bảng vẽ, điều hoàn tác được, cuộc nói chuyện với agent
// VI: dựng quy trình, và lần chạy thử. Giữ bên cạnh ô, nên ô bị dời hay đóng cũng không mất gì; chỉ Lưu mới gửi về daemon.
// shortcut: held in memory, so quitting the app loses what was not saved; keep it on disk if people lose work.
// VI: chỉ giữ trong bộ nhớ, nên thoát app là mất phần chưa lưu; ghi ra đĩa nếu có người bị mất việc.
import { create } from 'zustand';
import type { Tier } from '../ai/accounts';
import { inLang, type Flow, type Words } from '../ai/flow';
import { allow, onBoard, tick, tryOut, type Board, type Trial } from '../ai/flow-edit';
import type { Builder, Proposal } from '../ai/flow-propose';
import type { Pm } from '../ai/flow-saved';
import type { AgentId, ChatModel } from '../ai/types';
import { api, RequestFailed } from './api';
import { isCustom } from '../ai/custom-agent';
import { agentSettings, preferredAgent, useApp } from './store';

export type Said = { me?: string; by?: AgentId; text?: string; list?: string[]; ask?: string; reads?: string[]; notes?: Words[]; problem?: Words };
export type Offer = Proposal & { flow: Board };
export type Setup = {
   rev: number;
   saved: string;
   note?: Words;
   flows: Board[];
   // The PM of the next tasks, once the person chose one. VI: PM của các task sau, khi người dùng đã chọn.
   pm?: Pm;
   at: number;
   past: string[];
   redo: string[];
   // What the last change was to: more of the same is undone together. VI: Thay đổi vừa rồi là gì: cùng loại thì hoàn tác một lần.
   last: string;
   pick: string;
   wire: string;
   side: 'ai' | 'set';
   hide: boolean;
   offer?: Offer;
   trial?: Trial;
   talk: Said[];
   words: string;
   agent?: Builder;
   building?: { id: string; guides: boolean };
   // Goes up when the board is to show everything; `reveal` is a step to bring into sight. VI: Tăng lên khi bảng cần hiện hết; `reveal` là bước cần đưa vào tầm nhìn.
   fit: number;
   reveal?: string;
   savedAt?: number;
   problem?: Words;
};
const MOST_UNDO = 80;
export const useSetups = create<Record<string, Setup | undefined>>(() => ({}));
const get = (project: string) => useSetups.getState()[project];
export const change = (project: string, more: Partial<Setup> | ((now: Setup) => Partial<Setup>)) =>
   useSetups.setState((all) => {
      const now = all[project];
      return now ? { [project]: { ...now, ...(typeof more === 'function' ? more(now) : more) } } : all;
   });
export const shown = (setup: Setup): Board => setup.offer?.flow ?? setup.flows[setup.at]!;
const textOf = ({ flows, pm }: Pick<Setup, 'flows' | 'pm'>) => JSON.stringify([flows, pm]);
export const isDirty = (setup: Setup) => textOf(setup) !== setup.saved;
// The PM of a project that chose none: the person's usual agent, with the access set for it. VI: PM của dự án chưa chọn: agent quen dùng của người dùng, với quyền đã đặt cho nó.
export function usualPm(): Pm {
   const own = preferredAgent();
   const agent = own && !isCustom(own) ? own : 'claude';
   const { permission, each } = agentSettings();
   const mode = each[agent]?.permission ?? permission;
   return { agent, permission: mode === 'plan' || (mode === 'auto' && agent !== 'claude') ? 'default' : mode };
}
export const wordsOf = (cause: unknown): Words => {
   const { vi, en, detail = String(cause) } = cause instanceof RequestFailed ? cause.failure : ({ detail: String((cause as Error)?.message ?? cause) } as RequestFailed['failure']);
   return { vi: vi ?? detail, en: en ?? vi ?? detail };
};
const EMPTY = { pick: '', wire: '', offer: undefined, trial: undefined, problem: undefined };

// Reads the project's flows; what is on the board and not saved stays unless `again`. A board nobody is at work on takes what the phone or
// another window saved meanwhile. VI: Đọc quy trình của dự án; thứ trên bảng chưa lưu thì giữ, trừ khi `again`. Bảng không ai đang làm dở thì nhận
// VI: những gì điện thoại hoặc cửa sổ khác vừa lưu.
const inUse = (setup?: Setup) => !!setup && (isDirty(setup) || !!setup.offer || !!setup.trial || !!setup.building);
export async function load(project: string, place: string, again = false) {
   if (inUse(get(project)) && !again) return;
   const { flows, rev, note, pm } = await api.flows.saved(place, useApp.getState().lang);
   const boards = flows.map(onBoard);
   const before = get(project);
   if (before && !again && (inUse(before) || before.rev === rev)) return;
   useSetups.setState({
      [project]: {
         side: 'set', hide: false, talk: [], words: '', ...(before && { side: before.side, hide: before.hide, talk: before.talk, words: before.words, agent: before.agent, building: before.building }),
         ...EMPTY, rev, note, pm, flows: boards, saved: textOf({ flows: boards, pm }), at: Math.min(before?.at ?? Math.max(0, boards.findIndex(({ main }) => main)), boards.length - 1), past: [], redo: [], last: '', fit: (before?.fit ?? 0) + 1,
      },
   });
}
// The app's language changed: Flowie's own words on the board change with it, which is no change of the person's.
// VI: App đổi ngôn ngữ: chữ của chính Flowie trên bảng đổi theo, và đó không phải thay đổi của người dùng.
export function speak(project: string, lang: keyof Words) {
   change(project, (now) => {
      const all = (flows: Board[]) => flows.map((one) => inLang(one, lang));
      const older = (step: string) => {
         const [flows, ...rest] = JSON.parse(step) as [Board[], ...unknown[]];
         return JSON.stringify([all(flows), ...rest]);
      };
      const flows = all(now.flows);
      if (JSON.stringify(flows) === JSON.stringify(now.flows)) return {};
      return { flows, saved: older(now.saved), past: now.past.map(older), redo: now.redo.map(older), ...(now.offer && { offer: { ...now.offer, flow: inLang(now.offer.flow, lang) } }) };
   });
}
// `place` is the worktree of the tile that asks: another tile of the project may stand in one that is gone. VI: `place` là worktree của ô đang gọi: ô khác cùng dự án có thể nằm ở một worktree đã mất.
export async function save(project: string, place: string) {
   const now = get(project)!;
   const sent = textOf(now);
   try {
      const { rev } = await api.flows.save(place, now.flows, now.rev, now.pm);
      // What was changed while it was saved is still to be saved. VI: Phần đổi trong lúc đang lưu thì vẫn chưa lưu.
      change(project, { rev, saved: sent, savedAt: Date.now(), problem: undefined, note: undefined });
   } catch (cause) {
      change(project, { problem: wordsOf(cause) });
   }
}

// Every change to a flow goes through here, so Undo has the state before it. Nothing changes under a proposal or a trial.
// VI: Mọi thay đổi với quy trình đi qua đây, để Hoàn tác có trạng thái trước đó. Khi đang xem đề xuất hoặc chạy thử thì không đổi gì.
export function edit(project: string, work: (board: Board, flows: Board[]) => Partial<Setup> | void, same = '') {
   change(project, (now) => {
      if (now.offer || now.trial) return {};
      const flows = structuredClone(now.flows);
      const more = work(flows[now.at]!, flows) ?? {};
      if (textOf({ flows, pm: more.pm ?? now.pm }) === textOf(now)) return more;
      const past = same && same === now.last ? now.past : [...now.past, JSON.stringify([now.flows, now.at, now.pm])].slice(-MOST_UNDO);
      return { flows, past, redo: [], last: same, problem: undefined, ...more };
   });
}
export const undo = (project: string, way: 'past' | 'redo' = 'past') =>
   change(project, (now) => {
      const other = way === 'past' ? 'redo' : 'past';
      const last = now[way].at(-1);
      if (!last || now.offer || now.trial) return {};
      const [flows, at, pm] = JSON.parse(last) as [Board[], number, Pm | null];
      return { ...EMPTY, flows, at, pm: pm ?? undefined, last: '', [way]: now[way].slice(0, -1), [other]: [...now[other], JSON.stringify([now.flows, now.at, now.pm])] };
   });
export function unused(name: string, flows: Flow[]) {
   const names = new Set(flows.map((one) => one.name));
   if (!names.has(name)) return name;
   let count = 2;
   while (names.has(`${name} ${count}`)) count += 1;
   return `${name} ${count}`;
}
export const goTo = (project: string, at: number) => change(project, (now) => ({ ...EMPTY, at, last: '', fit: now.fit + 1 }));

/* ---- the agent that builds ---- */
const spoken = ({ me, text, list, ask, problem }: Said) => (me ? `Person: ${me}` : `You: ${[text, ...(list ?? []), ask, problem?.en].filter(Boolean).join(' ')}`);
export async function build(project: string, place: string, words: string, guides = false) {
   const now = get(project)!;
   if (now.building || !now.agent || (!words.trim() && !guides)) return;
   const id = crypto.randomUUID();
   const { lang } = useApp.getState();
   const own = now.flows[now.at]!;
   const sent = JSON.stringify(own);
   const say = (said: Said, more: Partial<Setup> = {}) => change(project, (then) => (then.building?.id === id ? { building: undefined, talk: [...then.talk, { by: now.agent, ...said }], ...more } : {}));
   change(project, { ...EMPTY, building: { id, guides }, side: 'ai', hide: false, words: guides ? now.words : '', talk: [...now.talk, { me: words.trim() }] });
   try {
      const found = await api.flows.build(id, place, { agent: now.agent, words, guides, lang, talk: now.talk.map(spoken), ...(own.steps.length && { flow: own as Flow }), ...(now.offer && { draft: now.offer.flow as Flow }) });
      const { text, list, ask, reads, notes, flow, fresh } = found;
      const then = get(project);
      if (!then) return;
      // It was checked against the flow that was sent, so it is only shown over that one. VI: Nó được kiểm tra theo quy trình đã gửi, nên chỉ hiện đè lên đúng quy trình đó.
      const at = fresh ? then.at : then.flows.findIndex((one) => JSON.stringify(one) === sent);
      if (flow && at < 0) return say({ text, problem: { vi: 'Bảng vẽ đã đổi trong lúc agent làm, nên đề xuất này không còn khớp. Hãy nhờ lại.', en: 'The board changed while the agent worked, so this proposal no longer fits. Ask again.' } });
      say({ text: text || undefined, list, ask, reads, notes }, flow ? { ...EMPTY, at, offer: { ...found, flow: onBoard(flow) }, fit: then.fit + 1 } : {});
   } catch (cause) {
      say({ problem: wordsOf(cause) });
   }
}
export const stopBuild = (project: string) => void (get(project)?.building && api.flows.stopBuild(get(project)!.building!.id).catch(() => {}));
export function take(project: string) {
   const offer = get(project)?.offer;
   if (!offer) return;
   change(project, (now) => ({ offer: undefined, fit: now.fit + 1 }));
   edit(project, (board, flows) => {
      const { flow, fresh } = offer;
      const at = flows.indexOf(board);
      if (!fresh) return void (flows[at] = flow);
      const added = { ...flow, name: unused(flow.name, flows.filter((one) => one !== board || board.steps.length)) };
      if (!board.steps.length) return void (flows[at] = { ...added, ...(board.main && { main: true }) });
      flows.push(added);
      return { at: flows.length - 1 };
   });
   change(project, (now) => ({ talk: [...now.talk, { by: offer.by, text: useApp.getState().lang === 'vi' ? 'Đã áp dụng lên bảng vẽ. Bấm Lưu để dùng từ task kế tiếp.' : 'It is on the board. Press Save to use it from the next task on.' }] }));
}
export const refuse = (project: string) =>
   change(project, (now) => ({ offer: undefined, fit: now.fit + 1, talk: [...now.talk, { by: now.offer?.by, text: useApp.getState().lang === 'vi' ? 'Đã bỏ đề xuất, quy trình giữ nguyên.' : 'The proposal is dropped, the flow stays as it was.' }] }));

/* ---- the trial ---- */
export const startTrial = (project: string) => change(project, (now) => (now.flows[now.at]!.steps.length ? { offer: undefined, trial: tryOut(now.flows[now.at]!), problem: undefined } : {}));
export const stepTrial = (project: string) => change(project, (now) => (now.trial && !now.trial.end ? { trial: tick(now.flows[now.at]!, now.trial) } : {}));
export const allowTrial = (project: string) => change(project, (now) => (now.trial ? { trial: allow(now.flows[now.at]!, now.trial) } : {}));

/* ---- the models ---- */
export type Offered = { models: ChatModel[]; tiers?: Partial<Record<Tier, string>> };
export const useOffered = create<Partial<Record<AgentId, Offered>>>(() => ({}));
export function askModels(agent: AgentId) {
   if (useOffered.getState()[agent]) return;
   useOffered.setState({ [agent]: { models: [] } });
   api.models(agent).then(([one]) => useOffered.setState({ [agent]: one?.models.length ? one : undefined }), () => useOffered.setState({ [agent]: undefined }));
}
