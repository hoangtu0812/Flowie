// A flow (DTD-2281): the steps a task goes through and the lines between them, as plain data, with the rules that read the graph.
// Nothing here knows an order of roles: the two flows Flowie brings are data like any other. Shared by the window and the daemon,
// so it reads no file and starts nothing.
// VI: Một quy trình (DTD-2281): các bước một task đi qua và dây nối giữa chúng, là dữ liệu thuần, kèm các quy tắc đọc sơ đồ. Ở đây
// VI: không biết thứ tự vai nào: hai quy trình có sẵn của Flowie cũng chỉ là dữ liệu. Cửa sổ và daemon dùng chung, nên không đọc
// VI: file và không mở gì.
import type { Tier } from './accounts';
import type { AgentId } from './types';

export type Words = { vi: string; en: string };
export type StepKind = 'in' | 'ba' | 'code' | 'rc' | 'rs' | 'test' | 'doc' | 'cmd' | 'gate' | 'dep' | 'own';
export type StepAccess = 'read' | 'ask' | 'edit' | 'auto' | 'full';
export type FlowStep = {
   id: string;
   kind: StepKind;
   // Empty: the kind's own name. VI: Rỗng: dùng tên của loại bước.
   name: string;
   icon?: string;
   agent?: AgentId;
   // A model by id, or else the tier it is taken from. VI: Model theo id, không có thì lấy theo bậc.
   model?: string;
   tier?: Tier;
   effort?: string;
   access: StepAccess;
   what: string;
   // `lead`: the lead may pass it over. `any`: one step before it is enough. `hold`: it asks the person first.
   // VI: `lead`: trưởng nhóm được bỏ qua. `any`: chỉ cần một bước trước nó xong. `hold`: hỏi người dùng trước khi chạy.
   when: 'always' | 'lead';
   join: 'all' | 'any';
   hold?: boolean;
   // Its place on the drawing board, and the project file it was taken from. VI: Chỗ của nó trên bảng vẽ, và file dự án mà nó được lấy từ đó.
   x?: number;
   y?: number;
   src?: string;
};
// `ok`: when the step before is done. `fail`: back to be put right, at most `rounds` rounds. `if`: the lead judges `text`.
// VI: `ok`: khi bước trước xong. `fail`: quay lại để sửa, tối đa `rounds` vòng. `if`: trưởng nhóm xét điều kiện `text`.
export type FlowLink = { id: string; a: string; b: string; kind: 'ok' | 'fail' | 'if'; rounds?: number; text?: string };
// `main`: the one a project uses unless another is chosen. VI: `main`: quy trình dự án dùng khi không chọn quy trình khác.
export type Flow = { name: string; use: string; main?: boolean; steps: FlowStep[]; links: FlowLink[] };

