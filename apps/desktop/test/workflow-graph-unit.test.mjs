// Where each job of a workflow stands in the graph of Checks, and which jobs of a run are its (DTD-2136).
// VI: Mỗi job của workflow nằm ở đâu trên đồ thị của Checks, và những job nào của lượt chạy thuộc về nó (DTD-2136).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const folder = await mkdtemp(join(tmpdir(), 'flowie-graph-'));
const file = join(folder, 'out.mjs');
await build({ entryPoints: ['src/ai-ui/workflow-graph.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
const { graphOf } = await import(pathToFileURL(file).href);
await rm(folder, { recursive: true, force: true });

const plan = (key, needs = [], name = key) => ({ kind: 'job', key, name, needs });
const job = (name, state = 'success', more = {}) => ({ id: name, name, kind: 'job', depth: 0, state, ...more });
const places = ({ nodes }) => nodes.map(({ key, column, row, state }) => [key, column, row, state].join(' '));

test('a job stands right of the last one it waits for, and a wait that follows from another has no line', () => {
   const graph = graphOf([plan('a'), plan('b', ['a']), plan('c', ['a']), plan('d', ['a', 'b', 'c']), plan('alone')], [job('a')], true);
   assert.deepEqual(places(graph), ['a 0 0 success', 'b 1 0 waiting', 'c 1 1 waiting', 'd 2 0 waiting', 'alone 0 1 waiting']);
   assert.deepEqual(graph.edges.map(({ from, to }) => from.key + to.key), ['ab', 'ac', 'bd', 'cd']);
});

test('jobs are found by the names GitHub gives them', () => {
   const { nodes } = graphOf(
      [plan('e2e', [], 'browser (${{ matrix.name }})'), plan('any', [], '${{ matrix.name }}'), plan('call', [], 'Deploy'), plan('test')],
      [job('browser (webkit)'), job('browser (firefox)'), job('linux'), job('Deploy / push'), job('Deploy / tag'), job('test (windows, 1)')],
      false
   );
   assert.deepEqual(nodes.map(({ jobs }) => jobs.map(({ name }) => name)), [['browser (webkit)', 'browser (firefox)'], ['linux'], ['Deploy / push', 'Deploy / tag'], ['test (windows, 1)']]);
   assert.deepEqual(nodes.map(({ name }) => name), ['browser', 'linux', 'Deploy', 'test (windows, 1)']);
});

test('an Azure pipeline goes by what its file calls each part', () => {
   const { nodes } = graphOf(
      [{ kind: 'stage', key: 'CI', name: 'Kiểm thử', needs: [] }, { kind: 'stage', key: 'Build', name: 'Build', needs: ['CI'] }],
      [job('Kiểm thử', 'success', { kind: 'stage', ref: 'CI' }), job('Build', 'failure', { ref: 'CI' }), job('Build và push', 'pending', { kind: 'stage', ref: 'Build', since: 1 }), job('Finalize build')],
      true
   );
   assert.deepEqual(nodes.map(({ name, state, jobs }) => `${name} ${state} ${jobs.length}`), ['Kiểm thử success 1', 'Build pending 1']);
});

test('several jobs in one go by the worst, else by what still runs', () => {
   const of = (...jobs) => graphOf([plan('t')], jobs.map(([state, since], index) => job(`t (${index})`, state, { since })), true).nodes[0];
   assert.equal(of(['success'], ['failure'], ['pending', 1]).state, 'failure');
   assert.equal(of(['success'], ['pending']).state, 'pending');
   assert.equal(of(['pending'], ['pending']).state, 'waiting');
   assert.equal(of(['skipped'], ['skipped']).state, 'skipped');
   assert.equal(of(['skipped'], ['success']).state, 'success');
   assert.equal(of(['success'], ['pending', 1]).ended, 1);
   assert.equal(graphOf([plan('t')], [], false).nodes[0].state, 'skipped');
});
