// The room of a project beside an older daemon, which still has one for each worktree, and the branch a task is given from (DTD-2400).
// The window's own code runs (flows.ts); what it talks to and draws with is made up here.
// VI: Phòng của một dự án khi chạy cạnh daemon cũ, vốn còn mỗi worktree một phòng, và nhánh mà task được giao từ đó (DTD-2400).
// VI: Mã thật của cửa sổ chạy (flows.ts); những gì nó gọi tới và vẽ bằng thì được dựng giả ở đây.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { build } from 'esbuild';

const [MAIN, SIDE] = ['r::C:/app', 'r::C:/app-side'];
const waiting = (id, at) => ({ id, at, task: { title: id }, flow: 'f', worktreeId: SIDE });
const rooms = [
   { desk: MAIN, most: 1, queue: [waiting('first', 1), waiting('third', 3)], done: [] },
   { desk: SIDE, most: 1, held: 'stopped', queue: [waiting('second', 2)], done: [] },
];
const asked = [];
const create = () => (init) => {
   let state = init();
   return Object.assign((pick) => pick(state), { getState: () => state, setState: (more) => (state = { ...state, ...(typeof more === 'function' ? more(state) : more) }) });
};
const stubs = {
   react: { useMemo: (make) => make(), useEffect: () => {} },
   zustand: { create: (init) => (init ? create()(init) : create()) },
   './api': { api: { flows: { runs: async () => [], rooms: async () => rooms, give: async (...given) => (asked.push(given), {}) }, pm: { rooms: async () => [] } } },
   './store': { useApp: create()(() => ({ deskOfRepo: { r: MAIN }, tabsByWorktree: {} })), selectWorktree: () => {}, openContentTab: () => {}, worktreeById: () => undefined, allWorktrees: () => [] },
   './tile-actions': {},
   './workers': {},
};
const made = {
   name: 'made up',
   setup: (one) => {
      one.onResolve({ filter: /.*/ }, ({ path, kind }) => (kind !== 'entry-point' && Object.hasOwn(stubs, path) ? { path, namespace: 'made' } : undefined));
      one.onLoad({ filter: /.*/, namespace: 'made' }, ({ path }) => ({ contents: `module.exports = stubs[${JSON.stringify(path)}]` }));
   },
};
const { outputFiles } = await build({ entryPoints: ['src/ai-ui/flows.ts'], bundle: true, format: 'cjs', platform: 'node', write: false, plugins: [made], logLevel: 'silent' });
const module = { exports: {} };
new Function('module', 'exports', 'require', 'stubs', outputFiles[0].text)(module, module.exports, createRequire(import.meta.url), stubs);
const { refreshFlows, startRun, useRoom } = module.exports;

test('what waits in the room of a branch shows at the desk of the project, in the order it was given', async () => {
   await refreshFlows();
   const { queue, held, heldAt } = useRoom(MAIN);
   assert.deepEqual([queue.map(({ id, desk }) => [id, desk]), held, heldAt], [[['first', MAIN], ['second', SIDE], ['third', MAIN]], 'stopped', [SIDE]]);
});

test('a task goes to the room of the project with the branch it was given from, also when a chat is to lead it', async () => {
   await startRun({ chatId: 'c1' }, SIDE);
   await startRun({ worktreeId: 'r::C:/chosen', fresh: true }, SIDE);
   assert.deepEqual(asked, [[MAIN, { worktreeId: SIDE, chatId: 'c1' }], [MAIN, { worktreeId: 'r::C:/chosen', fresh: true }]]);
});