type Kind = { name: Words; what: Words; icon: string; tone: string; access: StepAccess; agent?: AgentId; tier?: Tier };
export const KINDS: Record<StepKind, Kind> = {
   in: { name: { vi: 'Trưởng nhóm', en: 'Lead' }, what: { vi: 'Đọc task, chọn đường đi, viết đề bài cho từng vai. Không tự code.', en: 'Reads the task, chooses the way, writes the brief of each role. Writes no code.' }, icon: 'crown', tone: '#8b8fa3', access: 'ask' },
   ba: { name: { vi: 'BA', en: 'Analyst' }, what: { vi: 'Làm rõ yêu cầu: quy tắc, trường hợp đặc biệt, tiêu chí nghiệm thu. Hỏi khi thiếu, không tự đoán.', en: 'Makes the request clear: rules, special cases, acceptance criteria. Asks when something is missing, does not guess.' }, icon: 'user-round-search', tone: '#9b7bf0', access: 'read', agent: 'claude', tier: 'good' },
   code: { name: { vi: 'Code', en: 'Code' }, what: { vi: 'Viết code và test. Chạy test liên quan và commit trước khi báo xong.', en: 'Writes the code and its tests. Runs the tests concerned and commits before saying done.' }, icon: 'code-xml', tone: '#4c8dff', access: 'edit', agent: 'claude', tier: 'good' },
   rc: { name: { vi: 'Review code', en: 'Code review' }, what: { vi: 'Đọc thay đổi và mã liên quan. Tìm lỗi logic, trường hợp thiếu, test thiếu.', en: 'Reads the change and the code around it. Looks for wrong logic, missing cases, missing tests.' }, icon: 'scan-eye', tone: '#22a6b8', access: 'read', agent: 'codex', tier: 'strong' },
   rs: { name: { vi: 'Review bảo mật', en: 'Security review' }, what: { vi: 'Tìm lỗi phân quyền, dữ liệu lộ, đầu vào không kiểm tra, khoá bí mật trong mã.', en: 'Looks for wrong access checks, exposed data, unchecked input, secrets in the code.' }, icon: 'shield-check', tone: '#e0607e', access: 'read', agent: 'antigravity', tier: 'strong' },
   test: { name: { vi: 'Chạy test', en: 'Run tests' }, what: { vi: 'Chạy test và thử màn hình. Ghi lại bước gây lỗi, không sửa mã.', en: 'Runs the tests and tries the screens. Writes down how to see a failure, changes no code.' }, icon: 'flask-conical', tone: '#3aa76d', access: 'ask', agent: 'claude', tier: 'cheap' },
   doc: { name: { vi: 'Viết tài liệu', en: 'Write documents' }, what: { vi: 'Cập nhật tài liệu và ghi chú phát hành theo thay đổi, rồi commit.', en: 'Brings the documents and release notes up to date with the change, then commits.' }, icon: 'file-text', tone: '#c79a2b', access: 'edit', agent: 'claude', tier: 'cheap' },
   cmd: { name: { vi: 'Chạy lệnh', en: 'Run a command' }, what: { vi: '', en: '' }, icon: 'square-terminal', tone: '#7d8794', access: 'ask', agent: 'claude', tier: 'cheap' },
   gate: { name: { vi: 'Bạn duyệt', en: 'You approve' }, what: { vi: '', en: '' }, icon: 'user-check', tone: '#e07a2f', access: 'read' },
   dep: { name: { vi: 'Deploy', en: 'Deploy' }, what: { vi: 'Mở pull request, chờ CI, chạy các bước phát hành của dự án.', en: 'Opens the pull request, waits for CI, runs the release steps of the project.' }, icon: 'rocket', tone: '#d06bd0', access: 'ask', agent: 'claude', tier: 'good' },
   own: { name: { vi: 'Bước tự đặt', en: 'Own step' }, what: { vi: '', en: '' }, icon: 'puzzle', tone: '#7d8794', access: 'ask', agent: 'claude', tier: 'good' },
};
// The gate Flowie itself puts into a job it leads (`withMerge`). No flow can have this id, as `checkFlow` refuses it.
// VI: Chốt do chính Flowie đặt vào việc nó dẫn (`withMerge`). Không quy trình nào có được mã này, vì `checkFlow` từ chối.
export const MERGE = 'flowie:merge';
const MERGE_NAME: Words = { vi: 'Duyệt gộp', en: 'Approve the merge' };
export const nameOf = ({ kind, name }: Pick<FlowStep, 'kind' | 'name'>): Words => (name === MERGE_NAME.vi ? MERGE_NAME : name ? { vi: name, en: name } : KINDS[kind].name);

export const step = (kind: StepKind, id: string, lang: keyof Words, more: Partial<FlowStep> = {}): FlowStep => {
   const { agent, tier, access, what } = KINDS[kind];
   return { id, kind, name: '', ...(agent && { agent, tier }), access, what: what[lang], when: 'always', join: 'all', ...more };
};
export const line = (a: string, b: string, kind: FlowLink['kind'] = 'ok'): FlowLink => ({ id: `${a}-${b}`, a, b, kind, ...(kind === 'fail' && { rounds: 3 }) });

// The flow for a small job (DTD-2444), and what its one check is told. VI: Quy trình cho việc nhỏ (DTD-2444), và lời giao cho bước kiểm duy nhất của nó.
export const SMALL: Words = { vi: 'Việc nhỏ', en: 'Small job' };
const QUICK: Words = { vi: 'Đọc phần vừa đổi một lượt: có đúng việc được giao không, có đụng gì khác không. Không cần đọc cả dự án', en: 'Read just what changed, once: is it what was asked, and does it touch anything else. The rest of the project need not be read' };

// The flows a project starts with, in the person's language. A role whose agent this computer does not have goes to the first
// one it has. VI: Các quy trình một dự án có lúc đầu, theo ngôn ngữ của người dùng. Vai có agent mà máy chưa cài thì giao cho agent
// VI: đầu tiên máy có.
export function sampleFlows(lang: keyof Words, installed: AgentId[]): Flow[] {
   const has = (agent?: AgentId) => (agent && !installed.includes(agent) ? (installed[0] ?? agent) : agent);
   const flow = (name: Words, use: Words, steps: FlowStep[], links: FlowLink[]): Flow => ({
      name: name[lang],
      use: use[lang],
      steps: steps.map((one) => (one.agent ? { ...one, agent: has(one.agent) } : one)),
      links,
   });
   return [
      { ...flow(
         { vi: 'Đầy đủ', en: 'Full' },
         { vi: 'Tính năng mới, sửa lớn, việc chạm dữ liệu hoặc quyền', en: 'New features, large changes, work that touches data or access' },
         [
            step('in', 'in', lang),
            step('ba', 'ba', lang, { when: 'lead' }),
            step('gate', 'g1', lang, { name: { vi: 'Duyệt yêu cầu', en: 'Approve the request' }[lang] }),
            step('code', 'c1', lang, { name: 'Code 1' }),
            step('code', 'c2', lang, { name: 'Code 2', agent: 'codex', tier: 'strong', when: 'lead' }),
            step('rc', 'rc', lang),
            step('rs', 'rs', lang),
            step('gate', 'g2', lang, { name: { vi: 'Duyệt deploy', en: 'Approve the deploy' }[lang] }),
            step('dep', 'dep', lang),
         ],
         [line('in', 'ba'), line('ba', 'g1'), line('g1', 'c1'), line('g1', 'c2'), line('c1', 'rc'), line('c1', 'rs'), line('c2', 'rc'), line('c2', 'rs'), line('rc', 'g2'), line('rs', 'g2'), line('g2', 'dep'), line('rc', 'c1', 'fail'), line('rs', 'c2', 'fail')]
      ), main: true },
      flow(
         { vi: 'Đường ngắn', en: 'Short' },
         { vi: 'Sửa chữ hiển thị, tài liệu, lỗi nhỏ', en: 'Wording, documents, small faults' },
         [step('code', 'c1', lang), step('rc', 'rc', lang), step('dep', 'dep', lang)],
         [line('c1', 'rc'), line('rc', 'dep'), line('rc', 'c1', 'fail')]
      ),
      // Nothing is deployed, and Flowie adds the merge, which the person lets go. VI: Không deploy gì, và Flowie thêm bước gộp do người dùng cho phép.
      flow(
         SMALL,
         { vi: 'Sửa một chữ, một dòng, việc ai xem cũng thấy ngay đúng hay sai. Không deploy', en: 'One word or one line, anything right or wrong at a glance. No deploy' },
         [step('code', 'c1', lang), step('rc', 'rc', lang, { name: { vi: 'Review nhanh', en: 'Quick review' }[lang], what: QUICK[lang] })],
         [line('c1', 'rc'), line('rc', 'c1', 'fail')]
      ),
   ];
}

// The words Flowie itself put in a flow follow the person's language, saved or not; what the person or an agent wrote stays as it is.
// VI: Chữ do chính Flowie đặt vào quy trình đi theo ngôn ngữ của người dùng, đã lưu hay chưa; chữ người dùng hoặc agent viết thì giữ nguyên.
const OWN_WORDS = new Map<string, Words>();
for (const { what } of Object.values(KINDS)) for (const one of [what.vi, what.en]) if (one) OWN_WORDS.set(one, what);
OWN_WORDS.set(QUICK.vi, QUICK).set(QUICK.en, QUICK);
sampleFlows('vi', []).forEach((flow, index) => {
   const other = sampleFlows('en', [])[index]!;
   const texts = ({ name, use, steps }: Flow) => [name, use, ...steps.map((one) => one.name)];
   texts(flow).forEach((vi, at) => {
      const en = texts(other)[at]!;
      if (vi) OWN_WORDS.set(vi, { vi, en }).set(en, { vi, en });
   });
});
export function inLang<T extends Flow>(flow: T, lang: keyof Words): T {
   const own = (text: string) => OWN_WORDS.get(text)?.[lang] ?? text;
   return { ...flow, name: own(flow.name), use: own(flow.use), steps: flow.steps.map((one) => ({ ...one, name: own(one.name), what: own(one.what) })) };
}

// The card that asks the person whether a chat may start a run (flow-ask.ts). VI: Thẻ hỏi người dùng có cho một chat bắt đầu lần chạy không (flow-ask.ts).
export const FLOW_TOOL = 'FlowieRun';

// What the person calls the lead: the first name it was given, in the flow used most first. Nothing while it has none.
// VI: Người dùng gọi trưởng nhóm là gì: tên đầu tiên được đặt, xét quy trình mặc định trước. Không có gì khi chưa đặt tên.
export function leadName(flows: Pick<Flow, 'main' | 'steps'>[]): Words | undefined {
   const named = [...flows].sort((one, other) => Number(!!other.main) - Number(!!one.main)).flatMap(({ steps }) => steps).find(({ kind, name }) => kind === 'in' && name);
   return named && { vi: named.name, en: named.name };
}

/* ---- the graph ---- */
export const find = (flow: Flow, id: string) => flow.steps.find((one) => one.id === id);
const onward = (flow: Flow) => flow.links.filter(({ kind }) => kind !== 'fail');
export const into = (flow: Flow, id: string) => onward(flow).filter(({ b }) => b === id);
export const from = (flow: Flow, id: string) => onward(flow).filter(({ a }) => a === id);
// Every step after this one, or before it, itself left out. VI: Mọi bước nằm sau bước này, hoặc trước nó, không kể chính nó.
export const after = (flow: Flow, id: string, seen = new Set<string>()): Set<string> => {
   for (const { b } of from(flow, id)) if (!seen.has(b)) after(flow, b, seen.add(b));
   return seen;
};
export const before = (flow: Flow, id: string, seen = new Set<string>()): Set<string> => {
   for (const { a } of into(flow, id)) if (!seen.has(a)) before(flow, a, seen.add(a));
   return seen;
};
// Whether a step may change files: only read access rules it out. VI: Bước có thể sửa file không: chỉ quyền đọc mới loại trừ được.
export const changes = ({ kind, access }: FlowStep) => kind !== 'gate' && access !== 'read';
// Says whether the change is good enough, for one commit. VI: Bước nói thay đổi đạt hay chưa, cho đúng một commit.
export const checks = (flow: Flow, { id, kind }: FlowStep) => ['rc', 'rs', 'test'].includes(kind) || flow.links.some((link) => link.kind === 'fail' && link.a === id);
// Works on the change itself, so it needs everything committed first. VI: Làm trên chính thay đổi, nên cần mọi thứ đã commit trước.
export const onCommit = (flow: Flow, one: FlowStep) =>
   checks(flow, one) || one.kind === 'dep' || (!['code', 'in', 'ba'].includes(one.kind) && [...before(flow, one.id)].some((id) => ((early) => early.kind !== 'in' && changes(early))(find(flow, id)!)));
// The person's gates a step rests on: those met going back over steps that cannot change a file. None when a way to it has no gate
// after the last step that can. VI: Các chốt mà một bước dựa vào: gặp khi đi ngược qua các bước không sửa được file. Không có gì
// VI: khi một đường tới nó thiếu chốt sau bước cuối có thể sửa file.
// `known`: each step is worked out once, as the ways through a flow of many lines are far more than its steps.
// VI: `known`: mỗi bước chỉ tính một lần, vì số đường đi qua một quy trình nhiều dây lớn hơn số bước rất nhiều.
export function gatesFor(flow: Flow, id: string, known = new Map<string, string[] | undefined>()): string[] | undefined {
   if (!known.has(id)) known.set(id, gatesBefore(flow, id, known));
   return known.get(id);
}
function gatesBefore(flow: Flow, id: string, known: Map<string, string[] | undefined>) {
   const links = into(flow, id);
   if (!links.length) return undefined;
   const found = new Set<string>();
   for (const { a } of links) {
      const early = find(flow, a)!;
      // A yes to the merge is none to a deploy, so that gate is looked through. VI: Đồng ý gộp không phải là đồng ý deploy, nên chốt đó được bỏ qua khi tìm.
      if (early.kind === 'gate' && a !== MERGE) found.add(a);
      else {
         const more = changes(early) ? undefined : gatesFor(flow, a, known);
         if (!more) return undefined;
         for (const one of more) found.add(one);
      }
   }
   return [...found];
}
// Whether a step stops for the person before it starts: it was asked to, or it is a deploy with a way to it that no gate closes.
// VI: Bước có dừng chờ người dùng trước khi bắt đầu không: được đặt như vậy, hoặc là deploy có đường tới mà không chốt nào chặn.
export const holds = (flow: Flow, one: FlowStep) => one.kind !== 'gate' && (!!one.hold || (one.kind === 'dep' && !gatesFor(flow, one.id)));
// The steps in columns, each right of everything it waits for. VI: Các bước theo cột, mỗi bước nằm bên phải mọi thứ nó chờ.
export function columns(flow: Pick<Flow, 'links'> & { steps: { id: string }[] }): string[][] {
   const known = new Map<string, number>();
   const depth = (id: string): number => {
      if (!known.has(id)) known.set(id, Math.max(-1, ...flow.links.filter(({ kind, b }) => kind !== 'fail' && b === id).map(({ a }) => depth(a))) + 1);
      return known.get(id)!;
   };
   const found: string[][] = [];
   for (const { id } of flow.steps) (found[depth(id)] ??= []).push(id);
   return found;
}

// What a job does once its change is in the main branch: its first deploys, with the gates that lead to nothing else (`deploying` has what follows them too).
// VI: Những gì một việc làm khi thay đổi đã vào nhánh chính: các bước deploy đầu tiên, cùng những chốt chỉ dẫn tới chúng (`deploying` gồm cả các bước theo sau).
const deploys = (flow: Flow) => {
   const is = (id: string) => find(flow, id)!.kind === 'dep';
   const first = flow.steps.filter(({ id }) => is(id) && ![...before(flow, id)].some(is)).map(({ id }) => id);
   const only = (id: string) => find(flow, id)!.kind === 'gate' && from(flow, id).every(({ b }) => first.includes(b));
   return { first, gates: [...new Set(first.flatMap((id) => into(flow, id).map(({ a }) => a)).filter(only))] };
};
// The first deploys with their gates: where a job ends when the person wants none. VI: Các bước deploy đầu tiên cùng chốt của chúng: chỗ việc dừng lại khi người dùng không muốn deploy.
export const deployHeads = (flow: Flow) => {
   const { first, gates } = deploys(flow);
   return [...gates, ...first];
};
export const deploying = (flow: Flow) => {
   const { first, gates } = deploys(flow);
   return [...new Set([...gates, ...first, ...first.flatMap((id) => [...after(flow, id)])])];
};
// The flow with the gate of the merge: after everything else that is no part of a deploy, and before the deploys.
// VI: Quy trình có thêm chốt gộp: sau mọi thứ không thuộc phần deploy, và trước các bước deploy.
export function withMerge(flow: Flow): Flow {
   const { first, gates } = deploys(flow);
   const later = new Set(deploying(flow));
   const heads = [...gates, ...first.filter((id) => !into(flow, id).length || into(flow, id).some(({ a }) => !gates.includes(a)))];
   const link = (a: string, b: string, kind: FlowLink['kind'] = 'ok', text?: string): FlowLink => ({ id: `${a}-${b}`, a, b, kind, ...(text && { text }) });
   const moved = flow.links.filter(({ a, b, kind }) => kind !== 'fail' && heads.includes(b) && !gates.includes(a));
   const ends = flow.steps.filter(({ id }) => !later.has(id) && !from(flow, id).length).map(({ id }) => link(id, MERGE));
   const incoming = [...moved.map(({ a, kind, text }) => link(a, MERGE, kind, text)), ...ends].filter((one, at, all) => all.findIndex(({ a }) => a === one.a) === at);
   const at = Math.min(...flow.steps.map(({ id }, index) => (later.has(id) ? index : flow.steps.length)));
   return {
      ...flow,
      steps: [...flow.steps.slice(0, at), { ...step('gate', MERGE, 'vi'), name: MERGE_NAME.vi, icon: 'git-merge' }, ...flow.steps.slice(at)],
      links: [...flow.links.filter((one) => !moved.includes(one)), ...incoming, ...heads.map((id) => link(MERGE, id))],
   };
}

/* ---- the check ---- */
const AGENTS = ['claude', 'codex', 'antigravity', 'opencode'];
// From the narrowest on. VI: Từ hẹp nhất trở lên.
export const ACCESS: readonly StepAccess[] = ['read', 'ask', 'edit', 'auto', 'full'];
const TIERS = ['cheap', 'good', 'strong', 'strongest'];
export const MOST_ROUNDS = 5;
const words = (value: unknown, most: number) => (typeof value === 'string' ? value.trim().slice(0, most) : '');
const place = (value: unknown) => (typeof value === 'number' && Math.abs(value) < 100_000 ? Math.round(value) : undefined);
const one = <T extends string>(value: unknown, of: readonly string[]) => (typeof value === 'string' && of.includes(value) ? (value as T) : undefined);

// A flow from outside, read field by field: only what is known is kept, and one that cannot run is refused with the reason.
// Nothing in it can lift the gate of a deploy, as the daemon works that out from the graph itself (flow-runs.ts).
// VI: Một quy trình từ bên ngoài, đọc từng trường: chỉ giữ những gì đã biết, và quy trình không chạy được thì bị từ chối kèm lý do.
// VI: Không gì trong đó bỏ được chốt của deploy, vì daemon tự tính điều đó từ sơ đồ (flow-runs.ts).
export function checkFlow(given: unknown): { flow: Flow } | { problem: Words } {
   const raw = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
   const no = (vi: string, en: string) => ({ problem: { vi, en } });
   const list = (value: unknown) => (Array.isArray(value) ? value : []).filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
   const [rawSteps, rawLinks] = [list(raw.steps), list(raw.links)];
   if (!rawSteps.length) return no('Quy trình chưa có bước nào.', 'The flow has no step.');
   if (rawSteps.length > 40 || rawLinks.length > 200) return no('Quy trình quá lớn: tối đa 40 bước và 200 dây nối.', 'The flow is too large: at most 40 steps and 200 lines.');
   const steps: FlowStep[] = [];
   for (const item of rawSteps) {
      const id = typeof item.id === 'string' && /^[\w-]{1,40}$/.test(item.id) ? item.id : '';
      const kind = one<StepKind>(item.kind, Object.keys(KINDS));
      if (!id || !kind || steps.some((other) => other.id === id)) return no('Có bước thiếu mã, trùng mã hoặc không rõ loại.', 'A step has no id, an id used twice, or an unknown kind.');
      const name = words(item.name, 60);
      const worked = kind !== 'gate' && kind !== 'in';
      const agent = worked ? one<AgentId>(item.agent, AGENTS) : undefined;
      const access = worked ? one<StepAccess>(item.access, ACCESS) : KINDS[kind].access;
      const label = name || KINDS[kind].name.vi;
      if (worked && !agent) return no(`Bước “${label}” chưa có agent.`, `The step “${label}” has no agent.`);
      if (!access || (access === 'auto' && agent !== 'claude')) return no(`Quyền của bước “${label}” không dùng được với agent này.`, `The access of the step “${label}” does not work with its agent.`);
      const [icon, model, effort] = [words(item.icon, 40), words(item.model, 200), words(item.effort, 20)];
      const tier = one<Tier>(item.tier, TIERS);
      const [x, y, src] = [place(item.x), place(item.y), words(item.src, 200)];
      steps.push({
         id, kind, name, access,
         ...(icon && { icon }), ...(agent && { agent }), ...(agent && model && { model }), ...(agent && tier && { tier }), ...(agent && effort && effort !== 'auto' && { effort }),
         what: words(item.what, 4000),
         when: item.when === 'lead' ? 'lead' : 'always',
         join: item.join === 'any' ? 'any' : 'all',
         ...(item.hold === true && { hold: true }),
         ...(x !== undefined && y !== undefined && { x, y }),
         ...(src && { src }),
      });
   }
   const links: FlowLink[] = [];
   for (const item of rawLinks) {
      const [a, b] = [item.a, item.b].map((id) => steps.find((other) => other.id === id)?.id);
      const kind = one<FlowLink['kind']>(item.kind, ['ok', 'fail', 'if']);
      if (!a || !b || a === b || !kind) return no('Có dây nối không tới bước nào, hoặc nối một bước với chính nó.', 'A line leads to no step, or from a step to itself.');
      if (links.some((other) => other.a === a && other.b === b)) continue;
      const rounds = Number(item.rounds);
      if (kind === 'fail' && !(Number.isInteger(rounds) && rounds >= 1 && rounds <= MOST_ROUNDS)) return no(`Dây “chưa đạt” cần giới hạn từ 1 tới ${MOST_ROUNDS} vòng.`, `A “not good enough” line needs a limit of 1 to ${MOST_ROUNDS} rounds.`);
      links.push({ id: `${a}-${b}`, a, b, kind, ...(kind === 'fail' && { rounds }), ...(kind === 'if' && { text: words(item.text, 300) }) });
   }
   const flow: Flow = { name: words(raw.name, 60) || 'Quy trình', use: words(raw.use, 200), ...(raw.main === true && { main: true }), steps, links };
   if (steps.some(({ id }) => after(flow, id).has(id))) return no('Các bước nối thành vòng không có giới hạn. Dây quay lại phải là “khi chưa đạt”.', 'The steps form a ring without a limit. A line that goes back must be “not good enough”.');
   const stray = links.find(({ a, b, kind }) => kind === 'fail' && !before(flow, a).has(b));
   if (stray) return no('Dây “chưa đạt” phải quay về một bước nằm trước.', 'A “not good enough” line must go back to an earlier step.');
   const doubled = links.find(({ a, kind }, at) => kind === 'fail' && links.some((other, index) => index > at && other.kind === 'fail' && other.a === a));
   if (doubled) return no('Mỗi bước chỉ có một dây “chưa đạt”.', 'A step has one “not good enough” line at most.');
   return { flow };
}
